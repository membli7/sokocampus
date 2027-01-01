use super::*;
use crate::handover::{Step, decide};
use ring::hmac;

pub fn parse(b: &V) -> Result<shop::Parsed> {
    let action = text(b, "action")?;
    let mut input = json!({"orderId":uuid(b,"orderId")?.to_ascii_lowercase(),"action":action});
    match action {
        "collect" => {
            fields(b, &["action", "orderId", "key", "code"])?;
            let code = text(b, "code")?;
            if code.len() != 10 || !code.bytes().all(|c| c.is_ascii_digit()) {
                return Err(invalid());
            }
            input["code"] = json!(code);
        }
        "damage" => {
            fields(b, &["action", "orderId", "key", "countId"])?;
            input["countId"] = json!(uuid(b, "countId")?);
        }
        "pack" | "ready" | "arrive" | "missed" => fields(b, &["action", "orderId", "key"])?,
        _ => return Err(invalid()),
    }
    Ok(("queue", "STAFF", input))
}

pub async fn list(db: &mut Db, params: &[(String, String)], cursor: Option<&str>) -> Result<V> {
    let mut status = "ACTIVE";
    let mut search = "";
    for (k, v) in params {
        match k.as_str() {
            "status"
                if matches!(
                    v.as_str(),
                    "ACTIVE"
                        | "WAITING"
                        | "PAID"
                        | "PACKING"
                        | "READY"
                        | "MISSED"
                        | "COLLECTED"
                        | "BLOCKED"
                ) =>
            {
                status = v
            }
            "search"
                if (4..=36).contains(&v.len())
                    && v.bytes().all(|c| c.is_ascii_hexdigit() || c == b'-') =>
            {
                search = v
            }
            "cursor" => (),
            _ => return Err(invalid()),
        }
    }
    // Share the projection while retaining two static, parameterised SQL statements.
    macro_rules! queue_sql {
        ($tail:literal) => {
            concat!(
                "SELECT o.id,o.state,CAST(o.total AS CHAR),
        DATE_FORMAT(s.startsAt,'%Y-%m-%dT%H:%i:%sZ'),DATE_FORMAT(s.endsAt,'%Y-%m-%dT%H:%i:%sZ'),
        DATE_FORMAT(o.arrivedAt,'%Y-%m-%dT%H:%i:%s.%fZ'),
        CAST(UTC_TIMESTAMP(3)>=s.startsAt AS SIGNED),CAST(UTC_TIMESTAMP(3)>=s.endsAt AS SIGNED) AS ended,
        TIMESTAMPDIFF(SECOND,o.arrivedAt,COALESCE(o.closedAt,UTC_TIMESTAMP(3))),
        (SELECT c.id FROM OrderLine l JOIN Allocation a ON a.cooperativeId=l.cooperativeId
        AND a.lineId=l.id
        JOIN Batch b ON b.cooperativeId=a.cooperativeId AND b.id=a.batchId
        AND b.blocked=1
        JOIN StockCount c ON c.cooperativeId=b.cooperativeId AND c.batchId=b.id
        AND c.resolvedAt IS NULL
        WHERE l.cooperativeId=o.cooperativeId AND l.orderId=o.id
        AND a.state='RESERVED'
        AND c.expected=b.onHand AND c.observed<=c.expected AND c.observed-c.spoiled<c.expected
        ORDER BY c.id LIMIT 1) AS damage,
        EXISTS(SELECT 1 FROM OrderLine l JOIN Allocation a ON a.cooperativeId=l.cooperativeId
        AND a.lineId=l.id
        JOIN Batch b ON b.cooperativeId=a.cooperativeId AND b.id=a.batchId
        AND b.blocked=1
        WHERE l.cooperativeId=o.cooperativeId AND l.orderId=o.id
        AND a.state='RESERVED') AS frozen,
        (SELECT JSON_ARRAYAGG(CONCAT(l.quantity,' × ',p.name,' · ',p.grade,' / ',p.unit))
        FROM OrderLine l JOIN Listing t ON t.cooperativeId=l.cooperativeId
        AND t.id=l.listingId
        JOIN Product p ON p.cooperativeId=t.cooperativeId AND p.id=t.productId
        WHERE l.cooperativeId=o.cooperativeId AND l.orderId=o.id)
        FROM PickupSlot s JOIN CustomerOrder o ON o.cooperativeId=s.cooperativeId
        AND o.slotId=s.id
        WHERE s.cooperativeId='campus' AND o.id LIKE CONCAT(?,'%') ",
                $tail
            )
        };
    }
    // Use the recorded arrival, never a changing elapsed time, as the page boundary.
    // A collected or cancelled cursor still anchors the following page.
    const WAITING: &str = queue_sql!(
        "AND o.arrivedAt IS NOT NULL AND o.state IN ('PAID','PACKING','READY')
        AND (? IS NULL OR (o.arrivedAt,o.id)>(SELECT x.arrivedAt,x.id FROM CustomerOrder x
        WHERE x.cooperativeId='campus' AND x.id=?))
        ORDER BY o.arrivedAt,o.id LIMIT 21"
    );
    const SCHEDULE: &str = queue_sql!(
        "AND (o.state IN ('PAID','PACKING','READY') OR (o.state='COLLECTED'
        AND ?='COLLECTED') OR o.state='HELD')
        AND (? IS NULL OR (s.startsAt,o.id)>(SELECT t.startsAt,x.id
        FROM CustomerOrder x
        JOIN PickupSlot t
        ON t.cooperativeId=x.cooperativeId
        AND t.id=x.slotId
        WHERE x.cooperativeId='campus'
        AND x.id=?))
        HAVING (o.state<>'HELD' OR frozen=1) AND (?='ACTIVE' OR o.state=? OR (?='BLOCKED'
        AND frozen=1)
        OR (?='MISSED' AND o.state<>'HELD' AND ended=1))
        ORDER BY s.startsAt,o.id LIMIT 21"
    );
    let query = if status == "WAITING" {
        q(WAITING).bind(search).bind(cursor).bind(cursor)
    } else {
        q(SCHEDULE)
            .bind(search)
            .bind(status)
            .bind(cursor)
            .bind(cursor)
            .bind(status)
            .bind(status)
            .bind(status)
            .bind(status)
    };
    let rows = query.fetch_all(db).await?;
    let mut items = vec![];
    for r in rows.iter().take(20) {
        let s = |i: usize| r.try_get::<String, _>(i);
        items.push(json!({"orderId":s(0)?,"state":s(1)?,"total":s(2)?,"startsAt":s(3)?,"endsAt":s(4)?,
 "arrivedAt":r.try_get::<Option<String>,_>(5)?,"started":r.try_get::<i64,_>(6)?==1,"ended":r.try_get::<i64,_>(7)?==1,
 "waitSeconds":r.try_get::<Option<i64>,_>(8)?,"countId":r.try_get::<Option<String>,_>(9)?,
 "blocked":r.try_get::<i64,_>(10)?==1,"lines":r.try_get::<V,_>(11)?}));
    }
    let next = (rows.len() > 20).then(|| &items[19]["orderId"]);
    Ok(json!({"items":items,"next":next}))
}

