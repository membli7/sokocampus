use super::*;

// A public label, independent of the author's identity and membership.
fn course_code(raw: &str) -> Result<String> {
    let bad = || err(400, "INVALID_COURSE");
    if raw.len() > 14 || !raw.is_ascii() {
        return Err(bad());
    }
    let prefix = raw.bytes().take_while(u8::is_ascii_alphabetic).count();
    let (subject, tail) = raw.split_at(prefix);
    let number = tail.strip_prefix([' ', '-']).unwrap_or(tail);
    let digits = number.bytes().take_while(u8::is_ascii_digit).count();
    let suffix = &number[digits..];
    if !(2..=8).contains(&prefix)
        || !(1..=4).contains(&digits)
        || suffix.len() > 1
        || !suffix.bytes().all(|c| c.is_ascii_alphabetic())
    {
        return Err(bad());
    }
    Ok(format!("{subject}{number}").to_ascii_uppercase())
}

fn valid_topic(topic: &str) -> bool {
    matches!(
        topic,
        "Study" | "Events" | "Gigs" | "Exchange" | "Lost & found"
    )
}

fn event_time(b: &V) -> Result<&str> {
    let start = text(b, "eventAt")?;
    if !crate::pickup::minute(start) || start >= "2100-12-31T21:00:00Z" {
        return Err(err(400, "INVALID_EVENT_TIME"));
    }
    Ok(start)
}

pub(super) fn parse(b: &V) -> Result<shop::Parsed> {
    let action = text(b, "action")?;
    if matches!(action, "publish" | "reply") {
        let message = text(b, "message")?.trim();
        if message.is_empty()
            || message.chars().count() > 600
            || message.chars().any(|c| c.is_control() && c != '\n')
        {
            return Err(invalid());
        }
        if action == "reply" {
            fields(b, &["action", "key", "parentId", "message"])?;
            return Ok((
                "board",
                "BUYER",
                json!({"action":action,"parentId":uuid(b,"parentId")?,"message":message}),
            ));
        }
        fields(b, &["action", "key", "topic", "message", "eventAt", "cardAnswer", "courseCode"])?;
        let topic = text(b, "topic")?;
        if !valid_topic(topic) {
            return Err(invalid());
        }
        let mut payload = json!({"action":action,"topic":topic,"message":message});
        if b.get("courseCode").is_some() {
            if topic != "Study" {
                return Err(invalid());
            }
            payload["courseCode"] = json!(course_code(text(b, "courseCode")?)?);
        }
        if b.get("cardAnswer").is_some() {
            let answer = text(b, "cardAnswer")?.trim();
            if topic != "Study"
                || b.get("eventAt").is_some()
                || message.chars().count() > 180
                || answer.is_empty()
                || answer.chars().count() > 400
                || answer.chars().any(|c| c.is_control() && c != '\n')
            {
                return Err(err(400, "INVALID_STUDY_CARD"));
            }
            payload["cardAnswer"] = json!(answer);
        }
        if b.get("eventAt").is_some() {
            let start = event_time(b)?;
            if !matches!(topic, "Events" | "Study") {
                return Err(err(400, "INVALID_EVENT_TIME"));
            }
            payload["eventAt"] = json!(start);
        }
        return Ok(("board", "BUYER", payload));
    }
    if action == "clearSaved" {
        fields(b, &["action", "key"])?;
        return Ok(("board", "BUYER", json!({"action":action})));
    }
    let post = uuid(b, "id")?;
    let mut payload = json!({"action":action,"id":post});
    let role = match action {
        "reschedule" | "cancelEvent" | "readEvent" => {
            if action == "reschedule" {
                fields(b, &["action", "key", "id", "eventRevision", "eventAt"])?;
                payload["eventAt"] = json!(event_time(b)?);
            } else {
                fields(b, &["action", "key", "id", "eventRevision"])?;
            }
            payload["eventRevision"] = json!(num(b, "eventRevision").map_err(|_| invalid())?);
            "BUYER"
        }
        "save" if b.get("eventRevision").is_some() => {
            fields(b, &["action", "key", "id", "eventRevision"])?;
            payload["eventRevision"] = json!(num(b, "eventRevision").map_err(|_| invalid())?);
            "BUYER"
        }
        "withdraw" | "block" | "unblock" | "save" | "unsave" | "closeListing"
        | "markApplied" | "unmarkApplied" | "readMention" | "unreadMention"
        | "markCard" | "unmarkCard" | "readReply" | "unreadReply" => {
            fields(b, &["action", "key", "id"])?;
            "BUYER"
        }
        "report" => {
            fields(b, &["action", "key", "id", "category"])?;
            let category = text(b, "category")?;
            if !matches!(
                category,
                "Spam" | "Harassment" | "Scam" | "Safety" | "Other"
            ) {
                return Err(invalid());
            }
            payload["category"] = json!(category);
            "BUYER"
        }
        "appeal" | "remove" | "restore" | "uphold" | "reinstate" => {
            fields(b, &["action", "key", "id", "reason"])?;
            let reason = text(b, "reason")?.trim();
            if reason.is_empty()
                || reason.chars().count() > 300
                || reason.chars().any(char::is_control)
            {
                return Err(invalid());
            }
            payload["reason"] = json!(reason);
            if action == "appeal" { "BUYER" } else { "STAFF" }
        }
        _ => return Err(invalid()),
    };
    Ok(("board", role, payload))
}

