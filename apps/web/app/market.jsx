"use client";
import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { api } from "@soko/client";
import { Button, Empty, Money, Product, Status } from "@soko/ui";
import { ProduceBasket } from "./basket";
function weeklyPick(items) {
  const available = items.filter((item) => item.available > 0);
  if (!available.length) return undefined;
  const boxes = available.filter((item) => /^(box|crate)$/i.test(item.unit));
  const pool = boxes.length ? boxes : available;
  const pictured = pool.filter((item) => item.photo);
  const choices = pictured.length ? pictured : pool;
  // Monday boundary in Nairobi. 5 January 1970 was a Monday.
  const week = Math.floor((Date.now() - Date.UTC(1970, 0, 4, 21)) / 604800000);
  return choices[week % choices.length];
}
function Feature({ item, purchase }) {
  const [failed, markFailed] = useState(false);
  const [open, setOpen] = useState(false);
  return (
    <section className="weekly-pick" aria-labelledby="pick-name">
      <div className="pick-photo">
        {item.photo && !failed ? (
          <Image
            src={item.photo}
            alt={item.name}
            fill
            unoptimized
            loading="eager"
            onError={() => markFailed(true)}
          />
        ) : (
          <div className="pick-fallback">
            <ProduceBasket />
            <span>Photo unavailable</span>
          </div>
        )}
      </div>
      <div className="pick-copy">
        <span className="pick-label">
          {/^(box|crate)$/i.test(item.unit) ? "This week’s box" : "This week’s pick"}
        </span>
        <h2 id="pick-name">{item.name}</h2>
        <p>
          {item.farm || "Campus cooperative"} · Grade {item.grade}
        </p>
        <div className="pick-price">
          <Money amount={item.price} /> per {item.unit}
        </div>
        <div className="pick-point">
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            aria-hidden="true"
          >
            <path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z" />
            <circle cx="12" cy="10" r="3" />
          </svg>
          Campus cooperative shop
        </div>
        {purchase ? (
          purchase(item)
        ) : (
          <>
            <Button
              type="button"
              aria-expanded={open}
              aria-controls="pickup-info"
              onClick={() => setOpen(!open)}
            >
              Choose pickup time
            </Button>
            <p id="pickup-info" hidden={!open}>
              Sign in as a buyer to add produce and choose a time. No stock has been reserved.
            </p>
          </>
        )}
      </div>
    </section>
  );
}
function ListingTile({ item, showAvailable, purchase }) {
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
      </div>
      {item.available > 0 && purchase?.(item)}
      {!item.available && showAvailable && (
        <button className="text-link" type="button" onClick={showAvailable}>
          See available produce
        </button>
      )}
    </Product>
  );
}
export function Market({ purchase, revision = 0 }) {
  const searchBox = useRef(null);
  const [attempt, retry] = useState(0);

  const [result, setResult] = useState();
  const items =
    result?.revision === revision && result.attempt === attempt ? result.items : undefined;
  const failed = items === null;
  const [search, setSearch] = useState("");
  const [available, setAvailable] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const { data } = await api.GET("/api/v1/market", {
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]),
        });
        if (!data) throw Error();
        if (!controller.signal.aborted) setResult({ items: data, revision, attempt });
      } catch {
        if (!controller.signal.aborted) setResult({ items: null, revision, attempt });
      }
    }
    void load();
    return () => controller.abort();
  }, [attempt, revision]);
  function refresh() {
    retry((value) => value + 1);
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
    (item) =>
      (!available || item.available > 0) &&
      [item.name, item.farm, item.grade, item.unit].some((text) =>
        text?.toLowerCase().includes(query),
      ),
  );
  const pick = weeklyPick(items);
  function filters(inStock) {
    setAvailable(inStock);
    setSearch("");
    searchBox.current?.focus();
  }
  return (
    <>
      {!query && !available && pick && <Feature purchase={purchase} key={pick.id} item={pick} />}
      {!pick && (
        <p className="notice">
          All produce is sold out. Refresh the market to check for new stock.
        </p>
      )}
      <div className="market-tools">
        <div className="market-title">
          <h2 id="workspace-title">Shop produce</h2>
          <button type="button" className="text-link" onClick={refresh}>
            Refresh market
          </button>
        </div>
        <div className="market-filters">
          <label>
            Search produce
            <input
              ref={searchBox}
              type="search"
              placeholder="Product, farm, grade or unit"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </label>
          <label className="availability-filter">
            <input
              type="checkbox"
              checked={available}
              onChange={(event) => setAvailable(event.target.checked)}
            />
            In stock only
          </label>
          <output>
            {results.length} {results.length === 1 ? "product" : "products"}
          </output>
          {(search || available) && (
            <button type="button" className="text-link" onClick={() => filters(false)}>
              Clear filters
            </button>
          )}
        </div>
      </div>
      {results.length ? (
        <div className="produce-grid">
          {results.map((item) => (
            <ListingTile
              purchase={purchase}
              key={item.id}
              item={item}
              showAvailable={pick ? () => filters(true) : undefined}
            />
          ))}
        </div>
      ) : (
        <Empty>No produce matches your filters.</Empty>
      )}
      {(results.some((item) => item.photo === "/produce/tomatoes.jpg") ||
        (!query && !available && pick?.photo === "/produce/tomatoes.jpg")) && (
        <p className="photo-credit">
          Tomato photo by{" "}
          <a href="https://commons.wikimedia.org/wiki/File:Tomato_je.jpg">Softeis</a> ·{" "}
          <a href="https://creativecommons.org/licenses/by-sa/3.0/">CC BY-SA 3.0</a>
        </p>
      )}
    </>
  );
}
