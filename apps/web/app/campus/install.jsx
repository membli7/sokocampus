"use client";
import { useEffect, useRef, useState } from "react";
import { Button } from "@soko/ui";

const worker = "/study-worker.js";

async function prepareQuiz(signal) {
  if (process.env.NODE_ENV !== "production" || !navigator.serviceWorker) return "unsupported";
  const scope = new URL("/campus", location.origin).href;
  const script = new URL(worker, location.origin).href;
  const existing = await navigator.serviceWorker.getRegistration(scope);
  signal.throwIfAborted();
  // Registering an unchanged URL can return the old active worker before the
  // browser starts checking for a new script. Wait for that check explicitly.
  const registration =
    existing?.scope === scope && existing.active?.scriptURL === script
      ? await existing.update()
      : await navigator.serviceWorker.register(worker, { scope, updateViaCache: "none" });
  signal.throwIfAborted();
  const candidate = registration.installing || registration.waiting || registration.active;
  if (registration.scope !== scope || candidate?.scriptURL !== script) return 0;

  // The previous worker can still be active during an upgrade. Ask the new
  // worker directly after activation, without sending any account information.
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    function finish(count) {
      candidate.removeEventListener("statechange", verify);
      signal.removeEventListener("abort", cancel);
      channel.port1.close();
      channel.port2.close();
      resolve(count);
    }
    function cancel() {
      finish(0);
    }
    function verify() {
      if (candidate.state === "redundant") return cancel();
      if (candidate.state !== "activated") return;
      candidate.removeEventListener("statechange", verify);
      channel.port1.onmessage = ({ data }) => {
        const count = data?.questions;
        finish(
          registration.active === candidate && Number.isSafeInteger(count) && count > 0 ? count : 0,
        );
      };
      try {
        candidate.postMessage("practice-status", [channel.port2]);
      } catch {
        cancel();
      }
    }
    signal.addEventListener("abort", cancel);
    candidate.addEventListener("statechange", verify);
    verify();
  });
}

function OfflineQuiz() {
  const [quiz, setQuiz] = useState(null);
  const [attempt, retry] = useState(0);
  const status = useRef(null);

  useEffect(() => {
    if (attempt > 0) status.current?.focus();
    const controller = new AbortController();
    const timeout = setTimeout(() => {
      controller.abort();
      setQuiz(0);
    }, 10000);
    prepareQuiz(controller.signal)
      .catch(() => 0)
      .then((count) => {
        clearTimeout(timeout);
        if (!controller.signal.aborted) setQuiz(count);
      });
    return () => {
      clearTimeout(timeout);
      controller.abort();
    };
  }, [attempt]);

  let label = "Checking offline support…";
  if (quiz === "unsupported") label = "Offline quiz unavailable in this browser";
  else if (quiz === 0) label = "Offline setup failed. Check your connection and try again.";
  else if (quiz !== null) label = "Offline practice quiz ready";

  return (
    <>
      <output tabIndex={-1} ref={status}>
        {label}
      </output>
      {quiz === 0 && (
        <button
          type="button"
          onClick={() => {
            setQuiz(null);
            retry((n) => n + 1);
          }}
        >
          Retry offline setup
        </button>
      )}
      <p>
        {typeof quiz === "number" &&
          quiz > 0 &&
          `Open Student hub offline for ${quiz} public practice questions. `}
        Your account, planner, campus posts and market need a connection to open.
      </p>
    </>
  );
}

export function Install() {
  const [promptEvent, offer] = useState(null);
  const [installed, markInstalled] = useState(false);
  const [message, announce] = useState("");
  const help = useRef(null);

  useEffect(() => {
    function capture(event) {
      event.preventDefault();
      offer(event);
    }
    function installedApp() {
      markInstalled(true);
      offer(null);
      announce("SokoCampus installed.");
    }
    markInstalled(
      matchMedia("(display-mode: standalone)").matches || navigator.standalone === true,
    );
    window.addEventListener("beforeinstallprompt", capture);
    window.addEventListener("appinstalled", installedApp);
    return () => {
      window.removeEventListener("beforeinstallprompt", capture);
      window.removeEventListener("appinstalled", installedApp);
    };
  }, []);

  async function install() {
    offer(null);
    try {
      await promptEvent.prompt();
      const choice = await promptEvent.userChoice;
      if (choice.outcome === "dismissed") {
        help.current?.focus();
        announce("Installation dismissed. Use the browser menu to try again.");
      }
    } catch {
      help.current?.focus();
      announce("Use the browser menu to install SokoCampus.");
    }
  }

  return (
    <section className="install" aria-labelledby="app-heading">
      <h2 id="app-heading">{installed ? "SokoCampus app" : "Get the app"}</h2>
      {!installed && (
        <>
          {promptEvent && (
            <Button type="button" onClick={install}>
              Install SokoCampus
            </Button>
          )}
          <details>
            <summary ref={help}>Add to home screen</summary>
            <p>
              <strong>iPhone or iPad</strong> — Open this page in Safari. Tap Share, then Add to
              Home Screen.
            </p>
            <p>
              <strong>Android or desktop</strong> — Open your browser menu and choose Install app or
              Add to Home screen, if available.
            </p>
          </details>
        </>
      )}
      <output>{message}</output>
      <OfflineQuiz />
    </section>
  );
}
