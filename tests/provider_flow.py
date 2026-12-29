"""Real sign-in, payments and support actions against tests/fake_providers.py. Run by local/test.sh."""
import base64, hashlib, hmac, json, os, sys, time, urllib.error, urllib.request

API, FAKE = os.environ["RYDKRO_TEST_HOST"], os.environ["TEST_PROVIDERS"]
SECRET, ADMIN = os.environ["CASHFREE_SECRET"].encode(), os.environ["ADMIN_TOKEN"]
A = {"lat": 29.137, "lng": 75.73, "label": "A"}
B = {"lat": 29.159, "lng": 75.711, "label": "B"}
C = {"lat": 29.145, "lng": 75.727, "label": "<C>"}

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

def act(token, op, /, **body):
    return http(API + "/api/action", {"op": op, **body}, Authorization="Bearer " + token)

def ok(token, op, /, **body):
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

def event(sub, secret=SECRET):
    body = json.dumps({"data": {"subscription_id": sub}, "type": "SUBSCRIPTION_STATUS_CHANGED"}).encode()
    stamp = str(int(time.time() * 1000))
    sign = base64.b64encode(hmac.new(secret, stamp.encode() + body, hashlib.sha256).digest()).decode()
    return http(API + "/api/cashfree", body, **{"x-webhook-timestamp": stamp, "x-webhook-signature": sign})[0]

def approve(sub, amount=500, status="SUCCESS"):
    http(FAKE + "/approve", {"id": sub, "amount": amount, "status": status})

def page(path):
    with urllib.request.urlopen(API + path) as r:
        return r.read().decode(), r.headers

def remote(sub):
    return http(FAKE + "/state")[1]["subs"][sub]["subscription_status"]

def payment(key):
    return next(p for p in ok(admin, "snapshot")["payments"] if p["id"] == key)

def ride():
    """Book and start a trip; returns its ID."""
    ok(rider, "online", online=True, pos=A)
    key = ok(customer, "quote", **{"from": A, "to": B, "via": [C]})["id"]
    ok(customer, "book", id=key, vehicle="Bike")
    ok(rider, "accept", id=key)
    trip = lambda: next(r for r in ok(customer, "snapshot")["rides"] if r["id"] == key)
    ok(customer, "confirm", id=key, amount=trip()["fare"]["amount"])
    ok(rider, "arrive", id=key)
    ok(rider, "start", id=key, pin=trip()["pin"])
    ok(rider, "locate", pos=B)
    return key

assert http(API + "/api/status")[1]["demo"] is False
for path in ("about", "contact", "terms", "refunds", "privacy"):
    text, headers = page("/" + path)
    for mark in ("{company}", "{address}", "{cin}", "{email}", "{phone}", "{officer}", "{price}", "{days}", "{title}", "{body}", "Rydkro demo"):
        assert mark not in text, (path, mark)
assert "₹500 for 30 days" in page("/about")[0].replace("\n", " ").replace("  ", " ")
assert os.environ["COMPANY_NAME"] in page("/terms")[0] and headers["X-Frame-Options"] == "DENY"
assert session(mode="demo", id="admin")[0] >= 400, "demo sign-in must not exist outside demo"
assert session(mode="admin", key="wrong")[0] == 401
admin = session(mode="admin", key=ADMIN)[1]["token"]
ok(admin, "zone", revision=0, zone={"id": "", "name": "Test", "lat": A["lat"], "lng": A["lng"], "radius": 8.0, "enabled": True,
                                    "prices": [[12, 120, 800], [18, 180, 1200], [26, 300, 2000]], "parcel": [15, 22, 32], "periods": []})
customer, rider = login("9000000001", "Customer"), login("9000000002", "Rider")
rid = ok(rider, "snapshot")["me"]["id"]
grant = {"id": rid, "approved": True, "vehicle": "Bike", "plate": "HR20A1"}
ok(admin, "grant", **grant)
print("Sign-in, admin access and rider approval passed")

