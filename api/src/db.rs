use super::*;
use mysql::{Conn, Opts, OptsBuilder, TxOpts, prelude::*};
fn connect(url: &str) -> Result<Conn> {
    // Without limits a database that goes silent would hang every request
    let limit = Some(Duration::from_secs(5));
    let mut db = Conn::new(
        OptsBuilder::from_opts(Opts::from_url(url)?)
            .tcp_connect_timeout(limit)
            .read_timeout(limit)
            .write_timeout(limit),
    )?;
    // A short wait_timeout frees the lock below soon after this server dies; main pings every 20 s
    db.query_drop("SET time_zone = '+05:30', wait_timeout = 60")?;
    ensure!(
        db.query_first::<u8, _>("SELECT GET_LOCK(CONCAT('rydkro-',DATABASE()),0)")? == Some(1),
        "Another dispatcher is already active"
    );
    Ok(db)
}
pub struct Db {
    url: String,
    conn: Option<Conn>,
    retry: i64,
}
impl Db {
    /// False from a failed check until MySQL answers again
    pub fn up(&self) -> bool {
        self.conn.is_some()
    }
    /// The live connection, reopened if MySQL restarted or dropped it.
    pub fn get(&mut self) -> Result<&mut Conn> {
        if !self.conn.as_mut().is_some_and(|c| c.ping().is_ok()) {
            // Close the old one first: it may still hold the dispatcher lock
            self.conn = None;
            ensure!(now() >= self.retry, "Database unavailable");
            let fresh = connect(&self.url);
            // Between attempts requests fail at once instead of queueing behind the timeout
            self.retry = now() + 10;
            self.conn = Some(fresh?);
            self.retry = 0;
        }
        self.conn.as_mut().context("Database unavailable")
    }
}
/// Everyone still signed in, as {hash of the token: (account, end)}
pub fn sessions(db: &mut Conn) -> Result<HashMap<String, (String, i64)>> {
    db.exec_drop("DELETE FROM sessions WHERE expires<=?", (now(),))?;
    let rows: Vec<(String, String, i64)> =
        db.query("SELECT id,account_id,expires FROM sessions")?;
    Ok(rows
        .into_iter()
        .map(|(k, id, end)| (k, (id, end)))
        .collect())
}
pub fn remember(db: &mut Conn, key: &str, account: &str, end: i64) -> Result<()> {
    let sql = "REPLACE INTO sessions(id,account_id,expires) VALUES(?,?,?)";
    Ok(db.exec_drop(sql, (key, account, end))?)
}
pub fn forget(db: &mut Conn, id: &str) -> Result<()> {
    Ok(db.exec_drop("DELETE FROM sessions WHERE id=? OR account_id=?", (id, id))?)
}
/// Latest state of each trip, fare and pass that changed in the last 24 hours: {"trip.completed": [count, rupees]}
pub fn activity(db: &mut Conn) -> Result<Value> {
    let rows: Vec<(String, i64, i64)> = db.query(
        "SELECT CONCAT(IF(event_type='rides','trip',IF(COALESCE(details->>'$.ride','')='','pass','fare')),'.',
        COALESCE(details->>'$.status',details->>'$.state')) k, COUNT(*), CAST(SUM(COALESCE(details->>'$.amount',0)) AS SIGNED)
        FROM events WHERE id IN (SELECT MAX(id) FROM events WHERE event_type IN ('rides','transactions')
        AND created_at >= NOW() - INTERVAL 1 DAY GROUP BY event_type,entity_id) GROUP BY k",
    )?;
    let groups: serde_json::Map<_, _> = rows
        .into_iter()
        .map(|(k, n, sum)| (k, json!([n, sum])))
        .collect();
    Ok(json!({"time":now(),"groups":groups}))
}
pub fn start(url: &str, mut b: Board) -> Result<(Db, Board)> {
    let mut db = connect(url)?;
    for sql in include_str!("../schema.sql")
        .split(';')
        .filter(|x| !x.trim().is_empty())
    {
        db.query_drop(sql)?
    }
    for raw in db.query::<String, _>("SELECT body FROM accounts")? {
        b.users.push(serde_json::from_str(&raw)?)
    }
    for raw in db.query::<String, _>("SELECT body FROM rides ORDER BY seq")? {
        b.rides.push(serde_json::from_str(&raw)?)
    }
    for raw in db.query::<String, _>("SELECT body FROM transactions ORDER BY seq")? {
        b.payments.push(serde_json::from_str(&raw)?)
    }
    if let Some(raw) = db.query_first::<String, _>("SELECT body FROM settings WHERE id=1")? {
        (b.price, b.days, b.settings) = serde_json::from_str(&raw)?
    }
    b.settings.interval = 20;
    b.count_stars();
    let db = Db {
        url: url.into(),
        conn: Some(db),
        retry: 0,
    };
    Ok((db, b))
}
pub fn persist(db: &mut Conn, prev: &Board, b: &Board) -> Result<()> {
    let mut writes = vec![];
    for (i, u) in b.users.iter().enumerate() {
        if prev.users.get(i) != Some(u) {
            writes.push((
                "accounts",
                &u.id,
                json!(u),
                prev.users.get(i).is_none_or(|a| {
                    a.approved != u.approved
                        || a.vendor != u.vendor
                        || a.until != u.until
                        || a.online != u.online
                }),
            ))
        }
    }
    for (i, r) in b.rides.iter().enumerate() {
        if prev.rides.get(i) != Some(r) {
            writes.push(("rides", &r.id, json!(r), true))
        }
    }
    for (i, p) in b.payments.iter().enumerate() {
        if prev.payments.get(i) != Some(p) {
            writes.push(("transactions", &p.id, json!(p), true))
        }
    }
    let settings = (b.price, b.days, &b.settings);
    let updated = settings != (prev.price, prev.days, &prev.settings);
    if !updated && writes.is_empty() {
        return Ok(());
    }
    let mut tx = db.start_transaction(TxOpts::default())?;
    if updated {
        let raw = serde_json::to_string(&settings)?;
        tx.exec_drop("REPLACE INTO settings(id,body) VALUES(1,?)", (&raw,))?;
        tx.exec_drop(
            "INSERT INTO events(entity_id,event_type,details) VALUES('1','settings',?)",
            (&raw,),
        )?
    }
    for (table, id, mut doc, log) in writes {
        let exists: Option<String> = tx.exec_first(
            format!("SELECT id FROM {table} WHERE id=? FOR UPDATE"),
            (id,),
        )?;
        if exists.is_some() {
            tx.exec_drop(
                format!("UPDATE {table} SET body=? WHERE id=?"),
                (doc.to_string(), id),
            )?
        } else {
            tx.exec_drop(
                format!("INSERT INTO {table}(id,body) VALUES(?,?)"),
                (id, doc.to_string()),
            )?
        }
        if log {
            // The log outlives a deleted account, so nothing personal goes in
            for key in [
                "token", "inbox", "pin", "url", "phone", "pos", "from", "to", "fare", "issue",
                "name", "plate", "offers", "declined", "licence", "share",
            ] {
                doc.as_object_mut().unwrap().remove(key);
            }
            tx.exec_drop(
                "INSERT INTO events(entity_id,event_type,details) VALUES(?,?,?)",
                (id, table, doc.to_string()),
            )?
        }
    }
    tx.commit()?;
    Ok(())
}
#[test]
#[ignore = "requires an empty disposable MySQL rydkro_test database"]
fn mysql_roundtrip() -> Result<()> {
    let url = env::var("TEST_MYSQL_URL")?;
    ensure!(
        url.ends_with("/rydkro_test")
            || url.ends_with("/rydkro_check_test")
            || url.ends_with("/rydkro_zone_test")
    );
    let mut db = Conn::new(Opts::from_url(&url)?)?;
    ensure!(
        db.query_first::<u64, _>(
            "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema=DATABASE()"
        )? == Some(0),
        "Use a fresh, empty database"
    );
    drop(db);
    let (mut db, prev) = start(&url, Board::new(500, 30))?;
    let t = now();
    let mut b = Board::demo(t);
    b.settings.trial = 8;
    let mut idx = 0;
    for (who, v) in [
        (
            "customer",
            json!({"op":"quote","from":b.users[0].pos,"to":{"label":"Station","lat":29.159,"lng":75.711}}),
        ),
        (
            "customer",
            json!({"op":"book","id":"test1","vehicle":"Bike"}),
        ),
        ("rider", json!({"op":"accept","id":"test1"})),
        ("customer", json!({"op":"confirm","id":"test1","amount":48})),
        ("customer", json!({"op":"share","id":"test1"})),
        ("rider", json!({"op":"arrive","id":"test1"})),
        ("rider", json!({"op":"start","id":"test1","pin":"5678"})),
        ("rider", json!({"op":"finish","id":"test1"})),
        ("customer", json!({"op":"simulate","id":"fare-test1"})),
        ("admin", json!({"op":"bank","id":"fare-test1"})),
        ("rider", json!({"op":"pass"})),
        ("rider", json!({"op":"simulate","id":"test11"})),
        (
            "new",
            json!({"op":"apply","vehicle":"Bike","plate":"HR 20 A 1","licence":"HR-0619850034761"}),
        ),
        (
            "admin",
            json!({"op":"grant","id":"new","approved":true,"vehicle":"Bike","plate":"HR 20 A 1"}),
        ),
    ] {
        let before = if idx == 0 { prev.clone() } else { b.clone() };
        idx += 1;
        b.act(
            Context {
                who,
                now: t,
                id: format!("test{idx}"),
                pin: "5678".into(),
                demo: true,
                routes: None,
            },
            &v,
        )
        .unwrap();
        b.changes(&before, t);
        persist(db.get()?, &before, &b)?;
    }
    let groups = activity(db.get()?)?["groups"].clone();
    assert_eq!(groups["trip.completed"], json!([1, 0]));
    assert_eq!(groups["fare.settled"], json!([1, 48]));
    assert_eq!(groups["pass.paid"], json!([1, 500]));
    for (key, end) in [("live", t + 60), ("ended", t - 60), ("left", t + 60)] {
        remember(db.get()?, key, "customer", end)?;
    }
    forget(db.get()?, "left")?;
    let kept = sessions(db.get()?)?;
    assert_eq!(kept, [("live".into(), ("customer".into(), t + 60))].into());
    let _ = db.get()?.query_drop("KILL CONNECTION_ID()");
    let before = b.clone();
    b.users[0].name = "यश".into();
    persist(db.get()?, &before, &b)?;
    drop(db);
    let (mut db, restored) = start(&url, Board::new(500, 30))?;
    assert_eq!(restored.user("customer").unwrap().name, "यश");
    assert_eq!(restored.settings.trial, 8);
    assert_eq!(restored.settings.zones.len(), 1);
    assert_eq!(restored.settings.zones[0].prices[0][0], 12);
    assert_eq!(restored.payments.len(), 2);
    assert_eq!(restored.payments[0].state, "settled");
    assert_eq!(restored.payments[1].state, "paid");
    assert_eq!(restored.rides.len(), 1);
    assert!(!restored.user("customer").unwrap().inbox.is_empty());
    assert_eq!(restored.user("new").unwrap().licence, "HR-0619850034761");
    assert!(restored.shared("test5", t).is_some());
    let mut count = |sql: &str| -> Result<u64> { Ok(db.get()?.query_first(sql)?.unwrap()) };
    assert!(count("SELECT COUNT(*) FROM events")? >= 10);
    let personal = "SELECT COUNT(*) FROM events WHERE CONCAT(details) REGEXP 'HR 20|HR-06|test5|000000000|Aman|Sector'";
    assert_eq!(count(personal)?, 0);
    Ok(())
}
