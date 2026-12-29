"""Stands in for Cashfree, Google, the SMS relay and Expo push. Follows Cashfree's 2025-01-01 docs; it is not Cashfree."""
import json, os, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

subs, bills, codes, pushed, routes = {}, {}, {}, [], []

class Handler(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def reply(self, status, value):
        body = json.dumps(value).encode()
        self.send_response(status)
        self.send_header("content-type", "application/json")
        self.send_header("content-length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        part = self.path.strip("/").split("/")
        if self.path == "/state":
            return self.reply(200, {"subs": subs, "bills": bills, "codes": codes, "pushed": pushed, "routes": routes})
        if part[:2] == ["pg", "subscriptions"] and part[2] in subs:
            return self.reply(200, bills[part[2]] if part[-1] == "payments" else subs[part[2]])
        self.reply(404, {})

    def do_POST(self):
        v = json.loads(self.rfile.read(int(self.headers["content-length"])))
        if self.path == "/pg/subscriptions":
            key = v["subscription_id"]
            if key in subs:
                return self.reply(409, {})
            assert v["plan_details"]["plan_type"] == "ON_DEMAND" and "@" in v["customer_details"]["customer_email"]
            subs[key] = {**v, "subscription_status": "INITIALIZED", "subscription_session_id": "sub_session_" + key}
            bills[key] = []
            return self.reply(200, subs[key])
        if self.path == "/pg/subscriptions/pay":
            bills[v["subscription_id"]].append({**v, "payment_status": "PENDING", "cf_payment_id": "CF-" + v["payment_id"]})
            return self.reply(200, {})
        if self.path.endswith("/manage"):
            assert v["action"] == "CANCEL"
            subs[v["subscription_id"]]["subscription_status"] = "CANCELLED"
            return self.reply(200, {})
        if self.path == "/sms":
            codes[v["phone"][3:]] = v["code"]
            if v["phone"].endswith("9000000099"):
                time.sleep(2)  # For tests/shutdown.py
            return self.reply(200, {})
        if self.path == "/v1/places:searchText":
            near = v.get("locationBias", {}).get("circle", {}).get("center")
            return self.reply(200, {"places": [{"displayName": {"text": json.dumps(near)}, "formattedAddress": v["textQuery"], "location": {"latitude": 29.1, "longitude": 75.7}}]})
        if self.path == "/directions/v2:computeRoutes":
            routes.append(len(v["intermediates"]))
            return self.reply(200, {"routes": [{"distanceMeters": 4000, "duration": "600s", "polyline": {"encodedPolyline": ""}}]})
        if self.path == "/--/api/v2/push/send":
            pushed.extend(v)
            return self.reply(200, {"data": [{"status": "ok", "id": "x"} for _ in v]})
        # Test controls
        if self.path == "/approve":
            subs[v["id"]]["subscription_status"] = "ACTIVE"
            bills[v["id"]].append({"payment_id": "auth", "payment_type": "AUTH", "payment_status": v["status"], "payment_amount": v["amount"], "cf_payment_id": "CF1"})
            return self.reply(200, {})
        self.reply(404, {})

ThreadingHTTPServer(("127.0.0.1", int(os.environ["FAKE_PORT"])), Handler).serve_forever()
