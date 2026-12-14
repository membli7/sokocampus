"use client";
import { useEffect, useState, type FormEvent } from "react";
import { ProduceBasket } from "./basket";
import { GoogleButton } from "./google-button";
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
        if (active) {
          set(data);
          if (location.hash === "#account")
            requestAnimationFrame(() =>
              document.querySelector<HTMLInputElement>("#account input")?.focus(),
            );
        }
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
  const google = user?.username?.startsWith("google-");
  const shop = view === "Shop overview";
  const navigation = [...new Set([market, "Shop overview", ...links])];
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
        links={navigation}
        current={view}
        account={
          signed ? (
            <details name="header-menu">
              <summary>Account</summary>
              <div className="popover">
                {!google && (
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
                )}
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
          detail={
            shop
              ? "Campus shop operations"
              : view === market
                ? "Fresh produce for pickup at the campus shop"
                : "Your campus purchases"
          }
        />
        <div className="columns market-layout">
          <section className="stack" aria-labelledby="workspace-title">
            {view === market ? (
              <>
                <div className="market-empty">
                  <ProduceBasket />
                  <h2 id="workspace-title">No produce listed yet</h2>
                  <p>Check back when the shop has received its next delivery.</p>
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
                  {shop
                    ? links.includes(view)
                      ? "Shop activity"
                      : "Shop overview"
                    : "Order history"}
                </h2>
                <Empty>
                  {links.includes(view)
                    ? emptyStates[view]
                    : shop
                      ? signed
                        ? "Only shop staff and treasurers can view this workspace."
                        : "Sign in with a staff or treasurer account to manage the shop."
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
                <h2>
                  {signed
                    ? google
                      ? "Google account"
                      : user.username
                    : shop
                      ? "Staff sign in"
                      : "Sign in"}
                </h2>
                {signed ? (
                  <>
                    <div className="actions">
                      {user.roles.map((role) => (
                        <Status key={role}>{labels[role]}</Status>
                      ))}
                    </div>
                    <p>Choose a destination in the navigation bar.</p>
                  </>
                ) : shop ? null : (
                  <p>
                    New to SokoCampus?{" "}
                    <a className="text-link" href="/signup">
                      Sign up
                    </a>
                  </p>
                )}
                {signed ? (
                  !google && (
                    <details id="security">
                      <summary>Change password</summary>
                      {accountForm}
                    </details>
                  )
                ) : (
                  <>
                    {accountForm}
                    {!shop && <GoogleButton session={user} />}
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
