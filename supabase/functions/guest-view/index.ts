import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import { grantFrom, login, valid } from "./auth.ts";
import { readHub } from "./read.ts";
import { loadLeadSpplyUserIds } from "../_shared/leadspplyAccountLinks.ts";

const allowed = new Set([
  "https://www.thepncl.com",
  "https://thepncl.com",
  "https://leadspply.com",
  "https://www.leadspply.com",
]);
let windowEnd = 0, attempts = 0;
Deno.serve(async (req) => {
  const origin = req.headers.get("Origin");
  const headers = new Headers({
    "Content-Type": "application/json",
    "Cache-Control": "private, no-store",
    "Vary": "Origin",
    "Access-Control-Allow-Headers": "content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
  });
  const reply = (
    status: number,
    value: unknown = { message: "Guest access unavailable" },
  ) => new Response(JSON.stringify(value), { status, headers });
  if (origin && !allowed.has(origin)) return reply(403);
  if (origin) headers.set("Access-Control-Allow-Origin", origin);
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers });
  }
  if (req.method !== "POST") return reply(405);
  if (
    new URL(req.url).search ||
    !new URL(req.url).pathname.endsWith("/guest-view") ||
    req.headers.get("content-type") !== "application/json" ||
    Number(req.headers.get("content-length")) > 1024
  ) return reply(400);
  const body = await req.json().catch(() => null);
  if (!body || Array.isArray(body) || typeof body !== "object") {
    return reply(400);
  }
  const params = Object.keys(body).sort().join(",");
  try {
    const grant = grantFrom(Deno.env.get("PNCL_GUEST_VIEW") ?? "");
    const { hub, leads } = grant;
    const key = Deno.env.get("PNCL_INTEGRATION_KEY")!;
    let session;
    if (params === "password,username") {
      // Bound expensive password checks per worker in addition to the gateway limits.
      if (Date.now() >= windowEnd) {
        windowEnd = Date.now() + 60000;
        attempts = 0;
      }
      if (++attempts > 10) return reply(429);
      session = await login(grant, body.username, body.password);
      if (!session) return reply(401);
    } else if (
      params !== "resource,ticket" || typeof body.resource !== "string" ||
      body.resource.length > 90 || !await valid(grant, body.ticket)
    ) return reply(401);

    const db = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
      { auth: { persistSession: false, autoRefreshToken: false } },
    );
    const { data: { user } } = await db.auth.admin.getUserById(hub);
    if (
      !user || user.id !== hub || !user.email_confirmed_at ||
      !user.email?.endsWith("@thepncl.com") ||
      user.app_metadata.offboarded_at ||
      ("banned_until" in user &&
        Date.parse(String(user.banned_until)) > Date.now())
    ) return reply(403);
    if (session) {
      if ((await loadLeadSpplyUserIds([hub], key)).get(hub) !== leads) {
        return reply(403);
      }
      return reply(200, {
        ...session,
        user: {
          id: hub,
          email: user.email,
          created_at: user.created_at,
          email_confirmed_at: user.email_confirmed_at,
          app_metadata: { role: "agent", guest: true },
          user_metadata: { full_name: user.user_metadata.full_name },
        },
      });
    }
    if (
      body.resource === "leadspply" ||
      /^leadspply\/(activity|funded|team|history|progress|sales|map|canvas)\/[a-z0-9/.-]+$/
        .test(body.resource)
    ) {
      const upstream = await fetch(
        "https://lhxvbtiepsuohunfmnkm.supabase.co/functions/v1/pncl-guest-read",
        {
          method: "POST",
          redirect: "error",
          signal: AbortSignal.timeout(25000),
          headers: {
            "content-type": "application/json",
            "X-PNCL-Integration-Key": key,
          },
          body: JSON.stringify({
            hub,
            leads,
            report: body.resource.slice(10) || undefined,
          }),
        },
      );
      if (!upstream.ok) return reply(502);
      return reply(200, await upstream.json());
    }
    const result = await readHub(db, user, body.resource, key, leads);
    return result === undefined ? reply(403) : reply(200, result);
  } catch {
    return reply(503);
  }
});
