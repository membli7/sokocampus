"use client";

import { useEffect, useRef, useState } from "react";
import { api, type components } from "@soko/client";
import { Button, Empty, Status } from "@soko/ui";

type Line = components["schemas"]["IncomingLine"];
function Delivery({ line }: { line: Line }) {
  return (
    <details className="delivery">
      <summary>
        <span>
          <strong>{line.product}</strong>
          <span>
            {line.supplier} · Grade {line.grade} ·{" "}
            <span className="delivery-ref">{line.reference}</span>
          </span>
        </span>
        <span className="due">
          <strong>
            {line.outstanding} of {line.ordered}
          </strong>
          <span>{line.unit === "box" ? "Boxes due" : `Due (${line.unit})`}</span>
        </span>
        <svg
          width="20"
          height="20"
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          aria-hidden="true"
        >
          <path d="m5 8 5 5 5-5" />
        </svg>
      </summary>
      <div className="stack delivery-info">
        <div>
          <Status>{line.received ? "Paid · Partially received" : "Paid · Awaiting goods"}</Status>
        </div>
        <dl>
          {[
            ["Ordered", line.ordered],
            ["Received", line.received],
            ["Refunded", line.refunded],
            ["Outstanding", line.outstanding],
          ].map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        <p>
          Check the product, grade and quantity against the delivery note. Stock stays off sale
          until receipt and pricing.
        </p>
      </div>
    </details>
  );
}

export function Incoming() {
  const [attempt, retry] = useState(0);
  const [history, setHistory] = useState<string[]>([]);
  const interacted = useRef(false);
  const cursor = history.at(-1);
  return (
    <DeliveryList
      key={attempt + ":" + cursor}
      cursor={cursor}
      focusHeading={interacted.current}
      retry={() => {
        interacted.current = true;
        retry((value) => value + 1);
      }}
      previous={() => {
        interacted.current = true;
        setHistory(history.slice(0, -1));
      }}
      advance={(id) => {
        interacted.current = true;
        setHistory([...history, id]);
      }}
    />
  );
}
function DeliveryList({
  focusHeading,
  retry,
  cursor,
  previous,
  advance,
}: {
  focusHeading: boolean;
  retry: () => void;
  cursor?: string;
  previous: () => void;
  advance: (id: string) => void;
}) {
  const title = useRef<HTMLHeadingElement>(null);
  const [next, setNext] = useState<string | null>(null);
  const [rows, setRows] = useState<Line[]>();
  const [problem, setProblem] = useState("");
  useEffect(() => {
    if (focusHeading) title.current?.focus();
    const controller = new AbortController();
    async function load() {
      try {
        const { data, response } = await api.GET("/api/v1/shop/incoming", {
          params: { query: { cursor } },
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]),
        });
        if (controller.signal.aborted) return;
        if (response.status === 401 || response.status === 403)
          return setProblem("Sign in again with an active shop account.");
        if (!data) throw Error();
        setNext(response.headers.get("X-Next-Cursor"));
        setRows(data);
      } catch {
        if (!controller.signal.aborted)
          setProblem("Could not load deliveries. Check your connection and try again.");
      }
    }
    void load();
    return () => controller.abort();
  }, [cursor, focusHeading]);
  return (
    <div className="panel stack">
      <h2 ref={title} tabIndex={-1} id="workspace-title">
        Incoming deliveries
      </h2>
      {problem ? (
        <>
          <p role="alert" className="notice error">
            {problem}
          </p>
          <Button onClick={retry}>Try again</Button>
        </>
      ) : !rows ? (
        <output>Loading deliveries…</output>
      ) : !rows.length ? (
        <Empty>
          {cursor
            ? "No more deliveries due."
            : "No deliveries due. Paid orders with outstanding units will appear here."}
        </Empty>
      ) : (
        <>
          <p>Select a delivery to compare ordered and outstanding quantities.</p>
          {rows.map((line) => (
            <Delivery key={line.id} line={line} />
          ))}
        </>
      )}
      {cursor && <Button onClick={previous}>Previous deliveries</Button>}
      {next && <Button onClick={() => advance(next)}>Next deliveries</Button>}
    </div>
  );
}
