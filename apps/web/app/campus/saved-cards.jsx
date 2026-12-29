"use client";

import { useRef, useState } from "react";
import { Button } from "@soko/ui";
import { CourseField, canonicalCourse } from "./course";
import { api } from "@soko/client";

export function SavedCards({ discuss, csrf }) {
  const [reviewOnly, setReviewOnly] = useState(false);
  const [course, setCourse] = useState("");
  const [card, setCard] = useState(null);
  const [next, setNext] = useState(null);
  const [busy, setBusy] = useState(false);
  const [status, note] = useState("");
  const heading = useRef(null);

  async function load(cursor, thread, feedback = "") {
    if (busy) return;
    setBusy(true);
    setCard(null);
    note(feedback);
    try {
      const { data, error } = await api.GET("/api/v1/board", {
        params: {
          query: {
            view: reviewOnly ? "reviewCards" : "savedCards",
            cursor,
            thread,
            course: course ? canonicalCourse(course) : undefined,
          },
        },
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
      if (
        !item ||
        !item.saved ||
        (reviewOnly && !item.needsReview) ||
        (course && item.courseCode !== canonicalCourse(course)) ||
        (thread && (item.id !== thread || !item.cardAnswer))
      ) {
        note(
          thread
            ? "Card unavailable. It may have been unsaved or your access changed."
            : cursor
              ? "No more cards available."
              : reviewOnly
                ? "No marked cards" +
                  (course ? " for " + canonicalCourse(course) : "") +
                  ". Untick the review filter to practise all saved cards."
                : course
                  ? "No saved cards for " +
                    canonicalCourse(course) +
                    ". Clear the code to practise all courses."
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

  async function changeReview() {
    if (busy || !card) return;
    const mark = !card.needsReview;
    setBusy(true);
    note("");
    try {
      const { data, response } = await api.POST("/api/v1/board", {
        params: { header: { "X-CSRF": csrf } },
        body: { action: mark ? "markCard" : "unmarkCard", id: card.id, key: crypto.randomUUID() },
        signal: AbortSignal.timeout(10000),
      });
      if (!data || data.id !== card.id) {
        setCard(null);
        note(
          [401, 403].includes(response.status)
            ? "Sign in with an eligible campus account to practise saved cards."
            : "Could not update this card. Restart practice to check your saved cards.",
        );
      } else if (reviewOnly && !mark) {
        setCard(null);
        if (next) {
          await load(next, undefined, "Removed from review. Still saved.");
          return;
        }
        note("Removed from review. Still saved.");
      } else {
        setCard({ ...card, needsReview: mark });
        note(mark ? "Marked for review on your account." : "Removed from review. Still saved.");
      }
    } catch {
      setCard(null);
      note("Could not confirm the change. Restart practice to check your review list.");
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
          <small>
            {card.courseCode && <strong className="courseTag">{card.courseCode}</strong>}Study · @
            {card.author}
          </small>
          {card.needsReview && (
            <p>
              <strong>Marked for review</strong>
            </p>
          )}
          <h3>{card.message}</h3>
          {card.cardAnswer ? (
            <>
              <p>{card.cardAnswer}</p>
              {typeof card.needsReview === "boolean" && (
                <button type="button" disabled={busy} onClick={changeReview}>
                  {card.needsReview ? "Remove from review" : "Mark for review"}
                </button>
              )}
            </>
          ) : (
            <Button type="button" onClick={() => load(undefined, card.id)}>
              Show shared answer
            </Button>
          )}
          <div className="hubRow">
            <button type="button" disabled={busy} onClick={() => discuss(card.id)}>
              Open discussion
            </button>
            <button type="button" disabled={busy} onClick={() => load(next || undefined)}>
              {next ? "Next card" : "Start over"}
            </button>
            <button
              type="button"
              disabled={busy}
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
        <form
          onSubmit={(e) => {
            e.preventDefault();
            load();
          }}
        >
          <CourseField
            label="Practice course (optional)"
            value={course}
            disabled={busy}
            onChange={(value) => {
              setCourse(value);
              note("");
            }}
          />
          <label className="check">
            <input
              type="checkbox"
              checked={reviewOnly}
              disabled={busy}
              onChange={(e) => {
                setReviewOnly(e.target.checked);
                note("");
              }}
            />
            Only cards marked for review
          </label>
          <small>
            After revealing an answer, mark the card to revisit it on any device. Only you see your
            marks. Unsaving a card clears its mark.
          </small>
          <Button disabled={busy}>Practise saved cards</Button>
        </form>
      )}
      {(busy || status) && <output>{busy ? "Checking saved cards…" : status}</output>}
    </section>
  );
}
