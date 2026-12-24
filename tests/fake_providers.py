"""Stands in for Cashfree, Google, the SMS relay and Expo push. Follows Cashfree's 2025-01-01 docs; it is not Cashfree."""
import json, os
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

links, orders, codes, pushed = {}, {}, {}, []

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
            return self.reply(200, {"links": links, "codes": codes, "pushed": len(pushed)})
        if part[:2] == ["pg", "links"] and part[2] in links:
            return self.reply(200, orders.get(part[2], []) if part[-1] == "orders" else links[part[2]])
        if part[:3] == ["pg", "easy-split", "vendors"] and part[3] != "inactive":
            return self.reply(200, {"vendor_id": part[3], "status": "ACTIVE"})
        self.reply(404, {})

    def do_POST(self):
        v = json.loads(self.rfile.read(int(self.headers["content-length"])))
        if self.path == "/pg/links":
            key = v["link_id"]
            if key in links:
                return self.reply(409, {})
            links[key] = {**v, "link_status": "ACTIVE", "link_url": "https://pay.example/" + key}
            return self.reply(200, links[key])
        if self.path == "/pg/recon/vendor":
            vendor = v["filters"]["merchant_vendor_id"]
            rows = [{"merchant_order_id": o["order_id"], "merchant_vendor_id": vendor, "settled": True, "type": "transaction",
                     "currency": "INR", "amount": o["order_amount"], "settlement_utr": "UTR-" + o["order_id"]}
                    for list_ in orders.values() for o in list_]
            return self.reply(200, {"data": rows, "cursor": None})
        if self.path == "/sms":
            codes[v["phone"][3:]] = v["code"]
            return self.reply(200, {})
        if self.path == "/directions/v2:computeRoutes":
            return self.reply(200, {"routes": [{"distanceMeters": 4000, "duration": "600s", "polyline": {"encodedPolyline": ""}}]})
        if self.path == "/--/api/v2/push/send":
            pushed.extend(v)
            return self.reply(200, {"data": [{"status": "ok", "id": "x"} for _ in v]})
        # Test controls
        if self.path == "/pay":
            orders.setdefault(v["link"], []).append({"order_id": v["order"], "order_status": "PAID", "order_currency": "INR", "order_amount": v["amount"]})
            return self.reply(200, {})
        if self.path == "/link":
            links[v["link"]]["link_status"] = v["status"]
            return self.reply(200, {})
        self.reply(404, {})

ThreadingHTTPServer(("127.0.0.1", int(os.environ["FAKE_PORT"])), Handler).serve_forever()
