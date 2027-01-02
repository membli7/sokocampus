use super::*;

pub(in crate::server) async fn list(
    db: &mut Db,
    actor: &identity::Actor,
    cursor: Option<&str>,
    params: &[(String, String)],
    verified: bool,
) -> Result<V> {
    let mut view = None;
    let mut thread = None;
    let mut topic = None;
    let mut course = None;
    for (k, v) in params {
        match (k.as_str(), v.as_str()) {
            ("cursor", _) => (),
            ("course", s) if course.is_none() => course = Some(course_code(s)?),
            ("topic", s) if topic.is_none() && valid_topic(s) => topic = Some(s),
            ("review", "1") if view.is_none() => view = Some("review"),
            ("view", name @ ("audit" | "blocked" | "decisions" | "saved" | "savedUpcoming" | "upcoming" | "eventUpdates" | "savedCards" | "reviewCards" | "cardCourses" | "replies" | "unreadReplies" | "mentions" | "unreadMentions" | "activity" | "activityTopics" | "gigSummary" | "mine" | "savedGigs" | "appliedGigs" | "openGigs")) if view.is_none() => {
                view = Some(name)
            }
            ("thread", s) if thread.is_none() && s.len() == 36 && Uuid::parse_str(s).is_ok() => {
                thread = Some(s)
            }
            _ => return Err(invalid()),
        }
    }
    let cards = matches!(view, Some("savedCards" | "reviewCards"));
    let summary = matches!(view, Some("cardCourses" | "activityTopics" | "gigSummary"));
    let accepts_topic = thread.is_none() && matches!(view, None | Some("mine" | "activity"));
    if (view.is_some() && thread.is_some() && (!cards || cursor.is_some()))
        || (topic.is_some() && !accepts_topic)
        || (summary && cursor.is_some())
    {
        return Err(invalid());
    }
    let study = view.is_none() && topic == Some("Study");
    if course.is_some() && !study && !cards && !matches!(view, Some("upcoming" | "savedUpcoming")) {
        return Err(invalid());
    }
    let staff = actor.has("STAFF");
    let personal = matches!(
        view,
        Some("decisions" | "blocked" | "saved" | "savedUpcoming" | "eventUpdates" | "savedCards" | "reviewCards" | "cardCourses" | "replies" | "unreadReplies" | "mentions" | "unreadMentions" | "activity" | "activityTopics" | "gigSummary" | "mine" | "savedGigs" | "appliedGigs" | "openGigs")
    );
    if (matches!(view, Some("review" | "audit")) && !staff) || (personal && !actor.has("BUYER")) {
        return Err(err(403, "DENIED"));
    }
    if verified && (!staff || personal) {
        require_verified(db, &actor.id).await?;
    }
    let filters = PostFilters { view, thread, cursor, topic, course: course.as_deref() };
    let mut items = match view {
        Some("audit") => audit(db, cursor).await?,
        Some("activityTopics") => activity_topics(db, &actor.id, verified).await?,
        Some("gigSummary") => gig_summary(db, &actor.id, verified).await?,
        Some("cardCourses") => card_courses(db, &actor.id, verified).await?,
        Some("blocked") => blocked(db, &actor.id, cursor).await?,
        _ => posts(db, &actor.id, verified, filters).await?,
    };
    let size = if cards { 1 } else { 20 };
    let next = if items.len() > size {
        items.truncate(size);
        items[size - 1]["id"].clone()
    } else {
        V::Null
    };
    Ok(json!({"items":items,"next":next,"verifiedOnly":verified}))
}

const PEER_GIG: &str = " AND p.topic='Gigs' AND p.parentId IS NULL AND p.authorId<>b.accountId";

