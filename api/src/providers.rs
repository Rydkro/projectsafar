use super::*;
use base64::{Engine, engine::general_purpose::STANDARD};
use chrono::Timelike;
use hmac::{Hmac, Mac};
use reqwest::{Client, Method, RequestBuilder};
use rydkro_core::{Bill, Payment, Point, Route};
use sha2::Sha256;

/// Where a provider request goes. Debug builds can be sent to tests/fake_providers.py; release builds cannot.
pub fn at(url: &str) -> String {
    if cfg!(debug_assertions)
        && let Ok(base) = env::var("TEST_PROVIDERS")
    {
        return format!("{base}/{}", url.splitn(4, '/').nth(3).unwrap_or_default());
    }
    url.into()
}
async fn fetch(request: RequestBuilder) -> Result<Value> {
    let response = request.send().await?.error_for_status()?;
    Ok(response.json().await?)
}
fn google(http: &Client, url: &str, mask: &str) -> Result<RequestBuilder> {
    Ok(http
        .post(at(url))
        .header("X-Goog-Api-Key", env::var("GOOGLE_SERVER_KEY")?)
        .header("X-Goog-FieldMask", mask))
}
pub async fn places(http: &Client, v: &Value) -> Result<Value> {
    let q = v["query"].as_str().unwrap_or("").trim();
    ensure!((1..=120).contains(&q.chars().count()), "Enter a place name");
    let mut body = json!({"textQuery":q,"regionCode":"IN","languageCode":"en","pageSize":6});
    // Older apps send no point. Places further away are still found, only later in the list.
    if let (Some(lat), Some(lng)) = (v["near"]["lat"].as_f64(), v["near"]["lng"].as_f64())
        && lat.abs() <= 90.
        && lng.abs() <= 180.
    {
        body["locationBias"] =
            json!({"circle":{"center":{"latitude":lat,"longitude":lng},"radius":30000.0}});
    }
    let data = fetch(
        google(
            http,
            "https://places.googleapis.com/v1/places:searchText",
            "places.displayName,places.formattedAddress,places.location",
        )?
        .json(&body),
    )
    .await?;
    let points:Vec<Value>=data["places"].as_array().into_iter().flatten().map(|p|json!({"label":p["displayName"]["text"],"address":p["formattedAddress"],"lat":p["location"]["latitude"],"lng":p["location"]["longitude"]})).collect();
    Ok(json!({"places":points}))
}
async fn route(http: &Client, a: &Point, via: &[Point], b: &Point, mode: &str) -> Result<Route> {
    let loc = |p: &Point| json!({"location":{"latLng":{"latitude":p.lat,"longitude":p.lng}}});
    let data=fetch(google(http,"https://routes.googleapis.com/directions/v2:computeRoutes","routes.distanceMeters,routes.duration,routes.polyline.encodedPolyline")?.json(&json!({"origin":loc(a),"destination":loc(b),"intermediates":via.iter().map(loc).collect::<Vec<_>>(),"travelMode":mode,"languageCode":"en-IN","routingPreference":"TRAFFIC_UNAWARE"}))).await?;
    let r = &data["routes"][0];
    let meters = r["distanceMeters"].as_i64().context("Missing distance")?;
    ensure!(meters > 0 && meters <= 40075000);
    let seconds = r["duration"]
        .as_str()
        .context("Missing duration")?
        .trim_end_matches('s')
        .parse::<f64>()?
        .ceil() as i64;
    Ok(Route {
        meters,
        seconds,
        line: r["polyline"]["encodedPolyline"]
            .as_str()
            .unwrap_or_default()
            .into(),
    })
}
pub async fn routes(
    http: &Client,
    a: &Point,
    via: &[Point],
    b: &Point,
) -> Result<(Option<Route>, Option<Route>)> {
    let (bike, car) = tokio::join!(
        route(http, a, via, b, "TWO_WHEELER"),
        route(http, a, via, b, "DRIVE")
    );
    for (mode, route) in [("bike", &bike), ("car", &car)] {
        if let Err(e) = route {
            log(format_args!("No {mode} route: {e:#}"))
        }
    }
    ensure!(bike.is_ok() || car.is_ok(), "No road route");
    Ok((bike.ok(), car.ok()))
}
pub async fn sms(http: &Client, phone: &str, code: &str) -> Result<()> {
    let url = env::var("SMS_RELAY_URL")?;
    ensure!(url.starts_with("https://"));
    http.post(at(&url))
        .bearer_auth(env::var("SMS_RELAY_TOKEN")?)
        .json(&json!({"phone":format!("+91{phone}"),"code":code,"validSeconds":300}))
        .send()
        .await
        .and_then(|r| r.error_for_status())
        // The relay's address may hold a key
        .map_err(|e| e.without_url())?;
    Ok(())
}
fn cashfree(http: &Client, id: &str, method: Method) -> Result<RequestBuilder> {
    let base = if env::var("CASHFREE_MODE").as_deref() == Ok("live") {
        "https://api.cashfree.com/pg"
    } else {
        "https://sandbox.cashfree.com/pg"
    };
    Ok(http
        .request(method, at(&format!("{base}{id}")))
        .header("x-client-id", env::var("CASHFREE_ID")?)
        .header("x-client-secret", env::var("CASHFREE_SECRET")?)
        .header("x-api-version", "2025-01-01"))
}
fn ist(t: i64) -> chrono::DateTime<chrono::FixedOffset> {
    let zone = chrono::FixedOffset::east_opt(19800).unwrap();
    chrono::DateTime::from_timestamp(t, 0)
        .unwrap()
        .with_timezone(&zone)
}
/// Asks for a UPI auto-pay whose approval already pays the first pass. Returns the checkout session.
pub async fn subscribe(http: &Client, p: &Payment, user: &User) -> Result<String> {
    let site = env::var("SITE_URL")?;
    ensure!(site.starts_with("https://"), "SITE_URL must use https");
    let data = json!({
        "subscription_id": p.id,
        // Cashfree wants an email, and riders sign in without one
        "customer_details": {"customer_name": user.name, "customer_phone": user.phone, "customer_email": env::var("SUPPORT_EMAIL")?},
        "plan_details": {"plan_name": format!("Rydkro rider pass {} days", p.days), "plan_type": "ON_DEMAND", "plan_currency": "INR", "plan_max_amount": p.amount},
        "authorization_details": {"authorization_amount": p.amount, "authorization_amount_refund": false, "payment_methods": ["upi"]},
        "subscription_meta": {"return_url": format!("{site}/pay/{}?back", p.id), "session_id_expiry": ist(p.created + 1800).to_rfc3339()},
        "subscription_expiry_time": ist(p.created + 10 * 365 * DAY).to_rfc3339(),
    });
    let response = match fetch(cashfree(http, "/subscriptions", Method::POST)?.json(&data)).await {
        Ok(v) => v,
        // It may exist from a request whose answer got lost
        Err(_) => {
            fetch(cashfree(
                http,
                &format!("/subscriptions/{}", p.id),
                Method::GET,
            )?)
            .await?
        }
    };
    ensure!(
        response["subscription_id"] == p.id
            && response["authorization_details"]["authorization_amount"].as_f64()
                == Some(p.amount as f64)
    );
    let session = response["subscription_session_id"]
        .as_str()
        .context("Missing session")?;
    ensure!(
        !session.is_empty()
            && session
                .bytes()
                .all(|c| c.is_ascii_alphanumeric() || b"_-.=".contains(&c)),
        "Unexpected session"
    );
    Ok(session.into())
}
pub async fn subscription(http: &Client, id: &str) -> Result<(String, Vec<Bill>)> {
    let path = format!("/subscriptions/{id}");
    let now = fetch(cashfree(http, &path, Method::GET)?).await?;
    let paid = fetch(cashfree(http, &format!("{path}/payments"), Method::GET)?).await?;
    let text = |v: &Value| v.as_str().unwrap_or_default().to_string();
    let bills = paid
        .as_array()
        .context("Expected a list of payments")?
        .iter()
        .map(|p| Bill {
            id: text(&p["payment_id"]),
            first: p["payment_type"] == "AUTH",
            status: text(&p["payment_status"]),
            amount: p["payment_amount"].as_f64().unwrap_or(0.),
            reference: text(&p["cf_payment_id"]),
        })
        .collect();
    let status = now["subscription_status"].as_str().context("No status")?;
    Ok((status.into(), bills))
}
/// Cashfree tells the rider first, so the money moves the next day at the earliest
pub async fn charge(http: &Client, p: &Payment) -> Result<()> {
    // Requests after 21:00 are too late for the next day
    let day = ist(now() + if ist(now()).hour() < 21 { DAY } else { 2 * DAY });
    fetch(cashfree(http, "/subscriptions/pay", Method::POST)?.json(&json!({
        "subscription_id": p.sub, "payment_id": p.id, "payment_type": "CHARGE", "payment_amount": p.amount,
        "payment_schedule_date": day.format("%Y-%m-%dT10:00:00+05:30").to_string(),
    })))
    .await?;
    Ok(())
}
pub async fn cancel(http: &Client, id: &str) -> Result<()> {
    let path = format!("/subscriptions/{id}/manage");
    let body = json!({"subscription_id": id, "action": "CANCEL"});
    fetch(cashfree(http, &path, Method::POST)?.json(&body)).await?;
    Ok(())
}
/// Without both keys riders can only pay the pass by hand
pub fn cashfree_ready() -> bool {
    let set = |key| env::var(key).is_ok_and(|x| !x.is_empty());
    set("CASHFREE_ID") && set("CASHFREE_SECRET")
}
/// The auto-pay a signed event is about
pub fn webhook(secret: &str, h: &HeaderMap, body: &[u8]) -> Result<String> {
    // Anybody can sign with an empty key
    ensure!(!secret.is_empty(), "No CASHFREE_SECRET");
    let stamp = h
        .get("x-webhook-timestamp")
        .context("Timestamp missing")?
        .to_str()?;
    ensure!(now().abs_diff(stamp.parse::<i64>()? / 1000) <= 300);
    let signature = STANDARD.decode(
        h.get("x-webhook-signature")
            .context("Signature missing")?
            .as_bytes(),
    )?;
    let mut mac = Hmac::<Sha256>::new_from_slice(secret.as_bytes())?;
    mac.update(stamp.as_bytes());
    mac.update(body);
    mac.verify_slice(&signature)?;
    let v: Value = serde_json::from_slice(body)?;
    let data = &v["data"];
    let id = data["subscription_id"]
        .as_str()
        .or(data["subscription_details"]["subscription_id"].as_str());
    // Fares and passes paid by hand have an empty one
    let id = id.filter(|id| !id.is_empty());
    Ok(id.context("Missing subscription")?.into())
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn invalid_payments_are_rejected_before_lookup() {
        let mut headers = HeaderMap::new();
        let data = br#"{"data":{"subscription_id":"fake"}}"#;
        assert!(webhook("key", &headers, data).is_err());
        headers.insert("x-webhook-timestamp", "1000000".parse().unwrap());
        headers.insert("x-webhook-signature", "invalid".parse().unwrap());
        assert!(webhook("key", &headers, data).is_err());
    }
    #[test]
    fn a_webhook_needs_a_secret_and_a_subscription() {
        let signed = |secret: &str, sub: &str| {
            let body = json!({"data":{"subscription_id":sub}}).to_string();
            let stamp = (now() * 1000).to_string();
            let mut mac = Hmac::<Sha256>::new_from_slice(secret.as_bytes()).unwrap();
            mac.update(stamp.as_bytes());
            mac.update(body.as_bytes());
            let sign = STANDARD.encode(mac.finalize().into_bytes());
            let mut h = HeaderMap::new();
            h.insert("x-webhook-timestamp", stamp.parse().unwrap());
            h.insert("x-webhook-signature", sign.parse().unwrap());
            webhook(secret, &h, body.as_bytes())
        };
        assert_eq!(signed("key", "sub1").unwrap(), "sub1");
        assert!(signed("", "sub1").is_err() && signed("key", "").is_err());
    }
}
