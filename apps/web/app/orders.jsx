"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@soko/client";
import { Alert, Button, Empty, Money, Status } from "@soko/ui";

const path = "/api/v1/orders";
const display = new Intl.DateTimeFormat("en-KE", {
  timeZone: "Africa/Nairobi",
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
const labels = {
  HELD: "Reserved · Unpaid",
  PAID: "Paid · Awaiting packing",
  PACKING: "Packing",
  READY: "Ready for pickup",
  COLLECTED: "Collected",
  EXPIRED: "Hold expired",
  CANCELLED: "Cancelled",
  FAILED: "Payment failed",
};
function pickup(row) {
  return display.formatRange(new Date(row.startsAt), new Date(row.endsAt)) + " EAT";
}

function useCommand(csrf, orderId, complete) {
  const retry = useRef(null);
  const [pending, wait] = useState(false);
  const [error, fail] = useState("");
  const [blocked, pause] = useState(false);
  async function send(action) {
    if (pending) return;
    if (retry.current?.action !== action || retry.current.orderId !== orderId)
      retry.current = { action, orderId, key: crypto.randomUUID() };
    wait(true);
    fail("");
    try {
      const { data, response, error } = await api.POST(path, {
        body: retry.current,
        params: { header: { "X-CSRF": csrf } },
        signal: AbortSignal.timeout(15000),
      });
      if (response.status >= 500) throw Error();
      retry.current = null;
      if (data) complete(data);
      else if (action === "pay" && error?.code === "STOCK_BLOCKED") pause(true);
      else if (error?.code === "HOLD_EXPIRED") complete({ state: "EXPIRED", orderId });
      else
        fail(
          response.status === 409
            ? "Order already changed. Refresh to check its current status."
            : "Check your sign-in and open My orders again.",
        );
    } catch {
      fail("Result unknown. Check My orders or retry the same action.");
    } finally {
      wait(false);
    }
  }
  return { pending, error, send, blocked };
}

export function Checkout({ csrf, orderId, total, complete, pickupPaused, recheck }) {
  const [cancel, confirm] = useState(false);
  const { pending, error, send, blocked } = useCommand(csrf, orderId, complete);
  const paused = pickupPaused || blocked;
  return (
    <div className="stack">
      <strong>Simulated M-Pesa</strong>
      {paused ? (
        <Alert error>
          Payment paused while the shop checks stock. Your hold still expires at the original time.
          Check again before paying or cancel to keep the items in your basket.
        </Alert>
      ) : (
        <p>No real money moves. A successful simulation keeps your items for collection.</p>
      )}
      {error && (
        <Alert error>
          {error} <a href="/?view=My%20orders">My orders</a>
        </Alert>
      )}
      {cancel ? (
        <>
          <p>Cancel this hold and release the pickup place and stock? Your basket will be saved.</p>
          <div className="actions">
            <button
              type="button"
              className="quiet danger"
              disabled={pending}
              onClick={() => send("cancel")}
            >
              Confirm cancellation
            </button>
            <button
              type="button"
              className="quiet"
              disabled={pending}
              onClick={() => confirm(false)}
            >
              Keep hold
            </button>
          </div>
        </>
      ) : (
        <>
          {paused ? (
            <Button type="button" disabled={pending} onClick={recheck}>
              Check stock again
            </Button>
          ) : (
            <Button type="button" disabled={pending} onClick={() => send("pay")}>
              Simulate payment of <Money amount={total} />
            </Button>
          )}
          <div className="actions">
            {!paused && (
              <button
                type="button"
                className="quiet"
                disabled={pending}
                onClick={() => send("fail")}
              >
                Simulate failed payment
              </button>
            )}
            <button
              type="button"
              className="quiet danger"
              disabled={pending}
              onClick={() => confirm(true)}
            >
              Cancel hold
            </button>
          </div>
        </>
      )}
      {pending && <output>Checking order…</output>}
    </div>
  );
}

function PickupPause() {
  return (
    <Alert error>
      Pickup paused while the shop checks stock. Refresh My orders before travelling.
    </Alert>
  );
}

function CollectionCode({ orderId, update }) {
  const [code, setCode] = useState(null);
  const [pending, wait] = useState(false);
  const [error, fail] = useState(false);
  const active = useRef(null);

  const hide = useCallback(() => {
    active.current?.abort();
    active.current = null;
    wait(false);
    setCode(null);
  }, []);

  useEffect(() => {
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("pagehide", hide);
    window.addEventListener("blur", hide);
    return () => {
      active.current?.abort();
      document.removeEventListener("visibilitychange", hide);
      window.removeEventListener("pagehide", hide);
      window.removeEventListener("blur", hide);
    };
  }, [hide]);

  useEffect(() => {
    if (!code) return;
    const timer = setTimeout(hide, 30000);
    return () => clearTimeout(timer);
  }, [code, hide]);

  async function show() {
    if (active.current || document.hidden) return;
    const request = new AbortController();
    active.current = request;
    wait(true);
    fail(false);
    try {
      const { data } = await api.GET("/api/v1/receipt", {
        params: { query: { orderId, reveal: "1" } },
        signal: AbortSignal.any([request.signal, AbortSignal.timeout(10000)]),
      });
      if (request.signal.aborted || document.hidden) return;
      if (!data || data.orderId !== orderId) throw Error();
      const { code: fresh, ...summary } = data;
      update(summary);
      if (!summary.codeAvailable || summary.pickupPaused || summary.refund) return;
      if (typeof fresh !== "string" || !/^\d{10}$/.test(fresh)) throw Error();
      setCode(fresh);
    } catch {
      if (!request.signal.aborted) fail(true);
    } finally {
      if (active.current === request) {
        active.current = null;
        wait(false);
      }
    }
  }

  return (
    <div className="stack">
      <p>
        Show this private code only to staff at collection. It hides after 30 seconds or when you
        switch tabs or windows.
      </p>
      <div className="actions">
        <button
          type="button"
          className="quiet"
          aria-expanded={Boolean(code)}
          onClick={code || pending ? hide : show}
        >
          {code ? "Hide collection code" : pending ? "Cancel code request" : "Show collection code"}
        </button>
        {pending && <output>Checking pickup status…</output>}
        {code && (
          <output aria-label="Private collection code" className="collection-code">
            {code}
          </output>
        )}
      </div>
      {error && <Alert error>Code unavailable. Refresh My orders or sign in again.</Alert>}
    </div>
  );
}

export function Receipt({ orderId, success = false, onStatus }) {
  const [receipt, set] = useState();

  useEffect(() => {
    const controller = new AbortController();
    api
      .GET("/api/v1/receipt", {
        params: { query: { orderId } },
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]),
      })
      .then(({ data }) => {
        if (!controller.signal.aborted)
          set(data?.orderId === orderId ? { ...data, code: null } : null);
      })
      .catch(() => {
        if (!controller.signal.aborted) set(null);
      });
    return () => controller.abort();
  }, [orderId]);
  useEffect(() => {
    if (receipt && receipt.orderId === orderId) {
      const { state, pickupPaused, refund } = receipt;
      onStatus?.({ state, pickupPaused, refund });
    }
  }, [receipt, orderId, onStatus]);
  if (receipt === null)
    return (
      <Alert error>
        Receipt unavailable. <a href="/?view=My%20orders">Refresh My orders</a>
      </Alert>
    );
  if (!receipt || receipt.orderId !== orderId) return <output>Loading receipt…</output>;
  return (
    <section className="stack receipt" aria-label="Payment receipt">
      <div className="actions">
        <h3>Simulated M-Pesa receipt</h3>
        <Status>
          {receipt.refund
            ? "Refunded"
            : receipt.pickupPaused
              ? "Pickup paused"
              : labels[receipt.state]}
        </Status>
      </div>
      <p>Order {receipt.orderId}</p>
      {receipt.items.map((i) => (
        <div className="total" key={i.listingId}>
          <span>
            {i.name} · {i.quantity} × <Money amount={i.price} /> per {i.unit}
          </span>
          <Money amount={i.amount} />
        </div>
      ))}
      <div className="total">
        <strong>Amount paid</strong>
        <Money amount={receipt.total} />
      </div>
      <p>
        Paid {display.format(new Date(receipt.paidAt))} EAT · {receipt.reference}
      </p>
      {receipt.refund ? (
        <>
          <div className="total">
            <strong>Simulated refund</strong>
            <Money amount={receipt.refund} />
          </div>
          <p>{receipt.refundReference} · Collection code invalidated.</p>
        </>
      ) : receipt.pickupPaused ? (
        <PickupPause />
      ) : receipt.codeAvailable ? (
        <div className="stack">
          <strong>{pickup(receipt)}</strong>
          <CollectionCode key={orderId} orderId={orderId} update={set} />
        </div>
      ) : (
        <p>Collection code no longer active.</p>
      )}
      {success && <a href={"/?view=My%20orders&order=" + receipt.orderId}>View my order</a>}
    </section>
  );
}

