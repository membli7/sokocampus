use super::*;
use crate::reservation::{line_total, take};

pub(super) fn parse(b: &V) -> Result<shop::Parsed> {
    let payload = match text(b, "action")? {
        "set" => {
            fields(b, &["action", "listingId", "quantity", "key"])?;
            json!({"action":"set","listingId":uuid(b,"listingId")?,"quantity":num(b,"quantity")?})
        }
        "reserve" => {
            fields(
                b,
                &["action", "slotId", "startsAt", "endsAt", "review", "key"],
            )?;
            let start = text(b, "startsAt")?;
            let end = text(b, "endsAt")?;
            let review = text(b, "review")?;
            if !crate::pickup::minute(start) || !crate::pickup::minute(end) || review.len() != 64 {
                return Err(invalid());
            }
            json!({"action":"reserve","slotId":uuid(b,"slotId")?,"startsAt":start,"endsAt":end,"review":review})
        }
        "expire" => {
            fields(b, &["action", "orderId", "key"])?;
            json!({"action":"expire","orderId":uuid(b,"orderId")?})
        }
        _ => return Err(err(400, "INVALID_ACTION")),
    };
    Ok(("buyer-basket", "BUYER", payload))
}

async fn available(db: &mut Db, listing: &str) -> Result<i64> {
    Ok(scalar(concat!(
        "SELECT CAST(COALESCE(SUM(b.onHand-b.reserved),0) AS SIGNED)",
        catalogue::source!(),
        " AND l.id=? AND l.published=1 AND l.price>0 AND b.blocked=0"
    ))
    .bind(listing)
    .fetch_one(db)
    .await?)
}

