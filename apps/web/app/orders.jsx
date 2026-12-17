"use client";
import { useEffect, useRef, useState } from "react";
import { usePickupUpdates } from "./use-pickup-updates";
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
  return { pending, error, send };
}

export function Checkout({ csrf, orderId, total, complete }) {
  const [cancel, confirm] = useState(false);
  const { pending, error, send } = useCommand(csrf, orderId, complete);
  return (
    <div className="stack">
      <strong>Simulated M-Pesa</strong>
      <p>No real money moves. A successful simulation keeps your items for collection.</p>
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
          <Button type="button" disabled={pending} onClick={() => send("pay")}>
            Simulate payment of <Money amount={total} />
          </Button>
          <div className="actions">
            <button type="button" className="quiet" disabled={pending} onClick={() => send("fail")}>
              Simulate failed payment
            </button>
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

export function Receipt({ orderId, success = false }) {
  const [receipt, set] = useState();
  const [visible, reveal] = useState(false);
  usePickupUpdates("/api/v1/receipt", { orderId }, set, success && !!receipt?.code);
  useEffect(() => {
    const controller = new AbortController();
    api
      .GET("/api/v1/receipt", {
        params: { query: { orderId } },
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]),
      })
      .then(({ data }) => {
        if (!controller.signal.aborted) set(data ?? null);
      })
      .catch(() => {
        if (!controller.signal.aborted) set(null);
      });
    function hide() {
      reveal(false);
    }
    document.addEventListener("visibilitychange", hide);
    return () => {
      controller.abort();
      document.removeEventListener("visibilitychange", hide);
    };
  }, [orderId]);
  if (receipt === null)
    return (
      <Alert error>
        Receipt unavailable. <a href="/?view=My%20orders">Refresh My orders</a>
      </Alert>
    );
  if (!receipt) return <output>Loading receipt…</output>;
  return (
    <section className="stack receipt" aria-label="Payment receipt">
      <div className="actions">
        <h3>Simulated M-Pesa receipt</h3>
        <Status>{receipt.refund ? "Refunded" : labels[receipt.state]}</Status>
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
      ) : receipt.code ? (
        <div className="stack">
          <strong>{pickup(receipt)}</strong>
          <p>
            Show your private code to staff at the campus cooperative shop when collecting. Keep it
            private until then.
          </p>
          <div className="actions">
            <button
              type="button"
              className="quiet"
              aria-expanded={visible}
              onClick={() => reveal(!visible)}
            >
              {visible ? "Hide collection code" : "Show collection code"}
            </button>
            {visible && (
              <output aria-label="Private collection code" className="collection-code">
                {receipt.code}
              </output>
            )}
          </div>
        </div>
      ) : (
        <p>Collection code no longer active.</p>
      )}
      {success && <a href={"/?view=My%20orders&order=" + receipt.orderId}>View my order</a>}
    </section>
  );
}

function Order({ row, csrf, refresh, selected }) {
  const [open, toggle] = useState(selected);
  const [confirm, ask] = useState(false);
  const { pending, error, send } = useCommand(csrf, row.orderId, refresh);
  const paid = ["PAID", "PACKING", "READY"].includes(row.state);
  return (
    <article className="product-row stack order-history">
      <div className="actions">
        <strong>{pickup(row)}</strong>
        <span aria-live="polite">
          <Status>{row.refund ? "Cancelled · Refunded" : labels[row.state]}</Status>
        </span>
        <Money amount={row.total} />
      </div>
      <p>
        Order {row.orderId} · Placed {display.format(new Date(row.createdAt))} EAT
      </p>
      {row.pickupOpen && (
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
      {open && row.receiptId && <Receipt key={row.state} orderId={row.orderId} />}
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
  usePickupUpdates(
    path,
    { cursor: pages.at(-1) },
    set,
    !!result?.items.some((item) => ["HELD", "PAID", "PACKING", "READY"].includes(item.state)),
  );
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
