"use client";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { api } from "@soko/client";
import { Alert, Button, Empty, Field, Money, Status } from "@soko/ui";

const path = "/api/v1/shop/queue";
const labels = {
  ACTIVE: "Active orders",
  WAITING: "Waiting buyers",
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
  const waiting = filters.status === "WAITING";
  const header = useRef();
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
        {waiting ? "Longest wait first. Times shown are pickup windows. " : ""}
        Refresh to update waiting times.
      </p>
      {waiting && result && (
        <output>
          {result.items.length === 0
            ? "No waiting buyers on this page."
            : `${result.items.length} waiting on this page at last refresh.`}
        </output>
      )}
      {result === null ? (
        <Alert error>Unable to load pickups. Refresh or sign in again.</Alert>
      ) : !result ? (
        <output>Loading pickups…</output>
      ) : !result.items.length ? (
        <Empty>
          {waiting
            ? pages.length
              ? "Use Previous pickups to check earlier arrivals."
              : "Check the reference or record arrivals under Active orders."
            : "No matching pickups. Check the reference or change the status filter."}
        </Empty>
      ) : (
        result.items.map((row) => <Pickup key={row.orderId} initial={row} csrf={access.csrf} />)
      )}
      <div className="actions">
        {waiting && pages.length > 1 && (
          <button type="button" className="quiet" onClick={() => page([])}>
            First waiting buyers
          </button>
        )}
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

function Pickup({ initial, csrf }) {
  const [row, update] = useState(initial);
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
  const missed = ended && !arrivedAt && !unpaid;
  async function save(action, code) {
    if (busy) return;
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
          countId: action === "damage" ? countId : undefined,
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
      title.current?.focus({ preventScroll: true });
    }
  }
  return (
    <article className="queue-row">
      <div className="stack">
        <h3 tabIndex={-1} ref={title}>
          {display.formatRange(new Date(row.startsAt), new Date(row.endsAt))}
        </h3>
        <div>Order {orderId}</div>
        <div>
          {row.lines.map((line) => (
            <p key={line}>{line}</p>
          ))}
        </div>
      </div>
      <div className="stack">
        <div className="actions">
          <Status>{unpaid ? "Unpaid hold" : (labels[state] ?? "Cancelled")}</Status>
          <Money amount={row.total} />
        </div>
        {arrivedAt && waitSeconds !== null && (
          <p>
            {closed ? "Waited" : "Waiting"} {Math.floor(waitSeconds / 60)} min {waitSeconds % 60}{" "}
            sec
          </p>
        )}
        {!closed && blocked && <p>Stock on hold. Check Stock counts before release.</p>}
        {!closed && ended && !unpaid && (
          <p>
            {arrivedAt
              ? "Pickup window ended · Buyer checked in"
              : "Pickup time passed · Review order"}
          </p>
        )}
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
                <CollectionForm orderId={orderId} busy={busy} save={save} />
              )}
              {(damage || missed) && (
                <button
                  type="button"
                  className="quiet danger"
                  disabled={busy}
                  onClick={() => ask(damage ? "damage" : "missed")}
                >
                  {damage ? "Resolve stock loss" : "Resolve missed pickup"}
                </button>
              )}
            </>
          )}
        </div>
      )}
    </article>
  );
}

const idleLimit = 60000;

function CollectionForm({ orderId, busy, save }) {
  const hint = useId();
  const input = useRef(null);
  const timer = useRef(null);
  const expires = useRef(0);
  const [notice, announce] = useState("");

  // Only the uncontrolled field holds the digits until explicit submission.
  const clear = useCallback((message) => {
    clearTimeout(timer.current);
    expires.current = 0;
    if (input.current?.value) {
      input.current.value = "";
      announce(message);
    }
  }, []);

  useEffect(() => {
    function leave() {
      clear("Code cleared for privacy.");
    }
    function moved(event) {
      if (!input.current?.form?.contains(event.target)) leave();
    }
    window.addEventListener("blur", leave);
    window.addEventListener("pagehide", leave);
    document.addEventListener("visibilitychange", leave);
    document.addEventListener("focusin", moved);
    return () => {
      clearTimeout(timer.current);
      window.removeEventListener("blur", leave);
      window.removeEventListener("pagehide", leave);
      document.removeEventListener("visibilitychange", leave);
      document.removeEventListener("focusin", moved);
    };
  }, [clear]);

  function erase() {
    clear("Code cleared.");
    input.current?.focus();
  }

  function expire() {
    clear("Code cleared after one minute of inactivity.");
  }

  function edit() {
    clearTimeout(timer.current);
    announce("");
    expires.current = Date.now() + idleLimit;
    if (input.current.value) timer.current = setTimeout(expire, idleLimit);
  }

  function submit(event) {
    event.preventDefault();
    // Background tabs can delay timers. Recheck before sending anything.
    if (busy || document.hidden || Date.now() >= expires.current) return expire();
    const code = input.current.value;
    clear("");
    save("collect", code);
  }

  return (
    <form aria-label={`Collect order ${orderId}`} className="stack" onSubmit={submit}>
      <Field
        ref={input}
        label="Collection code"
        name="code"
        type="password"
        autoComplete="off"
        inputMode="numeric"
        pattern="[0-9]{10}"
        maxLength={10}
        required
        disabled={busy}
        aria-describedby={hint}
        title="Enter the buyer’s ten digits"
        onInput={edit}
        onKeyDown={(event) => {
          if (event.key === "Escape") erase();
        }}
      />
      <small id={hint}>
        Enter 10 digits. The code clears after one minute without edits or when you switch orders or
        windows.
      </small>
      {notice && <output>{notice}</output>}
      <Button type="submit" disabled={busy}>
        Confirm collection
      </Button>
      <button type="button" className="quiet" disabled={busy} onClick={erase}>
        Clear code
      </button>
    </form>
  );
}
