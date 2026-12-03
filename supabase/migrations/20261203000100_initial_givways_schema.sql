create extension if not exists pgcrypto;

create table if not exists public.givways_users (
  phone text primary key check (phone ~ '^\+?[0-9]{8,15}
  name text not null check (char_length(trim(name)) between 2 and 80),
  password_hash text not null,
  role text not null default 'user' check (role in ('user', 'admin')),
  status text not null default 'active' check (status in ('active', 'suspended')),
  session_version integer not null default 1,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.givways_campaigns (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text,
  image_url text,
  status text not null default 'draft' check (status in ('draft', 'scheduled', 'active', 'completed', 'cancelled')),
  start_at timestamptz,
  end_at timestamptz,
  settings jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (end_at is null or start_at is null or end_at > start_at)
);

create table if not exists public.givways_prizes (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.givways_campaigns(id) on delete cascade,
  name text not null,
  description text,
  image_url text,
  quantity integer not null default 1 check (quantity > 0),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.givways_entries (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.givways_campaigns(id) on delete cascade,
  user_phone text not null references public.givways_users(phone) on delete cascade,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  constraint givways_entries_one_per_user unique (campaign_id, user_phone)
);

create table if not exists public.givways_winners (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.givways_campaigns(id) on delete cascade,
  prize_id uuid not null references public.givways_prizes(id) on delete restrict,
  entry_id uuid not null unique references public.givways_entries(id) on delete restrict,
  drawn_at timestamptz not null default now(),
  metadata jsonb not null default '{}'::jsonb
);

create index if not exists givways_campaigns_status_window_idx on public.givways_campaigns(status, start_at, end_at);
create index if not exists givways_prizes_campaign_idx on public.givways_prizes(campaign_id);
create index if not exists givways_entries_campaign_idx on public.givways_entries(campaign_id);
create index if not exists givways_winners_campaign_idx on public.givways_winners(campaign_id);

alter table public.givways_users enable row level security;
alter table public.givways_campaigns enable row level security;
alter table public.givways_prizes enable row level security;
alter table public.givways_entries enable row level security;
alter table public.givways_winners enable row level security;

-- No direct client table access: the custom-auth Edge Functions use the service role.
revoke all on public.givways_users, public.givways_campaigns, public.givways_prizes,
  public.givways_entries, public.givways_winners from anon, authenticated;
grant all on public.givways_users, public.givways_campaigns, public.givways_prizes,
  public.givways_entries, public.givways_winners to service_role;

create or replace function public.givways_draw_campaign(p_campaign_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_campaign public.givways_campaigns%rowtype;
  v_prize public.givways_prizes%rowtype;
  v_entry public.givways_entries%rowtype;
  v_winners jsonb := '[]'::jsonb;
  v_count integer;
begin
  select * into v_campaign
  from public.givways_campaigns
  where id = p_campaign_id
  for update;

  if not found then raise exception 'CAMPAIGN_NOT_FOUND'; end if;
  if v_campaign.status <> 'completed' then
    raise exception 'CAMPAIGN_MUST_BE_COMPLETED_BEFORE_DRAW';
  end if;

  if exists (select 1 from public.givways_winners where campaign_id = p_campaign_id) then
    raise exception 'CAMPAIGN_ALREADY_DRAWN';
  end if;

  for v_prize in
    select * from public.givways_prizes
    where campaign_id = p_campaign_id
    order by created_at, id
  loop
    for v_count in 1..v_prize.quantity loop
      select e.* into v_entry
      from public.givways_entries e
      where e.campaign_id = p_campaign_id
        and not exists (
          select 1 from public.givways_winners w where w.entry_id = e.id
        )
      order by gen_random_uuid()
      limit 1
      for update skip locked;

      if not found then exit; end if;

      insert into public.givways_winners(campaign_id, prize_id, entry_id)
      values (p_campaign_id, v_prize.id, v_entry.id);

      v_winners := v_winners || jsonb_build_array(jsonb_build_object(
        'prize_id', v_prize.id,
        'prize_name', v_prize.name,
        'entry_id', v_entry.id,
        'user_phone', v_entry.user_phone
      ));
    end loop;
  end loop;

  update public.givways_campaigns
  set status = 'completed', updated_at = now()
  where id = p_campaign_id;

  return jsonb_build_object('campaign_id', p_campaign_id, 'winners', v_winners);
end;
$$;

revoke all on function public.givways_draw_campaign(uuid) from public, anon, authenticated;
grant execute on function public.givways_draw_campaign(uuid) to service_role;
),
  name text not null check (char_length(trim(name)) between 2 and 80),
  password_hash text not null,
  role text not null default 'user' check (role in ('user', 'admin')),
  status text not null default 'active' check (status in ('active', 'suspended')),
  session_version integer not null default 1,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.givways_campaigns (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text,
  image_url text,
  status text not null default 'draft' check (status in ('draft', 'scheduled', 'active', 'completed', 'cancelled')),
  start_at timestamptz,
  end_at timestamptz,
  settings jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (end_at is null or start_at is null or end_at > start_at)
);

create table if not exists public.givways_prizes (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.givways_campaigns(id) on delete cascade,
  name text not null,
  description text,
  image_url text,
  quantity integer not null default 1 check (quantity > 0),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.givways_entries (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.givways_campaigns(id) on delete cascade,
  user_phone text not null references public.givways_users(phone) on delete cascade,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  constraint givways_entries_one_per_user unique (campaign_id, user_phone)
);

create table if not exists public.givways_winners (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.givways_campaigns(id) on delete cascade,
  prize_id uuid not null references public.givways_prizes(id) on delete restrict,
  entry_id uuid not null unique references public.givways_entries(id) on delete restrict,
  drawn_at timestamptz not null default now(),
  metadata jsonb not null default '{}'::jsonb
);

create index if not exists givways_campaigns_status_window_idx on public.givways_campaigns(status, start_at, end_at);
create index if not exists givways_prizes_campaign_idx on public.givways_prizes(campaign_id);
create index if not exists givways_entries_campaign_idx on public.givways_entries(campaign_id);
create index if not exists givways_winners_campaign_idx on public.givways_winners(campaign_id);

alter table public.givways_users enable row level security;
alter table public.givways_campaigns enable row level security;
alter table public.givways_prizes enable row level security;
alter table public.givways_entries enable row level security;
alter table public.givways_winners enable row level security;

-- No direct client table access: the custom-auth Edge Functions use the service role.
revoke all on public.givways_users, public.givways_campaigns, public.givways_prizes,
  public.givways_entries, public.givways_winners from anon, authenticated;
grant all on public.givways_users, public.givways_campaigns, public.givways_prizes,
  public.givways_entries, public.givways_winners to service_role;

create or replace function public.givways_draw_campaign(p_campaign_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_campaign public.givways_campaigns%rowtype;
  v_prize public.givways_prizes%rowtype;
  v_entry public.givways_entries%rowtype;
  v_winners jsonb := '[]'::jsonb;
  v_count integer;
begin
  select * into v_campaign
  from public.givways_campaigns
  where id = p_campaign_id
  for update;

  if not found then raise exception 'CAMPAIGN_NOT_FOUND'; end if;
  if v_campaign.status <> 'completed' then
    raise exception 'CAMPAIGN_MUST_BE_COMPLETED_BEFORE_DRAW';
  end if;

  if exists (select 1 from public.givways_winners where campaign_id = p_campaign_id) then
    raise exception 'CAMPAIGN_ALREADY_DRAWN';
  end if;

  for v_prize in
    select * from public.givways_prizes
    where campaign_id = p_campaign_id
    order by created_at, id
  loop
    for v_count in 1..v_prize.quantity loop
      select e.* into v_entry
      from public.givways_entries e
      where e.campaign_id = p_campaign_id
        and not exists (
          select 1 from public.givways_winners w where w.entry_id = e.id
        )
      order by gen_random_uuid()
      limit 1
      for update skip locked;

      if not found then exit; end if;

      insert into public.givways_winners(campaign_id, prize_id, entry_id)
      values (p_campaign_id, v_prize.id, v_entry.id);

      v_winners := v_winners || jsonb_build_array(jsonb_build_object(
        'prize_id', v_prize.id,
        'prize_name', v_prize.name,
        'entry_id', v_entry.id,
        'user_phone', v_entry.user_phone
      ));
    end loop;
  end loop;

  update public.givways_campaigns
  set status = 'completed', updated_at = now()
  where id = p_campaign_id;

  return jsonb_build_object('campaign_id', p_campaign_id, 'winners', v_winners);
end;
$$;

revoke all on function public.givways_draw_campaign(uuid) from public, anon, authenticated;
grant execute on function public.givways_draw_campaign(uuid) to service_role;
