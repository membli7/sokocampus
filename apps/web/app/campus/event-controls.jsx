"use client";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { api } from "@soko/client";
import { Button } from "@soko/ui";
import { eventEAT, eventUTC } from "./tools";

export function EventControls({ post, busy, send }) {
  const original = eventEAT(post.eventAt);
  const [value, edit] = useState(original);
  const eventRevision = post.eventRevision;
  if (
    !Number.isInteger(eventRevision) ||
    post.cancelledAt ||
    Date.parse(post.eventAt) <= Date.now()
  )
    return null;
  return (
    <details className="eventControls">
      <summary>Manage event</summary>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (value && value !== original)
            send("reschedule", post.id, { eventRevision, eventAt: eventUTC(value) });
        }}
      >
        <label>
          New start time (EAT)
          <input
            type="datetime-local"
            value={value}
            onChange={(e) => edit(e.target.value)}
            disabled={busy}
            required
            min="2000-01-01T00:00"
            max="2100-12-31T23:59"
          />
        </label>
        <small>People can check for changes in their planner. No notifications are sent.</small>
        <div className="hubRow">
          <Button disabled={busy || !value || value === original}>Update time</Button>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              if (
                confirm(
                  "Cancel this event permanently? The board and saved posts will show it as cancelled.",
                )
              )
                send("cancelEvent", post.id, { eventRevision });
            }}
          >
            Cancel event
          </button>
        </div>
      </form>
    </details>
  );
}

// The local planner can be used on a shared device. Only contact the board
// on explicit request and rely on the current session for visibility.
export function EventCheck({ task, apply, focusOnOpen }) {
  const [busy, setBusy] = useState(false);
  const [status, note] = useState("");
  const [proposal, propose] = useState(null);
  const checkButton = useRef(null);
  const current = useRef(null);
  // Planner edits may commit during the network round trip. Never write from
  // an old snapshot or after the entry has left the screen.
  useLayoutEffect(() => {
    current.current = { task, apply };
    return () => {
      current.current = null;
    };
  }, [task, apply]);
  useEffect(() => {
    if (focusOnOpen) {
      checkButton.current.focus({ preventScroll: true });
      checkButton.current.scrollIntoView({ block: "center" });
    }
  }, [focusOnOpen]);
  async function check(expected = null) {
    if (busy) return;
    if (expected) checkButton.current.focus();
    setBusy(true);
    propose(null);
    note("");
    try {
      const { data, error } = await api.GET("/api/v1/board", {
        params: { query: { thread: task.eventId } },
        signal: AbortSignal.timeout(10000),
      });
      if (!current.current) return;
      if (current.current.task !== task) {
        note("Your planner entry changed. Check the event again.");
        return;
      }
      if (!data) {
        if (["SIGN_IN", "DENIED", "BOARD_VERIFICATION_REQUIRED"].includes(error?.code)) {
          note("Sign in with an eligible campus account to check this event.");
          return;
        }
        throw Error();
      }
      const root = data.items.find((row) => row.id === task.eventId && !row.parentId);
      if (!root?.eventAt) {
        note(
          "Event unavailable. The organiser may have withdrawn it or your access may have changed.",
        );
        return;
      }
      if (root.cancelledAt) {
        note("The organiser cancelled this event. Your planner copy is unchanged.");
        return;
      }
      const revision = root.eventRevision;
      if (!Number.isInteger(revision) || revision < 0) throw Error();
      const when = eventEAT(root.eventAt);
      if (when === task.when) {
        note("Your time matches the board.");
        return;
      }
      const time = when.replace("T", " at ") + " EAT.";
      if (expected && expected.when === when && expected.revision === revision) {
        if (current.current.apply(when)) {
          note("Planner updated. Export again to update an external calendar.");
          return;
        }
      }
      propose({ when, revision });
      const changed = expected && (expected.when !== when || expected.revision !== revision);
      note(
        changed
          ? "The event changed again. Review the latest start at " + time
          : "Board start time is " + time,
      );
    } catch {
      note("Could not check the event. Check your connection and retry.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="eventCheck">
      <div className="hubRow">
        <button ref={checkButton} type="button" aria-disabled={busy} onClick={() => check()}>
          Check event
        </button>
        {proposal && (
          <Button type="button" onClick={() => check(proposal)}>
            Use board time
          </Button>
        )}
      </div>
      <output>{busy ? "Checking the board…" : status}</output>
    </div>
  );
}
