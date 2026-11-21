import { routeAgentRequest, getAgentByName } from "agents";

import { StudyAgent } from "./agent";
import { isAdminAuthorized } from "./admin";
import { listViews, toCsv } from "./views";
import { deriveKey } from "./dashboard/auth";
import { handleDash } from "./dashboard/routes";

// Export classes bound in wrangler.jsonc
export { StudyAgent };
export { MediaIngestionWorkflow } from "./workflows/media-ingestion";

const MAX_SEED_BYTES = 5_000_000;

/** Null when the caller may proceed; otherwise the response to send. */
async function adminGuard(request: Request, env: Env): Promise<Response | null> {
  if (!env.ADMIN_TOKEN) {
    return Response.json({ ok: false, error: "admin disabled: ADMIN_TOKEN is not set" }, { status: 503 });
  }
  if (!(await isAdminAuthorized(request.headers.get("Authorization"), env.ADMIN_TOKEN))) {
    return new Response("Unauthorized", { status: 401 });
  }
  return null;
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    // Let SDK handle /agents/* routes (admin UI, WebSocket, etc.)
    if (url.pathname.startsWith("/agents/")) {
      return (await routeAgentRequest(request, env)) ?? new Response("Not found", { status: 404 });
    }

    // Dashboard: signed-link login, then read-only Today and Week. Every route checks its own session.
    if (url.pathname.startsWith("/dash") || url.pathname.startsWith("/api/dash")) {
      const agent = () => getAgentByName<Env, StudyAgent>(env.STUDY_AGENT, "singleton");
      const dash = await handleDash(request, {
        key: env.ADMIN_TOKEN ? await deriveKey(env.ADMIN_TOKEN) : null,
        now: () => Date.now(),
        consumeNonce: async (nonce, expiresAt) => (await agent()).consumeDashNonce(nonce, expiresAt),
        data: async (view, date) => (await agent()).dashData(view, date),
      });
      if (dash) return dash;
    }

    // Health check endpoint
    if (url.pathname === "/health" || url.pathname === "/") {
      return new Response(
        JSON.stringify({
          status: "healthy",
          service: "study-agent",
          timestamp: new Date().toISOString(),
        }),
        {
          headers: { "Content-Type": "application/json" },
        }
      );
    }

    // Telegram webhook endpoint
    if (url.pathname === "/webhook/telegram") {
      if (request.method !== "POST") {
        return new Response("Method Not Allowed", { status: 405 });
      }

      const secretToken = request.headers.get("X-Telegram-Bot-Api-Secret-Token");
      if (env.TELEGRAM_SECRET_TOKEN) {
        // Production: enforce the secret header
        if (secretToken !== env.TELEGRAM_SECRET_TOKEN) {
          return new Response("Unauthorized", { status: 401 });
        }
      } else {
        // Local dev: secret not configured — warn and allow through
        console.warn("[dev] TELEGRAM_SECRET_TOKEN not set — skipping webhook auth");
      }

      // Forward to the Durable Object Agent via RPC
      const agent = await getAgentByName<Env, StudyAgent>(env.STUDY_AGENT, "singleton");
      const update = await request.json();
      
      // Process asynchronously so we can quickly ack the webhook
      ctx.waitUntil(agent.handleTelegramUpdate(update, url.origin));

      return new Response(JSON.stringify({ ok: true, status: "acknowledged" }), {
        headers: { "Content-Type": "application/json" },
      });
    }

    // Admin: load reviewed seed JSON (study-repo/scripts/seed_*.py -> seed/*.json)
    if (url.pathname === "/admin/seed") {
      if (request.method !== "POST") {
        return new Response("Method Not Allowed", { status: 405 });
      }
      const denied = await adminGuard(request, env);
      if (denied) return denied;

      const body = await request.text();
      if (body.length > MAX_SEED_BYTES) {
        return Response.json({ ok: false, error: `body larger than ${MAX_SEED_BYTES} bytes` }, { status: 413 });
      }
      const kind = url.searchParams.get("kind") ?? "study";
      let json: unknown;
      try {
        json = JSON.parse(body);
      } catch {
        // kind=fitness takes life/gym-tracking.md as it is.
        if (kind !== "fitness") return Response.json({ ok: false, error: "body is not valid JSON" }, { status: 400 });
        json = { markdown: body };
      }

      const agent = await getAgentByName<Env, StudyAgent>(env.STUDY_AGENT, "singleton");
      const result = await agent.loadSeed(kind, json);
      return Response.json(result, { status: result.ok ? 200 : 400 });
    }

    // Admin: clear test data. Dry run unless confirm=yes.  POST /admin/reset?scope=logs,workouts&confirm=yes
    if (url.pathname === "/admin/reset") {
      if (request.method !== "POST") {
        return new Response("Method Not Allowed", { status: 405 });
      }
      const denied = await adminGuard(request, env);
      if (denied) return denied;

      const agent = await getAgentByName<Env, StudyAgent>(env.STUDY_AGENT, "singleton");
      const result = await agent.resetData(url.searchParams.get("scope") ?? "", url.searchParams.get("confirm") === "yes");
      return Response.json(result, { status: result.ok ? 200 : 400 });
    }

    // Admin: one tiny call through the real Workers AI binding, so the fallback can be tested without waiting for Gemini to fail.
    // GET /admin/ai-check   (a few neurons per call)
    if (url.pathname === "/admin/ai-check") {
      if (request.method !== "GET") return new Response("Method Not Allowed", { status: 405 });
      const denied = await adminGuard(request, env);
      if (denied) return denied;
      const model = env.LLAMA_MODEL || "@cf/meta/llama-3.3-70b-instruct-fp8-fast";
      const started = Date.now();
      try {
        const out = (await env.AI.run(model as any, { messages: [{ role: "user", content: "Reply with the single word: ok" }], max_tokens: 8 } as any)) as { response?: unknown };
        return Response.json({ ok: true, model, ms: Date.now() - started, answer: String(out?.response ?? "").slice(0, 80) });
      } catch (err) {
        return Response.json({ ok: false, model, ms: Date.now() - started, error: String((err as Error)?.message ?? err).slice(0, 300) }, { status: 502 });
      }
    }

    // Admin: read-only views of the logged data.  GET /admin/view  ·  GET /admin/view/<name>?from=&to=&limit=&format=csv
    if (url.pathname === "/admin/view" || url.pathname.startsWith("/admin/view/")) {
      if (request.method !== "GET") {
        return new Response("Method Not Allowed", { status: 405 });
      }
      const denied = await adminGuard(request, env);
      if (denied) return denied;

      if (url.pathname === "/admin/view") {
        return Response.json({ ok: true, views: listViews() });
      }

      let name: string;
      try {
        name = decodeURIComponent(url.pathname.slice("/admin/view/".length));
      } catch {
        return Response.json({ ok: false, error: "bad view name" }, { status: 400 });
      }
      const params: Record<string, string> = {};
      url.searchParams.forEach((value, key) => {
        if (key !== "format") params[key] = value;
      });
      const format = url.searchParams.get("format") ?? "json";
      if (format !== "json" && format !== "csv") {
        return Response.json({ ok: false, error: "format must be json or csv" }, { status: 400 });
      }

      const agent = await getAgentByName<Env, StudyAgent>(env.STUDY_AGENT, "singleton");
      const out = await agent.readView(name, params);
      if (!out.ok) return Response.json(out, { status: 400 });
      if (format === "csv") {
        return new Response(toCsv(out.result.columns, out.result.rows), {
          headers: { "Content-Type": "text/csv; charset=utf-8", "Cache-Control": "no-store" },
        });
      }
      return Response.json({ ok: true, ...out.result }, { headers: { "Cache-Control": "no-store" } });
    }

    return new Response("Not Found", { status: 404 });
  },
};
