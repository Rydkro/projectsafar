mod alerts;
mod dispatch;
mod sample;
mod zones;
pub use alerts::Notice;
use serde::{Deserialize, Serialize};
use serde_json::{Value, from_value, json};
pub use zones::Zone;

pub type Result<T> = std::result::Result<T, String>;
fn check(ok: bool, s: &str) -> Result<()> {
    if ok { Ok(()) } else { Err(s.into()) }
}
fn str_at<'a>(v: &'a Value, k: &str) -> &'a str {
    v[k].as_str().unwrap_or_default().trim()
}
fn field(v: &Value, k: &str) -> Result<String> {
    let s = str_at(v, k);
    check(
        !s.is_empty() && s.chars().count() <= 250,
        "Check your input",
    )?;
    Ok(s.into())
}
fn number(v: &Value, k: &str) -> Result<i64> {
    v[k].as_i64().ok_or_else(|| "Enter a whole number".into())
}
fn flag(v: &Value, k: &str) -> Result<bool> {
    v[k].as_bool().ok_or_else(|| "Choose an option".into())
}
fn vehicle(s: &str) -> bool {
    matches!(s, "Bike" | "Auto" | "Cab")
}
#[derive(Serialize, Deserialize, PartialEq, Clone, Debug, Default)]
pub struct Point {
    pub lat: f64,
    pub lng: f64,
    pub label: String,
}
impl Point {
    pub fn km(&self, b: &Self) -> f64 {
        let rad = std::f64::consts::PI / 180.;
        let t = (((self.lat - b.lat) * rad / 2.).sin().powi(2)
            + (rad * self.lat).cos()
                * (rad * b.lat).cos()
                * ((self.lng - b.lng) * rad / 2.).sin().powi(2))
        .clamp(0., 1.);
        12742. * t.sqrt().asin()
    }
    pub fn read(v: &Value) -> Result<Self> {
        let p: Self = from_value(v.clone()).map_err(|_| "Select a place")?;
        check(
            p.lat.abs() <= 90.
                && p.lng.abs() <= 180.
                && p.label.chars().count() <= 250
                && !p.label.trim().is_empty(),
            "Invalid location",
        )?;
        Ok(p)
    }
}
#[derive(Serialize, Deserialize, PartialEq, Clone, Default)]
pub struct User {
    #[serde(default)]
    pub token: String,
    #[serde(default)]
    pub inbox: Vec<Notice>,
    #[serde(default)]
    pub reminded: i64,
    pub id: String,
    pub name: String,
    pub phone: String,
    pub approved: bool,
    pub vendor: String,
    pub trial_used: bool,
    pub trial_end: i64,
    pub vehicle: String,
    pub plate: String,
    pub until: i64,
    pub online: bool,
    pub seen: i64,
    pub pos: Point,
    #[serde(default)]
    pub deleted: bool,
    /// When this person asked to become a rider, 0 once an admin has answered
    #[serde(default)]
    pub applied: i64,
    #[serde(default)]
    pub licence: String,
    /// Totals of the stars on this rider's trips, counted again at every start
    #[serde(skip)]
    pub stars: i64,
    #[serde(skip)]
    pub rated: i64,
}
impl User {
    fn rating(&self) -> Value {
        let n = self.rated.max(1);
        json!({"stars":((self.stars * 10 + n / 2) / n) as f64 / 10.,"count":self.rated})
    }
    fn set_vehicle(&mut self, v: &Value) -> Result<()> {
        let kind = field(v, "vehicle")?;
        check(vehicle(&kind), "Choose a vehicle")?;
        let plate = field(v, "plate")?.to_uppercase();
        check((5..=20).contains(&plate.len()), "Check vehicle number")?;
        self.vehicle = kind;
        self.plate = plate;
        Ok(())
    }
}
#[derive(Serialize, Deserialize, PartialEq, Clone, Default)]
pub struct Route {
    pub meters: i64,
    pub seconds: i64,
    pub line: String,
}
#[derive(Serialize, Deserialize, PartialEq, Clone)]
struct Fare {
    #[serde(default)]
    zone: String,
    #[serde(default)]
    zone_id: String,
    #[serde(default)]
    unit: String,
    #[serde(default)]
    units: i64,
    vehicle: String,
    route: Route,
    amount: i64,
    rate: i64,
    eta: i64,
}
#[derive(Serialize, Deserialize, PartialEq, Clone)]
struct Quote {
    id: String,
    customer: String,
    from: Point,
    to: Point,
    expires: i64,
    options: Vec<Fare>,
}
#[derive(Serialize, Deserialize, PartialEq, Clone)]
pub struct Ride {
    pub id: String,
    customer: String,
    rider: String,
    from: Point,
    to: Point,
    fare: Fare,
    status: String,
    created: i64,
    updated: i64,
    expires: i64,
    declined: Vec<String>,
    pub radius: f64,
    interval: i64,
    steps: Vec<f64>,
    vendor: String,
    #[serde(default)]
    offers: Vec<(String, i64)>,
    #[serde(default)]
    stage: usize,

