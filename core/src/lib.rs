mod alerts;
mod autopay;
mod dispatch;
mod row;
mod sample;
mod zones;
pub use alerts::{Notice, REQUESTS};
pub use autopay::{Bill, Next};
pub use row::{List, Row};
use serde::{Deserialize, Serialize};
use serde_json::{Value, from_value, json};
use std::collections::{HashMap, HashSet};
pub use zones::Zone;

pub type Result<T> = std::result::Result<T, String>;
/// UPI AutoPay needs a PIN for every payment above ₹15,000
pub const PRICES: std::ops::RangeInclusive<i64> = 1..=15000;
/// Each payment is announced a day ahead, so a pass must last a few days
pub const DAYS: std::ops::RangeInclusive<i64> = 7..=365;
const ANSWER: &str = "Say if you received your last fare first. See Payments.";
fn check(ok: bool, s: &str) -> Result<()> {
    if ok { Ok(()) } else { Err(s.into()) }
}
fn str_at<'a>(v: &'a Value, k: &str) -> &'a str {
    v[k].as_str().unwrap_or_default().trim()
}
fn field(v: &Value, k: &str) -> Result<String> {
    let s = str_at(v, k);
    check(
        !s.is_empty()
            && s.chars().count() <= 250
            && !s.chars().any(|c| c.is_control() && c != '\n'),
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
/// name@bank, as every UPI app shows it
fn upi(s: &str) -> Result<String> {
    let s = s.trim().to_lowercase();
    let good = s.split_once('@').is_some_and(|(name, bank)| {
        (2..=100).contains(&name.len())
            && (2..=30).contains(&bank.len())
            && name
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || "._-".contains(c))
            && bank.chars().all(|c| c.is_ascii_alphanumeric())
    });
    check(good, "Check your UPI ID, for example name@bank")?;
    Ok(s)
}
/// Customers and riders recognise each other by it, so it needs real letters, in any script
pub fn person(s: &str) -> Result<String> {
    let s = s.trim();
    let bad = |c: char| c.is_control() || c.is_ascii_digit() || "<>@/\\{}[]".contains(c);
    check(
        s.chars().filter(|c| c.is_alphabetic()).count() >= 2 && !s.chars().any(bad),
        "Enter your name in letters",
    )?;
    check(s.chars().count() <= 80, "Use a shorter name")?;
    Ok(s.into())
}
/// The groups of letters (true) and digits in a number on a plate or licence, None if it has other signs
fn groups(s: &str, between: &str) -> Option<Vec<(bool, usize)>> {
    let mut all: Vec<(bool, usize)> = vec![];
    for c in s.chars().filter(|c| !between.contains(*c)) {
        if !c.is_ascii_alphanumeric() {
            return None;
        }
        match all.last_mut() {
            Some((letters, n)) if *letters == c.is_ascii_alphabetic() => *n += 1,
            _ => all.push((c.is_ascii_alphabetic(), 1)),
        }
    }
    Some(all)
}
/// HR 20 AB 1234, HR 20 1234 or the national 22 BH 1234 AB
fn plate(s: &str) -> bool {
    match groups(s, " -").as_deref() {
        Some([(true, 2), (false, 1..=2), (true, 1..=3), (false, 1..=4)]) => true,
        Some([(true, 2), (false, 2..=6)]) => true,
        Some([(false, 2), (true, 2), (false, 4), (true, 1..=2)]) => s.contains("BH"),
        _ => false,
    }
}
/// Two letters for the state first. The rest differs between states and years
fn licence(s: &str) -> bool {
    groups(s, " -/").is_some_and(|all| {
        let count = |letters| {
            let same = all.iter().filter(|g| g.0 == letters);
            same.map(|g| g.1).sum::<usize>()
        };
        matches!(all[..], [(true, 2), (false, _), ..])
            && (8..=20).contains(&(count(true) + count(false)))
            && count(false) >= 6
    })
}
fn vehicle(s: &str) -> bool {
    matches!(s, "Bike" | "Auto" | "Cab")
}
fn mobile(s: &str) -> bool {
    s.len() == 10 && s.starts_with(['6', '7', '8', '9']) && s.bytes().all(|c| c.is_ascii_digit())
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
    /// Where customers pay this rider directly
    #[serde(default)]
    pub upi: String,
    /// The payment that started the running auto-pay, empty when it is off
    #[serde(default)]
    pub autopay: String,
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
    /// The same for the stars riders gave this person as a customer
    #[serde(skip)]
    pub guest_stars: i64,
    #[serde(skip)]
    pub guest_rated: i64,
}
fn average(stars: i64, count: i64) -> Value {
    let n = count.max(1);
    json!({"stars":((stars * 10 + n / 2) / n) as f64 / 10.,"count":count})
}
impl User {
    fn rating(&self) -> Value {
        average(self.stars, self.rated)
    }
    fn guest_rating(&self) -> Value {
        average(self.guest_stars, self.guest_rated)
    }
    fn set_vehicle(&mut self, v: &Value) -> Result<()> {
        let kind = field(v, "vehicle")?;
        check(vehicle(&kind), "Choose a vehicle")?;
        let number = field(v, "plate")?.to_uppercase();
        check(
            number.len() <= 20 && plate(&number),
            "Check the vehicle number, for example HR 20 AB 1234",
        )?;
        self.vehicle = kind;
        self.plate = number;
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
    #[serde(default)]
    via: Vec<Point>,
    to: Point,
    expires: i64,
    options: Vec<Fare>,
    #[serde(default)]
    parcel: bool,
}
#[derive(Serialize, Deserialize, PartialEq, Clone)]
pub struct Ride {
    pub id: String,
    customer: String,
    rider: String,
    from: Point,
    /// Stops between pickup and destination, in order
    #[serde(default)]
    via: Vec<Point>,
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
    /// Stars the rider gave the customer
    #[serde(default)]
    guest: i64,
    issue: String,
    #[serde(default)]
    reporter: String,
    resolved: bool,
    /// Secret part of the live trip link, empty until someone shares the trip
    #[serde(default)]
    share: String,
    #[serde(default)]
    parcel: bool,
    /// Phone of whoever gets the parcel, empty if the customer gave none
    #[serde(default)]
    receiver: String,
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
    /// Looks for another rider at the same fare
    fn again(&mut self, now: i64) {
        self.declined.push(std::mem::take(&mut self.rider));
        self.change("offered", now);
        self.created = now;
        self.stage = 0;
        self.reason.clear();
        self.share.clear()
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
            order: String::new(),
            paid_at: 0,
            state: "pending".into(),
            sub: String::new(),
        }
    }
}
/// A fare, which goes straight to the rider, or a rider pass, which goes to the company
#[derive(Serialize, Deserialize, PartialEq, Clone, Debug)]
pub struct Payment {
    pub id: String,
    pub user: String,
    pub amount: i64,
    pub days: i64,
    pub paid: bool,
    pub created: i64,
    /// Cashfree's session for approving auto-pay. Cleared once the approval can no longer be used.
    pub url: String,
    pub ride: String,
    pub payer: String,
    pub order: String,
    pub paid_at: i64,
    /// pending, paid, failed (pass), unpaid or waived (fare)
    pub state: String,
    /// The auto-pay this pass belongs to: its own ID on the first payment, empty if paid by hand
    #[serde(default)]
    pub sub: String,
}
impl Payment {
    fn due(&self) -> bool {
        !self.ride.is_empty() && matches!(self.state.as_str(), "pending" | "unpaid")
    }
    /// A pass the rider says they paid to the company's UPI ID, until an admin has checked
    fn claimed(&self) -> bool {
        // Cashfree passes from before auto-pay have no `sub` either, but a payment link
        self.ride.is_empty()
            && self.sub.is_empty()
            && self.url.is_empty()
            && self.state == "pending"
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
    /// WhatsApp number for help, ten digits or empty
    pub help: String,
    /// The company's UPI ID, where riders pay their pass by hand. Empty means Cashfree auto-pay
    pub upi: String,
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
            help: String::new(),
            upi: String::new(),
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
    pub users: List<User>,
    pub rides: List<Ride>,
    quotes: Vec<Row<Quote>>,
    pub payments: List<Payment>,
    pub price: i64,
    pub days: i64,
    /// Where each account sits in `users`, which only grows
    #[serde(skip)]
    seats: Row<HashMap<String, usize>>,
    /// Every ride before this one has ended
    #[serde(skip)]
    ended: usize,
    #[serde(skip)]
    billed: usize,
    /// Where each account's ended rides and its payments are, up to the two numbers above
    #[serde(skip)]
    past: Row<HashMap<String, [Vec<usize>; 2]>>,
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
pub fn demo_route(path: &[&Point]) -> Route {
    let km: f64 = path.windows(2).map(|p| p[0].km(p[1])).sum();
    let m = (km * 1.32 * 10.).round() as i64 * 100;
    Route {
        meters: m,
        seconds: m * 60 / 360,
        line: String::new(),
    }
}
/// Up to two places to stop at on the way
pub fn stops(v: &Value) -> Result<Vec<Point>> {
    let list = v["via"].as_array().map(Vec::as_slice).unwrap_or_default();
    check(list.len() <= 2, "Add up to 2 stops")?;
    list.iter().map(Point::read).collect()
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
                upi: if approved {
                    format!("{id}@example")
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
    /// Works out what is not stored. Call it once after loading.
    pub fn prepare(&mut self) {
        let seats = self.users.iter().enumerate();
        *self.seats = seats.map(|(i, u)| (u.id.clone(), i)).collect();
        for z in &mut self.settings.zones {
            // Saved before there were parcels: a fifth more than a ride
            if z.parcel == [0; 3] {
                z.parcel = z.prices.map(|[km, ..]| ((km * 6 + 4) / 5).min(500))
            }
        }
        for r in self.rides.iter().filter(|r| r.rating > 0 || r.guest > 0) {
            if let (true, Some(&i)) = (r.rating > 0, self.seats.get(&r.rider)) {
                self.users[i].stars += r.rating;
                self.users[i].rated += 1
            }
            if let (true, Some(&i)) = (r.guest > 0, self.seats.get(&r.customer)) {
                self.users[i].guest_stars += r.guest;
                self.users[i].guest_rated += 1
            }
        }
        self.file()
    }
    /// Files what will not change hands any more under its people. Call it after a change is saved.
    pub fn file(&mut self) {
        // shortcut: a ride that never ends keeps all later ones out of the files; the admin page can end it
        while let Some(r) = self.rides.get(self.ended).filter(|r| !r.active()) {
            for who in [&r.customer, &r.rider] {
                self.past.entry(who.clone()).or_default()[0].push(self.ended)
            }
            self.ended += 1
        }
        while let Some(p) = self.payments.get(self.billed) {
            self.past.entry(p.user.clone()).or_default()[1].push(self.billed);
            if p.payer != p.user {
                self.past.entry(p.payer.clone()).or_default()[1].push(self.billed)
            }
            self.billed += 1
        }
    }
    fn live(&self) -> impl Iterator<Item = &Row<Ride>> {
        let recent = self.ended..self.rides.len();
        recent.map(|i| &self.rides[i]).filter(|r| r.active())
    }
    fn filed(&self, who: &str, kind: usize) -> impl Iterator<Item = usize> {
        let all = self.past.get(who).map_or(&[][..], |x| &x[kind]);
        all.iter().rev().copied()
    }
    /// Where this person's rides are, latest first
    fn trips(&self, who: &str) -> impl Iterator<Item = usize> {
        let recent = (self.ended..self.rides.len()).rev();
        let all = recent.chain(self.filed(who, 0));
        all.filter(move |i| self.rides[*i].has(who))
    }
    /// Where this person's payments are, given or received, latest first
    fn bills(&self, who: &str) -> impl Iterator<Item = usize> {
        let recent = (self.billed..self.payments.len()).rev();
        let all = recent.chain(self.filed(who, 1));
        all.filter(move |i| {
            let p = &self.payments[*i];
            p.user == who || p.payer == who
        })
    }
    fn owes(&self, who: &str) -> bool {
        self.bills(who)
            .map(|i| &self.payments[i])
            .any(|p| p.payer == who && p.due())
    }
    /// A fare this rider has not answered for, which would keep the customer from booking
    fn unanswered(&self, who: &str) -> bool {
        self.bills(who)
            .map(|i| &self.payments[i])
            .any(|p| p.user == who && p.due() && p.state == "pending")
    }
    fn seat(&self, id: &str) -> Option<usize> {
        let known = self.seats.get(id).copied();
        known.or_else(|| self.users.iter().position(|x| x.id == id))
    }
    pub fn add_user(&mut self, u: User) {
        self.seats.insert(u.id.clone(), self.users.len());
        self.users.push(u)
    }
    pub fn user(&self, id: &str) -> Result<&User> {
        self.seat(id)
            .map(|i| &*self.users[i])
            .ok_or_else(|| "Account unavailable".into())
    }
    pub fn user_mut(&mut self, id: &str) -> Result<&mut User> {
        self.seat(id)
            .map(|i| &mut *self.users[i])
            .ok_or_else(|| "Account unavailable".into())
    }
    /// Whose screen looks different after this change; None means everyone's
    pub fn touched(&self, old: &Self) -> Option<HashSet<String>> {
        if self.settings != old.settings || self.price != old.price || self.days != old.days {
            return None;
        }
        let mut who = HashSet::new();
        for (before, r) in self.rides.changed(&old.rides) {
            for r in before.into_iter().chain([r]) {
                who.extend([r.customer.clone(), r.rider.clone()]);
                who.extend(r.offers.iter().map(|x| x.0.clone()));
            }
        }
        for (_, p) in self.payments.changed(&old.payments) {
            who.extend([p.user.clone(), p.payer.clone()]);
        }
        for (_, u) in self.users.changed(&old.users) {
            who.extend(self.circle(&u.id));
        }
        Some(who)
    }
    /// This person and whoever shares a trip with them right now
    pub fn circle(&self, who: &str) -> Vec<String> {
        let trips = self.live().filter(|r| r.has(who));
        let mut all: Vec<_> = trips
            .flat_map(|r| [r.customer.clone(), r.rider.clone()])
            .collect();
        all.push(who.into());
        all
    }
    pub fn busy(&self, id: &str) -> bool {
        self.live().any(|r| r.has(id))
    }
    fn listed(u: &User, t: i64) -> bool {
        u.online && u.approved && u.until > t && u.seen > t - 45
    }
    fn occupied(&self) -> std::collections::HashSet<&str> {
        self.live()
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
            "offers", "pin", "declined", "failed", "locked", "steps", "interval", "share",
            "receiver",
        ] {
            v.as_object_mut().unwrap().remove(key);
        }
        let working = matches!(r.status.as_str(), "accepted" | "arrived" | "started");
        if who == "admin" || who == r.customer || who == r.rider && working {
            v["receiver"] = json!(r.receiver)
        }
        if who == r.customer {
            v.as_object_mut().unwrap().remove("guest");
            if matches!(r.status.as_str(), "accepted" | "arrived") {
                v["pin"] = json!(r.pin)
            }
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
            v["passengerRating"] = u.guest_rating();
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
        if r.parcel {
            v["parcel"] = json!(true)
        }
        if let (true, Ok(u), Ok(c)) = (r.active(), self.user(&r.rider), self.user(&r.customer)) {
            v["passenger"] = json!(c.name);
            v["driver"] = json!(u.name);
            v["vehicle"] = json!(format!("{} · {}", u.vehicle, u.plate));
            v["from"] = json!(r.from.label);
            v["via"] = json!(r.via.iter().map(|p| &p.label).collect::<Vec<_>>());
            v["to"] = json!(r.to.label);
            if t - u.seen <= 45 {
                v["position"] = json!(u.pos);
                v["seen"] = json!(u.seen)
            }
        }
        Some(v)
    }
    pub fn trip(&self, rider: &str) -> Option<&str> {
        let ride = self.live().find(|r| r.rider == rider);
        ride.map(|r| r.id.as_str())
    }
    /// For a rider's phone while the app is closed: the request to ring for, and whether to keep sending the location
    pub fn ringing(&self, who: &str, t: i64) -> Value {
        let offer = |r: &&Row<Ride>| {
            r.status == "offered" && r.expires > t && r.offers.iter().any(|(id, _)| id == who)
        };
        let on = self.trip(who).is_some() || self.user(who).is_ok_and(|u| u.online);
        json!({"ring": self.live().find(offer).map(|r| &r.id), "on": on})
    }
    pub fn snapshot(&self, who: &str, t: i64) -> Result<Value> {
        let admin = who == "admin";
        let mut v = json!({"now":t,"price":self.price,"days":self.days,"settings":self.settings});
        type Places<'a> = Box<dyn Iterator<Item = usize> + 'a>;
        let (trips, bills, latest): (Places, Places, _) = if admin {
            let all = |len: usize| Box::new((0..len).rev());
            (all(self.rides.len()), all(self.payments.len()), 1000)
        } else {
            (Box::new(self.trips(who)), Box::new(self.bills(who)), 100)
        };
        // Older ones that still need an answer stay too, or nobody could settle them
        // shortcut: at most 1000 older unpaid fares, search on the server when that matters
        let mut older = 1000;
        let payments: Vec<_> = bills
            .map(|i| &self.payments[i])
            .enumerate()
            .filter(|(n, p)| {
                let old = *n >= 1000 && p.due();
                older -= i32::from(old);
                *n < 1000 || p.claimed() || old && older >= 0
            })
            .map(|(_, p)| p)
            .collect();
        let due = payments.iter().filter(|p| p.due());
        let due: HashSet<_> = due.map(|p| p.ride.as_str()).collect();
        let open = |r: &Ride| {
            r.active() || due.contains(r.id.as_str()) || admin && !r.issue.is_empty() && !r.resolved
        };
        let rides = trips.map(|i| &self.rides[i]).enumerate();
        v["rides"] = rides
            .filter(|(n, r)| *n < latest || open(r))
            .map(|(_, r)| self.view_ride(r, who, t))
            .collect();
        if admin {
            // shortcut: older customers are left out after 2000, search on the server when that matters
            let mut left = 2000;
            let mut users: Vec<_> = self
                .users
                .iter()
                .rev()
                .filter(|u| {
                    let rider = u.approved || u.applied > 0 || !u.vehicle.is_empty();
                    left -= i32::from(!rider);
                    !u.deleted && (rider || left >= 0)
                })
                .map(|x| x.public(true))
                .collect();
            users.reverse();
            v["users"] = Value::Array(users);
        } else {
            let u = self.user(who)?;
            v["me"] = u.public(false);
            v["settings"].as_object_mut().unwrap().remove("zones");
        }
        if admin {
            v["totals"] = self.totals(t);
        }
        v["payments"] = Value::Array(
            payments
                .into_iter()
                .map(|p| {
                    let mut data = json!(p);
                    data.as_object_mut().unwrap().remove("url");
                    if p.claimed() {
                        data["claimed"] = json!(true)
                    }
                    if let (true, Ok(u)) = (p.payer == who && p.due(), self.user(&p.user)) {
                        data["upi"] = json!(u.upi);
                        data["payee"] = json!(u.name)
                    }
                    data
                })
                .collect(),
        );
        Ok(v)
    }

    /// Counted here, because the admin page gets only the latest records. A day starts at midnight in India.
    fn totals(&self, t: i64) -> Value {
        let day = (t + 19800) / 86400 * 86400 - 19800;
        // [ever, today] for fares, then for passes
        let mut money = [[0, 0], [0, 0]];
        for p in self.payments.iter().filter(|p| p.paid) {
            let sums = &mut money[usize::from(p.ride.is_empty())];
            sums[0] += p.amount;
            sums[1] += if p.paid_at >= day { p.amount } else { 0 };
        }
        let mut ended = HashMap::from([("completed", 0), ("cancelled", 0), ("unmatched", 0)]);
        // A ride lasts less than a day, so older ones cannot have ended today
        let recent = self.rides.iter().rev();
        let recent = recent.take_while(|r| r.created >= day - 86400);
        for r in recent.filter(|r| r.updated >= day) {
            if let Some(n) = ended.get_mut(r.status.as_str()) {
                *n += 1
            }
        }
        json!({
            "fares": money[0], "passes": money[1], "today": ended,
            "autopay": self.users.iter().filter(|u| !u.autopay.is_empty()).count(),
        })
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
                    for u in self.users.iter_mut() {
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
                        PRICES.contains(&price)
                            && DAYS.contains(&days)
                            && (1..=90).contains(&a.pickup_speed)
                            && (1..=30).contains(&a.min_eta)
                            && (0..=365).contains(&a.trial)
                            && a.interval == 20
                            && (30..=600).contains(&a.quote_ttl)
                            && (15..=180).contains(&a.confirm_seconds)
                            && a.message.chars().count() <= 240
                            && (a.help.is_empty() || mobile(&a.help)),
                        "Check the prices, time limits and WhatsApp number",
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
                    a.upi = match a.upi.trim() {
                        "" => String::new(),
                        id => upi(id)?,
                    };
                    self.price = price;
                    self.days = days;
                    for u in self.users.iter_mut() {
                        if !a.vehicles.contains(&u.vehicle) {
                            u.online = false
                        }
                    }
                    a.zones = std::mem::take(&mut self.settings.zones);
                    a.zones_rev = self.settings.zones_rev;
                    self.settings = a;
                }
                "waive" => {
                    let p = self
                        .payments
                        .iter_mut()
                        .find(|x| x.id == key && x.due())
                        .ok_or("No unpaid fare")?;
                    p.state = "waived".into();
                }
                // Also for a suspended or deleted rider: the money is real, and it approves nobody
                "accept" | "reject" => {
                    let i = self
                        .payments
                        .iter()
                        .position(|p| p.id == key && p.claimed())
                        .ok_or("No payment to confirm")?;
                    if op == "accept" {
                        self.settle(key, "Manual", t)?
                    } else {
                        let p = &mut self.payments[i];
                        p.state = "failed".into();
                        let p = Payment::clone(p);
                        let body = format!(
                            "We could not find your ₹{} for the rider pass. Try again, or ask support.",
                            p.amount
                        );
                        let u = self.user_mut(&p.user)?;
                        u.notify("Payment not found", &body, "", t, 0)
                    }
                }
                "grant" => {
                    check(!self.busy(key), "Finish the current ride first")?;
                    let on = flag(v, "approved")?;
                    let trial = self.settings.trial;
                    let bare = |u: &User| u.licence.replace([' ', '-', '/'], "");
                    let mine = bare(self.user(key)?);
                    let twin = |u: &Row<User>| u.approved && u.id != key && bare(u) == mine;
                    check(
                        !on || mine.is_empty() || !self.users.iter().any(twin),
                        "Another approved rider has this licence number",
                    )?;
                    let u = self.user_mut(key)?;
                    check(!u.deleted, "Account deleted")?;
                    if on {
                        u.set_vehicle(v)?;
                        u.applied = 0;
                        if !u.trial_used {
                            u.trial_used = true;
                            u.trial_end = t + trial * 86400;
                            u.until = u.trial_end;
                        }
                    }
                    if !on {
                        u.autopay.clear()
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
                "Pay your rider for the last ride first. See Payments.",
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
                check(!self.owes(who), "Pay your last ride first. See Payments.")?;
                check(!self.unanswered(who), ANSWER)?;
                *self.user_mut(who)? = User {
                    id: who.into(),
                    name: "Deleted account".into(),
                    // The database wants a different phone on every row
                    phone: format!("x{}", who.chars().take(15).collect::<String>()),
                    deleted: true,
                    ..Default::default()
                };
                let mine: Vec<_> = self.trips(who).collect();
                for i in mine {
                    if self.rides[i].customer != who {
                        continue;
                    }
                    let r = &mut self.rides[i];
                    r.from = point(0., 0., "Removed");
                    r.to = r.from.clone();
                    r.via.clear();
                    r.receiver.clear();
                    r.fare.route.line.clear();
                }
                self.quotes.retain(|q| q.customer != who);
            }
            "name" => {
                // Customers check it against the person who picks them up
                check(!me.approved, "Ask support to change a rider’s name")?;
                self.user_mut(who)?.name = person(str_at(v, "name"))?;
            }
            "apply" => {
                check(!me.approved, "You are already a rider")?;
                let number = field(v, "licence")?.to_uppercase();
                check(
                    licence(&number),
                    "Check the licence number, for example HR20 20110012345",
                )?;
                let upi = upi(str_at(v, "upi"))?;
                let u = self.user_mut(who)?;
                u.set_vehicle(v)?;
                u.upi = upi;
                u.licence = number;
                u.applied = t;
            }
            "upi" => {
                check(me.approved, "Rider access required")?;
                self.user_mut(who)?.upi = upi(str_at(v, "upi"))?;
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
                    let same = |(i, u): (usize, &Row<User>)| (u.token == token).then_some(i);
                    let same: Vec<_> = self.users.iter().enumerate().filter_map(same).collect();
                    for i in same {
                        self.users[i].token.clear()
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
                                && self.settings.vehicles.contains(&me.vehicle),
                            "Check your approval, vehicle and rider pass",
                        )?;
                        check(!self.unanswered(who), ANSWER)?;
                        check(
                            !self.live().any(|r| r.customer == who),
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
                let parcel = v.get("parcel").is_some() && flag(v, "parcel")?;
                check(!parcel || unit == "km", "A parcel is priced by distance")?;
                let via = stops(v)?;
                let mut path = vec![&from];
                path.extend(&via);
                path.push(&to);
                check(
                    path.windows(2).all(|p| p[0].km(p[1]) >= 0.05),
                    if via.is_empty() {
                        "Choose a different destination"
                    } else {
                        "Two stops in a row are the same place"
                    },
                )?;
                let (bike, car) = if let Some(routes) = routes {
                    routes
                } else if demo {
                    let r = demo_route(&path);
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
                            let rate = zone.rate(kind, unit, parcel, t);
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
                    via,
                    to,
                    expires: t + self.settings.quote_ttl,
                    options,
                    parcel,
                };
                self.quotes.retain(|x| x.customer != who);
                self.quotes.push(q.clone().into());
                let mut result = json!(q);
                for f in result["options"].as_array_mut().unwrap() {
                    f.as_object_mut().unwrap().remove("rate");
                }
                return Ok(result);
            }
            "book" => {
                let same = |r: &Ride| r.id == key && r.customer == who;
                if self.trips(who).any(|i| same(&self.rides[i])) {
                    return Ok(json!({"id":key}));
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
                    .iter()
                    .find(|x| x.vehicle == str_at(v, "vehicle"))
                    .cloned()
                    .ok_or("Select an available ride")?;
                let receiver = str_at(v, "receiver");
                if v.get("receiver").is_some_and(|x| x != "") {
                    check(q.parcel, "Only a parcel can have a receiver")?;
                    check(
                        mobile(receiver),
                        "Enter the receiver’s 10-digit mobile number",
                    )?;
                }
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
                    customer: who.into(),
                    fare,
                    from: q.from.clone(),
                    via: q.via.clone(),
                    to: q.to.clone(),
                    created: t,
                    updated: t,
                    status: "offered".into(),
                    expires: t,
                    pin,
                    failed: 0,
                    locked: 0,
                    reason: String::new(),
                    rating: 0,
                    guest: 0,
                    issue: String::new(),
                    reporter: String::new(),
                    resolved: false,
                    share: String::new(),
                    declined: vec![],
                    parcel: q.parcel,
                    receiver: receiver.into(),
                });
                self.wave(self.rides.len() - 1, t, false);
                self.quotes.retain(|x| x.id != key);
            }
            // Approving auto-pay also pays for the first period. By hand, an admin confirms it
            "pass" => return Ok(json!(self.subscribe(&me, v, id, t)?)),
            "stop" => {
                check(!me.autopay.is_empty(), "Auto-pay is already off")?;
                self.user_mut(who)?.autopay.clear();
            }
            // The fare goes straight to the rider, so only they can say whether it arrived
            "received" | "unpaid" => {
                let mine = |p: &Payment| p.ride == key && p.user == who && p.due();
                let i = self
                    .bills(who)
                    .find(|i| !key.is_empty() && mine(&self.payments[*i]))
                    .ok_or("No payment due")?;
                let p = &mut self.payments[i];
                p.state = if op == "received" { "paid" } else { "unpaid" }.into();
                if op == "received" {
                    p.paid = true;
                    p.paid_at = t;
                }
            }
            "simulate" if demo => {
                let p = self.payments.iter().find(|p| p.user == who && p.id == key);
                check(p.is_some_and(|p| p.ride.is_empty()), "Unknown payment")?;
                self.settle(key, "DEMO", t)?;
            }
            _ => {
                let i = self
                    .trips(who)
                    .find(|i| self.rides[*i].id == key)
                    .ok_or("Ride unavailable")?;
                let unanswered = self.unanswered(who);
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
                    ("accept", "offered", false) if unanswered => return Err(ANSWER.into()),
                    ("accept", "offered", false) if r.expires > t && Self::listed(&me, t) => {
                        check(r.offers.iter().any(|x| x.0 == who), "Offer expired")?;
                        check(me.pos.km(&r.from) <= r.radius, "Outside search radius")?;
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
                    // The customer still needs a ride. At the pickup it is different: they may not have come
                    ("cancel", "confirming" | "accepted", true) => {
                        field(v, "reason")?;
                        r.again(t);
                        self.wave(i, t, false)
                    }
                    ("another", "accepted" | "arrived", false) if who == r.customer => {
                        r.again(t);
                        self.wave(i, t, false)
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
                    ("review", "completed", true) => {
                        let n = number(v, "rating")?;
                        check(r.guest == 0 && (1..=5).contains(&n), "Invalid rating")?;
                        r.guest = n;
                        let customer = r.customer.clone();
                        let u = self.user_mut(&customer)?;
                        u.guest_stars += n;
                        u.guest_rated += 1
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
            for u in b.users.iter_mut() {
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
        self.live().any(|r| {
            r.id == id
                && ((r.status == "offered" && r.offers.iter().any(|x| x.0 == who))
                    || (r.status == "confirming" && r.customer == who))
        })
    }
}

#[cfg(test)]
mod tests;
