"use client";
import { useRef, useState, useEffect } from "react";
import { api } from "@soko/client";
import { topics } from "./unread";
import { Button } from "@soko/ui";
import { SafetyActions, AuditEvent } from "./moderation";
import { eventPlan, eventUTC, eventEAT } from "./tools";
import { CourseField, CourseFilter, canonicalCourse } from "./course";
import { EventControls } from "./event-controls";
const gigViews = {
  savedGigs: "All saved gigs",
  openGigs: "Open · not applied",
  appliedGigs: "Applied",
};
const replyInbox = {
  all: "replies",
  unread: "unreadReplies",
  label: "Reply",
  field: "replyRead",
  mark: "readReply",
  undo: "unreadReply",
};
const mentionInbox = {
  all: "mentions",
  unread: "unreadMentions",
  label: "Mention",
  field: "mentionRead",
  mark: "readMention",
  undo: "unreadMention",
};
const titles = {
  activity: "Unread activity",
  mentions: "My mentions",
  unreadMentions: "My mentions",
  upcoming: "Upcoming events",
  savedUpcoming: "Upcoming events",
  saved: "Saved posts",
  replies: "Replies to my posts",
  unreadReplies: "Replies to my posts",
  mine: "My posts",
  eventUpdates: "Event updates",
  review: "Reports and appeals",
  audit: "Audit trail",
  blocked: "Blocked accounts",
  decisions: "My decisions",
};

