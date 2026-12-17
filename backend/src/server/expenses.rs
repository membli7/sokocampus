use super::*;

fn field<'a>(b: &'a V, k: &'static str, max: usize) -> Result<&'a str> {
    let v = text(b, k)?.trim();
    if v.is_empty() || v.chars().count() > max || v.chars().any(char::is_control) {
        return Err(Failure(
            400,
            "INVALID_EXPENSE",
            json!({(k):"Enter a valid value."}),
        ));
    }
    Ok(v)
}
pub fn parse(b: &V) -> Result<shop::Parsed> {
    let reason = field(b, "reason", 500)?;
    let reference = field(b, "reference", 120)?;
    let input = match text(b, "action")? {
        "record" => {
            fields(
                b,
                &[
                    "action",
                    "key",
                    "category",
                    "amount",
                    "reference",
                    "reason",
                    "confirmation",
                ],
            )?;
            let amount = text(b, "amount")?;
            if cents(amount).is_none_or(|v| v <= 0) {
                return Err(Failure(
                    400,
                    "INVALID_AMOUNT",
                    json!({"amount":"Enter a positive KSh amount with two decimals."}),
                ));
            }
            json!({"reference":reference,"reason":reason,"category":field(b,"category",120)?,"amount":amount})
        }
        "reverse" => {
            fields(
                b,
                &[
                    "action",
                    "key",
                    "expenseId",
                    "reference",
                    "reason",
                    "confirmation",
                ],
            )?;
            json!({"reference":reference,"reason":reason,"expenseId":uuid(b,"expenseId")?})
        }
        _ => return Err(invalid()),
    };
    Ok(("expense", "TREASURER", input))
}
pub async fn save(db: &mut Db, cmd: &shop::Command<'_>, b: &V, raw: &V) -> Result<V> {
    let reference = text(b, "reference")?;
    if q("SELECT id FROM Expense WHERE cooperativeId='campus' AND reference=?")
        .bind(reference)
        .fetch_optional(&mut *db)
        .await?
        .is_some()
    {
        return Err(conflict("REFERENCE_USED"));
    }
    let original = b["expenseId"].as_str();
    let (amount, category) = if let Some(source) = original {
        let r=q("SELECT CAST(e.amount AS CHAR),e.category,r.id FROM Expense e
 JOIN Journal j ON j.cooperativeId=e.cooperativeId AND j.id=e.journalId AND j.kind='expense' AND j.amount=e.amount AND j.source=e.id
 LEFT JOIN Journal r ON r.cooperativeId=j.cooperativeId AND r.reversalOf=j.id
 WHERE e.cooperativeId='campus' AND e.id=?").bind(source).fetch_optional(&mut *db).await?.ok_or_else(||err(404,"EXPENSE_NOT_FOUND"))?;
        if r.try_get::<Option<String>, _>(2)?.is_some() {
            return Err(conflict("ALREADY_REVERSED"));
        }
        (r.try_get::<String, _>(0)?, r.try_get::<String, _>(1)?)
    } else {
        (
            text(b, "amount")?.to_owned(),
            text(b, "category")?.to_owned(),
        )
    };
    let balance = q(
        "SELECT CAST(cash AS CHAR),CAST(deposits AS CHAR) FROM Fund WHERE cooperativeId='campus'",
    )
    .fetch_one(&mut *db)
    .await?;
    let cash = cents(&balance.try_get::<String, _>(0)?).ok_or_else(invalid)?;
    let deposits = cents(&balance.try_get::<String, _>(1)?).ok_or_else(invalid)?;
    let n = cents(&amount).ok_or_else(invalid)?;
    let next =
        crate::finance::expense_cash(cash, deposits, n, original.is_some()).map_err(conflict)?;
    let token = digest(json!([cmd.actor, cmd.key, b, cash, deposits, n]).to_string());
    let mut result = json!({"amount":amount,"cash":money(cash),"after":money(next),"spendable":crate::finance::decimal(i128::from(next-deposits)),"category":category});
    if raw.get("confirmation").is_none() {
        result["confirmation"] = json!(token);
        return Ok(result);
    }
    if text(raw, "confirmation")? != token {
        return Err(conflict("BALANCE_CHANGED"));
    }
    let expense = id();
    let kind = if original.is_some() {
        "expenseReversal"
    } else {
        "expense"
    };
    let journal = shop::post(db, cmd, original.unwrap_or(&expense), kind, n).await?;
    q("INSERT INTO Expense(cooperativeId,id,treasurerId,amount,category,reference,reason,journalId)
 VALUES('campus',?,?,?,?,?,?,?)").bind(&expense).bind(cmd.actor).bind(amount).bind(category).bind(reference).bind(text(b,"reason")?).bind(&journal).execute(db).await?;
    result["expenseId"] = json!(expense);
    result["journalId"] = json!(journal);
    Ok(result)
}
