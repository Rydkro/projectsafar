use super::*;
#[derive(Serialize, Deserialize, PartialEq, Clone, Default)]
pub struct Notice {
    pub title: String,
    pub body: String,
    pub at: i64,
    pub ride: String,
    pub expires: i64,
    pub read: bool,
    pub sent: bool,
    pub tries: u8,
    pub retry: i64,
}
/// Titles of the notices that ring on a rider's phone
pub const REQUESTS: [&str; 2] = ["New ride request", "New parcel request"];
impl User {
    pub fn notify(&mut self, title: &str, body: &str, ride: &str, t: i64, expires: i64) {
        if self.deleted {
            return;
        }
        self.inbox.insert(
            0,
            Notice {
                title: title.into(),
                body: body.into(),
                at: t,
                ride: ride.into(),
                expires,
                sent: self.token.is_empty(),
                ..Default::default()
            },
        );
        self.inbox.truncate(60)
    }
    pub fn public(&self, admin: bool) -> Value {
        let mut v = json!(self);
        v["alerts"] = json!(!self.token.is_empty());
        v["rating"] = self.rating();
        v["guestRating"] = self.guest_rating();
        let obj = v.as_object_mut().unwrap();
        obj.remove("token");
        if admin {
            obj.remove("inbox");
            // The live map shows riders at work, and nobody else
            if !self.online {
                obj.remove("pos");
            }
        }
        v
    }
}
impl Board {
    pub fn changes(&mut self, old: &Self, t: i64) {
        let mut updates = vec![];
        for (before, r) in self.rides.changed(&old.rides) {
            if before
                .is_some_and(|o| o.status == r.status && o.rider == r.rider && o.stage == r.stage)
            {
                continue;
            }
            let word = |ride, parcel| if r.parcel { parcel } else { ride };
            let cancelled = (
                word("Ride cancelled", "Parcel cancelled"),
                word("This ride was cancelled.", "This parcel was cancelled."),
            );
            if let Some(gone) = before.filter(|o| !o.rider.is_empty() && r.rider.is_empty()) {
                for (who, title, say) in [
                    (&gone.rider, cancelled.0, cancelled.1),
                    (
                        &r.customer,
                        "Trip update",
                        "Finding you another rider at the same fare.",
                    ),
                ] {
                    updates.push((who.clone(), title, say.into(), r.id.clone(), 0))
                }
            }
            let say = match r.status.as_str() {
                "offered" => {
                    for (uid, _) in &r.offers {
                        updates.push((
                            uid.clone(),
                            REQUESTS[usize::from(r.parcel)],
                            format!(
                                "{} · ₹{}. Accept or decline.",
                                r.fare.vehicle, r.fare.amount
                            ),
                            r.id.clone(),
                            r.expires,
                        ));
                    }
                    continue;
                }
                "confirming" => {
                    updates.push((
                        r.customer.clone(),
                        "Review your fare",
                        format!("Rider accepted at ₹{}. Confirm to connect.", r.fare.amount),
                        r.id.clone(),
                        r.expires,
                    ));
                    continue;
                }
                "accepted" => {
                    updates.push((
                        r.rider.clone(),
                        "Fare confirmed",
                        format!("₹{} · Head to pickup.", r.fare.amount),
                        r.id.clone(),
                        0,
                    ));
                    format!("Your rider is on the way. Trip PIN {}", r.pin)
                }
                "arrived" => {
                    let what = word("PIN", "parcel and the PIN");
                    format!("Your rider has arrived. Give them the {what} {}", r.pin)
                }
                "started" => word("Your ride has started", "Your parcel is on its way").into(),
                "completed" => {
                    // A rider's own finish stores a reason only when early.
                    if !r.early && !r.reason.is_empty() {
                        updates.push((
                            r.rider.clone(),
                            word("Ride ended", "Parcel trip ended"),
                            format!(
                                "Support ended this {}. Customer to pay ₹{}.",
                                word("ride", "parcel trip"),
                                r.fare.amount
                            ),
                            r.id.clone(),
                            0,
                        ))
                    }
                    // Stopped early or by support, a parcel may not have reached its receiver
                    let parcel = if r.reason.is_empty() {
                        "Parcel delivered"
                    } else {
                        "Parcel trip ended"
                    };
                    let done = word("Ride complete", parcel);
                    format!("{done}. Pay your rider in cash or to their UPI ID.")
                }
                "unmatched" => "No rider accepted. You can try again.".into(),
                "cancelled" => {
                    if !r.rider.is_empty() {
                        updates.push((
                            r.rider.clone(),
                            cancelled.0,
                            cancelled.1.into(),
                            r.id.clone(),
                            0,
                        ))
                    }
                    word("Your ride was cancelled", "Your parcel was cancelled").into()
                }
                _ => continue,
            };
            updates.push((r.customer.clone(), "Trip update", say, r.id.clone(), 0))
        }
        for (before, p) in self.payments.changed(&old.payments) {
            if p.state == "unpaid" && before.is_some_and(|q| q.state != p.state) {
                updates.push((
                    p.payer.clone(),
                    "Fare not paid",
                    format!(
                        "Your rider says ₹{} has not arrived. Pay them, or ask support.",
                        p.amount
                    ),
                    p.ride.clone(),
                    0,
                ))
            }
            if p.state == "waived" && before.is_some_and(|q| q.state != p.state) {
                for who in [&p.payer, &p.user] {
                    updates.push((
                        who.clone(),
                        "Fare waived",
                        format!("Support waived the ₹{} fare.", p.amount),
                        p.ride.clone(),
                        0,
                    ))
                }
            }
            if !p.paid || before.is_some_and(|q| q.state == p.state) {
                continue;
            }
            if p.ride.is_empty() {
                updates.push((
                    p.user.clone(),
                    "Pass active",
                    format!("₹{} paid · {} days added.", p.amount, p.days),
                    String::new(),
                    0,
                ))
            } else {
                updates.push((
                    p.payer.clone(),
                    "Payment confirmed",
                    format!("Your rider received ₹{}.", p.amount),
                    p.ride.clone(),
                    0,
                ))
            }
        }
        for (before, u) in self.users.changed(&old.users) {
            if before.is_some_and(|o| o.approved != u.approved) {
                let say = if u.approved {
                    "Approved. Check your pass and go online."
                } else {
                    "Rider access suspended."
                };
                updates.push((u.id.clone(), "Rider access", say.into(), String::new(), 0))
            }
        }
        for (who, title, body, ride, exp) in updates {
            if let Ok(u) = self.user_mut(&who) {
                u.notify(title, &body, &ride, t, exp)
            }
        }
    }
}
