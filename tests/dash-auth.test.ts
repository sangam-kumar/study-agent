import { test } from "node:test";
import assert from "node:assert/strict";
import {
  COOKIE_NAME, LINK_TTL_MS, SESSION_TTL_MS, deriveKey, makeLink, makeSession, sessionCookie, sessionFromCookie, verifyLink, verifySession,
} from "../src/dashboard/auth.ts";

const NOW = Date.UTC(2026, 10, 17, 10, 0, 0);

test("a link verifies, carries its nonce, and expires after ten minutes", async () => {
  const key = await deriveKey("admin-secret");
  const link = await makeLink(key, NOW);
  assert.match(link.token, /^L\.\d+\.[0-9a-f]{32}\.[0-9a-f]{64}$/);
  const ok = await verifyLink(key, link.token, NOW + 1000);
  assert.equal(ok?.nonce, link.nonce);
  assert.ok(await verifyLink(key, link.token, NOW + LINK_TTL_MS - 1));
  assert.equal(await verifyLink(key, link.token, NOW + LINK_TTL_MS + 1), null, "expired");
});

test("a different admin token gives a different key: links do not cross over", async () => {
  const a = await deriveKey("admin-secret");
  const b = await deriveKey("another-secret");
  const link = await makeLink(a, NOW);
  assert.equal(await verifyLink(b, link.token, NOW + 1000), null);
  assert.equal(await verifySession(b, (await makeSession(a, NOW)).token, NOW + 1000), false);
});

test("tampering with any part of a link fails", async () => {
  const key = await deriveKey("admin-secret");
  const { token } = await makeLink(key, NOW);
  const [k, exp, nonce, sig] = token.split(".");
  const flip = (s: string) => (s[0] === "a" ? "b" : "a") + s.slice(1);
  for (const bad of [
    `${k}.${Number(exp) + 600_000}.${nonce}.${sig}`, // longer life
    `${k}.${exp}.${flip(nonce)}.${sig}`, // another nonce
    `${k}.${exp}.${nonce}.${flip(sig)}`, // another signature
    `${k}.${exp}.${nonce}`, // no signature
    `${k}.${exp}.${nonce}.${sig}.x`,
    "", "L", "L...", "garbage",
  ]) assert.equal(await verifyLink(key, bad, NOW + 1000), null, bad);
  assert.equal(await verifyLink(key, null, NOW), null);
  assert.equal(await verifyLink(key, undefined, NOW), null);
});

test("a session verifies for seven days and no longer", async () => {
  const key = await deriveKey("admin-secret");
  const s = await makeSession(key, NOW);
  assert.match(s.token, /^S\.\d+\.[0-9a-f]{64}$/);
  assert.equal(await verifySession(key, s.token, NOW + 1000), true);
  assert.equal(await verifySession(key, s.token, NOW + SESSION_TTL_MS - 1), true);
  assert.equal(await verifySession(key, s.token, NOW + SESSION_TTL_MS + 1), false);
  const [k, exp, sig] = s.token.split(".");
  assert.equal(await verifySession(key, `${k}.${Number(exp) + 86_400_000}.${sig}`, NOW + 1000), false, "extending the expiry breaks the signature");
  assert.equal(await verifySession(key, null, NOW), false);
});

test("a link is not a session and a session is not a link", async () => {
  const key = await deriveKey("admin-secret");
  const link = await makeLink(key, NOW);
  const session = await makeSession(key, NOW);
  assert.equal(await verifySession(key, link.token, NOW + 1000), false);
  assert.equal(await verifyLink(key, session.token, NOW + 1000), null);
  // re-labelling a session's signature as a link is rejected too
  const [, exp, sig] = session.token.split(".");
  assert.equal(await verifyLink(key, `L.${exp}.${"0".repeat(32)}.${sig}`, NOW + 1000), null);
});

test("the cookie: parsed out of a header, flags set, Secure only on https", async () => {
  assert.equal(sessionFromCookie(`a=1; ${COOKIE_NAME}=S.1.2; b=3`), "S.1.2");
  assert.equal(sessionFromCookie("a=1; b=3"), null);
  assert.equal(sessionFromCookie(null), null);
  assert.equal(sessionFromCookie(`x${COOKIE_NAME}=nope`), null, "only the exact cookie name");
  const https = sessionCookie("S.1.2", NOW + 3_600_000, NOW, true);
  assert.equal(https, `${COOKIE_NAME}=S.1.2; Max-Age=3600; Path=/; HttpOnly; SameSite=Lax; Secure`);
  assert.doesNotMatch(sessionCookie("S.1.2", NOW + 3_600_000, NOW, false), /Secure/);
});