function Order({ row: initial, csrf, refresh, selected }) {
  const [latest, setLatest] = useState(null);
  const row = { ...initial, ...latest };
  const [open, toggle] = useState(selected);
  const [confirm, ask] = useState(false);
  const { pending, error, send } = useCommand(csrf, row.orderId, refresh);
  const paid = ["PAID", "PACKING", "READY"].includes(row.state);
  return (
    <article className="product-row stack order-history">
      <div className="actions">
        <strong>{pickup(row)}</strong>
        <Status>
          {row.refund
            ? "Cancelled · Refunded"
            : row.pickupPaused
              ? row.state === "HELD"
                ? "Payment paused · Unpaid"
                : "Pickup paused"
              : labels[row.state]}
        </Status>
        <Money amount={row.total} />
      </div>
      <p>
        Order {row.orderId} · Placed {display.format(new Date(row.createdAt))} EAT
      </p>
      {row.pickupPaused && !open && paid && <PickupPause />}
      {paid && row.pickupOpen && !row.pickupPaused && !open && (
        <Alert>Your pickup window is open. Keep your private code ready for collection.</Alert>
      )}
      {error && <Alert error>{error}</Alert>}
      <div className="actions">
        {row.receiptId && (
          <button
            type="button"
            className="quiet"
            aria-expanded={open}
            onClick={() => toggle(!open)}
          >
            {open ? "Hide receipt" : "View receipt"}
          </button>
        )}
        {row.state === "HELD" && <a href="/">Return to checkout</a>}
        {paid && !confirm && (
          <button type="button" className="quiet danger" onClick={() => ask(true)}>
            Cancel order
          </button>
        )}
      </div>
      {open && row.receiptId && <Receipt orderId={row.orderId} onStatus={setLatest} />}
      {paid && confirm && (
        <div className="stack">
          <p>
            Release the stock and campus shop pickup, invalidate the code and refund{" "}
            <Money amount={row.total} /> through simulated M-Pesa?
          </p>
          <div className="actions">
            <button
              type="button"
              className="quiet danger"
              disabled={pending}
              onClick={() => send("cancel")}
            >
              Confirm refund of <Money amount={row.total} />
            </button>
            <button type="button" className="quiet" disabled={pending} onClick={() => ask(false)}>
              Keep order
            </button>
          </div>
        </div>
      )}
    </article>
  );
}