export function Board({
  user,
  onPlan,
  onReview,
  tasks,
  initialThread = null,
  initialActivityTopic = "",
}) {
  const composer = useRef(null);
  const focusDraft = useRef(false);
  const heading = useRef(null);
  const [draftCourse, setDraftCourse] = useState("");
  const [studyCourse, setStudyCourse] = useState("");
  const [upcomingCourse, setUpcomingCourse] = useState("");
  const [browse, setBrowse] = useState("");
  const [returnView, setReturnView] = useState("");
  const [activityTopic, setActivityTopic] = useState(initialActivityTopic);
  const [ownTopic, setOwnTopic] = useState("");
  const [thread, setThread] = useState(initialThread);
  const [reply, setReply] = useState(null);
  const [restricted, restrict] = useState(false);
  const [verifiedOnly, setVerifiedOnly] = useState(false);
  const [view, setView] = useState(initialActivityTopic ? "activity" : ""),
    [posts, setPosts] = useState([]),
    [next, setNext] = useState(null),
    [start, setStart] = useState(""),
    [topic, choose] = useState("Study"),
    [answer, setAnswer] = useState(null),
    [message, edit] = useState(""),
    [search, filter] = useState(""),
    [status, note] = useState(""),
    [sending, setSending] = useState(false),
    [settled, setSettled] = useState(null),
    [request, page] = useState({ cursor: null }),
    [key, setKey] = useState(null);
  // A write can schedule a new read before its finally block runs. Keep
  // controls locked until that exact read finishes, even for the same cursor.
  const busy = sending || settled !== request;
  useEffect(() => {
    if (initialActivityTopic) heading.current?.focus();
  }, [initialActivityTopic]);
  const sharing = answer !== null;
  const hasDraft = Boolean(draftCourse || start || message.trim() || sharing);
  const buyer = user?.roles?.includes("BUYER"),
    staff = user?.roles?.includes("STAFF");
  const category = thread || view ? "" : browse;
  const savedSchedule = view === "savedUpcoming";
  const upcoming = view === "upcoming" || savedSchedule;
  const course = category === "Study" ? studyCourse : upcoming ? upcomingCourse : "";
  const activity = view === "activity";
  const updates = view === "eventUpdates";
  const mentions = view === "mentions" || view === "unreadMentions";
  const replies = view === "replies" || view === "unreadReplies";
  const inbox = mentions ? mentionInbox : replies ? replyInbox : null;
  const unread = view === inbox?.unread;
  const gigs = Object.hasOwn(gigViews, view);
  const mine = view === "mine";
  const feedTopic = activity ? activityTopic : mine ? ownTopic : category;
  const publicPosts =
    activity || mine || gigs || inbox || !view || view === "saved" || upcoming || updates;
  useEffect(() => {
    if (!buyer && !staff) return;
    const { cursor } = request;
    let active = true;
    setNext(null);
    if (!cursor) setPosts([]);
    api
      .GET("/api/v1/board", {
        params: {
          query: {
            topic: feedTopic || undefined,
            course: course || undefined,
            thread: thread || undefined,
            cursor: cursor || undefined,
            review: view === "review" ? "1" : undefined,
            view: view && view !== "review" ? view : undefined,
          },
        },
        signal: AbortSignal.timeout(10000),
      })
      .then(({ data, error }) => {
        if (!active) return;
        if (error?.code === "BOARD_VERIFICATION_REQUIRED") {
          restrict(true);
          setPosts([]);
          return;
        }
        if (!data) throw Error();
        restrict(false);
        setVerifiedOnly(data.verifiedOnly);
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
        if (active) setSettled(request);
      });
    return () => {
      active = false;
    };
  }, [buyer, staff, view, request, thread, feedTopic, course]);
  useEffect(() => {
    if (!busy && focusDraft.current) {
      focusDraft.current = false;
      composer.current?.focus();
    }
  }, [busy]);
  function reload() {
    page({ cursor: null });
  }
  function clearDraft() {
    setDraftCourse("");
    setAnswer(null);
    setStart("");
    edit("");
    setReply(null);
    setKey(null);
  }
  function navigate(root, destination = "") {
    if (hasDraft && !confirm("Discard your current draft?")) return;
    clearDraft();
    setReturnView(root && (activity || inbox || mine || gigs || upcoming) ? view : "");
    if (destination === "savedUpcoming" && view === "saved") setUpcomingCourse("");
    if (destination === "activity" && !thread) setActivityTopic("");
    if (destination === "mine" && !thread) setOwnTopic("");
    setThread(root);
    setPosts([]);
    setView(destination);
    filter("");
    note("");
    reload();
    heading.current?.focus();
  }
  async function send(action, id, extra = {}) {
    if (busy) return;
    if (
      action === "closeListing" &&
      !confirm(
        "Close this listing permanently? It will leave topic browsing. Existing posts stay visible and no new replies can be added.",
      )
    )
      return;
    const gig = posts.some((p) => p.id === id && p.topic === "Gigs" && !p.parentId && !p.mine);
    if (
      action === "unsave" &&
      gig &&
      !confirm("Remove this saved gig and any private application mark?")
    )
      return;
    if (
      action === "clearSaved" &&
      !confirm(
        "Remove all your saved posts, including hidden posts and private application marks? The original posts stay on the board.",
      )
    )
      return;
    if (action === "withdraw") {
      const warning = posts.find((post) => post.id === id)?.parentId
        ? "Permanently clear this reply? This also ends any appeal."
        : "Permanently clear this post? Its discussion will disappear from the board. This also ends any appeal.";
      if (!confirm(warning)) return;
    }
    if (
      action === "block" &&
      !confirm("Block this author? You will no longer see each other’s board posts or discussions.")
    )
      return;
    setSending(true);
    note("");
    try {
      const composing = action === "publish" || action === "reply";
      const token = composing ? key || crypto.randomUUID() : crypto.randomUUID();
      if (composing) setKey(token);
      const { data, error, response } = await api.POST("/api/v1/board", {
        params: { header: { "X-CSRF": user.csrf } },
        body: {
          action,
          key: token,
          ...(action === "clearSaved"
            ? {}
            : id
              ? { id, ...extra }
              : action === "reply"
                ? { parentId: reply.root, message: message.trim() }
                : {
                    topic,
                    message: message.trim(),
                    ...(draftCourse && topic === "Study"
                      ? { courseCode: canonicalCourse(draftCourse) }
                      : {}),
                    ...(sharing ? { cardAnswer: answer.trim() } : {}),
                    ...(start ? { eventAt: eventUTC(start) } : {}),
                  }),
        },
        signal: AbortSignal.timeout(10000),
      });
      if (!data) {
        if (
          ((activity || inbox || gigs || savedSchedule) &&
            [401, 403, 404].includes(response.status)) ||
          (activity && response.status === 409)
        ) {
          setPosts([]);
          setNext(null);
          restrict(error?.code === "BOARD_VERIFICATION_REQUIRED");
          heading.current?.focus();
        }
        note(
          {
            DISCUSSION_UNAVAILABLE:
              "This discussion is unavailable. Cancel the reply or refresh the board.",
            EVENT_CHANGED: "The event has changed. Refresh to review the latest update.",
            NO_EVENT_UPDATE: "This update is no longer unread. Refresh to check your list.",
            EVENT_NOT_EDITABLE:
              "Choose a different future time. Started or cancelled events cannot be changed.",
            INVALID_COURSE: "Check the course code. Try CSC 101.",
            INVALID_STUDY_CARD: "Use a question up to 180 characters and an answer up to 400.",
            INVALID_EVENT_TIME: "Choose a future start time in East Africa Time.",
            TRY_LATER: "Posting too quickly. Wait a minute.",
            REPORT_LIMIT: "You can report three posts in ten minutes. Please try again later.",
            ALREADY_REPORTED: "You already reported this post.",
            INDEPENDENT_REVIEW_REQUIRED: "A different moderator must make this decision.",
            BOARD_VERIFICATION_REQUIRED: "Ask a campus operator to verify your membership.",
            CASE_CHANGED: "This case has changed. Refresh to see the latest decision.",
            NOT_FOUND: "This item is unavailable. Refresh the board.",
          }[error?.code] || "Could not save. Check your sign-in and refresh.",
        );
        return;
      }
      if (activity && ["readMention", "readReply", "readEvent"].includes(action)) {
        note("Marked as read.");
        heading.current?.focus();
        reload();
        return;
      }
      if (action === "markApplied" || action === "unmarkApplied") {
        const applied = action === "markApplied";
        note(applied ? "Marked as applied. Nothing was sent." : "Application mark removed.");
        if (view === "savedGigs") {
          setPosts((old) => old.map((p) => (p.id === id ? { ...p, gigApplied: applied } : p)));
        } else {
          heading.current?.focus();
          reload();
        }
        return;
      }
      if (inbox && (action === inbox.mark || action === inbox.undo)) {
        const read = action === inbox.mark;
        note(inbox.label + (read ? " marked as read." : " marked as unread."));
        if (unread) {
          heading.current?.focus();
          reload();
        } else {
          setPosts((old) => old.map((p) => (p.id === id ? { ...p, [inbox.field]: read } : p)));
        }
        return;
      }
      if (action === "readEvent") {
        note("Marked as read. The post is still saved.");
        heading.current?.focus();
        reload();
        return;
      }
      if (action === "save" || action === "unsave") {
        const saving = action === "save";
        if (activity && !saving) {
          // Removing a bookmark drops its update but may leave a mention.
          heading.current?.focus();
          reload();
        } else if (view === "saved" || gigs || savedSchedule) {
          setPosts((old) => old.filter((p) => p.id !== id));
          heading.current?.focus();
        } else {
          setPosts((old) => old.map((p) => (p.id === id ? { ...p, saved: saving } : p)));
        }
        note(
          saving
            ? gig
              ? "Saved. Follow this listing in Gig tracker."
              : posts.some((p) => p.id === id && p.cardAnswer)
                ? "Saved. Practise this card in Study room."
                : extra.eventRevision !== undefined
                  ? "Saved. Check Event updates for changes."
                  : "Saved to your account."
            : "Removed from saved posts.",
        );
        return;
      }
      if (action === "closeListing" || (mine && action === "withdraw")) {
        heading.current?.focus();
      }
      if (composing) {
        if (action === "publish") setBrowse("");
        if (action === "reply") setThread(reply.root);
        clearDraft();
        filter("");
      }
      if (action === "block" || (action === "withdraw" && id === thread)) setThread(null);
      if (action === "block" || (action === "withdraw" && id === reply?.root)) clearDraft();
      note(
        {
          closeListing: "Listing closed. The discussion is now read-only.",
          clearSaved: "Saved posts cleared.",
          reschedule: "Event time updated.",
          cancelEvent: "Event cancelled.",
          publish: "Published",
          reply: "Reply published",
          withdraw: "Withdrawn",
          report: "Sent for staff review",
          restore: "Report dismissed",
          block: "Account blocked",
          unblock: "Account unblocked",
          appeal: "Appeal submitted",
          uphold: "Removal upheld",
          reinstate: "Post reinstated",
          remove: "Removed",
        }[action],
      );
      reload();
    } catch {
      note("Connection interrupted. Refresh to check the result.");
    } finally {
      setSending(false);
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
  function emptyMessage() {
    if (search.trim()) return "No matching posts.";
    if (view === "openGigs") return "No open gigs left to apply for in your saved posts.";
    if (view === "appliedGigs") return "No visible gigs marked as applied.";
    if (gigs) return "Save a gig posted by another student to track it here.";
    if (mine)
      return ownTopic
        ? "No visible posts or replies in " + ownTopic + "."
        : "You have no visible posts or replies yet.";
    if (course) return "No active results for " + course + ". Try clearing the course filter.";
    if (category) return "No active posts in " + category + ".";
    if (thread) return "This discussion is no longer available.";
    if (activity)
      return activityTopic
        ? "No unread activity in " + activityTopic + ". Choose All topics to check the rest."
        : "You’re caught up. No unread activity.";
    if (updates) return "No unread changes. Save a scheduled post to follow it here.";
    if (mentions)
      return unread
        ? "No unread mentions. Untick Unread only to see all mentions."
        : "No visible mentions yet. Refresh to check again.";
    if (unread) return "No unread replies. Untick Unread only to see all replies.";
    if (replies) return "No visible replies yet. Refresh to check again.";
    if (savedSchedule)
      return "No upcoming events saved. Untick Saved events only to find a session.";
    if (upcoming) return "No upcoming activities. Choose Events on the board to organise one.";
    return view ? "No entries here yet." : "No posts here yet.";
  }
  const matches = posts.filter((p) =>
    [
      p.author,
      p.topic,
      p.courseCode,
      p.message,
      p.rootPreview,
      p.actor,
      p.reason,
      p.postId,
      p.action,
      p.appeal,
      p.categories,
    ]
      .join(" ")
      .toLowerCase()
      .includes(search.trim().toLowerCase()),
  );
  const plans = new Map();
  if (publicPosts && tasks.length) {
    for (const post of matches) {
      if (post.eventAt) plans.set(post.id, eventPlan(tasks, post));
    }
  }
  return (
    <section>
      <div className={view || thread ? "hubRow" : "boardMenu"}>
        <h2 tabIndex={-1} ref={heading}>
          {gigs ? "Gig tracker" : titles[view] || (thread ? "Discussion" : "Campus board")}
        </h2>
        {thread && returnView && !restricted && (
          <button type="button" disabled={busy} onClick={() => navigate(null, returnView)}>
            {returnView === "activity"
              ? "Back to activity"
              : returnView === "upcoming" || returnView === "savedUpcoming"
                ? "Back to upcoming events"
                : Object.hasOwn(gigViews, returnView)
                  ? "Back to gig tracker"
                  : returnView === "mine"
                    ? "Back to my posts"
                    : returnView === "mentions" || returnView === "unreadMentions"
                      ? "Back to mentions"
                      : "Back to replies"}
          </button>
        )}
        {(thread || view) && (
          <button type="button" disabled={busy} onClick={() => navigate(null)}>
            Back to board
          </button>
        )}
        {!thread && !view && !restricted && (
          <button type="button" disabled={busy} onClick={() => navigate(null, "upcoming")}>
            Upcoming events
          </button>
        )}
        {buyer && !restricted && !thread && (!view || view === "saved") && (
          <>
            <button type="button" disabled={busy} onClick={() => navigate(null, "savedGigs")}>
              Gig tracker
            </button>
            <button type="button" disabled={busy} onClick={() => navigate(null, "eventUpdates")}>
              Event updates
            </button>
          </>
        )}
        {!thread && !view && (
          <>
            {buyer && !restricted && (
              <>
                <button type="button" disabled={busy} onClick={() => navigate(null, "activity")}>
                  Unread activity
                </button>
                <button type="button" disabled={busy} onClick={() => navigate(null, "mine")}>
                  My posts
                </button>
                <button type="button" disabled={busy} onClick={() => navigate(null, "replies")}>
                  Replies to my posts
                </button>
                <button type="button" disabled={busy} onClick={() => navigate(null, "mentions")}>
                  My mentions
                </button>
                <button type="button" disabled={busy} onClick={() => navigate(null, "saved")}>
                  Saved posts
                </button>
                <button type="button" disabled={busy} onClick={() => navigate(null, "decisions")}>
                  My decisions
                </button>
                <button type="button" disabled={busy} onClick={() => navigate(null, "blocked")}>
                  Blocked accounts
                </button>
              </>
            )}
            {staff && (
              <>
                <button type="button" disabled={busy} onClick={() => navigate(null, "review")}>
                  Review reports
                </button>
                <button type="button" disabled={busy} onClick={() => navigate(null, "audit")}>
                  Audit trail
                </button>
              </>
            )}
          </>
        )}
      </div>
      {restricted && (
        <output>
          This board requires verified campus membership. Ask your campus operator to verify your
          account, then sign in again.
        </output>
      )}
      {mine && !restricted && (
        <small className="topicHint">
          Your visible board posts and replies, including closed listings and cancelled events.
          Check My decisions for posts removed by staff.
        </small>
      )}
      {!thread && (!view || mine || activity) && !restricted && (
        <div className="hubRow topicBar">
          <label>
            {activity
              ? "Filter unread activity by topic"
              : mine
                ? "Filter my posts by topic"
                : "Browse board"}
            <select
              value={feedTopic}
              disabled={activity ? sending : busy || Boolean(reply)}
              onChange={(e) => {
                if (activity) setActivityTopic(e.target.value);
                else if (mine) setOwnTopic(e.target.value);
                else setBrowse(e.target.value);
                setPosts([]);
                setNext(null);
                filter("");
                note("");
                reload();
              }}
            >
              <option value="">{activity ? "All topics" : "All posts and replies"}</option>
              {topics.map((name) => (
                <option key={name}>{name}</option>
              ))}
            </select>
          </label>
          {category && buyer && !reply && (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                if (!hasDraft) {
                  choose(category);
                  setDraftCourse(course);
                }
                setBrowse("");
                setPosts([]);
                filter("");
                note("");
                reload();
                focusDraft.current = true;
              }}
            >
              {hasDraft ? "Resume draft" : "Start a post"}
            </button>
          )}
        </div>
      )}
      {upcoming && buyer && !restricted && (
        <div>
          <label className="check">
            <input
              type="checkbox"
              checked={savedSchedule}
              disabled={busy}
              onChange={(e) => navigate(null, e.target.checked ? "savedUpcoming" : "upcoming")}
            />
            Saved events only
          </label>
          <small className="scheduleHint">
            We check start times against unfinished plans on this device.
          </small>
        </div>
      )}
      {(category === "Study" || upcoming) && !restricted && (
        <CourseFilter
          key={view || category}
          course={course}
          busy={busy}
          apply={(code) => {
            if (upcoming) setUpcomingCourse(code);
            else setStudyCourse(code);
            setPosts([]);
            setNext(null);
            filter("");
            note("");
            reload();
          }}
        />
      )}
      {category && !restricted && (
        <small className="topicHint">
          {["Study", "Events"].includes(category)
            ? "Original posts and upcoming sessions. Open a discussion to see replies."
            : "Open listings only. Verify offers before sharing details or meeting."}
        </small>
      )}
      {buyer && !view && !restricted && ((!thread && !category) || reply) && (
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
                disabled={busy || sharing}
                value={topic}
                onChange={(e) => {
                  if (!["Study", "Events"].includes(e.target.value)) setStart("");
                  if (e.target.value !== "Study") setDraftCourse("");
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
          {!reply && topic === "Study" && (
            <CourseField
              label="Course code (optional)"
              publicLabel
              value={draftCourse}
              disabled={busy}
              onChange={(value) => {
                setDraftCourse(value);
                setKey(null);
              }}
            />
          )}
          {!reply && topic === "Study" && !start && (
            <label className="check">
              <input
                type="checkbox"
                checked={sharing}
                disabled={busy}
                onChange={(e) => {
                  if (
                    answer?.trim() &&
                    !confirm("Discard the shared answer? Your question will stay in the post.")
                  )
                    return;
                  setAnswer(e.target.checked ? "" : null);
                  setKey(null);
                }}
              />
              Share a revision card
            </label>
          )}
          {!reply && !sharing && ["Study", "Events"].includes(topic) && (
            <label>
              Start time (EAT){topic === "Study" ? " · optional" : ""}
              <input
                type="datetime-local"
                required={topic === "Events"}
                min="2000-01-01T00:00"
                max="2100-12-31T23:59"
                disabled={busy}
                value={start}
                onChange={(e) => {
                  setStart(e.target.value);
                  setKey(null);
                }}
              />
              <small>Scheduled posts appear in Upcoming events until they start.</small>
            </label>
          )}
          <label>
            {sharing ? "Question" : "Post"} as @{user.username}
            <textarea
              ref={composer}
              disabled={busy}
              rows="3"
              maxLength={sharing ? 180 : 600}
              value={message}
              required
              placeholder={
                sharing
                  ? "What is the derivative of x²?"
                  : "Looking for a study partner for calculus…"
              }
              onChange={(e) => {
                edit(e.target.value);
                setKey(null);
              }}
            />
          </label>
          {sharing && (
            <label>
              Shared answer
              <textarea
                required
                rows="3"
                maxLength={400}
                disabled={busy}
                value={answer}
                onChange={(e) => {
                  setAnswer(e.target.value);
                  setKey(null);
                }}
              />
              <small>
                Both sides will be public on the campus board. Share your own work and check your
                answer before publishing.
              </small>
              {message.length > 180 && (
                <span role="alert">Shorten the question to 180 characters.</span>
              )}
            </label>
          )}
          <small>
            {verifiedOnly
              ? "Visible to verified members and staff."
              : "Visible to campus buyers and staff."}{" "}
            Leave out private details. Verify offers before meeting.
          </small>
          <Button
            disabled={
              busy ||
              !message.trim() ||
              (sharing && (!answer.trim() || message.length > 180)) ||
              (reply && message.trim() === "@" + reply.author)
            }
          >
            {reply ? "Publish reply" : sharing ? "Publish revision card" : "Publish post"}
          </Button>
        </form>
      )}
      {activity && !restricted && (
        <p>
          Filter all unread mentions, replies and saved event changes by topic. Newest posts appear
          first. Opening a discussion keeps each alert unread.
        </p>
      )}
      {updates && !restricted && (
        <p>
          Latest changes to your saved events and study sessions, in post order. Marking a change as
          read clears the alert across devices. Your planner changes only when you edit it.
        </p>
      )}
      {gigs && !restricted && (
        <div className="hubRow topicBar">
          <label>
            Filter saved gigs
            <select value={view} disabled={busy} onChange={(e) => navigate(null, e.target.value)}>
              {Object.entries(gigViews).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <small className="topicHint">
            Only you see these marks. Marking a gig does not send an application. Removing a saved
            gig clears its mark.
          </small>
        </div>
      )}
      {inbox && !restricted && (
        <>
          <small className="topicHint">
            {mentions
              ? "New public posts and replies that tag @" +
                user.username +
                ". Only you see your read marks. For older posts, search the board."
              : "Replies are public on the board. Only you can see which ones you mark as read. Opening a discussion keeps your marks unchanged."}
          </small>
          <label className="check">
            <input
              type="checkbox"
              checked={unread}
              disabled={busy}
              onChange={(event) => navigate(null, event.target.checked ? inbox.unread : inbox.all)}
            />
            Unread only
          </label>
        </>
      )}
      {view === "saved" && !restricted && (
        <>
          <p>
            Only you can see this list. Posts appear in publication order and disappear when you
            lose access.
          </p>
          <button type="button" disabled={busy} onClick={() => navigate(null, "savedUpcoming")}>
            Saved upcoming events
          </button>
          <button type="button" disabled={busy} onClick={() => send("clearSaved")}>
            Clear saved posts
          </button>
        </>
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
      <output>
        {busy
          ? "Updating…"
          : status ||
            (upcoming && matches.length ? "Events shown · " + matches.length : "") ||
            (mine && matches.length ? "Your posts and replies · " + matches.length : "") ||
            (activity && !restricted
              ? matches.length
                ? "Unread posts shown · " + matches.length
                : emptyMessage()
              : "") ||
            (mentions && matches.length ? "Mentions shown · " + matches.length : "") ||
            (replies && matches.length ? "Replies shown · " + matches.length : "") ||
            (category && matches.length ? category + " · " + matches.length + " loaded" : "")}
      </output>
      {!busy &&
        !restricted &&
        !matches.length &&
        ((!activity && !status) ||
          (activity && ["Marked as read.", "Removed from saved posts."].includes(status)) ||
          (savedSchedule && status === "Removed from saved posts.") ||
          (gigs &&
            [
              "Application mark removed.",
              "Marked as applied. Nothing was sent.",
              "Removed from saved posts.",
            ].includes(status)) ||
          (unread && status === inbox.label + " marked as read.")) && <p>{emptyMessage()}</p>}
      {matches.map((p) =>
        view === "audit" ? (
          <AuditEvent event={p} key={p.id} />
        ) : view === "blocked" ? (
          <article key={p.id}>
            <div className="hubRow">
              <strong>@{p.author}</strong>
              <button type="button" disabled={busy} onClick={() => send("unblock", p.id)}>
                Unblock
              </button>
            </div>
          </article>
        ) : (
          <article key={p.id}>
            <small>
              {gigs && p.gigApplied && <strong className="courseTag">Applied</strong>}
              {inbox && p[inbox.field] === false && <strong className="courseTag">Unread</strong>}
              {p.courseCode && <strong className="courseTag">{p.courseCode}</strong>}
              {p.parentId ? "Reply · " : thread ? "Original post · " : ""}
              {p.topic} · @{p.author}
              {!upcoming &&
                " · " +
                  new Date(p.createdAt).toLocaleString("en-KE", { timeZone: "Africa/Nairobi" }) +
                  " EAT"}
            </small>
            {replies && p.rootPreview && (
              <blockquote className="replyContext">
                <strong>Your post</strong>
                <p>{p.rootPreview}</p>
              </blockquote>
            )}
            {p.eventAt && (
              <h3>
                {p.cancelledAt ? "Cancelled · " : p.eventRevision > 0 ? "Rescheduled · " : ""}
                <time dateTime={p.eventAt}>
                  {new Date(p.eventAt).toLocaleString("en-KE", {
                    timeZone: "Africa/Nairobi",
                    dateStyle: "medium",
                    timeStyle: "short",
                  })}{" "}
                  EAT
                </time>
              </h3>
            )}
            {plans.get(p.id)?.conflict && (
              <p className="eventConflict">Starts during a planner item or at a deadline.</p>
            )}
            {plans.get(p.id)?.linked && (
              <p className="topicHint">
                {p.cancelledAt
                  ? "This event is still in your planner. Review your copy."
                  : plans.get(p.id).changed
                    ? "Planner time differs. Use Check event in My planner."
                    : "Already in your planner."}
              </p>
            )}
            {p.listingClosedAt && <h3>Listing closed · Read-only discussion</h3>}
            {p.cardAnswer ? (
              <div className="sharedQuestion">
                <small>Revision card</small>
                <h3>{p.message}</h3>
                <details open={!publicPosts}>
                  <summary>Shared answer</summary>
                  <p>{p.cardAnswer}</p>
                </details>
                {buyer && publicPosts && (
                  <small>
                    {p.saved
                      ? "Saved for practice in Study room."
                      : "Save this post to practise in Study room."}
                  </small>
                )}
              </div>
            ) : (
              <p>{p.message}</p>
            )}
            {buyer && p.mine && p.eventAt && publicPosts && (
              <EventControls key={p.eventRevision} post={p} busy={busy} send={send} />
            )}
            <div className="hubRow">
              {buyer &&
                p.mine &&
                publicPosts &&
                !p.parentId &&
                !p.listingClosedAt &&
                reply?.root !== p.id &&
                ["Gigs", "Exchange", "Lost & found"].includes(p.topic) && (
                  <button type="button" disabled={busy} onClick={() => send("closeListing", p.id)}>
                    Close listing
                  </button>
                )}
              {buyer && gigs && typeof p.gigApplied === "boolean" && (
                <button
                  type="button"
                  aria-disabled={busy}
                  onClick={() => send(p.gigApplied ? "unmarkApplied" : "markApplied", p.id)}
                >
                  {p.gigApplied ? "Undo applied mark" : "Mark as applied"}
                </button>
              )}
              {buyer && inbox && typeof p[inbox.field] === "boolean" && (
                <button
                  type="button"
                  aria-disabled={busy}
                  onClick={() => send(p[inbox.field] ? inbox.undo : inbox.mark, p.id)}
                >
                  {p[inbox.field] ? "Mark as unread" : "Mark as read"}
                </button>
              )}
              {buyer && activity && p.pendingMention && (
                <button type="button" disabled={busy} onClick={() => send("readMention", p.id)}>
                  Mark mention as read
                </button>
              )}
              {buyer && activity && p.pendingReply && (
                <button type="button" disabled={busy} onClick={() => send("readReply", p.id)}>
                  Mark reply as read
                </button>
              )}
              {buyer && (updates || (activity && p.pendingEvent)) && (
                <Button
                  type="button"
                  disabled={busy}
                  onClick={() => send("readEvent", p.id, { eventRevision: p.eventRevision })}
                >
                  {activity ? "Mark update as read" : "Mark as read"}
                </Button>
              )}
              {buyer && !restricted && publicPosts && !updates && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    send(
                      p.saved ? "unsave" : "save",
                      p.id,
                      !p.saved && p.eventAt ? { eventRevision: p.eventRevision } : {},
                    )
                  }
                >
                  {p.saved ? "Remove from saved" : "Save post"}
                </button>
              )}
              {publicPosts && !thread && (
                <button type="button" disabled={busy} onClick={() => navigate(p.parentId || p.id)}>
                  View discussion
                </button>
              )}
              {buyer && !view && !restricted && !p.listingClosedAt && (
                <button
                  disabled={busy}
                  type="button"
                  onClick={() => {
                    if (hasDraft && !confirm("Replace your current draft with a public reply?"))
                      return;
                    setDraftCourse("");
                    setAnswer(null);
                    setStart("");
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
              {plans.get(p.id)?.linked ? (
                <button
                  className="plannerLink"
                  type="button"
                  disabled={busy}
                  onClick={() => onReview(p.id)}
                >
                  Open my planner
                </button>
              ) : (
                !p.listingClosedAt &&
                !p.cancelledAt &&
                publicPosts && (
                  <button
                    type="button"
                    onClick={() =>
                      onPlan(
                        (p.courseCode ? p.courseCode + " · " + p.message : p.message).slice(0, 100),
                        p.eventAt ? eventEAT(p.eventAt) : "",
                        p.eventAt ? p.id : null,
                      )
                    }
                  >
                    Add to planner
                  </button>
                )
              )}
            </div>
            {(view === "review" || buyer) && (
              <SafetyActions post={p} view={publicPosts ? "" : view} busy={busy} send={send} />
            )}
          </article>
        ),
      )}
      {next && (
        <Button disabled={busy} onClick={() => page({ cursor: next })}>
          Load more
        </Button>
      )}
    </section>
  );
}
