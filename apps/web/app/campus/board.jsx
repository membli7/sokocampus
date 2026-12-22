"use client";
import { useRef, useState, useEffect } from "react";
import { api } from "@soko/client";
import { Button } from "@soko/ui";
const topics = ["Study", "Events", "Gigs", "Exchange", "Lost & found"];
export function Board({ user, onPlan }) {
  const composer = useRef(null);
  const heading = useRef(null);
  const [thread, setThread] = useState(null);
  const [reply, setReply] = useState(null);
  const [review, setReview] = useState(false),
    [posts, setPosts] = useState([]),
    [next, setNext] = useState(null),
    [topic, choose] = useState("Study"),
    [message, edit] = useState(""),
    [search, filter] = useState(""),
    [status, note] = useState(""),
    [busy, setBusy] = useState(false),
    [revision, refresh] = useState(0),
    [cursor, page] = useState(null),
    [key, setKey] = useState(null);
  const buyer = user?.roles?.includes("BUYER"),
    staff = user?.roles?.includes("STAFF");
  useEffect(() => {
    if (!buyer && !staff) return;
    let active = true;
    setBusy(true);
    setNext(null);
    if (!cursor) setPosts([]);
    api
      .GET("/api/v1/board", {
        params: {
          query: {
            thread: thread || undefined,
            cursor: cursor || undefined,
            review: review ? "1" : undefined,
          },
        },
        signal: AbortSignal.timeout(10000),
      })
      .then(({ data }) => {
        if (!active) return;
        if (!data) throw Error();
        setPosts((old) => (cursor ? [...old, ...data.items] : data.items));
        setNext(data.next);
      })
      .catch(() => {
        if (active) {
          setPosts([]);
          note("Board unavailable. Refresh to retry.");
        }
      })
      .finally(() => {
        if (active) setBusy(false);
      });
    return () => {
      active = false;
    };
  }, [buyer, staff, review, revision, cursor, thread]);
  function reload() {
    page(null);
    refresh((x) => x + 1);
  }
  function clearDraft() {
    edit("");
    setReply(null);
    setKey(null);
  }
  function navigate(root, moderation = false) {
    if (message.trim() && !confirm("Discard your current draft?")) return;
    clearDraft();
    setThread(root);
    setReview(moderation);
    filter("");
    note("");
    reload();
    heading.current?.focus();
  }
  async function send(action, id) {
    if (busy) return;
    if (
      ["withdraw", "remove", "report"].includes(action) &&
      !confirm(
        action === "report" ? "Hide this post for staff review?" : "Permanently remove this post?",
      )
    )
      return;
    setBusy(true);
    note("");
    try {
      const composing = action === "publish" || action === "reply";
      const token = composing ? key || crypto.randomUUID() : crypto.randomUUID();
      if (composing) setKey(token);
      const { data, error } = await api.POST("/api/v1/board", {
        params: { header: { "X-CSRF": user.csrf } },
        body: {
          action,
          key: token,
          ...(id
            ? { id }
            : action === "reply"
              ? { parentId: reply.root, message: message.trim() }
              : { topic, message: message.trim() }),
        },
        signal: AbortSignal.timeout(10000),
      });
      if (!data) {
        note(
          error?.code === "DISCUSSION_UNAVAILABLE"
            ? "This discussion is unavailable. Cancel the reply or refresh the board."
            : error?.code === "TRY_LATER"
              ? "Posting too quickly. Wait a minute."
              : "Could not save. Check your sign-in and refresh.",
        );
        return;
      }
      if (composing) {
        if (action === "reply") setThread(reply.root);
        clearDraft();
        filter("");
      }
      if (id && id === thread) setThread(null);
      if (id && id === reply?.root) clearDraft();
      note(
        {
          publish: "Published",
          reply: "Reply published",
          withdraw: "Withdrawn",
          report: "Sent for staff review",
          restore: "Restored",
          remove: "Removed",
        }[action],
      );
      reload();
    } catch {
      note("Connection interrupted. Refresh to check the result.");
    } finally {
      setBusy(false);
    }
  }
  if (!buyer && !staff)
    return (
      <section>
        <h2>Campus board</h2>
        <p>Find study partners, campus events, paid gigs, items for sale and lost belongings.</p>
        <a href="/#account">Sign in to the board →</a>
        <a href="/signup">Create account</a>
      </section>
    );
  const matches = posts.filter((p) =>
    [p.author, p.topic, p.message].join(" ").toLowerCase().includes(search.trim().toLowerCase()),
  );
  return (
    <section>
      <div className="hubRow">
        <h2 tabIndex={-1} ref={heading}>
          {review ? "Reported posts" : thread ? "Discussion" : "Campus board"}
        </h2>
        {thread && (
          <button type="button" disabled={busy} onClick={() => navigate(null)}>
            Back to board
          </button>
        )}
        {staff && !thread && (
          <button type="button" disabled={busy} onClick={() => navigate(null, !review)}>
            {review ? "Back to board" : "Review reports"}
          </button>
        )}
      </div>
      {buyer && !review && (!thread || reply) && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            send(reply ? "reply" : "publish");
          }}
        >
          {reply ? (
            <div className="hubRow">
              <strong>
                Replying to @{reply.author} · {reply.topic}
              </strong>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  clearDraft();
                  note("");
                  heading.current?.focus();
                }}
              >
                Cancel reply
              </button>
            </div>
          ) : (
            <label>
              Topic
              <select
                disabled={busy}
                value={topic}
                onChange={(e) => {
                  choose(e.target.value);
                  setKey(null);
                }}
              >
                {topics.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
            </label>
          )}
          <label>
            Post as @{user.username}
            <textarea
              ref={composer}
              disabled={busy}
              rows="3"
              maxLength={600}
              value={message}
              required
              placeholder="Looking for a study partner for calculus…"
              onChange={(e) => {
                edit(e.target.value);
                setKey(null);
              }}
            />
          </label>
          <small>
            Visible to campus buyers and staff. Leave out private details. Verify offers before
            meeting.
          </small>
          <Button
            disabled={busy || !message.trim() || (reply && message.trim() === "@" + reply.author)}
          >
            {reply ? "Publish reply" : "Publish post"}
          </Button>
        </form>
      )}
      <div className="hubRow">
        <input
          type="search"
          aria-label="Search loaded posts"
          placeholder="Search loaded posts"
          value={search}
          onChange={(e) => filter(e.target.value)}
        />
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            note("");
            reload();
          }}
        >
          Refresh
        </button>
      </div>
      {buyer && !review && (
        <button
          type="button"
          onClick={() => filter(search === "@" + user.username ? "" : "@" + user.username)}
        >
          {search === "@" + user.username ? "Show all loaded posts" : "My mentions in loaded posts"}
        </button>
      )}
      <output>{busy ? "Updating…" : status}</output>
      {!busy && !matches.length && !status && (
        <p>
          {search
            ? "No matching posts."
            : thread
              ? "This discussion is no longer available."
              : "No posts here yet."}
        </p>
      )}
      {matches.map((p) => (
        <article key={p.id}>
          <small>
            {p.parentId ? "Reply · " : thread ? "Original post · " : ""}
            {p.topic} · @{p.author} ·{" "}
            {new Date(p.createdAt).toLocaleString("en-KE", { timeZone: "Africa/Nairobi" })} EAT
          </small>
          <p>{p.message}</p>
          <div className="hubRow">
            {!review && !thread && (
              <button type="button" disabled={busy} onClick={() => navigate(p.parentId || p.id)}>
                View discussion
              </button>
            )}
            {buyer && !review && (
              <button
                disabled={busy}
                type="button"
                onClick={() => {
                  if (message.trim() && !confirm("Replace your current draft with a public reply?"))
                    return;
                  setReply({ root: p.parentId || p.id, author: p.author, topic: p.topic });
                  setKey(null);
                  edit("@" + p.author + " ");
                  note("Public reply. Everyone on the board can read this.");
                  requestAnimationFrame(() => composer.current?.focus());
                }}
              >
                Reply publicly
              </button>
            )}
            {!review && (
              <button type="button" onClick={() => onPlan(p.message.slice(0, 100))}>
                Add to planner
              </button>
            )}
            {(review ? ["restore", "remove"] : buyer ? [p.mine ? "withdraw" : "report"] : []).map(
              (action) => (
                <button
                  type="button"
                  key={action}
                  disabled={busy}
                  onClick={() => send(action, p.id)}
                >
                  {action[0].toUpperCase() + action.slice(1)}
                </button>
              ),
            )}
          </div>
        </article>
      ))}
      {next && (
        <Button disabled={busy} onClick={() => page(next)}>
          Load more
        </Button>
      )}
    </section>
  );
}
