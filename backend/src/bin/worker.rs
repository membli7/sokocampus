use std::time::{Duration, Instant};
#[tokio::main]
async fn main() {
    let db = soko::connect().await;
    if let Ok(mode) = std::env::var("SOKO_JOB") {
        if mode == "once" {
            for _ in 0..100 {
                if !soko::outbox::process_one(&db)
                    .await
                    .expect("worker unavailable")
                {
                    break;
                }
            }
        } else {
            soko::outbox::replay(&db, mode.parse().expect("job UUID"))
                .await
                .expect("cannot replay job");
            println!(
                "{}",
                serde_json::json!({"jobId":mode,"operation":"replay","outcome":"pending"})
            );
        }
        return;
    }
    loop {
        let start = Instant::now();
        let ok=sqlx::query("INSERT INTO WorkerHeartbeat(name,lastSeenAt) VALUES ('worker',UTC_TIMESTAMP(3)) ON DUPLICATE KEY UPDATE lastSeenAt=UTC_TIMESTAMP(3)").execute(&db).await.is_ok();
        println!(
            "{}",
            serde_json::json!({"jobId":uuid::Uuid::new_v4().to_string(),"operation":"heartbeat","outcome":if ok {"ok"}else{"unavailable"},"durationMs":start.elapsed().as_millis()})
        );
        for _ in 0..15 {
            match soko::outbox::process_one(&db).await {
                Ok(true) => continue,
                Ok(false) => (),
                Err(_) => eprintln!(r#"{{"operation":"outbox","outcome":"unavailable"}}"#),
            }
            tokio::time::sleep(Duration::from_secs(1)).await;
        }
    }
}
