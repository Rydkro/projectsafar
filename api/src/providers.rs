use super::*;
use base64::{Engine, engine::general_purpose::STANDARD};
use hmac::{Hmac, Mac};
use reqwest::{Client, Method, RequestBuilder};
use rydkro_core::{Payment, Point, Route};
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
    ensure!((3..=180).contains(&q.len()), "Enter a place name");
    let data = fetch(
        google(
            http,
            "https://places.googleapis.com/v1/places:searchText",
            "places.displayName,places.formattedAddress,places.location",
        )?
        .json(&json!({"textQuery":q,"regionCode":"IN","languageCode":"en","pageSize":6})),
    )
    .await?;
    let points:Vec<Value>=data["places"].as_array().into_iter().flatten().map(|p|json!({"label":p["displayName"]["text"],"address":p["formattedAddress"],"lat":p["location"]["latitude"],"lng":p["location"]["longitude"]})).collect();
    Ok(json!({"places":points}))
}
async fn route(http: &Client, a: &Point, b: &Point, mode: &str) -> Result<Route> {
    let loc = |p: &Point| json!({"location":{"latLng":{"latitude":p.lat,"longitude":p.lng}}});
    let data=fetch(google(http,"https://routes.googleapis.com/directions/v2:computeRoutes","routes.distanceMeters,routes.duration,routes.polyline.encodedPolyline")?.json(&json!({"origin":loc(a),"destination":loc(b),"travelMode":mode,"languageCode":"en-IN","routingPreference":"TRAFFIC_UNAWARE"}))).await?;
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
pub async fn routes(http: &Client, a: &Point, b: &Point) -> Result<(Option<Route>, Option<Route>)> {
    let (bike, car) = tokio::join!(route(http, a, b, "TWO_WHEELER"), route(http, a, b, "DRIVE"));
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
        .await?
        .error_for_status()?;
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
pub async fn checkout(http: &Client, p: &Payment, user: &User) -> Result<String> {
    let link = p.link_ids().pop().context("Missing link ID")?;
    let mut data = json!({"link_id":link,"link_amount":p.amount,"link_currency":"INR","link_purpose":"Rydkro rider pass","link_partial_payments":false,"customer_details":{"customer_name":user.name,"customer_phone":user.phone},"link_notify":{"send_sms":false,"send_email":false}});
    if p.ride.is_empty() {
        data["link_expiry_time"] = json!(
            chrono::DateTime::from_timestamp(p.created + 1800, 0)
                .unwrap()
                .to_rfc3339()
        )
    }
    if !p.ride.is_empty() {
        ensure!(!p.vendor.is_empty());
        data["link_purpose"] = json!("Rydkro ride fare");
        data["order_splits"] = json!([{"vendor_id":p.vendor,"amount":p.amount}]);
    }
    if let Some(url) = env::var("CASHFREE_NOTIFY_URL")
        .ok()
        .filter(|x| !x.is_empty())
    {
        ensure!(url.starts_with("https://"));
        data["link_meta"] = json!({"notify_url":url})
    }
    let response = match fetch(cashfree(http, "/links", Method::POST)?.json(&data)).await {
        Ok(v) => v,
        Err(_) => fetch(cashfree(http, &format!("/links/{link}"), Method::GET)?).await?,
    };
    ensure!(
        response["link_id"] == link
            && response["link_currency"] == "INR"
            && response["link_amount"].as_f64() == Some(p.amount as f64)
    );
    if !p.ride.is_empty() {
        // Cashfree's documented replies may show a split without its amount
        let split = &response["order_splits"][0];
        ensure!(
            split["vendor_id"] == p.vendor
                && (split["amount"].is_null() || split["amount"].as_f64() == Some(p.amount as f64))
        )
    }
    let url = response["link_url"].as_str().context("Missing link")?;
    ensure!(url.starts_with("https://"));
    Ok(url.into())
}
/// Paid orders across every link this payment has used. Cashfree says link_status can stay
/// EXPIRED after a successful payment, so only orders count.
pub async fn orders(http: &Client, p: &Payment) -> Result<Vec<String>> {
    let mut found = vec![];
    for link in p.link_ids() {
        let data = fetch(cashfree(
            http,
            &format!("/links/{link}/orders"),
            Method::GET,
        )?)
        .await?;
        for o in data.as_array().context("Expected a list of orders")? {
            if o["order_status"] == "PAID"
                && o["order_currency"] == "INR"
                && o["order_amount"].as_f64() == Some(p.amount as f64)
            {
                found.push(o["order_id"].as_str().context("Missing order ID")?.into())
            }
        }
    }
    Ok(found)
}
pub async fn dead(http: &Client, p: &Payment) -> bool {
    let link = p.link_ids().pop().unwrap_or_default();
    let Ok(request) = cashfree(http, &format!("/links/{link}"), Method::GET) else {
        return false;
    };
    // If Cashfree cannot answer, keep the link we have
    fetch(request)
        .await
        .is_ok_and(|v| matches!(v["link_status"].as_str(), Some("EXPIRED" | "CANCELLED")))
}
/// The link the event is about, and whether it reports a successful payment.
pub fn webhook(h: &HeaderMap, body: &[u8]) -> Result<(String, bool)> {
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
    let secret = env::var("CASHFREE_SECRET")?;
    ensure!(!secret.is_empty());
    let mut mac = Hmac::<Sha256>::new_from_slice(secret.as_bytes())?;
    mac.update(stamp.as_bytes());
    mac.update(body);
    mac.verify_slice(&signature)?;
    let v: Value = serde_json::from_slice(body)?;
    let data = &v["data"];
    Ok((
        data["link_id"].as_str().context("Missing link ID")?.into(),
        data["order"]["transaction_status"] == "SUCCESS",
    ))
}
pub async fn validate_vendor(http: &Client, id: &str) -> Result<()> {
    ensure!(
        !id.is_empty()
            && id.len() <= 80
            && id
                .chars()
                .all(|x| x.is_ascii_alphanumeric() || x == '_' || x == '-')
    );
    let data = fetch(cashfree(
        http,
        &format!("/easy-split/vendors/{id}"),
        Method::GET,
    )?)
    .await?;
    ensure!(data["vendor_id"] == id && data["status"] == "ACTIVE");
    Ok(())
}
pub async fn recon(http: &Client, p: &Payment) -> Result<Option<String>> {
    let mut cursor = Value::Null;
    for _ in 0..20 {
        let resp=fetch(cashfree(http,"/recon/vendor",Method::POST)?.json(&json!({"filters":{"merchant_vendor_id":p.vendor,"start_date":chrono::DateTime::from_timestamp(p.created-60,0).unwrap().to_rfc3339(),"end_date":chrono::Utc::now().to_rfc3339()},"pagination":{"limit":100,"cursor":cursor}}))).await?;
        for row in resp["data"].as_array().into_iter().flatten() {
            if row["merchant_order_id"] == p.order
                && row["merchant_vendor_id"] == p.vendor
                && row["settled"] == true
                && row["type"] == "transaction"
                && row["currency"] == "INR"
                && row["amount"].as_f64() == Some(p.amount as f64)
            {
                if let Some(utr) = row["settlement_utr"]
                    .as_str()
                    .filter(|x| !x.is_empty() && *x != "NA")
                {
                    return Ok(Some(utr.into()));
                }
            }
        }
        cursor = resp["cursor"].clone();
        if cursor.as_str().is_none_or(str::is_empty) {
            break;
        }
    }
    Ok(None)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn invalid_payments_are_rejected_before_lookup() {
        let mut headers = HeaderMap::new();
        let data = br#"{"data":{"link_id":"fake"}}"#;
        assert!(webhook(&headers, data).is_err());
        headers.insert("x-webhook-timestamp", "1000000".parse().unwrap());
        headers.insert("x-webhook-signature", "invalid".parse().unwrap());
        assert!(webhook(&headers, data).is_err());
    }
}
