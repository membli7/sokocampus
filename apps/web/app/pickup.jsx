"use client";
import { useState, useEffect, useRef } from "react";
import { api } from "@soko/client";
import { Alert, Button, Empty, Field, Status } from "@soko/ui";

const path = "/api/v1/shop/slots";
const issues = {
  SLOT_BOOKED: "Keep booked times unchanged and allow space for every committed order.",
  SLOT_EXISTS: "A pickup already starts at that time. Choose another start.",
  SLOT_PAST: "Choose a future start in Nairobi time.",
  SLOT_UNAVAILABLE: "This time is no longer available. Refresh the schedule.",
  INVALID_WINDOW: "Choose an end after the start.",
  INVALID_QUANTITY: "Enter a positive whole number of orders.",
};
const display = new Intl.DateTimeFormat("en-KE", {
  timeZone: "Africa/Nairobi",
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
function local(value) {
  return value ? new Date(Date.parse(value) + 3 * 3600000).toISOString().slice(0, 16) : "";
}
function utc(value) {
  return new Date(value + "+03:00").toISOString().replace(".000Z", "Z");
}
export function PickupTimes({ access }) {
  const [editing, edit] = useState();
  const [pages, navigate] = useState([]);
  const [result, setResult] = useState();
  const [message, announce] = useState("");
  const [error, fail] = useState("");
  const [busy, wait] = useState(false);
  const retry = useRef();
  const heading = useRef();
  const cursor = pages.at(-1);
  useEffect(() => {
    const controller = new AbortController();
    setResult(undefined);
    api
      .GET(path, {
        params: { query: { cursor: pages.at(-1) } },
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]),
      })
      .then(({ data }) => {
        if (!controller.signal.aborted) setResult(data ?? null);
      })
      .catch(() => {
        if (!controller.signal.aborted) setResult(null);
      });
    return () => controller.abort();
  }, [pages]);
  function select(slot) {
    edit(slot);
    fail("");
    announce("");
    heading.current.focus();
  }
  async function submit(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const input = {
      id: editing?.id,
      startsAt: utc(form.get("start")),
      endsAt: utc(form.get("end")),
      capacity: Number(form.get("capacity")),
    };
    const fingerprint = JSON.stringify(input);
    if (retry.current?.fingerprint !== fingerprint)
      retry.current = { fingerprint, key: crypto.randomUUID() };
    wait(true);
    fail("");
    announce("");
    try {
      const { response, error, data } = await api.POST(path, {
        params: { header: { "X-CSRF": access.csrf } },
        body: { ...input, key: retry.current.key },
        signal: AbortSignal.timeout(15000),
      });
      if (response.status >= 500) throw Error();
      if (!data) return fail(issues[error?.code] ?? "Check the details and your staff sign-in.");
      retry.current = null;
      event.target.reset();
      select(undefined);
      announce(
        "Pickup saved for " +
          display.formatRange(new Date(input.startsAt), new Date(input.endsAt)) +
          ".",
      );
      navigate([]);
    } catch {
      fail("Save result unknown. Retry with the same details or refresh the schedule.");
    } finally {
      wait(false);
    }
  }
  return (
    <section className="panel stack">
      <h2 id="workspace-title" tabIndex={-1} ref={heading}>
        Pickup times
      </h2>
      <p>Campus cooperative shop · Nairobi time (EAT). Each order takes one place.</p>
      <form key={editing?.id ?? "new"} onSubmit={submit} className="stack">
        <h3>{editing ? "Edit pickup" : "Add pickup"}</h3>
        {editing?.committed > 0 && (
          <p>Booked times are fixed. Capacity must cover {editing.committed} orders.</p>
        )}
        <div className="pickup-fields">
          <Field
            label="Starts"
            name="start"
            type="datetime-local"
            required
            readOnly={busy || !!editing?.committed}
            defaultValue={local(editing?.startsAt)}
          />
          <Field
            label="Ends"
            name="end"
            type="datetime-local"
            required
            readOnly={busy || !!editing?.committed}
            defaultValue={local(editing?.endsAt)}
          />
          <Field
            label="Capacity (orders)"
            name="capacity"
            type="number"
            required
            min={editing?.committed || 1}
            max={2147483647}
            readOnly={busy}
            defaultValue={editing?.capacity ?? 1}
          />
        </div>
        {error && <Alert error>{error}</Alert>}
        <div className="actions">
          <Button type="submit" disabled={busy}>
            {busy ? "Saving…" : editing ? "Save changes" : "Add pickup time"}
          </Button>
          {editing && (
            <button
              className="quiet"
              type="button"
              disabled={busy}
              onClick={() => select(undefined)}
            >
              Cancel edit
            </button>
          )}
        </div>
      </form>
      {message && <Alert>{message}</Alert>}
      <div className="actions">
        <h3>Upcoming pickups</h3>
        <button className="quiet" type="button" onClick={() => navigate([])}>
          Refresh schedule
        </button>
      </div>
      {result === null ? (
        <Alert error>Refresh the schedule or sign in again.</Alert>
      ) : !result ? (
        <output>Loading times…</output>
      ) : !result.items.length ? (
        <Empty>No upcoming times on this page.</Empty>
      ) : (
        result.items.map((slot) => (
          <div key={slot.id} className="product-row actions">
            <div>
              <strong>{display.formatRange(new Date(slot.startsAt), new Date(slot.endsAt))}</strong>
              <p>
                {slot.committed} of {slot.capacity} booked
              </p>
            </div>
            <Status>
              {slot.capacity === slot.committed ? "Full" : slot.capacity - slot.committed + " open"}
            </Status>
            <button
              type="button"
              disabled={busy}
              className="quiet"
              onClick={() => select(slot)}
              aria-label={"Edit " + display.format(new Date(slot.startsAt))}
            >
              Edit
            </button>
          </div>
        ))
      )}
      <div className="actions">
        {cursor && (
          <button type="button" className="quiet" onClick={() => navigate(pages.slice(0, -1))}>
            Previous times
          </button>
        )}
        {result?.next && (
          <button type="button" className="quiet" onClick={() => navigate([...pages, result.next])}>
            More times
          </button>
        )}
      </div>
    </section>
  );
}
