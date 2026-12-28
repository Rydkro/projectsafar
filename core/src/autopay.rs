use super::*;
const DAY: i64 = 86400;
/// One payment on an auto-pay, as Cashfree reports it
pub struct Bill {
    pub id: String,
    /// The payment made while approving, not a later one
    pub first: bool,
    pub status: String,
    pub amount: f64,
    pub reference: String,
}
/// What the server must ask Cashfree to do next
#[derive(Debug, PartialEq)]
pub enum Next {
    Nothing,
    Cancel,
    Charge(Payment),
}
impl Board {
    /// Starts an auto-pay, or with `paid` notes what the rider says they paid by hand
    pub(crate) fn subscribe(
        &mut self,
        me: &User,
        v: &Value,
        id: String,
        t: i64,
    ) -> Result<Payment> {
        check(me.approved, "Rider access required")?;
        check(me.autopay.is_empty(), "Auto-pay is already on")?;
        let by_hand = v["paid"] == true;
        let terms = if by_hand {
            // What the rider saw and paid, also when an admin has just changed the price or the UPI ID
            let terms = (number(v, "amount")?, number(v, "days")?);
            let fits = PRICES.contains(&terms.0) && DAYS.contains(&terms.1);
            check(fits, "Check the amount and the days")?;
            terms
        } else {
            let auto = self.settings.upi.is_empty();
            check(auto, "The way to pay has changed. Open Rider pass again.")?;
            (self.price, self.days)
        };
        let open = |p: &Payment| {
            if by_hand {
                p.claimed()
            } else {
                p.sub == p.id && p.state == "pending" && t - p.created < 1800
            }
        };
        let mine = |p: &&Row<Payment>| p.user == me.id && open(p);
        if let Some(p) = self.payments.iter().rev().find(mine) {
            return Ok(Payment::clone(p));
        }
        let sub = if by_hand { String::new() } else { id.clone() };
        Ok(self.bill(&me.id, id, sub, terms, t))
    }
    fn bill(&mut self, user: &str, id: String, sub: String, terms: (i64, i64), t: i64) -> Payment {
        let p = Payment {
            id,
            user: user.into(),
            amount: terms.0,
            days: terms.1,
            paid: false,
            created: t,
            url: String::new(),
            ride: String::new(),
            payer: user.into(),
            order: String::new(),
            paid_at: 0,
            state: "pending".into(),
            sub,
        };
        self.payments.push(p.clone());
        p
    }
    /// Counts a pass as paid, once
    pub(crate) fn settle(&mut self, id: &str, reference: &str, t: i64) -> Result<()> {
        let p = self
            .payments
            .iter_mut()
            .find(|p| p.id == id && !p.paid)
            .ok_or("Unknown payment")?;
        p.paid = true;
        p.paid_at = t;
        p.order = reference.into();
        p.state = "paid".into();
        let p = Payment::clone(p);
        let u = self.user_mut(&p.user)?;
        u.until = u.until.max(t) + p.days * DAY;
        // A second approval, or one from a suspended rider, stays unused and gets cancelled
        if p.id == p.sub && u.autopay.is_empty() && u.approved {
            u.autopay = p.id
        }
        Ok(())
    }
    /// Brings an auto-pay in line with what Cashfree says. `id` names a new charge if one is due.
    pub fn sync(
        &mut self,
        sub: &str,
        status: &str,
        bills: &[Bill],
        id: String,
        t: i64,
    ) -> Result<Next> {
        let over = matches!(
            status,
            "CANCELLED"
                | "CUSTOMER_CANCELLED"
                | "EXPIRED"
                | "LINK_EXPIRED"
                | "CARD_EXPIRED"
                | "COMPLETED"
        );
        let first = self.payments.iter().find(|p| p.id == sub && p.sub == sub);
        let first = Payment::clone(first.ok_or("Unknown payment")?);
        // A restored backup lacks the charges made after it, and would ask for the same money again
        for b in bills.iter().filter(|b| !b.first && !b.id.is_empty()) {
            if !self.payments.iter().any(|p| p.id == b.id) {
                let terms = (first.amount, first.days);
                self.bill(&first.user, b.id.clone(), sub.into(), terms, t);
            }
        }
        let mut failed = false;
        let open: Vec<_> = self
            .payments
            .iter()
            .filter(|p| !p.paid && p.sub == sub)
            .cloned()
            .collect();
        for p in open {
            let first = p.id == sub;
            let mut mine = bills
                .iter()
                .filter(|b| b.first == first && (first || b.id == p.id));
            let paid = |b: &Bill| b.status == "SUCCESS" && b.amount == p.amount as f64;
            if let Some(b) = mine.clone().find(|b| paid(b)) {
                self.settle(&p.id, &b.reference, t)?;
                continue;
            }
            // A charge whose save got no reply was never sent, and a later one took its place
            let replaced = self.payments.iter().any(|x| {
                x.sub == sub && x.created > p.created && bills.iter().any(|b| b.id == x.id)
            });
            let lost = if first {
                false
            } else if let Some(b) = mine.next() {
                matches!(b.status.as_str(), "FAILED" | "CANCELLED")
            } else {
                t - p.created > 4 * DAY
            };
            if (over || lost) && p.state == "pending" {
                failed |= lost && !replaced;
                let x = self.payments.iter_mut().find(|x| x.id == p.id).unwrap();
                x.state = "failed".into()
            }
        }
        let first = self
            .payments
            .iter_mut()
            .find(|p| p.id == sub && p.sub == sub)
            .ok_or("Unknown payment")?;
        if over || (!first.paid && t - first.created > 2 * DAY) {
            first.url.clear()
        }
        let first = Payment::clone(first);
        let u = self.user_mut(&first.user)?;
        if u.autopay == sub && (over || failed) {
            u.autopay.clear();
            let why = if failed {
                format!("₹{} could not be taken.", first.amount)
            } else {
                "It was cancelled in your UPI app or by your bank.".into()
            };
            let body = format!("{why} Renew your pass in the app before it ends.");
            u.notify("Auto-pay is off", &body, "", t, 0)
        }
        if over {
            return Ok(Next::Nothing);
        }
        if u.autopay != sub {
            return Ok(if first.paid || t - first.created > DAY {
                Next::Cancel
            } else {
                Next::Nothing
            });
        }
        // Cashfree takes the money the next day at the earliest
        if status != "ACTIVE" || u.until - t > 2 * DAY {
            return Ok(Next::Nothing);
        }
        let waiting = |p: &&Row<Payment>| p.sub == sub && p.id != sub && p.state == "pending";
        // One on its way is enough, also when an older one was never sent
        let sent = |p: &Row<Payment>| bills.iter().any(|b| b.id == p.id);
        if self.payments.iter().filter(waiting).any(sent) {
            return Ok(Next::Nothing);
        }
        let known = self.payments.iter().rev().find(waiting).cloned();
        let p = match known {
            Some(p) => Payment::clone(&p),
            // Always what the rider approved, also after the price for new riders changed
            None => {
                let terms = (first.amount, first.days);
                self.bill(&first.user, id, sub.into(), terms, t)
            }
        };
        Ok(Next::Charge(p))
    }
    /// Auto-pays to ask Cashfree about: not finished, and either unused or close to the next payment
    pub fn unsettled(&self, t: i64) -> Vec<String> {
        self.payments
            .iter()
            .filter(|p| p.id == p.sub && !p.url.is_empty())
            .filter(|p| {
                self.user(&p.user)
                    .is_ok_and(|u| u.autopay != p.id || u.until - t < 2 * DAY)
            })
            .map(|p| p.id.clone())
            .collect()
    }
}
