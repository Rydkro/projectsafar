use super::*;
fn send(b: &mut Board, who: &str, t: i64, v: Value) -> Result<Value> {
    let old = b.clone();
    let data = b.act(
        Context {
            who,
            now: t,
            id: format!("t{t}"),
            pin: "1234".into(),
            demo: true,
            routes: None,
        },
        &v,
    )?;
    b.changes(&old, t);
    b.file();
    Ok(data)
}
fn book(b: &mut Board) {
    let q=send(b,"customer",100,json!({"op":"quote","from":b.users[0].pos,"to":{"label":"Outside city","lat":29.32,"lng":75.62}})).unwrap();
    assert_eq!(q["options"][0]["vehicle"], "Bike");
    send(
        b,
        "customer",
        100,
        json!({"op":"book","id":"t100","vehicle":"Bike"}),
    )
    .unwrap();
}
#[test]
fn filed_records_show_the_same_screens() {
    let loose = Board::sample(100);
    let mut filed = loose.clone();
    filed.file();
    assert!(filed.ended > 9 && filed.billed == 19);
    for who in ["customer", "rider", "auto", "admin"] {
        assert_eq!(filed.snapshot(who, 100), loose.snapshot(who, 100));
        assert_eq!(filed.owes(who), loose.owes(who));
        assert_eq!(filed.unanswered(who), loose.unanswered(who));
    }
}
#[test]
fn radius_schedule_and_pin_privacy() {
    let mut b = Board::demo(100);
    b.users[1].pos.lat = 29.179;
    book(&mut b);
    for (i, radius) in [0.5, 1., 2., 3., 4., 5.].iter().enumerate() {
        let t = 100 + i as i64 * 20;
        b.users[1].seen = t;
        b.tick(t);
        assert_eq!(b.rides[0].radius, *radius);
        assert_eq!(
            b.rides[0].status,
            if i == 5 { "offered" } else { "searching" }
        );
    }
    assert!(b.snapshot("rider", 200).unwrap()["rides"][0]["pin"].is_null());
    b.tick(220);
    assert_eq!(b.rides[0].status, "unmatched");
}
#[test]
fn hindi_text_fits_the_form_limits() {
    let mut b = Board::sample(100);
    let body = "क".repeat(120);
    send(
        &mut b,
        "admin",
        100,
        json!({"op":"announce","title":"सूचना","body":body,"audience":"all"}),
    )
    .unwrap();
    assert_eq!(b.users[0].inbox[0].body, body);
    let long = "क".repeat(251);
    assert!(
        send(
            &mut b,
            "admin",
            100,
            json!({"op":"announce","title":"a","body":long,"audience":"all"})
        )
        .is_err()
    );
}
#[test]
fn multiple_offers_and_confirmation_timeout() {
    let mut b = Board::sample(100);
    book(&mut b);
    let r = b.rides.last().unwrap();
    assert_eq!(r.fare.amount, payout(r.fare.route.meters, 12));
    assert_eq!(r.expires, 120);
    assert_eq!(
        b.snapshot("rider", 100).unwrap()["rides"][0]["fare"]["amount"],
        b.snapshot("second", 100).unwrap()["rides"][0]["fare"]["amount"]
    );
    assert!(b.has_offer("rider", "t100") && b.has_offer("second", "t100"));
    assert_eq!(b.ringing("rider", 100), json!({"ring":"t100","on":true}));
    assert!(b.ringing("rider", 120)["ring"].is_null());
    assert_eq!(b.ringing("customer", 100), json!({"ring":null,"on":false}));
    send(&mut b, "rider", 101, json!({"op":"reject","id":"t100"})).unwrap();
    assert!(b.ringing("rider", 101)["ring"].is_null());
    assert!(send(&mut b, "rider", 101, json!({"op":"accept","id":"t100"})).is_err());
    send(&mut b, "second", 102, json!({"op":"accept","id":"t100"})).unwrap();
    assert!(b.has_offer("customer", "t100"));
    assert!(!b.has_offer("second", "t100"));
    assert_eq!(b.rides.last().unwrap().fare.rate, 12);
    b.tick(147);
    assert_eq!(b.rides.last().unwrap().status, "cancelled");
    assert_eq!(b.payments.len(), 19);
}
#[test]
fn zones_apply_in_india_and_only_admin_can_edit() {
    let mut b = Board::demo(100);
    let mut z = json!(Zone::sample());
    z["periods"] = json!([{"day":3,"start":5,"end":6,"rates":[21,25,36]}]);
    let v = json!({"op":"zone","zone":z,"revision":0});
    assert!(send(&mut b, "rider", 100, v.clone()).is_err());
    assert!(send(&mut b, "rider", 100, json!({"op":"rate","rate":500})).is_err());
    send(&mut b, "admin", 100, v.clone()).unwrap();
    assert!(send(&mut b, "admin", 100, v).is_err());
    assert_eq!(b.settings.zones[0].rate("Bike", "km", false, 100), 21);
    assert_eq!(b.settings.zones[0].rate("Bike", "km", false, 1800), 12);
    let first = z["periods"][0].clone();
    z["periods"].as_array_mut().unwrap().push(first);
    assert!(
        send(
            &mut b,
            "admin",
            100,
            json!({"op":"zone","zone":z,"revision":1})
        )
        .is_err()
    );
    book(&mut b);
    assert_eq!(b.rides[0].fare.rate, 21);
    b.users[1].until = 101;
    assert!(send(&mut b, "rider", 101, json!({"op":"accept","id":"t100"})).is_err());
    b.tick(101);
    assert_eq!(b.rides[0].radius, 1.);
}
#[test]
fn locked_package_and_pickup_boundary() {
    let mut b = Board::sample(100);
    let from = b.users[0].pos.clone();
    let to = point(29.32, 75.62, "Outside");
    assert!(
        send(
            &mut b,
            "customer",
            100,
            json!({"op":"quote","from":to,"to":from})
        )
        .is_err()
    );
    for (unit, units, expected) in [("day", 2, 1600), ("hour", 3, 360)] {
        let q = send(
            &mut b,
            "customer",
            100,
            json!({"op":"quote","from":from,"to":to,"unit":unit,"units":units}),
        )
        .unwrap();
        assert_eq!(q["options"][0]["amount"], expected);
        assert!(q["options"][0].get("rate").is_none());
    }
    b.settings.zones[0].prices[0][1] = 300;
    send(
        &mut b,
        "customer",
        100,
        json!({"op":"book","vehicle":"Bike","id":"t100","amount":1}),
    )
    .unwrap();
    send(&mut b, "second", 119, json!({"op":"accept","id":"t100"})).unwrap();
    assert_eq!(b.rides.last().unwrap().fare.amount, 360);
}
#[test]
fn rejects_late_responses_and_disabled_zones() {
    let mut b = Board::demo(100);
    book(&mut b);
    assert!(send(&mut b, "rider", 120, json!({"op":"accept","id":"t100"})).is_err());
    let mut zone = Zone::sample();
    zone.enabled = false;
    send(
        &mut b,
        "admin",
        121,
        json!({"op":"zone","revision":0,"zone":zone}),
    )
    .unwrap();
    assert_eq!(b.nearby("customer", &b.users[0].pos, 121)["count"], 0);
}
#[test]
fn all_reject_expand_immediately() {
    let mut b = Board::sample(100);
    book(&mut b);
    for who in ["rider", "second"] {
        send(&mut b, who, 101, json!({"op":"reject","id":"t100"})).unwrap();
    }
    let r = b.rides.last().unwrap();
    assert_eq!(r.radius, 1.);
    assert!(r.offers.is_empty());
}
#[test]
fn cancellation_stops_dispatch() {
    let mut b = Board::demo(100);
    book(&mut b);
    send(
        &mut b,
        "customer",
        100,
        json!({"op":"book","id":"t100","vehicle":"Bike"}),
    )
    .unwrap();
    assert_eq!(b.rides.len(), 1);
    send(
        &mut b,
        "customer",
        101,
        json!({"op":"cancel","id":"t100","reason":"Changed plans"}),
    )
    .unwrap();
    b.tick(132);
    assert_eq!(b.rides[0].status, "cancelled");
    assert!(b.payments.is_empty());
}
#[test]
fn a_ride_completes_once() {
    let mut b = Board::demo(100);
    book(&mut b);
    assert!(send(&mut b, "cab", 101, json!({"op":"accept","id":"t100"})).is_err());
    send(&mut b, "rider", 101, json!({"op":"accept","id":"t100"})).unwrap();
    let amount = b.rides[0].fare.amount;
    assert!(b.snapshot("customer", 101).unwrap()["rides"][0]["pin"].is_null());
    send(
        &mut b,
        "customer",
        101,
        json!({"op":"confirm","id":"t100","amount":amount}),
    )
    .unwrap();
    assert_eq!(
        b.snapshot("customer", 101).unwrap()["rides"][0]["pin"],
        "1234"
    );
    assert!(b.snapshot("admin", 101).unwrap()["rides"][0]["pin"].is_null());
    send(&mut b, "rider", 102, json!({"op":"arrive","id":"t100"})).unwrap();
    assert!(
        send(
            &mut b,
            "rider",
            103,
            json!({"op":"start","id":"t100","pin":"0000"})
        )
        .unwrap()["warning"]
            .is_string()
    );
    assert_eq!(b.rides[0].status, "arrived");
    send(
        &mut b,
        "rider",
        104,
        json!({"op":"start","id":"t100","pin":"1234"}),
    )
    .unwrap();
    assert!(
        send(
            &mut b,
            "customer",
            105,
            json!({"op":"cancel","id":"t100","reason":"test"})
        )
        .is_err()
    );
    send(&mut b, "rider", 106, json!({"op":"finish","id":"t100"})).unwrap();
    assert!(send(&mut b, "rider", 107, json!({"op":"finish","id":"t100"})).is_err());
    assert_eq!(b.payments.len(), 1);
    assert_eq!(b.payments[0].amount, b.rides[0].fare.amount);
    assert!(!b.users[1].inbox.is_empty());
}
#[test]
fn approvals_expiry_and_trial() {
    let mut b = Board::demo(100);
    let grant =
        json!({"op":"grant","id":"new","approved":true,"vehicle":"Bike","plate":"HR 12 345"});
    assert!(send(&mut b, "new", 103, grant.clone()).is_err());
    send(&mut b, "admin", 103, grant.clone()).unwrap();
    let until = 103 + 5 * 86400;
    assert_eq!(b.user("new").unwrap().until, until);
    send(
        &mut b,
        "admin",
        105,
        json!({"op":"grant","id":"new","approved":false}),
    )
    .unwrap();
    send(&mut b, "admin", 108, grant).unwrap();
    assert_eq!(b.user("new").unwrap().until, until);
    assert!(send(&mut b, "new", 110, json!({"op":"rate","rate":11})).is_err());
    let pos = b.users[0].pos.clone();
    assert!(
        send(
            &mut b,
            "new",
            until,
            json!({"op":"online","online":true,"pos":pos})
        )
        .is_err()
    );
    let p = send(&mut b, "new", until, json!({"op":"pass"})).unwrap();
    assert_eq!(p["amount"], 500);
    let id = p["id"].as_str().unwrap();
    b.settle(id, "", until).unwrap();
    assert!(b.settle(id, "", until + 1).is_err());
    assert_eq!(b.user("new").unwrap().until, until + 30 * 86400);
}
#[test]
fn location_and_access() {
    let mut b = Board::demo(100);
    let origin = b.users[0].pos.clone();
    assert_eq!(b.nearby("customer", &origin, 100)["count"], 3);
    b.users[1].pos.lat += 0.1;
    assert_eq!(b.nearby("customer", &origin, 100)["count"], 2);
    assert_eq!(b.nearby("customer", &origin, 146)["count"], 0);
    assert!(Point::read(&json!({"lat":90.1,"lng":10,"label":"Invalid"})).is_err());
    assert_eq!(payout(1001, 10), 11);
}
#[test]
fn config_and_broadcast() {
    let mut b = Board::demo(100);
    let mut settings = json!(b.settings);
    settings["steps"] = json!([1, 7]);
    assert!(
        send(
            &mut b,
            "admin",
            100,
            json!({"op":"settings","price":900,"days":30,"settings":settings})
        )
        .is_err()
    );
    settings["steps"] = json!([0.5, 1, 5]);
    settings["interval"] = json!(20);
    send(
        &mut b,
        "admin",
        100,
        json!({"op":"settings","price":900,"days":30,"settings":settings}),
    )
    .unwrap();
    assert_eq!(b.price, 900);
    let a = json!({"op":"announce","audience":"riders","title":"Heads up","body":"New rates"});
    assert!(send(&mut b, "customer", 100, a.clone()).is_err());
    send(&mut b, "admin", 100, a).unwrap();
    assert_eq!(b.users[0].inbox.len(), 0);
    assert_eq!(b.users[1].inbox.len(), 1);
}
fn started(b: &mut Board) {
    book(b);
    let amount = b.rides[0].fare.amount;
    for (who, v) in [
        ("rider", json!({"op":"accept","id":"t100"})),
        (
            "customer",
            json!({"op":"confirm","id":"t100","amount":amount}),
        ),
        ("rider", json!({"op":"arrive","id":"t100"})),
        ("rider", json!({"op":"start","id":"t100","pin":"1234"})),
    ] {
        assert!(send(b, "admin", 101, end(true)).is_err());
        send(b, who, 101, v).unwrap();
    }
}
fn end(charge: bool) -> Value {
    json!({"op":"end","id":"t100","charge":charge,"reason":"Rider phone died"})
}
#[test]
fn admin_ends_started_ride() {
    for charge in [true, false] {
        let mut b = Board::demo(100);
        started(&mut b);
        for who in ["customer", "rider"] {
            assert!(send(&mut b, who, 102, end(charge)).is_err());
        }
        for (k, bad) in [("reason", json!(" ")), ("charge", Value::Null)] {
            let mut v = end(charge);
            v[k] = bad;
            assert!(send(&mut b, "admin", 102, v).is_err());
        }
        assert_eq!(b.rides[0].status, "started");
        let mut finished = b.clone();
        send(
            &mut finished,
            "rider",
            103,
            json!({"op":"finish","id":"t100"}),
        )
        .unwrap();
        assert_ne!(finished.users[1].inbox[0].title, "Ride ended");
        let seen = [b.users[0].inbox.len(), b.users[1].inbox.len()];
        send(&mut b, "admin", 103, end(charge)).unwrap();
        assert!(send(&mut b, "admin", 104, end(charge)).is_err());
        assert_eq!(b.rides[0].reason, "Rider phone died");
        assert_eq!(b.users[0].inbox.len(), seen[0] + 1);
        assert_eq!(b.users[1].inbox.len(), seen[1] + 1);
        assert!(!b.busy("customer") && !b.busy("rider"));
        let quote = json!({"op":"quote","from":b.users[0].pos,"to":{"label":"Out","lat":29.32,"lng":75.62}});
        if charge {
            assert_eq!(b.rides[0].status, "completed");
            assert!(b.payments == finished.payments && b.payments.len() == 1);
            assert!(send(&mut b, "customer", 105, quote).is_err());
        } else {
            assert_eq!(b.rides[0].status, "cancelled");
            assert!(b.payments.is_empty());
            send(&mut b, "customer", 105, quote).unwrap();
            send(
                &mut b,
                "customer",
                105,
                json!({"op":"book","id":"t105","vehicle":"Bike"}),
            )
            .unwrap();
            assert!(b.has_offer("rider", "t105"));
        }
    }
}

