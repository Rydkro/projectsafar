use super::*;
impl Board {
    pub fn sample(now: i64) -> Self {
        let mut b = Self::demo(now);
        let mut extra = b.users[1].clone();
        extra.name = "Nikhil Rao".into();
        extra.id = "second".into();
        extra.phone = "0000000006".into();
        extra.upi = "second@example".into();
        extra.plate = "HR 20 AS 8372".into();
        extra.pos.lat = 29.135;
        b.users.push(extra);
        let places = [
            point(29.137, 75.73, "Sector 15"),
            point(29.159, 75.711, "Hisar Junction"),
            point(29.145, 75.727, "Town Park"),
            point(29.14, 75.716, "PLA Market"),
            point(29.169, 75.735, "Bus Stand"),
            point(29.153, 75.743, "Model Town"),
        ];
        for i in 0..20usize {
            let (rider, kind, rate) = match i % 5 {
                1 => ("cab", "Cab", 26),
                3 => ("auto", "Auto", 18),
                _ => ("rider", "Bike", 12),
            };
            let from = places[(i * 5) % 6].clone();
            let to = places[(i * 5 + 1 + i % 4) % 6].clone();
            let route = demo_route(&[&from, &to]);
            let amount = payout(route.meters, rate);
            let cancelled = i == 6 || i == 15;
            let created = now - ((20 - i) as i64 * 1800);
            let end = created + if cancelled { 60 } else { route.seconds + 150 };
            let id = format!("sample-{:06}", 500100 + i);
            b.rides.push(Row::from(Ride {
                id: id.clone(),
                customer: "customer".into(),
                rider: rider.into(),
                from,
                via: vec![],
                to,
                fare: Fare {
                    zone: "Hisar Central".into(),
                    zone_id: "hisar".into(),
                    unit: "km".into(),
                    units: 1,
                    vehicle: kind.into(),
                    route,
                    amount,
                    rate,
                    eta: 3,
                },
                status: if cancelled { "cancelled" } else { "completed" }.into(),
                created,
                updated: end,
                expires: 0,
                declined: vec![],
                radius: 1.,
                interval: 20,
                steps: b.settings.steps.clone(),
                offers: vec![],
                stage: 1,
                confirm_window: 45,
                early: false,
                pin: String::new(),
                failed: 0,
                locked: 0,
                reason: if cancelled { "Pickup changed" } else { "" }.into(),
                rating: if cancelled { 0 } else { 5 - (i % 2) as i64 },
                guest: if cancelled { 0 } else { 5 - (i % 3 / 2) as i64 },
                issue: if i == 14 {
                    "Please check my route distance."
                } else {
                    ""
                }
                .into(),
                reporter: if i == 14 { "customer" } else { "" }.into(),
                resolved: false,
                share: String::new(),
                parcel: false,
                receiver: String::new(),
            }));
            if cancelled {
                continue;
            }
            b.payments.push(Row::from(Payment {
                id: format!("test-fare-{}", 840100 + i),
                user: rider.into(),
                amount,
                days: 0,
                paid: true,
                created: end,
                url: String::new(),
                ride: id,
                payer: "customer".into(),
                order: String::new(),
                paid_at: end + 10,
                state: "paid".into(),
                sub: String::new(),
            }))
        }
        let start = now - 86400;
        let u = b.user_mut("auto").unwrap();
        u.trial_end = start;
        u.until = start + 30 * 86400;
        u.autopay = "test-pass-810001".into();
        let mut payments: Vec<_> = b.payments.into();
        payments.insert(
            0,
            Row::from(Payment {
                id: "test-pass-810001".into(),
                user: "auto".into(),
                payer: "auto".into(),
                amount: 500,
                days: 30,
                paid: true,
                created: start - 20,
                url: String::new(),
                ride: String::new(),
                order: "DEMO".into(),
                paid_at: start,
                state: "paid".into(),
                sub: "test-pass-810001".into(),
            }),
        );
        b.payments = payments.into();
        for u in b.users.iter_mut() {
            let body = if u.approved {
                "Check your rider pass before going online."
            } else {
                "Choose a destination to try your first booking."
            };
            u.notify("Welcome to Rydkro", body, "", now - 600, 0);
        }
        b.prepare();
        b
    }
}
#[test]
fn demo_fares_balance() {
    let b = Board::sample(1800000000);
    assert_eq!(b.rides.len(), 20);
    assert_eq!(b.payments.len(), 19);
    let v = b.snapshot("admin", 1800000000).unwrap();
    let fares: i64 = b
        .rides
        .iter()
        .filter(|r| r.status == "completed")
        .map(|r| r.fare.amount)
        .sum();
    assert_eq!(v["totals"]["fares"][0], fares);
    assert_eq!(v["totals"]["passes"][0], 500);
    for r in b.rides.iter() {
        let orders: Vec<_> = b.payments.iter().filter(|p| p.ride == r.id).collect();
        if r.status == "completed" {
            assert_eq!(orders.len(), 1);
            assert_eq!(orders[0].amount, r.fare.amount);
            assert_eq!(orders[0].user, r.rider)
        } else {
            assert!(orders.is_empty())
        }
    }
}
