use super::*;
use std::collections::BTreeSet;

// A handle starts a word. Keep trailing punctuation out of the name without
// matching email addresses, longer handles, domain names or URL fragments.
fn handles(message: &str) -> BTreeSet<String> {
    message
        .split(|c: char| c.is_whitespace() || "(),;:[]{}!?<>“”‘’\"'".contains(c))
        .filter_map(|word| word.trim_end_matches('.').strip_prefix('@'))
        .filter(|name| {
            (3..=40).contains(&name.len())
                && name.as_bytes()[0].is_ascii_alphabetic()
                && name.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'-')
        })
        .map(str::to_ascii_lowercase)
        .collect()
}

// Resolve usernames once, in the publishing transaction. Don't lock other
// authors' Account rows or disclose which handles resolved to the sender.
pub(super) async fn index(db: &mut Db, post: &str, message: &str, verified: bool) -> Result<()> {
    let names = handles(message);
    if names.is_empty() {
        return Ok(());
    }
    let mut lookup = sqlx::QueryBuilder::new(
        "SELECT a.id FROM Account a
         JOIN Membership m ON m.accountId=a.id AND m.cooperativeId='campus' AND m.active=1
         JOIN RoleGrant g ON g.accountId=m.accountId AND g.cooperativeId=m.cooperativeId AND g.role='BUYER'
         JOIN CampusPost p ON p.cooperativeId=m.cooperativeId AND p.id=",
    );
    lookup.push_bind(post).push(
        " LEFT JOIN CampusPost root ON root.id=p.parentId AND root.cooperativeId=p.cooperativeId
          WHERE a.id<>p.authorId AND NOT EXISTS (
            SELECT 1 FROM CampusBlock b WHERE b.cooperativeId=m.cooperativeId AND
            ((b.blockerId=a.id AND b.blockedId IN (p.authorId,root.authorId)) OR
             (b.blockedId=a.id AND b.blockerId IN (p.authorId,root.authorId))))
          AND (m.boardVerified=1 OR ",
    );
    lookup.push_bind(verified).push("=0) AND a.username IN (");
    let mut list = lookup.separated(",");
    for name in names {
        list.push_bind(name);
    }
    lookup.push(") ORDER BY a.id");
    let recipients = lookup.build_query_scalar::<String>().fetch_all(&mut *db).await?;
    if !recipients.is_empty() {
        let mut insert = sqlx::QueryBuilder::new(
            "INSERT INTO CampusMention(accountId,cooperativeId,postId) ",
        );
        insert.push_values(recipients, |mut row, account| {
            row.push_bind(account).push_bind("campus").push_bind(post);
        });
        insert.build().execute(db).await?;
    }
    Ok(())
}

pub(super) async fn mark(
    db: &mut Db,
    actor: &str,
    post: &str,
    verified: bool,
    read: bool,
) -> Result<()> {
    visible(db, actor, post, verified, false).await?;
    // A repeated mark may change zero rows. Distinguish it from a missing mention.
    q("SELECT 1 FROM CampusMention WHERE accountId=? AND cooperativeId='campus' AND postId=? FOR UPDATE")
        .bind(actor)
        .bind(post)
        .fetch_optional(&mut *db)
        .await?
        .ok_or_else(|| err(404, "NOT_FOUND"))?;
    q("UPDATE CampusMention SET isRead=? WHERE accountId=? AND cooperativeId='campus' AND postId=?")
        .bind(read)
        .bind(actor)
        .bind(post)
        .execute(db)
        .await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn indexes_whole_handles_once_with_normal_punctuation() {
        let names = handles("@A-1, (@a-1)\n@peer! “@third” @peer.");
        assert_eq!(names, BTreeSet::from(["a-1".into(), "peer".into(), "third".into()]));
        assert!(handles("a@peer @peer.edu @@peer @peer_1 x/@peer @1abc @xy @péér").is_empty());
        assert_eq!(handles(&format!("@{}", "a".repeat(40))).len(), 1);
        assert!(handles(&format!("@{}", "a".repeat(41))).is_empty());
    }
}