#[test]
fn the_rider_answers_for_the_fare() {
    let mut b = Board::demo(100);
    started(&mut b);
    let say = |op: &str| json!({"op":op,"id":"t100"});
    assert!(send(&mut b, "rider", 102, say("received")).is_err());
    send(&mut b, "rider", 103, json!({"op":"finish","id":"t100"})).unwrap();
    let p = b.snapshot("customer", 103).unwrap()["payments"][0].clone();
    assert_eq!(
        (&p["upi"], &p["payee"]),
        (&json!("rider@example"), &json!("Aman Singh"))
    );
    let pos = b.users[1].pos.clone();
    let online = json!({"op":"online","online":true,"pos":pos});
    assert!(send(&mut b, "rider", 104, online.clone()).is_err());
    for who in ["customer", "cab"] {
        assert!(send(&mut b, who, 104, say("received")).is_err());
        assert!(send(&mut b, who, 104, say("unpaid")).is_err());
    }

    // The customer stays blocked, and the rider can work again
    send(&mut b, "rider", 104, say("unpaid")).unwrap();
    assert_eq!(b.users[0].inbox[0].title, "Fare not paid");
    send(&mut b, "rider", 104, online).unwrap();
    let quote =
        json!({"op":"quote","from":b.users[0].pos,"to":{"label":"Out","lat":29.32,"lng":75.62}});
    assert!(send(&mut b, "customer", 104, quote.clone()).is_err());

    let mut waived = b.clone();
    let waive = json!({"op":"waive","id":"fare-t100"});
    assert!(send(&mut waived, "customer", 104, waive.clone()).is_err());
    send(&mut waived, "admin", 104, waive.clone()).unwrap();
    assert!(send(&mut waived, "admin", 104, waive).is_err());
    assert_eq!(waived.users[0].inbox[0].title, "Fare waived");
    send(&mut waived, "customer", 105, quote.clone()).unwrap();

    send(&mut b, "rider", 105, say("received")).unwrap();
    assert!(send(&mut b, "rider", 106, say("received")).is_err());
    assert_eq!(b.users[0].inbox[0].title, "Payment confirmed");
    assert!(b.payments[0].paid);
    assert!(b.snapshot("customer", 106).unwrap()["payments"][0]["upi"].is_null());
    send(&mut b, "customer", 106, quote).unwrap();
}
/// Adds this many newer rides like the first one, all paid
fn more(b: &mut Board, count: usize) {
    for n in 0..count {
        let mut r = Ride::clone(&b.rides[0]);
        r.id = format!("n{n}");
        let mut p = r.complete(104);
        (p.paid, p.state) = (true, "paid".into());
        b.rides.push(r);
        b.payments.push(p);
    }
}
/// The IDs in a list on this person's screen, which must all differ
fn seen(b: &Board, who: &str, list: &str) -> Vec<String> {
    let v = b.snapshot(who, 105).unwrap();
    let ids = v[list].as_array().unwrap().iter();
    let ids: Vec<_> = ids.map(|x| str_at(x, "id").to_string()).collect();
    assert_eq!(ids.iter().collect::<HashSet<_>>().len(), ids.len());
    ids
}
#[test]
fn an_old_unpaid_fare_can_still_be_settled() {
    let mut b = Board::demo(100);
    started(&mut b);
    let say = |op: &str| json!({"op":op,"id":"t100"});
    send(&mut b, "rider", 103, say("finish")).unwrap();
    send(&mut b, "rider", 104, say("unpaid")).unwrap();
    more(&mut b, 1001);
    let quote =
        json!({"op":"quote","from":b.users[0].pos,"to":{"label":"Out","lat":29.32,"lng":75.62}});
    assert!(send(&mut b, "customer", 105, quote.clone()).is_err());
    for who in ["rider", "customer"] {
        let rides = seen(&b, who, "rides");
        assert_eq!((rides.len(), rides[0].as_str()), (101, "n1000"));
        assert_eq!(rides[100], "t100");
        let payments = seen(&b, who, "payments");
        assert_eq!(
            (payments.len(), payments[1000].as_str()),
            (1001, "fare-t100")
        );
    }
    send(&mut b, "rider", 105, say("received")).unwrap();
    assert_eq!(seen(&b, "rider", "rides").len(), 100);
    send(&mut b, "customer", 106, quote).unwrap();
    let book = json!({"op":"book","id":"t106","vehicle":"Bike"});
    send(&mut b, "customer", 106, book).unwrap();
}
#[test]
fn an_admin_sees_old_records_that_need_an_answer() {
    let mut b = Board::demo(100);
    started(&mut b);
    send(&mut b, "rider", 103, json!({"op":"finish","id":"t100"})).unwrap();
    more(&mut b, 1003);
    let report = json!({"op":"report","id":"n0","issue":"Lost bag"});
    send(&mut b, "customer", 104, report).unwrap();
    let last = |list| seen(&b, "admin", list).split_off(1000);
    assert_eq!(last("rides"), ["n0", "t100"]);
    assert_eq!(last("payments"), ["fare-t100"]);
    // An ordinary list keeps only the ride that is still to be paid
    assert_eq!(seen(&b, "customer", "rides")[100..], ["t100"]);
    for v in [
        json!({"op":"waive","id":"fare-t100"}),
        json!({"op":"resolve","id":"n0","reply":"Found it"}),
    ] {
        send(&mut b, "admin", 105, v).unwrap();
    }
    for list in ["rides", "payments"] {
        assert_eq!(seen(&b, "admin", list).len(), 1000);
    }
    // Neither may a pass that waits for an admin drop out
    let paid = json!({"op":"pass","paid":true,"amount":500,"days":30});
    send(&mut b, "rider", 106, paid).unwrap();
    more(&mut b, 1003);
    assert_eq!(seen(&b, "admin", "payments")[1000..], ["t106"]);
    // Unpaid fares pile up, so only the latest 1000 older ones come along, and the pass
    more(&mut b, 2500);
    for p in b.payments.iter_mut() {
        (p.paid, p.state) = (false, "pending".into())
    }
    let v = b.snapshot("admin", 105).unwrap();
    let rows = v["payments"].as_array().unwrap();
    assert!(rows.len() == 2001 && rows[2000]["id"] == "t106");
}
#[test]
fn stops_count_in_the_fare_and_stay_on_the_ride() {
    let mut b = Board::demo(100);
    let to = json!({"label":"Out","lat":29.32,"lng":75.62});
    let mall = json!({"label":"Mall","lat":29.17,"lng":75.80});
    let mut ask = |via: Value| {
        let from = json!(b.users[0].pos);
        let q = json!({"op":"quote","from":from,"to":to,"via":via});
        send(&mut b, "customer", 100, q)
    };
    let direct = ask(json!([])).unwrap()["options"][0]["amount"].as_i64();
    assert!(ask(json!([mall, mall])).is_err(), "same place twice");
    assert!(ask(json!([mall, to, mall])).is_err(), "three stops");
    assert!(ask(json!([{"label":"","lat":1,"lng":1}])).is_err());
    let q = ask(json!([mall])).unwrap();
    assert!(q["options"][0]["amount"].as_i64() > direct);
    let ride = json!({"op":"book","id":"t100","vehicle":"Bike"});
    send(&mut b, "customer", 100, ride).unwrap();
    let seen = b.snapshot("rider", 100).unwrap()["rides"][0]["via"].clone();
    assert_eq!(seen[0]["label"], "Mall");
}
#[test]
fn auto_pay_from_start_to_stop() {
    const DAY: i64 = 86400;
    let bill = |id: &str, first, status: &str| Bill {
        id: id.into(),
        first,
        status: status.into(),
        amount: 500.,
        reference: "ref".into(),
    };
    let mut b = Board::demo(0);
    let start = send(&mut b, "rider", 10, json!({"op":"pass"})).unwrap();
    assert_eq!(
        send(&mut b, "rider", 11, json!({"op":"pass"})).unwrap(),
        start
    );
    b.payments[0].url = "session".into();
    assert_eq!(b.unsettled(12), ["t10"]);

    // Nothing counts before the whole amount has arrived
    let mut short = bill("a", true, "SUCCESS");
    short.amount = 1.;
    for (status, bills) in [
        ("INITIALIZED", vec![]),
        ("ACTIVE", vec![bill("a", true, "FAILED"), short]),
    ] {
        let next = b.sync("t10", status, &bills, "x".into(), 12).unwrap();
        assert!(next == Next::Nothing && !b.payments[0].paid);
    }
    let ok = [bill("a", true, "FAILED"), bill("b", true, "SUCCESS")];
    for _ in 0..2 {
        b.sync("t10", "ACTIVE", &ok, "x".into(), 20).unwrap();
        let u = b.user("rider").unwrap();
        // Five trial days, then the first paid month
        assert_eq!((u.until, u.autopay.as_str()), (35 * DAY, "t10"));
    }
    assert!(send(&mut b, "rider", 21, json!({"op":"pass"})).is_err());
    assert!(b.unsettled(30 * DAY).is_empty());

    // Two days before the end it charges once, for what was approved and not the new price
    b.price = 900;
    let t = 33 * DAY + 1;
    assert_eq!(b.unsettled(t), ["t10"]);
    let mut asked = |id: &str| b.sync("t10", "ACTIVE", &ok, id.into(), t).unwrap();
    let Next::Charge(p) = asked("c1") else {
        panic!("no charge")
    };
    assert_eq!((p.id.as_str(), p.amount, p.days), ("c1", 500, 30));
    assert_eq!(
        asked("c2"),
        Next::Charge(p),
        "Cashfree did not get the first"
    );
    let after = |status| {
        let mut b = b.clone();
        let bills = [bill("b", true, "SUCCESS"), bill("c1", false, status)];
        let next = b.sync("t10", "ACTIVE", &bills, "c3".into(), t).unwrap();
        assert_eq!(b.payments.len(), 2);
        (b, next)
    };
    let (done, next) = after("PENDING");
    assert!(next == Next::Nothing && done.payments[1].state == "pending");
    let (done, next) = after("SUCCESS");
    assert_eq!(next, Next::Nothing);
    assert_eq!(done.user("rider").unwrap().until, 65 * DAY);
    let (done, next) = after("FAILED");
    assert_eq!(next, Next::Cancel);
    let u = done.user("rider").unwrap();
    assert!(u.autopay.is_empty() && u.until == 35 * DAY);
    assert_eq!(u.inbox[0].title, "Auto-pay is off");

    // Stopped here, suspended or deleted: cancelled at Cashfree until it says so
    for v in [
        ("rider", json!({"op":"stop"})),
        ("admin", json!({"op":"grant","id":"rider","approved":false})),
    ] {
        let mut b = b.clone();
        send(&mut b, v.0, t, v.1).unwrap();
        let next = b.sync("t10", "ACTIVE", &ok, "c3".into(), t).unwrap();
        assert!(next == Next::Cancel && b.unsettled(t) == ["t10"]);
        let next = b.sync("t10", "CANCELLED", &ok, "c3".into(), t).unwrap();
        assert!(next == Next::Nothing && b.unsettled(t).is_empty());
        assert_eq!(b.payments[1].state, "failed");
    }
    // Cancelled in the UPI app
    b.sync("t10", "CUSTOMER_CANCELLED", &ok, "c3".into(), t)
        .unwrap();
    assert_eq!(b.user("rider").unwrap().inbox[0].title, "Auto-pay is off");

    // Two approvals: both are paid for, one stays
    let mut b = Board::demo(0);
    for t in [10, 2000] {
        send(&mut b, "rider", t, json!({"op":"pass"})).unwrap();
    }
    let mut paid = |sub| b.sync(sub, "ACTIVE", &ok, "x".into(), 2001).unwrap();
    assert_eq!((paid("t10"), paid("t2000")), (Next::Nothing, Next::Cancel));
    assert_eq!(b.user("rider").unwrap().until, 65 * DAY);
}
#[test]
fn a_pass_paid_by_hand_waits_for_an_admin() {
    const DAY: i64 = 86400;
    let mut b = Board::demo(0);
    let set = |b: &mut Board, upi: &str| {
        let mut settings = json!(b.settings);
        settings["upi"] = json!(upi);
        let v = json!({"op":"settings","price":500,"days":30,"settings":settings});
        send(b, "admin", 5, v)
    };
    // The auto-pay from before the switch is not a payment by hand
    send(&mut b, "auto", 1, json!({"op":"pass"})).unwrap();
    assert!(set(&mut b, "nobank").is_err() && set(&mut b, "a b@bank").is_err());
    set(&mut b, " ").unwrap();
    assert_eq!(b.settings.upi, "");
    set(&mut b, " Rydkro@OkBank ").unwrap();
    assert_eq!(b.settings.upi, "rydkro@okbank");

    let paid = |b: &mut Board, who: &str, t, amount: i64, days: i64| {
        let v = json!({"op":"pass","paid":true,"amount":amount,"days":days});
        send(b, who, t, v)
    };
    let pay = |b: &mut Board, who: &str, t| paid(b, who, t, 500, 30);
    let answer =
        |b: &mut Board, who: &str, op: &str, id: &str, t| send(b, who, t, json!({"op":op,"id":id}));
    let until = |b: &Board| b.user("rider").unwrap().until;
    assert!(pay(&mut b, "customer", 9).is_err());
    // The phone still showed auto-pay when the UPI ID was set
    assert!(send(&mut b, "rider", 9, json!({"op":"pass"})).is_err());
    for (amount, days) in [(0, 30), (-5, 30), (15001, 30), (500, 6), (500, 366)] {
        assert!(paid(&mut b, "rider", 9, amount, days).is_err());
    }
    let no_terms = json!({"op":"pass","paid":true});
    assert!(send(&mut b, "rider", 9, no_terms).is_err());
    assert_eq!(b.payments.len(), 1);
    let first = pay(&mut b, "rider", 10).unwrap();
    assert_eq!(first["sub"], "");
    assert_eq!(pay(&mut b, "rider", 2 * DAY).unwrap(), first);
    assert!(b.sync("", "ACTIVE", &[], "x".into(), 11).is_err());
    assert_eq!(until(&b), 5 * DAY);
    for who in ["rider", "customer"] {
        assert!(answer(&mut b, who, "accept", "t10", 12).is_err());
    }

    // Not found: nothing is added, and the rider can try again
    answer(&mut b, "admin", "reject", "t10", 13).unwrap();
    assert_eq!(b.user("rider").unwrap().inbox[0].title, "Payment not found");
    assert_eq!(pay(&mut b, "rider", 20).unwrap()["id"], "t20");
    // The admin can still answer after the switch back to auto-pay
    set(&mut b, "").unwrap();
    answer(&mut b, "admin", "accept", "t20", 21).unwrap();
    let u = b.user("rider").unwrap();
    assert!(u.until == 35 * DAY && u.autopay.is_empty());
    assert_eq!(u.inbox[0].title, "Pass active");

    // Answered ones, fares, auto-pays and unknown ones stay as they are
    let mut fares = Board::demo(100);
    started(&mut fares);
    answer(&mut fares, "rider", "finish", "t100", 103).unwrap();
    for op in ["accept", "reject"] {
        for id in ["t10", "t20", "t1", "gone", ""] {
            assert!(answer(&mut b, "admin", op, id, 22).is_err(), "{op} {id}");
        }
        assert!(answer(&mut fares, "admin", op, "fare-t100", 104).is_err());
    }
    assert_eq!(until(&b), 35 * DAY);

    // Suspended or deleted meanwhile: the days count, but nobody is approved again
    set(&mut b, "rydkro@okbank").unwrap();
    pay(&mut b, "rider", 30).unwrap();
    pay(&mut b, "cab", 31).unwrap();
    let off = json!({"op":"grant","id":"rider","approved":false});
    send(&mut b, "admin", 32, off).unwrap();
    *b.user_mut("cab").unwrap() = User {
        id: "cab".into(),
        deleted: true,
        ..Default::default()
    };
    let mut other = b.clone();
    for (id, who) in [("t30", "rider"), ("t31", "cab")] {
        answer(&mut b, "admin", "accept", id, 33).unwrap();
        answer(&mut other, "admin", "reject", id, 33).unwrap();
        assert!(!b.user(who).unwrap().approved && !other.user(who).unwrap().approved);
    }
    assert_eq!((until(&b), until(&other)), (65 * DAY, 35 * DAY));

    // What the rider says they paid is kept, also after the price changed or the UPI ID was cleared
    set(&mut b, "").unwrap();
    b.price = 600;
    let p = paid(&mut b, "auto", 40, 500, 7).unwrap();
    assert!((p["amount"] == 500 && p["days"] == 7) && p["sub"] == "");
    let v = b.snapshot("admin", 41).unwrap();
    let rows = v["payments"].as_array().unwrap();
    let waiting: Vec<_> = rows.iter().filter(|p| p["claimed"] == true).collect();
    assert!(waiting.len() == 1 && waiting[0]["id"] == "t40" && v["price"] == 600);
    answer(&mut b, "admin", "accept", "t40", 42).unwrap();
    assert_eq!(b.user("auto").unwrap().until, 12 * DAY);

    // A Cashfree pass from before auto-pay is not a claim
    paid(&mut b, "auto", 50, 600, 30).unwrap();
    let last = b.payments.len() - 1;
    b.payments[last].url = "https://payments.cashfree.com/old".into();
    assert!(answer(&mut b, "admin", "accept", "t50", 51).is_err());
}
#[test]
fn a_restored_backup_does_not_charge_twice() {
    const DAY: i64 = 86400;
    let bill = |id: &str, status: &str| Bill {
        id: id.into(),
        first: id == "a",
        status: status.into(),
        amount: 500.,
        reference: "ref".into(),
    };
    let ok = || bill("a", "SUCCESS");
    let mut b = Board::demo(0);
    send(&mut b, "rider", 10, json!({"op":"pass"})).unwrap();
    b.sync("t10", "ACTIVE", &[ok()], "x".into(), 20).unwrap();
    let t = 33 * DAY + 1;
    let sync = |b: &mut Board, bills: &[Bill]| {
        let next = b.sync("t10", "ACTIVE", bills, "new".into(), t).unwrap();
        let u = b.user("rider").unwrap();
        (next, u.until / DAY, b.payments.len())
    };
    // The backup is from before these renewals, so only Cashfree knows them
    for (bills, next, until, count) in [
        (vec![bill("p1", "SUCCESS")], Next::Nothing, 65, 2),
        (vec![bill("p1", "PENDING")], Next::Nothing, 35, 2),
        (vec![bill("p1", "FAILED")], Next::Cancel, 35, 2),
        // Several at once, in any order, count one by one
        (
            vec![bill("p2", "SUCCESS"), bill("p1", "SUCCESS")],
            Next::Nothing,
            95,
            3,
        ),
        (
            vec![bill("p1", "SUCCESS"), bill("p2", "PENDING")],
            Next::Nothing,
            65,
            3,
        ),
        (
            vec![bill("p1", "SUCCESS"), bill("p2", "FAILED")],
            Next::Cancel,
            65,
            3,
        ),
    ] {
        let mut b = b.clone();
        let bills: Vec<_> = [ok()].into_iter().chain(bills).collect();
        for _ in 0..2 {
            let got = sync(&mut b, &bills);
            assert_eq!((&got.0, got.1, got.2), (&next, until, count));
        }
        let off = next == Next::Cancel;
        let u = b.user("rider").unwrap();
        assert_eq!(u.autopay.is_empty(), off);
        assert_eq!(u.inbox.iter().any(|n| n.title == "Auto-pay is off"), off);
        assert_eq!(b.payments[1].sub, "t10");
    }

    // A pending one counts once it is paid
    let mut late = b.clone();
    sync(&mut late, &[ok(), bill("p1", "PENDING")]);
    let paid = sync(&mut late, &[ok(), bill("p1", "SUCCESS")]);
    assert_eq!(paid, (Next::Nothing, 65, 2));

    // A wrong amount gives no days, and stays pending so that nothing else is charged
    let mut short = bill("p1", "SUCCESS");
    short.amount = 1.;
    let (mut wrong, bills) = (b.clone(), [ok(), short]);
    for t in [t, t + 10 * DAY] {
        let next = wrong.sync("t10", "ACTIVE", &bills, "new".into(), t);
        assert_eq!(next, Ok(Next::Nothing));
        assert_eq!(wrong.user("rider").unwrap().until, 35 * DAY);
        assert!(wrong.payments.len() == 2 && wrong.payments[1].state == "pending");
    }

    // A save without a reply left p0 behind, which was never sent. The later p1 was
    let mut lost = b.clone();
    for (id, at) in [("p0", t), ("p1", t + 4)] {
        let next = lost.sync("t10", "ACTIVE", &[ok()], id.into(), at).unwrap();
        assert!(matches!(next, Next::Charge(p) if p.id == id));
        lost.payments[1].sub = if id == "p0" { "" } else { "t10" }.into();
    }
    let next = lost.sync("t10", "ACTIVE", &[ok()], "new".into(), t);
    assert!(matches!(next, Ok(Next::Charge(p)) if p.id == "p1"));
    let bills = [ok(), bill("p1", "PENDING")];
    assert_eq!(sync(&mut lost, &bills), (Next::Nothing, 35, 3));
    // It ends without a word, and the renewal after that goes on as usual
    let bills = [ok(), bill("p1", "SUCCESS")];
    assert_eq!(sync(&mut lost, &bills), (Next::Nothing, 65, 3));
    let next = lost.sync("t10", "ACTIVE", &bills, "p2".into(), 64 * DAY);
    assert!(matches!(next, Ok(Next::Charge(p)) if p.id == "p2"));
    assert_eq!(lost.payments[1].state, "failed");
    assert_eq!(lost.user("rider").unwrap().autopay, "t10");

    // Stopped since then: the money still counts
    let mut over = b.clone();
    let bills = [ok(), bill("p1", "SUCCESS")];
    for _ in 0..2 {
        let next = over.sync("t10", "CANCELLED", &bills, "new".into(), t);
        assert_eq!(next, Ok(Next::Nothing));
        let u = over.user("rider").unwrap();
        assert!(u.until == 65 * DAY && u.autopay.is_empty());
    }

    // An unknown auto-pay, a bill without an ID and one of another auto-pay change nothing
    let mut other = b.clone();
    assert!(
        other
            .sync("gone", "ACTIVE", &bills, "new".into(), t)
            .is_err()
    );
    assert!(other == b);
    send(&mut other, "auto", 30, json!({"op":"pass"})).unwrap();
    let before = other.payments[1].clone();
    let bills = [ok(), bill("", "SUCCESS"), bill("t30", "SUCCESS")];
    let (next, until, count) = sync(&mut other, &bills);
    assert!(matches!(next, Next::Charge(p) if p.id == "new"));
    assert!((until, count) == (35, 3) && other.payments[1] == before);
}
#[test]
fn reports_stay_private_from_the_other_person() {
    let mut b = Board::demo(100);
    started(&mut b);
    let text = "Driver harassed me";
    send(
        &mut b,
        "customer",
        102,
        json!({"op":"report","id":"t100","issue":text}),
    )
    .unwrap();
    let issue = |who| b.snapshot(who, 102).unwrap()["rides"][0]["issue"].clone();
    assert_eq!(issue("customer"), text);
    assert_eq!(issue("admin"), text);
    assert_eq!(issue("rider"), "Support request open");
}
#[test]
fn deleting_an_account_removes_the_person_but_not_the_money() {
    let mut b = Board::demo(100);
    let delete = |b: &mut Board, who: &str, demo| {
        b.act(
            Context {
                who,
                now: 130,
                id: String::new(),
                pin: String::new(),
                demo,
                routes: None,
            },
            &json!({"op":"delete"}),
        )
    };
    started(&mut b);
    assert!(delete(&mut b, "customer", false).is_err());
    assert!(delete(&mut b, "rider", false).is_err());
    send(&mut b, "admin", 120, end(true)).unwrap();
    assert!(delete(&mut b, "customer", false).is_err(), "unpaid fare");
    assert!(delete(&mut b, "rider", false).is_err(), "unanswered fare");
    send(&mut b, "rider", 125, json!({"op":"received","id":"t100"})).unwrap();
    assert!(delete(&mut b, "customer", true).is_err(), "sample account");
    delete(&mut b, "customer", false).unwrap();
    delete(&mut b, "rider", false).unwrap();

    let all = serde_json::to_string(&b).unwrap();
    for gone in [
        "Yash",
        "0000000001",
        "Aman Singh",
        "HR 20 BK 4826",
        "Outside city",
        "rider@example",
    ] {
        assert!(!all.contains(gone), "{gone} is still stored");
    }
    assert_ne!(b.users[0].phone, b.users[1].phone);
    assert_eq!(b.payments[0].amount, b.rides[0].fare.amount);
    assert_eq!(b.payments[0].user, "rider");
    let admin = b.snapshot("admin", 130).unwrap();
    assert_eq!(admin["rides"][0]["passenger"], "Deleted account");
    assert_eq!(admin["users"].as_array().unwrap().len(), 3);
    let grant =
        json!({"op":"grant","id":"rider","approved":true,"vehicle":"Bike","plate":"HR20A1"});
    assert!(send(&mut b, "admin", 130, grant).is_err());
}
#[test]
fn an_admin_answers_rider_applications() {
    let mut b = Board::demo(100);
    let apply = json!({"op":"apply","vehicle":"Auto","plate":"hr 20 zz 1111","licence":"hr-0619850034761","upi":" Ravi.K@okbank "});
    assert!(send(&mut b, "rider", 101, apply.clone()).is_err());
    for (k, bad) in [("vehicle", "Boat"), ("plate", "HR"), ("licence", "HR-12")] {
        let mut v = apply.clone();
        v[k] = json!(bad);
        assert!(send(&mut b, "new", 101, v).is_err());
        assert_eq!((b.users[4].applied, b.users[4].plate.as_str()), (0, ""));
    }
    send(&mut b, "new", 101, apply.clone()).unwrap();
    assert!(!b.users[4].approved);
    let decline = json!({"op":"decline","id":"new","reason":"Send the front page"});
    assert!(send(&mut b, "customer", 102, decline.clone()).is_err());
    send(&mut b, "admin", 102, decline.clone()).unwrap();
    assert!(send(&mut b, "admin", 102, decline).is_err(), "answered");
    assert_eq!(b.users[4].inbox[0].body, "Send the front page");

    send(&mut b, "new", 103, apply.clone()).unwrap();
    let seen = b.snapshot("admin", 103).unwrap()["users"][4].clone();
    assert_eq!(seen["applied"], 103);
    assert_eq!(seen["plate"], "HR 20 ZZ 1111");
    assert_eq!(seen["licence"], "HR-0619850034761");
    let grant =
        json!({"op":"grant","id":"new","approved":true,"vehicle":"Auto","plate":"HR 20 ZZ 1111"});
    send(&mut b, "admin", 104, grant).unwrap();
    assert!(b.users[4].approved && b.users[4].applied == 0);
    assert!(send(&mut b, "new", 105, apply).is_err());
}
#[test]
fn a_trip_link_shows_the_ride_but_no_numbers() {
    let mut b = Board::demo(100);
    book(&mut b);
    let share = json!({"op":"share","id":"t100"});
    assert!(send(&mut b, "customer", 100, share.clone()).is_err());
    send(&mut b, "rider", 101, json!({"op":"accept","id":"t100"})).unwrap();
    let amount = b.rides[0].fare.amount;
    let confirm = json!({"op":"confirm","id":"t100","amount":amount});
    send(&mut b, "customer", 101, confirm).unwrap();
    let seen = b.snapshot("customer", 101).unwrap()["rides"][0].clone();
    assert_eq!(seen["away"], json!({"km":0.3,"min":2}));

    let token = send(&mut b, "customer", 102, share.clone()).unwrap()["token"].clone();
    let again = send(&mut b, "rider", 103, share.clone()).unwrap()["token"].clone();
    assert_eq!((&token, &again), (&json!("t102"), &json!("t102")));
    assert!(send(&mut b, "cab", 103, share.clone()).is_err());
    for who in ["customer", "rider", "admin"] {
        let all = b.snapshot(who, 103).unwrap().to_string();
        assert!(!all.contains("t102"), "{who} got the link without asking");
    }
    let v = b.shared("t102", 103).unwrap();
    assert_eq!(
        (&v["driver"], &v["passenger"]),
        (&json!("Aman Singh"), &json!("Yash"))
    );
    assert!(v["position"].is_object() && v["seen"] == 100);
    let text = v.to_string();
    assert!(
        !text.contains("000000000") && !text.contains("1234"),
        "{text}"
    );
    assert!(b.shared("t102", 200).unwrap()["position"].is_null(), "old");
    assert!(b.shared("", 103).is_none() && b.shared("t100", 103).is_none());

    let stop = json!({"op":"cancel","id":"t100","reason":"Changed plans"});
    send(&mut b, "customer", 104, stop).unwrap();
    assert_eq!(
        b.shared("t102", 104).unwrap(),
        json!({"status":"cancelled","updated":104})
    );
    assert!(send(&mut b, "customer", 105, share).is_err());
}
#[test]
fn stars_add_up_and_survive_a_restart() {
    let mut b = Board::demo(100);
    assert_eq!(
        b.snapshot("rider", 100).unwrap()["me"]["rating"]["count"],
        0
    );
    started(&mut b);
    send(&mut b, "rider", 103, json!({"op":"finish","id":"t100"})).unwrap();
    send(
        &mut b,
        "customer",
        104,
        json!({"op":"review","id":"t100","rating":4}),
    )
    .unwrap();
    let live = b.snapshot("rider", 104).unwrap()["me"]["rating"].clone();
    assert_eq!(live, json!({"stars":4.0,"count":1}));
    let mut old = b.rides[0].clone();
    old.id = "t99".into();
    old.rating = 5;
    b.rides.push(old);
    let mut b: Board = from_value(json!(b)).unwrap();
    b.prepare();
    let rating = json!({"stars":4.5,"count":2});
    assert_eq!(b.snapshot("rider", 105).unwrap()["me"]["rating"], rating);
    let ride = b.snapshot("customer", 105).unwrap()["rides"][0].clone();
    assert_eq!(ride["driver"]["rating"], rating);
}
#[test]
fn names_and_support_replies() {
    let mut b = Board::demo(100);
    let name = |v: &str| json!({"op":"name","name":v});
    send(&mut b, "customer", 100, name(" यश शर्मा ")).unwrap();
    assert_eq!(b.users[0].name, "यश शर्मा");
    for (who, v) in [
        ("customer", " "),
        ("customer", &"a".repeat(81)),
        ("rider", "X"),
    ] {
        assert!(send(&mut b, who, 100, name(v)).is_err());
    }
    started(&mut b);
    let report = json!({"op":"report","id":"t100","issue":"Wrong route"});
    send(&mut b, "customer", 102, report.clone()).unwrap();
    let mut resolve = json!({"op":"resolve","id":"t100"});
    assert!(
        send(&mut b, "admin", 103, resolve.clone()).is_err(),
        "silent"
    );
    resolve["reply"] = json!("We spoke to the rider");
    send(&mut b, "admin", 103, resolve.clone()).unwrap();
    assert!(send(&mut b, "admin", 104, resolve).is_err(), "closed");
    assert_eq!(b.users[0].inbox[0].body, "We spoke to the rider");
    assert_ne!(b.users[1].inbox[0].body, "We spoke to the rider");
    send(&mut b, "customer", 105, report).unwrap();
}

