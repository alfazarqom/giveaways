import { createClient } from "npm:@supabase/supabase-js@2";

const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const db = createClient(supabaseUrl, serviceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const tables = {
  givways_campaigns: {
    columns: "id,title,description,image_url,status,start_at,end_at,drawn_at,created_at,updated_at",
    order: "created_at",
  },
  givways_prizes: {
    columns: "id,campaign_id,name,description,image_url,quantity,created_at",
    order: "created_at",
  },
  givways_entries: {
    columns: "id,campaign_id,created_at",
    order: "created_at",
  },
  givways_winners: {
    columns: "id,campaign_id,prize_id,drawn_at",
    order: "drawn_at",
  },
} as const;

const publicStatuses = ["active", "scheduled", "completed"] as const;
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Content-Type": "application/json; charset=utf-8",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "GET") return json({ error: "METHOD_NOT_ALLOWED" }, 405);
  if (!supabaseUrl || !serviceRoleKey) {
    return json({ error: "SERVER_CONFIGURATION_ERROR" }, 500);
  }

  const url = new URL(req.url);
  const table = url.searchParams.get("table") ?? "";
  if (!Object.prototype.hasOwnProperty.call(tables, table)) {
    return json({ error: "INVALID_TABLE", allowed_tables: Object.keys(tables) }, 400);
  }

  const limit = Number(url.searchParams.get("limit") ?? "100");
  const offset = Number(url.searchParams.get("offset") ?? "0");
  if (!Number.isInteger(limit) || limit < 1 || limit > 500 ||
      !Number.isInteger(offset) || offset < 0) {
    return json({ error: "INVALID_PAGINATION" }, 400);
  }

  const config = tables[table as keyof typeof tables];
  let query = db.from(table).select(config.columns).order(config.order, { ascending: false });

  if (table === "givways_campaigns") {
    query = query.in("status", [...publicStatuses]);
  } else {
    const { data: campaigns, error: campaignError } = await db
      .from("givways_campaigns")
      .select("id")
      .in("status", [...publicStatuses]);
    if (campaignError) {
      console.error("givways-public-data campaign filter failed:", campaignError);
      return json({ error: "DATA_UNAVAILABLE" }, 500);
    }
    const campaignIds = (campaigns ?? []).map((campaign) => campaign.id);
    if (campaignIds.length === 0) {
      return json({
        table,
        data: [],
        pagination: { limit, offset, returned: 0, has_more: false, next_offset: null },
      });
    }
    query = query.in("campaign_id", campaignIds);
  }

  const { data, error } = await query.range(offset, offset + limit - 1);
  if (error) {
    console.error("givways-public-data query failed:", table, error);
    return json({ error: "DATA_UNAVAILABLE" }, 500);
  }

  const rows = data ?? [];
  return json({
    table,
    data: rows,
    pagination: {
      limit,
      offset,
      returned: rows.length,
      has_more: rows.length === limit,
      next_offset: rows.length === limit ? offset + limit : null,
    },
  });
});
