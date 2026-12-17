"use client";
import { StockCounts } from "./counts";
import Image from "next/image";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { api, type components } from "@soko/client";
import { Alert, Button, Empty, Field, Money, Status, Wordmark } from "@soko/ui";
import type { ShopAccess } from "./receiving";
import { Incoming } from "./incoming";

type Card = components["schemas"]["ProductCard"];
type Input = components["schemas"]["ProductInput"];
type Photo = NonNullable<Input["photo"]>;
const photos: Record<Photo, string> = {
  "": "Use SokoCampus placeholder",
  "/produce/tomatoes.jpg": "Tomatoes",
  "/produce/carrots.jpg": "Carrots",
};
const errors: Record<string, string> = {
  INVALID_PRICE: "Enter a positive price with up to two decimal places.",
  INVALID_PHOTO: "Choose one of the local photos.",
  INVALID_DETAILS: "Complete all the product details.",
  NO_AVAILABLE_STOCK: "No stock is available. Keep this product off sale.",
  PRODUCT_CHANGED: "Someone updated this product. Refresh products and review their changes.",
  IDEMPOTENCY_CONFLICT: "Refresh products to check the last saved change.",
  PRODUCT_NOT_FOUND: "This product is no longer available. Refresh products.",
};

export function Shop({ access }: { access: ShopAccess }) {
  const sections = ["Incoming deliveries", "Products & prices", "Stock counts"] as const;
  const [section, show] = useState<(typeof sections)[number]>(sections[0]);
  return (
    <>
      <fieldset className="actions shop-switch" aria-label="Shop sections">
        {sections.map((label) => (
          <button
            key={label}
            type="button"
            className="quiet"
            aria-pressed={section === label}
            onClick={() => show(label)}
          >
            {label}
          </button>
        ))}
      </fieldset>
      {section === sections[0] ? (
        <Incoming access={access} />
      ) : section === sections[1] ? (
        <Products access={access} />
      ) : (
        <StockCounts access={access} />
      )}
    </>
  );
}

function Products({ access }: { access: ShopAccess }) {
  const [items, setItems] = useState<Card[]>();
  const [attempt, refresh] = useState(0);
  const [failed, fail] = useState(false);
  const [message, announce] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (attempt > 0) heading.current?.focus();
    const controller = new AbortController();
    async function load() {
      try {
        const { data } = await api.GET("/api/v1/shop/products", {
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]),
        });
        if (!data) throw Error();
        if (!controller.signal.aborted) setItems(data);
      } catch {
        if (!controller.signal.aborted) fail(true);
      }
    }
    void load();
    return () => controller.abort();
  }, [attempt]);
  function reload(message: string) {
    announce(message);
    setItems(undefined);
    fail(false);
    refresh((n) => n + 1);
  }
  return (
    <div className="panel stack">
      <div className="actions">
        <h2 id="workspace-title" tabIndex={-1} ref={heading}>
          Received products
        </h2>
        <button type="button" className="quiet" onClick={() => reload("")}>
          Refresh products
        </button>
      </div>
      {message && <Alert>{message}</Alert>}
      {failed ? (
        <Alert error>Unable to load products. Refresh products or sign in again.</Alert>
      ) : !items ? (
        <output>Loading products…</output>
      ) : !items.length ? (
        <Empty>Receive a delivery before setting up products and prices.</Empty>
      ) : (
        items.map((item) => (
          <ProductRow key={item.id} item={item} access={access} reload={reload} />
        ))
      )}
    </div>
  );
}