pub async fn save(db: &mut Db, cmd: &shop::Command<'_>, b: &V, app: &App) -> Result<V> {
    let order = text(b, "orderId")?;
    const ORDER: &str = "SELECT state,slotId,CAST(total AS CHAR),arrivedAt IS NOT NULL
        FROM CustomerOrder
        WHERE cooperativeId='campus' AND id=? FOR UPDATE";
    let row = q(ORDER)
        .bind(order)
        .fetch_optional(&mut *db)
        .await?
        .ok_or_else(|| err(404, "ORDER_NOT_FOUND"))?;
    let state = row.try_get::<String, _>(0)?;
    let slot = row.try_get::<String, _>(1)?;
    let total = row.try_get::<String, _>(2)?;
    let arrived = row.try_get::<i64, _>(3)? == 1;
    const WINDOW: &str = "SELECT UTC_TIMESTAMP(3)>=startsAt,UTC_TIMESTAMP(3)>=endsAt
        FROM PickupSlot
        WHERE cooperativeId='campus' AND id=? AND committed>0 FOR UPDATE";
    let window = q(WINDOW)
        .bind(&slot)
        .fetch_optional(&mut *db)
        .await?
        .ok_or_else(|| conflict("ORDER_CHANGED"))?;
    let step = decide(
        &state,
        text(b, "action")?,
        arrived,
        window.try_get::<i64, _>(0)? == 1,
        window.try_get::<i64, _>(1)? == 1,
    )
    .map_err(conflict)?;
    let next = match step {
        Step::Pack => "PACKING",
        Step::Ready => "READY",
        Step::Arrive => {
            const ARRIVAL: &str =
                "UPDATE CustomerOrder SET arrivedAt=UTC_TIMESTAMP(3),arrivalStaffId=?
                WHERE cooperativeId='campus'
                AND id=?";
            q(ARRIVAL).bind(cmd.actor).bind(order).execute(db).await?;
            return Ok(json!({"orderId":order,"state":state,"arrived":true}));
        }
        Step::Missed | Step::Damage => {
            if step == Step::Damage {
                const DAMAGED_ALLOCATION: &str = "SELECT c.id FROM OrderLine l JOIN Allocation a ON a.cooperativeId=l.cooperativeId
                    AND a.lineId=l.id
                    JOIN Batch b ON b.cooperativeId=a.cooperativeId AND b.id=a.batchId
                    AND b.blocked=1
                    JOIN StockCount c ON c.cooperativeId=b.cooperativeId AND c.batchId=b.id
                    AND c.resolvedAt IS NULL
                    WHERE l.cooperativeId='campus' AND l.orderId=? AND a.state='RESERVED'
                    AND c.id=?
                    AND c.expected=b.onHand AND c.observed<=c.expected AND c.observed-c.spoiled<c.expected
                    AND TRIM(c.reason)<>''
                    FOR UPDATE";
                q(DAMAGED_ALLOCATION)
                    .bind(order)
                    .bind(text(b, "countId")?)
                    .fetch_optional(&mut *db)
                    .await?
                    .ok_or_else(|| conflict("COUNT_CHANGED"))?;
            }
            if state != "HELD" {
                orders::refund(db, cmd, order, &total).await?;
            }
            crate::outbox::release(db, order, cmd.actor, &slot, &state, "CANCELLED").await?;
            return Ok(
                json!({"orderId":order,"state":"CANCELLED","reason":text(b,"action")?,"countId":b["countId"]}),
            );
        }
        Step::Collect => {
            let mut limits = app.limits.lock().unwrap();
            if !limits.allow(format!("collect:{order}"), 5, Instant::now())
                || !limits.allow(format!("staff:{}", cmd.actor), 60, Instant::now())
            {
                return Err(err(429, "TOO_MANY_ATTEMPTS"));
            }
            "COLLECTED"
        }
    };
    if step == Step::Collect {
        collect(db, cmd, order, &total, text(b, "code")?, &app.receipt_key).await?;
    }
    const TRANSITION: &str =
        "UPDATE CustomerOrder SET state=?,closedAt=IF(?='COLLECTED',UTC_TIMESTAMP(3),NULL)
        WHERE cooperativeId='campus'
        AND id=?";
    q(TRANSITION)
        .bind(next)
        .bind(next)
        .bind(order)
        .execute(db)
        .await?;
    Ok(json!({"orderId":order,"state":next}))
}

