mod basket;
mod board;
mod catalogue;
mod counts;
mod goods;
mod identity;
mod limits;
mod orders;
mod queue;
mod shop;
mod slots;
use crate::domain::*;
use axum::{
    Json, Router,
    body::Bytes,
    extract::{Query, State},
    http::{HeaderMap, Method, StatusCode, Uri},
    response::{Html, IntoResponse, Response},
};
use identity::Browser;
use serde_json::{Value as V, json};
use sha2::{Digest, Sha256};
use sqlx::{MySqlConnection as Db, MySqlPool, Row, query as q, query_scalar as scalar};
use std::{
    env,
    sync::{Arc, Mutex},
    time::Instant,
};
use uuid::Uuid;
type Result<T> = std::result::Result<T, Failure>;
struct Failure(u16, &'static str, V);
fn err(status: u16, code: &'static str) -> Failure {
    Failure(status, code, json!({}))
}
fn invalid() -> Failure {
    err(400, "INVALID_INPUT")
}
fn conflict(code: &'static str) -> Failure {
    err(409, code)
}
impl From<sqlx::Error> for Failure {
    fn from(e: sqlx::Error) -> Self {
        let kind = e
            .as_database_error()
            .and_then(|d| d.code())
            .map(|s| s.to_string())
            .unwrap_or_else(|| format!("{:?}", std::mem::discriminant(&e)));
        eprintln!(
            "{}",
            json!({"operation":"database","outcome":"error","kind":kind})
        );
        err(503, "UNAVAILABLE")
    }
}
fn id() -> String {
    Uuid::new_v4().to_string()
}
fn digest(s: impl AsRef<[u8]>) -> String {
    hex::encode(Sha256::digest(s.as_ref()))
}
fn text<'a>(body: &'a V, key: &str) -> Result<&'a str> {
    body[key].as_str().ok_or_else(invalid)
}
fn uuid<'a>(body: &'a V, key: &str) -> Result<&'a str> {
    let s = text(body, key)?;
    if s.len() != 36 || Uuid::parse_str(s).is_err() {
        return Err(invalid());
    }
    Ok(s)
}
fn num(body: &V, key: &str) -> Result<i64> {
    body[key]
        .as_i64()
        .filter(|n| (0..=i32::MAX as i64).contains(n))
        .ok_or_else(|| err(400, "INVALID_QUANTITY"))
}
fn fields(body: &V, allowed: &[&str]) -> Result<()> {
    if body
        .as_object()
        .ok_or_else(invalid)?
        .keys()
        .any(|k| !allowed.contains(&k.as_str()))
    {
        return Err(err(400, "UNKNOWN_FIELD"));
    }
    Ok(())
}
struct App {
    verified_board: bool,
    pool: MySqlPool,
    origin: String,
    receipt_key: [u8; 32],
    secret: [u8; 32],
    limits: Mutex<limits::Limits>,
    google: String,
    hashing: tokio::sync::Semaphore,
}
const CONTRACT: &str = include_str!("../../../packages/client/openapi.json");
pub async fn run() {
    let port = env::var("API_PORT")
        .expect("API_PORT")
        .parse::<u16>()
        .expect("API_PORT");
    let web = env::var("WEB_PORT")
        .expect("WEB_PORT")
        .parse::<u16>()
        .expect("WEB_PORT");
    assert!(web != 0 && web != port);
    let state = Arc::new(App {
        verified_board: match env::var("SOKO_BOARD_ACCESS").as_deref() {
            Ok("verified") => true,
            Ok("open") | Err(env::VarError::NotPresent) => false,
            _ => panic!("Invalid SOKO_BOARD_ACCESS"),
        },
        pool: crate::connect().await,
        origin: format!("http://127.0.0.1:{web}"),
        receipt_key: hex::decode(env::var("RECEIPT_KEY").expect("RECEIPT_KEY required"))
            .ok()
            .and_then(|v| v.try_into().ok())
            .expect("Invalid RECEIPT_KEY"),
        secret: rand::random(),
        limits: Mutex::default(),
        google: env::var("GOOGLE_CLIENT_ID").unwrap_or_default(),
        hashing: tokio::sync::Semaphore::new(2),
    });
    let weak = Arc::downgrade(&state);
    tokio::spawn(async move {
        loop {
            tokio::time::sleep(std::time::Duration::from_secs(60)).await;
            let Some(app) = weak.upgrade() else { break };
            app.limits.lock().unwrap().expire(Instant::now());
        }
    });
    let router = Router::new().fallback(handle).with_state(state);
    let listener = tokio::net::TcpListener::bind(("127.0.0.1", port))
        .await
        .expect("API bind failed");
    println!(
        "{}",
        json!({"listening":listener.local_addr().unwrap().port()})
    );
    axum::serve(listener, router).await.expect("API stopped");
}
async fn handle(
    State(app): State<Arc<App>>,
    method: Method,
    uri: Uri,
    headers: HeaderMap,
    Query(params): Query<Vec<(String, String)>>,
    body: std::result::Result<Bytes, axum::extract::rejection::BytesRejection>,
) -> Response {
    let start = Instant::now();
    let request = id();
    let result = match body {
        Ok(bytes) => dispatch(&app, &method, uri.path(), &headers, params, bytes).await,
        Err(_) => Err(err(413, "BODY_TOO_LARGE")),
    };
    let mut response = match result {
        Ok(response) => response,
        Err(Failure(status, code, fields)) => (
            StatusCode::from_u16(status).unwrap(),
            Json(json!({"code":code,"fieldErrors":fields,"requestId":request})),
        )
            .into_response(),
    };
    response
        .headers_mut()
        .insert("x-request-id", request.parse().unwrap());
    response
        .headers_mut()
        .insert("cache-control", "no-store".parse().unwrap());
    println!(
        "{}",
        json!({"requestId":request,"operation":method.as_str(),"outcome":response.status().as_u16(),"durationMs":start.elapsed().as_millis()})
    );
    response
}
async fn dispatch(
    app: &App,
    method: &Method,
    path: &str,
    headers: &HeaderMap,
    params: Vec<(String, String)>,
    body: Bytes,
) -> Result<Response> {
    let not_found = || err(404, "NOT_FOUND");
    let path = path.strip_prefix("/api/v1/").ok_or_else(not_found)?;
    let browser = Browser::new(app, headers);
    let db = &app.pool;
    match (method.as_str(), path) {
        ("GET", "health/live") => Ok(Json(json!({"status":"alive"})).into_response()),
        ("GET", "health/ready") => {
            if q("SELECT name FROM WorkerHeartbeat WHERE name='worker' AND TIMESTAMPDIFF(MICROSECOND,lastSeenAt,UTC_TIMESTAMP(3)) BETWEEN 0 AND 44999999").fetch_optional(db).await.ok().flatten().is_none(){return Err(err(503,"NOT_READY"))}
            Ok(Json(json!({"status":"ready"})).into_response())
        }
        ("GET", "openapi.json") => {
            Ok(([("content-type", "application/json")], CONTRACT).into_response())
        }
        ("GET", "docs" | "docs/") => Ok(Html(include_str!("docs.html")).into_response()),
        ("GET", "identity") => browser.profile(app).await,
        ("GET", p) if p.starts_with("identity/") => {
            let (scope, role) = p[9..].split_once('/').ok_or_else(not_found)?;
            let actor = browser.require(&mut *db.acquire().await?).await?;
            if scope != "campus" || !actor.has(role) {
                return Err(err(403, "DENIED"));
            }
            Ok(Json(json!({"ok":true})).into_response())
        }
        ("GET", "market") => Ok(Json(
            catalogue::market(db)
                .await
                .map_err(|_| err(503, "MARKET_UNAVAILABLE"))?,
        )
        .into_response()),
        (
            "GET",
            "board" | "orders" | "pickups" | "receipt" | "basket" | "shop/incoming" | "shop/products"
            | "shop/slots" | "shop/counts" | "shop/queue",
        ) => {
            let mut conn = db.acquire().await?;
            let actor = browser.require(&mut conn).await?;
            let allowed = match path {
                "board" => actor.has("BUYER") || actor.has("STAFF"),
                "orders" | "pickups" | "receipt" | "basket" => actor.has("BUYER"),
                "shop/queue" | "shop/slots" => actor.has("STAFF"),
                _ => actor.has("STAFF") || actor.has("TREASURER"),
            };
            if !allowed {
                return Err(err(403, "DENIED"));
            }
            let mut cursors = params
                .iter()
                .filter(|(k, _)| k == "cursor")
                .map(|(_, v)| v.as_str());
            let cursor = cursors.next();
            if cursors.next().is_some()
                || cursor.is_some_and(|v| v.len() != 36 || Uuid::parse_str(v).is_err())
            {
                return Err(Failure(
                    400,
                    "INVALID_CURSOR",
                    json!({"cursor":"Use the cursor supplied by the previous page."}),
                ));
            }
            match path {
                "board" => {
                    let data =
                        board::list(&mut conn, &actor, cursor, &params, app.verified_board).await?;
                    Ok(Json(data).into_response())
                }
                "pickups" => {
                    if !params.is_empty() {
                        return Err(invalid());
                    }
                    Ok(Json(orders::pickups(&mut conn, &actor.id).await?).into_response())
                }
                "orders" => {
                    Ok(Json(orders::list(&mut conn, &actor.id, cursor).await?).into_response())
                }
                "receipt" => {
                    let order = params
                        .iter()
                        .find(|(k, _)| k == "orderId")
                        .map(|(_, v)| v.as_str())
                        .ok_or_else(invalid)?;
                    let show = params.iter().any(|(k, v)| k == "reveal" && v == "1");
                    if params.len() != 1 + usize::from(show)
                        || order.len() != 36
                        || Uuid::parse_str(order).is_err()
                    {
                        return Err(invalid());
                    }
                    Ok(
                        Json(
                            orders::receipt(&mut conn, &actor.id, order, show, &app.receipt_key)
                                .await?,
                        )
                        .into_response(),
                    )
                }
                "basket" => {
                    Ok(Json(basket::read(&mut conn, &actor.id, cursor).await?).into_response())
                }
                "shop/queue" => {
                    Ok(Json(queue::list(&mut conn, &params, cursor).await?).into_response())
                }
                "shop/slots" => Ok(Json(slots::list(&mut conn, cursor).await?).into_response()),
                "shop/incoming" => shop::incoming(&mut conn, cursor).await,
                "shop/products" => {
                    Ok(Json(catalogue::cards(&mut conn, None).await?).into_response())
                }
                _ => Ok(Json(counts::list(&mut conn, cursor).await?).into_response()),
            }
        }
        (
            "POST",
            "identity" | "board" | "orders" | "basket" | "shop/products" | "shop/slots"
            | "shop/counts" | "shop/queue" | "shop/receiving",
        ) => {
            browser.verify(app, headers)?;
            let input: V = serde_json::from_slice(&body).map_err(|_| invalid())?;
            if path == "identity" {
                return browser.command(app, input).await;
            }
            Ok(Json(shop::write(app, &browser, path, &input).await?).into_response())
        }
        _ => Err(not_found()),
    }
}
