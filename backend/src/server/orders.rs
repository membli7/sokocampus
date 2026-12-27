use super::*;
use crate::checkout::{Outcome, decide};
use rand::Rng;
use ring::{aead, hmac};

fn crypto_error() -> Failure {
    err(503, "RECEIPT_UNAVAILABLE")
}

fn cipher(key: &[u8; 32]) -> Result<aead::LessSafeKey> {
    Ok(aead::LessSafeKey::new(
        aead::UnboundKey::new(&aead::AES_256_GCM, key).map_err(|_| crypto_error())?,
    ))
}
pub(super) fn verifier(key: &[u8; 32]) -> hmac::Key {
    let signing = hmac::Key::new(hmac::HMAC_SHA256, key);
    let derived = hmac::sign(&signing, b"soko/collection/verifier/v1");
    hmac::Key::new(hmac::HMAC_SHA256, derived.as_ref())
}
fn issue(key: &[u8; 32], order: &str) -> Result<(String, String)> {
    let code = format!(
        "{:010}",
        rand::thread_rng().gen_range(0..10_000_000_000_u64)
    );
    let verifier = verifier(key);
    let hash = hex::encode(hmac::sign(&verifier, format!("{order}:{code}").as_bytes()));
    let nonce = rand::random::<[u8; 12]>();
    let mut data = code.into_bytes();
    cipher(key)?
        .seal_in_place_append_tag(
            aead::Nonce::assume_unique_for_key(nonce),
            aead::Aad::from(order.as_bytes()),
            &mut data,
        )
        .map_err(|_| crypto_error())?;
    Ok((hash, hex::encode([nonce.as_slice(), &data].concat())))
}
fn reveal(key: &[u8; 32], order: &str, encrypted: &str) -> Result<String> {
    let mut data = hex::decode(encrypted).map_err(|_| crypto_error())?;
    let (nonce, data) = data.split_at_mut_checked(12).ok_or_else(crypto_error)?;
    let code = cipher(key)?
        .open_in_place(
            aead::Nonce::try_assume_unique_for_key(nonce).map_err(|_| crypto_error())?,
            aead::Aad::from(order.as_bytes()),
            data,
        )
        .map_err(|_| crypto_error())?;
    String::from_utf8(code.to_vec()).map_err(|_| crypto_error())
}
#[test]
fn encrypted_code_is_bound_to_order() {
    let key = rand::random();
    let (_, sealed) = issue(&key, "first").ok().unwrap();
    assert_eq!(reveal(&key, "first", &sealed).ok().unwrap().len(), 10);
    assert!(reveal(&key, "second", &sealed).is_err());
    assert!(reveal(&key, "first", "00").is_err());
}

pub(super) fn parse(b: &V) -> Result<shop::Parsed> {
    fields(b, &["action", "key", "orderId"])?;
    let action = text(b, "action")?;
    if !matches!(action, "pay" | "fail" | "cancel") {
        return Err(err(400, "INVALID_ACTION"));
    }
    Ok((
        "checkout",
        "BUYER",
        json!({"orderId":uuid(b,"orderId")?,"action":action}),
    ))
}

async fn event(
    db: &mut Db,
    order: &str,
    kind: &str,
    total: &str,
    journal: Option<&str>,
) -> Result<String> {
    let payment = id();
    q(
        "INSERT INTO PaymentEvent(cooperativeId,id,orderId,kind,amount,reference,journalId)
    VALUES('campus',?,?,?,?,?,?)",
    )
    .bind(&payment)
    .bind(order)
    .bind(kind)
    .bind(total)
    .bind(format!("SIM-{payment}"))
    .bind(journal)
    .execute(db)
    .await?;
    Ok(payment)
}