    #[serde(default)]
    confirm_window: i64,
    #[serde(default)]
    early: bool,
    pin: String,
    failed: i64,
    locked: i64,
    reason: String,
    rating: i64,
    issue: String,
    #[serde(default)]
    reporter: String,
    resolved: bool,
    /// Secret part of the live trip link, empty until someone shares the trip
    #[serde(default)]
    share: String,
}
impl Ride {
    fn active(&self) -> bool {
        matches!(
            self.status.as_str(),
            "searching" | "offered" | "confirming" | "accepted" | "arrived" | "started"
        )
    }
    fn has(&self, id: &str) -> bool {
        self.customer == id || self.rider == id || self.offers.iter().any(|(uid, _)| uid == id)
    }
    fn change(&mut self, s: &str, now: i64) {
        if matches!(s, "cancelled" | "unmatched" | "started") {
            self.pin.clear()
        }
        self.offers.clear();
        self.status = s.into();
        self.updated = now;
        self.expires = 0
    }
    fn complete(&mut self, now: i64) -> Payment {
        self.change("completed", now);
        Payment {
            // Fixed per ride, so retrying a save the database already took updates that row
            id: format!("fare-{}", self.id),
            user: self.rider.clone(),
            amount: self.fare.amount,
            days: 0,
            paid: false,
            created: now,
            url: String::new(),
            ride: self.id.clone(),
            payer: self.customer.clone(),
            vendor: self.vendor.clone(),
            order: String::new(),
            utr: String::new(),
            paid_at: 0,
            settled_at: 0,
            state: "pending".into(),
            attempt: 0,
            extra: vec![],
        }
    }
}
#[derive(Serialize, Deserialize, PartialEq, Clone)]
pub struct Payment {
    pub id: String,
    pub user: String,
    pub amount: i64,
    days: i64,
    pub paid: bool,
    pub created: i64,
    pub url: String,
    pub ride: String,
    pub vendor: String,
    pub payer: String,
    pub order: String,
    pub utr: String,
    pub paid_at: i64,
    pub settled_at: i64,
    pub state: String,
    /// Counts replacement payment links after one expired or was cancelled
    #[serde(default)]
    pub attempt: i64,
    /// Further paid orders on the same fare or pass, which someone must refund
    #[serde(default)]
    pub extra: Vec<String>,
}
impl Payment {
    pub fn link_ids(&self) -> Vec<String> {
        (0..=self.attempt)
            .map(|n| match n {
                0 => self.id.clone(),
                n => format!("{}_{n}", self.id),
            })
            .collect()
    }
}
#[derive(Serialize, Deserialize, Clone, PartialEq)]
#[serde(default)]
pub struct Settings {
    pub zones: Vec<Zone>,
    pub zones_rev: i64,
    pub confirm_seconds: i64,
    pub trial: i64,
    pub pickup_speed: i64,
    pub min_eta: i64,
    pub interval: i64,
    pub steps: Vec<f64>,
    pub quote_ttl: i64,
    pub vehicles: Vec<String>,
    pub bookings: bool,
    pub message: String,
}
impl Default for Settings {
    fn default() -> Self {
        Self {
            zones: vec![],
            zones_rev: 0,
            confirm_seconds: 45,
            trial: 5,
            pickup_speed: 19,
            min_eta: 2,
            interval: 20,
            steps: vec![0.5, 1., 2., 3., 4., 5.],
            quote_ttl: 120,
            vehicles: vec!["Bike".into(), "Auto".into(), "Cab".into()],
            bookings: true,
            message: String::new(),
        }
    }
}
impl Settings {
    /// Minutes a rider this far away needs to reach the pickup
    fn eta(&self, km: f64) -> i64 {
        ((km * 60. / self.pickup_speed as f64).ceil() as i64).max(self.min_eta)
    }
}
#[derive(Serialize, Deserialize, PartialEq, Clone, Default)]
pub struct Board {
    pub settings: Settings,
    pub users: Vec<User>,
    pub rides: Vec<Ride>,
    quotes: Vec<Quote>,
    pub payments: Vec<Payment>,
    pub price: i64,
    pub days: i64,
}
pub struct Context<'a> {
    pub who: &'a str,
    pub now: i64,
    pub id: String,
    pub pin: String,
    pub demo: bool,
    pub routes: Option<(Option<Route>, Option<Route>)>,
}
fn point(lat: f64, lng: f64, label: &str) -> Point {
    Point {
        lat,
        lng,
        label: label.into(),
    }
}
pub fn demo_route(from: &Point, to: &Point) -> Route {
    let m = (from.km(to) * 1.32 * 10.).round() as i64 * 100;
    Route {
        meters: m,
        seconds: m * 60 / 360,
        line: String::new(),
    }
}
pub fn payout(m: i64, rate: i64) -> i64 {
    (m * rate + 999) / 1000
}
impl Board {
    pub fn new(price: i64, days: i64) -> Self {
        Self {
            price,
            days,
            ..Default::default()
        }
    }
    pub fn demo(now: i64) -> Self {
        let mut s = Self::new(500, 30);
        s.settings.zones.push(Zone::sample());
        for (id, name, num, kind, plate, rate, lat, lng) in [
            ("customer", "Yash", "01", "", "", 0, 29.137, 75.73),
            (
                "rider",
                "Aman Singh",
                "02",
                "Bike",
                "HR 20 BK 4826",
                12,
                29.139,
                75.728,
            ),
            (
                "auto",
                "Karan Kumar",
                "03",
                "Auto",
                "HR 20 AU 2461",
                18,
                29.15,
                75.73,
            ),
            (
                "cab",
                "Meera Malik",
                "04",
                "Cab",
                "HR 20 CA 3052",
                26,
                29.126,
                75.721,
            ),
            ("new", "Ravi Kumar", "05", "", "", 0, 29.146, 75.735),
        ] {
            let approved = rate > 0;
            s.users.push(User {
                id: id.into(),
                name: name.into(),
                phone: format!("00000000{num}"),
                approved,
                token: String::new(),
                inbox: vec![],
                reminded: 0,
                vendor: if approved {
                    format!("test_{id}")
                } else {
                    String::new()
                },
                trial_used: approved,
                trial_end: if approved { now + 5 * 86400 } else { 0 },
                vehicle: kind.into(),
                plate: plate.into(),
                until: if approved { now + 5 * 86400 } else { 0 },
                online: approved,
                seen: now,
                pos: point(lat, lng, "Hisar"),
                ..Default::default()
            })
        }
        s
    }
    pub fn count_stars(&mut self) {
        for r in self.rides.iter().filter(|r| r.rating > 0) {
            if let Some(u) = self.users.iter_mut().find(|u| u.id == r.rider) {
                u.stars += r.rating;
                u.rated += 1
            }
        }
    }
    fn owes(&self, who: &str) -> bool {
        self.payments
            .iter()
            .any(|p| p.payer == who && !p.ride.is_empty() && p.state == "pending")
    }
    pub fn user(&self, id: &str) -> Result<&User> {
        self.users
            .iter()
            .find(|x| x.id == id)
            .ok_or_else(|| "Account unavailable".into())
    }
    fn user_mut(&mut self, id: &str) -> Result<&mut User> {
        self.users
            .iter_mut()
            .find(|x| x.id == id)
            .ok_or_else(|| "Account unavailable".into())
    }
    fn busy(&self, id: &str) -> bool {
        self.rides.iter().any(|r| r.active() && r.has(id))
    }
    fn listed(u: &User, t: i64) -> bool {
        u.online && u.approved && u.until > t && u.seen > t - 45 && !u.vendor.is_empty()
    }
    fn occupied(&self) -> std::collections::HashSet<&str> {
        self.rides
            .iter()
            .filter(|r| r.active())
            .flat_map(|r| {
                [r.customer.as_str(), r.rider.as_str()]
                    .into_iter()
                    .chain(r.offers.iter().map(|x| x.0.as_str()))
            })
            .collect()
    }
    pub fn nearby(&self, who: &str, p: &Point, t: i64) -> Value {
        if self.settings.zone(p).is_none() {
            return json!({"count":0,"nearby":[],"unserved":true});
        }
        let busy = self.occupied();
        let mut riders: Vec<_> = self
            .users
            .iter()
            .filter(|u| {
                u.id != who
                    && self.settings.vehicles.contains(&u.vehicle)
                    && Self::listed(u, t)
                    && (u.pos.lat - p.lat).abs() < 0.046
                    && u.pos.km(p) <= 5.
                    && !busy.contains(u.id.as_str())
            })
            .collect();
        let count = riders.len();
        riders.truncate(40);
        json!({"count":count,"nearby":riders.iter().map(|u|json!({"vehicle":u.vehicle,"lat":(u.pos.lat*1000.).round()/1000.,"lng":(u.pos.lng*1000.).round()/1000.})).collect::<Vec<_>>()})
    }
    pub fn settle(&mut self, id: &str, t: i64) -> Result<()> {
        let p = self
            .payments
            .iter()
            .find(|p| p.id == id)
            .ok_or("Unknown payment")?
            .clone();
        if !p.paid {
            if p.ride.is_empty() {
                let u = self.user_mut(&p.user)?;
                u.until = u.until.max(t) + p.days * 86400;
            }
            let x = self.payments.iter_mut().find(|x| x.id == id).unwrap();
            x.paid = true;
            x.paid_at = t;
            x.state = if x.ride.is_empty() {
                "paid"
            } else {
                "settling"
            }
            .into()
        }
        Ok(())
    }
    /// Records the paid orders the gateway reports: the first settles, any other is a double payment.
    pub fn receive(&mut self, id: &str, orders: Vec<String>, t: i64) -> Result<()> {
        if orders.is_empty() {
            return Ok(());
        }
        self.settle(id, t)?;
        let p = self.payments.iter_mut().find(|x| x.id == id).unwrap();
        for o in orders {
            // Paid in cash first, so every online order is one to refund
            if p.order.is_empty() && p.state != "cash" {
                p.order = o
            } else if p.order != o && !p.extra.contains(&o) {
                p.extra.push(o)
            }
        }
        Ok(())
    }
    fn view_ride(&self, r: &Ride, who: &str, t: i64) -> Value {
        let mut v = json!(r);
        if r.status == "offered" {
            v["invited"] = json!(r.offers.len());
            if r.offers.iter().any(|x| x.0 == who) {
                v["rider"] = json!(who);
            }
        }
        if who == r.customer {
            v["fare"].as_object_mut().unwrap().remove("rate");
        }
        if who != "admin" {
            v.as_object_mut().unwrap().remove("reporter");
            // A report can be about the other person, so they learn only that one is open
            if who != r.reporter && !r.issue.is_empty() {
                v["issue"] = json!("Support request open")
            }
        }
        for key in [
            "offers", "pin", "declined", "failed", "locked", "vendor", "steps", "interval", "share",
        ] {
            v.as_object_mut().unwrap().remove(key);
        }
        if who == r.customer && matches!(r.status.as_str(), "accepted" | "arrived") {
            v["pin"] = json!(r.pin)
        }
        if let Ok(u) = self.user(&r.rider) {
            if r.status != "offered" || who == "admin" || who == r.rider {
                v["driver"] = json!({"name":u.name,"plate":u.plate,"rating":u.rating()});
            }
            if matches!(r.status.as_str(), "accepted" | "arrived" | "started") {
                if t - u.seen <= 45 {
                    v["position"] = json!(u.pos);
                    if r.status == "accepted" {
                        let km = u.pos.km(&r.from);
                        v["away"] =
                            json!({"km":(km * 10.).round() / 10.,"min":self.settings.eta(km)})
                    }
                }
                v["driverPhone"] = json!(u.phone)
            }
        }
        if let Ok(u) = self.user(&r.customer) {
            v["passenger"] = json!(u.name);
            if matches!(r.status.as_str(), "accepted" | "arrived" | "started") {
                v["passengerPhone"] = json!(u.phone)
            }
        }
        v
    }
    /// What anyone holding the live trip link may see. An ended trip shows only that it ended.
    pub fn shared(&self, token: &str, t: i64) -> Option<Value> {
        let r = self
            .rides
            .iter()
            .rev()
            .find(|r| !token.is_empty() && r.share == token)?;
        let mut v = json!({"status":r.status,"updated":r.updated});
        if let (true, Ok(u), Ok(c)) = (r.active(), self.user(&r.rider), self.user(&r.customer)) {
            v["passenger"] = json!(c.name);
            v["driver"] = json!(u.name);
            v["vehicle"] = json!(format!("{} · {}", u.vehicle, u.plate));
            v["from"] = json!(r.from.label);
            v["to"] = json!(r.to.label);
            if t - u.seen <= 45 {
                v["position"] = json!(u.pos);
                v["seen"] = json!(u.seen)
            }
        }
        Some(v)
    }
    pub fn snapshot(&self, who: &str, t: i64) -> Result<Value> {
        let admin = who == "admin";
        let mut v = json!({"now":t,"price":self.price,"days":self.days,"settings":self.settings});
        v["rides"] = Value::Array(
            self.rides
                .iter()
                .rev()
                .filter(|r| admin || r.has(who))
                .take(if admin { 1000 } else { 100 })
                .map(|r| self.view_ride(r, who, t))
                .collect(),
        );
        if admin {
            v["users"] = self
                .users
                .iter()
                .filter(|u| !u.deleted)
                .map(|x| x.public(true))
                .collect();
        } else {
            let u = self.user(who)?;
            v["me"] = u.public(false);
            v["settings"].as_object_mut().unwrap().remove("zones");
        }
        v["payments"] = json!(
            self.payments
                .iter()
                .rev()
                .filter(|p| admin || p.user == who || p.payer == who)
                .map(|p| {
                    let mut data = json!(p);
                    for k in ["url", "vendor"] {
                        data.as_object_mut().unwrap().remove(k);
                    }
                    if !admin {
                        data.as_object_mut().unwrap().remove("extra");
                    }
                    data
                })
                .collect::<Vec<_>>()
        );
        Ok(v)
    }

