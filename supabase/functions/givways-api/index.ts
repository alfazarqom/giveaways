import { createClient } from "npm:@supabase/supabase-js@2";
import bcrypt from "npm:bcryptjs@2.4.3";

const allowedOrigins = (Deno.env.get("GIVWAYS_ALLOWED_ORIGINS") ?? "https://alfazarqom.github.io,http://localhost:5173")
  .split(",").map((value) => value.trim()).filter(Boolean);
const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const db = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false } });

function response(req: Request, body: unknown, status = 200) {
  const origin = req.headers.get("Origin") ?? "";
  const headers = new Headers({
    "Content-Type": "application/json",
    "Vary": "Origin",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
  });
  if (allowedOrigins.includes(origin)) headers.set("Access-Control-Allow-Origin", origin);
  return new Response(JSON.stringify(body), { status, headers });
}

async function authenticate(body: Record<string, unknown>, adminOnly = false) {
  const rawPhone = String(body.phone ?? "").replace(/\D/g, "");
  let digits = rawPhone.startsWith("62") ? rawPhone.slice(2) : rawPhone;
  digits = digits.replace(/^0+/, "");
  const phone = digits ? "+62" + digits : "";
  const token = String(body.session_token ?? "");
  if (!/^\+62[0-9]{8,13}$/.test(phone) || !token) throw new Error("UNAUTHORIZED");
  const { data, error } = await db.from("givways_users").select("phone,name,role,status,metadata").eq("phone", phone).maybeSingle();
  const metadata = data?.metadata && typeof data.metadata === "object" && !Array.isArray(data.metadata) ? data.metadata as Record<string, unknown> : {};
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  const tokenHash = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
  const expiresAt = Date.parse(String(metadata.givways_session_expires_at ?? ""));
  if (error || !data || data.status !== "active" || metadata.givways_session_hash !== tokenHash || !Number.isFinite(expiresAt) || expiresAt <= Date.now()) throw new Error("UNAUTHORIZED");
  if (adminOnly && data.role !== "admin") throw new Error("FORBIDDEN");
  return data;
}

