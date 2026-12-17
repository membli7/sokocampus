use sqlx::{
    Error, MySqlConnection as Db, MySqlPool, Result, Row, query as q, query_scalar as scalar,
};
use std::time::Instant;
use uuid::Uuid;

fn require(ok: bool) -> Result<()> {
    if ok {
        Ok(())
    } else {
        Err(Error::Protocol("inconsistent pickup records".into()))
    }
}

pub(crate) async fn expire(db: &mut Db, source: &str) -> Result<()> {
    let order = q(
        "SELECT slotId,buyerId,state,CAST(expiresAt<=UTC_TIMESTAMP(3) AS SIGNED)
         FROM CustomerOrder
         WHERE cooperativeId='campus' AND id=? FOR UPDATE",
    )
    .bind(source)
    .fetch_one(&mut *db)
    .await?;
    if order.get::<String, _>(2) != "HELD" {
        return Ok(());
    }
    let slot = order.get::<String, _>(0);
    let buyer = order.get::<String, _>(1);
    let started: i64 = scalar(
        "SELECT CAST(startsAt<=UTC_TIMESTAMP(3) AS SIGNED)
         FROM PickupSlot
         WHERE cooperativeId='campus' AND id=? FOR UPDATE",
    )
    .bind(&slot)
    .fetch_one(&mut *db)
    .await?;
    require(started == 1 || order.get::<i64, _>(3) == 1)?;
    release(db, source, &buyer, &slot, "HELD", "EXPIRED").await
}

