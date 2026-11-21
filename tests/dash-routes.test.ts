import { test } from "node:test";
import assert from "node:assert/strict";
import { deriveKey, makeLink, makeSession } from "../src/dashboard/auth.ts";
import { handleDash } from "../src/dashboard/routes.ts";
import type { DashDeps } from "../src/dashboard/routes.ts";
import { renderPage } from "../src/dashboard/page.ts";

const NOW = Date.UTC(2026, 10, 17, 10, 0, 0);
const ORIGIN = "https://study-agent.example.workers.dev";

async function setup(opts: { key?: boolean } = {}) {
  const key = await deriveKey("admin-secret");
  const used = new Set<string>();
  const calls: { view: string; date: string | null }[] = [];
  const deps: DashDeps = {
    key: opts.key === false ? null : key,
    now: () => NOW,
    consumeNonce: async (n) => (used.has(n) ? false : (used.add(n), true)),
    data: async (view, date) => (calls.push({ view, date }), { view, date }),
  };
  const session = (await makeSession(key, NOW)).token;
  const link = async () => (await makeLink(key, NOW)).token;
  const get = (path: string, cookie?: string) => handleDash(new Request(ORIGIN + path, { headers: cookie ? { Cookie: `dash=${cookie}` } : {} }), deps);
  const post = (path: string, body = "") =>
    handleDash(new Request(ORIGIN + path, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body }), deps);
  return { deps, key, session, link, get, post, calls, used };
}

