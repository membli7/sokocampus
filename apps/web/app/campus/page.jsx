"use client";
import { useEffect, useState } from "react";
import { api } from "@soko/client";
import { Header, Button } from "@soko/ui";
import { classTimes, agenda, calendar, dateInKenya } from "./tools";
import { SavedCards } from "./saved-cards";
import { Pickups } from "./pickups";
import { Study } from "./study";
import { Board } from "./board";
import { EventCheck } from "./event-controls";
import "./hub.css";
const sections = { planner: "My planner", board: "Campus board", study: "Study room" };
const storage = "soko.personal.v1";
const blank = { tasks: [], cards: [] };
function download(item) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([calendar(item)], { type: "text/calendar" }));
  link.download = "soko-event.ics";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 2000);
}
function Focus() {
  const [end, setEnd] = useState(0),
    [left, tick] = useState(1500);
  useEffect(() => {
    if (!end) return;
    function update() {
      const n = Math.max(0, Math.ceil((end - Date.now()) / 1000));
      tick(n);
      if (!n) setEnd(0);
    }
    const timer = setInterval(update, 250);
    return () => clearInterval(timer);
  }, [end]);
  return (
    <section className="session">
      <h2>Focus session</h2>
      <div className="clock">
        {String(Math.floor(left / 60)).padStart(2, "0")}:{String(left % 60).padStart(2, "0")}
      </div>
      <output>{left ? "25 minutes for one task." : "Session complete. Take a break."}</output>
      <div className="hubRow">
        <Button disabled={!left} onClick={() => setEnd(end ? 0 : Date.now() + left * 1000)}>
          {end ? "Pause" : left === 1500 ? "Start focus" : "Resume"}
        </Button>
        <button
          type="button"
          onClick={() => {
            setEnd(0);
            tick(1500);
          }}
        >
          Reset
        </button>
      </div>
    </section>
  );
}
export default function Hub() {
  const [user, setUser] = useState(null),
    [discussion, setDiscussion] = useState(null),
    [tab, open] = useState("planner"),
    [data, set] = useState(blank),
    [source, setSource] = useState(null),
    [plannedTime, setPlannedTime] = useState(""),
    [title, edit] = useState(""),
    [date, today] = useState(""),
    [error, warn] = useState(""),
    [keep, remember] = useState(false);
  useEffect(() => {
    const change = () => {
      const key = location.hash.slice(1);
      if (key !== "board") setDiscussion(null);
      open(Object.hasOwn(sections, key) ? key : "planner");
    };
    change();
    window.addEventListener("hashchange", change);
    today(dateInKenya());
    setPlannedTime(dateInKenya() + "T09:00");
    try {
      const stored = localStorage.getItem(storage);
      if (stored) {
        const d = JSON.parse(stored);
        if (!Array.isArray(d.tasks) || !Array.isArray(d.cards)) throw Error();
        set(d);
        remember(true);
      }
    } catch {
      warn("Device storage unavailable. Work will stay in this tab.");
    }
    let active = true;
    api
      .GET("/api/v1/identity", { signal: AbortSignal.timeout(10000) })
      .then(({ data }) => {
        if (active) setUser(data);
      })
      .catch(() => {
        if (active) warn("Account service unavailable. Planner and study tools still work.");
      });
    return () => {
      active = false;
      window.removeEventListener("hashchange", change);
    };
  }, []);
  function save(changes, store = keep) {
    const updated = { ...data, ...changes };
    try {
      if (store) localStorage.setItem(storage, JSON.stringify(updated));
      else if (keep) localStorage.removeItem(storage);
    } catch {
      warn("Could not update device storage. Check storage permissions or free space.");
      return false;
    }
    remember(store);
    set(updated);
    warn("");
    return true;
  }
  const { tasks, cards } = data;
  const upcoming = agenda(tasks).find((t) => !t.done);
  return (
    <>
      <Header
        links={[
          "Campus market",
          ...(user?.roles?.some((x) => ["STAFF", "TREASURER"].includes(x))
            ? ["Shop overview"]
            : []),
        ]}
        current="Student hub"
        account={<a href="/#account">{user?.username ? "Account" : "Sign in"}</a>}
      />
      <main className="wrap hub">
        <div className="hero">
          <div>
            <strong>
              {date &&
                new Date(date + "T12:00:00Z").toLocaleDateString("en-KE", {
                  weekday: "long",
                  month: "long",
                  day: "numeric",
                  timeZone: "Africa/Nairobi",
                })}
            </strong>
            <h1>Student hub</h1>
            <p>
              {upcoming
                ? "Up next · " + upcoming.title
                : "Plan your week, find classmates and study together."}
            </p>
          </div>
        </div>
        <div className="tabs">
          {Object.entries(sections).map(([key, label]) => (
            <a key={key} href={"#" + key} aria-current={tab === key ? "page" : undefined}>
              {label}
            </a>
          ))}
        </div>
        {error && <p role="alert">{error}</p>}
        <div className="hubGrid">
          <div>
            {tab === "board" ? (
              <Board
                key={user?.username}
                initialThread={discussion}
                user={user}
                onPlan={(v, time, id) => {
                  setSource(id ? { id, time } : null);
                  setPlannedTime(time || dateInKenya() + "T09:00");
                  edit(v);
                  location.hash = "planner";
                }}
              />
            ) : tab === "study" ? (
              <>
                {user?.roles?.includes("BUYER") && (
                  <SavedCards
                    key={user.username}
                    discuss={(id) => {
                      setDiscussion(id);
                      location.hash = "board";
                    }}
                  />
                )}
                <Study cards={cards} save={(cards) => save({ cards })} />
              </>
            ) : (
              <section>
                <div className="hubRow">
                  <h2>My planner</h2>
                  <small>
                    {tasks.filter((t) => t.done).length} of {tasks.length} done
                  </small>
                </div>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const { when, weeks } = e.currentTarget.elements;
                    const times = classTimes(when.value, Number(weeks.value));
                    if (
                      times.some((time) => tasks.some((t) => !t.done && t.when === time)) &&
                      !confirm("This overlaps an existing start time. Add anyway?")
                    )
                      return;
                    if (
                      title.trim() &&
                      save({
                        tasks: [
                          ...tasks,
                          ...times.map((time) => ({
                            id: crypto.randomUUID(),
                            ...(source && times.length === 1 && time === source.time
                              ? { eventId: source.id }
                              : {}),
                            when: time,
                            title: title.trim(),
                            done: false,
                          })),
                        ],
                      })
                    ) {
                      edit("");
                      setSource(null);
                      setPlannedTime(dateInKenya() + "T09:00");
                      weeks.value = "1";
                    }
                  }}
                >
                  <label>
                    Class, event or deadline
                    <input
                      placeholder="e.g. Submit database assignment"
                      value={title}
                      onChange={(e) => edit(e.target.value)}
                      maxLength={100}
                      required
                    />
                  </label>
                  <div className="hubRow">
                    <label>
                      Date and time (EAT)
                      <input
                        name="when"
                        required
                        type="datetime-local"
                        min="2000-01-01T00:00"
                        max="2100-12-31T23:59"
                        value={plannedTime ?? ""}
                        onChange={(e) => setPlannedTime(e.target.value)}
                      />
                    </label>
                    <label>
                      Repeat
                      <select name="weeks">
                        {Array.from({ length: 16 }, (_, i) => (
                          <option key={String(i + 1)} value={i + 1}>
                            {i === 0 ? "Once" : i + 1 + " weeks"}
                          </option>
                        ))}
                      </select>
                    </label>
                    <Button disabled={!title.trim()}>Add to planner</Button>
                  </div>
                  {source && (
                    <small>
                      Keep the original time and choose Once to check this event later. Other
                      entries stay independent.
                    </small>
                  )}
                </form>
                {user?.roles?.includes("BUYER") && <Pickups key={user.username} tasks={tasks} />}
                {!tasks.length && (
                  <p>
                    Add your first class or save a post from the <a href="#board">campus board</a>.
                  </p>
                )}
                {agenda(tasks).map((t) => (
                  <article key={t.id}>
                    <label className="check">
                      <input
                        type="checkbox"
                        checked={t.done}
                        onChange={() =>
                          save({ tasks: tasks.map((x) => (x === t ? { ...x, done: !x.done } : x)) })
                        }
                      />
                      {t.done ? <s>{t.title}</s> : t.title}
                    </label>
                    <div className="hubRow">
                      <small>
                        {!t.done && t.when.slice(0, 10) < date ? "Past due · " : ""}
                        {t.when.replace("T", " · ")} EAT
                      </small>
                      <button type="button" onClick={() => download(t)}>
                        Calendar (.ics)
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (confirm("Delete this item?"))
                            save({ tasks: tasks.filter((x) => x !== t) });
                        }}
                      >
                        Delete
                      </button>
                    </div>
                    {t.eventId && (
                      <EventCheck
                        task={t}
                        apply={(when) => {
                          if (
                            tasks.some((x) => x !== t && !x.done && x.when === when) &&
                            !confirm("This overlaps another start time. Update anyway?")
                          )
                            return false;
                          return save({ tasks: tasks.map((x) => (x === t ? { ...x, when } : x)) });
                        }}
                      />
                    )}
                  </article>
                ))}
              </section>
            )}
          </div>
          <aside>
            <Focus />
            <section>
              <h2>On this device</h2>
              <p>
                Plans and personal cards stay in this tab unless you save them. Anyone using this
                browser profile can read saved items, even after sign-out.
              </p>
              <label className="check">
                <input
                  type="checkbox"
                  checked={keep}
                  onChange={(e) => {
                    if (
                      e.target.checked ||
                      confirm(
                        "Erase saved plans and cards from this browser? This tab keeps a copy until closed.",
                      )
                    )
                      save({}, e.target.checked);
                  }}
                />
                Save on this device
              </label>
            </section>
            <a href="/" className="marketGo">
              Shop the campus market →
            </a>
          </aside>
        </div>
      </main>
    </>
  );
}
