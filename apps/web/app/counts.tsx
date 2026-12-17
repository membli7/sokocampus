"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { api, type components } from "@soko/client";
import { Alert, Button, Empty, Field, Money, Status } from "@soko/ui";
import type { ShopAccess } from "./receiving";

type Row = components["schemas"]["BatchRow"];
type Input = components["schemas"]["CountInput"];
const issues: Record<string, string> = {
  SURPLUS: "Extra units cannot be added. Check delivery records and recount.",
  RESERVED: "Resolve reservations and any refunds before approving this loss.",
  COST_MISMATCH: "Check receipt and movement costs before approving.",
  COUNT_CHANGED: "Stock or evidence changed. Refresh counts and check the batch.",
  EVIDENCE_REQUIRED: "Explain the discrepancy or recount.",
  INVALID_QUANTITY: "Enter whole numbers and include spoiled units in the physical total.",
  IDEMPOTENCY_CONFLICT: "Refresh counts to check the saved result.",
  REVIEW_REQUIRED: "Check the batch history before proceeding.",
};
const date = new Intl.DateTimeFormat("en-KE", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Africa/Nairobi",
});

export function StockCounts({ access }: { access: ShopAccess }) {
  const [history, navigate] = useState<string[]>([]);
  const [list, show] = useState<components["schemas"]["BatchList"]>();
  const [message, announce] = useState("");
  const [failed, fail] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    const controller = new AbortController();
    const cursor = history.at(-1);
    async function load() {
      try {
        const { data } = await api.GET("/api/v1/shop/counts", {
          params: { query: cursor ? { cursor } : {} },
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]),
        });
        if (!data) throw Error();
        if (!controller.signal.aborted) show(data);
      } catch {
        if (!controller.signal.aborted) fail(true);
      }
    }
    void load();
    return () => controller.abort();
  }, [history]);
  function reload(text: string, pages: string[] = []) {
    heading.current?.focus();
    announce(text);
    fail(false);
    show(undefined);
    navigate(pages);
  }
  const next = list?.next;
  return (
    <div className="panel stack">
      <div className="actions">
        <h2 ref={heading} tabIndex={-1} id="workspace-title">
          Batch counts
        </h2>
        <button type="button" className="quiet" onClick={() => reload("")}>
          Refresh counts
        </button>
      </div>
      {message && <Alert>{message}</Alert>}
      {failed ? (
        <Alert error>Could not load batches. Refresh counts or sign in again.</Alert>
      ) : !list ? (
        <output>Loading batches…</output>
      ) : !list.items.length ? (
        <Empty>No batches on this page. Refresh counts after receiving stock.</Empty>
      ) : (
        list.items.map((row) => <CountRow key={row.id} row={row} access={access} saved={reload} />)
      )}
      <div className="actions">
        {history.length > 0 && (
          <button className="quiet" type="button" onClick={() => reload("", history.slice(0, -1))}>
            Previous batches
          </button>
        )}
        {next && (
          <button className="quiet" type="button" onClick={() => reload("", [...history, next])}>
            Next batches
          </button>
        )}
      </div>
    </div>
  );
}
function CountRow({
  row,
  access,
  saved,
}: {
  row: Row;
  access: ShopAccess;
  saved: (text: string) => void;
}) {
  const [error, fail] = useState("");
  const [busy, wait] = useState(false);
  const [review, confirm] = useState(false);
  const retry = useRef<Input | null>(null);
  const { pending, blocked, onHand, reserved, lossCost } = row;
  async function submit(action: Input["action"], form?: FormData) {
    if (busy) return;
    const payload: Input = { batchId: row.id, version: row.version, key: "", action };
    if (form) {
      payload.expected = onHand;
      payload.observed = Number(form.get("observed"));
      payload.spoiled = Number(form.get("spoiled"));
      payload.reason = String(form.get("reason")).trim();
      if (payload.spoiled > payload.observed)
        return fail(issues.INVALID_QUANTITY ?? "Check quantities.");
      if ((blocked || payload.observed !== onHand || payload.spoiled) && !payload.reason)
        return fail("Explain the discrepancy or recount.");
    } else if (pending) payload.countId = pending.id;
    const prior = retry.current;
    payload.key =
      prior && JSON.stringify({ ...prior, key: "" }) === JSON.stringify(payload)
        ? prior.key
        : crypto.randomUUID();
    retry.current = payload;
    wait(true);
    fail("");
    try {
      const { data, error, response } = await api.POST("/api/v1/shop/counts", {
        params: { header: { "X-CSRF": access.csrf } },
        body: payload,
        signal: AbortSignal.timeout(15000),
      });
      if (response.status >= 500) throw Error();
      if (!data)
        return fail(
          issues[(error as { code?: string })?.code ?? ""] ??
            "Check your account and sign in again.",
        );
      saved(
        row.reference +
          " · " +
          (data.lossId
            ? "Loss recorded. " + data.onHand + " on hand."
            : data.blocked
              ? "Count recorded. Sales paused for this batch."
              : "Count reconciled. " + data.onHand + " on hand."),
      );
    } catch {
      fail("Result unknown. Retry with the same details or refresh counts.");
    } finally {
      wait(false);
    }
  }
  function count(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void submit("count", new FormData(event.currentTarget));
  }
  return (
    <details className="count-row">
      <summary>
        <strong>
          {row.name} · {row.reference}
        </strong>
        <span>
          {onHand} on hand · {reserved} reserved · {blocked ? 0 : onHand - reserved} available
        </span>
        <Status>{blocked ? "Sales paused" : "Reconciled"}</Status>
      </summary>
      <div className="stack">
        <small>
          Received {date.format(new Date(row.createdAt))} EAT · Batch {row.id}
        </small>
        {pending && (
          <div className="count-evidence stack">
            <strong>Counted {date.format(new Date(pending.createdAt))} EAT</strong>
            <span>
              {pending.expected} expected · {pending.observed} counted · {pending.spoiled} spoiled ·{" "}
              {Math.abs(onHand - pending.observed)}{" "}
              {pending.observed > onHand ? "extra" : "missing"}
            </span>
            <p>{pending.reason}</p>
            {lossCost && (
              <>
                <span>
                  Writing off {onHand - pending.observed + pending.spoiled} ({row.unit}) leaves{" "}
                  {pending.observed - pending.spoiled} on hand. Inventory and operating profit each
                  fall by <Money amount={lossCost} />.
                </span>
                {access.treasurer && (
                  <div className="actions">
                    {review ? (
                      <>
                        <Button disabled={busy} type="button" onClick={() => submit("approve")}>
                          Approve loss of <Money amount={lossCost} />
                        </Button>
                        <button
                          className="quiet"
                          type="button"
                          disabled={busy}
                          onClick={() => confirm(false)}
                        >
                          Cancel
                        </button>
                      </>
                    ) : (
                      <Button type="button" onClick={() => confirm(true)}>
                        Review loss
                      </Button>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        )}
        {row.issue && <Alert error>{issues[row.issue] ?? "Check the batch history."}</Alert>}
        {access.staff && (
          <form className="stack" onSubmit={count}>
            <p>Count all units ({row.unit}), including reserved and spoiled stock.</p>
            <div className="count-fields">
              <Field
                label="Physical total"
                name="observed"
                type="number"
                min={0}
                max={2147483647}
                required
              />
              <Field
                label="Spoiled units"
                name="spoiled"
                type="number"
                min={0}
                max={2147483647}
                defaultValue="0"
                required
              />
            </div>
            <Field
              label="Evidence or reason for recount"
              name="reason"
              maxLength={500}
              required={blocked}
            />
            <div className="actions">
              <Button type="submit" disabled={busy}>
                {blocked ? "Record recount" : "Record count"}
              </Button>
            </div>
          </form>
        )}
        {error && <Alert error>{error}</Alert>}
      </div>
    </details>
  );
}