// Caller holds the order lock and has validated the state transition.
pub(crate) async fn release(
    db: &mut Db,
    source: &str,
    buyer: &str,
    slot: &str,
    from: &str,
    to: &str,
) -> Result<()> {
    require(
        q("UPDATE PickupSlot
         SET committed=committed-1
         WHERE cooperativeId='campus' AND id=? AND committed>0")
        .bind(slot)
        .execute(&mut *db)
        .await?
        .rows_affected()
            == 1,
    )?;
    // All allocation writers must first lock the parent order.
    let allocations = q("SELECT a.id,a.batchId,a.quantity
         FROM Allocation a
         JOIN OrderLine l ON l.cooperativeId=a.cooperativeId AND l.id=a.lineId
         WHERE l.cooperativeId='campus' AND l.orderId=? AND a.state='RESERVED'
         ORDER BY a.batchId,a.id")
    .bind(source)
    .fetch_all(&mut *db)
    .await?;
    for a in &allocations {
        let quantity = a.get::<i32, _>(2);
        require(
            q("UPDATE Batch
             SET reserved=reserved-?
             WHERE cooperativeId='campus' AND id=? AND reserved>=?")
            .bind(quantity)
            .bind(a.get::<String, _>(1))
            .bind(quantity)
            .execute(&mut *db)
            .await?
            .rows_affected()
                == 1,
        )?;
    }
    for a in allocations {
        let id = a.get::<String, _>(0);
        require(
            q("UPDATE Allocation
             SET state='RELEASED'
             WHERE cooperativeId='campus' AND id=? AND state='RESERVED'")
            .bind(&id)
            .execute(&mut *db)
            .await?
            .rows_affected()
                == 1,
        )?;
        q("INSERT INTO
             StockMovement(cooperativeId,id,batchId,actorId,kind,quantity,cost,allocationId,source)
             SELECT cooperativeId,UUID(),batchId,?,'RELEASE',quantity,cost,id,CONCAT(?,':',id)
             FROM Allocation
             WHERE cooperativeId='campus' AND id=?")
        .bind(buyer)
        .bind(match to {
            "EXPIRED" => "expiry",
            "FAILED" => "failure",
            _ => "cancel",
        })
        .bind(id)
        .execute(&mut *db)
        .await?;
    }
    require(
        q("UPDATE CustomerOrder
         SET state=?,closedAt=UTC_TIMESTAMP(3)
         WHERE cooperativeId='campus' AND id=? AND state=?")
        .bind(to)
        .bind(source)
        .bind(from)
        .execute(db)
        .await?
        .rows_affected()
            == 1,
    )
}

async fn handle(db: &mut Db, operation: &str, source: &str) -> Result<()> {
    match operation {
        "slot-start" => {
            // Backstop for missing expiry jobs. Never take an order lock while holding a slot lock.
            let started: i64 = scalar(
                "SELECT CAST(startsAt<=UTC_TIMESTAMP(3) AS SIGNED)
                 FROM PickupSlot
                 WHERE cooperativeId='campus' AND id=?",
            )
            .bind(source)
            .fetch_one(&mut *db)
            .await?;
            require(started == 1)?;
            q(
                "INSERT INTO OutboxJob(cooperativeId,id,operation,source,state,dueAt)
 SELECT 'campus',UUID(),'hold-expiry',o.id,'PENDING',UTC_TIMESTAMP(3) FROM CustomerOrder o
 WHERE o.cooperativeId='campus' AND o.slotId=? AND o.state='HELD'
 ON DUPLICATE KEY UPDATE attempts=OutboxJob.attempts",
            )
            .bind(source)
            .execute(db)
            .await?;
            Ok(())
        }
        "pickup-open" => {
            // DONE makes an in-app reminder visible to this order's active buyer.
            // No external delivery. Closed orders have no reminder to dispatch.
            let active: i64 = scalar(
                "SELECT COUNT(*) FROM CustomerOrder o
                JOIN Membership m ON m.cooperativeId=o.cooperativeId AND m.accountId=o.buyerId
                JOIN RoleGrant g ON g.cooperativeId=m.cooperativeId AND g.accountId=m.accountId
                JOIN Receipt r ON r.cooperativeId=o.cooperativeId AND r.orderId=o.id
                WHERE o.cooperativeId='campus' AND o.id=? AND m.active=1 AND g.role='BUYER'",
            )
            .bind(source)
            .fetch_one(&mut *db)
            .await?;
            require(active == 1)
        }
        "hold-expiry" => expire(db, source).await,
        _ => require(false),
    }
}

pub async fn process_one(pool: &MySqlPool) -> Result<bool> {
    let start = Instant::now();
    let mut tx = pool.begin().await?;
    let Some(row) = q("SELECT id,operation,source,attempts
         FROM OutboxJob
         WHERE cooperativeId='campus' AND  ((state='PENDING' AND dueAt<=UTC_TIMESTAMP(3)) OR
         (state='LEASED' AND leaseUntil<=UTC_TIMESTAMP(3)))
         ORDER BY dueAt,id LIMIT 1
         FOR UPDATE SKIP LOCKED")
    .fetch_optional(&mut *tx)
    .await?
    else {
        tx.commit().await?;
        return Ok(false);
    };
    let id = row.get::<String, _>(0);
    let operation = row.get::<String, _>(1);
    let source = row.get::<String, _>(2);
    let attempts = row.get::<i32, _>(3);
    let token = Uuid::new_v4().simple().to_string();
    let outcome = if attempts >= 3 {
        q("UPDATE OutboxJob
             SET state='EXHAUSTED',leaseToken=NULL,leaseUntil=NULL
             WHERE cooperativeId='campus' AND id=?")
        .bind(&id)
        .execute(&mut *tx)
        .await?;
        tx.commit().await?;
        "exhausted"
    } else {
        q("UPDATE OutboxJob
             SET state='LEASED',leaseToken=?,leaseUntil=UTC_TIMESTAMP(3)+INTERVAL 30 SECOND,attempts=attempts+1
             WHERE cooperativeId='campus' AND id=?")
        .bind(&token)
        .bind(&id)
        .execute(&mut *tx)
        .await?;
        tx.commit().await?;
        let mut tx = pool.begin().await?;
        q("SELECT id
             FROM OutboxJob
             WHERE cooperativeId='campus' AND id=? AND state='LEASED' AND leaseToken=? AND
             leaseUntil>UTC_TIMESTAMP(3) FOR UPDATE")
        .bind(&id)
        .bind(&token)
        .fetch_one(&mut *tx)
        .await?;
        if handle(&mut tx, &operation, &source).await.is_ok() {
            // Exit without unwinding. MySQL must roll back the handler, leaving the
            // separately committed lease for another worker to reclaim.
            #[cfg(debug_assertions)]
            if std::env::var("SOKO_TEST_CRASH_JOB").as_deref() == Ok(id.as_str())
                && scalar::<_, String>("SELECT DATABASE()")
                    .fetch_one(&mut *tx)
                    .await?
                    == "soko_integration"
            {
                std::process::exit(86);
            }
            require(
                q("UPDATE OutboxJob
                 SET state='DONE',leaseToken=NULL,leaseUntil=NULL
                 WHERE cooperativeId='campus' AND id=? AND leaseToken=?
                 AND leaseUntil>UTC_TIMESTAMP(3)")
                .bind(&id)
                .bind(&token)
                .execute(&mut *tx)
                .await?
                .rows_affected()
                    == 1,
            )?;
            tx.commit().await?;
            "done"
        } else {
            tx.rollback().await?;
            require(
                q("UPDATE OutboxJob
                 SET state=IF(attempts>=3,'EXHAUSTED','PENDING'),dueAt=UTC_TIMESTAMP(3)+INTERVAL 10 SECOND,leaseToken=NULL,leaseUntil=NULL
                 WHERE cooperativeId='campus' AND id=? AND leaseToken=?")
                .bind(&id)
                .bind(token)
                .execute(pool)
                .await?
                .rows_affected()
                    == 1,
            )?;
            if attempts == 2 { "exhausted" } else { "retry" }
        }
    };
    println!(
        "{}",
        serde_json::json!({"jobId":id,"operation":"outbox","outcome":outcome,"durationMs":start.elapsed().as_millis()})
    );
    Ok(true)
}

pub async fn replay(db: &MySqlPool, id: Uuid) -> Result<()> {
    require(
        q("UPDATE OutboxJob
         SET state='PENDING',attempts=0,dueAt=UTC_TIMESTAMP(3)
         WHERE cooperativeId='campus' AND id=? AND state='EXHAUSTED'")
        .bind(id.to_string())
        .execute(db)
        .await?
        .rows_affected()
            == 1,
    )
}
