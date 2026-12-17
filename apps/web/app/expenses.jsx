"use client";
import { useState, useRef } from "react";
import { api } from "@soko/client";
import { Alert, Money, Field } from "@soko/ui";

const errors = {
  REFERENCE_USED: "That reference has already been used. Check expense history.",
  ALREADY_REVERSED: "This expense has already been reversed. Refresh expense history.",
  INSUFFICIENT_FUNDS: "This exceeds spendable cash. Customer deposits are protected.",
  BALANCE_CHANGED: "The balance changed. Review again before confirming.",
  INVALID_AMOUNT: "Enter a positive amount with up to two decimal places.",
  INVALID_EXPENSE: "Enter the category, reference and reason.",
  IDEMPOTENCY_CONFLICT: "Check expense history before submitting another request.",
};
export function Expenses({ original, csrf, done, cancel }) {
  const [review, set] = useState();
  const [busy, wait] = useState(false);
  const [error, fail] = useState("");

  const heading = useRef();
  async function submit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const [whole, fraction = ""] = String(data.get("amount")).split(".");
    const input = review?.input ?? {
      key: crypto.randomUUID(),
      reference: data.get("reference"),
      reason: data.get("reason"),
      ...(original
        ? { action: "reverse", expenseId: original.expenseId }
        : {
            action: "record",
            category: data.get("category"),
            amount: whole + "." + fraction.padEnd(2, "0"),
          }),
    };
    wait(true);
    fail("");
    try {
      const {
        data: result,
        response,
        error,
      } = await api.POST("/api/v1/shop/expenses", {
        params: { header: { "X-CSRF": csrf } },
        body: { ...input, confirmation: review?.confirmation },
        signal: AbortSignal.timeout(15000),
      });
      if (response.status >= 500) throw Error();
      if (!result) {
        set(undefined);
        return fail(errors[error?.code] ?? "Check your treasurer sign-in and details.");
      }
      if (result.confirmation) {
        set({ ...result, input });
        return;
      }
      set(undefined);
      form.reset();
      const message = original ? "Expense reversed." : "Expense recorded.";

      done(message, result.after);
    } catch {
      fail(
        review
          ? "Result unknown. Retry confirmation with the same details or check expense history."
          : "Could not review this expense. Try again.",
      );
    } finally {
      wait(false);
      heading.current?.focus();
    }
  }
  return (
    <form className="stack report-group" onSubmit={submit}>
      <h3 tabIndex={-1} ref={heading}>
        {original ? "Reverse expense" : "Record expense"}
      </h3>
      {original && (
        <p>
          {original.reference} · {original.category} · <Money amount={original.amount} /> ·{" "}
          {original.reason}
        </p>
      )}
      <div className="pickup-fields">
        {!original && (
          <>
            <Field
              label="Category"
              name="category"
              required
              maxLength={120}
              readOnly={busy || !!review}
            />
            <Field
              label="Amount (KSh)"
              name="amount"
              inputMode="decimal"
              pattern="(0|[1-9][0-9]{0,15})([.][0-9]{1,2})?"
              required
              readOnly={busy || !!review}
            />
          </>
        )}
        <Field
          label={original ? "Correction reference" : "Expense reference"}
          name="reference"
          maxLength={120}
          required
          readOnly={busy || !!review}
        />
      </div>
      <Field
        label={original ? "Reason for reversal" : "Reason"}
        name="reason"
        maxLength={500}
        required
        readOnly={busy || !!review}
      />
      {review && (
        <div className="stack">
          <p>
            {original ? "Restore" : "Deduct"} <Money amount={review.amount} />{" "}
            {original ? "to" : "from"} cooperative cash for {review.category}. The server records
            the date at confirmation.
          </p>
          <p>
            Cash <Money amount={review.cash} /> → <Money amount={review.after} /> · Spendable after{" "}
            <Money amount={review.spendable} />
          </p>
        </div>
      )}
      {error && <Alert error>{error}</Alert>}

      <div className="actions">
        <button
          type="submit"
          disabled={busy}
          className={original && review ? "quiet danger" : "action"}
        >
          {busy ? (
            "Checking…"
          ) : review ? (
            <>
              {original ? "Confirm reversal of" : "Confirm expense of"}{" "}
              <Money amount={review.amount} />
            </>
          ) : original ? (
            "Review reversal"
          ) : (
            "Review expense"
          )}
        </button>
        {review && (
          <button
            type="button"
            className="quiet"
            disabled={busy}
            onClick={() => {
              set(undefined);
              fail("");
            }}
          >
            Edit details
          </button>
        )}
        {original && (
          <button type="button" className="quiet" disabled={busy} onClick={cancel}>
            Cancel reversal
          </button>
        )}
      </div>
    </form>
  );
}
