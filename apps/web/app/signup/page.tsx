"use client";

import { useState, type FormEvent } from "react";
import { GoogleButton } from "../google-button";
import { ProduceBasket } from "../basket";
import { api } from "@soko/client";
import { Header, Heading, Field, Button } from "@soko/ui";

const offline = "Could not reach the account service. Check your connection and try again.";
const messages: Record<string, string> = {
  SIGNED_IN: "You are signed in. Return to the market and sign out before registering.",
  REFRESH: "Your session changed. Please try again.",
  TRY_LATER: "Too many attempts. Wait a minute and try again.",
};

export default function Signup() {
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState("");
  const [error, setError] = useState("");
  const [fields, setFields] = useState<Record<string, string>>({});

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const username = String(data.get("username"));
    const password = String(data.get("password"));
    setError("");
    setFields({});
    if (password !== data.get("confirm")) {
      setFields({ confirm: "Passwords do not match. Enter the same password again." });
      form.querySelector<HTMLInputElement>("[name=confirm]")?.focus();
      return;
    }
    setBusy(true);
    try {
      const session = await api.GET("/api/v1/identity");
      if (!session.data) return setError(offline);
      const result = await api.POST("/api/v1/identity", {
        params: { header: { "X-CSRF": session.data.csrf } },
        body: { action: "signup", username, password },
      });
      if (!result.data?.ok) {
        const issue = result.error as
          | { code?: string; fieldErrors?: Record<string, string> }
          | undefined;
        if (issue?.fieldErrors?.username || issue?.fieldErrors?.password) {
          setFields(issue.fieldErrors);
          setError("Check the highlighted field and try again.");
        } else setError(messages[issue?.code ?? ""] ?? offline);
        return;
      }
      form.reset();
      setCreated(username);
    } catch {
      setError(offline);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Header
        links={["Campus market", "Shop overview"]}
        current=""
        account={<a href="/#account">Sign in</a>}
      />
      <main className="wrap signup">
        <aside className="join-art">
          <ProduceBasket />
          <h2>Campus market</h2>
          <p>Keep your orders, receipts and pickup details in one place.</p>
        </aside>
        <div className="join-form">
          <Heading title="Create a buyer account" detail="Sign up for SokoCampus" />
          {created ? (
            <section className="panel stack" aria-live="polite">
              <h2>Account created</h2>
              <p>
                Sign in with your username <strong>{created}</strong> and the password you just
                chose.
              </p>
              <Button asChild>
                <a href="/#account">Sign in to Campus market</a>
              </Button>
            </section>
          ) : (
            <form className="panel stack" onSubmit={submit}>
              <GoogleButton />
              <div className="divider">or use a username</div>
              <Field
                label="Username"
                name="username"
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                required
                minLength={3}
                maxLength={40}
                pattern="[a-z][a-z0-9\x2d]{2,39}"
                title="Start with a lowercase letter and use 3 to 40 lowercase letters, digits or hyphens."
                error={fields.username}
                readOnly={busy}
                aria-describedby="username-hint"
              />
              <p id="username-hint">
                Start with a lowercase letter. Use 3 to 40 lowercase letters, numbers or hyphens.
              </p>
              <Field
                label="Password"
                name="password"
                type="password"
                autoComplete="new-password"
                required
                minLength={12}
                maxLength={128}
                error={fields.password}
                readOnly={busy}
                aria-describedby="password-hint"
              />
              <p id="password-hint">
                Use 12 to 128 characters. Choose a password you use only for this demo.
              </p>
              <Field
                label="Confirm password"
                name="confirm"
                type="password"
                autoComplete="new-password"
                required
                minLength={12}
                maxLength={128}
                error={fields.confirm}
                readOnly={busy}
              />
              {error && (
                <div role="alert" className="notice error">
                  {error}
                </div>
              )}
              <Button disabled={busy}>{busy ? "Creating account…" : "Create account"}</Button>
              <p>
                Already have an account? <a href="/#account">Sign in</a>
              </p>
            </form>
          )}
        </div>
      </main>
    </>
  );
}
