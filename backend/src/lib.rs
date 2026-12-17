use sqlx::{MySqlPool, mysql::MySqlPoolOptions};
use std::{env, time::Duration};
pub async fn connect() -> MySqlPool {
    let url = env::var("DATABASE_URL").expect("DATABASE_URL required");
    let (base, _) = url.split_once('?').unwrap_or((&url, ""));
    let options = base
        .parse::<sqlx::mysql::MySqlConnectOptions>()
        .expect("Invalid database configuration");
    assert!(
        options.get_host() == "127.0.0.1"
            && matches!(
                options.get_database(),
                Some("soko_demo" | "soko_integration" | "soko_e2e")
            ),
        "Expected local SokoCampus database"
    );
    MySqlPoolOptions::new()
        .max_connections(10)
        .acquire_timeout(Duration::from_secs(4))
        .after_connect(|c, _| {
            Box::pin(async move {
                sqlx::query("SET SESSION TRANSACTION ISOLATION LEVEL READ COMMITTED")
                    .execute(&mut *c)
                    .await?;
                sqlx::query("SET time_zone='+00:00'").execute(c).await?;
                Ok(())
            })
        })
        .connect_lazy_with(options)
}
pub mod domain;
pub mod outbox;
pub mod pickup;
pub mod reservation;
pub mod server;
