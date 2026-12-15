const windowMs = 60_000;

export class AttemptLimiter {
  // Reinsert on acceptance so the oldest inactive key always comes first.
  private readonly attempts = new Map<string, number[]>();
  private timer?: NodeJS.Timeout;

  constructor(private readonly capacity = 10_000) {}

  get size() {
    return this.attempts.size;
  }

  allow(key: string, limit: number) {
    const now = performance.now();
    this.expire(now);
    const previous = this.attempts.get(key);
    // Never evict an active account limit to make space.
    if (!previous && this.size >= this.capacity) return false;
    const recent = (previous ?? []).filter((time) => time > now - windowMs);
    if (recent.length >= limit) return false;
    this.attempts.delete(key);
    this.attempts.set(key, [...recent, now]);
    if (!this.timer) this.schedule(windowMs);
    return true;
  }

  private expire(now: number) {
    for (const [key, times] of this.attempts) {
      const remaining = (times.at(-1) ?? 0) + windowMs - now;
      if (remaining > 0) return remaining;
      this.attempts.delete(key);
    }
    return 0;
  }

  // A single timer removes idle keys even when requests stop.
  private schedule(delay: number) {
    this.timer = setTimeout(() => {
      this.timer = undefined;
      const remaining = this.expire(performance.now());
      if (remaining > 0) this.schedule(remaining);
    }, Math.ceil(delay));
    this.timer.unref();
  }

  close() {
    clearTimeout(this.timer);
    this.timer = undefined;
    this.attempts.clear();
  }
}
