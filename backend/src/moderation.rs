//! Student board policy. Reports are evidence for review, never a vote to hide content.
pub fn transition(state: &str, action: &str, pending: bool) -> Option<&'static str> {
    match (state, action) {
        ("VISIBLE" | "FLAGGED" | "HIDDEN" | "APPEALED" | "UPHELD", "withdraw") => Some("REMOVED"),
        ("VISIBLE" | "FLAGGED", "remove") if pending => Some("HIDDEN"),
        ("VISIBLE" | "FLAGGED", "restore") if pending => Some("VISIBLE"),
        ("HIDDEN", "appeal") => Some("APPEALED"),
        ("APPEALED", "reinstate") => Some("VISIBLE"),
        ("APPEALED", "uphold") => Some("UPHELD"),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::transition;

    #[test]
    fn no_automatic_removal_or_resurrection() {
        assert_eq!(transition("VISIBLE", "report", true), None);
        assert_eq!(transition("VISIBLE", "remove", false), None);
        assert_eq!(transition("FLAGGED", "restore", true), Some("VISIBLE"));
        assert_eq!(transition("HIDDEN", "appeal", false), Some("APPEALED"));
        assert_eq!(transition("APPEALED", "appeal", false), None);
        assert_eq!(transition("UPHELD", "appeal", false), None);
        assert_eq!(transition("REMOVED", "reinstate", true), None);
    }
}
