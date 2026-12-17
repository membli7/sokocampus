use super::*;
pub(super) async fn incoming(db: &mut Db, cursor: Option<&str>) -> Result<Response> {
    let rows=q("SELECT /*+ JOIN_PREFIX(l) INDEX(l PurchaseLine_incoming_idx) */ l.id,j.source,a.username,t.name,t.grade,t.unit,l.quantity,l.received,l.refunded
 FROM PurchaseLine l JOIN Purchase p ON p.cooperativeId=l.cooperativeId AND p.id=l.purchaseId
 JOIN Journal j ON j.cooperativeId=p.cooperativeId AND j.id=p.journalId
 JOIN Proposal pr ON pr.cooperativeId=p.cooperativeId AND pr.id=p.proposalId
 JOIN FarmerQuote f ON f.cooperativeId=pr.cooperativeId AND f.id=pr.quoteId
 JOIN Product t ON t.cooperativeId=f.cooperativeId AND t.id=f.productId
 JOIN Account a ON a.id=f.farmerId
 WHERE l.cooperativeId='campus' AND l.received+l.refunded<l.quantity AND pr.state='PURCHASED' AND j.kind='purchase'
 AND (? IS NULL OR (l.createdAt,l.id)>(SELECT createdAt,id FROM PurchaseLine WHERE cooperativeId='campus' AND id=?))
 ORDER BY l.createdAt,l.id LIMIT 21").bind(cursor).bind(cursor).fetch_all(db).await?;
    let mut items = vec![];
    for r in rows.iter().take(20) {
        let s = |i: usize| r.get::<String, _>(i);
        let ordered = r.get::<i32, _>(6);
        let received = r.get::<i32, _>(7);
        let refunded = r.get::<i32, _>(8);
        items.push(json!({"id":s(0),"reference":s(1),"supplier":s(2),"product":s(3),"grade":s(4),"unit":s(5),"ordered":ordered,"received":received,"refunded":refunded,"outstanding":ordered-received-refunded}));
    }
    let mut response = Json(items).into_response();
    if rows.len() > 20 {
        response.headers_mut().insert(
            "x-next-cursor",
            rows[19]
                .get::<String, _>(0)
                .parse()
                .map_err(|_| invalid())?,
        );
    }
    Ok(response)
}
pub struct Command<'a> {
    pub actor: &'a str,
    pub key: String,
    pub fingerprint: String,
}
pub(super) async fn write(app: &App, browser: &Browser, path: &str, b: &V) -> Result<V> {
    let mut tx = app.pool.begin().await?;
    let actor = browser.locked(&mut tx).await?;
    let (op, role, payload) = match path {
        "shop/expenses" => expenses::parse(b)?,
        "shop/queue" => queue::parse(b)?,
        "orders" => orders::parse(b)?,
        "basket" => basket::parse(b)?,
        "shop/products" => catalogue::parse(b)?,
        "shop/slots" => slots::parse(b)?,
        "shop/counts" => counts::parse(b)?,
        _ => goods::parse(b)?,
    };
    if !actor.has(role) {
        return Err(err(403, "DENIED"));
    }
    let key = digest(uuid(b, "key")?);
    let goods = path == "shop/receiving";
    let preview = (goods || op == "expense") && b.get("confirmation").is_none();
    let fingerprint = if op == "queue" && payload["action"] == "collect" {
        let key = ring::hmac::Key::new(ring::hmac::HMAC_SHA256, &app.receipt_key);
        hex::encode(ring::hmac::sign(
            &key,
            format!("queue:{}", payload).as_bytes(),
        ))
    } else if goods || op == "expense" {
        digest(json!([payload.to_string(), b["confirmation"]]).to_string())
    } else {
        digest(payload.to_string())
    };
    let cmd = Command {
        actor: &actor.id,
        key,
        fingerprint,
    };
    if goods || op == "expense" || matches!(path, "orders" | "shop/queue") || op == "stock-approve"
    {
        q("SELECT cooperativeId FROM Fund WHERE cooperativeId='campus' FOR UPDATE")
            .fetch_optional(&mut *tx)
            .await?;
    }
    if !preview {
        let saved = sqlx::query_as::<_, (String, String)>(
            "SELECT fingerprint,CAST(outcome AS CHAR) FROM CommandResult
             WHERE cooperativeId='campus' AND actorId=? AND operation=? AND keyHash=?",
        )
        .bind(cmd.actor)
        .bind(op)
        .bind(&cmd.key)
        .fetch_optional(&mut *tx)
        .await?;
        if let Some((fingerprint, outcome)) = saved {
            if fingerprint != cmd.fingerprint {
                return Err(conflict("IDEMPOTENCY_CONFLICT"));
            }
            return serde_json::from_str(&outcome).map_err(|_| conflict("REVIEW_REQUIRED"));
        }
    }
    let outcome = match path {
        "shop/expenses" => expenses::save(&mut tx, &cmd, &payload, b).await?,
        "shop/queue" => queue::save(&mut tx, &cmd, &payload, app).await?,
        "orders" => orders::save(&mut tx, &cmd, &payload, &app.receipt_key).await?,
        "basket" => basket::save(&mut tx, &cmd, &payload).await?,
        "shop/products" => catalogue::save(&mut tx, &cmd, &payload).await?,
        "shop/slots" => slots::save(&mut tx, &cmd, &payload).await?,
        "shop/counts" => counts::save(&mut tx, &cmd, &payload).await?,
        _ => goods::save(&mut tx, &cmd, b, &payload).await?,
    };
    if !preview {
        q("INSERT INTO CommandResult(cooperativeId,id,actorId,operation,keyHash,fingerprint,outcome) VALUES ('campus',?,?,?,?,?,?)").bind(id()).bind(cmd.actor).bind(op).bind(cmd.key).bind(cmd.fingerprint).bind(outcome.to_string()).execute(&mut *tx).await?;
    }
    tx.commit().await?;
    Ok(outcome)
}
pub type Parsed = (&'static str, &'static str, V);
// Only the caller holding the fund lock can post. MySQL DECIMAL expressions keep
// the debit and credit exact and a failed check rolls back the enclosing command.
pub async fn post(
    db: &mut Db,
    cmd: &Command<'_>,
    source: &str,
    kind: &str,
    amount: i64,
) -> Result<String> {
    let (debit, credit, update, prefix) = match kind {
        "receive" => (
            "inventory",
            "advances",
            "UPDATE Fund SET inventory=inventory+CAST(? AS DECIMAL(18,2)),advances=advances-CAST(? AS DECIMAL(18,2)) WHERE cooperativeId='campus' AND advances>=CAST(? AS DECIMAL(18,2))",
            "goods-",
        ),
        "supplierRefund" => (
            "cash",
            "advances",
            "UPDATE Fund SET cash=cash+CAST(? AS DECIMAL(18,2)),advances=advances-CAST(? AS DECIMAL(18,2)) WHERE cooperativeId='campus' AND advances>=CAST(? AS DECIMAL(18,2))",
            "goods-",
        ),
        "deposit" => (
            "cash",
            "deposits",
            "UPDATE Fund SET cash=cash+CAST(? AS DECIMAL(18,2)),deposits=deposits+CAST(? AS DECIMAL(18,2)) WHERE cooperativeId='campus'",
            "deposit-",
        ),
        "refund" => (
            "deposits",
            "cash",
            "UPDATE Fund SET deposits=deposits-CAST(? AS DECIMAL(18,2)),cash=cash-CAST(? AS DECIMAL(18,2)) WHERE cooperativeId='campus' AND LEAST(cash,deposits)>=CAST(? AS DECIMAL(18,2))",
            "refund-",
        ),
        "sale" => (
            "deposits",
            "sales",
            "UPDATE Fund SET deposits=deposits-CAST(? AS DECIMAL(18,2)) WHERE cooperativeId='campus' AND deposits>=CAST(? AS DECIMAL(18,2))",
            "sale-",
        ),
        "cost" => (
            "costOfGoodsSold",
            "inventory",
            "UPDATE Fund SET inventory=inventory-CAST(? AS DECIMAL(18,2)) WHERE cooperativeId='campus' AND inventory>=CAST(? AS DECIMAL(18,2))",
            "cost-",
        ),
        "expense" => (
            "operatingExpense",
            "cash",
            "UPDATE Fund SET cash=cash-CAST(? AS DECIMAL(18,2)) WHERE cooperativeId='campus' AND cash-deposits>=CAST(? AS DECIMAL(18,2))",
            "expense-",
        ),
        "expenseReversal" => (
            "cash",
            "operatingExpense",
            "UPDATE Fund SET cash=cash+CAST(? AS DECIMAL(18,2)) WHERE cooperativeId='campus' AND CAST(? AS DECIMAL(18,2))>0",
            "expense-reversal-",
        ),
        "loss" => (
            "inventoryLoss",
            "inventory",
            "UPDATE Fund SET inventory=inventory-CAST(? AS DECIMAL(18,2)) WHERE cooperativeId='campus' AND inventory>=CAST(? AS DECIMAL(18,2))",
            "loss-",
        ),
        _ => return Err(invalid()),
    };
    if amount <= 0 {
        return Err(conflict("INVALID_COST"));
    }
    let value = money(amount);
    let mut update = q(update).bind(&value).bind(&value);
    if !matches!(
        kind,
        "loss" | "deposit" | "sale" | "cost" | "expense" | "expenseReversal"
    ) {
        update = update.bind(&value)
    }
    if update.execute(&mut *db).await?.rows_affected() != 1 {
        return Err(conflict("INSUFFICIENT_BALANCE"));
    }
    let reversal: Option<String> = if kind == "expenseReversal" {
        Some(scalar("SELECT id FROM Journal WHERE cooperativeId='campus' AND kind='expense' AND source=? AND amount=CAST(? AS DECIMAL(18,2))")
        .bind(source).bind(&value).fetch_one(&mut *db).await?)
    } else if kind == "refund" {
        let original = scalar(
            "SELECT j.id FROM Journal j
             JOIN PaymentEvent p ON p.cooperativeId=j.cooperativeId AND p.journalId=j.id
             WHERE j.cooperativeId='campus' AND j.source=? AND j.kind='deposit'
             AND p.orderId=? AND p.kind='SUCCESS'
             AND p.amount=j.amount AND j.amount=CAST(? AS DECIMAL(18,2))",
        )
        .bind(source)
        .bind(source)
        .bind(&value)
        .fetch_optional(&mut *db)
        .await?
        .ok_or_else(|| conflict("REVIEW_REQUIRED"))?;
        Some(original)
    } else {
        None
    };
    let entry = id();
    q(
        "INSERT INTO Journal(id,cooperativeId,actorId,source,kind,debit,credit,amount,
       requestHash,fingerprint,reversalOf) VALUES (?,'campus',?,?,?,?,?,?,?,?,?)",
    )
    .bind(&entry)
    .bind(cmd.actor)
    .bind(source)
    .bind(kind)
    .bind(debit)
    .bind(credit)
    .bind(&value)
    .bind(digest(format!("{prefix}{}", cmd.key)))
    .bind(digest(json!([source, value, cmd.fingerprint]).to_string()))
    .bind(reversal)
    .execute(db)
    .await?;
    Ok(entry)
}
