"use client";
import { useEffect, useState } from "react";
import { api, type components } from "@soko/client";
import { Button, Empty, Product, Status } from "@soko/ui";
import { ProduceBasket } from "./basket";

type Listing = components["schemas"]["MarketListing"];

function ListingTile({ item }: { item: Listing }) {
  const [failed, setFailed] = useState(false);
  return (
    <Product
      name={item.name}
      price={item.price}
      unit={item.unit}
      photo={failed ? undefined : item.photo}
      onPhotoError={() => setFailed(true)}
    >
      <div className="actions">
        {item.farm && <span>{item.farm}</span>}
        <span>Grade {item.grade}</span>
        <Status>{item.available ? item.available + " available" : "Sold out"}</Status>
        {item.photo === "/produce/tomatoes.jpg" && !failed && (
          <small className="photo-credit">
            <a href="https://commons.wikimedia.org/wiki/File:Tomato_je.jpg">Softeis</a> ·{" "}
            <a href="https://creativecommons.org/licenses/by-sa/3.0/">CC BY-SA 3.0</a>
          </small>
        )}
      </div>
    </Product>
  );
}

export function Market() {
  const [items, setItems] = useState<Listing[]>();
  const [failed, setFailed] = useState(false);
  const [search, setSearch] = useState("");
  const [available, setAvailable] = useState(false);
  useEffect(() => {
    if (items || failed) return;
    const controller = new AbortController();
    async function load() {
      try {
        const { data } = await api.GET("/api/v1/market", {
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]),
        });
        if (!data) throw Error();
        if (!controller.signal.aborted) setItems(data);
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      }
    }
    void load();
    return () => controller.abort();
  }, [items, failed]);

  function refresh() {
    setItems(undefined);
    setFailed(false);
  }
  if (failed)
    return (
      <div className="panel stack">
        <h2 id="workspace-title">Market unavailable</h2>
        <p role="alert">Could not load produce. Check your connection and try again.</p>
        <Button onClick={refresh}>Try again</Button>
      </div>
    );
  if (!items) return <output id="workspace-title">Loading campus produce…</output>;
  if (!items.length)
    return (
      <div className="market-empty">
        <ProduceBasket />
        <h2 id="workspace-title">No produce listed yet</h2>
        <p>Ordering is closed until the shop lists its next delivery.</p>
        <button type="button" className="text-link" onClick={refresh}>
          Refresh market
        </button>
      </div>
    );
  const query = search.trim().toLowerCase();
  const results = items.filter(
    (item) => (!available || item.available > 0) && item.name.toLowerCase().includes(query),
  );
  return (
    <>
      <div className="total">
        <h2 id="workspace-title">Shop produce</h2>
        <button type="button" className="text-link" onClick={refresh}>
          Refresh market
        </button>
      </div>
      <label>
        Search produce
        <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} />
      </label>
      <div className="actions">
        <label className="availability-filter">
          <input
            type="checkbox"
            checked={available}
            onChange={(e) => setAvailable(e.target.checked)}
          />
          In stock only
        </label>
        <output>
          {results.length} {results.length === 1 ? "product" : "products"}
        </output>
      </div>
      {results.length ? (
        <div className="produce-grid">
          {results.map((item) => (
            <ListingTile key={item.id} item={item} />
          ))}
        </div>
      ) : (
        <>
          <Empty>No produce matches your filters.</Empty>
          <Button
            onClick={() => {
              setSearch("");
              setAvailable(false);
            }}
          >
            Clear filters
          </Button>
        </>
      )}
    </>
  );
}
