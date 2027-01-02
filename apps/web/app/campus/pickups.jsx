"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@soko/client";
import { pickupConflicts, plannerTime } from "./tools";

const format = new Intl.DateTimeFormat("en-KE", {
  timeZone: "Africa/Nairobi",
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
const labels = {
  PAID: "Awaiting packing",
  PACKING: "Packing",
  READY: "Ready for pickup",
  PAUSED: "Pickup paused while staff check stock",
};

function validPickup(p) {
  if (
    !p ||
    !Object.hasOwn(labels, p.state) ||
    typeof p.arrived !== "boolean" ||
    !(Date.parse(p.startsAt) < Date.parse(p.endsAt))
  )
    return false;
  // A previous API can still serve the original schedule during rollback.
  if (p.windowEnded === undefined && p.waitMinutes === undefined) return true;
  if (typeof p.windowEnded !== "boolean") return false;
  return p.arrived
    ? Number.isSafeInteger(p.waitMinutes) && p.waitMinutes >= 0
    : !p.windowEnded && p.waitMinutes === null;
}

function WaitStatus({ pickup }) {
  if (!pickup.arrived || pickup.waitMinutes === undefined) return null;
  return (
    <>
      <p>
        {pickup.waitMinutes === 0
          ? "Less than a minute since check-in"
          : `${pickup.waitMinutes} min since check-in`}
      </p>
      {pickup.windowEnded && (
        <div className="pickupOverlap">
          <strong>Pickup window ended</strong>
          <p>Your check-in still counts. Ask shop staff for an update.</p>
        </div>
      )}
    </>
  );
}

export function Pickups({ tasks }) {
  const [schedule, setSchedule] = useState(null);
  const [busy, wait] = useState(false);
  const [status, note] = useState("");
  const active = useRef(null);
  const button = useRef(null);
  const hide = useCallback(() => {
    active.current?.abort();
    active.current = null;
    setSchedule(null);
    wait(false);
    note("");
  }, []);

  useEffect(() => {
    window.addEventListener("pagehide", hide);
    window.addEventListener("blur", hide);
    document.addEventListener("visibilitychange", hide);
    return () => {
      active.current?.abort();
      window.removeEventListener("pagehide", hide);
      window.removeEventListener("blur", hide);
      document.removeEventListener("visibilitychange", hide);
    };
  }, [hide]);

  useEffect(() => {
    if (!schedule) return;
    const timer = setTimeout(hide, 120000);
    return () => clearTimeout(timer);
  }, [schedule, hide]);

  async function check() {
    if (active.current || document.hidden) return;
    const request = new AbortController();
    active.current = request;
    wait(true);
    setSchedule(null);
    note("Checking pickup times…");
    try {
      const { data, response } = await api.GET("/api/v1/pickups", {
        signal: AbortSignal.any([request.signal, AbortSignal.timeout(10000)]),
      });
      if (request.signal.aborted || document.hidden) return;
      if ([401, 403].includes(response.status)) {
        note("Sign in with a buyer account to check pickups.");
        return;
      }
      if (
        !Array.isArray(data?.items) ||
        data.items.length > 20 ||
        typeof data.more !== "boolean" ||
        !data.items.every(validPickup)
      )
        throw Error();
      setSchedule(data);
      note(
        data.items.length
          ? data.items.some((p) => p.windowEnded)
            ? "Still checked in after your pickup window · EAT"
            : "Current and upcoming paid pickups · EAT"
          : "No current or upcoming paid pickups.",
      );
    } catch {
      if (!request.signal.aborted) note("Could not check pickups. Try again.");
    } finally {
      if (active.current === request) {
        active.current = null;
        wait(false);
      }
    }
  }

  return (
    <section className="plannerPickups" aria-label="Market pickups">
      <div className="hubRow">
        <strong>Market pickups</strong>
        <button
          ref={button}
          type="button"
          aria-expanded={Boolean(schedule)}
          onClick={busy ? hide : check}
        >
          {busy ? "Cancel check" : schedule ? "Refresh pickups" : "Check my pickups"}
        </button>
      </div>
      <small>Check for timetable clashes. Your plans stay on this device.</small>
      <output>{status}</output>
      {schedule && (
        <>
          {schedule.items.map((p, index) => {
            const matches = p.windowEnded ? [] : pickupConflicts(tasks, p);
            return (
              <article key={[p.startsAt, p.endsAt, index].join("-")}>
                <strong>{format.formatRange(new Date(p.startsAt), new Date(p.endsAt))}</strong>
                <p>
                  {labels[p.state]}
                  {p.arrived && " · Arrival recorded"}
                </p>
                <WaitStatus pickup={p} />
                {matches.length > 0 && (
                  <div className="pickupOverlap">
                    <strong>Overlaps pickup</strong>
                    {matches.map((t) => (
                      <p key={t.id}>
                        {plannerTime(t)} · {t.title}
                      </p>
                    ))}
                  </div>
                )}
              </article>
            );
          })}
          {schedule.more && <p>Showing the first 20 pickups. See My orders for the rest.</p>}
          <small>
            Refresh for current times. Pickup details hide after two minutes or when you switch tabs
            or windows.
          </small>
          <div className="hubRow">
            <a href="/?view=My%20orders">My orders</a>
            <button
              type="button"
              onClick={() => {
                hide();
                button.current?.focus();
              }}
            >
              Hide pickups
            </button>
          </div>
        </>
      )}
    </section>
  );
}
