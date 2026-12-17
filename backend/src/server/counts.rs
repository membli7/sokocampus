use super::*;
pub fn parse(b: &V) -> Result<shop::Parsed> {
    let batch = uuid(b, "batchId")?;
    let version = num(b, "version")?;
    let key = uuid(b, "key")?;
    match text(b, "action")? {
        "approve" => {
            fields(b, &["action", "batchId", "version", "key", "countId"])?;
            Ok((
                "stock-approve",
                "TREASURER",
                json!({"action":"approve","batchId":batch,"version":version,"key":key,"countId":uuid(b,"countId")?}),
            ))
        }
        "count" => {
            fields(
                b,
                &[
                    "action", "batchId", "version", "key", "expected", "observed", "spoiled",
                    "reason",
                ],
            )?;
            let expected = num(b, "expected")?;
            let observed = num(b, "observed")?;
            let spoiled = num(b, "spoiled")?;
            if spoiled > observed {
                return Err(err(400, "INVALID_QUANTITY"));
            }
            let reason = b
                .get("reason")
                .map(|_| text(b, "reason"))
                .transpose()?
                .unwrap_or("")
                .trim();
            if reason.chars().count() > 500 {
                return Err(err(400, "INVALID_REASON"));
            }
            Ok((
                "stock-count",
                "STAFF",
                json!({"action":"count","batchId":batch,"version":version,"key":key,"expected":expected,"observed":observed,"spoiled":spoiled,"reason":reason}),
            ))
        }
        _ => Err(err(400, "INVALID_ACTION")),
    }
}
macro_rules! batch_query {()=>{"SELECT b.id,b.countVersion,b.onHand,b.reserved,b.blocked,b.quantity,b.extraCentUnits,CAST(b.totalCost AS CHAR) AS cost,
 DATE_FORMAT(b.createdAt,'%Y-%m-%dT%H:%i:%s.%fZ') AS created,t.name,t.unit,d.reference,
 c.id AS countId,c.expected,c.observed,c.spoiled,c.reason,DATE_FORMAT(c.createdAt,'%Y-%m-%dT%H:%i:%s.%fZ') AS counted,
 (SELECT COUNT(*) FROM StockCount sc WHERE sc.cooperativeId=b.cooperativeId AND sc.batchId=b.id AND sc.resolvedAt IS NULL) AS unresolved,
 EXISTS(SELECT 1 FROM Allocation a WHERE a.cooperativeId=b.cooperativeId AND a.batchId=b.id AND a.state='RESERVED') AS held,
 CAST((SELECT COALESCE(SUM(m.quantity),0) FROM StockMovement m WHERE m.cooperativeId=b.cooperativeId AND m.batchId=b.id AND m.kind='CONSUME') AS SIGNED) AS collected,
 CAST((SELECT COALESCE(SUM(m.quantity),0) FROM StockMovement m WHERE m.cooperativeId=b.cooperativeId AND m.batchId=b.id AND m.kind='LOSS') AS SIGNED) AS losses,
 CAST((SELECT COALESCE(SUM(m.cost),0.00) FROM StockMovement m WHERE m.cooperativeId=b.cooperativeId AND m.batchId=b.id AND m.kind IN ('LOSS','CONSUME')) AS CHAR) AS removedCost
 FROM Batch b JOIN Delivery d ON d.cooperativeId=b.cooperativeId AND d.id=b.deliveryId
 JOIN PurchaseLine l ON l.cooperativeId=d.cooperativeId AND l.id=d.lineId
 JOIN Purchase p ON p.cooperativeId=l.cooperativeId AND p.id=l.purchaseId
 JOIN Proposal pr ON pr.cooperativeId=p.cooperativeId AND pr.id=p.proposalId
 JOIN FarmerQuote f ON f.cooperativeId=pr.cooperativeId AND f.id=pr.quoteId
 JOIN Product t ON t.cooperativeId=f.cooperativeId AND t.id=f.productId
 LEFT JOIN StockCount c ON c.cooperativeId=b.cooperativeId AND c.batchId=b.id AND c.resolvedAt IS NULL
 WHERE b.cooperativeId='campus' "};}
fn view(r: &sqlx::mysql::MySqlRow) -> Result<V> {
    let n = |k: &str| r.try_get::<i64, _>(k);
    let s = |k: &str| r.try_get::<String, _>(k);
    let on_hand = n("onHand")?;
    let reserved = n("reserved")?;
    let blocked = r.try_get::<bool, _>("blocked")?;
    let collected = n("collected")?;
    let mut row = json!({"id":s("id")?,"name":s("name")?,"unit":s("unit")?,"reference":s("reference")?,"createdAt":s("created")?,"version":n("countVersion")?,"onHand":on_hand,"reserved":reserved,"collected":collected,"blocked":blocked});
    if blocked {
        if n("unresolved")? != 1 {
            row["issue"] = json!("REVIEW_REQUIRED");
            return Ok(row);
        }
        let observed = n("observed")?;
        let spoiled = n("spoiled")?;
        let reason = r
            .try_get::<Option<String>, _>("reason")?
            .unwrap_or_default();
        row["pending"] = json!({"id":s("countId")?,"createdAt":s("counted")?,"expected":n("expected")?,"observed":observed,"spoiled":spoiled,"reason":reason});
        if n("expected")? != on_hand || reason.trim().is_empty() {
            row["issue"] = json!("COUNT_CHANGED");
            return Ok(row);
        }
        let basis = BatchCost {
            quantity: n("quantity")?,
            total: cents(&s("cost")?).ok_or_else(invalid)?,
            extra: n("extraCentUnits")?,
            removed: collected + n("losses")?,
            removed_cost: cents(&s("removedCost")?).ok_or_else(invalid)?,
        };
        match basis.loss(on_hand, observed, spoiled, reserved > 0 || n("held")? > 0) {
            Ok((_, cost)) => row["lossCost"] = json!(money(cost)),
            Err(issue) => row["issue"] = json!(issue),
        }
    }
    Ok(row)
}
pub async fn list(db: &mut Db, cursor: Option<&str>) -> Result<V> {
    let sql = concat!(
        batch_query!(),
        " AND (? IS NULL OR (b.blocked,b.createdAt,b.id)<(SELECT blocked,createdAt,id FROM Batch WHERE cooperativeId='campus' AND id=?)) ORDER BY b.blocked DESC,b.createdAt DESC,b.id DESC LIMIT 21"
    );
    let rows = q(sql).bind(cursor).bind(cursor).fetch_all(db).await?;
    let items = rows.iter().take(20).map(view).collect::<Result<Vec<_>>>()?;
    let mut page = json!({"items":items});
    if rows.len() > 20 {
        page["next"] = items[19]["id"].clone()
    }
    Ok(page)
}
pub async fn save(db: &mut Db, cmd: &shop::Command<'_>, b: &V) -> Result<V> {
    let batch = text(b, "batchId")?;
    q("SELECT id FROM Batch WHERE cooperativeId='campus' AND id=? FOR UPDATE")
        .bind(batch)
        .fetch_optional(&mut *db)
        .await?;
    let source = q(concat!(batch_query!(), " AND b.id=?"))
        .bind(batch)
        .fetch_optional(&mut *db)
        .await?
        .ok_or_else(|| err(404, "BATCH_NOT_FOUND"))?;
    let row = view(&source)?;
    let changed = || conflict("COUNT_CHANGED");
    if b["version"] != row["version"] {
        return Err(changed());
    }
    let expected = num(&row, "onHand")?;
    if b["action"] == "count" {
        if num(b, "expected")? != expected {
            return Err(changed());
        }
        let observed = num(b, "observed")?;
        let spoiled = num(b, "spoiled")?;
        let reason = text(b, "reason")?;
        let blocked = observed != expected || spoiled > 0;
        if (blocked || row["blocked"] == true) && reason.is_empty() {
            return Err(Failure(
                400,
                "EVIDENCE_REQUIRED",
                json!({"reason":"Explain the discrepancy or recount."}),
            ));
        }
        if row["issue"] == "REVIEW_REQUIRED" {
            return Err(conflict("REVIEW_REQUIRED"));
        }
        q("UPDATE StockCount SET resolvedAt=UTC_TIMESTAMP(3) WHERE cooperativeId='campus' AND batchId=? AND resolvedAt IS NULL").bind(batch).execute(&mut *db).await?;
        let count = id();
        q("INSERT INTO StockCount(cooperativeId,id,batchId,staffId,expected,observed,spoiled,reason,resolvedAt) VALUES ('campus',?,?,?,?,?,?,NULLIF(?,''),IF(?,NULL,UTC_TIMESTAMP(3)))").bind(&count).bind(batch).bind(cmd.actor).bind(expected).bind(observed).bind(spoiled).bind(reason).bind(blocked).execute(&mut *db).await?;
        q("UPDATE Batch SET blocked=?,countVersion=countVersion+1 WHERE cooperativeId='campus' AND id=?").bind(blocked).bind(batch).execute(db).await?;
        return Ok(json!({"countId":count,"blocked":blocked,"onHand":expected}));
    }
    let pending = &row["pending"];
    if row["blocked"] != true || pending["id"] != b["countId"] {
        return Err(changed());
    }
    if let Some(code) = row["issue"].as_str() {
        return Err(conflict(match code {
            "SURPLUS" => "SURPLUS",
            "COST_MISMATCH" => "COST_MISMATCH",
            "RESERVED" => "RESERVED",
            _ => "COUNT_CHANGED",
        }));
    }
    let count = text(b, "countId")?;
    let units = expected - num(pending, "observed")? + num(pending, "spoiled")?;
    let cost = text(&row, "lossCost")?;
    if q("UPDATE StockCount SET resolvedAt=UTC_TIMESTAMP(3) WHERE cooperativeId='campus' AND batchId=? AND id=? AND resolvedAt IS NULL").bind(batch).bind(count).execute(&mut *db).await?.rows_affected()!=1{return Err(changed())}
    let loss = id();
    let journal = shop::post(db, cmd, &loss, "loss", cents(cost).ok_or_else(invalid)?).await?;
    q("INSERT INTO StockLoss(cooperativeId,id,countId,treasurerId,quantity,cost,evidence,journalId) VALUES ('campus',?,?,?,?,?,?,?)").bind(&loss).bind(count).bind(cmd.actor).bind(units).bind(cost).bind(text(pending,"reason")?).bind(journal).execute(&mut *db).await?;
    q("INSERT INTO StockMovement(cooperativeId,id,batchId,actorId,kind,quantity,cost,source,lossId) VALUES ('campus',?,?,?,'LOSS',?,?,?,?)").bind(id()).bind(batch).bind(cmd.actor).bind(units).bind(cost).bind(&loss).bind(&loss).execute(&mut *db).await?;
    q("UPDATE Batch SET onHand=onHand-?,blocked=0,countVersion=countVersion+1 WHERE cooperativeId='campus' AND id=?").bind(units).bind(batch).execute(db).await?;
    Ok(
        json!({"countId":count,"lossId":loss,"units":units,"cost":cost,"onHand":expected-units,"blocked":false}),
    )
}
