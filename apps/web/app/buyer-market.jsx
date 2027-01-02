"use client";
import { useEffect, useRef, useState } from "react";
import { api } from "@soko/client";
import { Alert, Button, Field, Money, Status } from "@soko/ui";
import { Checkout, Receipt } from "./orders";
import { Market } from "./market";

const path = "/api/v1/basket";
const errors = {
  OUT_OF_STOCK: "Stock changed. Reduce the quantity or remove unavailable produce.",
  SLOT_UNAVAILABLE: "That pickup is full, changed or already started. Choose another time.",
  BASKET_CHANGED: "Your basket or prices changed. Review the updated total before reserving.",
  ACTIVE_HOLD: "You already have a hold. Check the time remaining.",
  TOTAL_LIMIT: "That amount is too large. Reduce the quantity.",
  EMPTY_BASKET: "Add produce before reserving.",
};
const formatter = new Intl.DateTimeFormat("en-KE", {
  timeZone: "Africa/Nairobi",
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
function windowLabel(slot) {
  return formatter.formatRange(new Date(slot.startsAt), new Date(slot.endsAt));
}
function Hold({ hold, deadline, send, busy, csrf, complete, total, recheck }) {
  const [now, tick] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => tick(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const seconds = Math.max(0, Math.ceil((deadline - now) / 1000));
  return (
    <div className="stack">
      <strong>{windowLabel(hold)} · Nairobi time</strong>
      <p>Campus cooperative shop · No payment taken</p>
      {seconds > 0 ? (
        <>
          <div className="actions">
            <Status>Reserved</Status>
            <strong role="timer">
              {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")} remaining
            </strong>
          </div>
          <Checkout
            key={hold.orderId}
            pickupPaused={hold.pickupPaused}
            recheck={recheck}
            csrf={csrf}
            orderId={hold.orderId}
            total={total}
            complete={complete}
          />
        </>
      ) : (
        <>
          <Alert>Hold expired. Your items are still in the basket.</Alert>
          <Button
            type="button"
            disabled={busy}
            onClick={() => send({ action: "expire", orderId: hold.orderId })}
          >
            Choose another time
          </Button>
        </>
      )}
    </div>
  );
}
function BasketLine({ line, held, busy, set, quantity, change }) {
  const unavailable = !held && line.quantity > line.available;
  return (
    <div className="basket-line stack">
      <div className="total">
        <strong>
          {line.name} · Grade {line.grade}
        </strong>
        <Money amount={line.amount} />
      </div>
      <p>
        {line.quantity} × <Money amount={line.price} /> per {line.unit}
      </p>
      {!held && (
        <>
          {unavailable && (
            <Alert error>
              {line.available
                ? "Only " + line.available + " available. Reduce the quantity."
                : "Unavailable. Remove this item to continue."}
            </Alert>
          )}
          <form
            className="actions basket-edit"
            onSubmit={(e) => {
              e.preventDefault();
              set(line.listingId, Number(quantity));
            }}
          >
            {line.available > 0 && (
              <>
                <Field
                  label="Quantity"
                  aria-label={"Quantity for " + line.name}
                  name="quantity"
                  type="number"
                  required
                  min={1}
                  max={line.available}
                  value={quantity}
                  disabled={busy}
                  onChange={(e) => change(e.target.value)}
                />
                <button
                  type="submit"
                  className="quiet"
                  disabled={busy || Number(quantity) === line.quantity}
                >
                  Update
                </button>
              </>
            )}
            <button
              type="button"
              className="quiet"
              disabled={busy}
              onClick={() => set(line.listingId, 0)}
            >
              Remove
            </button>
          </form>
        </>
      )}
    </div>
  );
}
function Times({ view, send, busy, pages, navigate }) {
  const [selected, choose] = useState("");
  const slot = view.slots.items.find((s) => s.id === selected);
  if (view.items.some((i) => i.quantity > i.available)) return null;
  return (
    <div className="stack">
      <fieldset className="stack basket-times" disabled={busy}>
        <legend>Choose pickup time</legend>
        <p>Campus cooperative shop · Nairobi time (EAT)</p>
        {!view.slots.items.length && (
          <p>No upcoming pickups on this page. Refresh the basket to check again.</p>
        )}
        {view.slots.items.map((s) => {
          const left = s.capacity - s.committed;
          return (
            <label key={s.id}>
              <input
                type="radio"
                name="pickup"
                value={s.id}
                disabled={!left}
                checked={selected === s.id}
                onChange={() => choose(s.id)}
              />
              <span>{windowLabel(s)}</span>
              <Status>{left ? left + " open" : "Full"}</Status>
            </label>
          );
        })}
      </fieldset>
      {(pages.length > 0 || view.slots.next) && (
        <div className="actions">
          {pages.length > 0 && (
            <button className="quiet" type="button" onClick={() => navigate(pages.slice(0, -1))}>
              Previous times
            </button>
          )}
          {view.slots.next && (
            <button
              className="quiet"
              type="button"
              onClick={() => navigate([...pages, view.slots.next])}
            >
              More times
            </button>
          )}
        </div>
      )}
      {slot && (
        <>
          <p>
            Hold these items for up to 15 minutes or until pickup starts, whichever comes first. No
            payment will be taken.
          </p>
          <Button
            type="button"
            disabled={busy}
            onClick={() =>
              send({
                action: "reserve",
                review: view.review,
                slotId: slot.id,
                startsAt: slot.startsAt,
                endsAt: slot.endsAt,
              })
            }
          >
            Reserve for <Money amount={view.total} />
          </Button>
        </>
      )}
    </div>
  );
}
export function BuyerMarket({ csrf }) {
  const heading = useRef(null);
  const pending = useRef();
  const [view, show] = useState();
  const [busy, wait] = useState(false);
  const [pages, navigate] = useState([]);
  const [paid, receipt] = useState();
  const [message, announce] = useState("");
  const [error, fail] = useState("");
  const [revision, refresh] = useState(0);
  const [drafts, edit] = useState({});
  const dirty = view?.items.some(
    (item) => Number(drafts[item.listingId] ?? item.quantity) !== item.quantity,
  );
  useEffect(() => {
    const controller = new AbortController();
    show(undefined);
    edit({});
    api
      .GET(path, {
        params: { query: { cursor: pages.at(-1) } },
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]),
      })
      .then(({ data }) => {
        if (!controller.signal.aborted)
          show(data ? { ...data, deadline: Date.now() + (data.hold?.remainingMs ?? 0) } : null);
      })
      .catch(() => {
        if (!controller.signal.aborted) show(null);
      });
    return () => controller.abort();
  }, [pages]);
  function reload() {
    navigate([]);
    refresh((n) => n + 1);
  }
  function refreshBasket() {
    heading.current.focus();
    fail("");
    announce("");
    reload();
  }
  function complete({ orderId, state }) {
    heading.current.focus();
    fail("");
    receipt(state === "PAID" ? orderId : null);
    announce(
      {
        PAID: "Simulated payment received.",
        CANCELLED: "Hold cancelled. Your basket is saved.",
        EXPIRED: "Hold expired. Choose another time.",
        FAILED: "Simulated payment failed. Choose a new pickup time to retry.",
      }[state],
    );
    reload();
  }
  async function send(input) {
    if (busy) return;
    receipt(null);
    const fingerprint = JSON.stringify(input);
    if (pending.current?.fingerprint !== fingerprint)
      pending.current = { fingerprint, key: crypto.randomUUID() };
    wait(true);
    fail("");
    announce("");
    heading.current.focus();
    try {
      const { data, error, response } = await api.POST(path, {
        params: { header: { "X-CSRF": csrf } },
        body: { ...input, key: pending.current.key },
        signal: AbortSignal.timeout(15000),
      });
      if (response.status >= 500) throw Error();
      pending.current = null;
      if (!data) fail(errors[error?.code] ?? "Check your buyer sign-in and try again.");
      else if (input.action === "set")
        announce(input.quantity ? "Basket updated." : "Item removed.");
      else if (input.action === "expire") announce("Hold expired. Choose another pickup time.");
      else announce("Pickup reserved. Your price is fixed until expiry.");
      reload();
    } catch {
      fail("Result unknown. Refresh the basket to check or retry the same action.");
    } finally {
      wait(false);
    }
  }
  function set(listingId, quantity) {
    send({ action: "set", listingId, quantity });
  }
  function purchase(item) {
    if (!view || view.hold) return null;
    const line = view.items.find((i) => i.listingId === item.id);
    return line ? (
      <button type="button" className="quiet" onClick={() => heading.current.focus()}>
        View basket · {line.quantity} added
      </button>
    ) : (
      <Button type="button" disabled={busy} onClick={() => set(item.id, 1)}>
        Add to basket
      </Button>
    );
  }
  return (
    <>
      <section className="panel stack" aria-labelledby="basket-title">
        <div className="actions">
          <h2 id="basket-title" tabIndex={-1} ref={heading}>
            Your basket
          </h2>
          <button type="button" disabled={busy} className="quiet" onClick={refreshBasket}>
            Refresh basket
          </button>
        </div>
        {message && <Alert error={message.startsWith("Simulated payment failed")}>{message}</Alert>}
        {paid && <Receipt key={paid} orderId={paid} success />}
        {error && <Alert error>{error}</Alert>}
        {view === null ? (
          <Alert error>Could not load your basket. Refresh or sign in again.</Alert>
        ) : !view ? (
          <output>Loading basket…</output>
        ) : !view.items.length ? (
          paid ? null : (
            <p>Add produce below to choose a pickup time.</p>
          )
        ) : (
          <div className="basket-review">
            <div className="stack">
              {view.items.map((item) => (
                <BasketLine
                  key={item.listingId}
                  line={item}
                  quantity={drafts[item.listingId] ?? String(item.quantity)}
                  change={(value) => edit((current) => ({ ...current, [item.listingId]: value }))}
                  held={!!view.hold}
                  set={set}
                  busy={busy}
                />
              ))}
              <div className="total">
                <strong>Basket total</strong>
                <Money amount={view.total} />
              </div>
            </div>
            {view.hold ? (
              <Hold
                csrf={csrf}
                complete={complete}
                total={view.total}
                recheck={refreshBasket}
                hold={view.hold}
                deadline={view.deadline}
                send={send}
                busy={busy}
              />
            ) : dirty ? (
              <output>Select Update to recalculate the total before choosing a pickup time.</output>
            ) : (
              <Times view={view} pages={pages} navigate={navigate} send={send} busy={busy} />
            )}
          </div>
        )}
      </section>
      <Market revision={revision} purchase={purchase} />
    </>
  );
}