pub(super) async fn lines(db: &mut Db, buyer: &str, order: Option<&str>) -> Result<V> {
    let rows = q("SELECT x.listingId,x.quantity,CAST(x.price AS CHAR),
 COALESCE(p.marketName,p.name),COALESCE(p.marketUnit,p.unit),COALESCE(p.marketGrade,p.grade)
 FROM (
 SELECT i.cooperativeId,i.listingId,i.quantity,l.price FROM BasketItem i
 JOIN Listing l ON l.cooperativeId=i.cooperativeId AND l.id=i.listingId
 WHERE i.cooperativeId='campus' AND i.buyerId=? AND ? IS NULL
 UNION ALL
 SELECT i.cooperativeId,i.listingId,i.quantity,i.unitPrice FROM OrderLine i
 JOIN CustomerOrder o ON o.cooperativeId=i.cooperativeId AND o.id=i.orderId
 WHERE i.cooperativeId='campus' AND o.buyerId=? AND o.id=?
 ) x JOIN Listing l ON l.cooperativeId=x.cooperativeId AND l.id=x.listingId
 JOIN Product p ON p.cooperativeId=l.cooperativeId AND p.id=l.productId ORDER BY x.listingId")
    .bind(buyer)
    .bind(order)
    .bind(buyer)
    .bind(order)
    .fetch_all(&mut *db)
    .await?;
    let mut items = vec![];
    let mut total = 0_i64;
    for r in rows {
        let listing = r.try_get::<String, _>(0)?;
        let quantity = i64::from(r.try_get::<i32, _>(1)?);
        let price = r.try_get::<String, _>(2)?;
        let amount = line_total(cents(&price).ok_or_else(invalid)?, quantity)
            .ok_or_else(|| conflict("TOTAL_LIMIT"))?;
        total = total
            .checked_add(amount)
            .filter(|v| *v < 1_000_000_000_000_000_000)
            .ok_or_else(|| conflict("TOTAL_LIMIT"))?;
        items.push(json!({"listingId":listing,"quantity":quantity,"price":price,"amount":money(amount),"name":r.try_get::<String,_>(3)?,"unit":r.try_get::<String,_>(4)?,"grade":r.try_get::<String,_>(5)?}));
    }
    let review = digest(json!([buyer, items]).to_string());
    if order.is_none() {
        for item in &mut items {
            item["available"] = json!(available(db, text(item, "listingId")?).await?);
        }
    }
    Ok(json!({"items":items,"total":money(total),"review":review}))
}

pub(super) async fn read(db: &mut Db, buyer: &str, cursor: Option<&str>) -> Result<V> {
    let held = q(orders::with_pickup_pause!(
        "SELECT o.id,DATE_FORMAT(o.expiresAt,'%Y-%m-%dT%H:%i:%s.%fZ'),
 DATE_FORMAT(s.startsAt,'%Y-%m-%dT%H:%i:%sZ'),DATE_FORMAT(s.endsAt,'%Y-%m-%dT%H:%i:%sZ'),
 CAST(TIMESTAMPDIFF(MICROSECOND,UTC_TIMESTAMP(3),o.expiresAt) DIV 1000 AS SIGNED),",
        "
 FROM CustomerOrder o JOIN PickupSlot s ON s.cooperativeId=o.cooperativeId AND s.id=o.slotId
 WHERE o.cooperativeId='campus' AND o.buyerId=? AND o.state='HELD' LIMIT 1"
    ))
    .bind(buyer)
    .fetch_optional(&mut *db)
    .await?;
    if let Some(r) = held {
        let order = r.try_get::<String, _>(0)?;
        let mut view = lines(db, buyer, Some(&order)).await?;
        view["hold"] = json!({"orderId":order,"pickupPaused":r.try_get::<i64,_>(5)?==1,
            "expiresAt":r.try_get::<String,_>(1)?,"startsAt":r.try_get::<String,_>(2)?,"endsAt":r.try_get::<String,_>(3)?,"remainingMs":r.try_get::<i64,_>(4)?.max(0)});
        return Ok(view);
    }
    let mut view = lines(db, buyer, None).await?;
    view["slots"] = slots::list(db, cursor).await?;
    Ok(view)
}

pub(super) async fn save(db: &mut Db, cmd: &shop::Command<'_>, input: &V) -> Result<V> {
    let buyer = cmd.actor;
    let held = q(
        "SELECT id,CAST(expiresAt<=UTC_TIMESTAMP(3) AS SIGNED) FROM CustomerOrder
 WHERE cooperativeId='campus' AND buyerId=? AND state='HELD' LIMIT 1 FOR UPDATE",
    )
    .bind(buyer)
    .fetch_optional(&mut *db)
    .await?;
    if input["action"] == "expire" {
        let order = text(input, "orderId")?;
        if let Some(row) = held {
            if row.try_get::<String, _>(0)? != order || row.try_get::<i64, _>(1)? != 1 {
                return Err(conflict("ACTIVE_HOLD"));
            }
            crate::outbox::expire(db, order).await?;
        }
        return Ok(json!({"ok":true}));
    }
    if held.is_some() {
        return Err(conflict("ACTIVE_HOLD"));
    }
    if input["action"] == "set" {
        let listing = text(input, "listingId")?;
        let quantity = num(input, "quantity")?;
        if quantity == 0 {
            q("DELETE FROM BasketItem WHERE cooperativeId='campus' AND buyerId=? AND listingId=?")
                .bind(buyer)
                .bind(listing)
                .execute(db)
                .await?;
        } else {
            if available(db, listing).await? < quantity {
                return Err(conflict("OUT_OF_STOCK"));
            }
            q(
                "INSERT INTO BasketItem(cooperativeId,id,buyerId,listingId,quantity)
 VALUES('campus',?,?,?,?) ON DUPLICATE KEY UPDATE quantity=?",
            )
            .bind(id())
            .bind(buyer)
            .bind(listing)
            .bind(quantity)
            .bind(quantity)
            .execute(&mut *db)
            .await?;
            lines(db, buyer, None).await?;
        }
        return Ok(json!({"ok":true}));
    }
    reserve(db, buyer, input).await
}

async fn reserve(db: &mut Db, buyer: &str, input: &V) -> Result<V> {
    let slot = text(input, "slotId")?;
    let result = q(
        "UPDATE PickupSlot SET committed=committed+1 WHERE cooperativeId='campus'
 AND id=? AND committed<capacity AND startsAt>UTC_TIMESTAMP(3)
 AND DATE_FORMAT(startsAt,'%Y-%m-%dT%H:%i:%sZ')=?
 AND DATE_FORMAT(endsAt,'%Y-%m-%dT%H:%i:%sZ')=?",
    )
    .bind(slot)
    .bind(text(input, "startsAt")?)
    .bind(text(input, "endsAt")?)
    .execute(&mut *db)
    .await?;
    if result.rows_affected() != 1 {
        return Err(conflict("SLOT_UNAVAILABLE"));
    }
    // Account lock serialises this buyer's edits. Lock prices in listing ID order.
    let ids = sqlx::query_scalar::<_, String>(
        "SELECT listingId FROM BasketItem
 WHERE cooperativeId='campus' AND buyerId=? ORDER BY listingId",
    )
    .bind(buyer)
    .fetch_all(&mut *db)
    .await?;
    if ids.is_empty() {
        return Err(conflict("EMPTY_BASKET"));
    }
    let mut batches = vec![];
    for listing in ids {
        q("SELECT id FROM Listing WHERE cooperativeId='campus' AND id=? AND published=1 FOR UPDATE")
 .bind(&listing).fetch_optional(&mut *db).await?.ok_or_else(||conflict("OUT_OF_STOCK"))?;
        let candidates = sqlx::query_scalar::<_, String>(concat!(
            "SELECT b.id",
            catalogue::source!(),
            " AND l.id=? AND b.blocked=0 AND b.onHand>b.reserved ORDER BY b.createdAt,b.id"
        ))
        .bind(&listing)
        .fetch_all(&mut *db)
        .await?;
        batches.push(candidates);
    }
    let view = lines(db, buyer, None).await?;
    if view["review"] != input["review"] {
        return Err(conflict("BASKET_CHANGED"));
    }
    let mut locks: Vec<_> = batches.iter().flatten().collect();
    locks.sort_unstable();
    for batch in locks {
        q("SELECT id FROM Batch WHERE cooperativeId='campus' AND id=? FOR UPDATE")
            .bind(batch)
            .fetch_one(&mut *db)
            .await?;
    }
    let order = id();
    let inserted = q(
        "INSERT INTO CustomerOrder(cooperativeId,id,buyerId,slotId,state,expiresAt,total)
 SELECT 'campus',?,?,id,'HELD',LEAST(startsAt,UTC_TIMESTAMP(3)+INTERVAL 15 MINUTE),?
 FROM PickupSlot WHERE cooperativeId='campus' AND id=? AND startsAt>UTC_TIMESTAMP(3)",
    )
    .bind(&order)
    .bind(buyer)
    .bind(text(&view, "total")?)
    .bind(slot)
    .execute(&mut *db)
    .await?;
    if inserted.rows_affected() != 1 {
        return Err(conflict("SLOT_UNAVAILABLE"));
    }
    for (item, candidates) in view["items"]
        .as_array()
        .ok_or_else(invalid)?
        .iter()
        .zip(batches)
    {
        let line = id();
        let mut left = num(item, "quantity")?;
        q(
            "INSERT INTO OrderLine(cooperativeId,id,orderId,listingId,quantity,unitPrice)
 VALUES('campus',?,?,?,?,?)",
        )
        .bind(&line)
        .bind(&order)
        .bind(text(item, "listingId")?)
        .bind(left)
        .bind(text(item, "price")?)
        .execute(&mut *db)
        .await?;
        for batch in candidates {
            left -= allocate(db, buyer, &line, &batch, left).await?;
            if left == 0 {
                break;
            }
        }
        if left != 0 {
            return Err(conflict("OUT_OF_STOCK"));
        }
    }
    let queued = q(
        "INSERT INTO OutboxJob(cooperativeId,id,operation,source,state,dueAt)
 SELECT 'campus',?,'hold-expiry',id,'PENDING',expiresAt FROM CustomerOrder
 WHERE cooperativeId='campus' AND id=? AND expiresAt>UTC_TIMESTAMP(3)",
    )
    .bind(id())
    .bind(&order)
    .execute(db)
    .await?;
    if queued.rows_affected() != 1 {
        return Err(conflict("SLOT_UNAVAILABLE"));
    }
    Ok(json!({"ok":true,"orderId":order,"total":view["total"]}))
}

async fn allocate(db: &mut Db, buyer: &str, line: &str, batch: &str, wanted: i64) -> Result<i64> {
    let r = q(
        "SELECT quantity,extraCentUnits,CAST(totalCost AS CHAR),onHand,reserved
 FROM Batch WHERE cooperativeId='campus' AND id=? AND blocked=0 AND onHand>reserved",
    )
    .bind(batch)
    .fetch_optional(&mut *db)
    .await?;
    let Some(r) = r else { return Ok(0) };
    let used = q(
        "SELECT CAST(COALESCE(SUM(quantity),0) AS SIGNED),CAST(COALESCE(SUM(cost),0.00) AS CHAR)
 FROM (SELECT quantity,cost FROM StockMovement WHERE cooperativeId='campus' AND batchId=?
 AND kind IN ('LOSS','CONSUME') UNION ALL SELECT quantity,cost FROM Allocation
 WHERE cooperativeId='campus' AND batchId=? AND state='RESERVED') u",
    )
    .bind(batch)
    .bind(batch)
    .fetch_one(&mut *db)
    .await?;
    let cost = BatchCost {
        quantity: i64::from(r.try_get::<i32, _>(0)?),
        extra: i64::from(r.try_get::<i32, _>(1)?),
        total: cents(&r.try_get::<String, _>(2)?).ok_or_else(invalid)?,
        removed: used.try_get(0)?,
        removed_cost: cents(&used.try_get::<String, _>(1)?).ok_or_else(invalid)?,
    };
    let available = i64::from(r.try_get::<i32, _>(3)? - r.try_get::<i32, _>(4)?);
    let (units, amount, extra) = take(&cost, available, wanted).map_err(conflict)?;
    let allocation = id();
    let updated = q(
        "UPDATE Batch SET reserved=reserved+? WHERE cooperativeId='campus' AND id=?
 AND blocked=0 AND onHand-reserved>=?",
    )
    .bind(units)
    .bind(batch)
    .bind(units)
    .execute(&mut *db)
    .await?;
    if updated.rows_affected() != 1 {
        return Err(conflict("OUT_OF_STOCK"));
    }
    q(
        "INSERT INTO Allocation(cooperativeId,id,lineId,batchId,quantity,cost,extraCentUnits,state)
 VALUES('campus',?,?,?,?,?,?,'RESERVED')",
    )
    .bind(&allocation)
    .bind(line)
    .bind(batch)
    .bind(units)
    .bind(money(amount))
    .bind(extra)
    .execute(&mut *db)
    .await?;
    q("INSERT INTO StockMovement(cooperativeId,id,batchId,actorId,kind,quantity,cost,allocationId,source)
 VALUES('campus',?,?,?,'RESERVE',?,?,?,?)")
 .bind(id()).bind(batch).bind(buyer).bind(units).bind(money(amount)).bind(&allocation).bind(&allocation).execute(db).await?;
    Ok(units)
}
