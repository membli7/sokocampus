#[derive(Debug, PartialEq)]
pub enum Outcome {
    Paid,
    Failed,
    Expired,
    Cancelled,
    Refunded,
}

pub fn decide(state: &str, action: &str, due: bool) -> Result<Outcome, &'static str> {
    use Outcome::*;
    match (state, action) {
        ("HELD", "pay" | "fail" | "cancel") if due => Ok(Expired),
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
        assert_eq!(decide(state, "cancel", true), Ok(Outcome::Refunded));
        assert!(decide(state, "pay", false).is_err());
    }
    for state in ["COLLECTED", "CANCELLED", "FAILED", "EXPIRED"] {
        assert!(decide(state, "cancel", false).is_err());
        assert!(decide(state, "pay", false).is_err());
    }
    assert_eq!(decide("HELD", "pay", true), Ok(Outcome::Expired));
    assert_eq!(decide("HELD", "pay", false), Ok(Outcome::Paid));
}
