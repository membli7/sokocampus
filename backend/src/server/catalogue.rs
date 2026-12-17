use super::*;
const PHOTOS: [&str; 3] = ["", "/produce/tomatoes.jpg", "/produce/carrots.jpg"];
macro_rules! source {()=>{" FROM Product t
 JOIN FarmerQuote f ON f.cooperativeId=t.cooperativeId AND f.productId=t.id
 JOIN Proposal pr ON pr.cooperativeId=f.cooperativeId AND pr.quoteId=f.id AND pr.state='PURCHASED'
 JOIN Purchase p ON p.cooperativeId=pr.cooperativeId AND p.proposalId=pr.id
 JOIN PurchaseLine pl ON pl.cooperativeId=p.cooperativeId AND pl.purchaseId=p.id
 JOIN Delivery d ON d.cooperativeId=pl.cooperativeId AND d.lineId=pl.id AND d.accepted>0
 JOIN Batch b ON b.cooperativeId=d.cooperativeId AND b.deliveryId=d.id AND b.quantity=d.accepted
 LEFT JOIN Listing l ON l.cooperativeId=t.cooperativeId AND l.productId=t.id WHERE t.cooperativeId='campus' "};}
pub(super) use source;
macro_rules! labels {()=>{"COALESCE(t.marketName,t.name) AS name,COALESCE(t.marketGrade,t.grade) AS grade,COALESCE(t.marketUnit,t.unit) AS unit,COALESCE(t.farmLabel,'') AS farm,COALESCE(t.photoPath,'') AS photo,CAST(l.price AS CHAR) AS price"};}
pub async fn market(db: &MySqlPool) -> Result<Vec<V>> {
    let sql = concat!(
        "SELECT l.id,",
        labels!(),
        ",CAST(SUM(b.onHand-b.reserved) AS SIGNED) AS available ",
        source!(),
        " AND l.published=1 AND l.price>0 AND b.blocked=0 GROUP BY t.cooperativeId,t.id,l.id,l.price ORDER BY name,grade,unit,l.id"
    );
    q(sql)
        .fetch_all(db)
        .await?
        .iter()
        .map(|r| card(r, true))
        .collect()
}
fn card(r: &sqlx::mysql::MySqlRow, public: bool) -> Result<V> {
    let s = |k: &str| r.try_get::<String, _>(k);
    let mut v = json!({"id":s("id")?,"name":s("name")?,"grade":s("grade")?,"unit":s("unit")?,"price":r.try_get::<Option<String>,_>("price")?,"available":r.try_get::<i64,_>("available")?});
    let farm = s("farm")?;
    let photo = s("photo")?;
    if !public || !farm.is_empty() {
        v["farm"] = json!(farm)
    }
    if !public || !photo.is_empty() && PHOTOS.contains(&photo.as_str()) {
        v["photo"] = json!(photo)
    }
    if !public {
        v["version"] = json!(r.try_get::<i32, _>("version")?);
        v["onHand"] = json!(r.try_get::<i64, _>("onHand")?);
        v["reserved"] = json!(r.try_get::<i64, _>("reserved")?);
        v["published"] = json!(r.try_get::<Option<bool>, _>("published")?.unwrap_or(false));
    }
    Ok(v)
}
pub async fn cards(db: &mut Db, product: Option<&str>) -> Result<Vec<V>> {
    let sql = concat!(
        "SELECT t.id,",
        labels!(),
        ",t.catalogueVersion AS version,l.published,CAST(SUM(b.onHand) AS SIGNED) AS onHand,CAST(SUM(b.reserved) AS SIGNED) AS reserved,CAST(SUM(IF(b.blocked,0,b.onHand-b.reserved)) AS SIGNED) AS available ",
        source!(),
        " AND (? IS NULL OR t.id=?) GROUP BY t.cooperativeId,t.id,l.id,l.price,l.published ORDER BY name,grade,unit,t.id"
    );
    q(sql)
        .bind(product)
        .bind(product)
        .fetch_all(db)
        .await?
        .iter()
        .map(|r| card(r, false))
        .collect()
}
pub fn parse(b: &V) -> Result<shop::Parsed> {
    let product = uuid(b, "productId")?;
    let version = num(b, "version")?;
    let key = uuid(b, "key")?;
    match text(b, "action")? {
        "price" => {
            fields(
                b,
                &[
                    "action",
                    "productId",
                    "version",
                    "key",
                    "price",
                    "published",
                ],
            )?;
            let price = text(b, "price")?;
            let published = b["published"].as_bool().ok_or_else(invalid)?;
            Ok((
                "catalogue-price",
                "TREASURER",
                json!({"productId":product,"version":version,"key":key,"action":"price","price":price,"published":published}),
            ))
        }
        "details" => {
            fields(
                b,
                &[
                    "action",
                    "productId",
                    "version",
                    "key",
                    "name",
                    "grade",
                    "unit",
                    "farm",
                    "photo",
                ],
            )?;
            let label = |k: &str| {
                let s = text(b, k)?.trim();
                if s.is_empty() || s.chars().count() > 120 {
                    return Err(err(400, "INVALID_DETAILS"));
                }
                Ok(s)
            };
            Ok((
                "catalogue-details",
                "STAFF",
                json!({"productId":product,"version":version,"key":key,"action":"details","name":label("name")?,"unit":label("unit")?,"grade":label("grade")?,"farm":label("farm")?,"photo":text(b,"photo")?}),
            ))
        }
        _ => Err(err(400, "INVALID_ACTION")),
    }
}
pub async fn save(db: &mut Db, cmd: &shop::Command<'_>, b: &V) -> Result<V> {
    let product = text(b, "productId")?;
    let version = num(b, "version")?;
    let pricing = b["action"] == "price";
    if pricing && cents(text(b, "price")?).unwrap_or(0) <= 0 {
        return Err(Failure(
            400,
            "INVALID_PRICE",
            json!({"price":"Enter a positive price with two decimal places."}),
        ));
    }
    if !pricing && !PHOTOS.contains(&text(b, "photo")?) {
        return Err(err(400, "INVALID_PHOTO"));
    }
    q("SELECT id FROM Product WHERE cooperativeId='campus' AND id=? FOR UPDATE")
        .bind(product)
        .fetch_optional(&mut *db)
        .await?;
    let row = cards(db, Some(product))
        .await?
        .pop()
        .ok_or_else(|| err(404, "PRODUCT_NOT_FOUND"))?;
    if row["version"] != version {
        return Err(conflict("PRODUCT_CHANGED"));
    }
    let published = if pricing {
        let publish = b["published"] == true;
        if publish && row["available"] == 0 {
            return Err(conflict("NO_AVAILABLE_STOCK"));
        }
        let price = text(b, "price")?;
        q("INSERT INTO Listing(cooperativeId,id,productId,pricedById,price,published) VALUES ('campus',?,?,?,?,?) ON DUPLICATE KEY UPDATE pricedById=?,price=?,published=?").bind(id()).bind(product).bind(cmd.actor).bind(price).bind(publish).bind(cmd.actor).bind(price).bind(publish).execute(&mut *db).await?;
        publish
    } else {
        q("UPDATE Product SET marketName=?,marketGrade=?,marketUnit=?,farmLabel=?,photoPath=NULLIF(?,'') WHERE cooperativeId='campus' AND id=?").bind(text(b,"name")?).bind(text(b,"grade")?).bind(text(b,"unit")?).bind(text(b,"farm")?).bind(text(b,"photo")?).bind(product).execute(&mut *db).await?;
        let keep =
            row["published"] == true && ["name", "grade", "unit"].iter().all(|k| row[*k] == b[*k]);
        if !keep {
            q("UPDATE Listing SET published=0 WHERE cooperativeId='campus' AND productId=?")
                .bind(product)
                .execute(&mut *db)
                .await?;
        }
        keep
    };
    q("UPDATE Product SET catalogueVersion=catalogueVersion+1 WHERE cooperativeId='campus' AND id=?").bind(product).execute(db).await?;
    Ok(json!({"productId":product,"version":version+1,"published":published}))
}
