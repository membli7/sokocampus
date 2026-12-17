//! Independent posting expectations. Never derive the required accounts from the ledger.
use crate::finance::decimal;
use serde_json::{Value, json};
use std::collections::BTreeMap;

pub struct Source {
    pub event: String,
    pub journal: Option<String>,
    pub kind: String,
    pub source: String,
    pub amount: i128,
    pub original: Option<String>,
    pub actor: Option<String>,
}
pub struct Posting {
    pub id: String,
    pub kind: String,
    pub source: String,
    pub amount: i128,
    pub original: Option<String>,
    pub actor: String,
    pub debit: String,
    pub credit: String,
}
fn accounts(kind: &str) -> Option<(&'static str, &'static str)> {
    Some(match kind {
        "capital" => ("cash", "memberCapital"),
        "purchase" => ("advances", "cash"),
        "receive" => ("inventory", "advances"),
        "supplierRefund" => ("cash", "advances"),
        "deposit" => ("cash", "deposits"),
        "refund" => ("deposits", "cash"),
        "sale" => ("deposits", "sales"),
        "cost" => ("costOfGoodsSold", "inventory"),
        "expense" => ("operatingExpense", "cash"),
        "expenseReversal" => ("cash", "operatingExpense"),
        "loss" => ("inventoryLoss", "inventory"),
        _ => return None,
    })
}
pub struct Snapshot {
    pub sources: Vec<Source>,
    pub journal: Vec<Posting>,
    pub fund: BTreeMap<String, i128>,
    pub issues: Vec<Value>,
}
pub fn check(snapshot: Snapshot) -> Value {
    let Snapshot {
        sources,
        journal,
        fund,
        mut issues,
    } = snapshot;
    let mut entries: BTreeMap<_, _> = journal.into_iter().map(|p| (p.id.clone(), p)).collect();
    let mut balances = BTreeMap::new();
    let count = sources.len();
    for e in sources {
        let Some((debit, credit)) = accounts(&e.kind) else {
            issues.push(json!({"event":e.event,"problem":"unknown event"}));
            continue;
        };
        *balances.entry(debit).or_insert(0i128) += e.amount;
        *balances.entry(credit).or_insert(0i128) -= e.amount;
        let Some(p) = e.journal.as_ref().and_then(|id| entries.remove(id)) else {
            issues
                .push(json!({"event":e.event,"kind":e.kind,"problem":"missing or reused journal"}));
            continue;
        };
        let mut errors = vec![];
        if p.kind != e.kind {
            errors.push("kind")
        }
        if p.source != e.source {
            errors.push("source")
        }
        if e.actor.is_some_and(|a| p.actor != a) {
            errors.push("actor")
        }
        if p.debit != debit || p.credit != credit {
            errors.push("accounts")
        }
        if p.amount != e.amount || e.amount <= 0 {
            errors.push("amount")
        }
        if p.original != e.original
            || matches!(e.kind.as_str(), "refund" | "expenseReversal") != p.original.is_some()
        {
            errors.push("reversal")
        }
        if !errors.is_empty() {
            issues.push(json!({"event":e.event,"journal":p.id,"kind":e.kind,"problem":errors,"expected":decimal(e.amount),"posted":decimal(p.amount),"debit":debit,"credit":credit}));
        }
    }
    for id in entries.keys() {
        issues.push(json!({"journal":id,"problem":"no source event"}))
    }
    let net = |a: &str| balances.get(a).copied().unwrap_or(0);
    let mut totals = json!({});
    for key in ["cash", "deposits", "inventory", "advances"] {
        let expected = if key == "deposits" {
            -net(key)
        } else {
            net(key)
        };
        totals[key] = json!(decimal(expected));
        if fund.get(key) != Some(&expected) || expected < 0 {
            issues.push(json!({"event":"Fund","account":key,"expected":decimal(expected),"stored":fund.get(key).copied().map(decimal)}));
        }
    }
    let profit =
        -net("sales") - net("costOfGoodsSold") - net("operatingExpense") - net("inventoryLoss");
    let spendable = net("cash") + net("deposits");
    if spendable < 0 {
        issues.push(json!({"event":"Fund","problem":"unprotected deposits"}))
    }
    totals["spendable"] = json!(decimal(spendable));
    totals["capital"] = json!(decimal(-net("memberCapital")));
    totals["sales"] = json!(decimal(-net("sales")));
    totals["cost"] = json!(decimal(net("costOfGoodsSold")));
    totals["profit"] = json!(decimal(profit));
    json!({"balanced":issues.is_empty(),"postings":count,"expected":totals,"issues":issues})
}

#[test]
fn opening_capital_and_wrong_accounts() {
    let opening = |credit: &str| {
        check(Snapshot {
            sources: vec![Source {
                event: "opening".into(),
                journal: Some("j".into()),
                kind: "capital".into(),
                source: "ref".into(),
                amount: 1500000,
                original: None,
                actor: None,
            }],
            journal: vec![Posting {
                id: "j".into(),
                kind: "capital".into(),
                source: "ref".into(),
                amount: 1500000,
                original: None,
                actor: "operator".into(),
                debit: "cash".into(),
                credit: credit.into(),
            }],
            fund: [
                ("cash", 1500000),
                ("deposits", 0),
                ("inventory", 0),
                ("advances", 0),
            ]
            .into_iter()
            .map(|(k, n)| (k.to_owned(), n))
            .collect(),
            issues: vec![],
        })
    };
    let a = opening("memberCapital");
    assert_eq!(a["balanced"], true);
    assert_eq!(a["expected"]["capital"], "15000.00");
    assert_eq!(a["expected"]["sales"], "0.00");
    assert_eq!(opening("sales")["issues"][0]["event"], "opening");
}
