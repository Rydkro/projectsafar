"""Real sign-in, payments and support actions against tests/fake_providers.py. Run by local/test.sh."""
import base64, hashlib, hmac, json, os, sys, time, urllib.error, urllib.request

API, FAKE = os.environ["RYDKRO_TEST_HOST"], os.environ["TEST_PROVIDERS"]
SECRET, ADMIN = os.environ["CASHFREE_SECRET"].encode(), os.environ["ADMIN_TOKEN"]
A = {"lat": 29.137, "lng": 75.73, "label": "A"}
B = {"lat": 29.159, "lng": 75.711, "label": "B"}

def http(url, body=None, **headers):
    data = body if body is None or isinstance(body, bytes) else json.dumps(body).encode()
    q = urllib.request.Request(url, data, {"Content-Type": "application/json", **headers})
    try:
        with urllib.request.urlopen(q, timeout=20) as r:
            return r.status, json.load(r)
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or b"null")

def session(**body):
    return http(API + "/api/session", body)

def act(token, op, **body):
    return http(API + "/api/action", {"op": op, **body}, Authorization="Bearer " + token)

def ok(token, op, **body):
    status, reply = act(token, op, **body)
    assert status == 200 and "error" not in reply, (op, status, reply)
    return reply

def refused(token, op, **body):
    status, reply = act(token, op, **body)
    assert status >= 400, (op, "should have been refused", reply)

def sms(phone):
    assert session(mode="send", phone=phone)[0] in (200, 429)  # 429 within a minute: the last code still works
    return http(FAKE + "/state")[1]["codes"][phone]

def login(phone, name=""):
    code = sms(phone)
    assert session(mode="verify", phone=phone, code="000000", name=name)[0] == 401
    return session(mode="verify", phone=phone, code=code, name=name)[1]["token"]

def event(link, order=None, status="PAID", secret=SECRET):
    data = {"link_id": link, "link_status": status, "order": order and {"order_id": order, "transaction_status": "SUCCESS"}}
    body, stamp = json.dumps({"data": data, "type": "PAYMENT_LINK_EVENT"}).encode(), str(int(time.time() * 1000))
    sign = base64.b64encode(hmac.new(secret, stamp.encode() + body, hashlib.sha256).digest()).decode()
    return http(API + "/api/cashfree", body, **{"x-webhook-timestamp": stamp, "x-webhook-signature": sign})[0]

def pay(link, order, amount):
    http(FAKE + "/pay", {"link": link, "order": order, "amount": amount})

def payment(key):
    return next(p for p in ok(admin, "snapshot")["payments"] if p["id"] == key)

def ride():
    """Book and start a trip; returns its ID."""
    ok(rider, "online", online=True, pos=A)
    key = ok(customer, "quote", **{"from": A, "to": B})["id"]
    ok(customer, "book", id=key, vehicle="Bike")
    ok(rider, "accept", id=key)
    trip = lambda: next(r for r in ok(customer, "snapshot")["rides"] if r["id"] == key)
    ok(customer, "confirm", id=key, amount=trip()["fare"]["amount"])
    ok(rider, "arrive", id=key)
    ok(rider, "start", id=key, pin=trip()["pin"])
    ok(rider, "locate", pos=B)
    return key

assert http(API + "/api/status")[1]["demo"] is False
with urllib.request.urlopen(API + "/privacy") as page:
    assert os.environ["COMPANY_NAME"] in page.read().decode() and page.headers["X-Frame-Options"] == "DENY"
assert session(mode="demo", id="admin")[0] >= 400, "demo sign-in must not exist outside demo"
assert session(mode="admin", key="wrong")[0] == 401
admin = session(mode="admin", key=ADMIN)[1]["token"]
ok(admin, "zone", revision=0, zone={"id": "", "name": "Test", "lat": A["lat"], "lng": A["lng"], "radius": 8.0, "enabled": True,
                                    "prices": [[12, 120, 800], [18, 180, 1200], [26, 300, 2000]], "periods": []})
