use anyhow::{Context as _, Result, ensure};
use axum::{
    Json, Router,
    body::Bytes,
    extract::{ConnectInfo, DefaultBodyLimit, MatchedPath, Path, Query, Request, State},
    http::{HeaderMap, HeaderValue, StatusCode, Uri},
    middleware::{Next as Handler, from_fn, map_response},
    response::{Html, IntoResponse, Response},
    routing::{get, post},
};
use hmac::{Hmac, Mac};
use rydkro_core::{Board, Context, DAYS, Next, PRICES, Payment, Point, REQUESTS, User, stops};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{
    cell::{Cell, OnceCell},
    collections::{HashMap, HashSet},
    env,
    net::{IpAddr, Ipv6Addr, SocketAddr},
    sync::{Arc, Mutex},
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use tokio::{
    signal::unix::{SignalKind, signal},
    sync::{RwLock, oneshot, watch},
    time::{Instant, timeout},
};
use tower_http::services::ServeDir;

mod db;
mod providers;
mod temp;
/// What the log says about the request being answered
struct Trace {
    id: String,
    op: OnceCell<String>,
    waited: Cell<Duration>,
}
tokio::task_local! { static TRACE: Trace }
#[cfg(test)]
thread_local! { static LINES: std::cell::RefCell<Vec<String>> = const { std::cell::RefCell::new(vec![]) } }
fn log(line: impl std::fmt::Display) {
    let id = TRACE.try_with(|x| x.id.clone() + " ").unwrap_or_default();
    let line = id + &mask(&line.to_string());
    #[cfg(test)]
    LINES.with_borrow_mut(|x| x.push(line.clone()));
    eprintln!("{line}");
}
/// Hides phone numbers: MySQL, for one, quotes the number it refuses
fn mask(text: &str) -> String {
    text.as_bytes()
        .chunk_by(|a, b| a.is_ascii_digit() == b.is_ascii_digit())
        .map(|x| match x[0].is_ascii_digit() && x.len() >= 10 {
            true => "***".into(),
            false => String::from_utf8_lossy(x),
        })
        .collect()
}
/// Gives every reply an id and logs the failed and slow ones. The address stays out: a trip link is secret
async fn trace(path: Option<MatchedPath>, q: Request, next: Handler) -> Response {
    let began = Instant::now();
    let method = q.method().clone();
    let trace = Trace {
        id: format!("{:016x}", rand::random::<u64>()),
        op: OnceCell::new(),
        waited: Cell::default(),
    };
    let answer = async {
        let mut r = next.run(q).await;
        TRACE.with(|x| {
            let took = began.elapsed().saturating_sub(x.waited.get());
            if r.status().is_server_error() || took > Duration::from_secs(2) {
                let path = path.as_ref().map_or("file", |p| p.as_str());
                let op = x.op.get().map_or("-", |op| op);
                let (status, ms) = (r.status().as_u16(), took.as_millis());
                log(format_args!("{method} {path} op={op} {status} {ms}ms"))
            }
            if let Ok(id) = x.id.parse() {
                r.headers_mut().insert("x-request-id", id);
            }
        });
        r
    };
    TRACE.scope(trace, answer).await
}
fn now() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_secs() as i64
}
fn nonce() -> String {
    format!("r{:032x}", rand::random::<u128>())
}
fn digest(secret: &str) -> String {
    format!("{:x}", Sha256::digest(secret))
}
fn bearer(h: &HeaderMap) -> Option<&str> {
    h.get("authorization")?
        .to_str()
        .ok()?
        .strip_prefix("Bearer ")
}
const DAY: i64 = 86400;
/// A phone stays signed in until it has not been used for this long
const SESSION: i64 = 60 * DAY;
/// Fixed per phone, so repeating a sign-up the database already took updates that row.
fn account_id(phone: &str) -> String {
    let key = env::var("ADMIN_TOKEN").unwrap_or_default();
    let mut mac = Hmac::<Sha256>::new_from_slice(key.as_bytes()).unwrap();
    mac.update(phone.as_bytes());
    let hash = mac.finalize().into_bytes();
    format!(
        "u{:032x}",
        u128::from_be_bytes(hash[..16].try_into().unwrap())
    )
}
fn problem(code: StatusCode, msg: impl ToString) -> Response {
    (code, Json(json!({"error":msg.to_string()}))).into_response()
}
fn invalid(msg: impl ToString) -> Response {
    problem(StatusCode::BAD_REQUEST, msg)
}
fn failed(e: impl std::fmt::Display) -> Response {
    log(format_args!("Request failed: {e:#}"));
    problem(
        StatusCode::BAD_GATEWAY,
        "Service unavailable. Retry shortly.",
    )
}
fn ok(v: Value) -> Response {
    Json(v).into_response()
}
/// Rate-limit key for a caller. Only the last X-Forwarded-For entry comes from our proxy; the rest is client input.
fn client_ip(h: &HeaderMap, peer: IpAddr, trust_proxy: bool) -> IpAddr {
    let forwarded = || {
        let line = h.get_all("x-forwarded-for").iter().next_back()?;
        line.to_str().ok()?.rsplit(',').next()?.trim().parse().ok()
    };
    let ip = if trust_proxy { forwarded() } else { None };
    match ip.unwrap_or(peer).to_canonical() {
        // One subscriber controls a whole /64
        IpAddr::V6(x) => Ipv6Addr::from_bits(x.to_bits() >> 64 << 64).into(),
        v4 => v4,
    }
}
/// The same for a whole day. One customer or cheap server can hold a /48, so 65,536 of the above
fn day_ip(ip: IpAddr) -> IpAddr {
    match ip {
        IpAddr::V6(x) => Ipv6Addr::from_bits(x.to_bits() >> 80 << 80).into(),
        v4 => v4,
    }
}
type Reply = std::result::Result<Response, Response>;

struct Store {
    /// A number per person that goes up when their screen changes. Waiting phones listen to it
    live: HashMap<String, watch::Sender<u64>>,
    limits: HashMap<String, (i64, u32)>,
    db: Option<db::Db>,
    cache: HashMap<String, (i64, Point, Value)>,
    board: Board,
    temp: Option<temp::Temp>,
    sessions: HashMap<String, (String, i64)>,
    codes: HashMap<String, (String, i64, i32)>,
    ticked: i64,
    /// When the last daily backup was made, 0 if never
    backup: i64,
    /// The server is shutting down, so nobody may wait for news
    stopping: bool,
}
impl Store {
    fn allow(&mut self, key: String, max: u32, seconds: i64) -> bool {
        let t = now();
        let slot = self.limits.entry(key).or_insert((t + seconds, 0));
        if slot.0 <= t {
            *slot = (t + seconds, 0)
        }
        slot.1 = slot.1.saturating_add(1);
        slot.1 <= max
    }

