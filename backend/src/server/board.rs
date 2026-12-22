use super::*;

pub(super) fn parse(b: &V) -> Result<shop::Parsed> {
    let action = text(b, "action")?;
    if action == "publish" {
        fields(b, &["action", "key", "topic", "message"])?;
        let topic = text(b, "topic")?;
        let message = text(b, "message")?.trim();
        if !matches!(topic, "Study" | "Events" | "Gigs" | "Exchange" | "Lost & found")
            || message.is_empty()
            || message.chars().count() > 600
            || message.chars().any(|c| c.is_control() && c != '\n')
        {
            return Err(invalid());
        }
        return Ok((
            "board",
            "BUYER",
            json!({"action":action,"topic":topic,"message":message}),
        ));
    }
    fields(b, &["action", "key", "id"])?;
    let role = match action {
        "withdraw" | "report" => "BUYER",
        "remove" | "restore" => "STAFF",
        _ => return Err(invalid()),
    };
    Ok(("board", role, json!({"action":action,"id":uuid(b,"id")?})))
}

pub(super) async fn save(db: &mut Db, cmd: &shop::Command<'_>, b: &V) -> Result<V> {
    let action = text(b, "action")?;
    if action == "publish" {
        // shop::write holds the actor's account lock through commit.
        let count: i64 = scalar("SELECT COUNT(*) FROM CampusPost WHERE authorId=? AND cooperativeId='campus' AND createdAt>UTC_TIMESTAMP(3)-INTERVAL 1 MINUTE FOR UPDATE")
            .bind(cmd.actor).fetch_one(&mut *db).await?;
        if count >= 5 {
            return Err(err(429, "TRY_LATER"));
        }
        let post = id();
        q("INSERT INTO CampusPost(id,cooperativeId,authorId,topic,message) VALUES (?,'campus',?,?,?)")
            .bind(&post)
            .bind(cmd.actor)
            .bind(text(b, "topic")?)
            .bind(text(b, "message")?)
            .execute(db)
            .await?;
        return Ok(json!({"id":post}));
    }
    let post = uuid(b, "id")?;
    let result = match action {
        "withdraw" => q("UPDATE CampusPost SET state='REMOVED', message='' WHERE cooperativeId='campus' AND id=? AND authorId=? AND state IN ('VISIBLE','FLAGGED')").bind(post).bind(cmd.actor).execute(db).await?,
        "report" => q("UPDATE CampusPost SET state='FLAGGED' WHERE cooperativeId='campus' AND id=? AND authorId<>? AND state='VISIBLE'").bind(post).bind(cmd.actor).execute(db).await?,
        "remove" => q("UPDATE CampusPost SET state='REMOVED', message='' WHERE cooperativeId='campus' AND id=? AND state='FLAGGED'").bind(post).execute(db).await?,
        "restore" => q("UPDATE CampusPost SET state='VISIBLE' WHERE cooperativeId='campus' AND id=? AND state='FLAGGED'").bind(post).execute(db).await?,
        _ => return Err(invalid()),
    };
    if result.rows_affected() != 1 {
        return Err(err(404, "NOT_FOUND"));
    }
    Ok(json!({"id":post}))
}

pub(super) async fn list(db: &mut Db, actor: &str, cursor: Option<&str>, review: bool) -> Result<V> {
    let rows = q("SELECT p.id,p.topic,p.message,a.username,p.authorId,
 DATE_FORMAT(p.createdAt,'%Y-%m-%dT%H:%i:%sZ')
 FROM CampusPost p JOIN Account a ON a.id=p.authorId
 JOIN Membership m ON m.accountId=p.authorId AND m.cooperativeId=p.cooperativeId AND m.active=1
 WHERE p.cooperativeId='campus' AND p.state=?
 AND (? IS NULL OR (p.createdAt,p.id)<(SELECT createdAt,id FROM CampusPost WHERE cooperativeId='campus' AND id=?))
 ORDER BY p.createdAt DESC,p.id DESC LIMIT 21")
        .bind(if review { "FLAGGED" } else { "VISIBLE" })
        .bind(cursor)
        .bind(cursor)
        .fetch_all(db)
        .await?;
    let mut items = vec![];
    for row in rows.iter().take(20) {
        let s = |i: usize| row.get::<String, _>(i);
        items.push(json!({"id":s(0),"topic":s(1),"message":s(2),"author":s(3),"mine":s(4)==actor,"createdAt":s(5)}));
    }
    let next = (rows.len() > 20).then(|| &items[19]["id"]);
    Ok(json!({"items":items,"next":next}))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_authorship_content_and_moderator_role() {
        let mut b = json!({"action":"publish","topic":"Study","message":"   "});
        assert!(parse(&b).is_err());
        b["message"] = json!("Study SQL");
        assert!(matches!(parse(&b), Ok(("board", "BUYER", _))));
        b["authorId"] = json!("forged");
        assert!(parse(&b).is_err());
        let restore = json!({"action":"restore","id":id()});
        assert!(matches!(parse(&restore), Ok(("board", "STAFF", _))));
    }
}
