import os, time, json, threading
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import pymysql
from pymongo import MongoClient, ReplaceOne

current = None

def project():
    global current
    client = MongoClient(os.getenv("MONGO_URL","mongodb://127.0.0.1:27019"),serverSelectionTimeoutMS=3500)
    col = client.rydkro_temp.activity
    while True:
        try:
            col.create_index("expires", expireAfterSeconds=0)
            col.create_index([("kind",1),("state",1)])
            with pymysql.connect(host=os.getenv("MYSQL_HOST","127.0.0.1"),port=int(os.getenv("MYSQL_PORT",3327)),user=os.getenv("MYSQL_USER","root"),password=os.getenv("MYSQL_PASSWORD",""),database="rydkro_demo",autocommit=True,read_timeout=5) as db:
                with db.cursor() as c:
                    c.execute("SELECT COALESCE(MIN(id),1)-1 FROM events WHERE created_at >= NOW() - INTERVAL 1 DAY")
                    last = c.fetchone()[0]
                    while True:
                        c.execute("""SELECT id, event_type,entity_id,details->>'$.status',details->>'$.state',details->>'$.amount',details->>'$.ride',UNIX_TIMESTAMP(created_at)
                          FROM events WHERE id>%s AND event_type IN ('rides','transactions') AND created_at >= NOW() - INTERVAL 1 DAY ORDER BY id LIMIT 500""",(last,))
                        rows=c.fetchall()
                        batch=[]
                        for seq,kind,key,status,state,amount,ride,created in rows:
                            kind = "trip" if kind=="rides" else "fare" if ride else "pass"
                            doc={"kind":kind,"state":status or state,"amount":int(amount or 0),"expires":datetime.fromtimestamp(float(created)+86400,timezone.utc)}
                            batch.append(ReplaceOne({"_id":kind+"-"+key},doc,upsert=True))
                        if batch:
                            col.bulk_write(batch)
                            last=rows[-1][0]
                        if len(rows)==500:
                            continue
                        now=datetime.now(timezone.utc)
                        groups=col.aggregate([{"$match":{"expires":{"$gt":now}}},{"$group":{"_id":["$kind","$state"],"count":{"$sum":1},"amount":{"$sum":"$amount"}}}])
                        current={"time":int(now.timestamp()),"groups":{".".join(row["_id"]):[row["count"],row["amount"]] for row in groups}}
                        time.sleep(3)
        except Exception as e:
            current=None
            print("Retrying analytics",type(e).__name__,flush=True)
            time.sleep(4)

class Metrics(BaseHTTPRequestHandler):
    def do_GET(self):
        data=current
        if self.path!="/metrics" or not data or time.time()-data["time"]>15:
            self.send_error(503)
            return
        self.send_response(200)
        self.send_header("Content-Type","application/json")
        self.end_headers()
        self.wfile.write(json.dumps(data).encode())
    def log_message(self,*args):
        pass

threading.Thread(target=project,daemon=True).start()
ThreadingHTTPServer((os.getenv("BIND_HOST","127.0.0.1"),8790),Metrics).serve_forever()
