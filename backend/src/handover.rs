#[derive(Debug, PartialEq)]
pub enum Step {
    Pack,
    Ready,
    Arrive,
    Collect,
    Missed,
    Damage,
}

pub fn decide(
    state: &str,
    action: &str,
    arrived: bool,
    started: bool,
    ended: bool,
) -> Result<Step, &'static str> {
    use Step::*;
    let active = matches!(state, "PAID" | "PACKING" | "READY");
    match action {
        "pack" if state == "PAID" => Ok(Pack),
        "ready" if state == "PACKING" => Ok(Ready),
        "arrive" if active && !arrived => Ok(Arrive),
        "collect" if state == "READY" && arrived && started => Ok(Collect),
        "missed" if active && ended && !arrived => Ok(Missed),
        "left" if active && ended && arrived => Ok(Missed),
        "damage" if active => Ok(Damage),
        "release" if state == "HELD" => Ok(Damage),
        _ => Err("ORDER_CHANGED"),
    }
}
#[test]
fn staff_must_confirm_the_current_exception() {
    assert!(decide("READY", "left", true, true, false).is_err());
    assert!(decide("READY", "left", false, true, true).is_err());
    assert_eq!(decide("READY", "left", true, true, true), Ok(Step::Missed));
    assert!(decide("PAID", "release", false, false, false).is_err());
    assert!(decide("HELD", "damage", false, false, false).is_err());
    assert_eq!(
        decide("HELD", "release", false, false, false),
        Ok(Step::Damage)
    );
}
#[test]
fn arrival_and_handover_are_independent() {
    assert_eq!(
        decide("PAID", "arrive", false, false, false),
        Ok(Step::Arrive)
    );
    assert!(decide("READY", "collect", true, false, false).is_err());
    assert!(decide("READY", "collect", false, true, true).is_err());
    assert!(decide("PACKING", "collect", true, true, false).is_err());
    assert!(decide("READY", "missed", true, true, true).is_err());
    assert_eq!(
        decide("READY", "collect", true, true, true),
        Ok(Step::Collect)
    );
    assert!(decide("COLLECTED", "collect", true, true, true).is_err());
}
