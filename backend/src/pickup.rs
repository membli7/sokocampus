// Pickup windows have minute precision. Accept only canonical UTC instants.
pub fn minute(value: &str) -> bool {
    if value.len() != 20
        || !value.is_ascii()
        || &value[16..] != ":00Z"
        || &value[4..5] != "-"
        || &value[7..8] != "-"
        || &value[10..11] != "T"
        || &value[13..14] != ":"
    {
        return false;
    }
    let part = |i, j| {
        let s = &value[i..j];
        if s.bytes().all(|b| b.is_ascii_digit()) {
            s.parse::<u32>().unwrap_or(0)
        } else {
            99999
        }
    };
    let y = part(0, 4);
    let days = match part(5, 7) {
        2 if y.is_multiple_of(400) || y.is_multiple_of(4) && !y.is_multiple_of(100) => 29,
        2 => 28,
        4 | 6 | 9 | 11 => 30,
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        _ => 0,
    };
    (1000..=9999).contains(&y)
        && (1..=days).contains(&part(8, 10))
        && part(11, 13) < 24
        && part(14, 16) < 60
}
pub fn change_allowed(committed: i32, capacity: i64, moved: bool) -> bool {
    capacity >= i64::from(committed) && (!moved || committed == 0)
}
#[test]
fn pickup_limits() {
    assert!(minute("2028-02-29T23:59:00Z"));
    for s in [
        "2027-02-29T12:00:00Z",
        "2027-04-31T12:00:00Z",
        "2027-01-01T24:00:00Z",
        "2028-02-29T23:60:00Z",
    ] {
        assert!(!minute(s))
    }
    assert!(change_allowed(2, 2, false));
    assert!(!change_allowed(2, 1, false));
    assert!(!change_allowed(2, 3, true));
    assert!(change_allowed(0, 1, true));
}
