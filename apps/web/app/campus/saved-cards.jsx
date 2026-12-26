"use client";

import { useRef, useState } from "react";
import { Button } from "@soko/ui";
import { api } from "@soko/client";

export function SavedCards({ discuss }) {
  const [card, setCard] = useState(null);
  const [next, setNext] = useState(null);
  const [busy, setBusy] = useState(false);
  const [status, note] = useState("");
  const heading = useRef(null);

  async function load(cursor, thread) {
    if (busy) return;
    setBusy(true);
    setCard(null);
    note("");
    try {
      const { data, error } = await api.GET("/api/v1/board", {
        params: { query: { view: "savedCards", cursor, thread } },
        signal: AbortSignal.timeout(10000),
      });
      if (!data) {
        if (["SIGN_IN", "DENIED", "BOARD_VERIFICATION_REQUIRED"].includes(error?.code)) {
          note("Sign in with an eligible campus account to practise saved cards.");
          return;
        }
        throw Error();
      }
      const item = data.items[0];
      if (!item || !item.saved || (thread && (item.id !== thread || !item.cardAnswer))) {
        note(
          thread
            ? "Card unavailable. It may have been unsaved or your access changed."
            : cursor
              ? "No more cards available."
              : "No saved cards yet. Save a revision card on the campus board.",
        );
        return;
      }
      if (!thread) setNext(data.next);
      setCard(item);
    } catch {
      note("Could not load this card. Check your connection and try again.");
    } finally {
      setBusy(false);
      heading.current?.focus();
    }
  }

  return (
    <section aria-label="Saved revision cards">
      <h2 ref={heading} tabIndex={-1}>
        Saved revision cards
      </h2>
      <p>
        Practise posts you saved on the <a href="#board">campus board</a>. Check answers against
        your course notes.
      </p>
      {card && (
        <article className="sharedQuestion" aria-live="polite">
          <small>Study · @{card.author}</small>
          <h3>{card.message}</h3>
          {card.cardAnswer ? (
            <p>{card.cardAnswer}</p>
          ) : (
            <Button type="button" onClick={() => load(undefined, card.id)}>
              Show shared answer
            </Button>
          )}
          <div className="hubRow">
            <button type="button" onClick={() => discuss(card.id)}>
              Open discussion
            </button>
            <button type="button" onClick={() => load(next || undefined)}>
              {next ? "Next card" : "Start over"}
            </button>
            <button
              type="button"
              onClick={() => {
                setCard(null);
                note("Practice ended. Your saved posts are unchanged.");
                heading.current?.focus();
              }}
            >
              End practice
            </button>
          </div>
        </article>
      )}
      {!card && (
        <Button type="button" disabled={busy} onClick={() => load()}>
          Practise saved cards
        </Button>
      )}
      {(busy || status) && <output>{busy ? "Checking saved cards…" : status}</output>}
    </section>
  );
}
