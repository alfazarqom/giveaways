import { createClient } from "npm:@supabase/supabase-js@2";
import * as bcrypt from "npm:bcryptjs@2.4.3";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: corsHeaders });
const db = createClient(
  Deno.env.get("SUPABASE_URL") ?? "",
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
  { auth: { persistSession: false } },
);

function normalizePhone(value: unknown) {
  let digits = String(value ?? "").replace(/\D/g, "");
  if (digits.startsWith("62")) digits = digits.slice(2);
  digits = digits.replace(/^0+/, "");
  return digits ? "+62" + digits : "";
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "METHOD_NOT_ALLOWED" }, 405);
  try {
    const body = await req.json();
    const phone = normalizePhone(body.phone);
    const password = String(body.password ?? "");
    if (!/^\+62[0-9]{8,13}$/.test(phone) || !password || password.length > 72)
      return json({ error: "UNAUTHORIZED" }, 401);

    const { data: user, error: userError } = await db.from("givways_users")
      .select("phone,password_hash,role,status")
      .eq("phone", phone).maybeSingle();
    if (userError || !user || user.status !== "active" || user.role !== "admin" ||
      !(await bcrypt.compare(password, user.password_hash))) {
      return json({ error: "FORBIDDEN" }, 403);
    }

    const campaignId = String(body.campaign_id ?? "");
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(campaignId))
      return json({ error: "INVALID_CAMPAIGN_ID" }, 400);
    const { data, error } = await db.rpc("givways_draw_campaign", { p_campaign_id: campaignId });
    if (error) return json({ error: "DRAW_FAILED", message: error.message }, 409);
    return json({ result: data });
  } catch (error) {
    console.error("givways-draw error:", error);
    return json({ error: "REQUEST_FAILED" }, 400);
  }
});
