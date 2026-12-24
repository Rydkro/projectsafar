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
    send(&mut b, "rider", 101, json!({"op":"reject","id":"t100"})).unwrap();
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
    assert_eq!(b.settings.zones[0].rate("Bike", "km", 100), 21);
    assert_eq!(b.settings.zones[0].rate("Bike", "km", 1800), 12);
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
fn complete_once_with_vendor_snapshot() {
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
    assert_eq!(b.payments[0].vendor, "test_rider");
    assert_eq!(b.payments[0].amount, b.rides[0].fare.amount);
    assert!(
        send(
            &mut b,
            "rider",
            108,
            json!({"op":"simulate","id":"fare-t100"})
        )
        .is_err()
    );
    send(
        &mut b,
        "customer",
        109,
        json!({"op":"simulate","id":"fare-t100"}),
    )
    .unwrap();
    assert_eq!(b.payments[0].state, "settling");
    send(&mut b, "admin", 110, json!({"op":"bank","id":"fare-t100"})).unwrap();
    assert_eq!(b.payments[0].state, "settled");
    assert!(!b.users[1].inbox.is_empty());
}
#[test]
fn approvals_expiry_and_trial() {
    let mut b = Board::demo(100);
    let grant =
        json!({"op":"grant","id":"new","approved":true,"vehicle":"Bike","plate":"HR 12345"});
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
    b.settle(id, until).unwrap();
    b.settle(id, until + 1).unwrap();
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
fn unpaid_fare_can_be_replaced_waived_and_double_paid() {
    let mut b = Board::demo(100);
    started(&mut b);
    send(&mut b, "rider", 103, json!({"op":"finish","id":"t100"})).unwrap();
    let id = b.payments[0].id.clone();
    assert_eq!(id, "fare-t100");
    b.payments[0].attempt = 1;
    assert_eq!(b.payments[0].link_ids(), ["fare-t100", "fare-t100_1"]);

    let quote =
        json!({"op":"quote","from":b.users[0].pos,"to":{"label":"Out","lat":29.32,"lng":75.62}});
    assert!(send(&mut b, "customer", 104, quote.clone()).is_err());
    let waive = json!({"op":"waive","id":id});
    assert!(send(&mut b, "customer", 104, waive.clone()).is_err());
    send(&mut b, "admin", 104, waive.clone()).unwrap();
    assert!(send(&mut b, "admin", 104, waive).is_err());
    assert_eq!(b.users[0].inbox[0].title, "Fare waived");
    send(&mut b, "customer", 105, quote).unwrap();

    // The old link still works, so a late payment counts, and a second one is kept for a refund
    b.receive(&id, vec![], 106).unwrap();
    assert!(!b.payments[0].paid);
    b.receive(&id, vec!["O1".into()], 106).unwrap();
    b.receive(&id, vec!["O1".into(), "O2".into()], 107).unwrap();
    b.receive(&id, vec!["O2".into()], 108).unwrap();
    let p = &b.payments[0];
    assert_eq!(
        (p.state.as_str(), p.paid_at, p.order.as_str()),
        ("settling", 106, "O1")
    );
    assert_eq!(p.extra, ["O2"]);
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
    b.settle("fare-t100", 125).unwrap();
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
    ] {
        assert!(!all.contains(gone), "{gone} is still stored");
    }
    assert_ne!(b.users[0].phone, b.users[1].phone);
    assert_eq!(b.payments[0].amount, b.rides[0].fare.amount);
    assert_eq!(b.payments[0].vendor, "test_rider");
    let admin = b.snapshot("admin", 130).unwrap();
    assert_eq!(admin["rides"][0]["passenger"], "Deleted account");
    assert_eq!(admin["users"].as_array().unwrap().len(), 3);
    let grant =
        json!({"op":"grant","id":"rider","approved":true,"vehicle":"Bike","plate":"HR20A1"});
    assert!(send(&mut b, "admin", 130, grant).is_err());
}
#[test]
fn only_the_rider_confirms_cash() {
    let mut b = Board::demo(100);
    started(&mut b);
    let cash = json!({"op":"cash","id":"t100"});
    assert!(
        send(&mut b, "rider", 102, cash.clone()).is_err(),
        "not over"
    );
    send(&mut b, "rider", 103, json!({"op":"finish","id":"t100"})).unwrap();
    for who in ["customer", "cab"] {
        assert!(send(&mut b, who, 104, cash.clone()).is_err());
    }
    send(&mut b, "rider", 104, cash.clone()).unwrap();
    assert!(send(&mut b, "rider", 105, cash).is_err(), "twice");
    assert_eq!(b.users[0].inbox[0].title, "Payment confirmed");
    let quote =
        json!({"op":"quote","from":b.users[0].pos,"to":{"label":"Out","lat":29.32,"lng":75.62}});
    send(&mut b, "customer", 105, quote).unwrap();

    // The payment link still works, so money sent there as well has to go back
    b.receive("fare-t100", vec!["O1".into()], 106).unwrap();
    let p = &b.payments[0];
    assert!(p.paid);
    assert_eq!(
        (p.state.as_str(), p.paid_at, p.order.as_str()),
        ("cash", 104, "")
    );
    assert_eq!(p.extra, ["O1"]);
}
#[test]
fn an_admin_answers_rider_applications() {
    let mut b = Board::demo(100);
    let apply =
        json!({"op":"apply","vehicle":"Auto","plate":"hr 20 zz 1111","licence":"hr-0619850034761"});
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
    b.count_stars();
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
