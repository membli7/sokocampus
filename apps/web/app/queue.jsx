"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { usePickupUpdates } from "./use-pickup-updates";
import { api } from "@soko/client";
import { Alert, Button, Empty, Field, Money, Status } from "@soko/ui";

const path = "/api/v1/shop/queue";
const labels = {
  ACTIVE: "Active orders",
  PAID: "Paid",
  PACKING: "Packing",
  READY: "Ready",
  MISSED: "Past pickup time",
  BLOCKED: "Stock on hold",
  COLLECTED: "Collected",
};
const display = new Intl.DateTimeFormat("en-KE", {
  timeZone: "Africa/Nairobi",
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
const messages = {
  INVALID_CODE: "Code does not match. Ask the buyer to reopen this receipt.",
  TOO_MANY_ATTEMPTS: "Too many attempts. Wait one minute before trying again.",
  STOCK_BLOCKED: "Check Stock counts before handing over these goods.",
  ORDER_CHANGED: "This order has changed or pickup has not started. Refresh the queue.",
  COUNT_CHANGED: "The stock count changed. Refresh and check the affected order.",
};
export function Queue({ access }) {
  const [filters, apply] = useState({ status: "ACTIVE" });
  const [pages, navigate] = useState([]);
  const [result, set] = useState();
  const header = useRef();
  const [interacting, hold] = useState(false);
  usePickupUpdates(path, { ...filters, cursor: pages.at(-1) }, set, !!result && !interacting);
  useEffect(() => {
    const controller = new AbortController();
    set(undefined);
    api
      .GET(path, {
        params: { query: { ...filters, cursor: pages.at(-1) } },
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]),
      })
      .then(({ data }) => {
        if (!controller.signal.aborted) set(data ?? null);
      })
      .catch(() => {
        if (!controller.signal.aborted) set(null);
      });
    return () => controller.abort();
  }, [filters, pages]);
  function page(next) {
    hold(false);
    navigate(next);
    header.current.focus();
  }
  return (
    <div className="panel stack">
      <div className="actions">
        <h2 id="workspace-title" ref={header} tabIndex={-1}>
          Pickup queue
        </h2>
        <button className="quiet" type="button" onClick={() => page([...pages])}>
          Refresh queue
        </button>
      </div>
      <form
        className="queue-filters"
        onSubmit={(event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          apply({ search: data.get("search") || undefined, status: data.get("status") });
          page([]);
        }}
      >
        <Field
          name="search"
          type="search"
          label="Order reference"
          placeholder="First 4 characters or more"
          pattern="[a-fA-F0-9\-]{4,36}"
          title="Enter at least four characters of the order reference"
        />
        <label>
          Order status
          <select name="status">
            {Object.entries(labels).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <button className="quiet" type="submit">
          Apply filters
        </button>
      </form>
      <p>
        Campus cooperative shop · Nairobi time (EAT).{" "}
        {interacting
          ? "Edited orders stay in place. Refresh to reapply filters."
          : "Updates every 5 seconds."}
      </p>
      {result === null ? (
        <Alert error>Unable to load pickups. Refresh or sign in again.</Alert>
      ) : !result ? (
        <output>Loading pickups…</output>
      ) : !result.items.length ? (
        <Empty>No matching pickups. Check the reference or change the status filter.</Empty>
      ) : (
        result.items.map((row) => (
          <Pickup key={row.orderId} initial={row} csrf={access.csrf} pause={hold} />
        ))
      )}
      <div className="actions">
        {!!pages.length && (
          <button type="button" className="quiet" onClick={() => page(pages.slice(0, -1))}>
            Previous pickups
          </button>
        )}
        {result?.next && (
          <button type="button" className="quiet" onClick={() => page([...pages, result.next])}>
            Next pickups
          </button>
        )}
      </div>
    </div>
  );
}

function Pickup({ initial, csrf, pause }) {
  const [saved, update] = useState();
  const row = saved ?? initial;
  const [confirm, ask] = useState("");
  const [busy, wait] = useState(false);
  const [issue, fail] = useState("");
  const [notice, announce] = useState("");
  const retry = useRef();
  const title = useRef();
  const { orderId, state, arrivedAt, started, ended, blocked, countId, waitSeconds } = row;
  const closed = ["CANCELLED", "COLLECTED"].includes(state);
  const unpaid = state === "HELD";
  const damage = !!countId;
  const missed = ended && !unpaid;
  const sync = useCallback((result) => {
    if (result?.items[0]) update(result.items[0]);
    else fail("Order unavailable. Refresh the queue before continuing.");
  }, []);
  usePickupUpdates(
    path,
    { search: orderId, status: "ACTIVE" },
    sync,
    !!saved && !busy && !closed && !confirm,
  );
  const resolution = damage ? (unpaid ? "release" : "damage") : arrivedAt ? "left" : "missed";
  async function save(action, code) {
    if (busy) return;
    pause(true);
    wait(true);
    fail("");
    announce("");
    if (retry.current?.action !== action) retry.current = { action, key: crypto.randomUUID() };
    try {
      const { data, error, response } = await api.POST(path, {
        params: { header: { "X-CSRF": csrf } },
        body: {
          orderId,
          ...retry.current,
          code,
          countId: ["damage", "release"].includes(action) ? countId : undefined,
        },
        signal: AbortSignal.timeout(15000),
      });
      if (response.status >= 500) throw Error();
      retry.current = null;
      if (!data)
        return fail(messages[error?.code] ?? "Check your staff sign-in and refresh the queue.");
      ask("");
      const cancelled = data.state === "CANCELLED";
      const message = cancelled
        ? unpaid
          ? "Hold released."
          : "Order cancelled. Simulated refund recorded."
        : action === "collect"
          ? "Collection confirmed. Code used."
          : action === "arrive"
            ? "Arrival recorded."
            : labels[data.state] + ".";
      announce(message);
      update({
        ...row,
        state: data.state,
        arrivedAt: data.arrived || arrivedAt,
        waitSeconds: null,
      });
      if (!cancelled) {
        const current = await api
          .GET(path, {
            params: { query: { search: orderId, status: data.state } },
            signal: AbortSignal.timeout(10000),
          })
          .catch(() => null);
        if (current?.data?.items[0]) update(current.data.items[0]);
        else fail("Refresh the queue for the latest status.");
      }
    } catch {
      fail("Result unknown. Retry with the same details or refresh the queue.");
    } finally {
      wait(false);
      const target = title.current;
      target?.focus({ preventScroll: true });
      if (target && target.getBoundingClientRect().top < 90)
        target.scrollIntoView({ block: "start" });
    }
  }
  return (
    <article className="queue-row" aria-label={"Pickup for order " + orderId}>
      <div className="stack">
        <small>Pickup time</small>
        <h3 tabIndex={-1} ref={title}>
          {display.formatRange(new Date(row.startsAt), new Date(row.endsAt))}
        </h3>
        <div>
          <small>Order reference</small>
          {orderId}
        </div>
        <small>Quantity and produce</small>
        <div>
          {row.lines.map((line) => (
            <p key={line}>{line}</p>
          ))}
        </div>
      </div>
      <div className="stack">
        <small>Status and total</small>
        <div className="actions">
          <Status>{unpaid ? "Unpaid hold" : (labels[state] ?? "Cancelled")}</Status>
          <Money amount={row.total} />
        </div>
        {typeof arrivedAt === "string" && <p>Arrived {display.format(new Date(arrivedAt))}</p>}
        {row.collectedAt && <p>Handed over {display.format(new Date(row.collectedAt))}</p>}
        {arrivedAt && waitSeconds !== null && (
          <p>
            {closed ? "Waited" : "Waiting"} {Math.floor(waitSeconds / 60)} min {waitSeconds % 60}{" "}
            sec
          </p>
        )}
        {!closed && blocked && <p>Stock on hold. Check Stock counts before release.</p>}
        {!closed && damage && <p>Count reference {countId}</p>}
        {!closed && ended && !unpaid && <p>Pickup time passed · Review order</p>}
        {!closed && state === "READY" && !started && <p>Collection opens at pickup time.</p>}
        {notice && <Alert>{notice}</Alert>}
        {issue && <Alert error>{issue}</Alert>}
      </div>
      {!closed && (
        <div className="stack">
          {confirm ? (
            <div className="stack">
              <p>
                {damage
                  ? "Confirm this order is affected by the recorded stock loss."
                  : arrivedAt
                    ? "Arrival was recorded. Confirm the buyer left without collecting."
                    : "Confirm the buyer missed pickup."}{" "}
                Release all items and the pickup place
                {!unpaid && (
                  <>
                    {" "}
                    and refund <Money amount={row.total} /> to the buyer in the simulator
                  </>
                )}
                ?
              </p>
              <button
                type="button"
                className="quiet danger"
                disabled={busy}
                onClick={() => save(confirm)}
              >
                {unpaid ? "Confirm release" : "Confirm refund"}
              </button>
              <button type="button" className="quiet" disabled={busy} onClick={() => ask("")}>
                Keep order
              </button>
            </div>
          ) : (
            <>
              {!blocked && state === "PAID" && (
                <Button disabled={busy} onClick={() => save("pack")}>
                  Start packing
                </Button>
              )}
              {!blocked && state === "PACKING" && (
                <Button disabled={busy} onClick={() => save("ready")}>
                  Mark ready
                </Button>
              )}
              {!unpaid && !arrivedAt && (
                <button
                  className={state === "READY" ? "action" : "quiet"}
                  type="button"
                  disabled={busy}
                  onClick={() => save("arrive")}
                >
                  Record arrival
                </button>
              )}
              {!blocked && state === "READY" && arrivedAt && started && (
                <form
                  className="stack"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const code = new FormData(e.currentTarget).get("code");
                    e.currentTarget.reset();
                    save("collect", code);
                  }}
                >
                  <Field
                    label="Collection code"
                    name="code"
                    type="password"
                    autoComplete="off"
                    inputMode="numeric"
                    pattern="[0-9]{10}"
                    maxLength={10}
                    required
                    title="Enter the buyer’s ten digits"
                  />
                  <Button type="submit" disabled={busy}>
                    Confirm collection
                  </Button>
                </form>
              )}
              {(damage || missed) && (
                <button
                  type="button"
                  className="quiet danger"
                  disabled={busy}
                  onClick={() => {
                    pause(true);
                    update(row);
                    ask(resolution);
                  }}
                >
                  {damage
                    ? "Resolve stock loss"
                    : arrivedAt
                      ? "Buyer left without collecting"
                      : "Resolve missed pickup"}
                </button>
              )}
            </>
          )}
        </div>
      )}
    </article>
  );
}
