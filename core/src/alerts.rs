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
        let obj = v.as_object_mut().unwrap();
        obj.remove("token");
        if admin {
            obj.remove("inbox");
            obj.remove("pos");
        }
        v
    }
}
impl Board {
    pub fn changes(&mut self, old: &Self, t: i64) {
        let mut updates = vec![];
        for (i, r) in self.rides.iter().enumerate() {
            if old
                .rides
                .get(i)
                .is_some_and(|o| o.status == r.status && o.rider == r.rider && o.stage == r.stage)
            {
                continue;
            }
            let say = match r.status.as_str() {
                "offered" => {
                    for (uid, _) in &r.offers {
                        updates.push((
                            uid.clone(),
                            "New ride request",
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
                    "Fare confirmed. Your rider is on the way."
                }
                "arrived" => "Your rider has arrived",
                "started" => "Your ride has started",
                "completed" => {
                    // A rider's own finish stores a reason only when early.
                    if !r.early && !r.reason.is_empty() {
                        updates.push((
                            r.rider.clone(),
                            "Ride ended",
                            format!(
                                "Support ended this ride. Customer to pay ₹{}.",
                                r.fare.amount
                            ),
                            r.id.clone(),
                            0,
                        ))
                    }
                    "Ride complete. Pay your rider in cash, or online in the app."
                }
                "unmatched" => "No rider accepted. You can try again.",
                "cancelled" => {
                    if !r.rider.is_empty() {
                        updates.push((
                            r.rider.clone(),
                            "Ride cancelled",
                            "This ride was cancelled.".into(),
                            r.id.clone(),
                            0,
                        ))
                    }
                    "Your ride was cancelled"
                }
                _ => continue,
            };
            updates.push((
                r.customer.clone(),
                "Trip update",
                say.to_string(),
                r.id.clone(),
                0,
            ))
        }
        for (i, p) in self.payments.iter().enumerate() {
            if p.state == "waived" && old.payments.get(i).is_some_and(|q| q.state != p.state) {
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
            if !p.paid || old.payments.get(i).is_some_and(|q| q.state == p.state) {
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
            } else if p.state == "cash" {
                updates.push((
                    p.payer.clone(),
                    "Payment confirmed",
                    format!("Your rider received ₹{} in cash.", p.amount),
                    p.ride.clone(),
                    0,
                ))
            } else if p.state == "settled" {
                updates.push((
                    p.user.clone(),
                    "Fare settled",
                    format!("₹{} settled by Cashfree.", p.amount),
                    p.ride.clone(),
                    0,
                ))
            } else {
                updates.push((
                    p.payer.clone(),
                    "Payment confirmed",
                    format!("₹{} paid for your ride.", p.amount),
                    p.ride.clone(),
                    0,
                ));
                updates.push((
                    p.user.clone(),
                    "Fare received",
                    format!("₹{} paid. Settlement pending.", p.amount),
                    p.ride.clone(),
                    0,
                ))
            }
        }
        for (i, u) in self.users.iter_mut().enumerate() {
            if let Some(prev) = old.users.get(i) {
                if u.approved != prev.approved {
                    u.notify(
                        "Rider access",
                        if u.approved {
                            "Approved. Check your pass and go online."
                        } else {
                            "Rider access suspended."
                        },
                        "",
                        t,
                        0,
                    )
                }
            }
            if u.approved && u.until > 0 && u.until <= t && u.reminded != u.until {
                u.reminded = u.until;
                u.notify("Pass expired", "Renew your pass to go online.", "", t, 0)
            }
        }
        for (who, title, body, ride, exp) in updates {
            if let Ok(u) = self.user_mut(&who) {
                u.notify(title, &body, &ride, t, exp)
            }
        }
    }
}
