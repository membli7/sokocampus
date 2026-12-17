"use client";
import type { ComponentProps, ReactNode } from "react";
import { Wordmark } from "./index";
export function HeaderMenu({ children }: { children: ReactNode }) {
  return (
    <details
      name="header-menu"
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !event.currentTarget.open) return;
        event.currentTarget.open = false;
        event.currentTarget.querySelector("summary")?.focus();
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
      }}
    >
      {children}
    </details>
  );
}
export function Header({
  links,
  current,
  account,
}: {
  links: string[];
  current: string;
  account: ReactNode;
}) {
  return (
    <header>
      <div className="wrap bar">
        <Wordmark />
        <nav aria-label="Main">
          {links.map((label) => (
            <a
              key={label}
              href={label === "Campus market" ? "/" : "/?view=" + encodeURIComponent(label)}
              aria-current={label === current ? "page" : undefined}
            >
              {label}
            </a>
          ))}
        </nav>
        <HeaderMenu>
          <summary>Menu</summary>
          <div className="popover">
            {links.map((label) => (
              <a
                key={label}
                href={label === "Campus market" ? "/" : "/?view=" + encodeURIComponent(label)}
                aria-current={label === current ? "page" : undefined}
              >
                {label}
              </a>
            ))}
          </div>
        </HeaderMenu>
        <div className="account">{account}</div>
      </div>
    </header>
  );
}
export function Heading({ title, detail }: { title: string; detail: string }) {
  return (
    <div className="heading">
      <h1 tabIndex={-1}>{title}</h1>
      <p>{detail}</p>
    </div>
  );
}
export function Field({
  label,
  error,
  ...props
}: ComponentProps<"input"> & { label: string; error?: string; name: string }) {
  return (
    <label>
      {label}
      <input
        {...props}
        aria-invalid={!!error}
        aria-describedby={error ? props.name + "-error" : props["aria-describedby"]}
      />
      {error && <small id={props.name + "-error"}>{error}</small>}
    </label>
  );
}
export function Alert({ children, error = false }: { children: ReactNode; error?: boolean }) {
  return (
    <div className={error ? "notice error" : "notice"} role={error ? "alert" : "status"}>
      {error ? "⚠ " : "✓ "}
      {children}
    </div>
  );
}
export function Status({ children }: { children: ReactNode }) {
  return <span className="badge">{children}</span>;
}
export function Money({ amount }: { amount: string }) {
  const [whole, fraction] = amount.split(".");
  return (
    <span className="money">
      KSh {BigInt(whole ?? 0).toLocaleString("en-US")}.{fraction ?? "00"}
    </span>
  );
}
export function PriceSummary({ label, amount }: { label: string; amount: string }) {
  return (
    <div className="total">
      {label}
      <Money amount={amount} />
    </div>
  );
}
export function Product({
  name,
  price,
  photo,
  unit = "box",
  children,
  onPhotoError,
}: {
  name: string;
  price: string;
  photo?: string;
  unit?: string;
  children?: ReactNode;
  onPhotoError?: () => void;
}) {
  return (
    <article className="panel stack">
      {photo ? (
        <img className="crop" src={photo} alt={name} onError={onPhotoError} />
      ) : (
        <div className="crop">
          <Wordmark />
          Photo unavailable
        </div>
      )}
      <h2>{name}</h2>
      {children}
      <PriceSummary label={"Per " + unit} amount={price} />
    </article>
  );
}
export function Empty({ children }: { children: ReactNode }) {
  return <p className="empty">{children}</p>;
}
export function Orders({ orders }: { orders: { id: string; status: string; amount: string }[] }) {
  return orders.length ? (
    <div className="scroll">
      <table>
        <thead>
          <tr>
            <th>Order</th>
            <th>Status</th>
            <th>Total</th>
          </tr>
        </thead>
        <tbody>
          {orders.map((o) => (
            <tr key={o.id}>
              <th>{o.id}</th>
              <td>
                <Status>{o.status}</Status>
              </td>
              <td>
                <Money amount={o.amount} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  ) : (
    <Empty>No orders yet.</Empty>
  );
}
