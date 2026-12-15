import { AttemptLimiter } from "@soko/api";

beforeEach(() => {
  jest.useFakeTimers();
});
afterEach(() => {
  jest.useRealTimers();
});

test("idle keys expire without further traffic and share one timer", () => {
  const limiter = new AttemptLimiter();
  let accepted = 0;
  for (let i = 0; i < 12_000; i++) {
    if (limiter.allow(`login:fictional${i}`, 6)) accepted++;
  }
  expect(accepted).toBe(10_000);
  expect(limiter.size).toBe(10_000);
  expect(jest.getTimerCount()).toBe(1);
  jest.advanceTimersByTime(61_000);
  expect(limiter.size).toBe(0);
  expect(jest.getTimerCount()).toBe(0);
  expect(limiter.allow("login:new", 6)).toBe(true);
  limiter.close();
  expect(limiter.size).toBe(0);
  expect(jest.getTimerCount()).toBe(0);
});

test("capacity preserves live limits and denial does not extend expiry", () => {
  const limiter = new AttemptLimiter(2);
  expect(limiter.allow("login:idle", 1)).toBe(true);
  jest.advanceTimersByTime(20_000);
  expect(limiter.allow("login:active", 1)).toBe(true);
  expect(limiter.allow("login:new", 1)).toBe(false);
  jest.advanceTimersByTime(40_000);
  expect(limiter.size).toBe(1);
  expect(limiter.allow("login:new", 1)).toBe(true);
  expect(limiter.allow("login:active", 1)).toBe(false);
  jest.advanceTimersByTime(20_000);
  expect(limiter.allow("login:active", 1)).toBe(true);
  limiter.close();
});

test("refreshing an older key preserves only its in-window attempts", () => {
  const limiter = new AttemptLimiter(2);
  limiter.allow("a", 2);
  jest.advanceTimersByTime(10_000);
  limiter.allow("b", 1);
  jest.advanceTimersByTime(10_000);
  expect(limiter.allow("a", 2)).toBe(true);
  jest.advanceTimersByTime(39_999);
  expect(limiter.allow("a", 2)).toBe(false);
  jest.advanceTimersByTime(1);
  expect(limiter.allow("a", 2)).toBe(true);
  expect(limiter.allow("a", 2)).toBe(false);
  jest.advanceTimersByTime(10_000);
  expect(limiter.size).toBe(1);
  expect(limiter.allow("a", 2)).toBe(false);
  limiter.close();
});