const SAFE = { "cache-control": "no-store", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer" };

test("without ADMIN_TOKEN the dashboard is off: 503, never data", async () => {
  const { get } = await setup({ key: false });
  for (const p of ["/dash", "/dash/login?t=x", "/api/dash/today"]) assert.equal((await get(p))!.status, 503, p);
});

test("nothing is served without a session: page and data are 401", async () => {
  const { get, calls } = await setup();
  for (const [path, cookie] of [["/dash", undefined], ["/dash", "S.1.deadbeef"], ["/api/dash/today", undefined], ["/api/dash/week", "garbage"], ["/api/dash/today?date=2026-11-10", undefined]] as const) {
    const r = (await get(path, cookie))!;
    assert.equal(r.status, 401, `${path} ${cookie}`);
    for (const [h, v] of Object.entries(SAFE)) assert.equal(r.headers.get(h), v, h);
  }
  assert.equal(calls.length, 0, "the data was never read");
});

test("an expired or forged session is refused", async () => {
  const { get, key } = await setup();
  const old = (await makeSession(key, NOW - 8 * 86_400_000)).token;
  assert.equal((await get("/api/dash/today", old))!.status, 401);
  const other = (await makeSession(await deriveKey("not-the-admin"), NOW)).token;
  assert.equal((await get("/api/dash/today", other))!.status, 401);
});

test("login: GET shows a button and uses nothing up; POST uses the link up and sets the cookie; a second POST is refused", async () => {
  const { get, post, link, used } = await setup();
  const t = await link();

  const page = (await get(`/dash/login?t=${t}`))!;
  assert.equal(page.status, 200);
  assert.equal(page.headers.get("set-cookie"), null, "a prefetch gets no cookie");
  assert.equal(used.size, 0, "and does not consume the link");
  const body = await page.text();
  assert.match(body, /<form method="post" action="\/dash\/login">/);
  assert.ok(body.includes(`value="${t}"`));
  assert.match(page.headers.get("content-security-policy")!, /form-action 'self'/);
  assert.match(page.headers.get("content-security-policy")!, /default-src 'none'/);

  const ok = (await post("/dash/login", `t=${encodeURIComponent(t)}`))!;
  assert.equal(ok.status, 303);
  assert.equal(ok.headers.get("location"), "/dash");
  const cookie = ok.headers.get("set-cookie")!;
  assert.match(cookie, /^dash=S\.\d+\.[0-9a-f]{64}; Max-Age=\d+; Path=\/; HttpOnly; SameSite=Lax; Secure$/);

  assert.equal((await post("/dash/login", `t=${encodeURIComponent(t)}`))!.status, 401, "single use");
  assert.equal(used.size, 1);
});

test("login refuses bad, expired and missing links, and a session as a link", async () => {
  const { get, post, key, session } = await setup();
  const expired = (await makeLink(key, NOW - 11 * 60_000)).token;
  for (const t of ["", "nope", expired, session]) {
    assert.equal((await get(`/dash/login?t=${encodeURIComponent(t)}`))!.status, 401, `GET ${t}`);
    assert.equal((await post("/dash/login", `t=${encodeURIComponent(t)}`))!.status, 401, `POST ${t}`);
  }
  assert.equal((await get("/dash/login"))!.status, 401);
  assert.equal((await post("/dash/login", ""))!.status, 401);
});

test("with a session: the page carries a CSP nonce and the data routes answer", async () => {
  const { get, session, calls } = await setup();
  const page = (await get("/dash", session))!;
  assert.equal(page.status, 200);
  assert.match(page.headers.get("content-type")!, /text\/html/);
  const csp = page.headers.get("content-security-policy")!;
  const nonce = /nonce-([A-Za-z0-9]+)/.exec(csp)![1];
  assert.match(csp, /default-src 'none'/);
  assert.match(csp, /connect-src 'self'/);
  assert.match(csp, /frame-ancestors 'none'/);
  const html = await page.text();
  assert.ok(html.includes(`<script nonce="${nonce}">`) && html.includes(`<style nonce="${nonce}">`));

  const today = (await get("/api/dash/today", session))!;
  assert.equal(today.status, 200);
  assert.deepEqual(await today.json(), { ok: true, data: { view: "today", date: null } });
  const week = (await get("/api/dash/week?date=2026-11-10", session))!;
  assert.deepEqual(((await week.json()) as { data: unknown }).data, { view: "week", date: "2026-11-10" });
  assert.deepEqual(calls, [{ view: "today", date: null }, { view: "week", date: "2026-11-10" }]);
});

test("dates are validated; unknown views and paths are 404; methods are limited", async () => {
  const { get, post, session } = await setup();
  for (const d of ["2026-13-45", "yesterday", "2026-11-1", "2024-01-01", "2027-06-01", "2026-11-10;drop"]) {
    assert.equal((await get(`/api/dash/today?date=${encodeURIComponent(d)}`, session))!.status, 400, d);
  }
  assert.equal((await get("/api/dash/secrets", session))!.status, 404);
  assert.equal((await get("/api/dash/", session))!.status, 404);
  assert.equal((await get("/dash/anything", session))!.status, 404);

  assert.equal((await post("/dash"))!.status, 405);
  assert.equal((await post("/api/dash/today"))!.status, 405);
  assert.equal((await handleDash(new Request(ORIGIN + "/dash", { method: "DELETE" }), (await setup()).deps))!.status, 405);
});

test("paths that are not the dashboard's are left alone", async () => {
  const { get } = await setup();
  for (const p of ["/", "/health", "/admin/view", "/webhook/telegram", "/dashboard", "/dashx", "/api/other"]) assert.equal(await get(p), null, p);
});

test("the Secure flag follows the scheme: http (local dev) gets none", async () => {
  const { deps, link } = await setup();
  const t = await link();
  const r = (await handleDash(new Request("http://localhost:8787/dash/login", { method: "POST", body: `t=${t}` }), deps))!;
  assert.equal(r.status, 303);
  assert.doesNotMatch(r.headers.get("set-cookie")!, /Secure/);
});

test("the page writes data with textContent only and loads nothing from elsewhere", () => {
  const html = renderPage("abc123");
  assert.doesNotMatch(html, /innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(|new Function/);
  assert.doesNotMatch(html, /https?:\/\//, "no external requests");
  assert.doesNotMatch(html, /<script[^>]*\ssrc=|<link[^>]*href=|<img/i);
  assert.equal((html.match(/nonce="abc123"/g) ?? []).length, 2);
});

test("the page's embedded script is valid JavaScript (a stray quote would blank the whole page)", () => {
  const html = renderPage("abc123");
  const scripts = [...html.matchAll(/<script nonce="abc123">([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  assert.equal(scripts.length, 1);
  assert.doesNotThrow(() => new Function(scripts[0]));
});
