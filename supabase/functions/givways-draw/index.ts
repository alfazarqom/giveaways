import { createClient } from "npm:@supabase/supabase-js@2";
import { jwtVerify } from "npm:jose@5.9.6";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: corsHeaders });

const db = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false } },
);
const jwtSecret = new TextEncoder().encode(Deno.env.get("GIVWAYS_JWT_SECRET") ?? "");

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "METHOD_NOT_ALLOWED" }, 405);

  try {
    if (jwtSecret.length < 32) return json({ error: "SERVER_CONFIGURATION_ERROR" }, 500);

    const authorization = req.headers.get("Authorization") ?? "";
    const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
    if (!token) return json({ error: "UNAUTHORIZED" }, 401);

    const { payload } = await jwtVerify(token, jwtSecret);
    const phone = String(payload.sub ?? "");
    const { data: user, error: userError } = await db.from("givways_users")
      .select("phone,role,status,session_version")
      .eq("phone", phone)
      .maybeSingle();

    if (userError || !user || user.status !== "active" || user.role !== "admin" || user.session_version !== payload.sv) {
      return json({ error: "FORBIDDEN" }, 403);
    }

    const body = await req.json();
    const campaignId = String(body.campaign_id ?? "");
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(campaignId)) {
      return json({ error: "INVALID_CAMPAIGN_ID" }, 400);
    }

    const { data, error } = await db.rpc("givways_draw_campaign", { p_campaign_id: campaignId });
    if (error) return json({ error: "DRAW_FAILED", message: error.message }, 409);
    return json({ result: data });
  } catch {
    return json({ error: "UNAUTHORIZED" }, 401);
  }
});
