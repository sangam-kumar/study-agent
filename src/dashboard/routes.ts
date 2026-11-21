// The dashboard's HTTP surface as a pure function of a Request and a few injected dependencies, so every route
// (and every way of being refused) is testable with plain Request objects. index.ts only wires it to the Worker.

import { COOKIE_NAME, makeSession, sessionCookie, sessionFromCookie, verifyLink, verifySession } from "./auth.ts";
import { renderPage } from "./page.ts";

export interface DashDeps {
  /** The signing key, or null when the dashboard is off (no ADMIN_TOKEN). */
  key: ArrayBuffer | null;
  now: () => number;
  /** True the first time a link's nonce is presented. */
  consumeNonce: (nonce: string, expiresAt: number) => Promise<boolean>;
  data: (view: "today" | "week", date: string | null) => Promise<unknown>;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86_400_000;

const BASE_HEADERS: Record<string, string> = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
};

const html = (body: string, status: number, extra: Record<string, string> = {}) =>
  new Response(body, { status, headers: { ...BASE_HEADERS, "Content-Type": "text/html; charset=utf-8", ...extra } });

const json = (body: unknown, status: number) =>
  new Response(JSON.stringify(body), { status, headers: { ...BASE_HEADERS, "Content-Type": "application/json" } });

const denied = (status: number, why: string) =>
  html(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Study</title><body style="font:16px system-ui;max-width:32rem;margin:3rem auto;padding:0 1rem"><h1>Not signed in</h1><p>${why}</p>`, status);

const NOT_SIGNED_IN = "Send <b>/dashboard</b> to the bot and open the link it gives you. The link works once, for ten minutes.";

function randomNonce(): string {
  return btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16)))).replace(/[^A-Za-z0-9]/g, "");
}

/** The response for a dashboard path, or null when the path is not the dashboard's. */
export async function handleDash(request: Request, deps: DashDeps): Promise<Response | null> {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "") || "/";
  const isPage = path === "/dash" || path === "/dash/login";
  const isApi = path === "/api/dash" || path.startsWith("/api/dash/");
  if (!isPage && !isApi && !path.startsWith("/dash/")) return null;

  const isLogin = path === "/dash/login";
  if (request.method !== "GET" && !(request.method === "POST" && isLogin)) {
    return new Response("Method Not Allowed", { status: 405, headers: { ...BASE_HEADERS, Allow: isLogin ? "GET, POST" : "GET" } });
  }
  if (!deps.key) return json({ ok: false, error: "dashboard disabled: ADMIN_TOKEN is not set" }, 503);
  const now = deps.now();

  // --- login. GET only shows a button, so a link preview or prefetch cannot use the link up; the click (POST) does.
  if (isLogin) {
    const token = request.method === "POST" ? new URLSearchParams(await request.text()).get("t") : url.searchParams.get("t");
    const link = await verifyLink(deps.key, token, now);
    if (!link) return denied(401, "This link has expired or is not valid. " + NOT_SIGNED_IN);

    if (request.method === "GET") {
      const nonce = randomNonce();
      const csp = `default-src 'none'; style-src 'nonce-${nonce}'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'`;
      return html(
        `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Study</title>` +
        `<style nonce="${nonce}">body{font:16px system-ui;max-width:32rem;margin:3rem auto;padding:0 1rem}button{font:inherit;padding:.6rem 1.2rem}</style>` +
        `<h1>Open the dashboard</h1><p>This link works once.</p>` +
        `<form method="post" action="/dash/login"><input type="hidden" name="t" value="${token}"><button type="submit">Open dashboard</button></form>`,
        200, { "Content-Security-Policy": csp },
      );
    }

    if (!(await deps.consumeNonce(link.nonce, link.expiresAt))) {
      return denied(401, "This link was already used. " + NOT_SIGNED_IN);
    }
    const session = await makeSession(deps.key, now);
    return new Response(null, {
      status: 303,
      headers: { ...BASE_HEADERS, Location: "/dash", "Set-Cookie": sessionCookie(session.token, session.expiresAt, now, url.protocol === "https:") },
    });
  }

  // --- everything else needs a session
  const signedIn = await verifySession(deps.key, sessionFromCookie(request.headers.get("Cookie")), now);

  if (path === "/dash") {
    if (!signedIn) return denied(401, NOT_SIGNED_IN);
    const nonce = randomNonce();
    const csp = `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`;
    return html(renderPage(nonce), 200, { "Content-Security-Policy": csp });
  }

  if (isApi) {
    const view = path.slice("/api/dash".length).replace(/^\//, "");
    if (view !== "today" && view !== "week") return json({ ok: false, error: "not found" }, 404);
    if (!signedIn) return json({ ok: false, error: "not signed in" }, 401);
    const date = url.searchParams.get("date");
    if (date !== null) {
      const ms = DATE.test(date) ? Date.parse(`${date}T00:00:00Z`) : NaN;
      if (Number.isNaN(ms) || ms < now - 400 * DAY_MS || ms > now + 8 * DAY_MS) return json({ ok: false, error: "bad date" }, 400);
    }
    return json({ ok: true, data: await deps.data(view, date) }, 200);
  }

  return new Response("Not found", { status: 404, headers: BASE_HEADERS });
}

export { COOKIE_NAME };
