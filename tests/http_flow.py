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
p=call("customer","fare",id=key)
assert p["amount"]==48 and p["user"]=="rider"
assert call("customer","simulate",id=p["id"])=={}
assert call("rider","snapshot")["payments"][0]["state"]=="settling"
assert call("admin","bank",id=p["id"])=={}
assert call("customer","snapshot")["payments"][0]["state"]=="settled"
assert call("admin","announce",audience="riders",title="Update",body="Check rates")=={}
assert call("rider","snapshot")["me"]["inbox"][0]["body"]=="Check rates"
assert all(n["body"]!="Check rates" for n in call("new","snapshot")["me"]["inbox"])
print("Passed HTTP checks for authentication, roles, duplicate requests, trip PIN, fares, settlement and announcements")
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
q=call("customer","quote",unit="hour",units=2,**{"from":a,"to":{"lat":29.159,"lng":75.711,"label":"Hisar Junction"}})
assert q["options"][0]["amount"]==290
print("Zone authority and package pricing passed")