// The scoped order is locked. Follow reservation/release lock order so a
// concurrent count cannot change a batch between this check and the deposit.
async fn lock_stock(db: &mut Db, order: &str, slot: &str) -> Result<bool> {
    let review = || conflict("REVIEW_REQUIRED");
    q("SELECT id FROM PickupSlot WHERE cooperativeId='campus' AND id=? AND committed>0 FOR UPDATE")
        .bind(slot)
        .fetch_optional(&mut *db)
        .await?
        .ok_or_else(review)?;

    // Allocation writers lock the parent order. Verify every frozen line,
    // including lines split over several batches, before taking batch locks.
    let rows = q("SELECT a.batchId,a.quantity,l.quantity,
        CAST(SUM(a.quantity) OVER(PARTITION BY l.id) AS SIGNED)
        FROM OrderLine l LEFT JOIN Allocation a ON a.cooperativeId=l.cooperativeId
        AND a.lineId=l.id AND a.state='RESERVED'
        WHERE l.cooperativeId='campus' AND l.orderId=?")
        .bind(order)
        .fetch_all(&mut *db)
        .await?;
    if rows.is_empty() {
        return Err(review());
    }
    let mut batches = std::collections::BTreeMap::new();
    for row in rows {
        if row.try_get::<Option<i64>, _>(3)? != Some(row.try_get::<i64, _>(2)?) {
            return Err(review());
        }
        let batch = row.try_get::<String, _>(0)?;
        *batches.entry(batch).or_insert(0_i64) += i64::from(row.try_get::<i32, _>(1)?);
    }
    for (batch, units) in batches {
        let row = q("SELECT blocked FROM Batch WHERE cooperativeId='campus' AND id=?
            AND reserved>=? AND onHand>=reserved FOR UPDATE")
            .bind(batch)
            .bind(units)
            .fetch_optional(&mut *db)
            .await?
            .ok_or_else(review)?;
        if row.try_get::<bool, _>(0)? {
            return Ok(true);
        }
    }
    Ok(false)
}

pub(super) async fn save(db: &mut Db, cmd: &shop::Command<'_>, b: &V, key: &[u8; 32]) -> Result<V> {
    let order = text(b, "orderId")?;
    let action = text(b, "action")?;
    let row = q(
        "SELECT id,state,slotId,CAST(total AS CHAR) FROM CustomerOrder
    WHERE cooperativeId='campus' AND id=? AND buyerId=? FOR UPDATE",
    )
    .bind(order)
    .bind(cmd.actor)
    .fetch_optional(&mut *db)
    .await?
    .ok_or_else(|| err(404, "ORDER_NOT_FOUND"))?;
    let order = row.try_get::<String, _>(0)?;
    let state = row.try_get::<String, _>(1)?;
    let slot = row.try_get::<String, _>(2)?;
    let total = row.try_get::<String, _>(3)?;
    let amount = cents(&total).ok_or_else(invalid)?;
    let paused = state == "HELD" && action == "pay" && lock_stock(db, &order, &slot).await?;
    // A count may have held a batch lock until after the deadline.
    let due: i64 = scalar(
        "SELECT CAST(expiresAt<=UTC_TIMESTAMP(3) AS SIGNED) FROM CustomerOrder
    WHERE cooperativeId='campus' AND id=? AND buyerId=?",
    )
    .bind(&order)
    .bind(cmd.actor)
    .fetch_one(&mut *db)
    .await?;
    let outcome = decide(&state, action, due == 1, paused).map_err(conflict)?;
    let next = match outcome {
        Outcome::Paid => {
            let changed = q("UPDATE CustomerOrder SET state='PAID'
    WHERE cooperativeId='campus' AND id=? AND buyerId=? AND state='HELD'
              AND expiresAt>UTC_TIMESTAMP(3)")
            .bind(&order)
            .bind(cmd.actor)
            .execute(&mut *db)
            .await?;
            if changed.rows_affected() != 1 {
                crate::outbox::expire(db, &order).await?;
                return Ok(json!({"orderId":order,"state":"EXPIRED"}));
            }
            let frozen = basket::lines(db, cmd.actor, Some(&order)).await?;
            if frozen["total"] != total {
                return Err(conflict("REVIEW_REQUIRED"));
            }
            let journal = shop::post(db, cmd, &order, "deposit", amount).await?;
            let payment = event(db, &order, "SUCCESS", &total, Some(&journal)).await?;
            let (hash, encrypted) = issue(key, &order)?;
            q(
                "INSERT INTO Receipt(cooperativeId,id,orderId,paymentId,codeHash,encryptedCode)
    VALUES('campus',?,?,?,?,?)",
            )
            .bind(id())
            .bind(&order)
            .bind(payment)
            .bind(hash)
            .bind(encrypted)
            .execute(&mut *db)
            .await?;
            // No buyer details or code in the notification. The buyer view resolves
            // the current audience and state when rendering the window reminder.
            q(
                "INSERT INTO OutboxJob(cooperativeId,id,operation,source,state,dueAt)
               SELECT 'campus',?,'pickup-open',?, 'PENDING', startsAt
               FROM PickupSlot WHERE cooperativeId='campus' AND id=?",
            )
            .bind(id())
            .bind(&order)
            .bind(&slot)
            .execute(&mut *db)
            .await?;
            q("DELETE FROM BasketItem WHERE cooperativeId='campus' AND buyerId=?")
                .bind(cmd.actor)
                .execute(&mut *db)
                .await?;
            "PAID"
        }
        Outcome::Failed => {
            event(db, &order, "FAILURE", &total, None).await?;
            "FAILED"
        }
        Outcome::Expired => "EXPIRED",
        Outcome::Cancelled => "CANCELLED",
        Outcome::Refunded => {
            refund(db, cmd, &order, &total).await?;
            "CANCELLED"
        }
    };
    if next != "PAID" {
        crate::outbox::release(db, &order, cmd.actor, &slot, &state, next).await?
    }
    Ok(json!({"orderId":order,"state":next}))
}

pub(super) async fn refund(
    db: &mut Db,
    cmd: &shop::Command<'_>,
    order: &str,
    total: &str,
) -> Result<()> {
    let amount = cents(total).ok_or_else(invalid)?;
    let journal = shop::post(db, cmd, order, "refund", amount).await?;
    event(db, order, "REFUND", total, Some(&journal)).await?;
    let invalidated = q("UPDATE Receipt SET invalidatedAt=UTC_TIMESTAMP(3)
    WHERE cooperativeId='campus' AND orderId=? AND invalidatedAt IS NULL")
    .bind(order)
    .execute(&mut *db)
    .await?;
    if invalidated.rows_affected() != 1 {
        return Err(conflict("REVIEW_REQUIRED"));
    }
    Ok(())
}

// Resolve the pause in the same snapshot as the buyer's order. Keep staff evidence private.
macro_rules! with_pickup_pause {
    ($before:literal, $after:literal) => {
        concat!(
            $before,
            "CAST(EXISTS(
    SELECT 1 FROM OrderLine l
    JOIN Allocation a ON a.cooperativeId=l.cooperativeId AND a.lineId=l.id
    JOIN Batch b ON b.cooperativeId=a.cooperativeId AND b.id=a.batchId
    WHERE l.cooperativeId=o.cooperativeId AND l.orderId=o.id
    AND a.state='RESERVED' AND b.blocked=1
) AS SIGNED)",
            $after
        )
    };
}

pub(super) use with_pickup_pause;

// The planner only needs a short schedule. Keep order and receipt identifiers,
// amounts, stock evidence and collection codes out of this response.
pub(super) async fn pickups(db: &mut Db, buyer: &str) -> Result<V> {
    let rows = q(with_pickup_pause!(
        "SELECT DATE_FORMAT(s.startsAt,'%Y-%m-%dT%H:%i:%sZ'),
            DATE_FORMAT(s.endsAt,'%Y-%m-%dT%H:%i:%sZ'),o.state,
            CAST(o.arrivedAt IS NOT NULL AS SIGNED),",
        " FROM CustomerOrder o JOIN PickupSlot s
            ON s.cooperativeId=o.cooperativeId AND s.id=o.slotId
          WHERE o.cooperativeId='campus' AND o.buyerId=?
            AND o.state IN ('PAID','PACKING','READY') AND s.endsAt>UTC_TIMESTAMP(3)
          ORDER BY s.startsAt,o.id LIMIT 21"
    ))
    .bind(buyer)
    .fetch_all(db)
    .await?;
    let mut items = vec![];
    for row in rows.iter().take(20) {
        let state = if row.try_get::<i64, _>(4)? == 1 {
            "PAUSED"
        } else {
            row.try_get::<&str, _>(2)?
        };
        items.push(json!({
            "startsAt": row.try_get::<String, _>(0)?,
            "endsAt": row.try_get::<String, _>(1)?,
            "state": state,
            "arrived": row.try_get::<i64, _>(3)? == 1
        }));
    }
    Ok(json!({"items":items,"more":rows.len()>20}))
}

pub(super) async fn list(db: &mut Db, buyer: &str, cursor: Option<&str>) -> Result<V> {
    let rows = q(with_pickup_pause!("SELECT o.id,o.state,CAST(o.total AS CHAR),
    DATE_FORMAT(o.createdAt,'%Y-%m-%dT%H:%i:%s.%fZ'),
    DATE_FORMAT(s.startsAt,'%Y-%m-%dT%H:%i:%sZ'),DATE_FORMAT(s.endsAt,'%Y-%m-%dT%H:%i:%sZ'),
    r.id,CAST(f.amount AS CHAR),
    CAST(n.id IS NOT NULL AND o.state IN ('PAID','PACKING','READY')
         AND UTC_TIMESTAMP(3)>=s.startsAt AND UTC_TIMESTAMP(3)<s.endsAt AS SIGNED),", "
    FROM CustomerOrder o JOIN PickupSlot s ON s.cooperativeId=o.cooperativeId AND s.id=o.slotId
    LEFT JOIN OutboxJob n ON n.cooperativeId=o.cooperativeId AND n.source=o.id
        AND n.operation='pickup-open' AND n.state='DONE'
    LEFT JOIN Receipt r ON r.cooperativeId=o.cooperativeId AND r.orderId=o.id
    LEFT JOIN PaymentEvent f ON f.cooperativeId=o.cooperativeId
        AND f.orderId=o.id AND f.kind='REFUND'
    WHERE o.cooperativeId='campus' AND o.buyerId=?
    AND (? IS NULL OR (o.createdAt,o.id)<(SELECT createdAt,id FROM CustomerOrder
       WHERE cooperativeId='campus' AND buyerId=? AND id=?))
    ORDER BY o.createdAt DESC,o.id DESC LIMIT 21"))
    .bind(buyer)
    .bind(cursor)
    .bind(buyer)
    .bind(cursor)
    .fetch_all(db)
    .await?;
    let mut items = vec![];
    for r in rows.iter().take(20) {
        let paused = r.try_get::<i64, _>(9)? == 1;
        items.push(json!({
        "orderId":r.try_get::<String,_>(0)?,"state":r.try_get::<String,_>(1)?,
        "total":r.try_get::<String,_>(2)?,"createdAt":r.try_get::<String,_>(3)?,
        "startsAt":r.try_get::<String,_>(4)?,"endsAt":r.try_get::<String,_>(5)?,
        "pickupPaused":paused,"pickupOpen":!paused && r.try_get::<i64,_>(8)?==1,
        "receiptId":r.try_get::<Option<String>,_>(6)?,"refund":r.try_get::<Option<String>,_>(7)?
        }));
    }
    let next = (rows.len() > 20).then(|| &items[19]["orderId"]);
    Ok(json!({"items":items,"next":next}))
}

pub(super) async fn receipt(
    db: &mut Db,
    buyer: &str,
    order: &str,
    show: bool,
    key: &[u8; 32],
) -> Result<V> {
    let r = q(with_pickup_pause!("SELECT o.id,o.state,CAST(o.total AS CHAR),r.id,p.reference,
    DATE_FORMAT(r.createdAt,'%Y-%m-%dT%H:%i:%s.%fZ'),
    DATE_FORMAT(s.startsAt,'%Y-%m-%dT%H:%i:%sZ'),DATE_FORMAT(s.endsAt,'%Y-%m-%dT%H:%i:%sZ'),
    IF(?,r.encryptedCode,NULL),
    CAST(f.amount AS CHAR),f.reference,", ",
    CAST(r.invalidatedAt IS NULL AND o.state IN ('PAID','PACKING','READY')
        AND f.id IS NULL AS SIGNED)
    FROM CustomerOrder o JOIN PickupSlot s ON s.cooperativeId=o.cooperativeId AND s.id=o.slotId
    JOIN Receipt r ON r.cooperativeId=o.cooperativeId AND r.orderId=o.id
    JOIN PaymentEvent p ON p.cooperativeId=o.cooperativeId
        AND p.id=r.paymentId AND p.kind='SUCCESS'
    LEFT JOIN PaymentEvent f ON f.cooperativeId=o.cooperativeId
        AND f.orderId=o.id AND f.kind='REFUND'
    WHERE o.cooperativeId='campus' AND o.buyerId=? AND o.id=?"))
    .bind(show)
    .bind(buyer)
    .bind(order)
    .fetch_optional(&mut *db)
    .await?
    .ok_or_else(|| err(404, "RECEIPT_NOT_FOUND"))?;
    let order = r.try_get::<String, _>(0)?;
    let paused = r.try_get::<i64, _>(11)? == 1;
    let available = !paused && r.try_get::<i64, _>(12)? == 1;
    let code = if show && available {
        Some(reveal(key, &order, &r.try_get::<String, _>(8)?)?)
    } else {
        None
    };
    let lines = basket::lines(db, buyer, Some(&order)).await?;
    Ok(json!({"orderId":order,"state":r.try_get::<String,_>(1)?,
 "total":r.try_get::<String,_>(2)?,"receiptId":r.try_get::<String,_>(3)?,
 "reference":r.try_get::<String,_>(4)?,"paidAt":r.try_get::<String,_>(5)?,
 "startsAt":r.try_get::<String,_>(6)?,"endsAt":r.try_get::<String,_>(7)?,
 "pickupPaused":paused,"codeAvailable":available,
 "code":code,"refund":r.try_get::<Option<String>,_>(9)?,"refundReference":r.try_get::<Option<String>,_>(10)?,
 "items":lines["items"]}))
}
