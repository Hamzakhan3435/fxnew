-- Meridian FX initial schema (Supabase PostgreSQL).
-- All timestamps are timestamptz stored in UTC. RLS is enabled on every table.
create extension if not exists pgcrypto;

create table public.currencies (
  code text primary key check (code in ('USD','EUR','GBP','JPY','AUD','NZD','CAD','CHF','CNY')),
  name text not null,
  country text not null,
  central_bank text not null,
  created_at timestamptz not null default now()
);

create table public.indicators (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null,
  name text not null,
  currency_code text not null references public.currencies(code),
  impact text not null check (impact in ('HIGH','MEDIUM','LOW')),
  unit text not null default '',
  frequency text not null default 'Monthly',
  related_pair text not null default '',
  description text not null,
  why_it_matters text not null,
  source_name text not null,
  source_url text not null,
  provider text not null default 'manual',
  provider_series text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index indicators_currency_idx on public.indicators (currency_code);

create table public.events (
  id uuid primary key default gen_random_uuid(),
  external_uid text unique not null,
  indicator_id uuid references public.indicators(id) on delete set null,
  title text not null,
  currency_code text not null references public.currencies(code),
  impact text not null check (impact in ('HIGH','MEDIUM','LOW')),
  scheduled_at timestamptz not null,
  reference_period text,
  actual numeric,
  forecast numeric,
  forecast_source text,
  previous numeric,
  unit text not null default '',
  price_reaction_pips numeric,
  status text not null default 'scheduled' check (status in ('scheduled','released','cancelled')),
  source_name text not null,
  source_url text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index events_scheduled_idx on public.events (scheduled_at);
create index events_currency_scheduled_idx on public.events (currency_code, scheduled_at);
create index events_impact_scheduled_idx on public.events (impact, scheduled_at);
create index events_indicator_scheduled_idx on public.events (indicator_id, scheduled_at);

create table public.indicator_observations (
  indicator_id uuid not null references public.indicators(id) on delete cascade,
  period text not null,
  period_start date not null,
  value numeric not null,
  source_name text not null,
  source_url text,
  retrieved_at timestamptz not null default now(),
  primary key (indicator_id, period)
);
create index observations_period_idx on public.indicator_observations (indicator_id, period_start);

create table public.news_items (
  id uuid primary key default gen_random_uuid(),
  external_uid text unique not null,
  title text not null,
  summary text not null default '',
  body text not null default '',
  source_name text not null,
  source_url text,
  image_url text,
  cloudinary_public_id text,
  currencies text[] not null default '{}',
  status text not null default 'published' check (status in ('draft','published')),
  published_at timestamptz not null,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index news_published_idx on public.news_items (published_at desc);

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  display_name text,
  avatar_url text,
  role text not null default 'user' check (role in ('user','admin')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.watchlist_items (
  user_id uuid not null references auth.users(id) on delete cascade,
  event_id uuid not null references public.events(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, event_id)
);

create table public.alert_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  enabled boolean not null default false,
  minutes_before int not null default 15 check (minutes_before between 1 and 1440),
  impacts text[] not null default '{HIGH}',
  currencies text[] not null default '{}',
  updated_at timestamptz not null default now()
);

create table public.ingestion_logs (
  id uuid primary key default gen_random_uuid(),
  provider text not null,
  status text not null check (status in ('SUCCESS','FAILED','SKIPPED')),
  message text not null default '',
  records_processed int not null default 0,
  started_at timestamptz not null default now(),
  finished_at timestamptz
);
create index ingestion_logs_started_idx on public.ingestion_logs (started_at desc);
create index ingestion_logs_provider_idx on public.ingestion_logs (provider, started_at desc);

-- updated_at maintenance
create or replace function public.set_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;
create trigger indicators_updated before update on public.indicators
  for each row execute function public.set_updated_at();
create trigger events_updated before update on public.events
  for each row execute function public.set_updated_at();
create trigger news_updated before update on public.news_items
  for each row execute function public.set_updated_at();
create trigger profiles_updated before update on public.profiles
  for each row execute function public.set_updated_at();

-- Row Level Security -------------------------------------------------------
alter table public.currencies enable row level security;
alter table public.indicators enable row level security;
alter table public.events enable row level security;
alter table public.indicator_observations enable row level security;
alter table public.news_items enable row level security;
alter table public.profiles enable row level security;
alter table public.watchlist_items enable row level security;
alter table public.alert_preferences enable row level security;
alter table public.ingestion_logs enable row level security;

-- Public read for published calendar/news content (Data API / anon key).
create policy "public read currencies" on public.currencies
  for select to anon, authenticated using (true);
create policy "public read indicators" on public.indicators
  for select to anon, authenticated using (true);
create policy "public read events" on public.events
  for select to anon, authenticated using (status <> 'cancelled');
create policy "public read observations" on public.indicator_observations
  for select to anon, authenticated using (true);
create policy "public read published news" on public.news_items
  for select to anon, authenticated using (status = 'published');

-- Users manage only their own rows. Admin writes go through the Fastify
-- server (service connection) after a server-side admin-role check, so no
-- write policies are granted to anon/authenticated on content tables.
create policy "own profile read" on public.profiles
  for select to authenticated using (auth.uid() = id);
create policy "own profile update" on public.profiles
  for update to authenticated using (auth.uid() = id) with check (auth.uid() = id);
create policy "own watchlist" on public.watchlist_items
  for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "own alerts" on public.alert_preferences
  for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
-- ingestion_logs: no policies => no anon/authenticated access.

grant select on public.currencies, public.indicators, public.events,
  public.indicator_observations, public.news_items to anon, authenticated;
grant select, update on public.profiles to authenticated;
grant select, insert, update, delete on public.watchlist_items, public.alert_preferences
  to authenticated;
