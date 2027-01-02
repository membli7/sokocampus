"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@soko/client";

export const topics = ["Study", "Events", "Gigs", "Exchange", "Lost & found"];

export const gigViews = {
  savedGigs: "All saved gigs",
  openGigs: "Open · not applied",
  appliedGigs: "Applied",
};

function usePrivateCounts(view, subject, parse) {
  const request = useRef(null);
  const [rows, setRows] = useState(null);
  const [busy, setBusy] = useState(false);
  const [status, note] = useState("");
  const hide = useCallback(() => {
    request.current?.abort();
    request.current = null;
    setBusy(false);
    setRows(null);
    note("");
  }, []);
  useEffect(() => {
    window.addEventListener("blur", hide);
    window.addEventListener("pagehide", hide);
    document.addEventListener("visibilitychange", hide);
    return () => {
      request.current?.abort();
      window.removeEventListener("blur", hide);
      window.removeEventListener("pagehide", hide);
      document.removeEventListener("visibilitychange", hide);
    };
  }, [hide]);

  async function check() {
    if (request.current || document.hidden) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setRows(null);
    note("Checking " + subject + "…");
    try {
      const { data, error } = await api.GET("/api/v1/board", {
        params: { query: { view } },
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]),
      });
      if (controller.signal.aborted || document.hidden) return;
      if (error?.code === "BOARD_VERIFICATION_REQUIRED") {
        note("These counts require verified campus membership.");
        return;
      }
      if (["SIGN_IN", "DENIED"].includes(error?.code)) {
        note("Sign in with an eligible campus account to check " + subject + ".");
        return;
      }
      const message = parse(data?.items);
      setRows(data.items);
      note(message);
    } catch {
      if (!controller.signal.aborted)
        note("Could not check " + subject + ". Check your connection and try again.");
    } finally {
      if (request.current === controller) {
        request.current = null;
        setBusy(false);
      }
    }
  }

  return { rows, busy, status, toggle: busy || rows ? hide : check };
}

function unreadMessage(items) {
  if (
    !Array.isArray(items) ||
    items.length > topics.length ||
    items.some(
      ({ topic, unreadCount }) =>
        !topics.includes(topic) || !Number.isSafeInteger(unreadCount) || unreadCount < 1,
    ) ||
    new Set(items.map((row) => row.topic)).size !== items.length
  )
    throw Error();
  const total = items.reduce((sum, row) => sum + row.unreadCount, 0);

  return total
    ? total +
        " unread " +
        (total === 1 ? "post" : "posts") +
        " across replies, mentions and event changes."
    : "No unread posts. You’re caught up.";
}

export function Unread({ openTopic }) {
  const { rows, busy, status, toggle } = usePrivateCounts(
    "activityTopics",
    "unread posts",
    unreadMessage,
  );
  return (
    <fieldset className="unreadSummary" aria-label="Campus board updates">
      <div className="hubRow">
        <strong>Campus board updates</strong>
        <button type="button" aria-expanded={Boolean(rows)} onClick={toggle}>
          {busy ? "Cancel unread check" : rows ? "Hide unread counts" : "Check unread posts"}
        </button>
      </div>
      <output>{status}</output>
      {rows?.length > 0 && (
        <div className="unreadLinks">
          {rows.map(({ topic, unreadCount }) => (
            <button key={topic} type="button" onClick={() => openTopic(topic)}>
              {topic} · {unreadCount} unread
            </button>
          ))}
        </div>
      )}
    </fieldset>
  );
}

function gigMessage(items) {
  if (!Array.isArray(items) || items.length !== 1) throw Error();
  const { savedCount, openCount, appliedCount } = items[0];
  if (
    Object.keys(items[0]).length !== 3 ||
    [savedCount, openCount, appliedCount].some((n) => !Number.isSafeInteger(n) || n < 0) ||
    openCount + appliedCount > savedCount
  )
    throw Error();
  if (!savedCount) return "Save another student’s gig on the campus board to track it here.";
  const closed = savedCount - openCount - appliedCount;
  return (
    savedCount +
    " saved · " +
    openCount +
    " open to apply · " +
    appliedCount +
    " marked as applied" +
    (closed ? " · " + closed + " closed without a mark" : "") +
    ". Only you can see your marks."
  );
}

export function GigSummary({ openTracker }) {
  const { rows, busy, status, toggle } = usePrivateCounts("gigSummary", "saved gigs", gigMessage);
  const counts = rows?.[0];
  return (
    <fieldset className="unreadSummary" aria-label="My opportunities">
      <div className="hubRow">
        <strong>My opportunities</strong>
        <button type="button" aria-expanded={Boolean(rows)} onClick={toggle}>
          {busy ? "Cancel gig check" : rows ? "Hide gig counts" : "Check saved gigs"}
        </button>
      </div>
      <output>{status}</output>
      {counts?.savedCount > 0 && (
        <div className="unreadLinks">
          {counts.openCount > 0 && (
            <button type="button" onClick={() => openTracker("openGigs")}>
              {gigViews.openGigs}
            </button>
          )}
          {counts.appliedCount > 0 && (
            <button type="button" onClick={() => openTracker("appliedGigs")}>
              {gigViews.appliedGigs}
            </button>
          )}
          <button type="button" onClick={() => openTracker("savedGigs")}>
            {gigViews.savedGigs}
          </button>
        </div>
      )}
    </fieldset>
  );
}
