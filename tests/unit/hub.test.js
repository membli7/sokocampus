import {
  startsDuringPickup,
  classTimes,
  eventEAT,
  eventUTC,
  agenda,
  calendar,
  dateInKenya,
  gradeNeeded,
} from "../../apps/web/app/campus/tools.js";
test("midnight in Nairobi starts a new academic day", () => {
  expect(dateInKenya(new Date("2026-12-31T21:00:00Z"))).toBe("2027-01-01");
});
test("unfinished work sorts first without mutating saved order", () => {
  const items = [
    { done: true, when: "01" },
    { done: false, when: "03" },
    { done: false, when: "02" },
  ];
  expect(agenda(items)).toEqual([items[2], items[1], items[0]]);
  expect(items[0].done).toBe(true);
});
test("calendar converts EAT, folds UTF-8 and escapes new properties", () => {
  const ics = calendar({
    id: "abc",
    when: "2027-01-04T09:30",
    title: "Study, Maths;\r\nATTENDEE:test" + "📚".repeat(60),
  });
  expect(ics).toContain("DTSTART:20270104T063000Z");
  expect(ics).toContain("DTEND:20270104T073000Z");
  expect(ics).toContain("Study\\, Maths\\;\\nATTENDEE");
  for (const line of ics.split("\r\n")) expect(Buffer.byteLength(line)).toBeLessThanOrEqual(75);
});
test("grade targets handle rounding and unreachable goals", () => {
  expect(gradeNeeded(70, 40, 80)).toBe(86.67);
  expect(gradeNeeded(100, 80, 60)).toBe(0);
  expect(gradeNeeded(20, 90, 90)).toBeGreaterThan(100);
  expect(gradeNeeded(70, 100, 70)).toBeNull();
});
test("weekly classes keep their local hour across a new year", () => {
  expect(classTimes("2026-12-28T08:00", 2)).toEqual(["2026-12-28T08:00", "2027-01-04T08:00"]);
  expect(() => classTimes("2026-12-28T08:00", 17)).toThrow(RangeError);
});
test("a scheduled activity crosses the UTC date boundary without changing its campus date", () => {
  const local = "2028-03-01T01:30";
  expect(eventUTC(local)).toBe("2028-02-29T22:30:00Z");
  expect(eventEAT(eventUTC(local))).toBe(local);
  expect(calendar({ id: "study", title: "Group", when: eventEAT(eventUTC(local)) })).toContain(
    "DTSTART:20280229T223000Z",
  );
});

test("pickup checks compare unfinished EAT starts across midnight and exclude the end", () => {
  const pickup = { startsAt: "2026-12-31T20:45:00Z", endsAt: "2026-12-31T21:15:00Z" };
  const tasks = [
    { when: "2027-01-01T00:14" },
    { when: "2027-01-01T00:15" },
    { when: "2026-12-31T23:45" },
    { when: "2026-12-31T23:44" },
    { when: "2027-01-01T00:05", done: true },
  ];
  const original = structuredClone(tasks);
  expect(startsDuringPickup(tasks, pickup)).toEqual([tasks[2], tasks[0]]);
  expect(tasks).toEqual(original);
});
