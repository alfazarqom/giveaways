import { createClient } from "npm:@supabase/supabase-js@2";
import { compare, hash } from "https://deno.land/x/bcrypt@v0.4.1/mod.ts";
import { SignJWT, jwtVerify } from "npm:jose@5.9.6";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: corsHeaders });

const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const jwtSecret = Deno.env.get("GIVWAYS_JWT_SECRET")!;
const db = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false } });
const secret = new TextEncoder().encode(jwtSecret);

function normalizePhone(value: unknown) {
  let digits = String(value ?? "").replace(/\D/g, "");
  if (digits.startsWith("62")) digits = digits.slice(2);
  digits = digits.replace(/^0+/, "");
  return digits ? "+62" + digits : "";
}

async function issueToken(phone: string, role: string, sessionVersion: number) {
  return await new SignJWT({ role, sv: sessionVersion })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(phone)
    .setIssuedAt()
    .setExpirationTime("7d")
    .sign(secret);
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "METHOD_NOT_ALLOWED" }, 405);

  try {
    if (!supabaseUrl || !serviceRoleKey || !jwtSecret || jwtSecret.length < 32) {
      return json({ error: "SERVER_CONFIGURATION_ERROR" }, 500);
    }

    let body: Record<string, unknown>;
    try {
      const parsed = await req.json();
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        return json({ error: "INVALID_REQUEST", message: "Format permintaan tidak valid." }, 400);
      }
      body = parsed as Record<string, unknown>;
    } catch {
      return json({ error: "INVALID_JSON", message: "Format data permintaan tidak valid." }, 400);
    }
    const action = String(body.action ?? "");

    if (action === "register") {
      const phone = normalizePhone(body.phone);
      const name = String(body.name ?? "").trim();
      const password = String(body.password ?? "");
      if (!/^\+?[0-9]{8,15}$/.test(phone) || name.length < 2 || name.length > 80 || password.length < 10) {
        return json({ error: "INVALID_REGISTRATION_DATA", message: "Nomor telepon, nama, atau password tidak memenuhi ketentuan." }, 400);
      }

      const passwordHash = await hash(password);
      const { data, error } = await db.from("givways_users")
        .insert({ phone, name, password_hash: passwordHash })
        .select("phone,name,role,status,session_version")
        .single();

      if (error) {
        console.error("givways-auth register database error:", error.code, error.message);
        if (error.code === "23505") return json({ error: "PHONE_ALREADY_REGISTERED", message: "Nomor telepon sudah terdaftar." }, 409);
        return json({ error: "REGISTRATION_FAILED", message: "Pendaftaran gagal diproses. Silakan coba kembali." }, 500);
      }
      const token = await issueToken(data.phone, data.role, data.session_version);
      return json({ user: { phone: data.phone, name: data.name, role: data.role }, token }, 201);
    }

    if (action === "login") {
      const phone = normalizePhone(body.phone);
      const password = String(body.password ?? "");
      const { data, error } = await db.from("givways_users")
        .select("phone,name,password_hash,role,status,session_version")
        .eq("phone", phone)
        .maybeSingle();

      if (error) {
        console.error("givways-auth login database error:", error.message);
        return json({ error: "LOGIN_FAILED", message: "Login gagal diproses. Silakan coba kembali." }, 500);
      }
      if (!data || data.status !== "active" || !(await compare(password, data.password_hash))) {
        return json({ error: "INVALID_CREDENTIALS", message: "Nomor telepon atau password salah." }, 401);
      }
      const token = await issueToken(data.phone, data.role, data.session_version);
      return json({ user: { phone: data.phone, name: data.name, role: data.role }, token }, 200);
    }

    if (action === "logout") {
      const token = String(body.token ?? "");
      const { payload } = await jwtVerify(token, secret);
      const phone = String(payload.sub ?? "");
      const { data, error } = await db.from("givways_users").select("session_version").eq("phone", phone).maybeSingle();
      if (error || !data || data.session_version !== payload.sv) return json({ error: "SESSION_INVALID" }, 401);
      const { error: updateError } = await db.from("givways_users").update({ session_version: data.session_version + 1, updated_at: new Date().toISOString() }).eq("phone", phone);
      if (updateError) return json({ error: "LOGOUT_FAILED" }, 400);
      return json({ ok: true });
    }

    if (action === "validate") {
      const token = String(body.token ?? "");
      const { payload } = await jwtVerify(token, secret);
      const phone = String(payload.sub ?? "");
      const { data, error } = await db.from("givways_users")
        .select("phone,name,role,status,session_version")
        .eq("phone", phone)
        .maybeSingle();

      if (error || !data || data.status !== "active" || data.session_version !== payload.sv) {
        return json({ error: "SESSION_INVALID" }, 401);
      }
      return json({ user: { phone: data.phone, name: data.name, role: data.role } });
    }

    return json({ error: "UNKNOWN_ACTION" }, 400);
  } catch (error) {
    console.error("givways-auth unexpected error:", error);
    const message = error instanceof Error ? error.message : "";
    if (message.includes("JWT") || message.includes("token") || message.includes("exp")) {
      return json({ error: "SESSION_INVALID", message: "Sesi tidak valid atau sudah berakhir." }, 401);
    }
    return json({ error: "INTERNAL_SERVER_ERROR", message: "Terjadi kesalahan server. Silakan coba kembali." }, 500);
  }
});
