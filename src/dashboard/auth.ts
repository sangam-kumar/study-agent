// Tokens for the dashboard. Two kinds, both HMAC-SHA256 signed with a key derived from ADMIN_TOKEN:
//
//   link     L.<expiry>.<nonce>.<sig>   10 minutes, single use (the nonce is consumed by the caller)
//   session  S.<expiry>.<sig>           7 days, kept in a cookie
//
// The signature covers the kind, so one cannot be passed off as the other. Comparison is constant time.

const enc = new TextEncoder();

export const LINK_TTL_MS = 10 * 60_000;
export const SESSION_TTL_MS = 7 * 24 * 3_600_000;
export const COOKIE_NAME = "dash";

const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");

async function hmac(keyBytes: ArrayBuffer | Uint8Array, message: string): Promise<ArrayBuffer> {
  const raw = keyBytes as BufferSource;
  const key = await crypto.subtle.importKey("raw", raw, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return crypto.subtle.sign("HMAC", key, enc.encode(message));
}

/** The signing key. Derived, so a token can never be mistaken for the admin token and the admin token is never in a link. */
export async function deriveKey(adminToken: string): Promise<ArrayBuffer> {
  return hmac(enc.encode(adminToken), "study-agent-dashboard-v1");
}

/** Constant-time equality of two strings, whatever their lengths. */
async function safeEqual(a: string, b: string): Promise<boolean> {
  const [da, db] = await Promise.all([crypto.subtle.digest("SHA-256", enc.encode(a)), crypto.subtle.digest("SHA-256", enc.encode(b))]);
  const x = new Uint8Array(da);
  const y = new Uint8Array(db);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

const randomNonce = () => hex(crypto.getRandomValues(new Uint8Array(16)).buffer as ArrayBuffer);

export interface LinkToken {
  token: string;
  nonce: string;
  expiresAt: number;
}

export async function makeLink(key: ArrayBuffer, nowMs: number): Promise<LinkToken> {
  const expiresAt = nowMs + LINK_TTL_MS;
  const nonce = randomNonce();
  const sig = hex(await hmac(key, `L.${expiresAt}.${nonce}`));
  return { token: `L.${expiresAt}.${nonce}.${sig}`, nonce, expiresAt };
}

/** The nonce when the link is genuine and unexpired; otherwise null. Whether it was already used is the caller's check. */
export async function verifyLink(key: ArrayBuffer, token: string | null | undefined, nowMs: number): Promise<{ nonce: string; expiresAt: number } | null> {
  const m = /^L\.(\d{10,16})\.([0-9a-f]{32})\.([0-9a-f]{64})$/.exec(token ?? "");
  if (!m) return null;
  const expiresAt = Number(m[1]);
  if (!(expiresAt > nowMs) || expiresAt > nowMs + LINK_TTL_MS + 60_000) return null;
  const good = hex(await hmac(key, `L.${m[1]}.${m[2]}`));
  return (await safeEqual(good, m[3])) ? { nonce: m[2], expiresAt } : null;
}

export async function makeSession(key: ArrayBuffer, nowMs: number): Promise<{ token: string; expiresAt: number }> {
  const expiresAt = nowMs + SESSION_TTL_MS;
  const sig = hex(await hmac(key, `S.${expiresAt}`));
  return { token: `S.${expiresAt}.${sig}`, expiresAt };
}

export async function verifySession(key: ArrayBuffer, token: string | null | undefined, nowMs: number): Promise<boolean> {
  const m = /^S\.(\d{10,16})\.([0-9a-f]{64})$/.exec(token ?? "");
  if (!m) return false;
  const expiresAt = Number(m[1]);
  if (!(expiresAt > nowMs) || expiresAt > nowMs + SESSION_TTL_MS + 60_000) return false;
  return safeEqual(hex(await hmac(key, `S.${m[1]}`)), m[2]);
}

/** The session token from a Cookie header, or null. */
export function sessionFromCookie(header: string | null): string | null {
  if (!header) return null;
  for (const part of header.split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === COOKIE_NAME) return part.slice(i + 1).trim();
  }
  return null;
}

export function sessionCookie(token: string, expiresAt: number, nowMs: number, secure: boolean): string {
  const maxAge = Math.max(0, Math.floor((expiresAt - nowMs) / 1000));
  return `${COOKIE_NAME}=${token}; Max-Age=${maxAge}; Path=/; HttpOnly; SameSite=Lax${secure ? "; Secure" : ""}`;
}
