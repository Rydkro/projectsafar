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
    /// Runs one job and drops the connection if it fails: after a timeout, the late reply would
    /// be read as the answer to the next command.
    pub fn run<T>(&mut self, job: impl FnOnce(&mut Conn) -> Result<T>) -> Result<T> {
        let done = job(self.get()?);
        if done.is_err() {
            self.conn = None
        }
        done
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
/// When the daily backup last worked, written by prod/compose.yaml. 0 if it never did
pub fn backup(db: &mut Conn) -> Result<i64> {
    let at = db.query_first::<String, _>("SELECT body FROM settings WHERE id=2")?;
    Ok(at.and_then(|x| x.parse().ok()).unwrap_or(0))
}
pub fn remember(db: &mut Conn, key: &str, account: &str, end: i64) -> Result<()> {
    let sql = "REPLACE INTO sessions(id,account_id,expires) VALUES(?,?,?)";
    Ok(db.exec_drop(sql, (key, account, end))?)
}
pub fn forget(db: &mut Conn, id: &str) -> Result<()> {
    Ok(db.exec_drop("DELETE FROM sessions WHERE id=? OR account_id=?", (id, id))?)
}
/// A trip or payment that changed, for the figures in MongoDB. Nothing in it names a person
pub struct Activity {
    pub of: String,
    pub kind: &'static str,
    pub state: String,
    pub amount: i64,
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
        b.users
            .push(serde_json::from_str::<rydkro_core::Row<_>>(&raw)?)
    }
    for raw in db.query::<String, _>("SELECT body FROM rides ORDER BY seq")? {
        b.rides
            .push(serde_json::from_str::<rydkro_core::Row<_>>(&raw)?)
    }
    for raw in db.query::<String, _>("SELECT body FROM transactions ORDER BY seq")? {
        b.payments
            .push(serde_json::from_str::<rydkro_core::Row<_>>(&raw)?)
    }
    if let Some(raw) = db.query_first::<String, _>("SELECT body FROM settings WHERE id=1")? {
        (b.price, b.days, b.settings) = serde_json::from_str(&raw)?
    }
    b.settings.interval = 20;
    b.prepare();
    let db = Db {
        url: url.into(),
        conn: Some(db),
        retry: 0,
    };
    Ok((db, b))
}
/// Rows per statement. Rows are a few KB, so this stays far below MySQL's 64 MB max_allowed_packet
const BATCH: usize = 200;
pub fn persist(db: &mut Conn, prev: &Board, b: &Board) -> Result<Vec<Activity>> {
    let mut writes = vec![];
    for (_, u) in b.users.changed(&prev.users) {
        writes.push(("accounts", &u.id, json!(u)))
    }
    for (_, r) in b.rides.changed(&prev.rides) {
        writes.push(("rides", &r.id, json!(r)))
    }
    for (_, p) in b.payments.changed(&prev.payments) {
        writes.push(("transactions", &p.id, json!(p)))
    }
    let settings = (b.price, b.days, &b.settings);
    let updated = settings != (prev.price, prev.days, &prev.settings);
    if !updated && writes.is_empty() {
        return Ok(vec![]);
    }
    let mut news = vec![];
    let mut tx = db.start_transaction(TxOpts::default())?;
    if updated {
        let raw = serde_json::to_string(&settings)?;
        tx.exec_drop("REPLACE INTO settings(id,body) VALUES(1,?)", (&raw,))?
    }
    let tables = writes.chunk_by(|a, b| a.0 == b.0);
    for rows in tables.flat_map(|t| t.chunks(BATCH)) {
        let table = rows[0].0;
        let marks = vec!["?"; rows.len()].join(",");
        let known: HashSet<String> = tx
            .exec(
                format!("SELECT id FROM {table} WHERE id IN ({marks}) FOR UPDATE"),
                rows.iter().map(|x| x.1).collect::<Vec<_>>(),
            )?
            .into_iter()
            .collect();
        let (old, new): (Vec<_>, Vec<_>) = rows.iter().partition(|x| known.contains(x.1));
        // Only a known id may update. A new row with a phone or ride that is taken must fail, not
        // overwrite the row that has it.
        for (rows, clause) in [(old, "AS n ON DUPLICATE KEY UPDATE body=n.body"), (new, "")] {
            if rows.is_empty() {
                continue;
            }
            let marks = vec!["(?,?)"; rows.len()].join(",");
            let values: Vec<mysql::Value> = rows
                .iter()
                .flat_map(|(_, id, doc)| [id.into(), doc.to_string().into()])
                .collect();
            tx.exec_drop(
                format!("INSERT INTO {table}(id,body) VALUES {marks} {clause}"),
                values,
            )?
        }
        for (_, id, doc) in rows.iter().filter(|_| table != "accounts") {
            let text = |key: &str| doc[key].as_str().unwrap_or_default();
            let kind = match (table, text("ride")) {
                ("rides", _) => "trip",
                (_, "") => "pass",
                _ => "fare",
            };
            news.push(Activity {
                of: format!("{kind}-{id}"),
                kind,
                state: text(if kind == "trip" { "status" } else { "state" }).into(),
                amount: doc["amount"].as_i64().unwrap_or(0),
            })
        }
    }
    tx.commit()?;
    Ok(news)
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
    let mut news = vec![];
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
        ("rider", json!({"op":"received","id":"test1"})),
        ("rider", json!({"op":"pass"})),
        ("rider", json!({"op":"simulate","id":"test10"})),
        (
            "new",
            json!({"op":"apply","vehicle":"Bike","plate":"HR 20 A 1","licence":"HR-0619850034761","upi":"ravi.k@okbank"}),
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
        news.extend(persist(db.get()?, &before, &b)?);
    }
    let seen = |of: &str| {
        news.iter()
            .rfind(|x| x.of == of)
            .map(|x| (x.kind, x.state.as_str(), x.amount))
    };
    assert_eq!(seen("trip-test1"), Some(("trip", "completed", 0)));
    assert_eq!(seen("fare-fare-test1"), Some(("fare", "paid", 48)));
    assert_eq!(seen("pass-test10"), Some(("pass", "paid", 500)));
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
    assert_eq!(restored.payments[0].state, "paid");
    assert_eq!(restored.payments[1].state, "paid");
    assert_eq!(restored.rides.len(), 1);
    assert!(!restored.user("customer").unwrap().inbox.is_empty());
    assert_eq!(restored.user("new").unwrap().licence, "HR-0619850034761");
    assert!(restored.shared("test5", t).is_some());

    // MySQL can hold the lock of a dropped connection for a moment
    let save = |db: &mut Db, old: &Board, new: &Board| {
        for _ in 0..20 {
            if db.run(|c| persist(c, old, new)).is_ok() {
                return;
            }
            std::thread::sleep(Duration::from_secs(1));
        }
        panic!("Saving did not recover");
    };
    // A reply that comes after the timeout must not be taken for the answer to the next command
    let mut b = restored.clone();
    b.users[0].name = "Late".into();
    assert!(db.run(|c| Ok(c.query_drop("SELECT SLEEP(6)")?)).is_err());
    assert!(!db.up() && db.retry == 0);
    save(&mut db, &restored, &b);

    // A new account with a taken phone fails and changes nothing, also next to a valid change
    let mut taken = b.clone();
    taken.users[1].name = "Lost".into();
    taken.add_user(User {
        id: "thief".into(),
        phone: b.users[0].phone.clone(),
        ..Default::default()
    });
    let error = db.run(|c| persist(c, &b, &taken)).err().unwrap();
    assert!(error.to_string().contains("Duplicate entry"), "{error:#}");
    assert!(!db.up() && db.retry == 0);

    // More rows than one batch
    let before = b.clone();
    for i in 0..5000 {
        b.add_user(User {
            id: format!("many{i}"),
            phone: format!("8{i:09}"),
            ..Default::default()
        });
    }
    for i in 0..500 {
        let mut ride = b.rides[0].clone();
        ride.id = format!("ride{}", 999 - i);
        let mut fare = b.payments[0].clone();
        (fare.id, fare.ride) = (format!("fare-{}", ride.id), ride.id.clone());
        b.rides.push(ride);
        b.payments.push(fare);
    }
    save(&mut db, &before, &b);
    let before = b.clone();
    for u in b.users.iter_mut() {
        u.notify("News", "Bookings are open again", "", t, 0)
    }
    let began = Instant::now();
    db.run(|c| persist(c, &before, &b))?;
    let took = began.elapsed();
    println!("{} changed accounts saved in {took:?}", b.users.len());
    assert!(took < Duration::from_secs(5));
    drop(db);
    let (_db, restored) = start(&url, Board::new(500, 30))?;
    assert_eq!(restored.users.len(), b.users.len());
    for u in b.users.iter() {
        let saved = restored.user(&u.id).unwrap();
        assert!(json!(saved) == json!(u), "{}", u.id);
    }
    let order = |b: &Board| {
        let rides = b.rides.iter().map(|r| r.id.clone());
        rides
            .chain(b.payments.iter().map(|p| p.id.clone()))
            .collect::<Vec<_>>()
    };
    assert_eq!(order(&restored), order(&b));
    Ok(())
}
