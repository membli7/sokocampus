"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@soko/client";

export const topics = ["Study", "Events", "Gigs", "Exchange", "Lost & found"];

export function Unread({ openTopic }) {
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
    note("Checking unread posts…");
    try {
      const { data, error } = await api.GET("/api/v1/board", {
        params: { query: { view: "activityTopics" } },
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]),
      });
      if (controller.signal.aborted || document.hidden) return;
      if (error?.code === "BOARD_VERIFICATION_REQUIRED") {
        note("Unread posts require verified campus membership.");
        return;
      }
      if (["SIGN_IN", "DENIED"].includes(error?.code)) {
        note("Sign in with an eligible campus account to check unread posts.");
        return;
      }
      const items = data?.items;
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
      setRows(items);
      note(
        total
          ? total +
              " unread " +
              (total === 1 ? "post" : "posts") +
              " across replies, mentions and event changes."
          : "No unread posts. You’re caught up.",
      );
    } catch {
      if (!controller.signal.aborted)
        note("Could not check unread posts. Check your connection and try again.");
    } finally {
      if (request.current === controller) {
        request.current = null;
        setBusy(false);
      }
    }
  }

  return (
    <fieldset className="unreadSummary" aria-label="Campus board updates">
      <div className="hubRow">
        <strong>Campus board updates</strong>
        <button type="button" aria-expanded={Boolean(rows)} onClick={busy || rows ? hide : check}>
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
