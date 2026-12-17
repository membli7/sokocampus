use super::*;
pub fn parse(b: &V) -> Result<shop::Parsed> {
    let line = uuid(b, "lineId")?;
    let key = uuid(b, "key")?;
    if b.get("confirmation").is_some() {
        let c = text(b, "confirmation")?;
        if c.len() != 64 || !c.bytes().all(|v| v.is_ascii_hexdigit()) {
            return Err(invalid());
        }
    }
    let reference = text(b, "reference")?.trim();
    if reference.is_empty() || reference.chars().count() > 120 {
        return Err(invalid());
    }
    let (op, role, details) = match text(b, "operation")? {
        "receive" => {
            fields(
                b,
                &[
                    "lineId",
                    "key",
                    "reference",
                    "operation",
                    "accepted",
                    "rejected",
                    "reason",
                    "confirmation",
                ],
            )?;
            let accepted = num(b, "accepted")?;
            let rejected = num(b, "rejected")?;
            let reason = b
                .get("reason")
                .map(|_| text(b, "reason"))
                .transpose()?
                .unwrap_or("")
                .trim();
            if reason.chars().count() > 500 || rejected > 0 && reason.is_empty() {
                return Err(Failure(
                    400,
                    "INVALID_INPUT",
                    json!({"reason":"Explain rejected units in up to 500 characters."}),
                ));
            }
            (
                "receive",
                "STAFF",
                json!({"accepted":accepted,"rejected":rejected,"reason":reason}),
            )
        }
        "refund" => {
            fields(
                b,
                &[
                    "lineId",
                    "key",
                    "reference",
                    "operation",
                    "quantity",
                    "confirmation",
                ],
            )?;
            (
                "refund",
                "TREASURER",
                json!({"quantity":num(b,"quantity")?}),
            )
        }
        _ => return Err(err(400, "INVALID_ACTION")),
    };
    Ok((op, role, json!([op, line, reference, key, details])))
}
pub async fn save(db: &mut Db, cmd: &shop::Command<'_>, b: &V, input: &V) -> Result<V> {
    let line_id = text(b, "lineId")?;
    let reference = text(b, "reference")?.trim();
    let operation = text(b, "operation")?;
    let refund = operation == "refund";
    let row = q(
        "SELECT l.quantity,l.received,l.refunded,CAST(l.totalCost AS CHAR) FROM PurchaseLine l
 JOIN Purchase p ON p.cooperativeId=l.cooperativeId AND p.id=l.purchaseId
 JOIN Journal j ON j.cooperativeId=p.cooperativeId AND j.id=p.journalId
 JOIN Proposal pr ON pr.cooperativeId=p.cooperativeId AND pr.id=p.proposalId
 WHERE l.cooperativeId='campus' AND l.id=? AND j.kind='purchase' AND pr.state='PURCHASED'
 AND l.quantity=pr.quantity AND l.totalCost=pr.totalCost AND j.amount=l.totalCost FOR UPDATE",
    )
    .bind(line_id)
    .fetch_optional(&mut *db)
    .await?
    .ok_or_else(|| err(404, "LINE_NOT_FOUND"))?;
    let duplicate = if refund {
        "SELECT id FROM SupplierRefund WHERE cooperativeId='campus' AND reference=?"
    } else {
        "SELECT id FROM Delivery WHERE cooperativeId='campus' AND reference=?"
    };
    if q(duplicate)
        .bind(reference)
        .fetch_optional(&mut *db)
        .await?
        .is_some()
    {
        return Err(conflict("DUPLICATE_REFERENCE"));
    }
    let total: String = row.try_get(3)?;
    let line = Line {
        ordered: row.try_get(0)?,
        received: row.try_get(1)?,
        refunded: row.try_get(2)?,
        total: cents(&total).ok_or_else(invalid)?,
    };
    let units = num(b, if refund { "quantity" } else { "accepted" })?;
    let rejected = if refund { 0 } else { num(b, "rejected")? };
    let plan = line
        .allocate(units, rejected, refund)
        .map_err(|code| err(if code == "INVALID_QUANTITY" { 400 } else { 409 }, code))?;
    let identity = json!({"cooperativeId":"campus","actorId":cmd.actor,"operation":operation,"keyHash":cmd.key});
    let before = json!({"ordered":line.ordered,"received":line.received,"refunded":line.refunded,"totalCost":total});
    let confirmation = digest(json!([identity, input.to_string(), before]).to_string());
    let value = money(plan.amount);
    let mut result = json!({"amount":value,"extraCentUnits":plan.extra,"outstanding":plan.remaining,"advance":money(plan.advance),"confirmation":confirmation});
    if b.get("confirmation").is_none() {
        return Ok(result);
    }
    if b["confirmation"] != confirmation {
        return Err(conflict("REVIEW_CHANGED"));
    }
    let record = id();
    result["recordId"] = json!(record);
    if refund {
        let entry = shop::post(db, cmd, &record, "supplierRefund", plan.amount).await?;
        q("INSERT INTO SupplierRefund(cooperativeId,id,lineId,reference,treasurerId,quantity,amount,journalId) VALUES ('campus',?,?,?,?,?,?,?)").bind(&record).bind(line_id).bind(reference).bind(cmd.actor).bind(units).bind(&value).bind(entry).execute(&mut *db).await?;
        q("UPDATE PurchaseLine SET refunded=refunded+? WHERE cooperativeId='campus' AND id=?")
            .bind(units)
            .bind(line_id)
            .execute(db)
            .await?;
    } else {
        let entry = if units > 0 {
            Some(shop::post(db, cmd, &record, "receive", plan.amount).await?)
        } else {
            None
        };
        q("INSERT INTO Delivery(cooperativeId,id,lineId,reference,staffId,accepted,rejected,reason,journalId) VALUES ('campus',?,?,?,?,?,?,NULLIF(?,''),?)").bind(&record).bind(line_id).bind(reference).bind(cmd.actor).bind(units).bind(rejected).bind(input[4]["reason"].as_str()).bind(entry).execute(&mut *db).await?;
        if units > 0 {
            let batch = id();
            q("INSERT INTO Batch(cooperativeId,id,deliveryId,quantity,onHand,totalCost,extraCentUnits) VALUES ('campus',?,?,?,?,?,?)").bind(&batch).bind(&record).bind(units).bind(units).bind(&value).bind(plan.extra).execute(&mut *db).await?;
            q("INSERT INTO StockMovement(cooperativeId,id,batchId,actorId,kind,quantity,cost,source) VALUES ('campus',?,?,?,'RECEIVE',?,?,?)").bind(id()).bind(&batch).bind(cmd.actor).bind(units).bind(&value).bind(record).execute(&mut *db).await?;
            q("UPDATE PurchaseLine SET received=received+? WHERE cooperativeId='campus' AND id=?")
                .bind(units)
                .bind(line_id)
                .execute(db)
                .await?;
            result["batchId"] = json!(batch);
        }
    }
    Ok(result)
}
