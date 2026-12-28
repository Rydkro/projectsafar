import os
import json
import urllib.request
from urllib.error import HTTPError
from concurrent.futures import ThreadPoolExecutor

base = os.getenv("RYDKRO_TEST_HOST", "http://127.0.0.1:8787")
client = urllib.request.build_opener(urllib.request.ProxyHandler({}))
assert json.load(client.open(base + "/api/status"))["demo"] is True

def request(path, body, token=""):
    q = urllib.request.Request(base + "/api/" + path, data=json.dumps(body).encode(), headers={"Content-Type":"application/json","Authorization":"Bearer "+token})
    try:
        with client.open(q, timeout=10) as resp:
            return json.load(resp)
    except HTTPError as err:
        return json.load(err)

assert "error" in request("session",{"mode":"test-send","id":"admin"})
code=request("session",{"mode":"test-send","id":"rider"})["test_code"]
assert "error" in request("session",{"mode":"test-verify","id":"rider","code":"000000"})
assert "token" in request("session",{"mode":"test-verify","id":"rider","code":code})
assert "error" in request("session",{"mode":"test-verify","id":"rider","code":code})
tokens = {i:request("session", {"mode":"demo", "id":i})["token"] for i in ("rider","customer","cab","second","admin","new")}
def call(user, op, **kwargs):
    return request("action",dict(op=op,**kwargs),tokens[user])
assert "error" in request("action",{"op":"snapshot"})
assert "error" in call("new","grant",id="new",approved=True)
assert "error" in call("customer","online",online=True,pos={"lat":29,"lng":70,"label":"Test"})
a=call("customer","snapshot")["me"]["pos"]
assert call("customer","nearby",pos=a)["count"]==4
q=call("customer","quote",**{"from":a,"to":{"lat":29.159,"lng":75.711,"label":"Hisar Junction"}})
key=q["id"]
assert q["options"][0]["amount"]==48
with ThreadPoolExecutor(max_workers=5) as pool:
    results=list(pool.map(lambda _:call("customer","book",id=key,vehicle="Bike"),range(5)))