    fn save(&mut self, mut b: Board) -> Result<()> {
        b.changes(&self.board, now());
        if let Some(db) = &mut self.db {
            let news = db.run(|c| db::persist(c, &self.board, &b))?;
            if let Some(temp) = &self.temp {
                temp.activity(news)
            }
        }
        if self.board.rides != b.rides
            || self.board.users != b.users
            || self.board.settings != b.settings
        {
            self.cache.clear();
        }
        let who = b.touched(&self.board);
        self.board = b;
        self.board.file();
        self.tell(who);
        Ok(())
    }
    fn tell(&self, who: Option<HashSet<String>>) {
        if who.as_ref().is_some_and(|w| w.is_empty()) {
            return;
        }
        for (id, news) in &self.live {
            if id == "admin" || who.as_ref().is_none_or(|w| w.contains(id)) {
                news.send_modify(|n| *n += 1)
            }
        }
    }
    fn listen(&mut self, who: &str) -> watch::Receiver<u64> {
        // Starts from the clock, so a number from before a restart never matches
        let fresh = || watch::Sender::new(now() as u64 * 1000);
        self.live
            .entry(who.into())
            .or_insert_with(fresh)
            .subscribe()
    }
    fn tick(&mut self, t: i64) -> Result<()> {
        // Looks at every account, so once a second is enough
        if self.ticked != t && self.board.due(t) {
            let mut b = self.board.clone();
            b.tick(t);
            self.save(b)?;
        }
        self.ticked = t;
        Ok(())
    }
    fn login(&mut self, uid: String) -> Reply {
        let token = nonce() + &nonce();
        self.sessions.retain(|_, (_, e)| *e > now());
        self.remember(digest(&token), uid).map_err(failed)?;
        Ok(ok(json!({"token":token})))
    }
    /// Keeps only a hash, so a stolen backup signs nobody in. Admin sign-ins stay out of the
    /// database: a restart with a new ADMIN_TOKEN then ends the old ones.
    fn remember(&mut self, key: String, uid: String) -> Result<()> {
        let admin = uid == "admin";
        let end = now() + if admin { DAY } else { SESSION };
        if let (false, Some(db)) = (admin, &mut self.db) {
            db.run(|c| db::remember(c, &key, &uid, end))?;
        }
        self.sessions.insert(key, (uid, end));
        Ok(())
    }
    /// Ends one session, or all of an account's
    fn forget(&mut self, id: &str) -> Result<()> {
        self.sessions.retain(|key, (uid, _)| key != id && uid != id);
        if let Some(db) = &mut self.db {
            db.run(|c| db::forget(c, id))?;
        }
        Ok(())
    }
}
#[derive(Clone)]
struct App {
    store: Arc<Mutex<Store>>,
    /// Background jobs hold a read guard while they work, and shutdown takes the write lock. Take it once per
    /// job: a second read guard would wait forever behind the shutdown.
    work: Arc<RwLock<()>>,
    demo: bool,
    sms_per_day: u32,
    /// No SMS service is set up, so the reply holds the sign-in code
    test_codes: bool,
    http: reqwest::Client,
}
impl App {
    fn lock(&self) -> std::sync::MutexGuard<'_, Store> {
        // One panicking request must not fail every later one. Changes are made on a copy and
        // stored last, so the board is whole.
        self.store.lock().unwrap_or_else(|e| e.into_inner())
    }
    fn identity(&self, h: &HeaderMap) -> Option<String> {
        let key = digest(bearer(h)?);
        let mut s = self.lock();
        let (uid, left) = s.sessions.get(&key).map(|(u, e)| (u.clone(), e - now()))?;
        if left <= 0 {
            return None;
        }
        // Moving the end once a day is enough, and a failure can wait for the next request
        if uid != "admin" && left < SESSION - DAY {
            if let Err(e) = s.remember(key, uid.clone()) {
                log(format_args!("Cannot extend a session: {e:#}"));
            }
        }
        Some(uid)
    }
    /// Asks Cashfree about one auto-pay, records the answer and does what follows from it
    async fn sync(&self, sub: &str) -> Result<()> {
        let (status, bills) = providers::subscription(&self.http, sub).await?;
        let next = {
            let mut s = self.lock();
            let mut b = s.board.clone();
            let next = b
                .sync(sub, &status, &bills, nonce(), now())
                .map_err(anyhow::Error::msg)?;
            // Saved before Cashfree is asked, so a charge can never exist only there
            s.save(b)?;
            next
        };
        match next {
            Next::Nothing => Ok(()),
            Next::Cancel => providers::cancel(&self.http, sub).await,
            Next::Charge(p) => providers::charge(&self.http, &p).await,
        }
    }
}
/// Anybody can then sign in as any number, so only a server that is plainly a test one may do it
fn test_codes(cashfree: Option<&str>, relay: Option<&str>) -> Result<bool> {
    let missing = relay.is_none_or(str::is_empty);
    ensure!(
        !missing || matches!(cashfree, None | Some("" | "sandbox")),
        "Set SMS_RELAY_URL: only CASHFREE_MODE=sandbox may show sign-in codes on the screen"
    );
    Ok(missing)
}
async fn session(
    State(a): State<App>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    h: HeaderMap,
    Json(v): Json<Value>,
) -> Reply {
    let t = now();
    let mode = v["mode"].as_str().unwrap_or("");
    let bad = || {
        problem(
            StatusCode::UNAUTHORIZED,
            // The app clears the code box on a message that starts with "Wrong"
            if mode.ends_with("verify") {
                "Wrong or expired code. Try again or get a new one."
            } else {
                "Sign-in failed. Check your access token."
            },
        )
    };
    if a.demo && matches!(mode, "test-send" | "test-verify") {
        let uid = v["id"].as_str().unwrap_or("");
        let mut store = a.lock();
        if uid == "admin" || store.board.user(uid).is_err() {
            return Err(bad());
        }
        if mode == "test-send" {
            let code = rand::random_range(100000..1000000).to_string();
            store.codes.insert(uid.into(), (code.clone(), t + 300, 0));
            return Ok(ok(json!({"test_code":code})));
        }
        let (code, exp, tries) = store.codes.get_mut(uid).ok_or_else(bad)?;
        if *exp <= t || *tries >= 5 {
            return Err(bad());
        }
        *tries += 1;
        if v["code"] != *code {
            return Err(bad());
        }
        store.codes.remove(uid);
        return store.login(uid.into());
    }
    if mode == "demo" && a.demo {
        let uid = v["id"].as_str().unwrap_or("");
        if uid != "admin" && a.lock().board.user(uid).is_err() {
            return Err(bad());
        }
        return a.lock().login(uid.into());
    }
    if a.demo {
        return Err(bad());
    }
    let trust_proxy = env::var("TRUST_PROXY").as_deref() == Ok("1");
    let ip = client_ip(&h, peer.ip(), trust_proxy);
    if mode == "admin" && !a.lock().allow(format!("admin-{ip}"), 12, 60) {
        return Err(problem(StatusCode::TOO_MANY_REQUESTS, "Try later"));
    }
    if mode == "admin" {
        let key = env::var("ADMIN_TOKEN").unwrap_or_default();
        if key.len() < 32 || digest(v["key"].as_str().unwrap_or("")) != digest(&key) {
            return Err(bad());
        }
        return a.lock().login("admin".into());
    }
    let phone = v["phone"].as_str().unwrap_or("");
    if phone.len() != 10
        || !phone.bytes().all(|c| c.is_ascii_digit())
        || !matches!(phone.as_bytes()[0], b'6'..=b'9')
    {
        return Err(invalid("Enter a valid Indian mobile number"));
    }
    if mode == "send" {
        let code = rand::random_range(100000..1000000).to_string();
        {
            let mut s = a.lock();
            s.codes.retain(|_, (_, e, _)| *e > t);
            // 20 a minute: many phones share one carrier IP.
            // One IP can hold at most 120 live codes, so 2000 is only a memory and SMS-spend backstop.
            if s.codes.get(phone).is_some_and(|(_, e, _)| *e > t + 240) {
                // The app matches this text to reopen the code box, since the last code still works
                return Err(problem(
                    StatusCode::TOO_MANY_REQUESTS,
                    "Wait a minute before requesting another code",
                ));
            }
            if !s.allow(format!("send-{ip}"), 20, 60) || s.codes.len() >= 2000 {
                return Err(problem(
                    StatusCode::TOO_MANY_REQUESTS,
                    "Too many requests. Try again in a minute.",
                ));
            }
            // Every code costs money, so a script must not be able to send them all day
            let tomorrow = || {
                problem(
                    StatusCode::TOO_MANY_REQUESTS,
                    "Too many codes today. Try again tomorrow.",
                )
            };
            // One address gets a tenth of the day's codes, so it cannot stop sign-in for everybody.
            // It comes first, or a refused address could still use up other people's phone numbers.
            if !s.allow(
                format!("send-day-{}", day_ip(ip)),
                (a.sms_per_day / 10).max(20),
                DAY,
            ) || !s.allow(format!("day-{phone}"), 10, DAY)
            {
                return Err(tomorrow());
            }
            if !s.allow("day".into(), a.sms_per_day, DAY) {
                log("Sign-in codes stopped: SMS_PER_DAY reached");
                return Err(tomorrow());
            }
            if s.limits["day"].1 == a.sms_per_day.div_ceil(2) {
                log("Half of today's sign-in codes (SMS_PER_DAY) are sent");
            }
            s.codes.insert(phone.into(), (code.clone(), t + 300, 0));
        }
        if a.test_codes {
            return Ok(ok(json!({"test_code":code})));
        }
        if let Err(e) = providers::sms(&a.http, phone, &code).await {
            a.lock().codes.remove(phone);
            return Err(failed(e));
        }
        return Ok(ok(json!({})));
    }
    if mode != "verify" {
        return Err(bad());
    }
    let mut s = a.lock();
    // A failed SMS frees the phone for a new code at once, so cap guesses per phone as well as per code.
    // 10 covers the two codes a phone can normally get within one window.
    if !s.codes.contains_key(phone) || !s.allow(format!("verify-{phone}"), 10, 60) {
        return Err(bad());
    }
    let (expected, exp, attempts) = s.codes.get_mut(phone).ok_or_else(bad)?;
    if *exp <= t || *attempts >= 5 {
        return Err(bad());
    }
    *attempts += 1;
    if v["code"] != *expected {
        return Err(bad());
    }
    let uid = if let Some(u) = s.board.users.iter().find(|u| u.phone == phone) {
        u.id.clone()
    } else {
        let name = v["name"].as_str().unwrap_or("").trim();
        // The app asks for the name when it reads exactly this
        if name.is_empty() {
            return Err(invalid("Enter your name"));
        }
        let name = rydkro_core::person(name).map_err(invalid)?;
        let mut uid = account_id(phone);
        // A deleted account keeps its ID for its old trips, so the same phone moves to the next one
        while s.board.user(&uid).is_ok() {
            uid = account_id(&uid);
        }
        let mut b = s.board.clone();
        b.add_user(User {
            id: uid.clone(),
            phone: phone.into(),
            name,
            ..Default::default()
        });
        s.save(b).map_err(failed)?;
        uid
    };
    let reply = s.login(uid)?;
    s.codes.remove(phone);
    Ok(reply)
}
async fn action(State(a): State<App>, h: HeaderMap, Json(v): Json<Value>) -> Reply {
    let who = a
        .identity(&h)
        .ok_or_else(|| problem(StatusCode::UNAUTHORIZED, "Sign in again"))?;
    let op = v["op"].as_str().unwrap_or("");
    // It comes from the caller, so only what can be a real one is logged
    if op.len() <= 16 && op.bytes().all(|c| c.is_ascii_alphabetic() || c == b'-') {
        let _ = TRACE.try_with(|x| x.op.set(op.into()));
    }
    let bucket = match op {
        "places" => ("search", 45),
        "quote" => ("quote", 12),
        "verify" | "pass" => ("pay", 10),
        "snapshot" => ("poll", 160),
        _ => ("action", 90),
    };
    if !a.demo
        && !a
            .lock()
            .allow(format!("{}-{}", who, bucket.0), bucket.1, 60)
    {
        return Err(problem(
            StatusCode::TOO_MANY_REQUESTS,
            "Slow down and try again in a minute",
        ));
    }
    // Everybody shares Google's daily quota, so one account must not use it up
    let daily = |max| {
        if a.lock().allow(format!("{who}-{op}-day"), max, DAY) {
            return Ok(());
        }
        Err(problem(
            StatusCode::TOO_MANY_REQUESTS,
            "Daily limit reached. Try again tomorrow.",
        ))
    };
    if op == "logout" && who != "admin" {
        let mut s = a.lock();
        let mut b = s.board.clone();
        if let Ok(u) = b.user_mut(&who) {
            u.token.clear();
            for n in &mut u.inbox {
                n.sent = true
            }
        }
        s.save(b).map_err(failed)?
    }
    if op == "logout" {
        let key = digest(bearer(&h).unwrap_or_default());
        a.lock().forget(&key).map_err(failed)?;
        return Ok(ok(json!({})));
    }
    if op == "metrics" && who == "admin" {
        let temp = a.lock().temp.clone();
        let temp = temp.ok_or_else(|| invalid("MongoDB is not set up"))?;
        // MongoDB's own limit is 30 s, and the admin page gives up at 18
        let figures = timeout(Duration::from_secs(10), temp.figures()).await;
        let figures = figures.context("MongoDB did not answer").and_then(|x| x);
        return Ok(ok(figures.map_err(failed)?));
    }
    if op == "nearby" {
        let pos = Point::read(&v["pos"]).map_err(invalid)?;
        let mut s = a.lock();
        let t = now();
        s.cache.retain(|_, (until, _, _)| *until > t);
        if let Some((_, p, data)) = s.cache.get(&who) {
            if p == &pos {
                return Ok(ok(data.clone()));
            }
        }
        let data = s.board.nearby(&who, &pos, t);
        s.cache.insert(who, (t + 10, pos, data.clone()));
        return Ok(ok(data));
    }
    if op == "snapshot" {
        // Waits here until something changes for this person, so their screen follows at once
        let end = Instant::now() + Duration::from_secs(v["wait"].as_u64().unwrap_or(0).min(25));
        let mut news = a.lock().listen(&who);
        loop {
            {
                let mut s = a.lock();
                s.tick(now()).map_err(failed)?;
                let version = *news.borrow_and_update();
                let same = v["version"].as_u64() == Some(version)
                    && v["hour"].as_i64() == Some((now() + 19800) / 3600);
                let over = s.stopping || Instant::now() >= end;
                // On a trip a silent rider must disappear from the map, which is no change by itself
                if !same || over && who != "admin" && s.board.busy(&who) {
                    let mut data = s.board.snapshot(&who, now()).map_err(invalid)?;
                    data["version"] = json!(version);
                    return Ok(ok(data));
                }
                if over {
                    return Ok(ok(json!({"unchanged":true,"now":now()})));
                }
            }
            let idle = Instant::now();
            let _ = tokio::time::timeout_at(end, news.changed()).await;
            let _ = TRACE.try_with(|x| x.waited.set(x.waited.get() + idle.elapsed()));
        }
    }
    if op == "places" && !a.demo {
        daily(200)?;
        return Ok(ok(providers::places(&a.http, &v).await.map_err(failed)?));
    }
    if op == "verify" && !a.demo {
        let p = a
            .lock()
            .board
            .payments
            .iter()
            .find(|p| p.id == v["id"] && !p.sub.is_empty() && (p.user == who || who == "admin"))
            .cloned()
            .ok_or_else(|| invalid("Unknown payment"))?;
        if !p.paid {
            a.sync(&p.sub).await.map_err(failed)?;
        }
        let paid = a
            .lock()
            .board
            .payments
            .iter()
            .any(|x| x.id == p.id && x.paid);
        return Ok(ok(json!({"paid":paid})));
    }
    let routes = if op == "quote" && !a.demo {
        let from = Point::read(&v["from"]).map_err(invalid)?;
        let to = Point::read(&v["to"]).map_err(invalid)?;
        let via = stops(&v).map_err(invalid)?;
        if a.lock().board.settings.zone(&from).is_none() {
            return Err(invalid(
                "Pickup outside service zones. Choose another pickup.",
            ));
        }
        daily(50)?;
        Some(
            providers::routes(&a.http, &from, &via, &to)
                .await
                .map_err(|_| invalid("Route unavailable. Check the locations or try later."))?,
        )
    } else {
        None
    };
    let mut ended = String::new();
    let mut result = {
        let mut s = a.lock();
        let t = now();
        let ticked = s.tick(t);
        // These save nothing, so a database outage must not make online riders look gone
        if !matches!(op, "locate" | "heartbeat") {
            ticked.map_err(failed)?;
        }
        if op == "locate" {
            s.board
                .act(
                    Context {
                        who: &who,
                        now: t,
                        id: String::new(),
                        pin: String::new(),
                        demo: a.demo,
                        routes: None,
                    },
                    &v,
                )
                .map_err(invalid)?;
            s.tell(Some(s.board.circle(&who).into_iter().collect()));
            let answer = s.board.ringing(&who, t);
            // The live map needs every position. For looking back, one in 15 seconds is enough
            if answer["on"] == true
                && s.allow(format!("track-{who}"), 1, 15)
                && let (Some(temp), Ok(u)) = (&s.temp, s.board.user(&who))
            {
                temp.location(&who, s.board.trip(&who), u.pos.lat, u.pos.lng)
            }
            return Ok(ok(answer));
        }
        if op == "heartbeat" {
            let u = s.board.user_mut(&who).map_err(invalid)?;
            let stale = u.seen <= t - 45;
            if !stale {
                u.seen = t;
            }
            return Ok(ok(json!({"stale":stale})));
        }
        if op == "pass"
            && v["paid"] != true
            && !a.demo
            && s.board.settings.upi.is_empty()
            && !providers::cashfree_ready()
        {
            return Err(invalid("The rider pass cannot be paid yet. Ask support."));
        }
        let mut b = s.board.clone();
        let data = b
            .act(
                Context {
                    who: &who,
                    now: t,
                    id: nonce(),
                    pin: rand::random_range(1000..10000).to_string(),
                    demo: a.demo,
                    routes,
                },
                &v,
            )
            .map_err(invalid)?;
        for (old, new) in b.users.changed(&s.board.users) {
            if new.autopay.is_empty()
                && let Some(old) = old.filter(|u| !u.autopay.is_empty())
            {
                ended = old.autopay.clone()
            }
        }
        s.save(b).map_err(failed)?;
        if op == "delete" {
            s.forget(&who).map_err(failed)?;
            if let Some(temp) = &s.temp {
                temp.forget(who.clone())
            }
        }
        data
    };
    if !ended.is_empty() && !a.demo {
        // If this fails, the half-hourly check cancels it
        let a = a.clone();
        // Taken before the reply, so a shutdown waits for it
        let work = a.work.clone().read_owned().await;
        tokio::spawn(async move {
            let _work = work;
            a.sync(&ended).await
        });
    }
    // A pass paid by hand has no auto-pay and waits for an admin
    if op == "pass" && !a.demo && result["sub"] != "" {
        let mut p: Payment = serde_json::from_value(result).map_err(failed)?;
        if p.url.is_empty() {
            let user = a.lock().board.user(&who).map_err(invalid)?.clone();
            p.url = providers::subscribe(&a.http, &p, &user)
                .await
                .map_err(failed)?;
            let mut s = a.lock();
            let mut b = s.board.clone();
            let i = b.payments.iter().position(|x| x.id == p.id);
            if let Some(i) = i {
                b.payments[i].url = p.url.clone();
            }
            s.save(b).map_err(failed)?;
        }
        return Ok(ok(json!({"id":p.id,"amount":p.amount})));
    }
    // Saves the phone a second trip to see what its tap changed
    if v["fresh"] == true && who != "admin" && result.is_object() {
        let mut s = a.lock();
        let version = *s.listen(&who).borrow();
        if let Ok(mut data) = s.board.snapshot(&who, now()) {
            data["version"] = json!(version);
            result["fresh"] = data
        }
    }
    Ok(ok(result))
}
async fn webhook(State(a): State<App>, h: HeaderMap, body: Bytes) -> Reply {
    if a.demo {
        return Err(invalid("Disabled"));
    }
    let secret = env::var("CASHFREE_SECRET").unwrap_or_default();
    let sub = providers::webhook(&secret, &h, &body).map_err(|_| invalid("Invalid webhook"))?;
    // The dashboard's own test event names a subscription we do not have
    let known = a.lock().board.payments.iter().any(|p| p.sub == sub);
    if known {
        a.sync(&sub).await.map_err(failed)?;
    }
    Ok(ok(json!({})))
}
/// Where the app sends a rider to approve auto-pay. Cashfree opens its checkout only from our own domain.
async fn pay(
    State(a): State<App>,
    Path(id): Path<String>,
    Query(q): Query<HashMap<String, String>>,
) -> Response {
    let session = a
        .lock()
        .board
        .payments
        .iter()
        .find(|p| p.id == id && p.state == "pending" && now() - p.created < 1800)
        .map(|p| p.url.clone())
        .filter(|x| !x.is_empty() && !q.contains_key("back"));
    let body = if let Some(session) = session {
        let live = env::var("CASHFREE_MODE").as_deref() == Ok("live");
        // The session holds only letters, digits and _-.= (checked before it was stored)
        include_str!("../pay.html")
            .replace("{mode}", if live { "production" } else { "sandbox" })
            .replace("{session}", &session)
    } else {
        "<h1>Go back to the Rydkro app</h1><p>Your pass shows there as soon as the payment arrives.</p>".into()
    };
    let mut page = Html(trip_page("", &body)).into_response();
    // Cashfree checks which site opened its checkout
    let origin = HeaderValue::from_static("strict-origin");
    page.headers_mut().insert("referrer-policy", origin);
    page
}
/// Also what an uptime monitor should watch: it fails while the database is away
async fn status(State(a): State<App>) -> Response {
    let code = if a.lock().db.as_ref().is_none_or(|db| db.up()) {
        StatusCode::OK
    } else {
        StatusCode::SERVICE_UNAVAILABLE
    };
    let support = env::var("SUPPORT_EMAIL").ok();
    (code, Json(json!({"demo":a.demo,"support":support}))).into_response()
}
/// For a second uptime monitor. A day, and two hours for a slow backup or a few failed tries
fn recent(backup: i64, t: i64) -> bool {
    t - backup <= 26 * 3600
}
async fn backup_status(State(a): State<App>) -> (StatusCode, &'static str) {
    if recent(a.lock().backup, now()) {
        (StatusCode::OK, "The backup is recent")
    } else {
        (StatusCode::SERVICE_UNAVAILABLE, "There is no recent backup")
    }
}
/// The page behind a shared trip link. Names and places come from people, so every value is escaped.
async fn trip(State(a): State<App>, Path(token): Path<String>) -> Response {
    let Some(v) = a.lock().board.shared(&token, now()) else {
        let body = "<h1>This link does not work</h1><p>Ask for a new one.</p>";
        return (StatusCode::NOT_FOUND, Html(trip_page("", body))).into_response();
    };
    let safe = |v: &Value| {
        let s = v.as_str().unwrap_or_default();
        s.replace('&', "&amp;")
            .replace('<', "&lt;")
            .replace('>', "&gt;")
    };
    let text = |key: &str| safe(&v[key]);
    let via: String = v["via"]
        .as_array()
        .into_iter()
        .flatten()
        .map(|x| format!("<small>Stop</small>{}", safe(x)))
        .collect();
    let time = |key: &str| {
        let m = (v[key].as_i64().unwrap_or(0) + 19800) / 60 % 1440;
        let half = if m < 720 { "am" } else { "pm" };
        format!("{}:{:02} {half}", (m / 60 + 11) % 12 + 1, m % 60)
    };
    let status = text("status");
    let (thing, trip) = if v["parcel"] == true {
        ("parcel", "parcel trip")
    } else {
        ("ride", "ride")
    };
    if v["driver"].is_null() {
        let how = if status == "completed" {
            "ended"
        } else {
            "was cancelled"
        };
        let body = format!("<h1>This {trip} {how}</h1><p>At {}.</p>", time("updated"));
        return Html(trip_page("", &body)).into_response();
    }
    let state = match status.as_str() {
        "accepted" => "The rider is on the way to the pickup.".into(),
        "arrived" => "The rider is at the pickup.".into(),
        _ => format!("On the way to {}.", text("to")),
    };
    let place = if v["position"].is_null() {
        "<p>The live location is not available right now.</p>".into()
    } else {
        format!(
            "<a class=\"main\" href=\"https://www.google.com/maps/search/?api=1&amp;query={},{}\">See live location</a><small>Location from {}</small>",
            v["position"]["lat"],
            v["position"]["lng"],
            time("seen")
        )
    };
    let body = format!(
        "<h1>{}’s {thing}</h1><p><b>{state}</b></p><p><small>From</small>{}{}<small>To</small>{}</p><p><small>Rider</small>{}<br />{}</p>{place}<a href=\"tel:112\">Emergency · Call 112</a><small>This page updates by itself until the {trip} ends.</small>",
        text("passenger"),
        text("from"),
        via,
        text("to"),
        text("driver"),
        text("vehicle")
    );
    Html(trip_page(
        "<meta http-equiv=\"refresh\" content=\"15\" />",
        &body,
    ))
    .into_response()
}
const COMPANY: [(&str, &str); 6] = [
    ("{company}", "COMPANY_NAME"),
    ("{address}", "COMPANY_ADDRESS"),
    ("{cin}", "COMPANY_CIN"),
    ("{email}", "SUPPORT_EMAIL"),
    ("{phone}", "SUPPORT_PHONE"),
    ("{officer}", "GRIEVANCE_OFFICER"),
];
fn trip_page(refresh: &str, body: &str) -> String {
    include_str!("../trip.html")
        .replace("{refresh}", refresh)
        .replace("{body}", body)
}
/// The public pages that Cashfree and both app stores ask for
async fn legal(State(a): State<App>, uri: Uri) -> Html<String> {
    let (title, body) = match uri.path() {
        "/about" => ("About Rydkro", include_str!("../pages/about.html")),
        "/contact" => ("Contact", include_str!("../pages/contact.html")),
        "/refunds" => (
            "Refunds and cancellation",
            include_str!("../pages/refunds.html"),
        ),
        "/terms" => ("Terms of service", include_str!("../pages/terms.html")),
        _ => ("Privacy policy", include_str!("../pages/privacy.html")),
    };
    let mut page = include_str!("../pages/shell.html")
        .replace("{title}", title)
        .replace("{body}", body);
    let (price, days) = {
        let s = a.lock();
        (s.board.price, s.board.days)
    };
    page = page
        .replace("{price}", &price.to_string())
        .replace("{days}", &days.to_string());
    for (mark, key) in COMPANY {
        page = page.replace(mark, &env::var(key).unwrap_or("Rydkro demo".into()));
    }
    Html(page)
}
async fn headers(mut r: Response) -> Response {
    for (k, v) in [
        // The admin page must not load inside another site
        ("x-frame-options", "DENY"),
        ("x-content-type-options", "nosniff"),
        ("referrer-policy", "no-referrer"),
        ("strict-transport-security", "max-age=31536000"),
        // Admins get a new release without clearing their browser
        ("cache-control", "no-cache"),
    ] {
        r.headers_mut()
            .entry(k)
            .or_insert(HeaderValue::from_static(v));
    }
    r
}
/// Starts a job again if it panics, so one bad row cannot stop dispatch or payouts for good
fn keep<F>(app: &App, job: fn(App) -> F)
where
    F: Future<Output = ()> + Send + 'static,
{
    let app = app.clone();
    tokio::spawn(async move {
        loop {
            let _ = tokio::spawn(job(app.clone())).await;
            log("A background job crashed. Starting it again.");
            tokio::time::sleep(Duration::from_secs(5)).await;
        }
    });
}
#[tokio::main]
async fn main() -> Result<()> {
    std::panic::set_hook(Box::new(|panic| log(panic)));
    let demo = env::var("DEMO").as_deref() == Ok("1");
    let (cashfree, relay) = (env::var("CASHFREE_MODE"), env::var("SMS_RELAY_URL"));
    let test_codes = !demo && test_codes(cashfree.ok().as_deref(), relay.ok().as_deref())?;
    if test_codes {
        log("No SMS_RELAY_URL: codes show on the screen, so anybody can sign in as any number");
    }
    let (mut db, board) = if demo {
        if let Ok(url) = env::var("DEMO_DATABASE_URL") {
            ensure!(
                url.ends_with("/rydkro_demo"),
                "Demo requires a separate rydkro_demo database"
            );
            let (mut db, mut b) = db::start(&url, Board::new(500, 30))?;
            if b.users.is_empty() && b.rides.is_empty() && b.payments.is_empty() {
                let sample = Board::sample(now());
                db::persist(db.get()?, &b, &sample)?;
                b = sample;
            } else {
                ensure!(
                    b.users.iter().all(|u| u.phone.starts_with("000000"))
                        && b.user("customer").is_ok(),
                    "Expected only sample accounts"
                );
                if b.settings.zones.is_empty() {
                    b.settings.zones.push(rydkro_core::Zone::sample());
                }
                for u in b.users.iter_mut() {
                    if ["rider", "auto", "cab", "second"].contains(&u.id.as_str())
                        && u.approved
                        && u.until > now()
                        && b.settings.vehicles.contains(&u.vehicle)
                    {
                        u.online = true;
                        u.seen = now()
                    }
                }
            }
            (Some(db), b)
        } else {
            (None, Board::sample(now()))
        }
    } else {
        ensure!(
            env::var("ADMIN_TOKEN")?.len() >= 32,
            "Set a strong admin token"
        );
        for (_, key) in COMPANY {
            ensure!(env::var(key).is_ok_and(|x| !x.is_empty()), "Set {key}");
        }
        let price = env::var("PASS_RUPEES")
            .unwrap_or("500".into())
            .parse::<i64>()?;
        let days = env::var("PASS_DAYS")
            .unwrap_or("30".into())
            .parse::<i64>()?;
        ensure!(
            DAYS.contains(&days) && PRICES.contains(&price),
            "PASS_DAYS must be 7 to 365 and PASS_RUPEES 1 to 15000"
        );
        let (db, b) = db::start(&env::var("DATABASE_URL")?, Board::new(price, days))?;
        (Some(db), b)
    };
    let (sessions, backup) = match &mut db {
        Some(db) => (db::sessions(db.get()?)?, db::backup(db.get()?)?),
        None => (HashMap::new(), 0),
    };
    let (temp, writer) = match env::var("MONGO_URL") {
        Ok(url) if !url.is_empty() => Some(temp::Temp::start(&url).await?),
        _ => None,
    }
    .unzip();
    let app = App {
        work: Arc::default(),
        store: Arc::new(Mutex::new(Store {
            live: HashMap::new(),
            db,
            cache: HashMap::new(),
            limits: HashMap::new(),
            board,
            temp,
            sessions,
            codes: HashMap::new(),
            ticked: 0,
            backup,
            stopping: false,
        })),
        demo,
        sms_per_day: env::var("SMS_PER_DAY").unwrap_or("2000".into()).parse()?,
        test_codes,
        http: reqwest::Client::builder()
            .timeout(Duration::from_secs(12))
            .build()?,
    };
    let mut term = signal(SignalKind::terminate())?;
    if !demo {
        keep(&app, deliver);
        keep(&app, renewals);
    }
    keep(&app, dispatch);
    let router = Router::new()
        .route("/about", get(legal))
        .route("/contact", get(legal))
        .route("/refunds", get(legal))
        .route("/terms", get(legal))
        .route("/privacy", get(legal))
        .route("/trip/{token}", get(trip))
        .route("/pay/{id}", get(pay))
        .route("/api/status", get(status))
        .route("/api/status/backup", get(backup_status))
        .route("/api/session", post(session))
        .route("/api/action", post(action))
        .route("/api/cashfree", post(webhook))
        .layer(DefaultBodyLimit::max(65536))
        .fallback_service(ServeDir::new(
            env::var("WEB_ROOT").unwrap_or("../app/dist".into()),
        ))
        .layer(map_response(headers))
        .layer(from_fn(trace))
        .with_state(app.clone());
    let bind = env::var("BIND").unwrap_or("127.0.0.1:8787".into());
    println!("Rydkro listening at {bind}, demo={demo}");
    let (stop, stopped) = oneshot::channel::<()>();
    let server = axum::serve(
        tokio::net::TcpListener::bind(bind).await?,
        router.into_make_service_with_connect_info::<SocketAddr>(),
    )
    .with_graceful_shutdown(async {
        let _ = stopped.await;
    });
    let mut server = std::pin::pin!(server.into_future());
    tokio::select! {
        done = &mut server => return Ok(done?),
        _ = term.recv() => {}
    }
    println!("Shutting down");
    {
        let mut s = app.lock();
        s.stopping = true;
        for news in s.live.values() {
            news.send_modify(|_| ())
        }
    }
    let _ = stop.send(());
    // Docker kills the server 35 s after the signal (stop_grace_period), so this and the 3 s below must fit in
    let work = timeout(Duration::from_secs(25), async {
        let _ = server.await;
        app.work.write().await
    })
    .await;
    if work.is_err() {
        log("Some work took too long and was cut off");
    }
    app.lock().temp = None;
    if let Some(writer) = writer {
        let _ = timeout(Duration::from_secs(3), writer).await;
    }
    let mut s = app.lock();
    // Closing it frees the dispatcher lock for the next server
    s.db = None;
    // Still holding the store: without a database a late save would report success and write nothing
    std::process::exit(0)
}
async fn dispatch(app: App) {
    loop {
        tokio::time::sleep(Duration::from_secs(1)).await;
        let _work = app.work.read().await;
        let mut s = app.lock();
        if now() % 20 == 0 {
            match s.db.as_mut().map(|db| db.run(db::backup)) {
                Some(Ok(at)) => s.backup = at,
                // The last known time stays and gets older
                Some(Err(e)) => log(format_args!("Database check failed: {e:#}")),
                None => {}
            }
        }
        s.limits.retain(|_, (end, _)| *end > now());
        if app.demo {
            for u in s.board.users.iter_mut() {
                if u.online {
                    u.seen = now()
                }
            }
        }
        if let Err(e) = s.tick(now()) {
            log(format_args!("Dispatch persistence unavailable: {e:#}"));
        }
    }
}
async fn push(app: &App, messages: &[Value]) -> Value {
    let mut req = app
        .http
        .post(providers::at("https://exp.host/--/api/v2/push/send"))
        .json(messages);
    if let Some(token) = env::var("EXPO_ACCESS_TOKEN").ok().filter(|x| !x.is_empty()) {
        req = req.bearer_auth(token)
    }
    match req.send().await {
        Ok(r) => r.json::<Value>().await.unwrap_or_default(),
        Err(_) => Value::Null,
    }
}
async fn deliver(app: App) {
    loop {
        tokio::time::sleep(Duration::from_secs(1)).await;
        let _work = app.work.read().await;
        let t = now();
        let batch = {
            let s = app.lock();
            s.board
                .users
                .iter()
                .filter(|u| !u.token.is_empty())
                .flat_map(|u| {
                    u.inbox
                        .iter()
                        .filter(|n| {
                            !n.sent
                                && n.retry <= t
                                && n.tries < 4
                                && if n.expires > 0 {
                                    n.expires > t && s.board.has_offer(&u.id, &n.ride)
                                } else {
                                    t - n.at < DAY
                                }
                        })
                        .map(move |n| (u.id.clone(), u.token.clone(), n.clone()))
                })
                .take(90)
                .collect::<Vec<_>>()
        };
        if batch.is_empty() {
            continue;
        }
        let messages: Vec<_> = batch
            .iter()
            .map(|(_, token, n)| {
                let (sound, channel) = if REQUESTS.contains(&n.title.as_str()) {
                    ("request.wav", "requests")
                } else {
                    ("default", "rides")
                };
                json!({"to":token,"title":n.title,"body":n.body,"priority":"high","sound":sound,"channelId":channel,"ttl":if n.expires>0{n.expires-t}else{3600},"data":{"ride":n.ride}})
            })
            .collect();
        let mut result = push(&app, &messages).await;
        // Expo refuses a whole batch over one foreign token, so send them one by one
        if result["errors"].is_array() && messages.len() > 1 {
            let mut data = vec![];
            for m in &messages {
                data.push(push(&app, std::slice::from_ref(m)).await["data"][0].clone())
            }
            result = json!({"data":data});
        }
        let mut s = app.lock();
        let mut b = s.board.clone();
        for (i, (uid, token, item)) in batch.iter().enumerate() {
            if let Ok(u) = b.user_mut(uid)
                && u.token == *token
            {
                if let Some(n) = u.inbox.iter_mut().find(|x| {
                    x.at == item.at && x.ride == item.ride && x.body == item.body && !x.sent
                }) {
                    n.sent = result["data"][i]["status"] == "ok";
                    n.tries += 1;
                    n.retry = now() + 3i64.pow(n.tries.into());
                    if result["data"][i]["details"]["error"] == "DeviceNotRegistered" {
                        u.token.clear()
                    }
                }
            }
        }
        if let Err(e) = s.save(b.clone()) {
            log(format_args!("Cannot persist notification tickets: {e:#}"));
            // Remember them anyway, or the same push goes out every second
            s.board = b;
        }
    }
}
/// Takes the next payment when a pass is about to end, and catches news that never arrived
async fn renewals(app: App) {
    loop {
        let subs = app.lock().board.unsettled(now());
        for sub in subs {
            let work = app.work.read().await;
            if let Err(e) = app.sync(&sub).await {
                log(format_args!("Auto-pay {sub}: {e:#}"));
            }
            drop(work);
            tokio::time::sleep(Duration::from_millis(500)).await
        }
        tokio::time::sleep(Duration::from_secs(1800)).await;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn app() -> App {
        App {
            work: Arc::default(),
            store: Arc::new(Mutex::new(Store {
                live: HashMap::new(),
                limits: HashMap::new(),
                db: None,
                cache: HashMap::new(),
                board: Board::new(500, 30),
                temp: None,
                sessions: HashMap::new(),
                codes: HashMap::new(),
                ticked: 0,
                backup: 0,
                stopping: false,
            })),
            demo: false,
            sms_per_day: 2,
            test_codes: false,
            http: reqwest::Client::new(),
        }
    }
    #[test]
    fn the_log_hides_phone_numbers() {
        let text = "Duplicate entry '9876543210' for key 'phone', यश +919876543210";
        let safe = "Duplicate entry '***' for key 'phone', यश +***";
        assert_eq!(mask(text), safe);
        assert_eq!(
            mask("ERROR 1062 (23000) 123456789"),
            "ERROR 1062 (23000) 123456789"
        );
    }
    #[tokio::test]
    async fn only_failed_and_slow_requests_are_logged() {
        let app = app();
        app.lock()
            .sessions
            .insert(digest("x"), ("admin".into(), now() + 60));
        let router = Router::new()
            .route("/trip/{token}", get(trip))
            .route("/api/action", post(action))
            .layer(from_fn(trace))
            .with_state(app.clone());
        let server = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let base = format!("http://{}", server.local_addr().unwrap());
        tokio::spawn(axum::serve(server, router).into_future());
        let act = async |v: Value| {
            let q = app.http.post(format!("{base}/api/action")).bearer_auth("x");
            q.header("x-request-id", "mine")
                .json(&v)
                .send()
                .await
                .unwrap()
        };
        let logged = || LINES.with_borrow_mut(std::mem::take);

        let first: Value = act(json!({"op":"snapshot"})).await.json().await.unwrap();
        let hour = (now() + 19800) / 3600;
        let poll = json!({"op":"snapshot","wait":3,"version":first["version"],"hour":hour});
        let r = act(poll).await;
        assert!(r.headers()["x-request-id"] != "mine");
        assert!(r.json::<Value>().await.unwrap()["unchanged"] == true && logged().is_empty());

        let r = act(json!({"op":"places","query":"secret".repeat(21)})).await;
        let id = r.headers()["x-request-id"].to_str().unwrap().to_string();
        let lines = logged();
        assert_eq!(lines[0], format!("{id} Request failed: Enter a place name"));
        assert!(lines[1].starts_with(&format!("{id} POST /api/action op=places 502 ")));

        let (busy, held) = (app.clone(), Arc::new(std::sync::Barrier::new(2)));
        let there = held.clone();
        std::thread::spawn(move || {
            let _s = busy.lock();
            there.wait();
            std::thread::sleep(Duration::from_millis(2100))
        });
        held.wait();
        let url = format!("{base}/trip/secret?q=secret");
        app.http.get(url).send().await.unwrap();
        let lines = logged();
        assert!(
            lines.len() == 1 && lines[0].contains(" GET /trip/{token} op=- 404 "),
            "{lines:?}"
        );
        assert!(!lines[0].contains("secret"));
    }
    #[test]
    fn a_backup_counts_for_26_hours() {
        let t = now();
        let limit = t - 26 * 3600;
        assert!(recent(t, t) && recent(limit, t));
        assert!(!recent(limit - 1, t) && !recent(0, t));
    }
    #[test]
    fn client_ip_trusts_only_the_proxy_entry() {
        let peer: IpAddr = "10.0.0.1".parse().unwrap();
        let ip = |lines: &[&str], trust| {
            let mut h = HeaderMap::new();
            for x in lines {
                h.append("x-forwarded-for", x.parse().unwrap());
            }
            client_ip(&h, peer, trust).to_string()
        };
        assert_eq!(ip(&["1.1.1.1, 2.2.2.2"], false), "10.0.0.1");
        assert_eq!(ip(&["1.1.1.1, 2.2.2.2"], true), "2.2.2.2");
        assert_eq!(ip(&["1.1.1.1", "2.2.2.2"], true), "2.2.2.2");
        for bad in [&[][..], &[""], &["1.1.1.1, junk"], &["1.1.1.1,"]] {
            assert_eq!(ip(bad, true), "10.0.0.1");
        }
        assert_eq!(ip(&["2001:db8:1:2:3:4:5:6"], true), "2001:db8:1:2::");
        assert_eq!(ip(&["::ffff:2.2.2.2"], true), "2.2.2.2");
    }

    #[tokio::test]
    async fn sign_in_limits() {
        let app = app();
        let from = async |app: &App, peer: &str, v: Value| {
            let peer = ConnectInfo(peer.parse().unwrap());
            let reply = session(State(app.clone()), peer, HeaderMap::new(), Json(v)).await;
            reply.unwrap_or_else(|e| e).status().as_u16()
        };
        let call = async |v: Value| from(&app, "10.0.0.1:9", v).await;
        // Without an SMS relay an allowed send fails with 502; the third is over sms_per_day
        for (phone, status) in [
            ("9000000011", 502),
            ("9000000012", 502),
            ("9000000013", 429),
        ] {
            assert_eq!(call(json!({"mode":"send","phone":phone})).await, status);
        }
        for _ in 3..20 {
            assert!(app.lock().allow("send-10.0.0.1".into(), 20, 60));
        }
        assert_eq!(call(json!({"mode":"send","phone":"9000000001"})).await, 429);
        assert!(app.lock().codes.is_empty());

        let code = |phone: &str| {
            let entry = ("123456".into(), now() + 300, 0);
            app.lock().codes.insert(phone.into(), entry);
        };
        let verify = |phone, code| json!({"mode":"verify","phone":phone,"code":code,"name":"Asha"});
        for _ in 0..10 {
            code("9000000001");
            assert_eq!(call(verify("9000000001", "000000")).await, 401);
        }
        code("9000000001");
        assert_eq!(call(verify("9000000001", "123456")).await, 401);
        code("9000000002");
        assert_eq!(call(verify("9000000002", "123456")).await, 200);

        // Someone else guessing the admin token must not lock the admin out
        for _ in 0..13 {
            app.lock().allow("admin-10.9.9.9".into(), 12, 60);
        }
        assert_eq!(call(json!({"mode":"admin","key":"x"})).await, 401);

        // One address at its daily cap uses up neither the shared one nor a phone's
        let app = App {
            sms_per_day: 300,
            ..self::app()
        };
        for _ in 0..30 {
            assert!(app.lock().allow("send-day-10.0.0.1".into(), 30, DAY));
        }
        let send = json!({"mode":"send","phone":"9000000003"});
        assert_eq!(from(&app, "10.0.0.1:9", send.clone()).await, 429);
        assert!(!app.lock().limits.contains_key("day"));
        assert!(!app.lock().limits.contains_key("day-9000000003"));
        assert_eq!(from(&app, "10.0.0.2:9", send).await, 502);
        let day = |ip: &str| day_ip(ip.parse().unwrap()).to_string();
        assert_eq!(day("2001:db8:1:2::"), "2001:db8:1::");
        assert_eq!(day("10.0.0.1"), "10.0.0.1");
    }
    #[tokio::test]
    async fn codes_show_only_without_an_sms_service() {
        let url = Some("https://sms.example");
        for mode in [None, Some("sandbox")] {
            assert!(test_codes(mode, None).unwrap() && test_codes(mode, Some("")).unwrap());
            assert!(!test_codes(mode, url).unwrap());
        }
        assert!(test_codes(Some("live"), None).is_err());
        assert!(test_codes(Some("live"), Some("")).is_err());
        assert!(test_codes(Some("Live"), None).is_err());
        assert!(!test_codes(Some("live"), url).unwrap());

        let call = async |app: &App, v: Value| {
            let peer = ConnectInfo("10.0.0.1:9".parse().unwrap());
            let reply = session(State(app.clone()), peer, HeaderMap::new(), Json(v)).await;
            let reply = reply.unwrap_or_else(|e| e);
            let status = reply.status().as_u16();
            let body = axum::body::to_bytes(reply.into_body(), 9999).await.unwrap();
            (status, serde_json::from_slice::<Value>(&body).unwrap())
        };
        let send = json!({"mode":"send","phone":"9000000001"});
        let (status, reply) = call(&app(), send.clone()).await;
        assert!(status == 502 && reply["test_code"].is_null());

        let app = App {
            test_codes: true,
            ..app()
        };
        let (status, reply) = call(&app, send.clone()).await;
        let code = reply["test_code"].as_str().unwrap();
        assert!(status == 200 && code == app.lock().codes["9000000001"].0);
        assert_eq!(call(&app, send).await.0, 429);
        let verify =
            |code: &str| json!({"mode":"verify","phone":"9000000001","code":code,"name":"Asha"});
        assert_eq!(call(&app, verify("000000")).await.0, 401);
        assert_eq!(call(&app, verify(code)).await.0, 200);
        assert_eq!(call(&app, verify(code)).await.0, 401);
        assert!(LINES.with_borrow(|x| x.iter().all(|line| !line.contains(code))));
    }
    #[tokio::test]
    async fn without_cashfree_keys_a_pass_is_paid_by_hand_or_not_at_all() {
        let app = app();
        let mut h = HeaderMap::new();
        h.insert("authorization", "Bearer x".parse().unwrap());
        app.lock().remember(digest("x"), "u1".into()).unwrap();
        app.lock().board.add_user(User {
            id: "u1".into(),
            approved: true,
            ..Default::default()
        });
        let pass = async |v: Value| {
            let reply = action(State(app.clone()), h.clone(), Json(v)).await;
            reply.unwrap_or_else(|e| e).status().as_u16()
        };
        for upi in ["", "rydkro@okbank"] {
            app.lock().board.settings.upi = upi.into();
            assert_eq!(pass(json!({"op":"pass"})).await, 400);
            assert!(app.lock().board.payments.is_empty());
        }
        // Paid just before the UPI ID was cleared
        app.lock().board.settings.upi.clear();
        let paid = json!({"op":"pass","paid":true,"amount":500,"days":30});
        assert_eq!((pass(paid.clone()).await, pass(paid).await), (200, 200));
        let s = app.lock();
        assert!(s.board.payments.len() == 1 && s.board.payments[0].url.is_empty());
    }
    #[tokio::test]
    async fn daily_google_limits() {
        let mut app = app();
        let mut h = HeaderMap::new();
        h.insert("authorization", "Bearer x".parse().unwrap());
        app.lock().remember(digest("x"), "u1".into()).unwrap();
        let at = json!({"label":"Home","lat":29.137,"lng":75.73});
        let to = json!({"label":"Station","lat":29.159,"lng":75.711});
        let call = async |app: &App, op: &str| {
            let reply = action(
                State(app.clone()),
                h.clone(),
                Json(json!({"op":op,"from":at,"to":to})),
            )
            .await;
            reply.unwrap_or_else(|e| e).status().as_u16()
        };
        // A pickup outside the zones never reaches Google, so it does not count for the day
        assert_eq!(call(&app, "quote").await, 400);
        assert!(!app.lock().limits.contains_key("u1-quote-day"));
        let zone = rydkro_core::Zone::sample();
        app.lock().board.settings.zones.push(zone);
        // Without a query or a Google key an allowed request fails before it asks Google
        for (op, max, status) in [("quote", 50, 400), ("places", 200, 502)] {
            for _ in 1..max {
                assert!(app.lock().allow(format!("u1-{op}-day"), max, DAY));
            }
            assert_eq!(call(&app, op).await, status);
            assert_eq!(call(&app, op).await, 429);
        }
        // A request over the limit per minute does not count for the day
        let used = || app.lock().limits["u1-quote-day"].1;
        let before = used();
        for _ in 0..20 {
            call(&app, "quote").await;
        }
        assert_eq!(used(), before + 9);
        app.demo = true;
        assert_eq!(call(&app, "quote").await, 400);
    }
    #[test]
    fn sessions_move_with_use_and_end() {
        let app = app();
        let mut h = HeaderMap::new();
        for who in ["u1", "admin"] {
            app.lock().remember(digest(who), who.into()).unwrap();
        }
        let mut seen = |token: &str, left: i64| {
            h.insert("authorization", format!("Bearer {token}").parse().unwrap());
            app.lock().sessions.get_mut(&digest(token)).unwrap().1 = now() + left;
            let who = app.identity(&h);
            (who, app.lock().sessions[&digest(token)].1 - now())
        };
        assert_eq!(seen("u1", DAY), (Some("u1".into()), SESSION));
        assert_eq!(seen("u1", SESSION - 60), (Some("u1".into()), SESSION - 60));
        assert_eq!(seen("u1", 0), (None, 0));
        assert_eq!(seen("admin", 60), (Some("admin".into()), 60));
        app.lock().forget("u1").unwrap();
        assert_eq!(app.lock().sessions.len(), 1);
    }
}
