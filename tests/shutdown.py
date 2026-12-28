"""A stop signal lets waiting requests finish. Run by local/test.sh, which checks the exit code: shutdown.py <pid> <token>"""
import json, os, signal, sys, time, urllib.request
from concurrent.futures import ThreadPoolExecutor

API, FAKE = os.environ["RYDKRO_TEST_HOST"], os.environ["TEST_PROVIDERS"]
SLOW = "9000000099"  # tests/fake_providers.py takes 2 s for this one

def post(path, **body):
    q = urllib.request.Request(API + path, json.dumps(body).encode(), {"Content-Type": "application/json", "Authorization": "Bearer " + sys.argv[2]})
    with urllib.request.urlopen(q, timeout=40) as r:
        return r.status, json.load(r), time.monotonic()

version = post("/api/action", op="snapshot")[1]["version"]
with ThreadPoolExecutor() as pool:
    hour = int(time.time() + 19800) // 3600
    poll = pool.submit(post, "/api/action", op="snapshot", wait=25, version=version, hour=hour)
    sms = pool.submit(post, "/api/session", mode="send", phone=SLOW)
    while SLOW not in json.load(urllib.request.urlopen(FAKE + "/state"))["codes"]:
        time.sleep(0.05)
    time.sleep(0.5)
    assert not poll.done() and not sms.done(), "both must still wait"
    os.kill(int(sys.argv[1]), signal.SIGTERM)
    sent = time.monotonic()
    status, reply, at = poll.result()
    assert status == 200 and reply["unchanged"] and at - sent < 1, (status, reply, at - sent)
    assert sms.result()[0] == 200
print("Waiting requests finish on a stop signal")
