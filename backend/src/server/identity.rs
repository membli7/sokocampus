use super::*;
use hmac::{Hmac, Mac};
use subtle::ConstantTimeEq;

pub(super) struct Actor {
    pub id: String,
    username: String,
    roles: Vec<String>,
}
impl Actor {
    pub fn has(&self, role: &str) -> bool {
        self.roles.iter().any(|r| r == role)
    }
}
pub(super) struct Browser {
    raw: String,
    nonce: String,
}
fn cookie(h: &HeaderMap, name: &str) -> String {
    let mut parts = h
        .get_all("cookie")
        .iter()
        .filter_map(|v| v.to_str().ok())
        .flat_map(|s| s.split(';'))
        .filter_map(|p| p.trim().split_once('='))
        .filter(|(k, _)| *k == name);
    if let Some((_, s)) = parts.next()
        && parts.next().is_none()
        && s.len() == 64
        && s.bytes()
            .all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase())
    {
        return s.into();
    }
    String::new()
}
fn token() -> String {
    hex::encode(rand::random::<[u8; 32]>())
}
fn sign(app: &App, s: &str) -> String {
    let mut mac = Hmac::<Sha256>::new_from_slice(&app.secret).unwrap();
    mac.update(s.as_bytes());
    format!("{}{}", s, hex::encode(&mac.finalize().into_bytes()[..16]))
}
fn reply(name: &str, value: &str, data: V) -> Response {
    let age = if value.is_empty() { 0 } else { 28800 };
    let secure = if env::var("NODE_ENV").as_deref() == Ok("production") {
        "; Secure"
    } else {
        ""
    };
    (
        [(
            "set-cookie",
            format!(
                "{name}={value}; HttpOnly; SameSite=Strict; Path=/api/v1; Max-Age={age}{secure}"
            ),
        )],
        Json(data),
    )
        .into_response()
}
impl Browser {
    pub fn new(app: &App, h: &HeaderMap) -> Self {
        let mut nonce = cookie(h, "nonce");
        if !nonce.is_empty()
            && !bool::from(sign(app, &nonce[..32]).as_bytes().ct_eq(nonce.as_bytes()))
        {
            nonce.clear()
        }
        Self {
            raw: cookie(h, "soko"),
            nonce,
        }
    }
    pub fn verify(&self, app: &App, h: &HeaderMap) -> Result<()> {
        let expected = digest(format!("{}:{}", self.nonce, self.raw));
        if self.nonce.is_empty()
            || h.get("origin").map(|s| s.as_bytes()) != Some(app.origin.as_bytes())
            || !h
                .get("x-csrf")
                .is_some_and(|v| bool::from(v.as_bytes().ct_eq(expected.as_bytes())))
        {
            return Err(err(403, "REFRESH"));
        }
        Ok(())
    }
    async fn actor(&self, c: &mut Db) -> Result<Option<Actor>> {
        if self.raw.is_empty() {
            return Ok(None);
        }
        let rows=sqlx::query_as::<_,(String,String,String)>("SELECT a.id,a.username,CAST(g.role AS CHAR) FROM Session s JOIN Account a ON a.id=s.accountId JOIN Membership m ON m.accountId=a.id AND m.active=1 AND m.cooperativeId='campus' JOIN RoleGrant g ON g.accountId=m.accountId AND g.cooperativeId=m.cooperativeId WHERE s.digest=? AND s.expiresAt>UTC_TIMESTAMP(3) ORDER BY g.role").bind(digest(&self.raw)).fetch_all(c).await?;
        Ok(rows.first().map(|(id, username, _)| Actor {
            id: id.clone(),
            username: username.clone(),
            roles: rows.iter().map(|r| r.2.clone()).collect(),
        }))
    }
    pub async fn require(&self, c: &mut Db) -> Result<Actor> {
        self.actor(c).await?.ok_or_else(|| err(401, "SIGN_IN"))
    }
    pub async fn locked(&self, c: &mut Db) -> Result<Actor> {
        let first = self.require(c).await?;
        q("SELECT id FROM Account WHERE id=? FOR UPDATE")
            .bind(&first.id)
            .fetch_one(&mut *c)
            .await?;
        let current = self.require(c).await?;
        if current.id != first.id {
            return Err(err(401, "SIGN_IN"));
        }
        Ok(current)
    }
    pub async fn profile(&self, app: &App) -> Result<Response> {
        let actor = self.actor(&mut *app.pool.acquire().await?).await?;
        let nonce = if self.nonce.is_empty() {
            sign(app, &token()[..32])
        } else {
            self.nonce.clone()
        };
        let mut profile = json!({"csrf":digest(format!("{}:{}",nonce,self.raw)),"roles":[]});
        if let Some(a) = actor {
            profile["username"] = json!(a.username);
            profile["roles"] = json!(a.roles)
        } else if !app.google.is_empty() {
            profile["googleClientId"] = json!(app.google);
            profile["googleNonce"] = json!(digest(format!("google:{nonce}")))
        }
        Ok(reply("nonce", &nonce, profile))
    }
    pub async fn command(&self, app: &App, body: V) -> Result<Response> {
        let action = text(&body, "action")?;
        match action {
            "logout" => {
                fields(&body, &["action"])?;
                q("DELETE FROM Session WHERE digest=?")
                    .bind(digest(&self.raw))
                    .execute(&app.pool)
                    .await?;
                return Ok(reply("soko", "", json!({"ok":true})));
            }
            "signup" | "login" => fields(&body, &["action", "username", "password"])?,
            "password" => fields(&body, &["action", "password", "newPassword"])?,
            "google" => fields(&body, &["action", "credential"])?,
            _ => return Err(err(400, "INVALID_ACTION")),
        }
        let client = digest(&self.nonce);
        let name = if matches!(action, "login" | "signup") {
            let name = text(&body, "username")?;
            if !(3..=40).contains(&name.len())
                || !name.as_bytes()[0].is_ascii_lowercase()
                || !name
                    .bytes()
                    .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
            {
                return Err(invalid());
            }
            name
        } else {
            ""
        };
        let password = |key: &str| -> Result<String> {
            let s = text(&body, key)?;
            if !(12..=128).contains(&s.encode_utf16().count()) {
                return Err(invalid());
            }
            Ok(s.into())
        };
        let pass = if action == "google" {
            String::new()
        } else {
            password("password")?
        };
        limit(app, format!("browser:{client}"), 30)?;
        let bad = || err(401, "INVALID_LOGIN");
        let (account, hash) = match action {
            "signup" | "google" => {
                limit(app, format!("{action}:{client}"), 6)?;
                if action == "google" && app.google.is_empty() {
                    return Err(err(503, "GOOGLE_DISABLED"));
                }
                if self.actor(&mut *app.pool.acquire().await?).await?.is_some() {
                    return Err(conflict("SIGNED_IN"));
                }
                if action == "signup" {
                    if matches!(name, "buyer" | "treasurer" | "staff")
                        || name.starts_with("google-")
                    {
                        return Err(unavailable());
                    }
                    let hash = derive(app, pass, None).await?;
                    register(&app.pool, name, &hash, false).await?;
                    return Ok(Json(json!({"ok":true})).into_response());
                }
                let credential = text(&body, "credential")?;
                if credential.is_empty() || credential.len() > 8192 {
                    return Err(invalid());
                }
                let subject = google(app, credential, &digest(format!("google:{}", self.nonce)))
                    .await
                    .ok_or_else(|| err(401, "INVALID_GOOGLE"))?;
                let fp = digest(format!("accounts.google.com:{subject}"));
                let hash = format!("google:{fp}");
                let account =
                    register(&app.pool, &format!("google-{}", &fp[..32]), &hash, true).await?;
                (account, hash)
            }
            "login" => {
                limit(app, format!("login:{name}"), 6)?;
                let (account, hash) = sqlx::query_as::<_, (String, String)>(
                    "SELECT id,passwordHash FROM Account WHERE username=?",
                )
                .bind(name)
                .fetch_optional(&app.pool)
                .await?
                .unwrap_or_default();
                let check = derive(app, pass, Some(&hash)).await?;
                if !bool::from(hash.as_bytes().ct_eq(check.as_bytes())) {
                    return Err(bad());
                }
                (account, hash)
            }
            _ => {
                let next = password("newPassword")?;
                let actor = self.require(&mut *app.pool.acquire().await?).await?;
                limit(app, format!("change:{}", actor.id), 6)?;
                let old: String = scalar("SELECT passwordHash FROM Account WHERE id=?")
                    .bind(&actor.id)
                    .fetch_one(&app.pool)
                    .await?;
                let same = next == pass;
                let check = derive(app, pass, Some(&old)).await?;
                if !bool::from(old.as_bytes().ct_eq(check.as_bytes())) {
                    return Err(err(401, "CURRENT_PASSWORD"));
                }
                if same {
                    return Err(Failure(
                        400,
                        "NEW_PASSWORD",
                        json!({"newPassword":"Choose a different password."}),
                    ));
                }
                let hash = derive(app, next, None).await?;
                let mut tx = app.pool.begin().await?;
                if self.locked(&mut tx).await?.id != actor.id {
                    return Err(err(401, "SIGN_IN"));
                }
                q("UPDATE Account SET passwordHash=? WHERE id=?")
                    .bind(hash)
                    .bind(&actor.id)
                    .execute(&mut *tx)
                    .await?;
                q("DELETE FROM Session WHERE accountId=?")
                    .bind(&actor.id)
                    .execute(&mut *tx)
                    .await?;
                q("INSERT INTO IdentityAudit(id,actor,subject,action) VALUES (?,?,?,'password')")
                    .bind(id())
                    .bind(actor.id)
                    .bind(actor.username)
                    .execute(&mut *tx)
                    .await?;
                tx.commit().await?;
                return Ok(reply("soko", "", json!({"ok":true})));
            }
        };
        let mut tx = app.pool.begin().await?;
        let current:Option<String>=scalar("SELECT a.passwordHash FROM Account a JOIN Membership m ON m.accountId=a.id AND m.cooperativeId='campus' AND m.active=1 JOIN RoleGrant g ON g.accountId=m.accountId AND g.cooperativeId=m.cooperativeId WHERE a.id=? LIMIT 1 FOR UPDATE").bind(&account).fetch_optional(&mut *tx).await?;
        if current.as_ref() != Some(&hash) {
            return Err(bad());
        }
        let raw = token();
        q("DELETE FROM Session WHERE digest=? OR expiresAt<=UTC_TIMESTAMP(3)")
            .bind(digest(&self.raw))
            .execute(&mut *tx)
            .await?;
        q("INSERT INTO Session(digest,accountId,expiresAt) VALUES (?,?,UTC_TIMESTAMP(3)+INTERVAL 8 HOUR)").bind(digest(&raw)).bind(account).execute(&mut *tx).await?;
        tx.commit().await?;
        Ok(reply("soko", &raw, json!({"ok":true})))
    }
}
fn unavailable() -> Failure {
    Failure(
        409,
        "USERNAME_UNAVAILABLE",
        json!({"username":"Choose another username."}),
    )
}
async fn register(pool: &MySqlPool, name: &str, hash: &str, google: bool) -> Result<String> {
    let mut tx = pool.begin().await?;
    let account = id();
    q("INSERT INTO Cooperative(id) VALUES ('campus') ON DUPLICATE KEY UPDATE id=id")
        .execute(&mut *tx)
        .await?;
    let insert = q("INSERT INTO Account(id,username,passwordHash) VALUES (?,?,?)")
        .bind(&account)
        .bind(name)
        .bind(hash)
        .execute(&mut *tx)
        .await;
    if let Err(e) = insert {
        if !e
            .as_database_error()
            .is_some_and(|e| e.is_unique_violation())
        {
            return Err(e.into());
        }
        if !google {
            return Err(unavailable());
        }
        return scalar("SELECT id FROM Account WHERE username=? AND passwordHash=?")
            .bind(name)
            .bind(hash)
            .fetch_optional(&mut *tx)
            .await?
            .ok_or_else(|| err(401, "INVALID_LOGIN"));
    }
    q("INSERT INTO Membership(accountId,cooperativeId,active) VALUES (?,'campus',1)")
        .bind(&account)
        .execute(&mut *tx)
        .await?;
    q("INSERT INTO RoleGrant(accountId,cooperativeId,role) VALUES (?,'campus','BUYER')")
        .bind(&account)
        .execute(&mut *tx)
        .await?;
    q("INSERT INTO IdentityAudit(id,actor,subject,action) VALUES (?,?,?,?)")
        .bind(id())
        .bind(if google {
            &account
        } else {
            "self-registration"
        })
        .bind(name)
        .bind(if google {
            "google signup BUYER"
        } else {
            "create BUYER"
        })
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(account)
}
async fn derive(app: &App, password: String, old: Option<&str>) -> Result<String> {
    let salt = old
        .and_then(|s| s.split_once(':'))
        .filter(|(s, _)| s.len() == 32)
        .map(|(s, _)| s.to_string())
        .unwrap_or_else(|| token()[..32].into());
    let _permit = app.hashing.acquire().await.unwrap();
    tokio::task::spawn_blocking(move || {
        let mut key = [0u8; 64];
        scrypt::scrypt(
            password.as_bytes(),
            salt.as_bytes(),
            &scrypt::Params::new(17, 8, 1, 64).unwrap(),
            &mut key,
        )
        .unwrap();
        format!("{salt}:{}", hex::encode(key))
    })
    .await
    .map_err(|_| err(503, "UNAVAILABLE"))
}
fn limit(app: &App, key: String, max: usize) -> Result<()> {
    let mut map = app.limits.lock().unwrap();
    map.retain(|_, v| v.last().is_some_and(|t| t.elapsed().as_secs() < 60));
    let denied = || err(429, "TRY_LATER");
    if map.len() >= 10000 && !map.contains_key(&key) {
        return Err(denied());
    }
    let hits = map.entry(key).or_default();
    hits.retain(|t| t.elapsed().as_secs() < 60);
    if hits.len() >= max {
        return Err(denied());
    }
    hits.push(Instant::now());
    Ok(())
}
async fn google(app: &App, jwt: &str, nonce: &str) -> Option<String> {
    use jsonwebtoken::{
        Algorithm, DecodingKey, Validation, decode, decode_header, get_current_timestamp,
    };
    let header = decode_header(jwt).ok()?;
    if header.alg != Algorithm::RS256 {
        return None;
    }
    let kid = header.kid?;
    let keys: V = if cfg!(debug_assertions)
        && app.pool.connect_options().get_database() == Some("soko_integration")
    {
        serde_json::from_str(&env::var("SOKO_FIXTURE_JWKS").ok()?).ok()?
    } else {
        reqwest::Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .timeout(std::time::Duration::from_secs(5))
            .build()
            .ok()?
            .get("https://www.googleapis.com/oauth2/v3/certs")
            .send()
            .await
            .ok()?
            .error_for_status()
            .ok()?
            .json()
            .await
            .ok()?
    };
    let key = keys["keys"].as_array()?.iter().find(|k| {
        k["kid"] == kid && k["kty"] == "RSA" && k["use"] == "sig" && k["alg"] == "RS256"
    })?;
    let rsa = DecodingKey::from_rsa_components(key["n"].as_str()?, key["e"].as_str()?).ok()?;
    let mut validation = Validation::new(Algorithm::RS256);
    validation.leeway = 0;
    validation.set_audience(&[&app.google]);
    validation.set_issuer(&["accounts.google.com", "https://accounts.google.com"]);
    let c = decode::<V>(jwt, &rsa, &validation).ok()?.claims;
    let now = get_current_timestamp();
    let sub = c["sub"].as_str()?;
    if c["nonce"] != nonce
        || c["aud"] != app.google
        || c.get("azp").is_some_and(|azp| azp != &app.google)
        || c["exp"].as_u64()? <= now
        || c["iat"].as_u64()? > now + 60
        || sub.is_empty()
        || sub.len() > 255
    {
        return None;
    }
    Some(sub.into())
}