export function Orders({ csrf }) {
  const [pages, navigate] = useState([]);
  const [result, set] = useState();
  const [notice, announce] = useState("");
  const title = useRef();
  const selected = new URLSearchParams(location.search).get("order");
  useEffect(() => {
    const controller = new AbortController();
    set(undefined);
    api
      .GET(path, {
        params: { query: { cursor: pages.at(-1) } },
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]),
      })
      .then(({ data }) => {
        if (!controller.signal.aborted) set(data ?? null);
      })
      .catch(() => {
        if (!controller.signal.aborted) set(null);
      });
    return () => controller.abort();
  }, [pages]);
  function refresh(next, message = "") {
    title.current.focus();
    announce(message);
    navigate(next);
  }
  return (
    <div className="panel stack">
      <div className="actions">
        <h2 tabIndex={-1} ref={title} id="workspace-title">
          Order history
        </h2>
        <button type="button" className="quiet" onClick={() => refresh([])}>
          Refresh orders
        </button>
      </div>
      {notice && <Alert>{notice}</Alert>}
      {result === null ? (
        <Alert error>Could not load orders. Refresh or sign in again.</Alert>
      ) : !result ? (
        <output>Loading orders…</output>
      ) : !result.items.length ? (
        <Empty>No orders yet. Choose produce and a pickup time in Campus market.</Empty>
      ) : (
        result.items.map((row) => (
          <Order
            key={row.orderId}
            row={row}
            selected={row.orderId === selected}
            csrf={csrf}
            refresh={() => refresh([...pages], "Order cancelled. Simulated refund recorded.")}
          />
        ))
      )}
      <div className="actions">
        {pages.length > 0 && (
          <button type="button" className="quiet" onClick={() => refresh(pages.slice(0, -1))}>
            Newer orders
          </button>
        )}
        {result?.next && (
          <button type="button" className="quiet" onClick={() => refresh([...pages, result.next])}>
            Older orders
          </button>
        )}
        <a href="/">Back to Campus market</a>
      </div>
    </div>
  );
}
