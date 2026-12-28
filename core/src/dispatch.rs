use super::*;
impl Board {
    pub(super) fn candidates(
        &self,
        who: &str,
        p: &Point,
        kind: &str,
        t: i64,
        skip: &[String],
        radius: f64,
    ) -> Vec<(String, f64)> {
        let busy = self.occupied();
        self.users
            .iter()
            .filter(|u| {
                u.id != who
                    && u.vehicle == kind
                    && Self::listed(u, t)
                    && (u.pos.lat - p.lat).abs() <= radius / 110.
                    && !busy.contains(u.id.as_str())
                    && !skip.contains(&u.id)
            })
            .filter_map(|u| {
                let d = u.pos.km(p);
                (d <= radius).then(|| (u.id.clone(), d))
            })
            .collect()
    }
    pub(super) fn wave(&mut self, i: usize, t: i64, advance: bool) {
        let r = &mut self.rides[i];
        let gone = std::mem::take(&mut r.offers);
        r.declined.extend(gone.into_iter().map(|(uid, _)| uid));
        if advance {
            r.stage += 1;
        }
        if r.stage >= r.steps.len() || t >= r.created + r.interval * r.steps.len() as i64 {
            r.change("unmatched", t);
            return;
        }
        r.radius = r.steps[r.stage];
        r.expires = t + r.interval;
        r.updated = t;
        r.status = "searching".into();
        let r = &self.rides[i];
        let offers = self.candidates(
            &r.customer,
            &r.from,
            &r.fare.vehicle,
            t,
            &r.declined,
            r.radius,
        );
        let r = &mut self.rides[i];
        r.offers = offers
            .into_iter()
            .map(|(id, _)| (id, r.fare.rate))
            .collect();
        if !r.offers.is_empty() {
            r.status = "offered".into();
        }
    }
    fn valid_invite(&self, r: &Ride, id: &str, t: i64) -> bool {
        self.user(id)
            .is_ok_and(|u| Self::listed(u, t) && u.pos.km(&r.from) <= r.radius)
    }
    pub fn due(&self, t: i64) -> bool {
        self.users.iter().any(|u| {
            (u.approved && u.until > 0 && u.until <= t && u.reminded != u.until)
                || (u.online && !Self::listed(u, t))
        }) || self.quotes.iter().any(|q| q.expires <= t)
            || self.live().any(|r| {
                matches!(r.status.as_str(), "searching" | "offered" | "confirming")
                    && (r.expires <= t || r.offers.iter().any(|x| !self.valid_invite(r, &x.0, t)))
            })
    }
    pub fn tick(&mut self, t: i64) {
        self.quotes.retain(|q| q.expires > t);
        for i in 0..self.users.len() {
            let u = &self.users[i];
            if u.online && !Self::listed(u, t) {
                self.users[i].online = false
            }
            let u = &self.users[i];
            if u.approved && u.until > 0 && u.until <= t && u.reminded != u.until {
                let u = &mut *self.users[i];
                u.reminded = u.until;
                u.notify("Pass expired", "Start auto-pay to go online.", "", t, 0)
            }
        }
        for i in self.ended..self.rides.len() {
            let r = &self.rides[i];
            match r.status.as_str() {
                "confirming" if r.expires <= t => {
                    let r = &mut self.rides[i];
                    r.reason = "Fare confirmation timed out".into();
                    r.change("cancelled", t);
                }
                "offered" | "searching" if r.expires <= t => self.wave(i, t, true),
                "offered" => {
                    let mut valid = r.offers.clone();
                    valid.retain(|x| self.valid_invite(r, &x.0, t));
                    if valid.is_empty() {
                        self.wave(i, t, true)
                    } else if valid.len() != r.offers.len() {
                        let r = &mut self.rides[i];
                        r.offers = valid;
                    }
                }
                _ => {}
            }
        }
    }
}
