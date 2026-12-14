"use client";
import { useEffect, useState, type FormEvent } from "react";
import { api } from "@soko/client";
import { Header, Heading, Button, Field, Alert, Status, Empty } from "@soko/ui";
const areas = {
  BUYER: "My orders",
  TREASURER: "Shop overview",
  STAFF: "Shop overview",
};
const labels = {
  BUYER: "Buyer",
  FARMER: "Farmer",
  MEMBER: "Member",
  TREASURER: "Treasurer",
  STAFF: "Shop staff",
};
const emptyStates: Record<string, string> = {
  "My orders": "No orders to show. Order history is not available yet.",
  "Shop overview": "Receiving, pickup and sales reports are not available yet.",
};
const market = "Campus market";
type Profile = { username?: string; csrf: string; roles: (keyof typeof labels)[] };
const messages: Record<string, string> = {
  INVALID_LOGIN: "Check your username and password, or ask the demo operator for help.",
  REFRESH: "Your session changed. Refresh the page to continue.",
  SIGN_IN: "Your session ended. Refresh to sign in.",
  CURRENT_PASSWORD: "Check your current password and try again.",
  NEW_PASSWORD: "Choose a different password.",
  TRY_LATER: "Too many attempts. Try again in a minute.",
  INVALID_INPUT: "Check your username and use 12 to 128 characters for passwords.",
};
async function profile() {
  const { data } = await api.GET("/api/v1/identity", { signal: AbortSignal.timeout(10000) });
  if (!data) throw Error();
  return data;
}
export default function Page() {
  const [user, set] = useState<Profile>();
  const [view, select] = useState(market);
  const [pending, busy] = useState(false);
  const [error, fail] = useState("");
  const [note, announce] = useState("");
  const offline = "Unable to reach the account service. Check your connection and try again.";
  useEffect(() => {
    select(new URLSearchParams(location.search).get("view") || market);
    let active = true;
    profile()
      .then((data) => {
        if (active) set(data);
      })
      .catch(() => {
        if (active) fail(offline);
      });
    return () => {
      active = false;
    };
  }, []);
  function destinationsFor(roles: Profile["roles"]) {
    return roles.flatMap((role) => (role === "FARMER" || role === "MEMBER" ? [] : [areas[role]]));
  }
  const links = [...new Set([market, ...destinationsFor(user?.roles ?? [])])];
  async function submit(action: "login" | "logout" | "password", form?: HTMLFormElement) {
    if (!user || pending) return;
    busy(true);
    fail("");
    announce("");
    const fields = form ? Object.fromEntries(new FormData(form)) : {};
    try {
      const result = await api.POST("/api/v1/identity", {
        params: { header: { "X-CSRF": user.csrf } },
        body: { action, ...fields },
      });
      if (!result.data) {
        const issue = result.error as { code?: string };
        if (issue?.code === "REFRESH" || issue?.code === "SIGN_IN") {
          set(undefined);
          set(await profile());
          fail("Your session changed. Check your account and try again.");
          return;
        }
        fail(messages[issue?.code ?? ""] ?? offline);
        return;
      }
      form?.reset();
      set(undefined);
      const updated = await profile();
      set(updated);
      const destinations = destinationsFor(updated.roles);
      const destination =
        action === "login"
          ? destinations.includes(view)
            ? view
            : (destinations[0] ?? market)
          : market;
      select(destination);
      history.replaceState(
        null,
        "",
        destination === market ? "/" : "/?view=" + encodeURIComponent(destination),
      );
      announce(
        action === "password"
          ? "Password changed. Sign in again on each device."
          : action === "logout"
            ? "Signed out."
            : "Signed in.",
      );
    } catch {
      fail(offline);
    } finally {
      busy(false);
    }
  }
  const signed = !!user?.username;
  function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void submit(signed ? "password" : "login", event.currentTarget);
  }
  const accountForm = (
    <form className="stack" key={user?.username ?? "guest"} onSubmit={send}>
      {!signed && (
        <Field label="Username" name="username" autoComplete="username" required maxLength={40} />
      )}
      <Field
        label={signed ? "Current password" : "Password"}
        type="password"
        name="password"
        autoComplete="current-password"
        required
        minLength={12}
        maxLength={128}
      />
      {signed && (
        <Field
          label="New password (12–128 characters)"
          type="password"
          name="newPassword"
          autoComplete="new-password"
          required
          minLength={12}
          maxLength={128}
        />
      )}
      <Button disabled={pending}>
        {pending ? "Please wait…" : signed ? "Change password" : "Sign in"}
      </Button>
    </form>
  );
  return (
    <>
      <Header
        links={links}
        current={view}
        account={
          signed ? (
            <details name="header-menu">
              <summary>Account</summary>
              <div className="popover">
                <button
                  type="button"
                  className="quiet"
                  onClick={(e) => {
                    e.currentTarget.closest("details")?.removeAttribute("open");
                    const panel = document.querySelector<HTMLDetailsElement>("#security");
                    if (panel) panel.open = true;
                    document.querySelector<HTMLInputElement>("#account input")?.focus();
                  }}
                >
                  Change password
                </button>
                <button
                  type="button"
                  className="quiet"
                  disabled={pending}
                  onClick={() => submit("logout")}
                >
                  Sign out
                </button>
              </div>
            </details>
          ) : (
            <button
              type="button"
              className="quiet"
              onClick={() =>
                document.querySelector<HTMLElement>("#account input, #account button")?.focus()
              }
            >
              Sign in
            </button>
          )
        }
      />
      <main className="wrap">
        <Heading
          title={links.includes(view) ? view : "Access restricted"}
          detail="SokoCampus student cooperative"
        />
        <div className="columns market-layout">
          <section className="stack" aria-labelledby="workspace-title">
            {view === market ? (
              <>
                <div className="market-empty">
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 200 136"
                    width="180"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <ellipse
                      cx="100"
                      cy="122"
                      rx="88"
                      ry="6"
                      fill="currentColor"
                      opacity=".09"
                      stroke="none"
                    />
                    <path fill="#85b18b" d="M90 73Q42 63 46 17Q92 20 90 73Z" />
                    <path d="M63 38L91 75" />
                    <path fill="#e6aa49" d="M116 77L136 24Q148 9 165 23T157 52L126 79Z" />
                    <path d="M135 30l11 7m-18 10 8 5m24-33 5-13m0 16 14-7" />
                    <circle cx="101" cy="57" r="24" fill="#ed8655" />
                    <path d="M101 38l-6-11m6 11 12-7m-12 7-11 3" />
                    <path fill="#fffdf3" d="M40 76h120l-12 39q-1 5-8 5H60q-7 0-8-5Z" />
                    <rect x="32" y="66" width="136" height="14" rx="6" fill="#fffdf3" />
                    <path d="M70 92l3 16m16-16 1 16m20-16-1 16m21-16-3 16" />
                  </svg>
                  <h2 id="workspace-title">No produce listed yet</h2>
                  <p>Live stock listings are not available yet. Ordering is closed.</p>
                </div>
                <div className="pickup">
                  <svg
                    width="24"
                    height="24"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    aria-hidden="true"
                  >
                    <path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z" />
                    <circle cx="12" cy="10" r="3" />
                  </svg>
                  <div>
                    <h2>Pickup point</h2>
                    <p>Campus cooperative shop</p>
                  </div>
                </div>
              </>
            ) : (
              <div className="panel stack">
                <h2 id="workspace-title">
                  {links.includes(view) ? "Workspace" : "Account access"}
                </h2>
                <Empty>
                  {links.includes(view)
                    ? emptyStates[view]
                    : "Sign in with an account that has access to this area."}
                </Empty>
                <a href="/">Back to Campus market</a>
              </div>
            )}
          </section>
          <section id="account" className="panel stack">
            {!user && !error && <p>Checking your session…</p>}
            {note && <Alert>{note}</Alert>}
            {error && <Alert error>{error}</Alert>}
            {!user && error && <Button onClick={() => location.reload()}>Try again</Button>}
            {user && (
              <>
                <h2>{signed ? user.username : "Sign in"}</h2>
                {signed ? (
                  <>
                    <div className="actions">
                      {user.roles.map((role) => (
                        <Status key={role}>{labels[role]}</Status>
                      ))}
                    </div>
                    <p>Use the main menu to switch workspaces.</p>
                  </>
                ) : (
                  <p>Enter your campus username and password.</p>
                )}
                {signed ? (
                  <details id="security">
                    <summary>Change password</summary>
                    {accountForm}
                  </details>
                ) : (
                  <>
                    {accountForm}
                    <p>New to SokoCampus? <a href="/signup">Sign up</a></p>
                  </>
                )}
              </>
            )}
          </section>
        </div>
        <footer className="market-footer">
          <a href="/check">Check connection</a>
        </footer>
      </main>
    </>
  );
}
