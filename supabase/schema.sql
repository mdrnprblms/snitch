-- SNITCH database schema (Supabase / Postgres). Run once in the Supabase SQL editor.
-- DRAFT: written before the project exists, so it has NOT been run yet. Test with two accounts (see MILESTONES.md, M2 gate).
-- Footage is never stored here: it moves peer to peer (M5). Only posts, messages metadata, reports and blocks live in the database.

create extension if not exists pgcrypto;

-- profiles: one row per signed-in person
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default 'Anonymous' check (char_length(display_name) between 1 and 30),
  banned boolean not null default false,
  is_moderator boolean not null default false,
  created_at timestamptz not null default now()
);

-- create a profile automatically when someone signs up
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id) values (new.id) on conflict do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

create or replace function public.is_active_user() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles p where p.id = auth.uid() and not p.banned)
$$;

create or replace function public.is_moderator() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_moderator and not p.banned)
$$;

-- posts: wanted (ask), have footage (sale) or free
create table if not exists public.posts (
  id uuid primary key default gen_random_uuid(),
  author uuid not null references public.profiles(id) on delete cascade,
  kind text not null check (kind in ('ask', 'sale', 'free')),
  category text not null check (category in ('bike_theft', 'hit_and_run', 'car_damage', 'lost_property', 'other')),
  title text not null check (char_length(title) between 3 and 60),
  price_pence integer not null default 0 check (price_pence between 0 and 50000),
  lat double precision not null check (lat between 49.5 and 61.5),
  lng double precision not null check (lng between -9 and 2.5),
  happened_at timestamptz not null default now(),
  crime_ref text,
  status text not null default 'open' check (status in ('open', 'fulfilled', 'removed')),
  expires_at timestamptz not null default (now() + interval '30 days'),
  created_at timestamptz not null default now(),
  -- possible crimes need a police crime reference number before the post goes up
  constraint crime_ref_needed check (
    category in ('lost_property', 'other') or coalesce(crime_ref ~ '^[A-Za-z0-9/-]{6,20}
  ),
  constraint free_has_no_price check (kind <> 'free' or price_pence = 0)
);
create index if not exists posts_open_idx on public.posts (status, expires_at);
create index if not exists posts_geo_idx on public.posts (lat, lng);

-- exact locations are never stored: round to 3 decimals (about 100 m)
create or replace function public.round_post_location() returns trigger
language plpgsql as $$
begin
  new.lat := round(new.lat::numeric, 3);
  new.lng := round(new.lng::numeric, 3);
  return new;
end $$;
drop trigger if exists posts_round_location on public.posts;
create trigger posts_round_location before insert or update of lat, lng on public.posts
  for each row execute function public.round_post_location();

-- blocks and reports
create table if not exists public.blocks (
  blocker uuid not null references public.profiles(id) on delete cascade,
  blocked uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker, blocked),
  check (blocker <> blocked)
);

create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter uuid not null references public.profiles(id) on delete cascade,
  post_id uuid references public.posts(id) on delete set null,
  reported_user uuid references public.profiles(id) on delete set null,
  reason text not null check (reason in ('naming', 'harassment', 'private_place', 'crime_without_ref', 'spam', 'other')),
  details text check (char_length(details) <= 500),
  status text not null default 'open' check (status in ('open', 'actioned', 'dismissed')),
  created_at timestamptz not null default now()
);

-- row level security: on for everything
alter table public.profiles enable row level security;
alter table public.posts    enable row level security;
alter table public.blocks   enable row level security;
alter table public.reports  enable row level security;

-- profiles: people see display names; you change only your own, and never the ban flags
create policy profiles_read on public.profiles for select using (true);
create policy profiles_update_own on public.profiles for update using (auth.uid() = id)
  with check (auth.uid() = id and banned = (select banned from public.profiles where id = auth.uid())
              and is_moderator = (select is_moderator from public.profiles where id = auth.uid()));
create policy profiles_mod_ban on public.profiles for update using (public.is_moderator());

