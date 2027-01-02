#[derive(Debug, PartialEq)]
pub enum Outcome {
    Paid,
    Failed,
    Expired,
    Cancelled,
    Refunded,
}

pub fn decide(
    state: &str,
    action: &str,
    due: bool,
    paused: bool,
) -> Result<Outcome, &'static str> {
    use Outcome::*;
    match (state, action) {
        ("HELD", "pay" | "fail" | "cancel") if due => Ok(Expired),
        ("HELD", "pay") if paused => Err("STOCK_BLOCKED"),
        ("HELD", "pay") => Ok(Paid),
        ("HELD", "fail") => Ok(Failed),
        ("HELD", "cancel") => Ok(Cancelled),
        ("PAID" | "PACKING" | "READY", "cancel") => Ok(Refunded),
        ("EXPIRED", _) => Err("HOLD_EXPIRED"),
        _ => Err("ORDER_CLOSED"),
    }
}

#[test]
fn paid_orders_stay_protected() {
    for state in ["PAID", "PACKING", "READY"] {
        assert_eq!(decide(state, "cancel", true, false), Ok(Outcome::Refunded));
        assert!(decide(state, "pay", false, false).is_err());
    }
    for state in ["COLLECTED", "CANCELLED", "FAILED", "EXPIRED"] {
        assert!(decide(state, "cancel", false, false).is_err());
        assert!(decide(state, "pay", false, false).is_err());
    }
    assert_eq!(decide("HELD", "pay", true, false), Ok(Outcome::Expired));
    assert_eq!(decide("HELD", "pay", false, false), Ok(Outcome::Paid));
}

#[test]
fn disputed_stock_stops_payment_but_not_release_or_expiry() {
    use Outcome::*;
    assert_eq!(decide("HELD", "pay", false, true), Err("STOCK_BLOCKED"));
    assert_eq!(decide("HELD", "cancel", false, true), Ok(Cancelled));
    assert_eq!(decide("HELD", "pay", true, true), Ok(Expired));
    assert_eq!(decide("READY", "cancel", false, true), Ok(Refunded));
}