async fn collect(
    db: &mut Db,
    cmd: &shop::Command<'_>,
    order: &str,
    total: &str,
    code: &str,
    key: &[u8; 32],
) -> Result<()> {
    let review = || conflict("REVIEW_REQUIRED");
    const ACTIVE_CODE: &str =
        "SELECT r.codeHash FROM Receipt r JOIN PaymentEvent p ON p.cooperativeId=r.cooperativeId
        AND p.id=r.paymentId
        AND p.orderId=r.orderId
        JOIN Journal j ON j.cooperativeId=p.cooperativeId AND j.id=p.journalId
        AND j.kind='deposit'
        AND j.amount=p.amount
        AND j.source=r.orderId
        WHERE r.cooperativeId='campus' AND r.orderId=? AND r.invalidatedAt IS NULL
        AND p.kind='SUCCESS'
        AND p.amount=CAST(? AS DECIMAL(18,2))
        AND p.amount=(SELECT SUM(l.quantity*l.unitPrice) FROM OrderLine l
        WHERE l.cooperativeId=r.cooperativeId
        AND l.orderId=r.orderId)
        AND NOT EXISTS(SELECT 1 FROM PaymentEvent f WHERE f.cooperativeId=r.cooperativeId
        AND f.orderId=r.orderId
        AND f.kind='REFUND')
        FOR UPDATE";
    let hash: String = scalar(ACTIVE_CODE)
        .bind(order)
        .bind(total)
        .fetch_optional(&mut *db)
        .await?
        .ok_or_else(review)?;
    hmac::verify(
        &orders::verifier(key),
        format!("{order}:{code}").as_bytes(),
        &hex::decode(hash).map_err(|_| review())?,
    )
    .map_err(|_| conflict("INVALID_CODE"))?;
    const ALLOCATIONS: &str = "SELECT a.id,a.batchId,a.quantity,CAST(a.cost AS CHAR),l.quantity,
        CAST(SUM(a.quantity) OVER(PARTITION BY l.id) AS SIGNED)
        FROM OrderLine l LEFT JOIN Allocation a ON a.cooperativeId=l.cooperativeId
        AND a.lineId=l.id
        AND a.state='RESERVED'
        WHERE l.cooperativeId='campus' AND l.orderId=? ORDER BY a.batchId,a.id";
    let rows = q(ALLOCATIONS).bind(order).fetch_all(&mut *db).await?;
    // Every allocation writer holds the parent order. Visit batches in ID order.
    let mut cost = 0i64;
    for r in rows {
        if r.try_get::<Option<i64>, _>(5)? != Some(r.try_get::<i64, _>(4)?) {
            return Err(review());
        }
        let allocation = r.try_get::<String, _>(0)?;
        let units = r.try_get::<i32, _>(2)?;
        cost = cost
            .checked_add(cents(&r.try_get::<String, _>(3)?).ok_or_else(review)?)
            .ok_or_else(review)?;
        const DEDUCT: &str =
            "UPDATE Batch SET onHand=onHand-?,reserved=reserved-?,countVersion=countVersion+1
            WHERE cooperativeId='campus'
            AND id=?
            AND blocked=0
            AND reserved>=?
            AND onHand>=reserved";
        if q(DEDUCT)
            .bind(units)
            .bind(units)
            .bind(r.try_get::<String, _>(1)?)
            .bind(units)
            .execute(&mut *db)
            .await?
            .rows_affected()
            != 1
        {
            return Err(conflict("STOCK_BLOCKED"));
        }
        const CONSUME: &str = "UPDATE Allocation SET state='CONSUMED' WHERE cooperativeId='campus'
            AND id=?
            AND state='RESERVED'";
        if q(CONSUME)
            .bind(&allocation)
            .execute(&mut *db)
            .await?
            .rows_affected()
            != 1
        {
            return Err(review());
        }
        const MOVEMENT: &str = "INSERT INTO StockMovement(cooperativeId,id,batchId,actorId,kind,quantity,cost,allocationId,source)
            SELECT cooperativeId,UUID(),batchId,?,'CONSUME',quantity,cost,id,CONCAT('collect:',id)
            FROM Allocation
            WHERE cooperativeId='campus'
            AND id=?";
        q(MOVEMENT)
            .bind(cmd.actor)
            .bind(allocation)
            .execute(&mut *db)
            .await?;
    }
    let sale = shop::post(db, cmd, order, "sale", cents(total).ok_or_else(review)?).await?;
    let expense = shop::post(db, cmd, order, "cost", cost).await?;
    const HANDOVER: &str = "INSERT INTO Handover(cooperativeId,id,orderId,staffId,saleId,costId) VALUES('campus',?,?,?,?,?)";
    q(HANDOVER)
        .bind(id())
        .bind(order)
        .bind(cmd.actor)
        .bind(sale)
        .bind(expense)
        .execute(&mut *db)
        .await?;
    const INVALIDATE: &str =
        "UPDATE Receipt SET invalidatedAt=UTC_TIMESTAMP(3) WHERE cooperativeId='campus'
        AND orderId=?
        AND invalidatedAt IS NULL";
    if q(INVALIDATE).bind(order).execute(db).await?.rows_affected() != 1 {
        return Err(review());
    }
    Ok(())
}
