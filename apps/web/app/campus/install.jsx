"use client";
import { useEffect, useRef, useState } from "react";
import { Button } from "@soko/ui";

const worker = "/study-worker.js";

async function prepareQuiz() {
  if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return false;
  const registration = await navigator.serviceWorker.register(worker, {
    scope: "/campus",
    updateViaCache: "none",
  });
  const ready = await navigator.serviceWorker.ready;
  return (
    ready.scope === registration.scope &&
    ready.active?.scriptURL === new URL(worker, location.origin).href
  );
}

export function Install() {
  const [promptEvent, offer] = useState(null);
  const [installed, markInstalled] = useState(false);
  const [message, announce] = useState("");
  const help = useRef(null);
  const [quiz, setQuiz] = useState(null);

  useEffect(() => {
    let active = true;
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
    const timeout = setTimeout(() => setQuiz(false), 10000);
    prepareQuiz()
      .catch(() => false)
      .then((ready) => {
        clearTimeout(timeout);
        if (active) setQuiz(ready);
      });
    return () => {
      clearTimeout(timeout);
      active = false;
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
      <output>
        {quiz === null
          ? "Checking offline support…"
          : quiz
            ? "Offline practice quiz ready"
            : "Offline quiz unavailable in this browser"}
      </output>
      <p>
        {quiz && "Open Student hub without a connection to practise three questions. "}Your account,
        planner, campus posts and market need a connection to open.
      </p>
    </section>
  );
}
