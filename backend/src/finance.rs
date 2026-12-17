//! Money is always integer cents. Reports can include negative profits.
pub fn decimal(n: i128) -> String {
    let sign = if n < 0 { "-" } else { "" };
    let n = n.unsigned_abs();
    format!("{sign}{}.{:02}", n / 100, n % 100)
}
pub fn expense_cash(
    cash: i64,
    deposits: i64,
    amount: i64,
    reverse: bool,
) -> Result<i64, &'static str> {
    if amount <= 0 {
        return Err("INVALID_AMOUNT");
    }
    if !reverse && cash - deposits < amount {
        return Err("INSUFFICIENT_FUNDS");
    }
    let next = if reverse {
        cash + amount
    } else {
        cash - amount
    };
    if next > 999_999_999_999_999_999 {
        return Err("BALANCE_OVERFLOW");
    }
    Ok(next)
}
#[derive(Default)]
pub struct Totals {
    pub sales: i128,
    pub cost: i128,
    pub losses: i128,
    pub expenses: i128,
    pub cash: i128,
    pub retained: i128,
    pub prepaid: i64,
    pub advances: i128,
    pub deposits: i128,
    pub inventory: i128,
    pub available: i64,
    pub reserved: i64,
    pub paused: i64,
    pub projected: i128,
    pub unpriced: i64,
}
pub struct Movement<'a> {
    pub kind: &'a str,
    pub qty: i64,
    pub cost: i128,
    pub sale: i128,
    pub period: bool,
    pub blocked: bool,
    pub price: Option<i128>,
}
impl Totals {
    pub fn gross(&self) -> i128 {
        self.sales - self.cost
    }
    pub fn operating(&self) -> i128 {
        self.gross() - self.losses - self.expenses
    }
    pub fn balance(&mut self, account: &str, change: i128) {
        match account {
            "cash" => self.cash += change,
            "advances" => self.advances += change,
            "deposits" => {
                self.deposits -= change;
                self.prepaid -= change.signum() as i64;
            }
            "sales" | "operatingExpense" | "inventoryLoss" | "costOfGoodsSold" => {
                self.retained -= change
            }
            _ => (),
        }
    }
    pub fn movement(&mut self, movement: Movement<'_>) {
        let Movement {
            kind,
            qty,
            cost,
            sale,
            period,
            blocked,
            price,
        } = movement;
        let (units, value) = match kind {
            "RECEIVE" => {
                self.inventory += cost;
                (qty, cost)
            }
            "LOSS" => {
                self.inventory -= cost;
                if period {
                    self.losses += cost
                }
                (-qty, -cost)
            }
            "RESERVE" => {
                self.reserved += qty;
                (-qty, -cost)
            }
            "RELEASE" => {
                self.reserved -= qty;
                (qty, cost)
            }
            "CONSUME" => {
                self.reserved -= qty;
                self.inventory -= cost;
                if period {
                    self.sales += sale;
                    self.cost += cost
                }
                (0, 0)
            }
            _ => return,
        };
        if blocked {
            self.paused += units
        } else {
            self.available += units;
            if let Some(p) = price {
                self.projected += p * i128::from(units) - value
            } else {
                self.unpriced += units
            }
        }
    }
}
#[test]
fn protects_deposits_and_handles_losses() {
    assert_eq!(
        expense_cash(1550000, 1050000, 500001, false),
        Err("INSUFFICIENT_FUNDS")
    );
    assert_eq!(decimal(-5), "-0.05");
    let mut t = Totals::default();
    for (kind, n, c, s) in [
        ("RECEIVE", 4, 1001, 0),
        ("RESERVE", 2, 501, 0),
        ("CONSUME", 2, 501, 600),
        ("LOSS", 1, 250, 0),
    ] {
        t.movement(Movement {
            kind,
            qty: n,
            cost: c,
            sale: s,
            period: true,
            blocked: false,
            price: Some(300),
        });
    }
    assert_eq!(
        (
            t.available,
            t.inventory,
            t.projected,
            t.gross(),
            t.operating()
        ),
        (1, 250, 50, 99, -151)
    );
}
