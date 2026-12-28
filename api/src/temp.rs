//! Data that may disappear, in MongoDB: where riders were, and figures about trips and payments. MongoDB deletes
//! each record after 30 days. Accounts, trips and payments are in MySQL. Nobody's booking waits for this: while
//! MongoDB is away its records are lost and everything else works on.
use super::*;
use mongodb::{
    Client, Database, IndexModel,
    bson::{DateTime, Document, doc},
    options::IndexOptions,
};
use tokio::{sync::mpsc, task::JoinHandle};
const KEEP: Duration = Duration::from_secs(30 * 86400);
const LOCATIONS: &str = "locations";
const ACTIVITY: &str = "activity";

#[derive(Clone)]
pub struct Temp {
    db: Database,
    queue: mpsc::Sender<(&'static str, Document)>,
}
impl Temp {
    /// The writer ends by itself, with everything stored, once every copy of this is dropped
    pub async fn start(url: &str) -> Result<(Self, JoinHandle<()>)> {
        let client = Client::with_uri_str(url).await?;
        let db = client
            .default_database()
            .context("MONGO_URL needs a database name")?;
        let (queue, waiting) = mpsc::channel(10000);
        let writer = tokio::spawn(write(db.clone(), waiting));
        Ok((Self { db, queue }, writer))
    }
    pub fn location(&self, rider: &str, ride: Option<&str>, lat: f64, lng: f64) {
        let place = doc! {"type":"Point","coordinates":[lng, lat]};
        let row = doc! {"rider":rider,"ride":ride,"place":place,"at":DateTime::now()};
        let _ = self.queue.try_send((LOCATIONS, row));
    }
    pub fn activity(&self, rows: Vec<db::Activity>) {
        for x in rows {
            let row = doc! {"of":x.of,"kind":x.kind,"state":x.state,"amount":x.amount,"at":DateTime::now()};
            let _ = self.queue.try_send((ACTIVITY, row));
        }
    }
    /// Someone who deletes their account takes their path along. If this fails, it still goes within 30 days
    pub fn forget(&self, rider: String) {
        let rows = self.db.collection::<Document>(LOCATIONS);
        tokio::spawn(async move { rows.delete_many(doc! {"rider":rider}).await });
    }
    /// Trips and payments by their latest state, over the last day and the last 30: {"trip.completed": [count, rupees]}
    pub async fn figures(&self) -> Result<Value> {
        let mut spans = serde_json::Map::new();
        for (name, days) in [("day", 1), ("month", 30)] {
            let since = DateTime::from_millis((now() - days * 86400) * 1000);
            let steps = [
                doc! {"$match":{"at":{"$gte":since}}},
                doc! {"$sort":{"at":1}},
                doc! {"$group":{"_id":"$of","kind":{"$last":"$kind"},"state":{"$last":"$state"},"amount":{"$last":"$amount"}}},
                doc! {"$group":{"_id":{"$concat":["$kind",".","$state"]},"n":{"$sum":1_i64},"sum":{"$sum":"$amount"}}},
            ];
            let mut rows = self
                .db
                .collection::<Document>(ACTIVITY)
                .aggregate(steps)
                .await?;
            let mut groups = json!({});
            while rows.advance().await? {
                let row = rows.deserialize_current()?;
                groups[row.get_str("_id")?] = json!([row.get_i64("n")?, row.get_i64("sum")?]);
            }
            spans.insert(name.into(), groups);
        }
        Ok(json!({"time":now(),"groups":spans}))
    }
}
async fn prepare(db: &Database) -> Result<()> {
    let expire = IndexOptions::builder().expire_after(KEEP).build();
    let old = IndexModel::builder()
        .keys(doc! {"at":1})
        .options(expire)
        .build();
    let path = IndexModel::builder().keys(doc! {"rider":1,"at":1}).build();
    db.collection::<Document>(LOCATIONS)
        .create_indexes([old.clone(), path])
        .await?;
    db.collection::<Document>(ACTIVITY)
        .create_index(old)
        .await?;
    Ok(())
}
async fn write(db: Database, mut waiting: mpsc::Receiver<(&'static str, Document)>) {
    let (mut ready, mut rows) = (false, vec![]);
    while waiting.recv_many(&mut rows, 500).await > 0 {
        // Nothing is stored before the index that deletes it again exists
        if !ready {
            match prepare(&db).await {
                Ok(()) => ready = true,
                Err(e) => log(format_args!("MongoDB is away, history is not kept: {e:#}")),
            }
        }
        for name in [LOCATIONS, ACTIVITY] {
            let some: Vec<_> = rows
                .iter()
                .filter(|x| ready && x.0 == name)
                .map(|x| &x.1)
                .collect();
            if !some.is_empty()
                && let Err(e) = db.collection::<Document>(name).insert_many(some).await
            {
                log(format_args!("MongoDB did not take {name}: {e:#}"));
            }
        }
        rows.clear();
        // Positions arrive all the time, so a few seconds of them go together
        tokio::time::sleep(Duration::from_secs(1)).await;
    }
}
#[tokio::test]
#[ignore = "requires a disposable MongoDB"]
async fn mongo_roundtrip() -> Result<()> {
    let (temp, writer) = Temp::start(&env::var("TEST_MONGO_URL")?).await?;
    let db = temp.db.clone();
    db.drop().await?;
    let step = |of: &str, kind, state: &str, amount| db::Activity {
        of: of.into(),
        kind,
        state: state.into(),
        amount,
    };
    temp.activity(vec![
        step("trip-1", "trip", "started", 0),
        step("trip-1", "trip", "completed", 0),
        step("fare-1", "fare", "paid", 48),
        step("fare-2", "fare", "paid", 52),
    ]);
    temp.location("rider", Some("1"), 29.1, 75.7);
    temp.location("other", None, 29.2, 75.8);
    let places = temp.db.collection::<Document>(LOCATIONS);
    let steps = temp.db.collection::<Document>(ACTIVITY);
    for _ in 0..50 {
        if places.count_documents(doc! {}).await? == 2 && steps.count_documents(doc! {}).await? == 4
        {
            break;
        }
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
    let groups = &temp.figures().await?["groups"];
    let expected = json!({"trip.completed":[1, 0],"fare.paid":[2, 100]});
    assert_eq!((&groups["day"], &groups["month"]), (&expected, &expected));
    for name in [LOCATIONS, ACTIVITY] {
        let mut all = temp.db.collection::<Document>(name).list_indexes().await?;
        let mut keep = None;
        while all.advance().await? {
            keep = keep.or(all
                .deserialize_current()?
                .options
                .and_then(|o| o.expire_after));
        }
        assert_eq!(keep, Some(KEEP), "{name} must delete itself");
    }
    temp.forget("rider".into());
    tokio::time::sleep(Duration::from_millis(500)).await;
    assert_eq!(places.count_documents(doc! {}).await?, 1);
    // Shutdown relies on this: dropping it stores what still waits and ends the writer
    temp.location("last", None, 29.1, 75.7);
    drop(temp);
    timeout(Duration::from_secs(3), writer).await??;
    assert_eq!(places.count_documents(doc! {}).await?, 2);
    Ok(db.drop().await?)
}
