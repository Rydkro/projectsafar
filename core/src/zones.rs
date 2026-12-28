use super::*;
#[derive(Serialize, Deserialize, Clone, PartialEq)]
pub struct Period {
    pub day: usize,
    pub start: usize,
    pub end: usize,
    pub rates: [i64; 3],
}
#[derive(Serialize, Deserialize, Clone, PartialEq)]
pub struct Zone {
    pub id: String,
    pub name: String,
    pub lat: f64,
    pub lng: f64,
    pub radius: f64,
    pub enabled: bool,
    pub prices: [[i64; 3]; 3],
    /// Per km for a parcel by bike, auto and cab
    #[serde(default)]
    pub parcel: [i64; 3],
    pub periods: Vec<Period>,
}
impl Zone {
    pub fn sample() -> Self {
        Self {
            id: "hisar".into(),
            name: "Hisar Central".into(),
            lat: 29.137,
            lng: 75.73,
            radius: 8.,
            enabled: true,
            prices: [[12, 120, 800], [18, 180, 1200], [26, 300, 2000]],
            parcel: [15, 22, 32],
            periods: vec![],
        }
    }
    fn validate(&self) -> Result<()> {
        check(
            !self.name.trim().is_empty()
                && self.name.chars().count() <= 80
                // India. Swapped numbers would make a zone that never serves anyone
                && (6. ..=38.).contains(&self.lat)
                && (68. ..=98.).contains(&self.lng)
                && (0.1..=250.).contains(&self.radius),
            "Check zone name, centre and radius",
        )?;
        check(
            self.prices.iter().all(|[km, h, d]| {
                (1..=500).contains(km) && (1..=10000).contains(h) && (1..=100000).contains(d)
            }),
            "Check the three price columns",
        )?;
        check(
            (0..3).all(|k| (self.prices[k][0]..=500).contains(&self.parcel[k])),
            "A parcel must cost at least as much per km as a ride, up to ₹500",
        )?;
        check(self.periods.len() <= 168, "Too many price windows")?;
        let mut used = [0u32; 7];
        for p in &self.periods {
            check(
                p.day < 7
                    && p.start < p.end
                    && p.end <= 24
                    && p.rates.iter().all(|v| (1..=500).contains(v)),
                "Check weekday, start, end and rates",
            )?;
            let mask = (1u32 << p.end) - (1u32 << p.start);
            check(
                used[p.day] & mask == 0,
                "Time windows overlap on the same day",
            )?;
            used[p.day] |= mask;
        }
        Ok(())
    }
    pub(super) fn rate(&self, kind: &str, unit: &str, parcel: bool, t: i64) -> i64 {
        let k = match kind {
            "Bike" => 0,
            "Auto" => 1,
            _ => 2,
        };
        let local = t + 19800;
        let day = (local.div_euclid(86400) + 3).rem_euclid(7) as usize;
        let hour = (local.rem_euclid(86400) / 3600) as usize;
        let km = self
            .periods
            .iter()
            .find(|p| p.day == day && p.start <= hour && hour < p.end)
            .map(|p| p.rates[k])
            .unwrap_or(self.prices[k][0]);
        match unit {
            "hour" => self.prices[k][1],
            "day" => self.prices[k][2],
            // In a time window a parcel costs the same extra as at other times
            _ if parcel => (km + self.parcel[k] - self.prices[k][0]).min(500),
            _ => km,
        }
    }
}
impl Settings {
    pub fn zone(&self, p: &Point) -> Option<&Zone> {
        self.zones
            .iter()
            .filter(|z| z.enabled && (p.lat - z.lat).abs() <= z.radius / 110.)
            .filter_map(|z| {
                let d = p.km(&point(z.lat, z.lng, ""));
                (d <= z.radius).then_some((z, d))
            })
            .min_by(|(a, d), (b, e)| {
                a.radius
                    .total_cmp(&b.radius)
                    .then(d.total_cmp(e))
                    .then(a.id.cmp(&b.id))
            })
            .map(|(z, _)| z)
    }
    pub(super) fn save_zone(&mut self, v: &Value, id: String) -> Result<()> {
        check(
            number(v, "revision")? == self.zones_rev,
            "Zones changed. Reload before editing.",
        )?;
        let mut zone: Zone = from_value(v["zone"].clone()).map_err(|_| "Check all zone fields")?;
        zone.name = zone.name.trim().into();
        zone.validate()?;
        check(
            !self
                .zones
                .iter()
                .any(|z| z.id != zone.id && z.name.to_lowercase() == zone.name.to_lowercase()),
            "Enter a unique zone name",
        )?;
        if zone.id.is_empty() {
            check(self.zones.len() < 200, "Zone limit reached")?;
            zone.id = id;
            self.zones.push(zone);
        } else {
            let slot = self
                .zones
                .iter_mut()
                .find(|z| z.id == zone.id)
                .ok_or("Zone unavailable")?;
            *slot = zone;
        }
        self.zones_rev += 1;
        Ok(())
    }
}
