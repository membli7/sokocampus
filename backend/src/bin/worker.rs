use std::time::{Duration, Instant};
#[tokio::main]
async fn main() {
    let db = soko::connect().await;
    loop {
        let start = Instant::now();
        let ok=sqlx::query("INSERT INTO WorkerHeartbeat(name,lastSeenAt) VALUES ('worker',UTC_TIMESTAMP(3)) ON DUPLICATE KEY UPDATE lastSeenAt=UTC_TIMESTAMP(3)").execute(&db).await.is_ok();
        println!(
            "{}",
            serde_json::json!({"jobId":uuid::Uuid::new_v4().to_string(),"operation":"heartbeat","outcome":if ok {"ok"}else{"unavailable"},"durationMs":start.elapsed().as_millis()})
        );
        tokio::time::sleep(Duration::from_secs(15)).await;
    }
}
