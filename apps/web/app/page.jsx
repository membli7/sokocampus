"use client";
import { SessionBoundary, notifySessionChange } from "./session-boundary";
import { usePanelFocus } from "./use-panel-focus";
import { useEffect, useState, useRef } from "react";
import { Orders } from "./orders";
import { Shop } from "./products";
import { BuyerMarket } from "./buyer-market";
import { Market } from "./market";
import { GoogleButton } from "./google-button";
import { api } from "@soko/client";
import { HeaderMenu, Header, Heading, Button, Field, Alert, Status, Empty } from "@soko/ui";
const labels = {
  BUYER: "Buyer",
  FARMER: "Farmer",
  MEMBER: "Member",
  TREASURER: "Treasurer",
  STAFF: "Shop staff",
};
const market = "Campus market";
const messages = {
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
  const [user, set] = useState();
  const accountPanel = useRef(null);
  const focusUsername = usePanelFocus(accountPanel, "input[name=username]");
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
          if (location.hash === "#account") focusUsername();
        }
      })
      .catch(() => {
        if (active) fail(offline);
      });
    return () => {
      active = false;
    };
  }, [focusUsername]);
  function access(roles) {
    const navigation = [market];
    if (roles.includes("STAFF") || roles.includes("TREASURER")) navigation.push("Shop overview");
    const buyer = roles.includes("BUYER");
    return {
      navigation,
      buyer,
      allowed: (target) => navigation.includes(target) || (buyer && target === "My orders"),
    };
  }
  const { navigation, buyer, allowed } = access(user?.roles ?? []);
  async function submit(action, form) {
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
        const issue = result.error;
        if (issue?.code === "REFRESH" || issue?.code === "SIGN_IN") {
          set(undefined);
          set(await profile());
          fail("Your session changed. Check your account and try again.");
          return;
        }
        fail(messages[issue?.code ?? ""] ?? offline);
        return;
      }
      notifySessionChange();
      form?.reset();
      set(undefined);
      const updated = await profile();
      set(updated);
      const next = access(updated.roles);
      const destination =
        action !== "login"
          ? market
          : view !== market && next.allowed(view)
            ? view
            : next.navigation.includes("Shop overview")
              ? "Shop overview"
              : market;
      select(destination);
      requestAnimationFrame(() => document.querySelector("main h1")?.focus());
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
  function send(event) {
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
    <SessionBoundary user={user}>
      <Header
        links={navigation}
        current={view}
        account={
          signed ? (
            <HeaderMenu>
              <summary>Account</summary>
              <div className="popover">
                <strong>{google ? "Google account" : user.username}</strong>
                <span>{user.roles.map((role) => labels[role]).join(", ")}</span>
                {buyer && (
                  <a
                    href="/?view=My%20orders"
                    aria-current={view === "My orders" ? "page" : undefined}
                  >
                    My orders
                  </a>
                )}
                {!google && (
                  <button
                    type="button"
                    className="quiet"
                    onClick={(e) => {
                      e.currentTarget.closest("details")?.removeAttribute("open");
                      const panel = document.querySelector("#security");
                      if (panel) panel.open = true;
                      document.querySelector("#account input")?.focus();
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
            </HeaderMenu>
          ) : (
            <button
              type="button"
              className="quiet"
              onClick={() => document.querySelector("#account input, #account button")?.focus()}
            >
              Sign in
            </button>
          )
        }
      />
      <main className="wrap">
        <Heading
          title={allowed(view) ? view : !user && !error ? "Checking access…" : "Access restricted"}
          detail={
            shop
              ? "Campus shop operations"
              : view === market
                ? "Pickup at the campus cooperative shop"
                : "Your campus purchases"
          }
        />
        <div className="columns market-layout">
          <section className="stack" aria-labelledby="workspace-title">
            {view === market ? (
              buyer ? (
                <BuyerMarket key={user.username} csrf={user.csrf} />
              ) : (
                <Market />
              )
            ) : !user && !error ? (
              <output id="workspace-title">Checking permissions…</output>
            ) : view === "My orders" && buyer ? (
              <Orders key={user.username} csrf={user.csrf} />
            ) : shop && allowed(view) ? (
              <Shop
                key={user?.username}
                access={{
                  csrf: user?.csrf ?? "",
                  staff: !!user?.roles.includes("STAFF"),
                  treasurer: !!user?.roles.includes("TREASURER"),
                }}
              />
            ) : (
              <div className="panel stack">
                <h2 id="workspace-title">{shop ? "Shop overview" : "Order history"}</h2>
                <Empty>
                  {shop
                    ? signed
                      ? "Only shop staff and treasurers can view this workspace."
                      : "Sign in with a staff or treasurer account to manage the shop."
                    : signed
                      ? "This account does not have access to this area."
                      : "Sign in with an account that has access to this area."}
                </Empty>
                <a href="/">Back to Campus market</a>
              </div>
            )}
          </section>
          <section ref={accountPanel} id="account" className="panel stack">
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
                    {shop && allowed(view) ? (
                      <p>
                        {" "}
                        {user.roles.includes("STAFF")
                          ? "Receive deliveries, edit products and manage pickup times."
                          : "Set selling prices and record simulated supplier refunds."}
                      </p>
                    ) : buyer && view === market ? (
                      <p>Find My orders in your Account menu.</p>
                    ) : null}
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
    </SessionBoundary>
  );
}