me = lambda: ok(rider, "snapshot")["me"]
trial = me()["until"]
sub = ok(rider, "pass")["id"]
assert ok(rider, "pass")["id"] == sub, "a second tap must not start a second auto-pay"
text, headers = page("/pay/" + sub)
assert "sub_session_" + sub in text and "sandbox" in text and headers["Referrer-Policy"] == "strict-origin"
assert "sub_session" not in page(f"/pay/{sub}?back")[0] and "sub_session" not in page("/pay/other")[0]
refused(customer, "verify", id=sub)
approve(sub, status="FAILED")
approve(sub, amount=1)
assert ok(rider, "verify", id=sub)["paid"] is False, "a failed or wrong amount must not pay the pass"
approve(sub)
assert event(sub, secret=b"wrong") >= 400 and event("") >= 400 and event("someone-else") == 200
assert me()["autopay"] == "" and event(sub) == 200 and event(sub) == 200
assert me()["autopay"] == sub and me()["until"] == trial + 30 * 86400, me()
assert ok(rider, "verify", id=sub)["paid"] is True and "sub_session" not in page("/pay/" + sub)[0]
assert payment(sub)["order"] == "CF1" and "url" not in payment(sub)
refused(rider, "pass")
ok(rider, "stop")
for _ in range(50):
    if remote(sub) == "CANCELLED":
        break
    time.sleep(0.1)
assert remote(sub) == "CANCELLED" and me()["until"] == trial + 30 * 86400
print("Auto-pay: approval, wrong amount, forged event, double tap and stop passed")