    pub fn act(&mut self, c: Context, v: &Value) -> Result<Value> {
        let Context {
            who,
            now: t,
            id,
            pin,
            demo,
            routes,
        } = c;
        let op = str_at(v, "op");
        let key = str_at(v, "id");
        if who == "admin" {
            match op {
                "announce" => {
                    let title = field(v, "title")?;
                    let body = field(v, "body")?;
                    let audience = field(v, "audience")?;
                    check(
                        matches!(audience.as_str(), "all" | "riders" | "customers"),
                        "Invalid audience",
                    )?;
                    for u in &mut self.users {
                        if audience == "all" || (audience == "riders") == u.approved {
                            u.notify(&title, &body, "", t, 0)
                        }
                    }
                }
                "zone" => {
                    self.settings.save_zone(v, id)?;
                    self.quotes.retain(|q| {
                        self.settings
                            .zone(&q.from)
                            .is_some_and(|z| q.options.iter().all(|f| f.zone_id == z.id))
                    });
                }
                "settings" => {
                    let price = number(v, "price")?;
                    let days = number(v, "days")?;
                    let mut a: Settings =
                        from_value(v["settings"].clone()).map_err(|_| "Check the settings")?;
                    check(
                        (1..=100000).contains(&price)
                            && (1..=365).contains(&days)
                            && (1..=90).contains(&a.pickup_speed)
                            && (1..=30).contains(&a.min_eta)
                            && (0..=365).contains(&a.trial)
                            && a.interval == 20
                            && (30..=600).contains(&a.quote_ttl)
                            && (15..=180).contains(&a.confirm_seconds)
                            && a.message.chars().count() <= 240,
                        "Invalid pricing or time limits",
                    )?;
                    check(
                        !a.steps.is_empty()
                            && a.steps.len() <= 10
                            && a.steps[0] >= 0.1
                            && a.steps.last() == Some(&5.)
                            && a.steps.windows(2).all(|s| s[1] > s[0])
                            && !a.vehicles.is_empty()
                            && a.vehicles.iter().all(|k| vehicle(k)),
                        "Use increasing radii up to 5 km and enable a vehicle",
                    )?;
                    self.price = price;
                    self.days = days;
                    for u in &mut self.users {
                        if !a.vehicles.contains(&u.vehicle) {
                            u.online = false
                        }
                    }
                    a.zones = std::mem::take(&mut self.settings.zones);
                    a.zones_rev = self.settings.zones_rev;
                    self.settings = a;
                }
                "bank" if demo => {
                    let p = self
                        .payments
                        .iter_mut()
                        .find(|x| x.id == key && x.paid && !x.ride.is_empty() && x.utr.is_empty())
                        .ok_or("No pending settlement")?;
                    p.utr = format!("DEMO{}", t);
                    p.settled_at = t;
                    p.state = "settled".into();
                }
                "waive" => {
                    let p = self
                        .payments
                        .iter_mut()
                        .find(|x| x.id == key && !x.ride.is_empty() && x.state == "pending")
                        .ok_or("No unpaid fare")?;
                    p.state = "waived".into();
                }
                "grant" => {
                    check(!self.busy(key), "Finish the current ride first")?;
                    let on = flag(v, "approved")?;
                    let trial = self.settings.trial;
                    let vendor = if demo {
                        format!("test_{key}")
                    } else {
                        str_at(v, "vendor").to_string()
                    };
                    if on {
                        check(
                            !vendor.is_empty()
                                && vendor.len() <= 80
                                && vendor
                                    .chars()
                                    .all(|x| x.is_ascii_alphanumeric() || x == '_' || x == '-')
                                && !self.users.iter().any(|u| u.id != key && u.vendor == vendor),
                            "Enter a unique verified vendor ID",
                        )?;
                    }

                    let u = self.user_mut(key)?;
                    check(!u.deleted, "Account deleted")?;
                    if on {
                        u.set_vehicle(v)?;
                        u.applied = 0;
                        u.vendor = vendor;
                        if !u.trial_used {
                            u.trial_used = true;
                            u.trial_end = t + trial * 86400;
                            u.until = u.trial_end;
                        }
                    }
                    u.approved = on;
                    u.online = false;
                }
                "decline" => {
                    let reason = field(v, "reason")?;
                    let u = self.user_mut(key)?;
                    check(u.applied > 0, "No open application")?;
                    u.applied = 0;
                    u.notify("Rider application not approved", &reason, "", t, 0)
                }
                "resolve" => {
                    let reply = field(v, "reply")?;
                    let r = self
                        .rides
                        .iter_mut()
                        .find(|r| r.id == key)
                        .ok_or("Ride not found")?;
                    check(!r.issue.is_empty() && !r.resolved, "No open issue")?;
                    r.resolved = true;
                    let reporter = r.reporter.clone();
                    // Old reports do not say who wrote them
                    if let Ok(u) = self.user_mut(&reporter) {
                        u.notify("Support replied", &reply, key, t, 0)
                    }
                }
                "cancel" => {
                    let r = self
                        .rides
                        .iter_mut()
                        .find(|r| r.id == key)
                        .ok_or("Ride not found")?;
                    check(
                        r.active() && r.status != "started",
                        "Cannot cancel this trip",
                    )?;
                    r.reason = field(v, "reason")?;
                    r.change("cancelled", t)
                }
                "end" => {
                    let r = self
                        .rides
                        .iter_mut()
                        .find(|r| r.id == key)
                        .ok_or("Ride not found")?;
                    check(r.status == "started", "Only a started ride can be ended")?;
                    let charge = flag(v, "charge")?;
                    r.reason = field(v, "reason")?;
                    if charge {
                        self.payments.push(r.complete(t))
                    } else {
                        r.change("cancelled", t)
                    }
                }
                _ => return Err("Unknown admin action".into()),
            }
            return Ok(json!({}));
        }
        let me = self.user(who)?.clone();
        if matches!(op, "quote" | "book") {
            check(
                !self.owes(who),
                "Pay the previous ride from Payments before booking",
            )?;
            check(self.settings.bookings, "Bookings temporarily paused")?;
        }
        if op == "book" {
            check(
                self.settings
                    .vehicles
                    .iter()
                    .any(|x| x == str_at(v, "vehicle")),
                "Service paused",
            )?;
        }
        match op {
            // Trips and payments stay for the accounts, without the person or the places they went
            "delete" => {
                check(!demo, "Sample accounts cannot be deleted")?;
                check(!self.busy(who), "Finish your current ride first")?;
                check(!self.owes(who), "Pay your last ride from Payments first")?;
                *self.user_mut(who)? = User {
                    id: who.into(),
                    name: "Deleted account".into(),
                    // The database wants a different phone on every row
                    phone: format!("x{}", who.chars().take(15).collect::<String>()),
                    deleted: true,
                    ..Default::default()
                };
                for r in self.rides.iter_mut().filter(|r| r.customer == who) {
                    r.from = point(0., 0., "Removed");
                    r.to = r.from.clone();
                    r.fare.route.line.clear();
                }
                self.quotes.retain(|q| q.customer != who);
            }
            "name" => {
                // Customers check it against the person who picks them up
                check(!me.approved, "Ask support to change a rider’s name")?;
                let name = field(v, "name")?;
                check(name.chars().count() <= 80, "Use a shorter name")?;
                self.user_mut(who)?.name = name;
            }
            "apply" => {
                check(!me.approved, "You are already a rider")?;
                let licence = field(v, "licence")?.to_uppercase();
                let length = licence.chars().filter(|c| c.is_alphanumeric()).count();
                check((8..=20).contains(&length), "Check the licence number")?;
                let u = self.user_mut(who)?;
                u.set_vehicle(v)?;
                u.licence = licence;
                u.applied = t;
            }
            "read" => {
                for n in &mut self.user_mut(who)?.inbox {
                    n.read = true
                }
            }
            "push" => {
                let token = str_at(v, "token");
                check(
                    token.is_empty()
                        || ((token.starts_with("ExponentPushToken[")
                            || token.starts_with("ExpoPushToken["))
                            && token.ends_with(']')
                            && token.len() < 200),
                    "Invalid push token",
                )?;
                if !token.is_empty() {
                    for u in &mut self.users {
                        if u.token == token {
                            u.token.clear()
                        }
                    }
                }
                let u = self.user_mut(who)?;
                u.token = token.into();
                if token.is_empty() {
                    for n in &mut u.inbox {
                        n.sent = true
                    }
                }
            }
            "locate" | "online" => {
                let online = if op == "online" {
                    flag(v, "online")?
                } else {
                    me.online
                };
                if op == "online" {
                    if online {
                        check(
                            me.approved
                                && me.until > t
                                && self.settings.vehicles.contains(&me.vehicle)
                                && !me.vendor.is_empty(),
                            "Check your approval, vehicle and rider pass",
                        )?;
                        check(
                            !self.rides.iter().any(|r| r.customer == who && r.active()),
                            "Finish your current booking first",
                        )?;
                    } else {
                        check(!self.busy(who), "Respond to the active trip first")?;
                    }
                }
                let u = self.user_mut(who)?;
                if op == "locate" || online {
                    u.pos = Point::read(&v["pos"])?;
                    u.seen = t
                }
                u.online = online;
            }
            "rate" | "zone" => return Err("Only admins can set zone prices".into()),
            "quote" => {
                let from = Point::read(&v["from"])?;
                let to = Point::read(&v["to"])?;
                let zone = self
                    .settings
                    .zone(&from)
                    .ok_or("Pickup outside service zones. Choose another pickup.")?;
                let unit = match v.get("unit") {
                    None => "km",
                    Some(x) => x.as_str().unwrap_or(""),
                };
                let units = if v.get("units").is_some() {
                    number(v, "units")?
                } else {
                    1
                };
                check(
                    match unit {
                        "km" => units == 1,
                        "hour" => (1..=24).contains(&units),
                        "day" => (1..=7).contains(&units),
                        _ => false,
                    },
                    "Choose a valid fare duration",
                )?;
                check(from.km(&to) >= 0.05, "Choose a different destination")?;
                let (bike, car) = if let Some(routes) = routes {
                    routes
                } else if demo {
                    let r = demo_route(&from, &to);
                    (Some(r.clone()), Some(r))
                } else {
                    return Err("Route service unavailable".into());
                };
                let mut options = vec![];
                for kind in ["Bike", "Auto", "Cab"] {
                    if !self.settings.vehicles.iter().any(|x| x == kind) {
                        continue;
                    }
                    if let Some(route) = if kind == "Bike" {
                        bike.as_ref()
                    } else {
                        car.as_ref()
                    } {
                        let nearby = self.candidates(who, &from, kind, t, &[], 5.);
                        if let Some(d) = nearby.iter().map(|x| x.1).min_by(f64::total_cmp) {
                            let rate = zone.rate(kind, unit, t);
                            let amount = if unit == "km" {
                                payout(route.meters, rate)
                            } else {
                                rate * units
                            };
                            options.push(Fare {
                                unit: unit.into(),
                                units,
                                zone: zone.name.clone(),
                                zone_id: zone.id.clone(),
                                vehicle: kind.into(),
                                route: route.clone(),
                                rate,
                                amount,
                                eta: self.settings.eta(d),
                            })
                        }
                    }
                }
                check(
                    !options.is_empty(),
                    "No nearby riders for this route. Try again shortly.",
                )?;
                let q = Quote {
                    id,
                    customer: who.into(),
                    from,
                    to,
                    expires: t + self.settings.quote_ttl,
                    options,
                };
                self.quotes.retain(|x| x.customer != who);
                self.quotes.push(q.clone());
                let mut result = json!(q);
                for f in result["options"].as_array_mut().unwrap() {
                    f.as_object_mut().unwrap().remove("rate");
                }
                return Ok(result);
            }
            "book" => {
                if let Some(r) = self.rides.iter().find(|r| r.id == key && r.customer == who) {
                    return Ok(json!({"id":r.id}));
                }
                check(
                    !self.busy(who) && !me.online,
                    "Go offline or finish your current ride",
                )?;
                let q = self
                    .quotes
                    .iter()
                    .find(|x| x.id == key && x.customer == who && x.expires > t)
                    .ok_or("Refresh your fare before booking")?
                    .clone();
                let fare = q
                    .options
                    .into_iter()
                    .find(|x| x.vehicle == str_at(v, "vehicle"))
                    .ok_or("Select an available ride")?;
                self.rides.push(Ride {
                    id: key.into(),
                    rider: String::new(),
                    offers: vec![],
                    stage: 0,

                    confirm_window: self.settings.confirm_seconds,
                    early: false,
                    radius: 0.5,
                    interval: self.settings.interval,
                    steps: self.settings.steps.clone(),
                    vendor: String::new(),
                    customer: who.into(),
                    fare,
                    from: q.from,
                    to: q.to,
                    created: t,
                    updated: t,
                    status: "offered".into(),
                    expires: t,
                    pin,
                    failed: 0,
                    locked: 0,
                    reason: String::new(),
                    rating: 0,
                    issue: String::new(),
                    reporter: String::new(),
                    resolved: false,
                    share: String::new(),
                    declined: vec![],
                });
                self.wave(self.rides.len() - 1, t, false);
                self.quotes.retain(|x| x.id != key);
            }
            "pass" => {
                check(me.approved, "Rider access required")?;
                if let Some(p) = self.payments.iter().rev().find(|p| {
                    p.user == who
                        && p.ride.is_empty()
                        && !p.paid
                        && p.state == "pending"
                        && t - p.created < 1800
                }) {
                    return Ok(json!(p));
                }
                let p = Payment {
                    id,
                    user: who.into(),
                    amount: self.price,
                    days: self.days,
                    paid: false,
                    created: t,
                    url: String::new(),
                    ride: String::new(),
                    vendor: String::new(),
                    payer: who.into(),
                    order: String::new(),
                    utr: String::new(),
                    paid_at: 0,
                    settled_at: 0,
                    state: "pending".into(),
                    attempt: 0,
                    extra: vec![],
                };
                self.payments.push(p.clone());
                return Ok(json!(p));
            }
            "fare" => {
                let p = self
                    .payments
                    .iter()
                    .find(|p| {
                        !key.is_empty()
                            && p.ride == key
                            && p.payer == who
                            && !p.paid
                            && p.state == "pending"
                    })
                    .ok_or("No payment due")?;
                return Ok(json!(p));
            }
            // The whole fare is the rider's own, so only they can say that it arrived
            "cash" => {
                let p = self
                    .payments
                    .iter_mut()
                    .find(|p| {
                        !key.is_empty() && p.ride == key && p.user == who && p.state == "pending"
                    })
                    .ok_or("No payment due")?;
                p.paid = true;
                p.paid_at = t;
                p.state = "cash".into();
            }
            "simulate" if demo => {
                check(
                    self.payments.iter().any(|p| p.payer == who && p.id == key),
                    "Unknown payment",
                )?;
                self.settle(key, t)?;
            }
            _ => {
                let i = self
                    .rides
                    .iter()
                    .position(|r| r.id == key && r.has(who))
                    .ok_or("Ride unavailable")?;
                let r = &mut self.rides[i];
                let driver = r.rider == who;
                match (op, r.status.as_str(), driver) {
                    ("reject", "offered", false) if who != r.customer => {
                        r.offers.retain(|x| x.0 != who);
                        r.declined.push(who.into());
                        if r.offers.is_empty() {
                            self.wave(i, t, true)
                        }
                    }
                    ("accept", "offered", false) if r.expires > t && Self::listed(&me, t) => {
                        check(r.offers.iter().any(|x| x.0 == who), "Offer expired")?;
                        check(me.pos.km(&r.from) <= r.radius, "Outside search radius")?;
                        r.vendor = me.vendor;
                        r.rider = who.into();
                        r.change("confirming", t);
                        r.expires = t + r.confirm_window;
                    }
                    ("confirm", "confirming", false) if who == r.customer && t < r.expires => {
                        check(
                            number(v, "amount")? == r.fare.amount,
                            "Review the final fare",
                        )?;
                        r.change("accepted", t);
                    }
                    ("arrive", "accepted", true) => r.change("arrived", t),
                    ("start", "arrived", true) => {
                        check(r.locked <= t, "Too many attempts. Wait one minute.")?;
                        if str_at(v, "pin") != r.pin {
                            r.failed += 1;
                            if r.failed % 5 == 0 {
                                r.locked = t + 60
                            }
                            return Ok(json!({"warning":"Incorrect trip PIN"}));
                        }
                        r.change("started", t)
                    }
                    ("finish", "started", true) => {
                        r.early = !demo && (me.seen < t - 45 || me.pos.km(&r.to) > 0.25);
                        if r.early {
                            r.reason = field(v, "reason")
                                .map_err(|_| "Confirm the early stop and reason")?;
                        }
                        self.payments.push(r.complete(t))
                    }
                    ("cancel", "searching" | "offered", false) if who == r.customer => {
                        r.reason = field(v, "reason")?;
                        r.change("cancelled", t)
                    }
                    ("cancel", "confirming" | "accepted" | "arrived", _) => {
                        r.reason = field(v, "reason")?;
                        r.change("cancelled", t)
                    }
                    ("review", "completed", false) => {
                        let n = number(v, "rating")?;
                        check(r.rating == 0 && (1..=5).contains(&n), "Invalid rating")?;
                        r.rating = n;
                        let rider = r.rider.clone();
                        let u = self.user_mut(&rider)?;
                        u.stars += n;
                        u.rated += 1
                    }
                    ("share", "accepted" | "arrived" | "started", _) => {
                        if r.share.is_empty() {
                            r.share = id
                        }
                        return Ok(json!({"token":r.share}));
                    }
                    ("report", _, _) => {
                        check(r.issue.is_empty() || r.resolved, "An issue is already open")?;
                        r.issue = field(v, "issue")?;
                        r.reporter = who.into();
                        r.resolved = false
                    }
                    _ => return Err("This ride has changed. Check its current status.".into()),
                }
            }
        }
        Ok(json!({}))
    }
}
#[cfg(target_arch = "wasm32")]
mod browser {
    use super::*;
    use std::cell::RefCell;
    thread_local! {static GAME:RefCell<Option<Board>>=const{RefCell::new(None)};static INPUT:RefCell<Vec<u8>>=const{RefCell::new(vec![])};static OUTPUT:RefCell<Vec<u8>>=const{RefCell::new(vec![])};}
    #[unsafe(no_mangle)]
    pub extern "C" fn reserve(len: usize) -> *mut u8 {
        INPUT.with_borrow_mut(|b| {
            b.resize(len, 0);
            b.as_mut_ptr()
        })
    }
    #[unsafe(no_mangle)]
    pub extern "C" fn size() -> usize {
        OUTPUT.with_borrow(|b| b.len())
    }
    fn invoke(v: Value) -> Result<Value> {
        let who = str_at(&v, "who");
        let t = number(&v, "time")?;
        GAME.with_borrow_mut(|game| {
            if v["op"] == "reset" {
                *game = None
            }
            let b = game.get_or_insert_with(|| Board::sample(t));
            for u in &mut b.users {
                if u.online {
                    u.seen = t
                }
            }
            if b.due(t) {
                let old = b.clone();
                b.tick(t);
                b.changes(&old, t);
            }
            if v["op"] == "nearby" {
                return Ok(b.nearby(who, &Point::read(&v["pos"])?, t));
            }
            if matches!(str_at(&v, "op"), "snapshot" | "reset") {
                return b.snapshot(who, t);
            }
            let mut next = b.clone();
            let result = next.act(
                Context {
                    who,
                    now: t,
                    id: field(&v, "nonce")?,
                    pin: field(&v, "secret")?,
                    demo: true,
                    routes: None,
                },
                &v,
            )?;
            next.changes(b, t);
            *b = next;
            Ok(result)
        })
    }
    #[unsafe(no_mangle)]
    pub extern "C" fn run() -> *const u8 {
        let data = INPUT.with_borrow(|b| serde_json::from_slice(b).unwrap_or_default());
        let result = invoke(data).unwrap_or_else(|e| json!({"error":e}));
        OUTPUT.with_borrow_mut(|b| {
            *b = serde_json::to_vec(&result).unwrap();
            b.as_ptr()
        })
    }
}
impl Board {
    pub fn has_offer(&self, who: &str, id: &str) -> bool {
        self.rides.iter().any(|r| {
            r.id == id
                && ((r.status == "offered" && r.offers.iter().any(|x| x.0 == who))
                    || (r.status == "confirming" && r.customer == who))
        })
    }
}

#[cfg(test)]
mod tests;
