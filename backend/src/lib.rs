use sqlx::{MySqlPool, mysql::MySqlPoolOptions};
use std::{env, time::Duration};
pub fn acceptance_db(name: Option<&str>) -> bool {
    cfg!(debug_assertions)
        && name
            .and_then(|s| s.strip_prefix("sokoaccept"))
            .is_some_and(|s| {
                s.len() == 24
                    && s.bytes()
                        .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
            })
}
pub async fn connect() -> MySqlPool {
    let url = env::var("DATABASE_URL").expect("DATABASE_URL required");
    let (base, _) = url.split_once('?').unwrap_or((&url, ""));
    let options = base
        .parse::<sqlx::mysql::MySqlConnectOptions>()
        .expect("Invalid database configuration");
    assert!(
        options.get_host() == "127.0.0.1"
            && (acceptance_db(options.get_database())
                || matches!(
                    options.get_database(),
                    Some("soko_demo" | "soko_integration" | "soko_e2e")
                )),
        "Expected local SokoCampus database"
    );
    // Never take clock values from a request. Only the disposable integration
    // process can freeze its own sessions for exact deadline tests.
    let clock = env::var("SOKO_TEST_NOW")
        .ok()
        .filter(|v| !v.is_empty())
        .map(|v| {
            assert!(cfg!(debug_assertions) && options.get_database() == Some("soko_integration"));
            let seconds = v.parse::<i64>().expect("invalid integration clock");
            assert!((1..=2147483647).contains(&seconds));
            seconds
        });
    MySqlPoolOptions::new()
        .max_connections(10)
        .acquire_timeout(Duration::from_secs(4))
        .after_connect(move |c, _| {
            Box::pin(async move {
                sqlx::query("SET SESSION TRANSACTION ISOLATION LEVEL READ COMMITTED")
                    .execute(&mut *c)
                    .await?;
                sqlx::query("SET time_zone='+00:00'")
                    .execute(&mut *c)
                    .await?;
                if let Some(seconds) = clock {
                    sqlx::query("SET SESSION timestamp=?")
                        .bind(seconds)
                        .execute(c)
                        .await?;
                }
                Ok(())
            })
        })
        .connect_lazy_with(options)
}
pub mod checkout;
pub mod domain;
pub mod finance;
pub mod handover;
pub mod outbox;
pub mod pickup;
pub mod reconcile;
pub mod reservation;
pub mod server;