function ProductRow({
  item,
  access,
  reload,
}: {
  item: Card;
  access: ShopAccess;
  reload: (message: string) => void;
}) {
  const [action, edit] = useState<Input["action"]>();
  const [review, setReview] = useState<Input>();
  const [busy, pending] = useState(false);
  const [error, fail] = useState("");
  const [broken, markBroken] = useState("");
  const [photo, choose] = useState<Photo>(
    Object.hasOwn(photos, item.photo) ? (item.photo as Photo) : "",
  );
  const panel = useRef<HTMLElement>(null);
  const picture =
    action === "details" ? photo : Object.hasOwn(photos, item.photo) ? item.photo : "";
  function focus() {
    requestAnimationFrame(() =>
      panel.current
        ?.querySelector<HTMLElement>(
          "form input:not(:disabled),form button:not(:disabled),.edit-product",
        )
        ?.focus(),
    );
  }
  function reset() {
    edit(undefined);
    setReview(undefined);
    fail("");
    focus();
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!action || busy) return;
    fail("");
    if (!review) {
      const form = new FormData(event.currentTarget);
      const value = (key: string) => String(form.get(key) ?? "").trim();
      const base = { productId: item.id, version: item.version, key: crypto.randomUUID() };
      if (action === "details") {
        const name = value("name"),
          farm = value("farm"),
          grade = value("grade"),
          unit = value("unit");
        if (!name || !farm || !grade || !unit)
          return fail(errors.INVALID_DETAILS ?? "Enter product details.");
        setReview({ ...base, action, name, grade, unit, farm, photo });
      } else {
        const input = value("price");
        if (!/^(0|[1-9]\d{0,15})(\.\d{1,2})?$/.test(input) || !/[1-9]/.test(input))
          return fail(errors.INVALID_PRICE ?? "Check your price.");
        const [whole, fraction = ""] = input.split(".");
        setReview({
          ...base,
          action,
          price: whole + "." + fraction.padEnd(2, "0"),
          published: form.has("published"),
        });
      }
      focus();
      return;
    }
    pending(true);
    try {
      const { data, error, response } = await api.POST("/api/v1/shop/products", {
        params: { header: { "X-CSRF": access.csrf } },
        body: review,
        signal: AbortSignal.timeout(12000),
      });
      if (!data) {
        if (response.status >= 500) throw Error();
        const issue = error as { code?: string };
        fail(errors[issue?.code ?? ""] ?? "Check your account and sign in again.");
        setReview(undefined);
        focus();
        return;
      }
      reload(
        (review.name ?? item.name) +
          " saved. " +
          (data.published ? "Listed on Campus market." : "Off sale."),
      );
    } catch {
      fail(
        "Could not confirm the update. Retry the same confirmation or refresh products to check the saved result.",
      );
    } finally {
      pending(false);
    }
  }
  return (
    <article className="product-row stack" ref={panel}>
      <div className="product-identity">
        {picture && picture !== broken ? (
          <Image
            width={480}
            height={360}
            unoptimized
            className="crop"
            src={picture}
            alt={photos[picture as Photo] ?? item.name}
            onError={() => markBroken(picture)}
          />
        ) : (
          <div className="crop">
            <Wordmark />
            Photo unavailable
          </div>
        )}
        <div>
          <h3>{item.name}</h3>
          <p>
            {item.farm || "Farm label pending"} · Grade {item.grade} · {item.unit}
          </p>
          <Status>
            {!item.price
              ? "Unpriced"
              : !item.published
                ? "Off sale"
                : item.available
                  ? "Listed"
                  : "Unavailable"}
          </Status>
          {item.price && (
            <p>
              <Money amount={item.price} /> per {item.unit}
            </p>
          )}
        </div>
      </div>
      <div className="stock-summary">
        <span>{item.onHand} on hand</span>
        <span>{item.reserved} reserved</span>
        <strong>{item.available} available</strong>
      </div>
      {!action ? (
        <div className="actions">
          {access.staff && (
            <button
              type="button"
              className="quiet edit-product"
              onClick={() => {
                choose(Object.hasOwn(photos, item.photo) ? (item.photo as Photo) : "");
                edit("details");
                focus();
              }}
            >
              Edit product
            </button>
          )}
          {access.treasurer && (
            <button
              type="button"
              className="action edit-product"
              onClick={() => {
                edit("price");
                focus();
              }}
            >
              {item.price ? "Manage price" : "Set price"}
            </button>
          )}
        </div>
      ) : (
        <form className="stack" onSubmit={submit}>
          <fieldset disabled={busy || !!review} className="stack">
            {action === "details" ? (
              <>
                <Field
                  name="name"
                  label="Market name"
                  required
                  defaultValue={item.name}
                  maxLength={120}
                />
                <Field
                  name="farm"
                  label="Public farm name"
                  required
                  defaultValue={item.farm}
                  maxLength={120}
                />
                <div className="receive-counts">
                  <Field
                    name="grade"
                    label="Grade"
                    required
                    defaultValue={item.grade}
                    maxLength={120}
                  />
                  <Field
                    name="unit"
                    label="Unit label"
                    required
                    defaultValue={item.unit}
                    maxLength={120}
                  />
                </div>
                <p>
                  One sale unit must match one received unit. Changing the name, grade or unit takes
                  a listing off sale until the treasurer confirms its price.
                </p>
                <label>
                  Produce photo
                  <select value={photo} onChange={(event) => choose(event.target.value as Photo)}>
                    {Object.entries(photos).map(([path, label]) => (
                      <option key={path} value={path}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
              </>
            ) : (
              <>
                <Field
                  name="price"
                  label={"Selling price per " + item.unit + " (KSh)"}
                  inputMode="decimal"
                  required
                  defaultValue={item.price ?? ""}
                  maxLength={19}
                />
                <label className="availability-filter">
                  <input
                    type="checkbox"
                    name="published"
                    disabled={!item.available}
                    defaultChecked={item.published && item.available > 0}
                  />
                  List on Campus market
                </label>
                {!item.available && <p>Stock must be available to publish.</p>}
              </>
            )}
          </fieldset>
          {review && (
            <output className="notice">
              {action === "price" && review.price ? (
                <>
                  {review.published ? "List" : "Keep off sale"} · {item.name} ·{" "}
                  <Money amount={review.price} /> per {item.unit}. Existing orders keep their
                  prices.
                </>
              ) : (
                <>
                  Save these public details for {item.available} available units. The original
                  supply terms will stay unchanged.
                </>
              )}
            </output>
          )}
          {error && <Alert error>{error}</Alert>}
          <div className="actions">
            <Button type="submit" disabled={busy}>
              {busy
                ? "Saving…"
                : review
                  ? action === "price"
                    ? "Confirm price"
                    : "Save product"
                  : action === "price"
                    ? "Review price"
                    : "Review product"}
            </Button>
            {review && (
              <button
                type="button"
                className="quiet"
                disabled={busy}
                onClick={() => {
                  setReview(undefined);
                  fail("");
                  focus();
                }}
              >
                Edit details
              </button>
            )}
            <button type="button" className="quiet" disabled={busy} onClick={reset}>
              Cancel
            </button>
          </div>
        </form>
      )}
    </article>
  );
}
