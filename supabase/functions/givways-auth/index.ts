import { createClient } from "npm:@supabase/supabase-js@2";
import bcrypt from "npm:bcryptjs@2.4.3";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: corsHeaders });
const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const db = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false } });

function normalizePhone(value: unknown) {
  let digits = String(value ?? "").replace(/\D/g, "");
  if (digits.startsWith("62")) digits = digits.slice(2);
  digits = digits.replace(/^0+/, "");
  return digits ? "+62" + digits : "";
}

async function hashToken(token: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
function newSessionToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
async function createSession(phone: string, metadata: Record<string, unknown> = {}) {
  const token = newSessionToken();
  const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
  const { error } = await db.from("givways_users").update({
    metadata: { ...metadata, givways_session_hash: await hashToken(token), givways_session_expires_at: expiresAt },
    updated_at: new Date().toISOString(),
  }).eq("phone", phone);
  if (error) throw new Error("SESSION_CREATE_FAILED");
  return token;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "METHOD_NOT_ALLOWED" }, 405);
  try {
    if (!supabaseUrl || !serviceRoleKey) return json({ error: "SERVER_CONFIGURATION_ERROR" }, 500);
    let body: Record<string, unknown>;
    try {
      const parsed = await req.json();
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
        return json({ error: "INVALID_REQUEST", message: "Format permintaan tidak valid." }, 400);
      body = parsed as Record<string, unknown>;
    } catch {
      return json({ error: "INVALID_JSON", message: "Format data permintaan tidak valid." }, 400);
    }
    const action = String(body.action ?? "");
    if (action === "register") {
      const phone = normalizePhone(body.phone);
      const name = String(body.name ?? "").trim();
      const password = String(body.password ?? "");
      if (!/^\+62[0-9]{8,13}$/.test(phone) || name.length < 2 || name.length > 80 || password.length < 10 || password.length > 72)
        return json({ error: "INVALID_REGISTRATION_DATA", message: "Nomor telepon, nama, atau password tidak memenuhi ketentuan." }, 400);
      const passwordHash = await bcrypt.hash(password, 10);
      const { data, error } = await db.from("givways_users")
        .insert({ phone, name, password_hash: passwordHash })
        .select("phone,name,role,status,metadata").single();
      if (error) {
        console.error("givways-auth register database error:", error.code, error.message);
        if (error.code === "23505") return json({ error: "PHONE_ALREADY_REGISTERED", message: "Nomor telepon sudah terdaftar." }, 409);
        return json({ error: "REGISTRATION_FAILED", message: "Pendaftaran gagal diproses. Silakan coba kembali." }, 500);
      }
      const sessionToken = await createSession(data.phone, data.metadata ?? {});
      return json({ user: { phone: data.phone, name: data.name, role: data.role }, session_token: sessionToken }, 201);
    }
    if (action === "logout") {
      const phone = normalizePhone(body.phone);
      const token = String(body.session_token ?? "");
      if (!/^\\+62[0-9]{8,13}$/.test(phone) || !token) return json({ error: "SESSION_INVALID" }, 401);
      const { data, error } = await db.from("givways_users").select("metadata").eq("phone", phone).maybeSingle();
      if (error || !data) return json({ error: "SESSION_INVALID" }, 401);
      const metadata = data.metadata && typeof data.metadata === "object" && !Array.isArray(data.metadata) ? data.metadata as Record<string, unknown> : {};
      if (metadata.givways_session_hash !== await hashToken(token)) return json({ error: "SESSION_INVALID" }, 401);
      const { givways_session_hash: _hash, givways_session_expires_at: _expires, ...rest } = metadata;
      const { error: updateError } = await db.from("givways_users").update({ metadata: rest, updated_at: new Date().toISOString() }).eq("phone", phone);
      if (updateError) return json({ error: "LOGOUT_FAILED" }, 500);
      return json({ success: true });
    }
    if (action === "login") {
      const phone = normalizePhone(body.phone);
      const password = String(body.password ?? "");
      if (!/^\+62[0-9]{8,13}$/.test(phone) || !password || password.length > 72)
        return json({ error: "INVALID_CREDENTIALS", message: "Nomor telepon atau password salah." }, 401);
      const { data, error } = await db.from("givways_users")
        .select("phone,name,password_hash,role,status,metadata").eq("phone", phone).maybeSingle();
      if (error) {
        console.error("givways-auth login database error:", error.message);
        return json({ error: "LOGIN_FAILED", message: "Login gagal diproses. Silakan coba kembali." }, 500);
      }
      if (!data || data.status !== "active" || !(await bcrypt.compare(password, data.password_hash)))
        return json({ error: "INVALID_CREDENTIALS", message: "Nomor telepon atau password salah." }, 401);
      const sessionToken = await createSession(data.phone, data.metadata ?? {});
      return json({ user: { phone: data.phone, name: data.name, role: data.role }, session_token: sessionToken });
    }
    return json({ error: "UNKNOWN_ACTION" }, 400);
  } catch (error) {
    console.error("givways-auth unexpected error:", error);
    return json({ error: "INTERNAL_SERVER_ERROR", message: "Terjadi kesalahan server. Silakan coba kembali." }, 500);
  }
});
