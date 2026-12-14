"use client";
import { useEffect, useState, type FormEvent } from "react";
import { api } from "@soko/client";
import { Header, Heading, Button, Field, Alert, Status, Empty } from "@soko/ui";
const areas = {
  BUYER: "My orders",
  FARMER: "My supply",
  MEMBER: "My chama",
  TREASURER: "My chama",
  STAFF: "Shop overview",
};
const labels = {
  BUYER: "Buyer",
  FARMER: "Farmer",
  MEMBER: "Member",
  TREASURER: "Treasurer",
  STAFF: "Shop staff",
};
const market = "Campus market";
type Profile = { username?: string; csrf: string; roles: (keyof typeof areas)[] };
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
  const { data } = await api.GET("/api/v1/identity");
  if (!data) throw Error();
  return data;
}
export default function Page() {
  const [user, set] = useState<Profile>();
  const [view, select] = useState(market);
  const [pending, busy] = useState(false);
  const [error, fail] = useState("");
  const [note, announce] = useState("");
  const offline = "Unable to reach the account service. Check the connection and refresh.";
  useEffect(() => {
    select(new URLSearchParams(location.search).get("view") || market);
    profile()
      .then(set)
      .catch(() => fail(offline));
  }, []);
  const links = [...new Set([market, ...(user?.roles ?? []).map((r) => areas[r])])];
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
        fail(messages[issue?.code ?? ""] ?? offline);
        return;
      }
      form?.reset();
      set(await profile());
      select(market);
      history.replaceState(null, "", "/");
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
  return (
    <>
      <Header
        links={links}
        current={view}
        account={
          signed ? (
            <details>
              <summary>Account</summary>
              <div className="popover">
                <a href="#account">Change password</a>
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
            <a href="#account">Sign in</a>
          )
        }
      />
      <main className="wrap">
        <Heading
          title={links.includes(view) ? view : "Access restricted"}
          detail="SokoCampus student cooperative · Demo campus"
        />
        <div className="columns">
          <section id="account" className="panel stack">
            {!user && !error && <p>Checking your session…</p>}
            {note && <Alert>{note}</Alert>}
            {error && <Alert error>{error}</Alert>}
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
                    <h2>Change password</h2>
                  </>
                ) : (
                  <p>Use a fictional account from the local demo.</p>
                )}
                <form className="stack" key={user.username ?? "guest"} onSubmit={send}>
                  {!signed && (
                    <Field
                      label="Username"
                      name="username"
                      autoComplete="username"
                      required
                      maxLength={40}
                    />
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
              </>
            )}
          </section>
          <section className="panel stack">
            <h2>{view === market ? "Available produce" : "Workspace"}</h2>
            <Empty>
              {!links.includes(view)
                ? "Sign in with an account that has access to this area."
                : view === market
                  ? "No produce listed yet. Check back after the next delivery."
                  : "No records yet."}
            </Empty>
            <p>Pickup at the campus cooperative shop</p>
            <div>
              <a href="/check">Check connection →</a>
            </div>
          </section>
        </div>
      </main>
    </>
  );
}
