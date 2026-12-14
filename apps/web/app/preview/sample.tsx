"use client";
import { useState } from "react";
import { Header, Heading, Product, PriceSummary, Field, Button, Alert, Orders } from "@soko/ui";
export default function Sample() {
  const [state, set] = useState("idle");
  return (
    <>
      <Header
        links={["Campus market", "My chama", "Shop overview"]}
        current="Campus market"
        account={<a href="/">Account</a>}
      />
      <main className="wrap">
        <Heading title="Pickup preview" detail="Development only · Fictional order" />
        <div className="columns">
          <Product
            name="Large vine-ripened tomatoes from the Mwangaza Student Growers Cooperative"
            price="350.00"
          />
          <div className="stack">
            <form
              className="panel stack"
              onSubmit={(e) => {
                e.preventDefault();
                if (new FormData(e.currentTarget).get("boxes") !== "1") return set("error");
                set("pending");
                setTimeout(() => set("success"), 800);
              }}
            >
              <h2>Campus pickup</h2>
              <Field
                label="Boxes"
                name="boxes"
                defaultValue="2"
                error={state === "error" ? "Only one box available. Enter 1." : undefined}
              />
              <PriceSummary label="Cooperative balance" amount="1250000.00" />
              <div className="actions">
                <Button disabled={state === "pending"}>
                  {state === "pending" ? "Checking…" : "Check availability"}
                </Button>
                <Button type="button" disabled>
                  Reserve
                </Button>
              </div>
              {state === "error" && <Alert error>Reduce the quantity and try again.</Alert>}
              {state === "success" && <Alert>One box available.</Alert>}
            </form>
            <section className="panel stack">
              <h2>Recent orders</h2>
              <Orders orders={[{ id: "SC-012", status: "Ready", amount: "350.00" }]} />
              <h2>Past pickups</h2>
              <Orders orders={[]} />
            </section>
          </div>
        </div>
      </main>
    </>
  );
}
