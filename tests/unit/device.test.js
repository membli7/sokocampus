import { deviceKey, openCopy } from "../../apps/web/app/campus/device.js";
const scope = "a".repeat(64);
const user = { username: "learner", deviceScope: scope, roles: ["BUYER"], csrf: "fixture" };
const key = "soko.personal.v2." + scope;
const tasks = { tasks: [], cards: [{ question: "One?", answer: "Two" }] };
function memory() {
  const entries = new Map();
  return {
    getItem: (k) => entries.get(k) ?? null,
    setItem: (k, v) => entries.set(k, v),
    removeItem: (k) => entries.delete(k),
  };
}
test("only a confirmed guest uses the guest area and a signed-in copy needs an opaque scope", () => {
  expect(deviceKey(user)).toEqual({ area: "localStorage", key });
  expect(deviceKey({ roles: [], csrf: "guest" }).area).toBe("sessionStorage");
  for (const profile of [
    null,
    {},
    { ...user, deviceScope: undefined },
    { ...user, deviceScope: "learner" },
    { ...user, username: undefined },
    { ...user, csrf: null },
  ])
    expect(deviceKey(profile)).toBeNull();
});
test("stale tabs cannot overwrite, erase or resurrect another tab's changes", () => {
  const storage = memory();
  const one = openCopy(storage, key),
    two = openCopy(storage, key);
  expect(one.write(tasks)).toBe(true);
  expect(two.write(null)).toBe(false);
  expect(two.write({ ...tasks, cards: [] })).toBe(false);
  const loaded = openCopy(storage, key);
  expect(loaded.data).toEqual(tasks);
  expect(one.write(null)).toBe(true);
  expect(loaded.write(tasks)).toBe(false);
  expect(storage.getItem(key)).toBeNull();
});
test("unreadable items remain untouched and ownerless data is never adopted", () => {
  const storage = memory();
  storage.setItem("soko.personal.v1", JSON.stringify(tasks));
  expect(openCopy(storage, key).data).toBeNull();
  for (const raw of [
    "null",
    "{",
    JSON.stringify({ tasks: [{}], cards: [] }),
    JSON.stringify({ tasks: [], cards: [null] }),
  ]) {
    storage.setItem(key, raw);
    expect(() => openCopy(storage, key)).toThrow();
    expect(storage.getItem(key)).toBe(raw);
  }
});
