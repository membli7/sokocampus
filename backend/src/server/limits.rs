use std::{
    collections::{HashMap, VecDeque},
    time::{Duration, Instant},
};

const WINDOW: Duration = Duration::from_secs(60);
#[derive(Default)]
pub struct Limits {
    hits: HashMap<String, VecDeque<Instant>>,
    expiries: VecDeque<(Instant, String)>,
}
impl Limits {
    pub fn expire(&mut self, now: Instant) {
        while self
            .expiries
            .front()
            .is_some_and(|(then, _)| now.duration_since(*then) >= WINDOW)
        {
            let (_, key) = self.expiries.pop_front().unwrap();
            if let Some(times) = self.hits.get_mut(&key) {
                times.pop_front();
                if times.is_empty() {
                    self.hits.remove(&key);
                }
            }
        }
    }
    pub fn allow(&mut self, key: String, max: usize, now: Instant) -> bool {
        self.expire(now);
        if self.hits.len() >= 10000 && !self.hits.contains_key(&key) {
            return false;
        }
        let hits = self.hits.entry(key.clone()).or_default();
        if hits.len() >= max {
            return false;
        }
        hits.push_back(now);
        self.expiries.push_back((now, key));
        true
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn active_accounts_cannot_be_evicted() {
        let mut limits = Limits::default();
        let now = Instant::now();
        for i in 0..12000 {
            assert_eq!(limits.allow(i.to_string(), 1, now), i < 10000);
        }
        assert!(!limits.allow("0".into(), 1, now));
        limits.expire(now + WINDOW);
        assert!(limits.hits.is_empty() && limits.expiries.is_empty());
    }
    #[test]
    fn expire_individual_attempts() {
        let mut limits = Limits::default();
        let now = Instant::now();
        let mut check = |sec| limits.allow("login".into(), 2, now + Duration::from_secs(sec));
        assert!(check(0) && check(20));
        assert!(!check(59));
        assert!(check(60));
        assert!(!check(60));
        assert!(check(80));
    }
}