customer, rider = login("9000000001", "Customer"), login("9000000002", "Rider")
rid = ok(rider, "snapshot")["me"]["id"]
grant = {"id": rid, "approved": True, "vehicle": "Bike", "plate": "HR20A1"}
refused(admin, "grant", vendor="inactive", **grant)
ok(admin, "grant", vendor="vendor_1", **grant)
print("Sign-in, admin access and rider approval passed")

key = ride()
ok(rider, "finish", id=key)
fare = ok(customer, "fare", id=key)
first, amount = fare["id"], payment(fare["id"])["amount"]
refused(customer, "quote", **{"from": A, "to": B})
assert event(first, "O1", secret=b"wrong") >= 400
assert event(first, "O1") >= 500, "an event without a paid order must be sent again"
pay(first, "O0", 1)
assert ok(customer, "verify", id=first)["paid"] is False, "a wrong amount must not pay the fare"
http(FAKE + "/link", {"link": first, "status": "EXPIRED"})
assert event(first, status="EXPIRED") == 200
assert ok(customer, "fare", id=key)["url"].endswith("_1"), "an expired link must be replaced"
pay(first + "_1", "O1", amount)
assert event(first + "_1", "O1") == 200 and event(first + "_1", "O1") == 200
p = payment(first)
assert p["paid"] and p["order"] == "O1" and not p["extra"], p
pay(first, "O2", amount)
assert event(first, "O2") == 200
assert payment(first)["extra"] == ["O2"], "a second payment must be flagged"
ok(admin, "verify", id=first)
assert payment(first)["state"] == "settled" and payment(first)["utr"] == "UTR-O1", payment(first)
print("Payment, expired link, double payment, forged event and settlement passed")

key = ride()
token = ok(customer, "share", id=key)["token"]
with urllib.request.urlopen(API + "/trip/" + token) as page:
    text = page.read().decode()
    assert "Customer’s ride" in text and "On the way to B." in text and page.headers["Referrer-Policy"] == "no-referrer", text
ok(rider, "finish", id=key)
link = ok(customer, "fare", id=key)["id"]
ok(rider, "cash", id=key)
assert ok(customer, "verify", id=link)["paid"] is True
pay(link, "O3", amount)
assert event(link, "O3") == 200
p = payment(link)
assert p["state"] == "cash" and p["extra"] == ["O3"] and not p["utr"], p
print("Cash and an online payment on top of it passed")

key = ride()
refused(customer, "end", id=key, charge=False, reason="x")
ok(admin, "end", id=key, charge=True, reason="Phone died")
unpaid = next(p["id"] for p in ok(admin, "snapshot")["payments"] if p["ride"] == key)
refused(customer, "waive", id=unpaid)
ok(admin, "waive", id=unpaid)
key = ride()
ok(admin, "end", id=key, charge=False, reason="Phone died")
ok(customer, "report", id=key, issue="Private complaint")
assert "Private complaint" not in json.dumps(ok(rider, "snapshot"))
ok(customer, "quote", **{"from": A, "to": B})
print("Stuck trips, waiver and private reports passed")

key = ride()
refused(customer, "delete")
ok(rider, "finish", id=key)
refused(customer, "delete")
ok(admin, "waive", id=ok(customer, "fare", id=key)["id"])
other = login("9000000001")
ok(customer, "delete")
for token in (customer, other):
    assert act(token, "snapshot")[0] == 401, "deleting an account must sign out every phone"
trip = next(r for r in ok(admin, "snapshot")["rides"] if r["id"] == key)
assert trip["passenger"] == "Deleted account" and trip["from"]["label"] == "Removed", trip
again = login("9000000001", "New")
fresh = ok(again, "snapshot")
assert fresh["me"]["name"] == "New" and not fresh["rides"] and not fresh["payments"], fresh
print("Account deletion and signing up again passed")
with open(sys.argv[1], "w") as f:
    f.write(f"{again} {admin}\n")