#[test]
fn a_ride_finds_another_rider_before_pickup() {
    let mut b = Board::sample(100);
    book(&mut b);
    let ride = |op: &str| json!({"op":op,"id":"t100","reason":"Flat tyre","amount":0,"rating":4});
    let at = |b: &Board| {
        let r = b.rides.last().unwrap();
        (r.status.clone(), r.rider.clone())
    };
    let take = |b: &mut Board, who: &str, t: i64| {
        send(b, who, t, ride("accept")).unwrap();
        let fare = b.rides.last().unwrap().fare.amount;
        send(
            b,
            "customer",
            t,
            json!({"op":"confirm","id":"t100","amount":fare}),
        )
        .unwrap();
    };
    take(&mut b, "rider", 101);
    let pin = b.rides.last().unwrap().pin.clone();
    assert!(
        b.users[0].inbox[0].body.contains(&pin),
        "the PIN is in the notification"
    );
    let card = b.snapshot("rider", 101).unwrap()["rides"][0].clone();
    assert_eq!(card["passengerRating"]["count"], b.users[0].guest_rated);

    // The rider cancels: the others are asked, and this rider is not asked again
    let old = b.clone();
    send(&mut b, "rider", 102, ride("cancel")).unwrap();
    assert_eq!(at(&b), ("offered".into(), "".into()));
    assert!(b.has_offer("second", "t100") && !b.has_offer("rider", "t100"));
    assert!(
        b.users[0]
            .inbox
            .iter()
            .any(|n| n.body.starts_with("Finding you another"))
    );
    let told = b.touched(&old).unwrap();
    assert!(told.contains("customer") && told.contains("rider") && told.contains("second"));
    assert!(!told.contains("cab"));

    // Only the customer can ask for another rider, and nobody is left now
    take(&mut b, "second", 103);
    assert!(send(&mut b, "second", 104, ride("another")).is_err());
    send(&mut b, "customer", 104, ride("another")).unwrap();
    assert_eq!(at(&b), ("searching".into(), "".into()));

    // At the pickup a rider's cancel ends the ride, because the customer may not have come
    let mut b = Board::sample(100);
    book(&mut b);
    take(&mut b, "rider", 101);
    send(&mut b, "rider", 102, ride("arrive")).unwrap();
    send(&mut b, "rider", 103, ride("cancel")).unwrap();
    assert_eq!(at(&b).0, "cancelled");
}
#[test]
fn riders_rate_customers_too() {
    let mut b = Board::demo(100);
    started(&mut b);
    let rate = |n: i64| json!({"op":"review","id":"t100","rating":n});
    assert!(send(&mut b, "rider", 102, rate(4)).is_err());
    send(&mut b, "rider", 103, json!({"op":"finish","id":"t100"})).unwrap();
    send(&mut b, "rider", 104, rate(4)).unwrap();
    assert!(send(&mut b, "rider", 104, rate(5)).is_err());
    send(&mut b, "customer", 104, rate(5)).unwrap();
    let average = |v: &Value| (v["stars"].as_f64().unwrap(), v["count"].as_i64().unwrap());
    let me = b.snapshot("customer", 105).unwrap();
    assert_eq!(average(&me["me"]["guestRating"]), (4., 1));
    assert!(
        me["rides"][0]["guest"].is_null(),
        "a customer sees only the average"
    );
    assert_eq!(
        average(&b.snapshot("rider", 105).unwrap()["me"]["rating"]),
        (5., 1)
    );
    let stored = serde_json::to_string(&b).unwrap();
    let mut again: Board = serde_json::from_str(&stored).unwrap();
    again.prepare();
    assert_eq!(
        (again.users[0].guest_stars, again.users[0].guest_rated),
        (4, 1)
    );
}
#[test]
fn the_help_number_is_checked() {
    let mut b = Board::demo(100);
    let mut set = |help: &str| {
        let mut settings = json!(b.settings);
        settings["help"] = json!(help);
        send(
            &mut b,
            "admin",
            100,
            json!({"op":"settings","price":500,"days":30,"settings":settings}),
        )
    };
    assert!(set("98765").is_err() && set("javascript:").is_err());
    assert!(set("9876543210").is_ok() && set("").is_ok());
}