-- posts: anyone signed in sees open posts that have not expired, except from people who blocked them or they blocked
create policy posts_read on public.posts for select using (
  (status = 'open' and expires_at > now()
   and not exists (select 1 from public.blocks b
                   where (b.blocker = auth.uid() and b.blocked = posts.author)
                      or (b.blocker = posts.author and b.blocked = auth.uid())))
  or author = auth.uid() or public.is_moderator()
);
create policy posts_insert on public.posts for insert with check (author = auth.uid() and public.is_active_user());
create policy posts_update_own on public.posts for update using (author = auth.uid() and public.is_active_user())
  with check (author = auth.uid());
create policy posts_mod_update on public.posts for update using (public.is_moderator());
create policy posts_delete_own on public.posts for delete using (author = auth.uid());

-- blocks: yours only
create policy blocks_own on public.blocks for all using (blocker = auth.uid()) with check (blocker = auth.uid());

-- reports: anyone active can file one; only moderators can read or change them
create policy reports_insert on public.reports for insert with check (reporter = auth.uid() and public.is_active_user());
create policy reports_mod_read on public.reports for select using (public.is_moderator());
create policy reports_mod_update on public.reports for update using (public.is_moderator());
, false)
  ),
  constraint free_has_no_price check (kind <> 'free' or price_pence = 0)
);
create index if not exists posts_open_idx on public.posts (status, expires_at);
create index if not exists posts_geo_idx on public.posts (lat, lng);

-- exact locations are never stored: round to 3 decimals (about 100 m)
create or replace function public.round_post_location() returns trigger
language plpgsql as $$
begin
  new.lat := round(new.lat::numeric, 3);
  new.lng := round(new.lng::numeric, 3);
  return new;
end $$;
drop trigger if exists posts_round_location on public.posts;
create trigger posts_round_location before insert or update of lat, lng on public.posts
  for each row execute function public.round_post_location();

-- blocks and reports
create table if not exists public.blocks (
  blocker uuid not null references public.profiles(id) on delete cascade,
  blocked uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker, blocked),
  check (blocker <> blocked)
);

create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter uuid not null references public.profiles(id) on delete cascade,
  post_id uuid references public.posts(id) on delete set null,
  reported_user uuid references public.profiles(id) on delete set null,
  reason text not null check (reason in ('naming', 'harassment', 'private_place', 'crime_without_ref', 'spam', 'other')),
  details text check (char_length(details) <= 500),
  status text not null default 'open' check (status in ('open', 'actioned', 'dismissed')),
  created_at timestamptz not null default now()
);

-- row level security: on for everything
alter table public.profiles enable row level security;
alter table public.posts    enable row level security;
alter table public.blocks   enable row level security;
alter table public.reports  enable row level security;

-- profiles: people see display names; you change only your own, and never the ban flags
create policy profiles_read on public.profiles for select using (true);
create policy profiles_update_own on public.profiles for update using (auth.uid() = id)
  with check (auth.uid() = id and banned = (select banned from public.profiles where id = auth.uid())
              and is_moderator = (select is_moderator from public.profiles where id = auth.uid()));
create policy profiles_mod_ban on public.profiles for update using (public.is_moderator());

-- posts: anyone signed in sees open posts that have not expired, except from people who blocked them or they blocked
create policy posts_read on public.posts for select using (
  (status = 'open' and expires_at > now()
   and not exists (select 1 from public.blocks b
                   where (b.blocker = auth.uid() and b.blocked = posts.author)
                      or (b.blocker = posts.author and b.blocked = auth.uid())))
  or author = auth.uid() or public.is_moderator()
);
create policy posts_insert on public.posts for insert with check (author = auth.uid() and public.is_active_user());
create policy posts_update_own on public.posts for update using (author = auth.uid() and public.is_active_user())
  with check (author = auth.uid());
create policy posts_mod_update on public.posts for update using (public.is_moderator());
create policy posts_delete_own on public.posts for delete using (author = auth.uid());

-- blocks: yours only
create policy blocks_own on public.blocks for all using (blocker = auth.uid()) with check (blocker = auth.uid());

-- reports: anyone active can file one; only moderators can read or change them
create policy reports_insert on public.reports for insert with check (reporter = auth.uid() and public.is_active_user());
create policy reports_mod_read on public.reports for select using (public.is_moderator());
create policy reports_mod_update on public.reports for update using (public.is_moderator());
