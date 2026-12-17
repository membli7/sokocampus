use crate::domain::BatchCost;

pub fn line_total(price: i64, quantity: i64) -> Option<i64> {
    if price <= 0 || quantity <= 0 {
        return None;
    }
    price
        .checked_mul(quantity)
        .filter(|n| *n < 1_000_000_000_000_000_000)
}

pub fn take(
    batch: &BatchCost,
    available: i64,
    wanted: i64,
) -> Result<(i64, i64, i64), &'static str> {
    if available <= 0 || wanted <= 0 {
        return Err("OUT_OF_STOCK");
    }
    let units = available.min(wanted);
    // Reserved and permanently removed units are both excluded from this cost pool.
    let (_, cost) = batch.loss(available, available, units, false)?;
    let base = (batch.total - batch.extra) / batch.quantity;
    Ok((units, cost, cost - base * units))
}

#[test]
fn allocate_remaining_cents() {
    let batch = BatchCost {
        quantity: 4,
        total: 1002,
        extra: 2,
        removed: 1,
        removed_cost: 251,
    };
    assert_eq!(take(&batch, 3, 2), Ok((2, 501, 1)));
    assert_eq!(take(&batch, 3, 10), Ok((3, 751, 1)));
    assert_eq!(take(&batch, 2, 1), Err("COST_MISMATCH"));
    assert_eq!(line_total(35050, 3), Some(105150));
    assert_eq!(line_total(999_999_999_999_999_999, 2), None);
    assert_eq!(line_total(999_999_999_999_999_999, 100), None);
}
