"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@soko/client";
import { Button, Wordmark } from "@soko/ui";

// A single endpoint per document prevents a tab from receiving its own notice.
// No account identifier, credential or session value leaves this document.
const key = "soko.session.changed";
let channel;
function notices() {
  try {
    channel ??= new BroadcastChannel(key);
    return channel;
  } catch {
    return null;
  }
}

export function notifySessionChange() {
  try {
    const bus = notices();
    if (bus) {
      bus.postMessage("changed");
      return;
    }
    localStorage.setItem(key, "changed");
    localStorage.removeItem(key);
  } catch {
    // Restricted browsers can still check the server on resume.
  }
}

function sameSession(previous, current) {
  return (
    current?.username === previous.username &&
    current.csrf === previous.csrf &&
    Array.isArray(current.roles) &&
    current.roles.length === previous.roles.length &&
    previous.roles.every((role) => current.roles.includes(role))
  );
}

export function SessionBoundary({ user, children }) {
  const [locked, lock] = useState(false);
  const [phase, show] = useState("open");
  const request = useRef(null);
  const heading = useRef(null);
  const content = useRef(null);
  const resume = useRef(null);
  const cover = useCallback(() => {
    if (content.current?.contains(document.activeElement)) resume.current = document.activeElement;
    show("checking");
  }, []);
  const invalidate = useCallback(() => {
    request.current?.abort();
    resume.current = null;
    lock(true);
  }, []);

  useEffect(() => {
    const bus = notices();
    function message(event) {
      if (event.data === "changed") invalidate();
    }
    function storage(event) {
      if (event.key === key && event.newValue === "changed") invalidate();
    }
    bus?.addEventListener("message", message);
    window.addEventListener("storage", storage);
    return () => {
      bus?.removeEventListener("message", message);
      window.removeEventListener("storage", storage);
    };
  }, [invalidate]);

  const check = useCallback(async () => {
    if (!user?.username || locked) return;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    cover();
    try {
      const { data, response } = await api.GET("/api/v1/identity", {
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]),
      });
      if (controller.signal.aborted) return;
      if (response.status === 401 || response.status === 403) return invalidate();
      if (!data) throw Error();
      if (!sameSession(user, data)) return invalidate();
      show("open");
    } catch {
      if (!controller.signal.aborted) show("unavailable");
    }
  }, [user, locked, invalidate, cover]);

  useEffect(() => {
    if (!user?.username || locked) {
      show("open");
      return;
    }
    function visibility() {
      if (document.hidden) {
        request.current?.abort();
        cover();
      } else void check();
    }
    // Two side-by-side windows can both stay visible. A new focus must
    // supersede any identity read started before the user switched windows.
    function refocus(event) {
      if (event.target === window && !document.hidden) void check();
    }
    function restore(event) {
      if (event.persisted) void check();
    }
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("pageshow", restore);
    window.addEventListener("focus", refocus);
    return () => {
      request.current?.abort();
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("pageshow", restore);
      window.removeEventListener("focus", refocus);
    };
  }, [user, locked, check, cover]);

  useEffect(() => {
    if (locked || phase === "unavailable") heading.current?.focus();
    else if (phase === "open") {
      resume.current?.focus();
      resume.current = null;
    }
  }, [locked, phase]);

  // A lost connection hides the mounted form so a verified student can resume.
  // A changed session discards the subtree, even if a late read succeeds.
  return (
    <>
      {!locked && (
        <div ref={content} hidden={phase !== "open"}>
          {children}
        </div>
      )}
      {(locked || phase !== "open") && (
        <main className="wrap sessionNotice">
          <Wordmark />
          <section className="panel stack">
            <h1 tabIndex={-1} ref={heading}>
              {locked
                ? "Your session changed"
                : phase === "checking"
                  ? "Checking your session…"
                  : "Could not verify your session"}
            </h1>
            {locked ? (
              <>
                <p>
                  This tab closed its previous view. Reload to continue with the current account.
                </p>
                <Button type="button" onClick={() => location.reload()}>
                  Reload this tab
                </Button>
              </>
            ) : phase === "unavailable" ? (
              <>
                <p>
                  Reconnect and retry to return to your work. Reloading will discard unsaved
                  changes.
                </p>
                <Button type="button" onClick={check}>
                  Retry session check
                </Button>
              </>
            ) : (
              <output>Confirming account access before showing your work.</output>
            )}
          </section>
        </main>
      )}
    </>
  );
}