pub(super) async fn require_verified(db: &mut Db, actor: &str) -> Result<()> {
    q("SELECT 1 FROM Membership WHERE cooperativeId='campus' AND accountId=? AND active=1 AND boardVerified=1")
        .bind(actor).fetch_optional(db).await?.ok_or_else(||err(403,"BOARD_VERIFICATION_REQUIRED"))?;
    Ok(())
}

// All ordinary reads and interactions use the same audience, including the
// author of the discussion root. Staff review is a separate, explicit scope.
const AUDIENCE: &str = "
 FROM CampusPost p
 JOIN Membership m ON m.accountId=p.authorId AND m.cooperativeId=p.cooperativeId
 LEFT JOIN CampusPost root ON root.id=p.parentId AND root.cooperativeId=p.cooperativeId
 LEFT JOIN Membership rm ON rm.accountId=root.authorId AND rm.cooperativeId=root.cooperativeId
 WHERE p.cooperativeId='campus' AND p.state='VISIBLE' AND m.active=1
 AND (p.parentId IS NULL OR (root.state='VISIBLE' AND root.parentId IS NULL AND rm.active=1))
 AND (?=0 OR (m.boardVerified=1 AND (p.parentId IS NULL OR rm.boardVerified=1)))
 AND NOT EXISTS (SELECT 1 FROM CampusBlock b WHERE b.cooperativeId=p.cooperativeId
 AND ((b.blockerId=? AND b.blockedId IN (p.authorId,root.authorId))
 OR (b.blockedId=? AND b.blockerId IN (p.authorId,root.authorId))))";

async fn visible(
    db: &mut Db,
    actor: &str,
    post: &str,
    verified: bool,
    root_only: bool,
) -> Result<(String, String, i32)> {
    let mut sql = sqlx::QueryBuilder::new("SELECT p.authorId,p.topic,p.eventRevision ");
    sql.push(AUDIENCE)
        .push(" AND p.id=? AND (?=0 OR (p.parentId IS NULL AND p.listingClosedAt IS NULL)) FOR UPDATE OF p");
    sql.build_query_as()
        .bind(verified)
        .bind(actor)
        .bind(actor)
        .bind(post)
        .bind(root_only)
        .fetch_optional(db)
        .await?
        .ok_or_else(|| {
            err(
                404,
                if root_only {
                    "DISCUSSION_UNAVAILABLE"
                } else {
                    "NOT_FOUND"
                },
            )
        })
}

