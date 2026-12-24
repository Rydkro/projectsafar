use anyhow::{Context as _, Result, ensure};
use axum::{
    Json, Router,
    body::Bytes,
    extract::{ConnectInfo, DefaultBodyLimit, Path, State},
    http::{HeaderMap, HeaderValue, StatusCode},
    middleware::map_response,
    response::{Html, IntoResponse, Response},
    routing::{get, post},
};
use hmac::{Hmac, Mac};
use rydkro_core::{Board, Context, Payment, Point, User};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{
    collections::HashMap,
    env,
    net::{IpAddr, Ipv6Addr, SocketAddr},
    sync::{Arc, Mutex},
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use tower_http::services::ServeDir;

mod db;
mod providers;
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
    eprintln!("Request failed: {e:#}");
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
type Reply = std::result::Result<Response, Response>;

struct Store {
    version: u64,
    limits: HashMap<String, (i64, u32)>,
    db: Option<db::Db>,
    cache: HashMap<String, (i64, Point, Value)>,
    board: Board,
    sessions: HashMap<String, (String, i64)>,
    codes: HashMap<String, (String, i64, i32)>,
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
            db::persist(db.get()?, &self.board, &b)?;
        }
        if self.board.rides != b.rides
            || self.board.users != b.users
            || self.board.settings != b.settings
        {
            self.cache.clear();
        }
        if self.board.users != b.users
            || self.board.rides != b.rides
            || self.board.payments != b.payments
            || self.board.settings != b.settings
            || self.board.price != b.price
            || self.board.days != b.days
        {
            self.version += 1;
        }
        self.board = b;
        Ok(())
    }
    fn tick(&mut self, t: i64) -> Result<()> {
        if self.board.due(t) {
            let mut b = self.board.clone();
            b.tick(t);
            self.save(b)?;
        }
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
            db::remember(db.get()?, &key, &uid, end)?;
        }
        self.sessions.insert(key, (uid, end));
        Ok(())
    }
    /// Ends one session, or all of an account's
    fn forget(&mut self, id: &str) -> Result<()> {
        self.sessions.retain(|key, (uid, _)| key != id && uid != id);
        if let Some(db) = &mut self.db {
            db::forget(db.get()?, id)?;
        }
        Ok(())
    }
}
#[derive(Clone)]
struct App {
    store: Arc<Mutex<Store>>,
    demo: bool,
    sms_per_day: u32,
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
                eprintln!("Cannot extend a session: {e:#}");
            }
        }
        Some(uid)
    }
    async fn reconcile(&self, p: Payment) -> Reply {
        // No link yet means nobody can have paid
        if !p.url.is_empty() {
            let orders = providers::orders(&self.http, &p).await.map_err(failed)?;
            let mut s = self.lock();
            let mut b = s.board.clone();
            b.receive(&p.id, orders, now()).map_err(invalid)?;
            s.save(b).map_err(failed)?;
        }
        let p = self
            .lock()
            .board
            .payments
            .iter()
            .find(|x| x.id == p.id)
            .cloned()
            .ok_or_else(|| invalid("Unknown payment"))?;
        if p.paid && !p.ride.is_empty() && !p.order.is_empty() && p.utr.is_empty() {
            if let Some(utr) = providers::recon(&self.http, &p).await.map_err(failed)? {
                let mut s = self.lock();
                let mut b = s.board.clone();
                let x = b.payments.iter_mut().find(|x| x.id == p.id).unwrap();
                x.utr = utr;
                x.settled_at = now();
                x.state = "settled".into();
                s.save(b).map_err(failed)?;
            }
        }
        Ok(ok(json!({"paid":p.paid})))
    }
    /// A link that expired or was cancelled can never be paid, so move the fare to a new one.
    async fn renew(&self, p: Payment) -> std::result::Result<Payment, Response> {
        if p.url.is_empty() || !providers::dead(&self.http, &p).await {
            return Ok(p);
        }
        self.reconcile(p.clone()).await?;
        let mut s = self.lock();
        let mut b = s.board.clone();
        let x = b.payments.iter_mut().find(|x| x.id == p.id).unwrap();
        if x.paid {
            return Err(invalid("This fare is already paid"));
        }
        // A second tap may have moved it already
        if x.attempt == p.attempt {
            x.attempt += 1;
            x.url.clear();
        }
        let x = x.clone();
        s.save(b).map_err(failed)?;
        Ok(x)
    }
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
            if !s.allow(format!("day-{phone}"), 10, DAY) {
                return Err(tomorrow());
            }
            if !s.allow("day".into(), a.sms_per_day, DAY) {
                eprintln!("Sign-in codes stopped: SMS_PER_DAY reached");
                return Err(tomorrow());
            }
            s.codes.insert(phone.into(), (code.clone(), t + 300, 0));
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
        if name.is_empty() || name.chars().count() > 80 {
            return Err(invalid("Enter your name"));
        }
        let mut uid = account_id(phone);
        // A deleted account keeps its ID for its old trips, so the same phone moves to the next one
        while s.board.user(&uid).is_ok() {
            uid = account_id(&uid);
        }
        let mut b = s.board.clone();
        b.users.push(User {
            id: uid.clone(),
            phone: phone.into(),
            name: name.into(),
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
    let bucket = match op {
        "places" => ("search", 45),
        "quote" => ("quote", 12),
        "verify" | "fare" | "pass" => ("pay", 10),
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
    if op == "logout" && who != "admin" {
        let mut s = a.lock();
        let mut b = s.board.clone();
        if let Some(u) = b.users.iter_mut().find(|x| x.id == who) {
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
    if op == "metrics" && who == "admin" && a.demo {
        let Ok(url) = env::var("LOCAL_METRICS_URL") else {
            let mut s = a.lock();
            let db = s.db.as_mut().ok_or_else(|| invalid("Analytics offline"))?;
            return Ok(ok(db.get().and_then(db::activity).map_err(failed)?));
        };
        let resp = a
            .http
            .get(url)
            .timeout(Duration::from_secs(2))
            .send()
            .await
            .map_err(failed)?
            .error_for_status()
            .map_err(failed)?;
        return Ok(ok(resp.json::<Value>().await.map_err(failed)?));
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
    if op == "grant" && who == "admin" && !a.demo && v["approved"] == true {
        providers::validate_vendor(&a.http, v["vendor"].as_str().unwrap_or(""))
            .await
            .map_err(|_| invalid("Cashfree vendor must be active"))?
    }
    if op == "snapshot" {
        let mut s = a.lock();
        s.tick(now()).map_err(failed)?;
        if v["version"].as_u64() == Some(s.version)
            && v["hour"].as_i64() == Some((now() + 19800) / 3600)
        {
            return Ok(ok(json!({"unchanged":true,"now":now()})));
        }
        let mut data = s.board.snapshot(&who, now()).map_err(invalid)?;
        data["version"] = json!(s.version);
        return Ok(ok(data));
    }
    if op == "places" && !a.demo {
        return Ok(ok(providers::places(&a.http, &v).await.map_err(failed)?));
    }
    if op == "verify" && !a.demo {
        let p = a
            .lock()
            .board
            .payments
            .iter()
            .find(|p| p.id == v["id"] && (p.user == who || p.payer == who || who == "admin"))
            .cloned()
            .ok_or_else(|| invalid("Unknown payment"))?;
        return a.reconcile(p).await;
    }
    let routes = if op == "quote" && !a.demo {
        let from = Point::read(&v["from"]).map_err(invalid)?;
        let to = Point::read(&v["to"]).map_err(invalid)?;
        if a.lock().board.settings.zone(&from).is_none() {
            return Err(invalid(
                "Pickup outside service zones. Choose another pickup.",
            ));
        }
        Some(
            providers::routes(&a.http, &from, &to)
                .await
                .map_err(|_| invalid("Route unavailable. Check the locations or try later."))?,
        )
    } else {
        None
    };
    let result = {
        let mut s = a.lock();
        let t = now();
        let ticked = s.tick(t);
        // These save nothing, so a database outage must not make online riders look gone
        if !matches!(op, "locate" | "heartbeat") {
            ticked.map_err(failed)?;
        }
        if op == "locate" {
            s.version += 1;
            return Ok(ok(s
                .board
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
                .map_err(invalid)?));
        }
        if op == "heartbeat" {
            let u = s
                .board
                .users
                .iter_mut()
                .find(|u| u.id == who)
                .ok_or_else(|| invalid("No user"))?;
            let stale = u.seen <= t - 45;
            if !stale {
                u.seen = t;
            }
            return Ok(ok(json!({"stale":stale})));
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
        s.save(b).map_err(failed)?;
        if op == "delete" {
            s.forget(&who).map_err(failed)?;
        }
        data
    };
    if matches!(op, "pass" | "fare") && !a.demo {
        let mut p: Payment = serde_json::from_value(result).map_err(failed)?;
        if op == "fare" {
            p = a.renew(p).await?;
        }
        if p.url.is_empty() {
            let user = a.lock().board.user(&who).map_err(invalid)?.clone();
            p.url = providers::checkout(&a.http, &p, &user)
                .await
                .map_err(failed)?;
            let mut s = a.lock();
            let mut b = s.board.clone();
            if let Some(item) = b.payments.iter_mut().find(|x| x.id == p.id) {
                item.url = p.url.clone();
            }
            s.save(b).map_err(failed)?;
        }
        return Ok(ok(json!(p)));
    }
    Ok(ok(result))
}
async fn webhook(State(a): State<App>, h: HeaderMap, body: Bytes) -> Reply {
    if a.demo {
        return Err(invalid("Disabled"));
    }
    let (link, paid) = providers::webhook(&h, &body).map_err(|_| invalid("Invalid webhook"))?;
    let id = link.split('_').next().unwrap_or_default();
    let p = a
        .lock()
        .board
        .payments
        .iter()
        .find(|p| p.id == id)
        .cloned()
        .ok_or_else(|| invalid("Unknown payment"))?;
    let id = p.id.clone();
    let reply = a.reconcile(p).await?;
    // An error makes Cashfree send the event again
    if paid && !a.lock().board.payments.iter().any(|x| x.id == id && x.paid) {
        return Err(failed("Payment event arrived before its order"));
    }
    Ok(reply)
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
/// The page behind a shared trip link. Names and places come from people, so every value is escaped.
async fn trip(State(a): State<App>, Path(token): Path<String>) -> Response {
    let Some(v) = a.lock().board.shared(&token, now()) else {
        let body = "<h1>This link does not work</h1><p>Ask for a new one.</p>";
        return (StatusCode::NOT_FOUND, Html(trip_page("", body))).into_response();
    };
    let text = |key: &str| {
        let s = v[key].as_str().unwrap_or_default();
        s.replace('&', "&amp;")
            .replace('<', "&lt;")
            .replace('>', "&gt;")
    };
    let time = |key: &str| {
        let m = (v[key].as_i64().unwrap_or(0) + 19800) / 60 % 1440;
        let half = if m < 720 { "am" } else { "pm" };
        format!("{}:{:02} {half}", (m / 60 + 11) % 12 + 1, m % 60)
    };
    let status = text("status");
    if v["driver"].is_null() {
        let how = if status == "completed" {
            "ended"
        } else {
            "was cancelled"
        };
        let body = format!("<h1>This ride {how}</h1><p>At {}.</p>", time("updated"));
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
        "<h1>{}’s ride</h1><p><b>{state}</b></p><p><small>From</small>{}<small>To</small>{}</p><p><small>Rider</small>{}<br />{}</p>{place}<a href=\"tel:112\">Emergency · Call 112</a><small>This page updates by itself until the ride ends.</small>",
        text("passenger"),
        text("from"),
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
fn trip_page(refresh: &str, body: &str) -> String {
    include_str!("../trip.html")
        .replace("{refresh}", refresh)
        .replace("{body}", body)
}
async fn privacy() -> Html<String> {
    let text = |key| env::var(key).unwrap_or("Rydkro demo".into());
    Html(
        include_str!("../privacy.html")
            .replace("{company}", &text("COMPANY_NAME"))
            .replace("{email}", &text("SUPPORT_EMAIL")),
    )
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
        r.headers_mut().insert(k, HeaderValue::from_static(v));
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
            eprintln!("A background job crashed. Starting it again.");
            tokio::time::sleep(Duration::from_secs(5)).await;
        }
    });
}
#[tokio::main]
async fn main() -> Result<()> {
    let demo = env::var("DEMO").as_deref() == Ok("1");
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
                for u in &mut b.users {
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
        for key in ["COMPANY_NAME", "SUPPORT_EMAIL"] {
            ensure!(env::var(key).is_ok_and(|x| !x.is_empty()), "Set {key}");
        }
        let price = env::var("PASS_RUPEES")
            .unwrap_or("500".into())
            .parse::<i64>()?;
        let days = env::var("PASS_DAYS")
            .unwrap_or("30".into())
            .parse::<i64>()?;
        ensure!((1..=365).contains(&days) && (1..=100000).contains(&price));
        let (db, b) = db::start(&env::var("DATABASE_URL")?, Board::new(price, days))?;
        (Some(db), b)
    };
    let sessions = match &mut db {
        Some(db) => db::sessions(db.get()?)?,
        None => HashMap::new(),
    };
    let app = App {
        store: Arc::new(Mutex::new(Store {
            // Starts from the clock so a client's version from before a restart never matches
            version: now() as u64 * 1000,
            db,
            cache: HashMap::new(),
            limits: HashMap::new(),
            board,
            sessions,
            codes: HashMap::new(),
        })),
        demo,
        sms_per_day: env::var("SMS_PER_DAY").unwrap_or("2000".into()).parse()?,
        http: reqwest::Client::builder()
            .timeout(Duration::from_secs(12))
            .build()?,
    };
    if !demo {
        keep(&app, deliver);
        keep(&app, settlements);
    }
    keep(&app, dispatch);
    let router = Router::new()
        .route("/privacy", get(privacy))
        .route("/trip/{token}", get(trip))
        .route("/api/status", get(status))
        .route("/api/session", post(session))
        .route("/api/action", post(action))
        .route("/api/cashfree", post(webhook))
        .layer(DefaultBodyLimit::max(65536))
        .fallback_service(ServeDir::new(
            env::var("WEB_ROOT").unwrap_or("../app/dist".into()),
        ))
        .layer(map_response(headers))
        .with_state(app);
    let bind = env::var("BIND").unwrap_or("127.0.0.1:8787".into());
    println!("Rydkro listening at {bind}, demo={demo}");
    axum::serve(
        tokio::net::TcpListener::bind(bind).await?,
        router.into_make_service_with_connect_info::<SocketAddr>(),
    )
    .await?;
    Ok(())
}
async fn dispatch(app: App) {
    loop {
        tokio::time::sleep(Duration::from_secs(1)).await;
        let mut s = app.lock();
        if now() % 20 == 0 {
            if let Some(Err(e)) = s.db.as_mut().map(|db| db.get().map(|_| ())) {
                eprintln!("Database check failed: {e:#}");
            }
        }
        s.limits.retain(|_, (end, _)| *end > now());
        if app.demo {
            for u in &mut s.board.users {
                if u.online {
                    u.seen = now()
                }
            }
        }
        if s.tick(now()).is_err() {
            eprintln!("Dispatch persistence unavailable");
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
        let messages:Vec<_>=batch.iter().map(|(_,token,n)|json!({"to":token,"title":n.title,"body":n.body,"priority":"high","sound":if n.title=="New ride request"{"request.wav"}else{"default"},"channelId":if n.title=="New ride request"{"requests"}else{"rides"},"ttl":if n.expires>0{n.expires-t}else{3600},"data":{"ride":n.ride}})).collect();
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
            if let Some(u) = b
                .users
                .iter_mut()
                .find(|u| u.id == *uid && u.token == *token)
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
            eprintln!("Cannot persist notification tickets: {e:#}");
            // Remember them anyway, or the same push goes out every second
            s.board = b;
        }
    }
}
async fn settlements(app: App) {
    loop {
        tokio::time::sleep(Duration::from_secs(1800)).await;
        let items = app
            .lock()
            .board
            .payments
            .iter()
            // Cash without a link has nothing to ask Cashfree about
            .filter(|p| !p.url.is_empty())
            .filter(|p| {
                if p.paid {
                    !p.ride.is_empty()
                        && p.utr.is_empty()
                        && now() - p.paid_at >= 900
                        && now() - p.paid_at < 30 * DAY
                } else {
                    // Catches payments whose webhook never arrived; links live 30 days
                    now() - p.created < 32 * DAY
                }
            })
            .cloned()
            .collect::<Vec<_>>();
        for p in items {
            let _ = app.reconcile(p).await;
            tokio::time::sleep(Duration::from_millis(500)).await
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn app() -> App {
        App {
            store: Arc::new(Mutex::new(Store {
                version: 0,
                limits: HashMap::new(),
                db: None,
                cache: HashMap::new(),
                board: Board::new(500, 30),
                sessions: HashMap::new(),
                codes: HashMap::new(),
            })),
            demo: false,
            sms_per_day: 2,
            http: reqwest::Client::new(),
        }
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
        let call = async |v: Value| {
            let peer = ConnectInfo("10.0.0.1:9".parse().unwrap());
            let reply = session(State(app.clone()), peer, HeaderMap::new(), Json(v)).await;
            reply.unwrap_or_else(|e| e).status().as_u16()
        };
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
        let verify = |phone, code| json!({"mode":"verify","phone":phone,"code":code,"name":"A"});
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
