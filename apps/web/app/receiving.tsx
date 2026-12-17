"use client";
import { useRef, useState, type FormEvent } from "react";
import { api, type components } from "@soko/client";
import { Alert, Button, Field, Money } from "@soko/ui";

type Input = components["schemas"]["GoodsInput"];
type Review = components["schemas"]["GoodsResponse"];
type Line = components["schemas"]["IncomingLine"];
export type ShopAccess = { csrf: string; staff: boolean; treasurer: boolean };
export type Saved = { command: Input; result: Review; line: Line };
const errors: Record<string, string> = {
  INVALID_QUANTITY: "Enter at least one unit. Use whole numbers only.",
  EXCEEDS_OUTSTANDING:
    "The total exceeds the units due. Check the delivery or reload for updated quantities.",
  DUPLICATE_REFERENCE:
    "This reference is already recorded. Check the original record before using another reference.",
  REVIEW_CHANGED: "The delivery changed. Review the updated quantities before confirming.",
  LINE_NOT_FOUND: "This paid line is unavailable. Reload the delivery list.",
  INVALID_COST: "The allocated cost is invalid. Ask the treasurer to review the purchase.",
  IDEMPOTENCY_CONFLICT:
    "This request has already been used. Check the delivery before trying again.",
};

export function ReceiptSummary({ saved }: { saved: Saved }) {
  const { command, line, result } = saved;
  return (
    <output className="notice stack">
      <strong>
        {command.operation === "refund"
          ? "Simulated supplier refund recorded"
          : "Delivery recorded"}{" "}
        · {command.reference}
      </strong>
      <span>
        {line.product} · {line.supplier} · {line.reference}
      </span>
      {command.operation === "receive" ? (
        <>
          <span>
            {command.accepted} accepted · {command.rejected} rejected ·{" "}
            <Money amount={result.amount} /> added to inventory
          </span>
          {result.batchId && (
            <span>
              Batch {result.batchId}
              <br />
              At receipt · {command.accepted} on hand · 0 reserved · {command.accepted} available ·
              0 collected
            </span>
          )}
        </>
      ) : (
        <span>
          {command.quantity} refunded · <Money amount={result.amount} /> returned to cooperative
          cash
        </span>
      )}
      <span>
        {result.outstanding} outstanding · <Money amount={result.advance} /> supplier advance
        remaining
      </span>
    </output>
  );
}

export function Receiving({
  line,
  access,
  onSave,
}: {
  line: Line;
  access: ShopAccess;
  onSave: (saved: Saved) => void;
}) {
  const [operation, choose] = useState<Input["operation"]>();
  const [review, setReview] = useState<{ command: Input; result: Review }>();
  const [pending, busy] = useState(false);
  const [problem, fail] = useState("");
  const [uncertain, markUncertain] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  const refund = operation === "refund";
  function focus() {
    requestAnimationFrame(() =>
      panel.current
        ?.querySelector<HTMLElement>("input:not(:disabled),button:not(:disabled)")
        ?.focus(),
    );
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!operation || pending) return;
    const values = new FormData(event.currentTarget);
    const command: Input = review?.command ?? {
      operation,
      lineId: line.id,
      key: crypto.randomUUID(),
      reference: String(values.get("reference")).trim(),
      ...(refund
        ? { quantity: Number(values.get("quantity")) }
        : {
            accepted: Number(values.get("accepted")),
            rejected: Number(values.get("rejected")),
            reason: String(values.get("reason")).trim(),
          }),
    };
    busy(true);
    fail("");
    try {
      const { data, error, response } = await api.POST("/api/v1/shop/receiving", {
        params: { header: { "X-CSRF": access.csrf } },
        body: { ...command, confirmation: review?.result.confirmation },
        signal: AbortSignal.timeout(12000),
      });
      if (!data) {
        if (response.status >= 500) throw Error();
        const issue = error as { code?: string; fieldErrors?: Record<string, string> };
        fail(
          Object.values(issue?.fieldErrors ?? {})[0] ??
            errors[issue?.code ?? ""] ??
            "Reload and sign in again with an authorised shop account.",
        );
        setReview(undefined);
        markUncertain(false);
        focus();
        return;
      }
      if (data.recordId) {
        onSave({ line, command, result: data });
        return;
      }
      setReview({ command, result: data });
      focus();
    } catch {
      markUncertain(!!review);
      fail(
        review
          ? "Confirmation unavailable. Retry the same request to check whether it was recorded."
          : "Could not load the review. Check your connection and retry.",
      );
    } finally {
      busy(false);
    }
  }
  return (
    <div ref={panel}>
      {!operation ? (
        <div className="actions">
          {access.staff && (
            <Button
              onClick={() => {
                choose("receive");
                focus();
              }}
            >
              Receive goods
            </Button>
          )}
          {access.treasurer && (
            <Button
              onClick={() => {
                choose("refund");
                focus();
              }}
            >
              Record supplier refund
            </Button>
          )}
        </div>
      ) : (
        <form className="stack receiving" onSubmit={submit}>
          <h3>
            {refund ? "Simulated supplier refund" : "Receive goods"} · {line.unit}
          </h3>
          <fieldset className="stack" disabled={pending || !!review}>
            <Field
              name="reference"
              label={refund ? "Refund reference" : "Delivery note reference"}
              required
              maxLength={120}
            />
            {refund ? (
              <Field
                name="quantity"
                label="Units to refund"
                type="number"
                min={1}
                max={line.outstanding}
                required
              />
            ) : (
              <>
                <div className="receive-counts">
                  <Field
                    name="accepted"
                    label="Accepted"
                    type="number"
                    min={0}
                    max={line.outstanding}
                    required
                  />
                  <Field
                    name="rejected"
                    label="Rejected"
                    type="number"
                    min={0}
                    max={line.outstanding}
                    defaultValue={0}
                    required
                  />
                </div>
                <Field name="reason" label="Reason if rejected" maxLength={500} />
              </>
            )}
          </fieldset>
          {review && (
            <output className="notice stack">
              <strong>
                {line.supplier} · {line.product} · {line.reference}
              </strong>
              <span>
                {refund ? "Return to cooperative cash" : "Add to inventory"} ·{" "}
                <Money amount={review.result.amount} />
              </span>
              <span>
                {review.result.outstanding} outstanding after confirmation ·{" "}
                <Money amount={review.result.advance} /> remaining advance
              </span>
              <span>
                {refund
                  ? "Simulation only. No money will move outside SokoCampus."
                  : "Rejected and missing units stay due. This receipt does not set a selling price."}
              </span>
            </output>
          )}
          {problem && <Alert error>{problem}</Alert>}
          <div className="actions">
            <Button type="submit" disabled={pending}>
              {pending
                ? "Please wait…"
                : uncertain
                  ? "Retry confirmation"
                  : review
                    ? refund
                      ? "Confirm simulated refund"
                      : "Confirm receipt"
                    : refund
                      ? "Review refund"
                      : "Review receipt"}
            </Button>
            <button
              type="button"
              className="quiet"
              disabled={pending || uncertain}
              onClick={() => {
                fail("");
                if (review) setReview(undefined);
                else choose(undefined);
                focus();
              }}
            >
              {review ? "Edit details" : "Cancel"}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
