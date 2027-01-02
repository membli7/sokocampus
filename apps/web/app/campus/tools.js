export function dateInKenya(now = new Date()) {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Africa/Nairobi" }).format(now);
}
export function agenda(items) {
  return [...items].sort((a, b) => Number(a.done) - Number(b.done) || a.when.localeCompare(b.when));
}
export function calendar(item, now = new Date()) {
  const stamp = (d) => d.toISOString().replace(/[-:]/g, "").split(".")[0] + "Z";
  const { start, end } = span(item);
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
    "DTSTART:" + stamp(new Date(start)),
    ...(end > start ? ["DTEND:" + stamp(new Date(end))] : []),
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

// Missing or invalid lengths in old device data represent a single instant.
function span({ when, minutes }) {
  const start = Date.parse(when + "+03:00");
  const length = Number.isInteger(minutes) && minutes > 0 && minutes <= 1440 ? minutes : 0;
  return { start, end: start + length * 60000 };
}

// Include the start, exclude the end. Two reminders at the same instant also clash.
function overlaps(a, b) {
  return a.start === b.start || (a.start < b.end && b.start < a.end);
}

export function plannerConflict(tasks, entries, original) {
  const proposed = entries.filter((t) => !t.done).map(span);
  return tasks.find((task) => {
    if (task === original || task.done) return false;
    const current = span(task);
    return proposed.some((entry) => overlaps(current, entry));
  });
}

// Only compare the advertised start. Board events have no published duration.
// Return flags only, so the board never needs to render personal task details.
export function eventPlan(tasks, event) {
  if (event.cancelledAt) {
    return {
      linked: tasks.some((task) => !task.done && task.eventId === event.id),
      changed: false,
      conflict: false,
    };
  }
  const when = eventEAT(event.eventAt);
  const start = span({ when });
  let linked = false,
    changed = false,
    conflict = false;
  for (const task of tasks) {
    if (task.done) continue;
    if (task.eventId === event.id) {
      linked = true;
      if (task.when !== when) changed = true;
    } else if (overlaps(span(task), start)) {
      conflict = true;
    }
  }
  return { linked, changed, conflict };
}

export function pickupConflicts(tasks, pickup) {
  const window = { start: Date.parse(pickup.startsAt), end: Date.parse(pickup.endsAt) };
  if (!(window.start < window.end)) return [];
  return agenda(tasks.filter((task) => !task.done && overlaps(span(task), window)));
}

export function plannerTime(task) {
  const { start, end } = span(task);
  const first = task.when.replace("T", " · ");
  if (!(end > start)) return first;
  const last = eventEAT(new Date(end).toISOString());
  return (
    first +
    (task.when.slice(0, 10) === last.slice(0, 10)
      ? "–" + last.slice(11)
      : " to " + last.replace("T", " · "))
  );
}

export function pastDue(task, date) {
  return !task.done && span(task).end < Date.parse(date + "T00:00+03:00");
}