#[test]
fn names_plates_and_licences_look_real() {
    for ok in ["Yash", "यश", "Mary D'Souza Jr.", " Aman Singh "] {
        assert!(person(ok).is_ok(), "{ok}");
    }
    for bad in ["", "A", "12345", "!!!", "Aman 2", "<b>Aman", "Am\nan"] {
        assert!(person(bad).is_err(), "{bad}");
    }
    for ok in [
        "HR 20 BK 4826",
        "HR20A1",
        "DL1CAB1234",
        "HR-20-1234",
        "22 BH 1234 AB",
    ] {
        assert!(plate(ok), "{ok}");
    }
    for bad in [
        "!!!!!",
        "12345",
        "HRHRHR",
        "HR 20 BK",
        "22 XX 1234 AB",
        "HR 20 BK 48261",
        "HR 20 क 1",
    ] {
        assert!(!plate(bad), "{bad}");
    }
    for ok in [
        "HR-0619850034761",
        "HR20 20110012345",
        "RJ-13/DLC/12/123456",
    ] {
        assert!(licence(ok), "{ok}");
    }
    for bad in ["11111111", "ABCDEFGHIJ", "HR-12", "HR 20 #110012345"] {
        assert!(!licence(bad), "{bad}");
    }
}
#[test]
fn one_licence_belongs_to_one_approved_rider() {
    let mut b = Board::sample(100);
    b.user_mut("rider").unwrap().licence = "HR-0619850034761".into();
    b.user_mut("new").unwrap().licence = "HR06 19850034761".into();
    let grant =
        json!({"op":"grant","id":"new","approved":true,"vehicle":"Bike","plate":"HR 20 A 1"});
    assert!(
        send(&mut b, "admin", 100, grant.clone())
            .unwrap_err()
            .contains("licence")
    );
    b.user_mut("rider").unwrap().approved = false;
    send(&mut b, "admin", 100, grant).unwrap();
}
#[test]
fn a_zone_must_be_in_india() {
    let mut b = Board::sample(100);
    let mut zone = Zone::sample();
    zone.id.clear();
    zone.name = "Swapped".into();
    (zone.lat, zone.lng) = (zone.lng, zone.lat);
    let rev = b.settings.zones_rev;
    let save = json!({"op":"zone","zone":zone,"revision":rev});
    assert!(send(&mut b, "admin", 100, save).is_err());
}
const RECEIVER: &str = "9876543210";
fn quote(b: &mut Board, more: Value) -> Result<Value> {
    let mut v =
        json!({"op":"quote","from":b.users[0].pos,"to":{"label":"Out","lat":29.32,"lng":75.62}});
    let more = more.as_object().unwrap().clone();
    v.as_object_mut().unwrap().extend(more);
    send(b, "customer", 100, v)
}
/// Books a bike and returns every later step: who takes it, the status it leads to, the action
fn steps(b: &mut Board, parcel: bool) -> [(&'static str, &'static str, Value); 5] {
    quote(b, json!({"parcel":parcel})).unwrap();
    let receiver = if parcel { RECEIVER } else { "" };
    let book = json!({"op":"book","id":"t100","vehicle":"Bike","receiver":receiver});
    send(b, "customer", 100, book).unwrap();
    let amount = b.rides.last().unwrap().fare.amount;
    let step = |op: &str| json!({"op":op,"id":"t100","amount":amount,"pin":"1234"});
    [
        ("rider", "confirming", step("accept")),
        ("customer", "accepted", step("confirm")),
        ("rider", "arrived", step("arrive")),
        ("rider", "started", step("start")),
        ("rider", "completed", step("finish")),
    ]
}
#[test]
fn a_parcel_has_its_own_price_per_km() {
    let mut b = Board::demo(100);
    for (more, parcel, rate) in [
        (json!({"parcel":true}), true, 15),
        (json!({"parcel":false}), false, 12),
        (json!({}), false, 12),
    ] {
        let q = quote(&mut b, more).unwrap();
        let fare = &q["options"][0];
        let meters = fare["route"]["meters"].as_i64().unwrap();
        assert_eq!(q["parcel"], parcel);
        assert_eq!(fare["amount"], payout(meters, rate));
    }
    for bad in [
        json!({"parcel":"yes"}),
        json!({"parcel":1}),
        json!({"parcel":null}),
        json!({"parcel":true,"unit":"hour","units":2}),
        json!({"parcel":true,"unit":"day","units":1}),
    ] {
        assert!(quote(&mut b, bad.clone()).is_err(), "{bad}");
    }

    // On Thursdays from 5 to 6 in India the usual extra comes on top of these
    let mut zone = Zone::sample();
    zone.periods = from_value(json!([{"day":3,"start":5,"end":6,"rates":[21,498,8]}])).unwrap();
    let rates = |t| ["Bike", "Auto", "Cab"].map(|k| zone.rate(k, "km", true, t));
    assert_eq!(rates(100), [24, 500, 14]);
    assert_eq!(rates(1800), [15, 22, 32]);
}
#[test]
fn every_zone_has_a_price_for_parcels() {
    let reload = |v: Value| {
        let mut b: Board = from_value(v).unwrap();
        b.prepare();
        b
    };
    // Saved by the version before parcels
    let mut old = json!(Board::demo(100));
    let zone = old["settings"]["zones"][0].as_object_mut().unwrap();
    zone.remove("parcel");
    zone["prices"][2][0] = json!(450);
    let page = json!(zone);
    let mut b = reload(old);
    assert_eq!(b.settings.zones[0].parcel, [15, 22, 500]);

    let mut save = |zone: Value| {
        let revision = b.settings.zones_rev;
        let v = json!({"op":"zone","zone":zone,"revision":revision});
        send(&mut b, "admin", 100, v)
    };
    assert!(save(page.clone()).is_err(), "an old admin page");
    let mut save = |parcel: Value| {
        let mut zone = page.clone();
        zone["parcel"] = parcel;
        save(zone)
    };
    for bad in [json!([11, 22, 450]), json!([15, 22, 501]), json!([15, 22])] {
        assert!(save(bad.clone()).is_err(), "{bad}");
    }
    save(json!([12, 18, 450])).unwrap();
    assert_eq!(reload(json!(b)).settings.zones[0].parcel, [12, 18, 450]);
}
#[test]
fn only_the_people_on_the_trip_see_the_receiver() {
    let mut b = Board::sample(100);
    let book = |b: &Board, receiver: Value| {
        let v = json!({"op":"book","id":"t100","vehicle":"Bike","receiver":receiver});
        send(&mut b.clone(), "customer", 100, v)
    };
    quote(&mut b, json!({})).unwrap();
    assert!(book(&b, json!("")).is_ok());
    assert!(book(&b, json!(RECEIVER)).is_err(), "a ride has none");
    quote(&mut b, json!({"parcel":true})).unwrap();
    assert!(book(&b, json!("")).is_ok());
    for bad in [
        json!("987654321"),
        json!("98765432101"),
        json!("5876543210"),
        json!("+987654321"),
        json!(9876543210i64),
    ] {
        assert!(book(&b, bad.clone()).is_err(), "{bad}");
    }

    let sees = |b: &Board| {
        let all = |who| b.snapshot(who, 101).unwrap().to_string();
        ["customer", "admin", "rider", "second"].map(|who| all(who).contains(RECEIVER))
    };
    let steps = steps(&mut b, true);
    assert!(b.has_offer("rider", "t100") && b.has_offer("second", "t100"));
    assert_eq!(sees(&b), [true, true, false, false], "offered");
    for (who, status, v) in steps {
        send(&mut b, who, 101, v).unwrap();
        assert_eq!(b.rides.last().unwrap().status, status);
        let working = matches!(status, "accepted" | "arrived" | "started");
        assert_eq!(sees(&b), [true, true, working, false], "{status}");
        if status == "accepted" {
            let mut b = b.clone();
            let cancel = json!({"op":"cancel","id":"t100","reason":"Too big"});
            send(&mut b, "rider", 101, cancel).unwrap();
            assert!(b.has_offer("second", "t100"));
            assert_eq!(sees(&b), [true, true, false, false], "offered again");
        }
        if working {
            send(&mut b, "customer", 101, json!({"op":"share","id":"t100"})).unwrap();
            let page = b.shared("t101", 101).unwrap();
            assert!(page["parcel"] == true && !page.to_string().contains(RECEIVER));
        }
    }
    send(&mut b, "rider", 102, json!({"op":"received","id":"t100"})).unwrap();
    let context = Context {
        who: "customer",
        now: 103,
        id: String::new(),
        pin: String::new(),
        demo: false,
        routes: None,
    };
    b.act(context, &json!({"op":"delete"})).unwrap();
    assert!(!json!(b).to_string().contains(RECEIVER), "still stored");
}
#[test]
fn notices_say_ride_or_parcel() {
    for (parcel, expected) in [
        (
            false,
            [
                "New ride request: Bike · ₹N. Accept or decline.",
                "Trip update: Your rider has arrived. Give them the PIN 1234",
                "Trip update: Your ride has started",
                "Trip update: Ride complete. Pay your rider in cash or to their UPI ID.",
                "Trip update: Ride complete. Pay your rider in cash or to their UPI ID.",
                "Ride ended: Support ended this ride. Customer to pay ₹N.",
                "Trip update: Your ride was cancelled",
                "Ride cancelled: This ride was cancelled.",
            ],
        ),
        (
            true,
            [
                "New parcel request: Bike · ₹N. Accept or decline.",
                "Trip update: Your rider has arrived. Give them the parcel and the PIN 1234",
                "Trip update: Your parcel is on its way",
                "Trip update: Parcel delivered. Pay your rider in cash or to their UPI ID.",
                "Trip update: Parcel trip ended. Pay your rider in cash or to their UPI ID.",
                "Parcel trip ended: Support ended this parcel trip. Customer to pay ₹N.",
                "Trip update: Your parcel was cancelled",
                "Parcel cancelled: This parcel was cancelled.",
            ],
        ),
    ] {
        let mut b = Board::demo(100);
        let steps = steps(&mut b, parcel);
        let last = |b: &Board, user: usize| {
            let n = &b.users[user].inbox[0];
            let fare = format!("₹{}", b.rides[0].fare.amount);
            format!("{}: {}", n.title, n.body).replace(&fare, "₹N")
        };
        let mut told = vec![last(&b, 1)];
        assert!(REQUESTS.contains(&b.users[1].inbox[0].title.as_str()));
        let mut stuck = b.clone();
        for (who, status, v) in steps {
            if status == "completed" {
                stuck = b.clone()
            }
            send(&mut b, who, 101, v).unwrap();
            if matches!(status, "arrived" | "started" | "completed") {
                told.push(last(&b, 0))
            }
        }
        for charge in [true, false] {
            let mut b = stuck.clone();
            send(&mut b, "admin", 102, end(charge)).unwrap();
            told.extend([last(&b, 0), last(&b, 1)])
        }
        assert_eq!(told, expected);
    }
}
