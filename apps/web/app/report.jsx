"use client";
import { useState, useRef, useEffect } from "react";
import { api } from "@soko/client";
import { Alert, Button, Money, Empty, Field } from "@soko/ui";
import { Expenses } from "./expenses";

const path = "/api/v1/shop/report";
const date = new Intl.DateTimeFormat("en-KE", {
  timeZone: "Africa/Nairobi",
  dateStyle: "medium",
  timeStyle: "short",
});
const names = {
  sales: "Sales",
  cost: "Cost of goods sold",
  gross: "Gross profit",
  losses: "Stock losses",
  expenses: "Operating expenses",
  operating: "Operating profit",
  inventory: "Inventory value",
  reserved: "Reserved units",
  available: "Available units",
  paused: "Paused units",
  prepaid: "Prepaid orders",
  retained: "Retained profit",
  cash: "Cash",
  spendable: "Spendable cash",
  deposits: "Customer deposits",
  advances: "Supplier advances",
  projected: "Projected gross profit",
};
const events = {
  RECEIVE: "Goods received",
  RESERVE: "Reservation",
  RELEASE: "Released",
  CONSUME: "Collection",
  LOSS: "Stock loss",
  expense: "Expense",
  expenseReversal: "Expense reversal",
  capital: "Opening capital",
  purchase: "Supplier advance",
  receive: "Delivery journal",
  supplierRefund: "Supplier refund",
  deposit: "Prepayment",
  sale: "Sales journal",
  cost: "Cost journal",
  refund: "Buyer refund",
  loss: "Loss journal",
};
const sources = {
  sales: "sales",
  gross: "sales",
  cost: "sales",
  losses: "losses",
  operating: "profit",
  expenses: "expensePeriod",
  cash: "cash",
  spendable: "closing",
  deposits: "deposits",
  prepaid: "deposits",
  retained: "retained",
  advances: "advances",
  available: "stock",
  reserved: "stock",
  inventory: "stock",
  paused: "stock",
};
const headings = {
  period: "Period records",
  closing: "Closing balance records",
  expenses: "Cooperative expense history",
  sales: "Collections and costs",
  losses: "Stock losses",
  profit: "Operating profit records",
  stock: "Stock movements",
  expensePeriod: "Period expenses",
  cash: "Cash entries",
  deposits: "Customer deposit entries",
  retained: "Retained profit entries",
  advances: "Supplier advance entries",
};
function Figures({ title, keys, values, view }) {
  return (
    <section className="report-group">
      <h3>{title}</h3>
      <dl>
        {keys.map((k) => (
          <div key={k}>
            <dt>
              <button type="button" className="metric-source" onClick={() => view(sources[k])}>
                {names[k]}
              </button>
            </dt>
            <dd>{typeof values[k] === "number" ? values[k] : <Money amount={values[k]} />}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
export function Report({ access, queue }) {
  const [query, apply] = useState({});
  const [result, set] = useState();
  const [loading, wait] = useState(true);
  const [error, fail] = useState("");
  const [pages, navigate] = useState([]);
  const [scope, select] = useState("period");
  const [exporting, download] = useState(false);
  const [saved, announce] = useState();
  const [reverse, correct] = useState();
  const records = useRef();
  const expense = useRef();
  const filters = useRef();
  useEffect(() => {
    const controller = new AbortController();
    wait(true);
    fail("");
    api
      .GET(path, {
        params: { query: { ...query, scope, cursor: pages.at(-1) } },
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]),
      })
      .then(({ data }) => {
        if (controller.signal.aborted) return;
        if (data) set(data);
        else fail("Report unavailable. Check the dates and your access, then retry.");
      })
      .catch(() => {
        if (!controller.signal.aborted)
          fail("Could not load the report. Check the connection and retry.");
      })
      .finally(() => {
        if (!controller.signal.aborted) wait(false);
      });
    return () => controller.abort();
  }, [query, pages, scope]);
  function view(next) {
    select(next);
    navigate([]);
    records.current?.focus();
  }
  async function exportCsv() {
    download(true);
    try {
      const { data, response } = await api.GET(path, {
        params: { query: { ...query, scope, format: "csv" } },
        parseAs: "text",
        signal: AbortSignal.timeout(15000),
      });
      if (!response.ok || !response.headers.get("content-type")?.startsWith("text/csv"))
        throw Error();
      const url = URL.createObjectURL(new Blob([data], { type: "text/csv" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = "shop-report-" + result.to + ".csv";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      fail("Export failed. Reload the report and try again.");
    } finally {
      download(false);
    }
  }
  const totals = result?.summary;
  const batch = result?.batch;
  const period = result?.from + " – " + result?.to + " · Nairobi";
  const choices = result?.batches ?? [];
  return (
    <section className="panel stack report" aria-busy={loading}>
      <div className="actions">
        <h2 id="workspace-title" tabIndex={-1}>
          Shop report
        </h2>
        <button
          type="button"
          className="quiet"
          disabled={loading || !result || !!error || exporting}
          onClick={exportCsv}
        >
          {exporting ? "Preparing CSV…" : "Export CSV"}
        </button>
      </div>
      <form
        ref={filters}
        className="report-filters"
        onSubmit={(event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          apply(Object.fromEntries([...data].filter(([, value]) => value)));
          navigate([]);
          select("period");
        }}
      >
        <Field type="date" name="from" label="From" />
        <Field type="date" name="to" label="Through" />
        <div>
          <label htmlFor="report-batch">Batch</label>
          <select id="report-batch" name="batch">
            <option value="">All batches</option>
            {choices.map((b) => (
              <option key={b.id} value={b.id}>
                {b.reference} · {b.id.slice(0, 8)}
              </option>
            ))}
          </select>
        </div>
        <Button type="submit" disabled={loading}>
          Apply filters
        </Button>
        <button
          type="button"
          className="quiet"
          onClick={() => {
            filters.current.reset();
            apply({});
            navigate([]);
            select("period");
          }}
        >
          Reset
        </button>
      </form>
      {error && (
        <Alert error>
          {error}{" "}
          <button className="quiet" type="button" onClick={() => navigate([...pages])}>
            Retry report
          </button>
        </Alert>
      )}
      {loading && <output>Loading report…</output>}
      {result && !error && (
        <>
          <div className="stack report-summary">
            <div className="report-lead">
              <div>
                <h3>{batch ? "Batch gross profit" : "Gross profit"}</h3>
                <p>{period}</p>
              </div>
              <Money amount={totals.gross} />
            </div>
            {batch && (
              <p>
                Batch {choices.find((b) => b.id === batch)?.reference} · {batch}
              </p>
            )}
            {!result.activity && (
              <Empty>No activity in this period. Closing balances include earlier records.</Empty>
            )}
            <div className="report-grid">
              <Figures
                title="Period results"
                keys={
                  batch
                    ? ["sales", "cost", "gross", "losses"]
                    : ["sales", "cost", "gross", "losses", "expenses", "operating"]
                }
                values={totals}
                view={view}
              />
              <Figures
                title="Closing stock"
                keys={["available", "reserved", "paused", "inventory"]}
                values={totals}
                view={view}
              />
              <Figures
                title="Cooperative balances"
                keys={["cash", "deposits", "prepaid", "spendable", "advances", "retained"]}
                values={totals}
                view={view}
              />
            </div>
          </div>
          {totals.spendable.startsWith("-") && (
            <Alert error>
              Cash discrepancy. Spending is blocked until the shortfall is resolved.
            </Alert>
          )}
          {batch && (
            <p>
              <button type="button" className="metric-source" onClick={() => view("expensePeriod")}>
                Cooperative expenses for this period
              </button>{" "}
              · <Money amount={totals.expenses} />. Expenses are unallocated. Clear the batch filter
              for operating profit.
            </p>
          )}
          <p>
            Closing balances through {result.to} EAT. Prepayments stay in customer deposits until
            collection or refund.
          </p>
          <div className="actions">
            <button type="button" className="quiet" onClick={() => view("period")}>
              View calculation
            </button>
            <button type="button" className="quiet" onClick={() => view("closing")}>
              Trace closing balances
            </button>
            <button type="button" className="quiet" onClick={() => view("expenses")}>
              Expense history
            </button>
          </div>
          <div className="report-group">
            <h3>Projected returns</h3>
            <p>
              <Money amount={totals.projected} /> potential gross profit on available closing stock
              at current listed prices. Excludes {totals.unpriced} unlisted units. No projected
              amount is included in sales.
            </p>
          </div>
          <div className="report-group">
            <div className="actions">
              <h3>Upcoming campus pickups</h3>
              {access.staff && (
                <button className="quiet" type="button" onClick={queue}>
                  Open pickup queue
                </button>
              )}
            </div>
            {result.upcoming.length ? (
              result.upcoming.map((s) => (
                <p key={s.startsAt}>
                  {date.format(new Date(s.startsAt))} EAT · {s.orders} prepaid{" "}
                  {s.orders === 1 ? "order" : "orders"}
                </p>
              ))
            ) : (
              <p>No upcoming prepaid pickups.</p>
            )}
          </div>
        </>
      )}
      {access.treasurer && (
        <div ref={expense} tabIndex={-1}>
          {saved && (
            <Alert>
              {saved.message} Cash after posting <Money amount={saved.cash} />
            </Alert>
          )}
          <Expenses
            key={reverse?.expenseId ?? "new"}
            original={reverse}
            csrf={access.csrf}
            done={(message, cash) => {
              announce({ message, cash });
              correct(undefined);
              navigate([]);
              expense.current.focus();
            }}
            cancel={() => correct(undefined)}
          />
        </div>
      )}
      {result && !error && (
        <section className="stack">
          <h3 tabIndex={-1} ref={records}>
            {headings[scope]}
          </h3>
          <p>
            {["period", "profit", "expensePeriod", "sales", "losses"].includes(scope)
              ? period
              : "All entries through " + result.to + " EAT"}
            . CSV includes the summary and all pages of this selection.
          </p>
          <p>
            Collection rows show selling price and allocated cost. Journal rows show the matching
            entries. Count each amount once.
          </p>
          {loading ? (
            <output>Loading records…</output>
          ) : (
            <>
              {" "}
              {!result.items.length && <Empty>No matching records.</Empty>}
              {result.items.map((item) => (
                <details className="report-entry" key={item.id}>
                  <summary>
                    <span>
                      {events[item.kind] ?? item.kind} · {date.format(new Date(item.at))}
                    </span>{" "}
                    <Money amount={item.kind === "CONSUME" ? item.sale : item.amount} />
                  </summary>
                  <div className="stack">
                    <p>
                      {item.batchId ? "Movement" : "Journal"} {item.id}
                    </p>
                    {item.batchId ? (
                      <>
                        <p>
                          {item.quantity} units · Allocated cost <Money amount={item.amount} />
                        </p>
                        <p>Batch {item.batchId}</p>
                        {item.price && (
                          <p>
                            Current listed price <Money amount={item.price} /> per unit
                          </p>
                        )}
                        <button
                          className="quiet"
                          type="button"
                          onClick={() => {
                            filters.current.elements.namedItem("batch").value = item.batchId;
                            filters.current.requestSubmit();
                            filters.current.scrollIntoView();
                          }}
                        >
                          Show this batch
                        </button>
                      </>
                    ) : (
                      <p>
                        Debit {item.debit} · Credit {item.credit}
                      </p>
                    )}
                    {item.original && <p>Reverses journal {item.original}</p>}
                    {item.kind === "capital" && <p>Member details are restricted.</p>}
                    {item.expenseId && (
                      <>
                        <p>
                          {item.category} · {item.reference}
                        </p>
                        <p>{item.reason}</p>
                        {item.reversed ? (
                          <p>Reversed by {item.reversed}</p>
                        ) : (
                          item.kind === "expense" && (
                            <button
                              className="quiet danger"
                              type="button"
                              onClick={() => {
                                announce(undefined);
                                correct(item);
                                expense.current.focus();
                              }}
                            >
                              Reverse expense
                            </button>
                          )
                        )}
                      </>
                    )}
                  </div>
                </details>
              ))}
              <div className="actions">
                {pages.length > 0 && (
                  <button
                    className="quiet"
                    type="button"
                    onClick={() => {
                      navigate(pages.slice(0, -1));
                      records.current.focus();
                    }}
                  >
                    Previous records
                  </button>
                )}
                {result.next && (
                  <button
                    className="quiet"
                    type="button"
                    onClick={() => {
                      navigate([...pages, result.next]);
                      records.current.focus();
                    }}
                  >
                    More records
                  </button>
                )}
              </div>
            </>
          )}
        </section>
      )}
    </section>
  );
}
