"use client";

import { useRef, useState } from "react";
import { Button } from "@soko/ui";
import { CourseField, canonicalCourse } from "./course";
import { api } from "@soko/client";

// Load only on request. Unmount the summary when practice starts so returning
// after a mark or a session change cannot reuse old counts.
function CoursePicker({ start }) {
  const [courses, setCourses] = useState(null);
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState("");
  async function show() {
    if (loading) return;
    if (courses) {
      setCourses(null);
      setNotice("");
      return;
    }
    setLoading(true);
    setNotice("");
    try {
      const { data, error } = await api.GET("/api/v1/board", {
        params: { query: { view: "cardCourses" } },
        signal: AbortSignal.timeout(10000),
      });
      if (["SIGN_IN", "DENIED", "BOARD_VERIFICATION_REQUIRED"].includes(error?.code)) {
        setNotice("Sign in with an eligible campus account to see your courses.");
        return;
      }
      if (!Array.isArray(data?.items)) throw Error();
      setCourses(data.items);
      setNotice(
        data.items.length
          ? "Up to 12 courses with the most marked cards first. Enter another code below or leave it blank for all cards."
          : "No saved cards with course codes. Leave the course blank to practise all saved cards.",
      );
    } catch {
      setNotice("Could not load courses. Try again or enter a course below.");
    } finally {
      setLoading(false);
    }
  }
  return (
    <div className="cardCourses">
      <button type="button" aria-disabled={loading} aria-expanded={Boolean(courses)} onClick={show}>
        {courses ? "Hide my courses" : "Show my courses"}
      </button>
      <output>{loading ? "Checking your saved courses…" : notice}</output>
      {courses?.map(({ courseCode, savedCount, reviewCount }) => (
        <div className="courseChoice" key={courseCode}>
          <div>
            <strong className="courseTag">{courseCode}</strong>{" "}
            <span>
              {savedCount} saved · {reviewCount} marked
            </span>
          </div>
          <div className="hubRow">
            <button
              type="button"
              aria-label={"Practise all cards for " + courseCode}
              onClick={() => start(courseCode, false)}
            >
              Practise all
            </button>
            {reviewCount > 0 && (
              <Button
                type="button"
                aria-label={"Review marked cards for " + courseCode}
                onClick={() => start(courseCode, true)}
              >
                Review marked
              </Button>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

export function SavedCards({ discuss, csrf }) {
  const [reviewOnly, setReviewOnly] = useState(false);
  const [course, setCourse] = useState("");
  const [card, setCard] = useState(null);
  const [next, setNext] = useState(null);
  const [busy, setBusy] = useState(false);
  const [status, note] = useState("");
  const heading = useRef(null);

  async function load(cursor, thread, feedback = "", selection = { course, reviewOnly }) {
    if (busy) return;
    const { course: code, reviewOnly: marked } = selection;
    setBusy(true);
    setCard(null);
    note(feedback);
    try {
      const { data, error } = await api.GET("/api/v1/board", {
        params: {
          query: {
            view: marked ? "reviewCards" : "savedCards",
            cursor,
            thread,
            course: code ? canonicalCourse(code) : undefined,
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
        (marked && !item.needsReview) ||
        (code && item.courseCode !== canonicalCourse(code)) ||
        (thread && (item.id !== thread || !item.cardAnswer))
      ) {
        note(
          thread
            ? "Card unavailable. It may have been unsaved or your access changed."
            : cursor
              ? "No more cards available."
              : marked
                ? "No marked cards" +
                  (code ? " for " + canonicalCourse(code) : "") +
                  ". Untick the review filter to practise all saved cards."
                : code
                  ? "No saved cards for " +
                    canonicalCourse(code) +
                    ". Clear the code to practise all courses."
                  : "No saved cards yet. Save a revision card on the campus board.",
        );
        return;
      }
      if (!thread) setNext(data.next);
      setCard(thread ? item : { ...item, cardAnswer: undefined });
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
      {!card && !busy && (
        <CoursePicker
          start={(course, reviewOnly) => {
            setCourse(course);
            setReviewOnly(reviewOnly);
            load(undefined, undefined, "", { course, reviewOnly });
          }}
        />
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
