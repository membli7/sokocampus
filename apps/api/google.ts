import { createPublicKey, verify, type JsonWebKey } from "node:crypto";

type GoogleKey = JsonWebKey & { kid: string };
let cache: { keys: GoogleKey[]; until: number } | undefined;

async function signingKeys() {
  if (cache && Date.now() < cache.until) return cache.keys;
  const response = await fetch("https://www.googleapis.com/oauth2/v3/certs", {
    signal: AbortSignal.timeout(5000),
    redirect: "error",
  });
  if (!response.ok) throw Error("Signing keys unavailable");
  const { keys } = (await response.json()) as { keys: GoogleKey[] };
  const seconds = Number(response.headers.get("cache-control")?.match(/max-age=(\d+)/)?.[1] ?? 0);
  cache = { keys, until: Date.now() + Math.min(seconds, 3600) * 1000 };
  return keys;
}

export async function googleSubject(credential: string, clientId: string, nonce: string) {
  const [header, payload, signature, extra] = credential.split(".");
  if (!header || !payload || !signature || extra !== undefined) return null;
  try {
    const meta = JSON.parse(Buffer.from(header, "base64url").toString());
    if (meta.alg !== "RS256" || typeof meta.kid !== "string" || meta.crit) return null;
    const key = (await signingKeys()).find(
      (k) => k.kid === meta.kid && k.kty === "RSA" && k.use === "sig" && k.alg === "RS256",
    );
    if (
      !key ||
      !verify(
        "RSA-SHA256",
        Buffer.from(header + "." + payload),
        createPublicKey({ key, format: "jwk" }),
        Buffer.from(signature, "base64url"),
      )
    )
      return null;
    const claims = JSON.parse(Buffer.from(payload, "base64url").toString());
    const now = Math.floor(Date.now() / 1000);
    if (
      !["accounts.google.com", "https://accounts.google.com"].includes(claims.iss) ||
      !clientId ||
      claims.aud !== clientId ||
      (claims.azp && claims.azp !== clientId) ||
      !Number.isSafeInteger(claims.exp) ||
      claims.exp <= now ||
      !Number.isSafeInteger(claims.iat) ||
      claims.iat > now + 60 ||
      claims.nonce !== nonce ||
      !nonce ||
      typeof claims.sub !== "string" ||
      !claims.sub ||
      claims.sub.length > 255
    )
      return null;
    return claims.sub as string;
  } catch {
    return null;
  }
}
