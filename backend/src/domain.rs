//! Exact DECIMAL(18,2) calculations, independent of storage and HTTP.
pub fn cents(amount: &str) -> Option<i64> {
    let (whole, part) = amount.split_once('.')?;
    if !(1..=16).contains(&whole.len())
        || part.len() != 2
        || whole.len() > 1 && whole.starts_with('0')
        || !whole
            .bytes()
            .chain(part.bytes())
            .all(|n| n.is_ascii_digit())
    {
        return None;
    }
    format!("{whole}{part}").parse().ok()
}
pub fn money(n: i64) -> String {
    format!("{}.{:02}", n / 100, n % 100)
}
pub struct Line {
    pub ordered: i64,
    pub received: i64,
    pub refunded: i64,
    pub total: i64,
}
pub struct Plan {
    pub amount: i64,
    pub extra: i64,
    pub remaining: i64,
    pub advance: i64,
}
impl Line {
    pub fn allocate(&self, units: i64, rejected: i64, refund: bool) -> Result<Plan, &'static str> {
        if units < 0 || rejected < 0 || units + rejected == 0 {
            return Err("INVALID_QUANTITY");
        }
        let left = self.ordered - self.received - self.refunded;
        if units + rejected > left {
            return Err("EXCEEDS_OUTSTANDING");
        }
        let base = self.total / self.ordered;
        let extras = self.total % self.ordered;
        let start = if refund {
            self.ordered - self.refunded - units
        } else {
            self.received
        };
        let extra = (extras - start).clamp(0, units);
        let amount = units * base + extra;
        if units > 0 && amount == 0 {
            return Err("INVALID_COST");
        }
        let remaining = left - units;
        let first = if refund {
            self.received
        } else {
            self.received + units
        };
        Ok(Plan {
            amount,
            extra,
            remaining,
            advance: remaining * base + (extras - first).clamp(0, remaining),
        })
    }
}
pub struct BatchCost {
    pub quantity: i64,
    pub total: i64,
    pub extra: i64,
    pub removed: i64,
    pub removed_cost: i64,
}
impl BatchCost {
    pub fn loss(
        &self,
        on_hand: i64,
        observed: i64,
        spoiled: i64,
        reserved: bool,
    ) -> Result<(i64, i64), &'static str> {
        if observed > on_hand {
            return Err("SURPLUS");
        }
        if reserved {
            return Err("RESERVED");
        }
        let units = on_hand - observed + spoiled;
        if units <= 0 || units > on_hand || spoiled < 0 {
            return Err("COUNT_CHANGED");
        }
        if self.quantity <= 0
            || self.quantity - self.removed != on_hand
            || self.total < self.extra
            || (self.total - self.extra) % self.quantity != 0
        {
            return Err("COST_MISMATCH");
        }
        let base = (self.total - self.extra) / self.quantity;
        let left = self.total - self.removed_cost - base * on_hand;
        if left < 0 || left > self.extra || left > on_hand || self.extra - left > self.removed {
            return Err("COST_MISMATCH");
        }
        let cost = base * units + left.min(units);
        if cost <= 0 {
            return Err("COST_MISMATCH");
        }
        Ok((units, cost))
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn decimal_strings() {
        for n in [0, 1, 25000, 999999999999999999] {
            assert_eq!(cents(&money(n)), Some(n))
        }
        for s in ["01.00", "1e2", "-1.00", "1.000", "1.0"] {
            assert_eq!(cents(s), None)
        }
    }
    #[test]
    fn partial_receipt_and_refund() {
        let line = Line {
            ordered: 40,
            received: 0,
            refunded: 0,
            total: 1000000,
        };
        let p = line.allocate(38, 2, false).unwrap();
        assert_eq!((p.amount, p.advance, p.remaining), (950000, 50000, 2));
        let line = Line {
            received: 38,
            ..line
        };
        assert!(line.allocate(3, 0, false).is_err());
        assert_eq!(line.allocate(2, 0, true).unwrap().amount, 50000);
    }
    #[test]
    fn cents_follow_unit_order() {
        let line = Line {
            ordered: 6,
            received: 0,
            refunded: 0,
            total: 1000,
        };
        assert_eq!(line.allocate(2, 0, false).unwrap().amount, 334);
        assert_eq!(line.allocate(2, 0, true).unwrap().amount, 332);
        let b = BatchCost {
            quantity: 6,
            total: 1000,
            extra: 4,
            removed: 2,
            removed_cost: 334,
        };
        assert_eq!(b.loss(4, 1, 1, false), Ok((4, 666)));
        assert_eq!(b.loss(4, 5, 0, false), Err("SURPLUS"));
        assert_eq!(b.loss(4, 3, 0, true), Err("RESERVED"));
    }
}
