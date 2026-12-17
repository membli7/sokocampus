use serde_json::json;
use soko::{
    domain::cents,
    reconcile::{Posting, Snapshot, Source, check},
};
use sqlx::{Connection, MySqlPool, Row, query};
use std::{collections::BTreeMap, process::ExitCode};

fn amount(raw: String) -> Result<i128, sqlx::Error> {
    cents(&raw)
        .map(i128::from)
        .ok_or(sqlx::Error::Protocol("invalid amount".into()))
}

async fn read(pool: &MySqlPool) -> Result<Snapshot, sqlx::Error> {
    let mut conn = pool.acquire().await?;
    let name: String = sqlx::query_scalar("SELECT DATABASE()")
        .fetch_one(&mut *conn)
        .await?;
    if !(name == "soko_demo"
        || soko::acceptance_db(Some(&name))
        || cfg!(debug_assertions) && name == "soko_integration")
    {
        return Err(sqlx::Error::Protocol("invalid database".into()));
    }
    query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY")
        .execute(&mut *conn)
        .await?;
    let mut tx = conn.begin().await?;
    // Dedicated fixtures may select their own cooperative only in debug integration runs.
    let scope = if name == "soko_integration" && cfg!(debug_assertions) {
        std::env::var("SOKO_TEST_SCOPE").unwrap_or_else(|_| "campus".into())
    } else {
        "campus".into()
    };
    let scoped = |sql: &'static str| {
        sql.matches('?')
            .fold(query(sql), |q, _| q.bind(scope.clone()))
    };
    let mut sources = vec![];
    for row in scoped(include_str!("sources.sql"))
        .fetch_all(&mut *tx)
        .await?
    {
        sources.push(Source {
            event: row.try_get(0)?,
            journal: row.try_get(1)?,
            kind: row.try_get(2)?,
            source: row.try_get(3)?,
            amount: amount(row.try_get(4)?)?,
            original: row.try_get(5)?,
            actor: row.try_get(6)?,
        });
    }
    let mut journal = vec![];
    let postings = scoped(
        "SELECT id,kind,source,CAST(amount AS CHAR),reversalOf,actorId,debit,credit
         FROM Journal WHERE cooperativeId=? ORDER BY id",
    );
    for row in postings.fetch_all(&mut *tx).await? {
        journal.push(Posting {
            id: row.try_get(0)?,
            kind: row.try_get(1)?,
            source: row.try_get(2)?,
            amount: amount(row.try_get(3)?)?,
            original: row.try_get(4)?,
            actor: row.try_get(5)?,
            debit: row.try_get(6)?,
            credit: row.try_get(7)?,
        });
    }
    let mut fund = BTreeMap::new();
    let balances = scoped(
        "SELECT CAST(cash AS CHAR),CAST(deposits AS CHAR),CAST(inventory AS CHAR),
         CAST(advances AS CHAR) FROM Fund WHERE cooperativeId=?",
    );
    if let Some(row) = balances.fetch_optional(&mut *tx).await? {
        for (i, k) in ["cash", "deposits", "inventory", "advances"]
            .into_iter()
            .enumerate()
        {
            fund.insert(k.to_owned(), amount(row.try_get(i)?)?);
        }
    }
    let mut issues = vec![];
    for row in scoped(include_str!("discrepancies.sql"))
        .fetch_all(&mut *tx)
        .await?
    {
        issues.push(
            json!({"event":row.try_get::<String,_>(0)?,"problem":row.try_get::<String,_>(1)?}),
        );
    }
    tx.rollback().await?;
    Ok(Snapshot {
        sources,
        journal,
        fund,
        issues,
    })
}

#[tokio::main]
async fn main() -> ExitCode {
    let pool = soko::connect().await;
    match read(&pool).await {
        Ok(data) => {
            let report = check(data);
            println!("{report}");
            if report["balanced"] == true {
                ExitCode::SUCCESS
            } else {
                ExitCode::FAILURE
            }
        }
        Err(e) => {
            eprintln!(
                "Reconciliation unavailable. Check local configuration and migrations. Error {:?}",
                e.as_database_error().and_then(|d| d.code())
            );
            ExitCode::from(2)
        }
    }
}