assert all("error" not in r for r in results)
assert sum(r["id"]==key for r in call("admin","snapshot")["rides"])==1
assert "error" in call("cab","accept",id=key)
assert call("second","snapshot")["rides"][0]["fare"]["amount"]==48
assert call("rider","snapshot")["rides"][0]["fare"]["amount"]==48
assert call("rider","accept",id=key)=={}
assert "error" in call("second","accept",id=key)
assert "error" in call("rider","arrive",id=key)
review=call("customer","snapshot")["rides"][0]
assert review["status"]=="confirming" and review["fare"]["amount"]==48
assert not any(k in review for k in ("pin","position","driverPhone","offers"))
assert "error" in call("customer","confirm",id=key,amount=56)
assert call("customer","confirm",id=key,amount=48)=={}
assert call("rider","arrive",id=key)=={}
assert "pin" not in call("rider","snapshot")["rides"][0]
pin=call("customer","snapshot")["rides"][0]["pin"]
assert "warning" in call("rider","start",id=key,pin="0000")
assert call("rider","start",id=key,pin=pin)=={}
assert call("rider","finish",id=key)=={}
assert "error" in call("rider","finish",id=key)
p=call("customer","snapshot")["payments"][0]
assert p["amount"]==48 and p["user"]=="rider" and p["upi"]=="rider@example" and p["state"]=="pending"
assert "error" in call("customer","received",id=key) and "error" in call("rider","simulate",id=p["id"])
assert call("rider","received",id=key)=={}
assert call("customer","snapshot")["payments"][0]["state"]=="paid"
p=call("rider","pass")
assert "error" in call("customer","simulate",id=p["id"]) and call("rider","simulate",id=p["id"])=={}
assert call("rider","snapshot")["me"]["autopay"]==p["id"] and call("rider","stop")=={} and "error" in call("rider","stop")
assert call("admin","announce",audience="riders",title="Update",body="Check rates")=={}
assert call("rider","snapshot")["me"]["inbox"][0]["body"]=="Check rates"
assert all(n["body"]!="Check rates" for n in call("new","snapshot")["me"]["inbox"])
print("Passed HTTP checks for authentication, roles, duplicate requests, trip PIN, fares, auto-pay and announcements")
before=call("customer","snapshot")
if "version" in before:
    assert call("customer","snapshot",version=before["version"],hour=(before["now"]+19800)//3600)["unchanged"]
assert "error" in call("customer","metrics")
q=call("customer","quote",**{"from":a,"to":{"lat":29.159,"lng":75.711,"label":"Hisar Junction"}})
key=q["id"]
assert call("customer","book",id=key,vehicle="Bike")=={}
with ThreadPoolExecutor(max_workers=2) as pool:
    results=list(pool.map(lambda who:call(who,"accept",id=key),["rider","second"]))
assert sum(r=={} for r in results)==1
review=call("customer","snapshot")["rides"][0]
assert review["rider"]==["rider","second"][results.index({})]
assert review["fare"]["amount"]==48
assert "error" in call("customer","confirm",id=key,amount=56)
assert call("customer","cancel",id=key,reason="Declined fare")=={}
assert all(p["ride"]!=key for p in call("customer","snapshot")["payments"])
print("Passed OTP replay, concurrent acceptance, estimate mismatch and zero-charge cancellation")

assert "error" in call("rider","rate",rate=999)
settings=call("admin","snapshot")["settings"]
assert settings["interval"]==20
zone=settings["zones"][0]
assert "error" in call("rider","zone",zone=zone,revision=settings["zones_rev"])
zone["prices"][0][1]=145
assert call("admin","zone",zone=zone,revision=settings["zones_rev"])=={}
q=call("customer","quote",unit="hour",units=2,**{"from":a,"to":{"lat":29.159,"lng":75.711,"label":"<b>Yash</b> & co"}})
assert q["options"][0]["amount"]==290
print("Zone authority and package pricing passed")

def page(token):
    try:
        with client.open(base+"/trip/"+token,timeout=10) as r:
            return r.status, r.read().decode()
    except HTTPError as err:
        return err.code, err.read().decode()
assert "error" in call("customer","name",name="<b>Yash</b> & co") and "error" in call("customer","name",name="123")
assert call("customer","book",id=q["id"],vehicle="Bike")=={}
key=q["id"]
assert "error" in call("customer","share",id=key)
assert call("second","accept",id=key)=={}
assert call("customer","confirm",id=key,amount=290)=={}
trip=call("customer","snapshot")["rides"][0]
assert trip["away"]["min"]>=2 and set(trip["driver"])=={"name","plate","rating"}
link=call("customer","share",id=key)["token"]
assert call("second","share",id=key)["token"]==link and "error" in call("cab","share",id=key)
status,text=page(link)
assert status==200 and "&lt;b&gt;Yash&lt;/b&gt; &amp; co" in text and "<b>Yash" not in text
assert "Nikhil Rao" in text and "maps/search" in text and "http-equiv" in text
assert trip["pin"] not in text and "00000000" not in text
assert page("r"+"0"*32)[0]==404 and page(key)[0]==404
assert call("second","arrive",id=key)=={}
assert call("second","start",id=key,pin=trip["pin"])=={}
assert call("second","finish",id=key)=={}
status,text=page(link)
assert status==200 and "This ride ended" in text and "Nikhil" not in text and "http-equiv" not in text
assert "error" in call("customer","received",id=key) and "error" in call("customer","quote",**{"from":a,"to":trip["to"]})
assert call("second","received",id=key)=={} and "error" in call("second","received",id=key)
assert call("customer","snapshot")["payments"][0]["state"]=="paid"
assert call("customer","review",id=key,rating=5)=={}
assert call("customer","quote",**{"from":a,"to":trip["to"]})["options"]
print("Fares, ratings and the live trip link passed")
assert call("new","apply",vehicle="Bike",plate="HR 20 ZZ 1111",licence="HR-0619850034761",upi="ravi@okbank")=={}
assert next(u for u in call("admin","snapshot")["users"] if u["id"]=="new")["applied"]
assert call("admin","decline",id="new",reason="Number does not match")=={}
assert call("new","snapshot")["me"]["inbox"][0]["body"]=="Number does not match"
assert call("customer","report",id=key,issue="Lost my helmet")=={}
assert "error" in call("admin","resolve",id=key)
assert call("admin","resolve",id=key,reply="The rider has it")=={}
assert call("customer","snapshot")["me"]["inbox"][0]["body"]=="The rider has it"
assert call("customer","name",name="Yash")=={}
print("Rider applications, support replies and names passed")