pub(super) async fn save(db: &mut Db, cmd: &shop::Command<'_>, b: &V, verified: bool) -> Result<V> {
    let action = text(b, "action")?;
    let actor = cmd.actor;
    // shop::write holds the account lock through commit, across sessions.
    if matches!(action, "publish" | "reply") {
        let count: i64 = scalar("SELECT COUNT(*) FROM CampusPost WHERE authorId=? AND cooperativeId='campus' AND createdAt>UTC_TIMESTAMP(3)-INTERVAL 1 MINUTE")
            .bind(actor).fetch_one(&mut *db).await?;
        if count >= 5 {
            return Err(err(429, "TRY_LATER"));
        }
        let (parent, topic) = if action == "reply" {
            let root = uuid(b, "parentId")?;
            let (_, topic, _) = visible(db, actor, root, verified, true).await?;
            (Some(root), topic)
        } else {
            (None, text(b, "topic")?.to_owned())
        };
        let post = id();
        // Validate against the database clock only on new writes. A replay
        // after the start still returns the original command result.
        let start = b["eventAt"].as_str().map(|s| s[..19].replace('T', " "));
        let inserted = q("INSERT INTO CampusPost(id,cooperativeId,authorId,topic,message,parentId,eventAt,cardAnswer,courseCode)
            SELECT ?,'campus',?,?,?,?,?,?,? WHERE ? IS NULL OR CAST(? AS DATETIME)>UTC_TIMESTAMP(3)")
            .bind(&post)
            .bind(actor)
            .bind(topic)
            .bind(text(b, "message")?)
            .bind(parent)
            .bind(start.as_deref())
            .bind(b["cardAnswer"].as_str())
            .bind(b["courseCode"].as_str())
            .bind(start.as_deref())
            .bind(start.as_deref())
            .execute(&mut *db)
            .await?;
        if inserted.rows_affected() != 1 {
            return Err(err(400, "INVALID_EVENT_TIME"));
        }
        mentions::index(db, &post, text(b, "message")?, verified).await?;
        return Ok(json!({"id":post}));
    }
    if action == "clearSaved" {
        q("DELETE FROM CampusBookmark WHERE accountId=? AND cooperativeId='campus'")
            .bind(actor)
            .execute(db)
            .await?;
        return Ok(json!({"cleared":true}));
    }
    let post = uuid(b, "id")?;
    match action {
        "closeListing" => {
            // Lock the same root as a new reply. A close never erases discussion history.
            let result = q("UPDATE CampusPost SET listingClosedAt=UTC_TIMESTAMP(3)
                WHERE cooperativeId='campus' AND authorId=? AND id=? AND state='VISIBLE'
                AND parentId IS NULL AND listingClosedAt IS NULL
                AND topic IN ('Gigs','Exchange','Lost & found')")
                .bind(actor)
                .bind(post)
                .execute(db)
                .await?;
            if result.rows_affected() != 1 {
                return Err(err(404, "NOT_FOUND"));
            }
        }
        "cancelEvent" | "reschedule" => {
            // Only the current organiser can change a visible, future root.
            // Compare the revision under lock, including after a move back to the original time.
            let revision: i32 = scalar("SELECT eventRevision FROM CampusPost
                WHERE cooperativeId='campus' AND authorId=? AND id=? AND state='VISIBLE'
                AND parentId IS NULL AND eventAt IS NOT NULL FOR UPDATE")
                .bind(actor)
                .bind(post)
                .fetch_optional(&mut *db)
                .await?
                .ok_or_else(|| err(404, "NOT_FOUND"))?;
            if i64::from(revision) != num(b, "eventRevision")? {
                return Err(conflict("EVENT_CHANGED"));
            }
            let result = if action == "cancelEvent" {
                q("UPDATE CampusPost SET cancelledAt=UTC_TIMESTAMP(3),eventRevision=eventRevision+1
                   WHERE id=? AND authorId=? AND cooperativeId='campus'
                   AND cancelledAt IS NULL AND eventAt>UTC_TIMESTAMP(3)")
                    .bind(post)
                    .bind(actor)
                    .execute(db)
                    .await?
            } else {
                let start = event_time(b)?[..19].replace('T', " ");
                q("UPDATE CampusPost SET eventAt=?,eventRevision=eventRevision+1
                   WHERE id=? AND authorId=? AND cooperativeId='campus'
                   AND cancelledAt IS NULL AND eventAt>UTC_TIMESTAMP(3)
                   AND eventAt<>CAST(? AS DATETIME) AND CAST(? AS DATETIME)>UTC_TIMESTAMP(3)")
                    .bind(&start)
                    .bind(post)
                    .bind(actor)
                    .bind(&start)
                    .bind(&start)
                    .execute(db)
                    .await?
            };
            if result.rows_affected() != 1 {
                return Err(conflict("EVENT_NOT_EDITABLE"));
            }
        }
        "readMention" | "unreadMention" => {
            mentions::mark(db, actor, post, verified, action == "readMention").await?;
        }
        "readReply" | "unreadReply" => {
            // Only the discussion starter can manage an incoming reply.
            // Recheck the same audience as the inbox even for a stale open tab.
            let mut sql = sqlx::QueryBuilder::new("SELECT p.id ");
            sql.push(AUDIENCE).push(
                " AND p.id=? AND root.authorId=? AND p.authorId<>root.authorId FOR UPDATE OF p",
            );
            sql.build()
                .bind(verified)
                .bind(actor)
                .bind(actor)
                .bind(post)
                .bind(actor)
                .fetch_optional(&mut *db)
                .await?
                .ok_or_else(|| err(404, "NOT_FOUND"))?;
            let statement = if action == "readReply" {
                "INSERT INTO CampusReplyRead(accountId,cooperativeId,postId)
                 VALUES(?,'campus',?) ON DUPLICATE KEY UPDATE postId=postId"
            } else {
                "DELETE FROM CampusReplyRead WHERE accountId=? AND cooperativeId='campus' AND postId=?"
            };
            q(statement).bind(actor).bind(post).execute(db).await?;
        }
        "markApplied" | "unmarkApplied" => {
            // Closed listings remain in the student's private history. The account
            // lock serialises writes with unsave, including clearSaved.
            visible(db, actor, post, verified, false).await?;
            q("SELECT 1 FROM CampusBookmark b JOIN CampusPost p
                  ON p.id=b.postId AND p.cooperativeId=b.cooperativeId
                WHERE b.accountId=? AND b.cooperativeId='campus' AND b.postId=?
                  AND p.topic='Gigs' AND p.parentId IS NULL AND p.authorId<>b.accountId FOR UPDATE OF b")
                .bind(actor)
                .bind(post)
                .fetch_optional(&mut *db)
                .await?
                .ok_or_else(|| err(404, "NOT_FOUND"))?;
            q("UPDATE CampusBookmark SET gigApplied=?
                WHERE accountId=? AND cooperativeId='campus' AND postId=?")
                .bind(action == "markApplied")
                .bind(actor)
                .bind(post)
                .execute(db)
                .await?;
        }
        "markCard" | "unmarkCard" => {
            // The account lock serialises this with unsave and clearSaved. Recheck
            // the audience under the same post lock used for reports and removal.
            visible(db, actor, post, verified, true).await?;
            q("SELECT 1 FROM CampusBookmark b JOIN CampusPost p
                  ON p.id=b.postId AND p.cooperativeId=b.cooperativeId
                WHERE b.accountId=? AND b.cooperativeId='campus' AND b.postId=?
                  AND p.topic='Study' AND p.cardAnswer IS NOT NULL FOR UPDATE OF b")
                .bind(actor)
                .bind(post)
                .fetch_optional(&mut *db)
                .await?
                .ok_or_else(|| err(404, "NOT_FOUND"))?;
            q("UPDATE CampusBookmark SET needsReview=?
                WHERE accountId=? AND cooperativeId='campus' AND postId=?")
                .bind(action == "markCard")
                .bind(actor)
                .bind(post)
                .execute(db)
                .await?;
        }
        "save" | "readEvent" => {
            // The post lock serialises this comparison with moves and cancellations.
            let (_, _, revision) = visible(db, actor, post, verified, false).await?;
            if b.get("eventRevision").is_some() && num(b, "eventRevision")? != i64::from(revision) {
                return Err(conflict("EVENT_CHANGED"));
            }
            if action == "save" {
                // Repeated saves must never acknowledge an unseen change.
                q("INSERT INTO CampusBookmark(accountId,cooperativeId,postId,seenEventRevision)
                   VALUES (?,'campus',?,?) ON DUPLICATE KEY UPDATE postId=CampusBookmark.postId")
                    .bind(actor)
                    .bind(post)
                    .bind(revision)
                    .execute(db)
                    .await?;
            } else {
                let result = q("UPDATE CampusBookmark SET seenEventRevision=?
                    WHERE accountId=? AND cooperativeId='campus' AND postId=? AND seenEventRevision<?")
                    .bind(revision)
                    .bind(actor)
                    .bind(post)
                    .bind(revision)
                    .execute(db)
                    .await?;
                if result.rows_affected() != 1 {
                    return Err(conflict("NO_EVENT_UPDATE"));
                }
            }
        }
        "unsave" => {
            // Do not reveal whether a now-inaccessible target still exists.
            q("DELETE FROM CampusBookmark WHERE accountId=? AND cooperativeId='campus' AND postId=?")
                .bind(actor)
                .bind(post)
                .execute(db)
                .await?;
        }
        "unblock" => {
            if q("DELETE FROM CampusBlock WHERE cooperativeId='campus' AND blockerId=? AND id=?")
                .bind(actor)
                .bind(post)
                .execute(db)
                .await?
                .rows_affected()
                != 1
            {
                return Err(err(404, "NOT_FOUND"));
            }
        }
        "block" | "report" => {
            let (author, _, _) = visible(db, actor, post, verified, false).await?;
            if author == actor {
                return Err(err(404, "NOT_FOUND"));
            }
            if action == "block" {
                let block = id();
                q("INSERT INTO CampusBlock(id,cooperativeId,blockerId,blockedId) VALUES (?,'campus',?,?)")
                    .bind(&block).bind(actor).bind(author).execute(db).await?;
                return Ok(json!({"id":block}));
            }
            report(db, actor, post, text(b, "category")?).await?;
        }
        _ => decide(db, actor, post, action, b).await?,
    }
    Ok(json!({"id":post}))
}

async fn report(db: &mut Db, actor: &str, post: &str, category: &str) -> Result<()> {
    if q("SELECT 1 FROM CampusReport WHERE postId=? AND reporterId=? AND cooperativeId='campus'")
        .bind(post)
        .bind(actor)
        .fetch_optional(&mut *db)
        .await?
        .is_some()
    {
        return Err(conflict("ALREADY_REPORTED"));
    }
    let count: i64 = scalar(
        "SELECT COUNT(*) FROM CampusReport WHERE reporterId=? AND cooperativeId='campus'
        AND createdAt>UTC_TIMESTAMP(3)-INTERVAL 10 MINUTE",
    )
    .bind(actor)
    .fetch_one(&mut *db)
    .await?;
    if count >= 3 {
        return Err(err(429, "REPORT_LIMIT"));
    }
    q("INSERT INTO CampusReport(postId,reporterId,cooperativeId,category) VALUES (?,?,'campus',?)")
        .bind(post)
        .bind(actor)
        .bind(category)
        .execute(db)
        .await?;
    Ok(())
}

async fn decide(db: &mut Db, actor: &str, post: &str, action: &str, b: &V) -> Result<()> {
    let owner = matches!(action, "withdraw" | "appeal");
    let state: String = scalar(
        "SELECT state FROM CampusPost WHERE id=? AND cooperativeId='campus'
        AND (authorId=?)=? FOR UPDATE",
    )
    .bind(post)
    .bind(actor)
    .bind(owner)
    .fetch_optional(&mut *db)
    .await?
    .ok_or_else(|| err(404, "NOT_FOUND"))?;
    let reports = q(
        "SELECT 1 FROM CampusReport WHERE postId=? AND cooperativeId='campus' AND closedAt IS NULL",
    )
    .bind(post)
    .fetch_optional(&mut *db)
    .await?;
    let pending = state == "FLAGGED" || reports.is_some();
    let outcome = crate::moderation::transition(&state, action, pending)
        .ok_or_else(|| conflict("CASE_CHANGED"))?;
    if !owner {
        // A dual-role account cannot adjudicate its own report or removal.
        if q(
            "SELECT 1 FROM CampusReport WHERE postId=? AND cooperativeId='campus' AND reporterId=?",
        )
        .bind(post)
        .bind(actor)
        .fetch_optional(&mut *db)
        .await?
        .is_some()
        {
            return Err(err(403, "INDEPENDENT_REVIEW_REQUIRED"));
        }
        if state == "APPEALED" {
            let reviewer: String = scalar(
                "SELECT actorId FROM CampusAction WHERE postId=? AND cooperativeId='campus'
                AND action='remove' ORDER BY sequence DESC LIMIT 1",
            )
            .bind(post)
            .fetch_one(&mut *db)
            .await?;
            if reviewer == actor {
                return Err(err(403, "INDEPENDENT_REVIEW_REQUIRED"));
            }
        }
    }
    q("UPDATE CampusPost SET state=?,message=IF(?='REMOVED','',message),eventAt=IF(?='REMOVED',NULL,eventAt),cardAnswer=IF(?='REMOVED',NULL,cardAnswer),courseCode=IF(?='REMOVED',NULL,courseCode) WHERE id=? AND cooperativeId='campus'")
        .bind(outcome).bind(outcome).bind(outcome).bind(outcome).bind(outcome).bind(post).execute(&mut *db).await?;
    if pending {
        q("UPDATE CampusReport SET closedAt=UTC_TIMESTAMP(3) WHERE postId=? AND cooperativeId='campus' AND closedAt IS NULL")
            .bind(post).execute(&mut *db).await?;
    }
    if outcome == "REMOVED" {
        q("DELETE FROM CampusMention WHERE postId=? AND cooperativeId='campus'")
            .bind(post)
            .execute(&mut *db)
            .await?;
    }
    let reason = if action == "withdraw" {
        "Withdrawn by author"
    } else {
        text(b, "reason")?
    };
    q(
        "INSERT INTO CampusAction(id,cooperativeId,postId,actorId,action,reason,previous,outcome)
        VALUES (?,'campus',?,?,?,?,?,?)",
    )
    .bind(id())
    .bind(post)
    .bind(actor)
    .bind(action)
    .bind(reason)
    .bind(state)
    .bind(outcome)
    .execute(db)
    .await?;
    Ok(())
}

mod mentions;
mod views;
pub(super) use views::list;
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn course_labels_normalise_only_the_allowed_separator() {
        for code in ["csc-001b", "CSC 001B", "Csc001B"] {
            assert_eq!(course_code(code).ok().as_deref(), Some("CSC001B"));
        }
        assert!(course_code("ABCDEFGH-1234Z").is_ok());
        for code in ["", "A2", "A B12", "ABC--12", "CSC１２", "CS1CD", "AB12345", "ABC 1 "] {
            assert!(course_code(code).is_err());
        }
    }

    #[test]
    fn private_marks_take_only_the_post_id_from_the_buyer() {
        for action in ["readMention", "unreadMention", "markApplied", "unmarkApplied", "markCard", "unmarkCard", "readReply", "unreadReply"] {
            let mut b = json!({"action":action,"id":id()});
            assert!(matches!(parse(&b), Ok(("board", "BUYER", _))));
            b["accountId"] = json!(id());
            assert!(parse(&b).is_err());
        }
    }

    #[test]
    fn replies_require_a_root_and_cannot_supply_a_topic() {
        let mut b = json!({"action":"reply","message":"Meet at noon"});
        assert!(parse(&b).is_err());
        b["parentId"] = json!(id());
        assert!(matches!(parse(&b), Ok(("board", "BUYER", _))));
        b["topic"] = json!("Gigs");
        assert!(parse(&b).is_err());
    }

    #[test]
    fn validates_authorship_content_and_moderator_role() {
        let mut b = json!({"action":"publish","topic":"Study","message":"   "});
        assert!(parse(&b).is_err());
        b["message"] = json!("Study SQL");
        assert!(matches!(parse(&b), Ok(("board", "BUYER", _))));
        b["authorId"] = json!("forged");
        assert!(parse(&b).is_err());
        let restore = json!({"action":"restore","id":id(),"reason":"No violation"});
        assert!(matches!(parse(&restore), Ok(("board", "STAFF", _))));
    }
}
