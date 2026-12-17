use super::*;
use crate::finance::{Movement, Totals, decimal};
use std::collections::BTreeMap;

// One statement reads the ledger and its stock detail at the same InnoDB snapshot.
// All amounts are strings. Never select member data, buyer identities or receipt fields.
const EVENTS: &str = "
WITH bounds AS (SELECT DATE_SUB(CAST(? AS DATETIME),INTERVAL 3 HOUR) AS startAt,
 DATE_ADD(CAST(? AS DATETIME),INTERVAL 21 HOUR) AS endAt)
SELECT j.at AS stamp,j.id AS event_id,CAST(JSON_OBJECT(
 'id',j.id,'at',DATE_FORMAT(j.at,'%Y-%m-%dT%H:%i:%s.%fZ'),'kind',j.kind,
 'debit',j.debit,'credit',j.credit,'amount',CAST(j.amount AS CHAR),
 'original',j.reversalOf,'period',IF(j.at>=z.startAt,1,0),
 'expenseId',e.id,'reference',e.reference,'category',e.category,'reason',e.reason,
 'reversed',r.id) AS CHAR) AS payload
FROM Journal j CROSS JOIN bounds z
LEFT JOIN Expense e ON ?=1 AND e.cooperativeId=j.cooperativeId AND e.journalId=j.id
LEFT JOIN Journal r ON r.cooperativeId=j.cooperativeId AND r.reversalOf=j.id
WHERE j.cooperativeId='campus' AND j.at<z.endAt
UNION ALL
SELECT m.createdAt,m.id,CAST(JSON_OBJECT(
 'id',m.id,'at',DATE_FORMAT(m.createdAt,'%Y-%m-%dT%H:%i:%s.%fZ'),'kind',m.kind,
 'batchId',m.batchId,'quantity',m.quantity,'amount',CAST(m.cost AS CHAR),
 'sale',IF(m.kind='CONSUME',CAST(m.quantity*l.unitPrice AS CHAR),'0.00'),
 'period',IF(m.createdAt>=z.startAt,1,0),
 'price',IF(t.published,CAST(t.price AS CHAR),NULL),
 'blocked',IF(EXISTS(SELECT 1 FROM StockCount c WHERE c.cooperativeId=m.cooperativeId
 AND c.batchId=m.batchId AND c.createdAt<z.endAt AND (c.resolvedAt IS NULL OR c.resolvedAt>=z.endAt)
 AND (c.expected<>c.observed OR c.spoiled>0)),1,0)) AS CHAR)
FROM StockMovement m CROSS JOIN bounds z
JOIN Batch b ON b.cooperativeId=m.cooperativeId AND b.id=m.batchId
JOIN Delivery d ON d.cooperativeId=b.cooperativeId AND d.id=b.deliveryId
JOIN PurchaseLine pl ON pl.cooperativeId=d.cooperativeId AND pl.id=d.lineId
JOIN Purchase p ON p.cooperativeId=pl.cooperativeId AND p.id=pl.purchaseId
JOIN Proposal pr ON pr.cooperativeId=p.cooperativeId AND pr.id=p.proposalId
JOIN FarmerQuote f ON f.cooperativeId=pr.cooperativeId AND f.id=pr.quoteId
LEFT JOIN Listing t ON t.cooperativeId=f.cooperativeId AND t.productId=f.productId
LEFT JOIN Allocation a ON a.cooperativeId=m.cooperativeId AND a.id=m.allocationId
LEFT JOIN OrderLine l ON l.cooperativeId=a.cooperativeId AND l.id=a.lineId
WHERE m.cooperativeId='campus' AND m.createdAt<z.endAt AND (? IS NULL OR m.batchId=?)
ORDER BY stamp DESC,event_id DESC";

fn amount(row: &V, key: &str) -> Result<i128> {
    row[key]
        .as_str()
        .and_then(cents)
        .map(i128::from)
        .ok_or_else(|| conflict("REVIEW_REQUIRED"))
}

