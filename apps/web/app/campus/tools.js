export function dateInKenya(now = new Date()) {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Africa/Nairobi" }).format(now);
}
export function agenda(items) {
  return [...items].sort((a, b) => Number(a.done) - Number(b.done) || a.when.localeCompare(b.when));
}
export function calendar(item, now = new Date()) {
  const stamp = (d) => d.toISOString().replace(/[-:]/g, "").split(".")[0] + "Z";
  const start = new Date(item.when + ":00+03:00");
  const escapeText = (s) =>
    s
      .replaceAll("\\", "\\\\")
      .replace(/\r\n?|\n/g, "\\n")
      .replace(/[,;]/g, "\\$&");
  const fold = (s) => {
    let line = "",
      size = 0;
    for (const c of s) {
      const n = new TextEncoder().encode(c).length;
      if (size + n > 75) {
        line += "\r\n ";
        size = 1;
      }
      line += c;
      size += n;
    }
    return line;
  };
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//SokoCampus//Planner//EN",
    "BEGIN:VEVENT",
    "UID:" + item.id + "@sokocampus",
    "DTSTAMP:" + stamp(now),
    "DTSTART:" + stamp(start),
    "DTEND:" + stamp(new Date(+start + 3600000)),
    "SUMMARY:" + escapeText(item.title),
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ]
    .map(fold)
    .join("\r\n");
}
export function gradeNeeded(earned, weight, target) {
  if (
    ![earned, weight, target].every((n) => Number.isFinite(n) && n >= 0 && n <= 100) ||
    weight === 100
  )
    return null;
  return Math.max(0, Math.ceil(((target * 100 - earned * weight) * 100) / (100 - weight)) / 100);
}
export function classTimes(when, weeks) {
  if (!Number.isInteger(weeks) || weeks < 1 || weeks > 16)
    throw new RangeError("Choose 1 to 16 weeks");
  const start = Date.parse(when + ":00Z");
  return Array.from({ length: weeks }, (_, i) =>
    new Date(start + i * 604800000).toISOString().slice(0, 16),
  );
}

// datetime-local represents the campus wall clock, even on a traveller's device.
export function eventUTC(local) {
  return new Date(local + ":00+03:00").toISOString().replace(".000Z", "Z");
}
export function eventEAT(utc) {
  return new Date(Date.parse(utc) + 3 * 3600000).toISOString().slice(0, 16);
}

// Planner entries only have start times. The end of a pickup window is exclusive.
export function startsDuringPickup(tasks, pickup) {
  const start = Date.parse(pickup.startsAt);
  const end = Date.parse(pickup.endsAt);
  return agenda(
    tasks.filter((task) => {
      const time = Date.parse(task.when + "+03:00");
      return !task.done && time >= start && time < end;
    }),
  );
}
