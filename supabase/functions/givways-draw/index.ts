import { createClient } from "npm:@supabase/supabase-js@2";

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

async function authenticateAdmin(phoneValue: unknown, tokenValue: unknown) {
  const rawPhone = String(phoneValue ?? "").replace(/\D/g, "");
  let digits = rawPhone.startsWith("62") ? rawPhone.slice(2) : rawPhone;
  digits = digits.replace(/^0+/, "");
  const phone = digits ? "+62" + digits : "";
  const token = String(tokenValue ?? "");
  if (!/^\+62[0-9]{8,13}$/.test(phone) || !token) return false;
  const { data, error } = await db.from("givways_users").select("role,status,metadata").eq("phone", phone).maybeSingle();
  const metadata = data?.metadata && typeof data.metadata === "object" && !Array.isArray(data.metadata) ? data.metadata as Record<string, unknown> : {};
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  const tokenHash = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
  const expiresAt = Date.parse(String(metadata.givways_session_expires_at ?? ""));
  return !error && !!data && data.status === "active" && data.role === "admin" && metadata.givways_session_hash === tokenHash && Number.isFinite(expiresAt) && expiresAt > Date.now();
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "METHOD_NOT_ALLOWED" }, 405);
  try {
    const body = await req.json();
    if (!(await authenticateAdmin(body.phone, body.session_token))) return json({ error: "FORBIDDEN" }, 403);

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
