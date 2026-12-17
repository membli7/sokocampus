use super::*;
use crate::pickup::{change_allowed, minute};

pub(super) fn parse(b: &V) -> Result<shop::Parsed> {
    fields(b, &["key", "id", "startsAt", "endsAt", "capacity"])?;
    let slot = b.get("id").map(|_| uuid(b, "id")).transpose()?;
    let start = text(b, "startsAt")?;
    let end = text(b, "endsAt")?;
    if !minute(start) || !minute(end) || start >= end {
        return Err(Failure(
            400,
            "INVALID_WINDOW",
            json!({"endsAt":"Choose a valid time after the start."}),
        ));
    }
    let capacity = num(b, "capacity")?;
    if capacity == 0 {
        return Err(Failure(
            400,
            "INVALID_QUANTITY",
            json!({"capacity":"Allow at least one order."}),
        ));
    }
    Ok((
        "pickup-slot",
        "STAFF",
        json!({"id":slot,"startsAt":start,"endsAt":end,"capacity":capacity}),
    ))
}

pub(super) async fn list(db: &mut Db, cursor: Option<&str>) -> Result<V> {
    let rows = q("SELECT id,
         DATE_FORMAT(startsAt,'%Y-%m-%dT%H:%i:%sZ'),
         DATE_FORMAT(endsAt,'%Y-%m-%dT%H:%i:%sZ'),capacity,committed
         FROM PickupSlot
         WHERE cooperativeId='campus' AND startsAt>UTC_TIMESTAMP(3)
         AND (? IS NULL OR startsAt>(
             SELECT startsAt FROM PickupSlot WHERE cooperativeId='campus' AND id=?))
         ORDER BY startsAt LIMIT 21")
    .bind(cursor)
    .bind(cursor)
    .fetch_all(db)
    .await?;
    let items: Vec<_> = rows
        .iter()
        .take(20)
        .map(|r| {
            json!({
                "id":r.get::<String,_>(0),
                "startsAt":r.get::<String,_>(1),
                "endsAt":r.get::<String,_>(2),
                "capacity":r.get::<i32,_>(3),
                "committed":r.get::<i32,_>(4)
            })
        })
        .collect();
    let next = (rows.len() > 20).then(|| &items[19]["id"]);
    Ok(json!({"items":items,"next":next}))
}

pub(super) async fn save(db: &mut Db, cmd: &shop::Command<'_>, p: &V) -> Result<V> {
    let start = text(p, "startsAt")?[..19].replace('T', " ");
    let end = text(p, "endsAt")?[..19].replace('T', " ");
    let capacity = num(p, "capacity")?;
    let editing = p["id"].as_str();
    let slot = editing.map(str::to_owned).unwrap_or_else(id);
    if editing.is_some() {
        let row = q("SELECT committed,CAST(startsAt<>? OR endsAt<>? AS SIGNED)
             FROM PickupSlot
             WHERE cooperativeId='campus' AND id=? AND startsAt>UTC_TIMESTAMP(3) FOR UPDATE")
        .bind(&start)
        .bind(&end)
        .bind(&slot)
        .fetch_optional(&mut *db)
        .await?
        .ok_or_else(|| conflict("SLOT_UNAVAILABLE"))?;
        if !change_allowed(row.get(0), capacity, row.get::<i64, _>(1) != 0) {
            return Err(conflict("SLOT_BOOKED"));
        }
    }
    let future: i64 = scalar("SELECT CAST(CAST(? AS DATETIME)>UTC_TIMESTAMP(3) AS SIGNED)")
        .bind(&start)
        .fetch_one(&mut *db)
        .await?;
    if future == 0 {
        return Err(conflict("SLOT_PAST"));
    }
    let sql = if editing.is_some() {
        "UPDATE PickupSlot SET startsAt=?,endsAt=?,capacity=?,staffId=? WHERE cooperativeId='campus' AND id=? AND startsAt>UTC_TIMESTAMP(3)"
    } else {
        "INSERT INTO PickupSlot(startsAt,endsAt,capacity,staffId,id,cooperativeId) VALUES(?,?,?,?,?,'campus')"
    };
    let result = q(sql)
        .bind(&start)
        .bind(&end)
        .bind(capacity)
        .bind(cmd.actor)
        .bind(&slot)
        .execute(&mut *db)
        .await
        .map_err(|e| {
            if e.as_database_error()
                .is_some_and(|d| d.is_unique_violation())
            {
                conflict("SLOT_EXISTS")
            } else {
                e.into()
            }
        })?;
    if result.rows_affected() != 1 {
        return Err(conflict("SLOT_UNAVAILABLE"));
    }
    q(
        "INSERT INTO OutboxJob(cooperativeId,id,operation,source,state,dueAt)
         VALUES('campus',?,'slot-start',?,'PENDING',?)
         ON DUPLICATE KEY UPDATE
         dueAt=?,state='PENDING',attempts=0,leaseToken=NULL,leaseUntil=NULL",
    )
    .bind(id())
    .bind(&slot)
    .bind(&start)
    .bind(&start)
    .execute(db)
    .await?;
    Ok(json!({"id":slot}))
}
