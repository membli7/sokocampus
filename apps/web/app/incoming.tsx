"use client";

import { useEffect, useState } from "react";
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
          <Status>Paid · Awaiting goods</Status>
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
  return <DeliveryList key={attempt} retry={() => retry((value) => value + 1)} />;
}
function DeliveryList({ retry }: { retry: () => void }) {
  const [rows, setRows] = useState<Line[]>();
  const [problem, setProblem] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const { data, response } = await api.GET("/api/v1/shop/incoming", {
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]),
        });
        if (controller.signal.aborted) return;
        if (response.status === 401 || response.status === 403)
          return setProblem("Sign in again with an active shop account.");
        if (!data) throw Error();
        setRows(data);
      } catch {
        if (!controller.signal.aborted)
          setProblem("Could not load deliveries. Check your connection and try again.");
      }
    }
    void load();
    return () => controller.abort();
  }, []);
  return (
    <div className="panel stack">
      <h2 id="workspace-title">Incoming deliveries</h2>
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
        <Empty>No deliveries due. Paid orders with outstanding units will appear here.</Empty>
      ) : (
        <>
          <p>Select a delivery to review the quantities before receiving goods.</p>
          {rows.map((line) => (
            <Delivery key={line.id} line={line} />
          ))}
        </>
      )}
    </div>
  );
}