const isUuid = (value: unknown) =>
  typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return response(req, { ok: true });
  if (req.method !== "POST") return response(req, { error: "METHOD_NOT_ALLOWED" }, 405);
  if (!supabaseUrl || !serviceRoleKey) {
    return response(req, { error: "SERVER_CONFIGURATION_ERROR" }, 500);
  }
  const size = Number(req.headers.get("Content-Length") ?? 0);
  if (size > 16384) return response(req, { error: "REQUEST_TOO_LARGE" }, 413);

  try {
    let body: Record<string, unknown>;
    try {
      const parsed = await req.json();
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        return response(req, { error: "INVALID_REQUEST" }, 400);
      }
      body = parsed as Record<string, unknown>;
    } catch {
      return response(req, { error: "INVALID_JSON" }, 400);
    }
    const action = String(body.action ?? "");

    if (action === "campaigns") {
      const { data, error } = await db.from("givways_campaigns")
        .select("id,title,description,image_url,status,start_at,end_at,created_at,givways_prizes(id,name,quantity)")
        .in("status", ["active", "scheduled"])
        .order("created_at", { ascending: false });
      if (error) throw new Error("CAMPAIGNS_UNAVAILABLE");
      return response(req, { campaigns: data ?? [] });
    }

    if (action === "admin_campaigns") {
      await authenticate(body, true);
      const { data, error } = await db.from("givways_campaigns").select("id,title,description,status,start_at,end_at,drawn_at,givways_prizes(id,name,quantity)").order("created_at", { ascending: false });
      if (error) throw new Error("CAMPAIGNS_UNAVAILABLE");
      return response(req, { campaigns: data ?? [] });
    }

    if (action === "campaign") {
      if (!isUuid(body.campaign_id)) return response(req, { error: "INVALID_CAMPAIGN_ID" }, 400);
      const { data, error } = await db.from("givways_campaigns")
        .select("id,title,description,image_url,status,start_at,end_at,created_at,givways_prizes(id,name,description,image_url,quantity)")
        .eq("id", body.campaign_id).maybeSingle();
      if (error) throw new Error("CAMPAIGN_UNAVAILABLE");
      if (!data || !["active", "scheduled", "completed"].includes(data.status)) {
        return response(req, { error: "CAMPAIGN_NOT_FOUND" }, 404);
      }
      return response(req, { campaign: data });
    }

    if (action === "join") {
      const user = await authenticate(body);
      if (!isUuid(body.campaign_id)) return response(req, { error: "INVALID_CAMPAIGN_ID" }, 400);
      const { data: campaign, error: campaignError } = await db.from("givways_campaigns")
        .select("id,status,start_at,end_at").eq("id", body.campaign_id).maybeSingle();
      if (campaignError || !campaign) return response(req, { error: "CAMPAIGN_NOT_FOUND" }, 404);
      const now = Date.now();
      if (campaign.status !== "active" ||
        (campaign.start_at && new Date(campaign.start_at).getTime() > now) ||
        (campaign.end_at && new Date(campaign.end_at).getTime() <= now)) {
        return response(req, { error: "CAMPAIGN_NOT_OPEN" }, 409);
      }
      const { data, error } = await db.from("givways_entries")
        .insert({ campaign_id: campaign.id, user_phone: user.phone, metadata: {} })
        .select("id,campaign_id,created_at").single();
      if (error) return response(req, { error: error.code === "23505" ? "ALREADY_JOINED" : "ENTRY_FAILED" }, error.code === "23505" ? 409 : 400);
      return response(req, { entry: data }, 201);
    }

    if (action === "my_entries") {
      const user = await authenticate(body);
      const { data, error } = await db.from("givways_entries")
        .select("id,campaign_id,created_at,givways_campaigns(id,title,image_url,status,end_at)")
        .eq("user_phone", user.phone).order("created_at", { ascending: false });
      if (error) throw new Error("HISTORY_UNAVAILABLE");
      return response(req, { entries: data ?? [] });
    }

    if (action === "winners") {
      const { data, error } = await db.from("givways_winners")
        .select("id,campaign_id,prize_id,drawn_at,givways_prizes(name,image_url),givways_campaigns(title)")
        .order("drawn_at", { ascending: false }).limit(100);
      if (error) throw new Error("WINNERS_UNAVAILABLE");
      return response(req, { winners: data ?? [] });
    }

    if (action === "admin_campaign_save") {
      await authenticate(body, true);
      const title = String(body.title ?? "").trim();
      if (title.length < 2 || title.length > 160) return response(req, { error: "INVALID_TITLE" }, 400);
      const payload = {
        title,
        description: typeof body.description === "string" ? body.description.slice(0, 10000) : null,
        image_url: typeof body.image_url === "string" ? body.image_url.slice(0, 2048) : null,
        status: typeof body.status === "string" && ["draft", "scheduled", "active", "completed", "cancelled"].includes(body.status) ? body.status : "draft",
        start_at: body.start_at || null,
        end_at: body.end_at || null,
        settings: body.settings && typeof body.settings === "object" && !Array.isArray(body.settings) ? body.settings : {},
        updated_at: new Date().toISOString(),
      };
      const query = isUuid(body.id)
        ? db.from("givways_campaigns").update(payload).eq("id", body.id)
        : db.from("givways_campaigns").insert(payload);
      const { data, error } = await query.select("id,title,status,start_at,end_at").single();
      if (error) return response(req, { error: "CAMPAIGN_SAVE_FAILED" }, 400);
      return response(req, { campaign: data });
    }

    if (action === "admin_prize_save") {
      await authenticate(body, true);
      if (!isUuid(body.campaign_id)) return response(req, { error: "INVALID_CAMPAIGN_ID" }, 400);
      const name = String(body.name ?? "").trim();
      const quantity = Number(body.quantity ?? 1);
      if (!name || name.length > 160 || !Number.isInteger(quantity) || quantity < 1 || quantity > 10000) {
        return response(req, { error: "INVALID_PRIZE" }, 400);
      }
      const payload = {
        campaign_id: body.campaign_id, name,
        description: typeof body.description === "string" ? body.description.slice(0, 5000) : null,
        image_url: typeof body.image_url === "string" ? body.image_url.slice(0, 2048) : null,
        quantity,
        metadata: body.metadata && typeof body.metadata === "object" && !Array.isArray(body.metadata) ? body.metadata : {},
      };
      const query = isUuid(body.id)
        ? db.from("givways_prizes").update(payload).eq("id", body.id)
        : db.from("givways_prizes").insert(payload);
      const { data, error } = await query.select("id,campaign_id,name,quantity").single();
      if (error) return response(req, { error: "PRIZE_SAVE_FAILED" }, 400);
      return response(req, { prize: data });
    }

    if (action === "admin_campaign_status") {
      await authenticate(body, true);
      const status = body.status;
      if (!isUuid(body.campaign_id) || typeof status !== "string" || !["active", "completed", "cancelled"].includes(status)) {
        return response(req, { error: "INVALID_CAMPAIGN_STATUS" }, 400);
      }
      const { data, error } = await db.from("givways_campaigns")
        .update({ status, updated_at: new Date().toISOString() })
        .eq("id", body.campaign_id).select("id,status").single();
      if (error) return response(req, { error: "CAMPAIGN_STATUS_UPDATE_FAILED" }, 400);
      return response(req, { campaign: data });
    }

    return response(req, { error: "UNKNOWN_ACTION" }, 400);
  } catch (error) {
    const message = error instanceof Error ? error.message : "REQUEST_FAILED";
    console.error("givways-api request failed:", error);
    const status = message === "UNAUTHORIZED" || message === "SESSION_INVALID" ? 401 : message === "FORBIDDEN" ? 403 : 500;
    return response(req, { error: status === 500 ? "INTERNAL_SERVER_ERROR" : message }, status);
  }
});
