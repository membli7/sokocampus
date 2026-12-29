"use client";
import { useState } from "react";
import { Button } from "@soko/ui";

const labels = {
  report: "Report",
  remove: "Remove",
  restore: "Dismiss report",
  appeal: "Appeal",
  uphold: "Uphold removal",
  reinstate: "Reinstate",
};
const outcomes = {
  HIDDEN: "Removed by staff",
  APPEALED: "Appeal pending",
  UPHELD: "Removal upheld",
  VISIBLE: "Reinstated",
};
export function SafetyActions({ post, view, busy, send }) {
  const [action, choose] = useState("");
  const [value, edit] = useState("");
  const [key, retry] = useState(null);
  const reporting = action === "report";
  const actions =
    view === "review"
      ? post.state === "APPEALED"
        ? ["reinstate", "uphold"]
        : ["restore", "remove"]
      : view === "decisions"
        ? post.state === "HIDDEN"
          ? ["appeal"]
          : []
        : post.mine
          ? []
          : ["report"];
  function reset(next) {
    choose(next);
    edit("");
    retry(null);
  }
  return (
    <>
      {view === "decisions" && <strong>{outcomes[post.state]}</strong>}
      {view === "review" && (
        <strong>
          {post.appeal
            ? "Appeal pending"
            : post.reportCount
              ? `${post.reportCount} reported · ${post.categories}`
              : "Previously flagged"}
        </strong>
      )}
      {post.reason && <p>Staff decision · {post.reason}</p>}
      {post.appeal && <p>Author’s appeal · {post.appeal}</p>}
      {view === "review" && post.mine ? (
        <p>Another moderator must review your post.</p>
      ) : action ? (
        <form
          className="boardCase"
          onSubmit={(e) => {
            e.preventDefault();
            const token = key || crypto.randomUUID();
            retry(token);
            send(action, post.id, {
              key: token,
              ...(reporting ? { category: value } : { reason: value.trim() }),
            });
          }}
        >
          <strong>
            {labels[action]} · @{post.author}
          </strong>
          {reporting ? (
            <>
              <label>
                Report category
                <select
                  value={value}
                  required
                  disabled={busy}
                  onChange={(e) => {
                    edit(e.target.value);
                    retry(null);
                  }}
                >
                  <option value="">Choose a category</option>
                  {["Spam", "Harassment", "Scam", "Safety", "Other"].map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </label>
              <small>
                Staff will review this post. Reporting leaves it visible. Use Block to hide this
                author’s posts.
              </small>
            </>
          ) : (
            <>
              <label>
                {action === "appeal" ? "Why should staff reconsider?" : "Reason for decision"}
                <input
                  value={value}
                  required
                  maxLength={300}
                  disabled={busy}
                  onChange={(e) => {
                    edit(e.target.value);
                    retry(null);
                  }}
                />
              </label>
              <small>
                {action === "appeal"
                  ? "You can appeal this removal once. A different moderator will review it."
                  : "Staff record this reason. The author may see it. Leave out private details."}
              </small>
            </>
          )}
          <div className="hubRow">
            <Button disabled={busy || !value.trim()}>
              {reporting
                ? "Send report"
                : action === "appeal"
                  ? "Submit appeal"
                  : "Confirm decision"}
            </Button>
            <button disabled={busy} type="button" onClick={() => reset("")}>
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <div className="hubRow">
          {actions.map((a) => (
            <button disabled={busy} type="button" key={a} onClick={() => reset(a)}>
              {labels[a]}
            </button>
          ))}
          {!view && (
            <button
              disabled={busy}
              type="button"
              className={post.mine ? "withdrawPost" : undefined}
              onClick={() => send(post.mine ? "withdraw" : "block", post.id)}
            >
              {post.mine ? "Withdraw" : "Block"}
            </button>
          )}
          {view === "decisions" && post.state !== "VISIBLE" && (
            <button
              className="withdrawPost"
              disabled={busy}
              type="button"
              onClick={() => send("withdraw", post.id)}
            >
              Withdraw
            </button>
          )}
        </div>
      )}
    </>
  );
}
export function AuditEvent({ event }) {
  return (
    <article>
      <strong>
        @{event.actor} · {event.action}
      </strong>
      <p>
        {event.previous} → {event.outcome} · {event.reason}
      </p>
      <small>
        Post {event.postId} ·{" "}
        {new Date(event.createdAt).toLocaleString("en-KE", { timeZone: "Africa/Nairobi" })} EAT
      </small>
    </article>
  );
}
