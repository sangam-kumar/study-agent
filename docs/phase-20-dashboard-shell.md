# Phase 20 (D-1): Dashboard shell, signed-link login, Today and Week — Implementation Guide

> **Goal:** a private page on the same Worker, opened from a link the bot sends you, showing **Today** and **Week** from the data the agent already holds. Read-only. Phone and desktop.
>
> **Source:** `docs/backlog.md` — "Direction — Dashboard". This is **D-1**; D-2 (Fitness, Protein, Sleep), D-3 (Study, Reading), D-4 (Agent log), D-5 (sharing) and D-6 (actions) follow in later phases.

## 1. Rules (decided before code)

1. **No data without a login, from the first deploy.** A `workers.dev` URL is public; every data route checks a session.
2. **Nothing new to configure.** The signing key is derived from `ADMIN_TOKEN` (`HMAC-SHA256(ADMIN_TOKEN, "study-agent-dashboard-v1")`), so dashboard tokens cannot be used as the admin token and the admin token is never in a link. If `ADMIN_TOKEN` is unset the dashboard is off (503), like the admin routes.
3. **Read-only, named queries only.** Two hand-written views (`today`, `week`) with explicit fields. No table access, no query parameters beyond a date.
4. **Per-section sharing is not in this phase.** Everything is `private`.

## 2. Login

`/dashboard` in Telegram replies with a link: `https://<your worker>/dash/login?t=<link token>`.

| Token | Content | Lifetime | Use |
|---|---|---|---|
| link | `L.<expiry>.<nonce>.<signature>` | **10 minutes**, **single use** | opened once, exchanged for a session |
| session | `S.<expiry>.<signature>` in a cookie | **7 days** | sent by the browser on every dashboard request |

* The signature covers the kind, expiry and nonce, so a session token is not accepted as a link and the reverse.
* **Single use:** opening the link records its nonce in the agent's state; a second open is refused. Nonces are pruned once they would have expired anyway.
* The cookie is `HttpOnly; SameSite=Lax; Path=/`, `Secure` on https. It carries no data, only the signed expiry; revoking all sessions means rotating `ADMIN_TOKEN`.
* The Telegram chat is the only place a link is issued, and only to the authorised chat (the same check as every other command).
* Comparisons use constant-time digests (the same helper style as `src/admin.ts`).

## 3. Routes

| Route | Without a valid session | With one |
|---|---|---|
| `GET /dash/login?t=` | link checked (not used up); bad or expired → 401 page | a page with one button |
| `POST /dash/login` (the button) | link checked and **used up**; bad, expired or already used → 401 page | cookie set, redirect to `/dash` |
| `GET /dash` | 401 page: "ask the bot for /dashboard" | the page (HTML) |
| `GET /api/dash/today[?date=YYYY-MM-DD]` | 401 JSON | JSON |
| `GET /api/dash/week[?date=YYYY-MM-DD]` | 401 JSON | JSON |

* Anything else under `/dash` or `/api/dash` is 404; non-GET is 405.
* Every response: `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`.
* The page carries a per-response CSP nonce: `default-src 'none'; script-src 'nonce-…'; style-src 'nonce-…'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`. Data is written into the page with `textContent` only, never `innerHTML`.

## 4. The two views

**Today** — the date and whether it is locked; plan items (title, lane, status, optional); protein total with the 90–120 g band and each entry; training (the session's exercises with set counts, and any run or CrossFit); open reminders and date-only tasks (with overdue flags); last night's sleep when known.

**Week** — Monday to Sunday: for each day, plan items done of total, protein total, and what was trained (lift, run, CrossFit, mobility); the week's lifts, mobility, runs and kilometres, CrossFit against the targets; **coverage**, the days since each muscle group was last trained and the split the plan would suggest next; the protein average and days in band.

Both are built from the same functions the chat commands use, so the page and the bot cannot disagree.

## 5. Page

One self-contained HTML file served by the Worker (no build step, no external requests, no chart library yet): a header with the date, Today and Week tabs, cards that stack on a phone and sit in a grid on a desktop, light and dark by system setting, small CSS bars for the week. A chart library arrives with D-2 where there is a time series worth drawing.

## 6. Sub-steps

Each ends with typecheck, test typecheck and tests green, and its own commit.

- [x] **20.1 Tokens.** `src/dashboard/auth.ts`: key derivation, link and session tokens, verification, expiry, kind separation; tests including tampering.
- [x] **20.2 Data.** `src/dashboard/data.ts`: `todayData` and `weekData`; tests on a seeded database, including the field allowlist.
- [x] **20.3 Routes and page.** `src/dashboard/routes.ts` (a pure request handler with injected dependencies), `src/dashboard/page.ts` (the HTML), wired in `src/index.ts`; single-use nonce in the agent; tests with real `Request` objects for every row of the table in section 3.
- [x] **20.4 `/dashboard` command, docs.** Base URL remembered from the webhook origin; `/help`; this doc, plan, backlog.

## 7. Risks

| Risk | Handling |
|---|---|
| A link is forwarded or shoulder-surfed | 10 minutes, single use; the session lasts 7 days and dies with an `ADMIN_TOKEN` rotation |
| The page is a new XSS surface | Data only via `textContent`; CSP with a nonce; `default-src 'none'` |
| Health data (protein, sleep, training) on a public hostname | No route returns data without a valid session; tests cover each route unauthenticated |
| A guessable or reusable token | HMAC-SHA256 with a derived key, random nonce, constant-time compare, kind and expiry inside the signature |
| Free-tier request limits | A page load is two small requests; well inside the free allowance for one user |

## 8. Validation

```
npm run typecheck && npm run typecheck:tests && npm test
```

After deploy: send `/dashboard`, open the link, see Today and Week; open the same link again (refused); open `/dash` and `/api/dash/today` in a private window (401); wait out the link (10 min) and try it (401).

## 9. Where the build differs

* **Opening the link shows a button; clicking it logs you in.** Telegram and browsers prefetch links for previews, which would use up a single-use link before you click it. `GET /dash/login` therefore only verifies the link and shows a button; the click (a `POST`) consumes the nonce and sets the cookie. The `/dashboard` message also has link previews turned off.
* **The address comes from the webhook.** Each Telegram update's origin is remembered (`base_url`), so the link points at wherever the bot actually lives; nothing to configure.
* **Sessions are a cookie, not server state.** Revoking every session means rotating `ADMIN_TOKEN`. A per-session revoke list is a later option (D-5).
* **No chart library yet.** The week uses CSS bars; a library arrives with D-2.
* **Verified:** 21 new unit tests (tokens, data allowlists, every route and refusal) and a run against a real local Worker and Durable Object: unauthenticated page and data are 401, the preview GET sets no cookie, the POST logs in, the same link is refused a second time, the data routes return the real views, a bad date is 400. The page's script was also run against a fake DOM for both views. **Not verified:** how it looks in a real browser, and the live deployment.

