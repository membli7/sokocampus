"use client";
import { useState } from "react";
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
export function EventCheck({ task, apply }) {
  const [busy, setBusy] = useState(false);
  const [status, note] = useState("");
  const [proposal, propose] = useState("");
  async function check() {
    setBusy(true);
    propose("");
    note("");
    try {
      const { data, error } = await api.GET("/api/v1/board", {
        params: { query: { thread: task.eventId } },
        signal: AbortSignal.timeout(10000),
      });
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
      const when = eventEAT(root.eventAt);
      if (when === task.when) {
        note("Your time matches the board.");
        return;
      }
      propose(when);
      note("Board start time is " + when.replace("T", " at ") + " EAT.");
    } catch {
      note("Could not check the event. Check your connection and retry.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="eventCheck">
      <div className="hubRow">
        <button type="button" disabled={busy} onClick={check}>
          Check event
        </button>
        {proposal && (
          <Button
            type="button"
            onClick={() => {
              if (apply(proposal)) {
                note("Planner updated. Export again to update an external calendar.");
                propose("");
              }
            }}
          >
            Use board time
          </Button>
        )}
      </div>
      <output>{busy ? "Checking the board…" : status}</output>
    </div>
  );
}