// Count all three tracker filters in one snapshot, including closed listings
// in saved and applied. No post or author identifiers leave the query.
async fn gig_summary(db: &mut Db, actor: &str, verified: bool) -> Result<Vec<V>> {
    let mut sql = sqlx::QueryBuilder::new(
        "SELECT CAST(COUNT(*) AS SIGNED),
         CAST(COUNT(CASE WHEN b.gigApplied=0 AND p.listingClosedAt IS NULL THEN 1 END) AS SIGNED),
         CAST(COUNT(CASE WHEN b.gigApplied=1 THEN 1 END) AS SIGNED)
         FROM CampusBookmark b JOIN (
           SELECT p.id,p.cooperativeId,p.authorId,p.topic,p.parentId,p.listingClosedAt",
    );
    sql.push(AUDIENCE)
        .push(
            ") p ON p.id=b.postId AND p.cooperativeId=b.cooperativeId
             WHERE b.accountId=? AND b.cooperativeId='campus'",
        )
        .push(PEER_GIG);
    let row = sql
        .build()
        .bind(verified)
        .bind(actor)
        .bind(actor)
        .bind(actor)
        .fetch_one(db)
        .await?;
    Ok(vec![json!({
        "savedCount": row.try_get::<i64, _>(0)?,
        "openCount": row.try_get::<i64, _>(1)?,
        "appliedCount": row.try_get::<i64, _>(2)?
    })])
}

// Aggregate only the caller's visible, labelled revision cards. The course
// picker never needs post IDs, authors, questions or answers.
async fn card_courses(db: &mut Db, actor: &str, verified: bool) -> Result<Vec<V>> {
    let mut sql = sqlx::QueryBuilder::new(
        "SELECT card.courseCode, CAST(COUNT(*) AS SIGNED) AS saved_count,
         CAST(COUNT(CASE WHEN b.needsReview=1 THEN 1 END) AS SIGNED) AS review_count
         FROM CampusBookmark b JOIN (SELECT p.id,p.cooperativeId,p.courseCode",
    );
    sql.push(AUDIENCE).push(
        " AND p.parentId IS NULL AND p.topic='Study'
          AND p.cardAnswer IS NOT NULL AND p.courseCode IS NOT NULL
         ) card ON card.id=b.postId AND card.cooperativeId=b.cooperativeId
         WHERE b.accountId=? AND b.cooperativeId='campus'
         GROUP BY card.courseCode
         ORDER BY review_count DESC,saved_count DESC,card.courseCode ASC LIMIT 12",
    );
    let rows = sql
        .build()
        .bind(verified)
        .bind(actor)
        .bind(actor)
        .bind(actor)
        .fetch_all(db)
        .await?;
    let mut items = Vec::with_capacity(rows.len());
    for row in rows {
        items.push(json!({
            "courseCode": row.try_get::<String, _>(0)?,
            "savedCount": row.try_get::<i64, _>(1)?,
            "reviewCount": row.try_get::<i64, _>(2)?
        }));
    }
    Ok(items)
}

async fn blocked(db: &mut Db, actor: &str, cursor: Option<&str>) -> Result<Vec<V>> {
    let rows=q("SELECT b.id,a.username FROM CampusBlock b JOIN Account a ON a.id=b.blockedId
        WHERE b.cooperativeId='campus' AND b.blockerId=? AND (? IS NULL OR b.id>?) ORDER BY b.id LIMIT 21")
        .bind(actor).bind(cursor).bind(cursor).fetch_all(db).await?;
    Ok(rows
        .into_iter()
        .map(|row| json!({"id":row.get::<String,_>(0),"author":row.get::<String,_>(1)}))
        .collect())
}

async fn audit(db: &mut Db, cursor: Option<&str>) -> Result<Vec<V>> {
    let rows = q(
        "SELECT e.id,e.postId,a.username,e.action,e.previous,e.outcome,e.reason,
        DATE_FORMAT(e.createdAt,'%Y-%m-%dT%H:%i:%s.%fZ')
        FROM CampusAction e JOIN Account a ON a.id=e.actorId
        WHERE e.cooperativeId='campus' AND (? IS NULL OR e.sequence <
        (SELECT sequence FROM CampusAction WHERE cooperativeId='campus' AND id=?))
        ORDER BY e.sequence DESC LIMIT 21",
    )
    .bind(cursor)
    .bind(cursor)
    .fetch_all(db)
    .await?;
    Ok(rows.into_iter().map(|row|{
        let s=|i:usize|row.get::<String,_>(i);
        json!({"id":s(0),"postId":s(1),"actor":s(2),"action":s(3),"previous":s(4),"outcome":s(5),"reason":s(6),"createdAt":s(7)})
    }).collect())
}

// Keep the inbox and its unpaged summary on the same definition of unread.
// Aggregate causes first so a reply that mentions the recipient counts once.
const UNREAD_POSTS: &str = "WITH pending AS (
            SELECT postId,1 AS kind FROM CampusMention
            WHERE accountId=? AND cooperativeId='campus' AND isRead=0
            UNION ALL
            SELECT child.id,2 FROM CampusPost original
            JOIN CampusPost child ON child.parentId=original.id AND child.cooperativeId=original.cooperativeId
            WHERE original.authorId=? AND original.cooperativeId='campus' AND child.authorId<>original.authorId
            AND NOT EXISTS (SELECT 1 FROM CampusReplyRead r WHERE r.accountId=original.authorId
                AND r.cooperativeId=child.cooperativeId AND r.postId=child.id)
            UNION ALL
            SELECT b.postId,4 FROM CampusBookmark b
            JOIN CampusPost event_post ON event_post.id=b.postId AND event_post.cooperativeId=b.cooperativeId
            WHERE b.accountId=? AND b.cooperativeId='campus' AND event_post.eventAt IS NOT NULL
            AND b.seenEventRevision<event_post.eventRevision
        ), unread_posts AS (
            SELECT postId,CAST(BIT_OR(kind) AS SIGNED) AS reasons FROM pending GROUP BY postId
        ) ";

async fn activity_topics(db: &mut Db, actor: &str, verified: bool) -> Result<Vec<V>> {
    let mut sql = sqlx::QueryBuilder::new(UNREAD_POSTS);
    sql.push("SELECT p.topic,CAST(COUNT(*) AS SIGNED) AS total")
        .push(AUDIENCE)
        .push(" AND p.id IN (SELECT postId FROM unread_posts)
            GROUP BY p.topic ORDER BY total DESC,p.topic ASC");
    let rows = sql
        .build()
        .bind(actor)
        .bind(actor)
        .bind(actor)
        .bind(verified)
        .bind(actor)
        .bind(actor)
        .fetch_all(db)
        .await?;
    let mut items = Vec::with_capacity(rows.len());
    for row in rows {
        items.push(json!({
            "topic": row.try_get::<String, _>(0)?,
            "unreadCount": row.try_get::<i64, _>(1)?
        }));
    }
    Ok(items)
}

struct PostFilters<'a> {
    view: Option<&'a str>,
    thread: Option<&'a str>,
    cursor: Option<&'a str>,
    topic: Option<&'a str>,
    course: Option<&'a str>,
}

async fn posts(
    db: &mut Db,
    actor: &str,
    verified: bool,
    filters: PostFilters<'_>,
) -> Result<Vec<V>> {
    let PostFilters { view, thread, cursor, topic, course } = filters;
    let review = view == Some("review");
    // Only the author and staff can see the reason. Never include a reporter's identity.
    let scope = match view {
        Some("review") => {
            " FROM CampusPost p WHERE p.cooperativeId='campus' AND
            (p.state IN ('FLAGGED','APPEALED') OR (p.state='VISIBLE' AND EXISTS
            (SELECT 1 FROM CampusReport r WHERE r.postId=p.id AND r.closedAt IS NULL)))"
        }
        Some("decisions") => {
            " FROM CampusPost p WHERE p.cooperativeId='campus' AND p.authorId=?
            AND (p.state IN ('HIDDEN','APPEALED','UPHELD') OR (p.state='VISIBLE' AND EXISTS
            (SELECT 1 FROM CampusAction e WHERE e.postId=p.id AND e.action='reinstate')))"
        }
        _ => AUDIENCE,
    };
    let upcoming = matches!(view, Some("upcoming" | "savedUpcoming"));
    let updates = view == Some("eventUpdates");
    let cards = matches!(view, Some("savedCards" | "reviewCards"));
    let gigs = matches!(view, Some("savedGigs" | "appliedGigs" | "openGigs"));
    let saved = matches!(view, Some("saved" | "savedUpcoming")) || updates || cards || gigs;
    let replies = matches!(view, Some("replies" | "unreadReplies"));
    let mentions = matches!(view, Some("mentions" | "unreadMentions"));
    let mine = view == Some("mine");
    let activity = view == Some("activity");
    let ordinary = activity || mentions || mine || view.is_none() || saved || upcoming || replies;
    let detail = if cards {
        ", (SELECT bm.needsReview FROM CampusBookmark bm
           WHERE bm.accountId=? AND bm.cooperativeId=p.cooperativeId AND bm.postId=p.id) AS needs_review"
    } else if gigs {
        ", (SELECT bm.gigApplied FROM CampusBookmark bm
           WHERE bm.accountId=? AND bm.cooperativeId=p.cooperativeId AND bm.postId=p.id) AS gig_applied,
           DATE_FORMAT(p.listingClosedAt,'%Y-%m-%dT%H:%i:%sZ') AS listing_closed"
    } else if ordinary {
        ", (SELECT bm.postId FROM CampusBookmark bm
           WHERE bm.accountId=? AND bm.cooperativeId=p.cooperativeId AND bm.postId=p.id),
           DATE_FORMAT(COALESCE(p.listingClosedAt,root.listingClosedAt),'%Y-%m-%dT%H:%i:%sZ') AS listing_closed"
    } else {
        ",
        (SELECT e.reason FROM CampusAction e WHERE e.postId=p.id AND e.cooperativeId=p.cooperativeId
         AND e.action IN ('remove','reinstate','uphold') ORDER BY e.sequence DESC LIMIT 1)"
    };
    let evidence = if review {
        ",
        (SELECT GROUP_CONCAT(DISTINCT r.category ORDER BY r.category SEPARATOR ', ') FROM CampusReport r
         WHERE r.postId=p.id AND r.closedAt IS NULL),
        (SELECT COUNT(*) FROM CampusReport r WHERE r.postId=p.id AND r.closedAt IS NULL),
        (SELECT e.reason FROM CampusAction e WHERE e.postId=p.id AND e.action='appeal'
         AND p.state='APPEALED' ORDER BY e.sequence DESC LIMIT 1)"
    } else {
        ""
    };
    // Resolve the three personal indexes before pagination. One post can carry
    // several independent unread reasons. AUDIENCE still gates the final rows.
    let mut sql = sqlx::QueryBuilder::new("");
    if activity {
        sql.push(UNREAD_POSTS);
    }
    sql.push("SELECT p.id,p.topic,p.message,(SELECT username FROM Account WHERE id=p.authorId),p.authorId,
        DATE_FORMAT(p.createdAt,'%Y-%m-%dT%H:%i:%sZ'),p.parentId,p.state ");
    sql.push(detail);
    if activity {
        sql.push(", (SELECT u.reasons FROM unread_posts u WHERE u.postId=p.id) AS reasons");
    }
    if mentions {
        sql.push(", (SELECT n.isRead FROM CampusMention n
            WHERE n.accountId=? AND n.cooperativeId=p.cooperativeId AND n.postId=p.id) AS mention_read");
    }
    if replies {
        // AUDIENCE verifies the original post and both memberships before any
        // preview is returned. Never use the private staff decision projection.
        sql.push(",LEFT(root.message,120) AS root_preview,
            (SELECT r.postId FROM CampusReplyRead r WHERE r.accountId=root.authorId
             AND r.cooperativeId=p.cooperativeId AND r.postId=p.id) AS read_marker ");
    }
    // Practice pages only need questions, including the extra pagination row.
    // Fetch the answer only for an explicit, bookmark-scoped reveal in practice.
    let include_answer = !cards || thread.is_some();
    sql.push(evidence);
    if include_answer {
        sql.push(",p.cardAnswer AS card_answer");
    }
    sql.push(",p.courseCode AS course_code,DATE_FORMAT(p.eventAt,'%Y-%m-%dT%H:%i:%sZ') AS event_start,
               p.eventRevision AS event_revision,
               DATE_FORMAT(p.cancelledAt,'%Y-%m-%dT%H:%i:%sZ') AS cancelled_at ")
        .push(scope);
    if activity {
        sql.push(" AND p.id IN (SELECT postId FROM unread_posts)");
    }
    if saved {
        sql.push(" AND EXISTS (SELECT 1 FROM CampusBookmark b WHERE b.accountId=?
                  AND b.cooperativeId=p.cooperativeId AND b.postId=p.id");
        if gigs {
            sql.push(PEER_GIG);
            if view == Some("appliedGigs") {
                sql.push(" AND b.gigApplied=1");
            } else if view == Some("openGigs") {
                sql.push(" AND b.gigApplied=0 AND p.listingClosedAt IS NULL");
            }
        }
        if view == Some("reviewCards") {
            sql.push(" AND b.needsReview=1");
        }
        if updates {
            sql.push(" AND p.eventAt IS NOT NULL AND b.seenEventRevision<p.eventRevision");
        }
        sql.push(")");
    }
    if course.is_some() {
        sql.push(" AND p.courseCode=?");
    }
    if cards {
        // A reveal rechecks this account's bookmark and current board audience.
        sql.push(" AND p.parentId IS NULL AND p.topic='Study' AND p.cardAnswer IS NOT NULL
            AND (? IS NULL OR p.id=?)
            AND (? IS NULL OR (p.createdAt,p.id)<(SELECT createdAt,id FROM CampusPost
              WHERE cooperativeId='campus' AND id=?))
            ORDER BY p.createdAt DESC,p.id DESC LIMIT 2");
    } else if mine || replies || mentions || activity {
        if mentions {
            sql.push(" AND EXISTS (SELECT 1 FROM CampusMention n
                WHERE n.accountId=? AND n.cooperativeId=p.cooperativeId AND n.postId=p.id");
            if view == Some("unreadMentions") {
                sql.push(" AND n.isRead=0");
            }
            sql.push(")");
        } else if mine {
            // Include visible replies and closed listings so authors can still withdraw them.
            sql.push(" AND p.authorId=?");
        } else if replies {
            sql.push(" AND root.authorId=? AND p.authorId<>root.authorId");
            if view == Some("unreadReplies") {
                sql.push(" AND NOT EXISTS (SELECT 1 FROM CampusReplyRead r
                    WHERE r.accountId=root.authorId AND r.cooperativeId=p.cooperativeId AND r.postId=p.id)");
            }
        }
        if topic.is_some() {
            sql.push(" AND p.topic=?");
        }
        sql.push(" AND (? IS NULL OR (p.createdAt,p.id)<(SELECT createdAt,id FROM CampusPost
              WHERE cooperativeId='campus' AND id=?))
            ORDER BY p.createdAt DESC,p.id DESC LIMIT 21");
    } else if topic.is_some() {
        sql.push(" AND p.topic=? AND p.parentId IS NULL AND p.listingClosedAt IS NULL
            AND p.cancelledAt IS NULL AND (p.eventAt IS NULL OR p.eventAt>UTC_TIMESTAMP(3))
            AND (? IS NULL OR (p.createdAt,p.id)<(SELECT createdAt,id FROM CampusPost
              WHERE cooperativeId='campus' AND id=?))
            ORDER BY p.createdAt DESC,p.id DESC LIMIT 21");
    } else if upcoming {
        sql.push(" AND p.parentId IS NULL AND p.cancelledAt IS NULL AND p.eventAt>UTC_TIMESTAMP(3)
            AND (? IS NULL OR (p.eventAt,p.id)>(SELECT eventAt,id FROM CampusPost
              WHERE cooperativeId='campus' AND id=?))
            ORDER BY p.eventAt,p.id LIMIT 21");
    } else {
        sql.push("
        AND (? IS NULL OR p.parentId=? OR (p.id=? AND p.parentId IS NULL AND ? IS NULL))
        AND (? IS NULL OR (p.createdAt,p.id)<(SELECT createdAt,id FROM CampusPost WHERE cooperativeId='campus' AND id=?))
        ORDER BY (p.id=?) DESC,p.createdAt DESC,p.id DESC LIMIT 21");
    }
    let query = match view {
        Some("review") => sql.build(),
        Some("decisions") => sql.build().bind(actor),
        _ => {
            let feed = sql.build();
            let feed = if activity { feed.bind(actor).bind(actor).bind(actor) } else { feed };
            let feed = feed.bind(actor);
            let feed = if mentions { feed.bind(actor) } else { feed };
            let feed = feed.bind(verified).bind(actor).bind(actor);
            if saved { feed.bind(actor) } else { feed }
        }
    };
    let query = if let Some(code) = course { query.bind(code) } else { query };
    let query = if mine { query.bind(actor) } else { query };
    let query = if cards {
        query.bind(thread).bind(thread).bind(cursor).bind(cursor)
    } else if replies || mentions {
        query.bind(actor).bind(cursor).bind(cursor)
    } else if let Some(name) = topic {
        query.bind(name).bind(cursor).bind(cursor)
    } else if upcoming || mine || activity {
        query.bind(cursor).bind(cursor)
    } else {
        query
            .bind(thread)
            .bind(thread)
            .bind(thread)
            .bind(cursor)
            .bind(cursor)
            .bind(cursor)
            .bind(thread)
    };
    let rows = query.fetch_all(db).await?;
    let mut items = vec![];
    for row in rows {
        let s = |i: usize| row.get::<String, _>(i);
        let parent: Option<String> = row.try_get(6)?;
        let mut item = json!({"parentId":parent,"id":s(0),"topic":s(1),"message":s(2),"author":s(3),"mine":s(4)==actor,"createdAt":s(5)});
        if activity {
            let reasons = row.try_get::<i64, _>("reasons")?;
            item["pendingMention"] = json!(reasons & 1 != 0);
            item["pendingReply"] = json!(reasons & 2 != 0);
            item["pendingEvent"] = json!(reasons & 4 != 0);
        }
        if mentions {
            item["mentionRead"] = json!(row.try_get::<bool, _>("mention_read")?);
        }
        if replies {
            item["replyRead"] = json!(row.try_get::<Option<String>, _>("read_marker")?.is_some());
            item["rootPreview"] = json!(row.try_get::<String, _>("root_preview")?);
        }
        if let Some(code) = row.try_get::<Option<String>, _>("course_code")? {
            item["courseCode"] = json!(code);
        }
        if include_answer
            && let Some(answer) = row.try_get::<Option<String>, _>("card_answer")?
        {
            item["cardAnswer"] = json!(answer);
        }
        if let Some(start) = row.try_get::<Option<String>, _>("event_start")? {
            item["eventAt"] = json!(start);
            item["eventRevision"] = json!(row.try_get::<i32, _>("event_revision")?);
            if let Some(at) = row.try_get::<Option<String>, _>("cancelled_at")? {
                item["cancelledAt"] = json!(at);
            }
        }
        if cards {
            // Both practice views require the caller's bookmark via EXISTS.
            item["saved"] = json!(true);
            item["needsReview"] = json!(row.try_get::<bool, _>("needs_review")?);
        } else if ordinary {
            if let Some(at) = row.try_get::<Option<String>, _>("listing_closed")? {
                item["listingClosedAt"] = json!(at);
            }
            if gigs {
                item["saved"] = json!(true);
                item["gigApplied"] = json!(row.try_get::<bool, _>("gig_applied")?);
            } else {
                item["saved"] = json!(row.try_get::<Option<String>, _>(8)?.is_some());
            }
        } else {
            item["state"] = json!(s(7));
            item["reason"] = json!(row.try_get::<Option<String>, _>(8)?);
        }
        if review {
            item["categories"] = json!(row.try_get::<Option<String>, _>(9)?);
            item["reportCount"] = json!(row.try_get::<i64, _>(10)?);
            item["appeal"] = json!(row.try_get::<Option<String>, _>(11)?);
        }
        items.push(item);
    }
    Ok(items)
}