pub async fn read(db: &mut Db, params: &[(String, String)], treasurer: bool) -> Result<Response> {
    let mut args = BTreeMap::new();
    for (k, v) in params {
        if !matches!(
            k.as_str(),
            "from" | "to" | "batch" | "cursor" | "format" | "scope"
        ) || args.insert(k.as_str(), v.as_str()).is_some()
        {
            return Err(invalid());
        }
    }
    let today: String = scalar("SELECT DATE_FORMAT(UTC_TIMESTAMP()+INTERVAL 3 HOUR,'%Y-%m-%d')")
        .fetch_one(&mut *db)
        .await?;
    let from = args.get("from").copied().unwrap_or("1001-01-01");
    let to = args.get("to").copied().unwrap_or(&today);
    let batch = args.get("batch").copied();
    let cursor = args.get("cursor").copied();
    let scope = args.get("scope").copied().unwrap_or("period");
    let format = args.get("format").copied().unwrap_or("json");
    if !matches!(format, "json" | "csv")
        || !matches!(
            scope,
            "period"
                | "closing"
                | "expenses"
                | "sales"
                | "losses"
                | "stock"
                | "profit"
                | "cash"
                | "deposits"
                | "advances"
                | "retained"
                | "expensePeriod"
        )
        || from > to
        || to > "9999-12-30"
        || [from, to]
            .iter()
            .any(|s| !crate::pickup::minute(&format!("{s}T00:00:00Z")))
        || [batch, cursor]
            .into_iter()
            .flatten()
            .any(|s| s.len() != 36 || Uuid::parse_str(s).is_err())
    {
        return Err(invalid());
    }
    let mut batches = vec![];
    for r in q("SELECT b.id,d.reference FROM Batch b JOIN Delivery d ON d.cooperativeId=b.cooperativeId AND d.id=b.deliveryId
 WHERE b.cooperativeId='campus' ORDER BY b.createdAt DESC,b.id DESC").fetch_all(&mut *db).await?{
 batches.push(json!({"id":r.try_get::<String,_>(0)?,"reference":r.try_get::<String,_>(1)?}));
 }
    if batch.is_some_and(|id| !batches.iter().any(|b| b["id"] == id)) {
        return Err(err(404, "BATCH_NOT_FOUND"));
    }
    let rows = q(EVENTS)
        .bind(from)
        .bind(to)
        .bind(treasurer && format != "csv")
        .bind(batch)
        .bind(batch)
        .fetch_all(&mut *db)
        .await?;
    let mut totals = Totals::default();
    let mut details = vec![];
    let mut activity = false;
    for row in rows {
        let mut item: V = serde_json::from_str(&row.try_get::<String, _>(2)?)
            .map_err(|_| conflict("REVIEW_REQUIRED"))?;
        let kind = text(&item, "kind")?;
        let period = item["period"] == 1;
        let value = amount(&item, "amount")?;
        let movement = item.get("batchId").is_some();
        let expense = matches!(kind, "expense" | "expenseReversal");
        if movement {
            let price = if item["price"].is_null() {
                None
            } else {
                Some(amount(&item, "price")?)
            };
            totals.movement(Movement {
                kind,
                qty: num(&item, "quantity")?,
                cost: value,
                sale: amount(&item, "sale")?,
                period,
                blocked: item["blocked"] == 1,
                price,
            });
        } else {
            totals.balance(text(&item, "debit")?, value);
            totals.balance(text(&item, "credit")?, -value);
            if expense && period {
                totals.expenses += if kind == "expense" { value } else { -value };
            }
        }
        if period && (batch.is_none() || movement) {
            activity = true
        }
        let touches = |account: &str| item["debit"] == account || item["credit"] == account;
        let include = match scope {
            "expenses" => expense,
            "expensePeriod" => expense && period,
            "sales" => period && kind == "CONSUME",
            "losses" => period && kind == "LOSS",
            "profit" => period && (expense || matches!(kind, "CONSUME" | "LOSS")),
            "stock" => movement,
            "retained" => {
                !movement
                    && matches!(
                        kind,
                        "sale" | "cost" | "expense" | "expenseReversal" | "loss"
                    )
            }
            "deposits" | "cash" | "advances" => touches(scope),
            "closing" => true,
            _ => period && (batch.is_none() || movement),
        };
        if !include {
            continue;
        }
        if !treasurer || format == "csv" {
            for key in ["expenseId", "category", "reference", "reason", "reversed"] {
                item.as_object_mut().unwrap().remove(key);
            }
        }
        details.push(item);
    }
    let mut upcoming = vec![];
    for r in q("SELECT DATE_FORMAT(s.startsAt,'%Y-%m-%dT%H:%i:%sZ'),COUNT(*)
 FROM PickupSlot s JOIN CustomerOrder o ON o.cooperativeId=s.cooperativeId AND o.slotId=s.id
 WHERE s.cooperativeId='campus' AND s.endsAt>UTC_TIMESTAMP() AND o.state IN ('PAID','PACKING','READY')
 GROUP BY s.startsAt ORDER BY s.startsAt LIMIT 5").fetch_all(db).await?{
 upcoming.push(json!({"startsAt":r.try_get::<String,_>(0)?,"orders":r.try_get::<i64,_>(1)?}));
 }
    let t = &totals;
    let summary = json!({"sales":decimal(t.sales),"cost":decimal(t.cost),"gross":decimal(t.gross()),
 "losses":decimal(t.losses),"expenses":decimal(t.expenses),"operating":batch.is_none().then(||decimal(t.operating())),
 "prepaid":t.prepaid,"retained":decimal(t.retained),"cash":decimal(t.cash),"spendable":decimal(t.cash-t.deposits),"advances":decimal(t.advances),
 "deposits":decimal(t.deposits),"inventory":decimal(t.inventory),"available":t.available,"reserved":t.reserved,
 "paused":t.paused,"unpriced":t.unpriced,"projected":decimal(t.projected)});
    let period = if args.contains_key("from") {
        from
    } else {
        "Inception"
    };
    if format == "csv" {
        return Ok(csv(period, to, batch, scope, &summary, &details));
    }
    let start = if let Some(c) = cursor {
        details
            .iter()
            .position(|i| i["id"] == c)
            .ok_or_else(|| err(400, "INVALID_CURSOR"))?
            + 1
    } else {
        0
    };
    let items = &details[start..details.len().min(start + 20)];
    let next = (details.len() > start + 20).then(|| &items[19]["id"]);
    Ok(Json(json!({"summary":summary,"from":period,"to":to,"batch":batch,"activity":activity,"batches":batches,"upcoming":upcoming,"items":items,"next":next})).into_response())
}
fn csv(
    from: &str,
    to: &str,
    batch: Option<&str>,
    scope: &str,
    summary: &V,
    details: &[V],
) -> Response {
    let mut out = format!(
        "From EAT,Through EAT,Batch,Detail scope\r\n{from},{to},{},{scope}\r\nMetric,Value,Scope\r\n",
        batch.unwrap_or("All")
    );
    for (key, value) in summary.as_object().unwrap() {
        if value.is_null() {
            continue;
        }
        let area = if matches!(
            key.as_str(),
            "cash"
                | "spendable"
                | "advances"
                | "deposits"
                | "expenses"
                | "operating"
                | "retained"
                | "prepaid"
        ) {
            "Cooperative"
        } else {
            "Selection"
        };
        out.push_str(&format!(
            "{key},{},{area}\r\n",
            value.to_string().trim_matches('"')
        ));
    }
    out.push_str(
        "UTC,Event,ID,Batch,Units,Amount KSh,Sale KSh,Debit,Credit,Original journal,In period\r\n",
    );
    for row in details {
        let mut fields = vec![];
        for key in [
            "at", "kind", "id", "batchId", "quantity", "amount", "sale", "debit", "credit",
            "original", "period",
        ] {
            let v = &row[key];
            let s = if v.is_null() {
                String::new()
            } else if let Some(s) = v.as_str() {
                s.to_string()
            } else {
                v.to_string()
            };
            let prefix = if s.trim_start().starts_with(['=', '+', '-', '@']) {
                "'"
            } else {
                ""
            };
            fields.push(format!("{}{}", prefix, s.replace([',', '\r', '\n'], " ")));
        }
        out.push_str(&fields.join(","));
        out.push_str("\r\n");
    }
    (
        [
            ("content-type", "text/csv; charset=utf-8"),
            (
                "content-disposition",
                "attachment; filename=shop-report.csv",
            ),
        ],
        out,
    )
        .into_response()
}