# A waiting phone is answered the moment its own ride changes, and not for a stranger's change
import threading
def wait_for(token, seconds):
    seen = ok(token, "snapshot")
    begin = time.monotonic()
    v = act(token, "snapshot", version=seen["version"], hour=(seen["now"] + 19800) // 3600, wait=seconds)[1]
    return time.monotonic() - begin, v
key = ride()
answers = {}
stranger = login("9000000003", "Stranger")
jobs = [threading.Thread(target=lambda n=n, t=t, s=s: answers.update({n: wait_for(t, s)})) for n, t, s in [("customer", customer, 10), ("stranger", stranger, 3)]]
[j.start() for j in jobs]
time.sleep(1)
assert ok(rider, "locate", pos={**A, "lat": A["lat"] + 0.002}) == {"ring": None, "on": True}
[j.join() for j in jobs]
took, v = answers["customer"]
assert took < 2 and abs(v["rides"][0]["position"]["lat"] - A["lat"] - 0.002) < 1e-9, answers["customer"]
took, v = answers["stranger"]
assert 2.5 < took < 5 and v.get("unchanged") is True, (took, v)
ok(rider, "locate", pos=B)
# A tap brings the new screen back with it
tap = ok(customer, "read", fresh=True)["fresh"]
after = ok(customer, "snapshot")
assert tap["version"] == after["version"] and tap["rides"] == after["rides"] and tap["me"] == after["me"]
assert ok(customer, "read") == {}
print("Live updates passed")

token = ok(customer, "share", id=key)["token"]
with urllib.request.urlopen(API + "/trip/" + token) as web:
    text = web.read().decode()
    assert "&lt;C&gt;" in text and "Customer’s ride" in text and "On the way to B." in text and web.headers["Referrer-Policy"] == "no-referrer", text
ok(rider, "finish", id=key)
refused(customer, "quote", **{"from": A, "to": B})
for near, sent in [({"lat": 19.15, "lng": 72.99}, '{"latitude": 19.15, "longitude": 72.99}'), (None, "null"), ({"lat": 200, "lng": 72.99}, "null")]:
    assert ok(customer, "places", query="station", near=near)["places"][0]["label"] == sent, "Google must get the point to search near"
due = ok(customer, "snapshot")["payments"][0]
assert due["upi"] == "" and due["payee"] == "Rider"
ok(rider, "upi", upi="Rider.1@okbank")
assert ok(customer, "snapshot")["payments"][0]["upi"] == "rider.1@okbank"
refused(customer, "received", id=key)
refused(rider, "online", online=True, pos=A)
ok(rider, "received", id=key)
assert payment(due["id"])["state"] == "paid"
assert http(FAKE + "/state")[1]["routes"][:2] == [1, 1], "Google must get the stop"
print("Fare paid straight to the rider, stops and trip link passed")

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

if os.environ.get("TEST_MONGO_URL"):
    for _ in range(50):
        figures = ok(admin, "metrics")["groups"]
        if figures["day"].get("fare.waived"):
            break
        time.sleep(0.1)
    assert figures["day"] == figures["month"] and figures["day"]["fare.paid"] == [1, due["amount"]] and figures["day"]["pass.paid"] == [1, 500], figures
    refused(customer, "metrics")
    print("Figures from MongoDB passed")

settings = ok(admin, "snapshot")["settings"]
def company(upi):
    ok(admin, "settings", price=500, days=30, settings={**settings, "upi": upi})
company("Rydkro@okbank")
assert ok(rider, "snapshot")["settings"]["upi"] == "rydkro@okbank"
until = me()["until"]
refused(rider, "pass")
paid = {"paid": True, "amount": 500, "days": 30}
hand = ok(rider, "pass", **paid)["id"]
assert ok(rider, "pass", **paid)["id"] == hand and hand not in http(FAKE + "/state")[1]["subs"]
refused(rider, "accept", id=hand)
refused(rider, "verify", id=hand)
ok(admin, "accept", id=hand)
refused(admin, "accept", id=hand)
assert me()["until"] == until + 30 * 86400 and me()["autopay"] == "", me()
company("") # While the rider was paying
again = ok(rider, "pass", **paid)["id"]
ok(admin, "reject", id=again)
assert payment(again)["state"] == "failed" and me()["inbox"][0]["title"] == "Payment not found"
print("Pass paid by hand passed")

ok(rider, "push", token="ExponentPushToken[rider]")
receiver = "9876543210"
for parcel, title, fare in (False, "New ride request", 48), (True, "New parcel request", 60):
    ok(rider, "online", online=True, pos=A)
    q = ok(customer, "quote", **{"from": A, "to": B, "parcel": parcel})
    key = q["id"]
    assert q["parcel"] is parcel and q["options"][0]["amount"] == fare, q
    ok(customer, "book", id=key, vehicle="Bike", receiver=receiver if parcel else "")
    for _ in range(50):
        push = [m for m in http(FAKE + "/state")[1]["pushed"] if m["data"]["ride"] == key]
        if push:
            break
        time.sleep(0.1)
    assert [(m["title"], m["sound"], m["channelId"]) for m in push] == [(title, "request.wav", "requests")], push
    if not parcel:
        ok(customer, "cancel", id=key, reason="Test")
knows = lambda who: receiver in json.dumps(ok(who, "snapshot"))
ok(rider, "accept", id=key)
assert not knows(rider) and knows(customer) and knows(admin)
ok(customer, "confirm", id=key, amount=60)
assert knows(rider), "the rider needs the receiver's number on the trip"
link = "/trip/" + ok(customer, "share", id=key)["token"]
text = page(link)[0]
assert "Customer’s parcel" in text and "until the parcel trip ends" in text and receiver not in text, text
ok(rider, "arrive", id=key)
ok(rider, "start", id=key, pin=next(r for r in ok(customer, "snapshot")["rides"] if r["id"] == key)["pin"])
ok(rider, "locate", pos=B)
ok(rider, "finish", id=key)
assert not knows(rider) and "This parcel trip ended" in page(link)[0]
ok(rider, "received", id=key)
print("Parcels: price, ringing, the receiver's number and the trip link passed")

key = ride()
refused(customer, "delete")
ok(rider, "finish", id=key)
refused(customer, "delete")
ok(rider, "unpaid", id=key)
refused(customer, "delete")
ok(admin, "waive", id="fare-" + key)
other = login("9000000001")
ok(customer, "delete")
for token in (customer, other):
    assert act(token, "snapshot")[0] == 401, "deleting an account must sign out every phone"
trip = next(r for r in ok(admin, "snapshot")["rides"] if r["id"] == key)
assert trip["passenger"] == "Deleted account" and trip["from"]["label"] == "Removed" and not knows(admin), trip
again = login("9000000001", "New")
fresh = ok(again, "snapshot")
assert fresh["me"]["name"] == "New" and not fresh["rides"] and not fresh["payments"], fresh
print("Account deletion and signing up again passed")
with open(sys.argv[1], "w") as f:
    f.write(f"{again} {admin}\n")
