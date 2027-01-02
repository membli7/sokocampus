import {
  eventPlan,
  pickupConflicts,
  plannerTime,
  plannerConflict,
  pastDue,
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
    minutes: 60,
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
  expect(pickupConflicts(tasks, pickup)).toEqual([tasks[2], tasks[0]]);
  expect(tasks).toEqual(original);
});

test("overnight plans use the end date for exports, overdue labels and earlier pickup starts", () => {
  const night = { id: "lab", title: "Lab", when: "2026-12-31T23:30", minutes: 90 };
  const pickup = { startsAt: "2026-12-31T21:00:00Z", endsAt: "2026-12-31T21:30:00Z" };
  expect(plannerTime(night)).toBe("2026-12-31 · 23:30 to 2027-01-01 · 01:00");
  expect(pastDue(night, "2027-01-01")).toBe(false);
  expect(pastDue(night, "2027-01-02")).toBe(true);
  expect(calendar(night)).toContain("DTSTART:20261231T203000Z\r\nDTEND:20261231T220000Z");
  expect(
    pickupConflicts([night, { ...night, minutes: 30 }, { ...night, done: true }], pickup),
  ).toEqual([night]);
  expect(pickupConflicts([night], { ...pickup, endsAt: pickup.startsAt })).toEqual([]);
});

test("a weekly series checks every date, ignores itself on edit and allows adjacent classes", () => {
  const [first, second] = classTimes("2026-12-28T08:00", 2).map((when) => ({ when, minutes: 90 }));
  const reminder = { when: "2027-01-04T09:29" };
  expect(plannerConflict([reminder], [first, second])).toBe(reminder);
  expect(plannerConflict([first, second], [reminder])).toBe(second);
  expect(plannerConflict([reminder], [{ ...reminder }])).toBe(reminder);
  expect(plannerConflict([second], [{ ...second, minutes: 120 }], second)).toBeUndefined();
  expect(plannerConflict([second], [{ when: "2027-01-04T09:30", minutes: 30 }])).toBeUndefined();
  expect(plannerConflict([{ ...second, done: true }], [reminder])).toBeUndefined();
  expect(plannerConflict([second], [{ ...reminder, done: true }])).toBeUndefined();
});

test("old entries and invalid durations do not create an hour-long booking", () => {
  for (const minutes of [undefined, 0, -2, 1.5, "10", 1441]) {
    const entry = { id: "task", title: "Essay", when: "2027-01-04T10:00", minutes };
    expect(calendar(entry)).not.toContain("DTEND:");
    expect(plannerConflict([entry], [{ when: "2027-01-04T10:01" }])).toBeUndefined();
  }
  expect(plannerTime({ when: "2027-01-04T10:00", minutes: 1440 })).toContain("2027-01-05 · 10:00");
});

test("board starts compare privately across midnight, excluding completed work and class ends", () => {
  const event = { id: "event", eventAt: "2030-01-03T21:30:00Z" };
  const task = { when: "2030-01-03T23:30", title: "Private", minutes: 60 };
  const clear = { linked: false, changed: false, conflict: false };
  expect(eventPlan([task, { ...task, minutes: 90, done: true }], event)).toEqual(clear);
  expect(eventPlan([{ ...task, minutes: 61 }], event)).toEqual({ ...clear, conflict: true });
  expect(eventPlan([{ when: "2030-01-04T00:30" }], event)).toEqual({ ...clear, conflict: true });
});
test("linked sessions never clash with themselves and a move still checks unrelated work", () => {
  const event = { id: "event", eventAt: "2030-01-03T08:00:00Z" };
  const copy = { eventId: event.id, when: "2030-01-03T11:00", minutes: 90 };
  expect(eventPlan([copy], event)).toEqual({ linked: true, changed: false, conflict: false });
  const moved = { ...event, eventAt: "2030-01-03T08:30:00Z" };
  expect(eventPlan([copy], moved)).toEqual({ linked: true, changed: true, conflict: false });
  expect(eventPlan([copy, { ...copy, eventId: "other" }], moved)).toEqual({
    linked: true,
    changed: true,
    conflict: true,
  });
});

test("cancelled board events identify the local copy without suggesting a new clash", () => {
  const event = {
    id: "group",
    eventAt: "2030-01-03T09:00:00Z",
    cancelledAt: "2029-12-15T08:00:00Z",
  };
  const copy = { eventId: "group", when: "2030-01-03T13:00", title: "My private label" };
  const other = { when: "2030-01-03T12:00", title: "Personal appointment" };
  expect(eventPlan([copy, other], event)).toEqual({
    linked: true,
    changed: false,
    conflict: false,
  });
  expect(eventPlan([{ ...copy, done: true }, other], event)).toEqual({
    linked: false,
    changed: false,
    conflict: false,
  });
});
