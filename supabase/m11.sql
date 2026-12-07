-- M11: area alerts (in the app, by email, by text) and the closed pilot (invites, pilot area, figures, feedback).
-- Run once in the Supabase SQL editor, after m10-risks.sql. Safe to run again.
--
-- Email and texts are sent by Brevo, straight from the database. Nothing is sent until its key is stored in the
-- Supabase vault (docs/ALERTS.md). The key is never in this file or in the app.

create schema if not exists private;
do $$ begin create extension if not exists pg_net; exception when others then raise notice 'pg_net not available: no email or texts'; end $$;

-- ---------- settings ----------
create table if not exists public.app_settings (
  only_row boolean primary key default true check (only_row),
  invite_required boolean not null default false,
  pilot_name text,
  pilot_lat double precision,
  pilot_lng double precision,
  pilot_radius_m integer check (pilot_radius_m between 200 and 50000),
  email_daily_cap integer not null default 280,   -- Brevo's free allowance is about 300 a day
  sms_daily_cap integer not null default 50       -- texts cost money: this is the most that can be sent in a day
);
alter table public.app_settings add column if not exists code_daily_cap integer not null default 20;   -- of which confirmation codes
insert into public.app_settings (only_row) values (true) on conflict do nothing;
alter table public.app_settings enable row level security;
revoke all on public.app_settings from anon, authenticated;

create or replace function private.metres(a_lat double precision, a_lng double precision, b_lat double precision, b_lng double precision)
returns double precision language sql immutable as $$
  select 12742000 * asin(least(1, sqrt(power(sin(radians(b_lat - a_lat) / 2), 2)
         + cos(radians(a_lat)) * cos(radians(b_lat)) * power(sin(radians(b_lng - a_lng) / 2), 2))))
$$;

-- ---------- invites ----------
-- accounts that already exist when this first runs are let in
do $$ begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'profiles' and column_name = 'invited') then
    alter table public.profiles add column invited boolean not null default false;
    update public.profiles set invited = true;
  end if;
end $$;
create table if not exists public.invites (
  code text primary key,
  note text check (char_length(note) <= 60),
  max_uses integer not null default 1 check (max_uses between 1 and 100),
  uses integer not null default 0,
  revoked boolean not null default false,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
alter table public.invites enable row level security;
revoke all on public.invites from anon, authenticated;

create or replace function private.is_in(who uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select not (select invite_required from public.app_settings)
      or exists (select 1 from public.profiles p where p.id = who and (p.invited or p.is_moderator))
$$;

create or replace function private.in_pilot(lat double precision, lng double precision) returns boolean
language sql stable security definer set search_path = public as $$
  select s.pilot_lat is null or private.metres(s.pilot_lat, s.pilot_lng, lat, lng) <= s.pilot_radius_m from public.app_settings s
$$;

create or replace function public.require_invite() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return new; end if;
  if not private.is_in(auth.uid()) then raise exception 'invite_needed'; end if;
  -- replies have no place of their own; posts and streams must be inside the pilot area
  if tg_table_name <> 'replies' and not public.is_moderator() then
    if not private.in_pilot(new.lat, new.lng) then raise exception 'outside_pilot'; end if;
  end if;
  return new;
end $$;
do $$
declare t text;
begin
  foreach t in array array['posts', 'replies', 'streams'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_invite', t);
    execute format('create trigger %I before insert on public.%I for each row execute function public.require_invite()', t || '_invite', t);
  end loop;
end $$;

-- returns false for a wrong code rather than failing, so that the attempt is still counted
create or replace function public.redeem_invite(code text) returns boolean
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); wanted text := upper(regexp_replace(coalesce(code, ''), '[^A-Za-z0-9]', '', 'g'));
begin
  if me is null or not public.is_active_user() then raise exception 'not_allowed'; end if;
  perform pg_advisory_xact_lock(hashtext(me::text || 'invite'));
  if (select count(*) from public.rate_events e where e.user_id = me and e.kind = 'invite' and e.at > now() - interval '1 day') >= 10 then
    raise exception 'rate_limited';
  end if;
  if exists (select 1 from public.profiles where id = me and invited) then return true; end if;
  insert into public.rate_events (user_id, kind) values (me, 'invite');
  update public.invites i set uses = i.uses + 1 where i.code = wanted and not i.revoked and i.uses < i.max_uses;
  if not found then return false; end if;
  update public.profiles set invited = true where id = me;
  return true;
end $$;

create or replace function public.pilot_info() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare s public.app_settings;
begin
  if auth.uid() is null then raise exception 'not_allowed'; end if;
  select * into s from public.app_settings;
  return jsonb_build_object('invite_required', s.invite_required, 'invited', private.is_in(auth.uid()),
    'has_invite', exists (select 1 from public.profiles where id = auth.uid() and invited),
    'area', case when s.pilot_lat is not null then jsonb_build_object('name', s.pilot_name, 'lat', s.pilot_lat, 'lng', s.pilot_lng, 'radius_m', s.pilot_radius_m) end);
end $$;

-- ---------- feedback and support ----------
create table if not exists public.feedback (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(id) on delete set null,
  body text not null check (char_length(body) between 3 and 1000),
  done boolean not null default false,
  created_at timestamptz not null default now()
);
alter table public.feedback enable row level security;
revoke all on public.feedback from anon, authenticated;

-- ---------- sending ----------
-- what has gone out, for the daily limits; kept two days. "target" is a scrambled copy of the address or number
create table if not exists public.outbound (
  channel text not null check (channel in ('email', 'sms')),
  kind text not null check (kind in ('alert', 'code', 'note')),
  user_id uuid,
  target text not null,
  at timestamptz not null default now()
);
create index if not exists outbound_idx on public.outbound (channel, at);
alter table public.outbound enable row level security;
revoke all on public.outbound from anon, authenticated;

create or replace function private.secret(wanted text) returns text
language plpgsql stable security definer set search_path = public as $$
declare v text;
begin
  execute 'select decrypted_secret from vault.decrypted_secrets where name = $1' into v using wanted;
  return nullif(trim(v), '');
exception when undefined_table or invalid_schema_name then return null;
end $$;

create or replace function private.channel_ready(channel text) returns boolean
language sql stable security definer set search_path = public as $$
  select private.secret('brevo_api_key') is not null
     and private.secret(case channel when 'email' then 'alert_email_from' else 'sms_sender' end) is not null
$$;

-- queue one message. False if not set up or today's limit is used up. The request leaves only if the change is saved.
create or replace function private.send(channel text, kind text, who uuid, destination text, subject text, body text, html text default null)
returns boolean language plpgsql security definer set search_path = public as $$
declare key text := private.secret('brevo_api_key'); cap integer; url text; payload jsonb;
begin
  if destination is null or not private.channel_ready(channel) then return false; end if;
  perform pg_advisory_xact_lock(hashtext('outbound ' || channel));
  delete from public.outbound where at < now() - interval '2 days';
  select case channel when 'email' then email_daily_cap else sms_daily_cap end into cap from public.app_settings;
  if (select count(*) from public.outbound o where o.channel = send.channel and o.at > now() - interval '1 day') >= cap then return false; end if;
  if channel = 'email' then
    url := 'https://api.brevo.com/v3/smtp/email';
    payload := jsonb_build_object('sender', jsonb_build_object('email', private.secret('alert_email_from'), 'name', 'SNITCH'),
      'to', jsonb_build_array(jsonb_build_object('email', destination)), 'subject', subject, 'textContent', body, 'htmlContent', html);
  else
    url := 'https://api.brevo.com/v3/transactionalSMS/send';
    payload := jsonb_build_object('sender', private.secret('sms_sender'), 'recipient', ltrim(destination, '+'), 'content', body, 'type', 'transactional');
  end if;
  execute 'select net.http_post(url := $1, body := $2, headers := $3)'
    using url, payload, jsonb_build_object('api-key', key, 'Content-Type', 'application/json', 'accept', 'application/json');
  insert into public.outbound (channel, kind, user_id, target) values (channel, kind, who, encode(sha256(convert_to(lower(destination), 'UTF8')), 'hex'));
  return true;
exception when others then
  raise warning 'could not send %: %', channel, sqlerrm;
  return false;
end $$;

revoke execute on function private.secret(text), private.channel_ready(text), private.send(text, text, uuid, text, text, text, text),
  private.is_in(uuid), private.in_pilot(double precision, double precision),
  private.metres(double precision, double precision, double precision, double precision) from public, anon, authenticated;

create or replace function private.html_escape(t text) returns text language sql immutable as $$
  select replace(replace(replace(replace(t, '&', '&amp;'), '<', '&lt;'), '>', '&gt;'), '"', '&quot;')
$$;
revoke execute on function private.html_escape(text) from public, anon, authenticated;

-- ---------- posts along a street ----------
-- A post can cover up to 500 m of street instead of one spot: path is [[lat, lng], ...] and street an optional name.
-- Run this file again if m10.sql or m10-risks.sql is ever re-run, as they reset what members may read and write.
alter table public.posts add column if not exists path jsonb;
alter table public.posts add column if not exists street text;
grant insert (path, street) on public.posts to authenticated;
grant select (path, street) on public.posts to authenticated;

create or replace function public.check_post_path() returns trigger
language plpgsql security definer set search_path = public as $$
declare i integer; n integer; pt jsonb; la double precision; ln double precision; prev_la double precision; prev_ln double precision;
  clean jsonb := '[]'; total double precision := 0; walked double precision := 0; seg double precision; t double precision;
begin
  if new.path is null then new.street := null; return new; end if;
  if jsonb_typeof(new.path) <> 'array' then raise exception 'bad_street'; end if;
  n := jsonb_array_length(new.path);
  if n < 2 or n > 30 then raise exception 'bad_street'; end if;
  for i in 0 .. n - 1 loop
    pt := new.path -> i;
    if jsonb_typeof(pt) <> 'array' then raise exception 'bad_street'; end if;
    if jsonb_array_length(pt) <> 2 or jsonb_typeof(pt -> 0) <> 'number' or jsonb_typeof(pt -> 1) <> 'number' then raise exception 'bad_street'; end if;
    la := round((pt ->> 0)::numeric, 4); ln := round((pt ->> 1)::numeric, 4);   -- about 10 m
    if la not between 49.5 and 61.5 or ln not between -9 and 2.5 then raise exception 'bad_street'; end if;
    if i > 0 then total := total + private.metres(prev_la, prev_ln, la, ln); end if;
    clean := clean || jsonb_build_array(jsonb_build_array(la, ln));
    prev_la := la; prev_ln := ln;
  end loop;
  -- not so short that it pins down one building
  if total < 45 or total > 530 then raise exception 'street_length'; end if;
  new.path := clean;
  new.street := nullif(left(trim(coalesce(new.street, '')), 60), '');
  if new.street ~* '[<>@/:]|www\.' then raise exception 'bad_street'; end if;
  -- the post's own point is half way along
  for i in 1 .. n - 1 loop
    prev_la := (clean -> (i - 1) ->> 0)::float8; prev_ln := (clean -> (i - 1) ->> 1)::float8;
    la := (clean -> i ->> 0)::float8; ln := (clean -> i ->> 1)::float8;
    seg := private.metres(prev_la, prev_ln, la, ln);
    if walked + seg >= total / 2 and seg > 0 then
      t := (total / 2 - walked) / seg;
      new.lat := prev_la + (la - prev_la) * t; new.lng := prev_ln + (ln - prev_ln) * t;
      exit;
    end if;
    walked := walked + seg;
  end loop;
  return new;
end $$;
drop trigger if exists posts_path on public.posts;
create trigger posts_path before insert on public.posts for each row execute function public.check_post_path();

-- a street name is the poster's own words too, so it gets the same automatic check as a title
create or replace function public.flag_street() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if public.identifying(new.street) is not null
     and not exists (select 1 from public.reports where auto and status = 'open' and post_id = new.id and reply_id is null) then
    insert into public.reports (auto, post_id, reported_user, reason, details, snapshot)
    values (true, new.id, new.author, 'naming', 'Automatic check: street name looks like ' || public.identifying(new.street), new.street);
  end if;
  return null;
end $$;
drop trigger if exists posts_street_flag on public.posts;
create trigger posts_street_flag after insert on public.posts for each row when (new.street is not null) execute function public.flag_street();

-- how far a place is from a post: from its spot, or from the nearest part of its street
create or replace function private.reach(a_lat double precision, a_lng double precision, p_lat double precision, p_lng double precision, path jsonb)
returns double precision language sql immutable as $$
  select case when path is null then private.metres(a_lat, a_lng, p_lat, p_lng) else (
    select min(sqrt(power(sx + t * dx, 2) + power(sy + t * dy, 2))) from (
      select sx, sy, dx, dy, case when dx * dx + dy * dy = 0 then 0 else greatest(0, least(1, -(sx * dx + sy * dy) / (dx * dx + dy * dy))) end as t
        from (select sx, sy, ex - sx as dx, ey - sy as dy from (
          select ((s.value ->> 1)::float8 - a_lng) * 111320 * cos(radians(a_lat)) as sx, ((s.value ->> 0)::float8 - a_lat) * 111320 as sy,
                 ((e.value ->> 1)::float8 - a_lng) * 111320 * cos(radians(a_lat)) as ex, ((e.value ->> 0)::float8 - a_lat) * 111320 as ey
            from jsonb_array_elements(path) with ordinality s
            join jsonb_array_elements(path) with ordinality e on e.ordinality = s.ordinality + 1
        ) ends) segments
    ) closest
  ) end
$$;
revoke execute on function private.reach(double precision, double precision, double precision, double precision, jsonb) from public, anon, authenticated;

create or replace function public.map_posts() returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); staff boolean;
begin
  if me is null then raise exception 'not_allowed'; end if;
  perform pg_advisory_xact_lock(hashtext(me::text || 'map'));
  delete from public.rate_events where user_id = me and kind = 'map' and at < now() - interval '1 hour';
  if (select count(*) from public.rate_events where user_id = me and kind = 'map') >= 200 then raise exception 'rate_limited'; end if;
  insert into public.rate_events (user_id, kind) values (me, 'map');
  staff := public.is_moderator();
  return coalesce((select jsonb_agg(to_jsonb(x) - 'created_at' order by x.created_at desc) from (
      select p.id, p.kind, p.category, p.title, p.price_pence, p.lat, p.lng, p.path, p.street, p.happened_at, p.expires_at, p.status, p.created_at,
             p.author = me as mine
        from public.posts p
       where p.status = 'open' and p.expires_at > now() and (p.author = me or staff or not public.blocked_with(p.author))
       order by p.created_at desc limit 1000) x), '[]'::jsonb);
end $$;
revoke execute on function public.map_posts() from public, anon;
grant execute on function public.map_posts() to authenticated;

-- ---------- alert areas ----------
create table if not exists public.alert_areas (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  label text not null check (char_length(label) between 1 and 24),
  lat double precision not null check (lat between 49.5 and 61.5),
  lng double precision not null check (lng between -9 and 2.5),
  radius_m integer not null check (radius_m between 200 and 25000),
  created_at timestamptz not null default now()
);
create table if not exists public.alert_prefs (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  email boolean not null default true,
  sms boolean not null default false,
  phone text,                                  -- only ever a number its owner has confirmed
  pending_phone text,
  code_hash text,
  code_expires timestamptz,
  code_tries integer not null default 0,
  stop_token uuid not null default gen_random_uuid()
);
create table if not exists public.alerts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  post_id uuid not null references public.posts(id) on delete cascade,
  label text not null,
  distance_m integer not null,
  emailed boolean not null default false,
  texted boolean not null default false,
  seen boolean not null default false,
  created_at timestamptz not null default now(),
  unique (user_id, post_id)
);
create index if not exists alerts_user_idx on public.alerts (user_id, created_at desc);
create index if not exists rate_events_kind_idx on public.rate_events (kind, at);
alter table public.alert_areas enable row level security;
alter table public.alert_prefs enable row level security;
alter table public.alerts      enable row level security;
revoke all on public.alert_areas, public.alert_prefs, public.alerts from anon, authenticated;

-- ---------- push notifications ----------
-- The database queues them; the Edge Function supabase/functions/push sends them (docs/PUSH.md). The function makes
-- its own key pair on first use, so nobody has to handle one.
create table if not exists public.push_subs (       -- one for each phone or browser that said yes
  endpoint text primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  p256dh text not null,
  auth_key text not null,
  created_at timestamptz not null default now()
);
create index if not exists push_subs_user_idx on public.push_subs (user_id);
create table if not exists public.push_queue (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  title text not null,
  body text not null,
  url text not null,
  created_at timestamptz not null default now()
);
create table if not exists public.push_keys (
  one boolean primary key default true check (one),
  public_key text not null,
  private_key text not null
);
alter table public.push_subs  enable row level security;
alter table public.push_queue enable row level security;
alter table public.push_keys  enable row level security;
revoke all on public.push_subs, public.push_queue, public.push_keys from anon, authenticated;
do $$ begin
  grant select, delete on public.push_subs, public.push_queue to service_role;
  grant select, insert on public.push_keys to service_role;
exception when undefined_object then raise notice 'no service_role here';
end $$;

create or replace function public.save_push(endpoint text, p256dh text, auth_key text) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null or not public.is_active_user() then raise exception 'not_allowed'; end if;
  -- only the browser makers' own delivery services, so the sender cannot be pointed anywhere else
  if coalesce(save_push.endpoint, '') !~ '^https://(fcm\.googleapis\.com|([a-z0-9-]+\.)+push\.apple\.com|updates\.push\.services\.mozilla\.com|([a-z0-9-]+\.)+notify\.windows\.com)/[A-Za-z0-9_.:%=?&+/-]+$'
     or char_length(save_push.endpoint) > 1000
     or coalesce(save_push.p256dh, '') !~ '^[A-Za-z0-9_+/=-]{16,200}$' or coalesce(save_push.auth_key, '') !~ '^[A-Za-z0-9_+/=-]{16,200}$' then
    raise exception 'push_address';
  end if;
  insert into public.push_subs as s (endpoint, user_id, p256dh, auth_key) values (save_push.endpoint, me, save_push.p256dh, save_push.auth_key)
    on conflict on constraint push_subs_pkey do update set user_id = me, p256dh = excluded.p256dh, auth_key = excluded.auth_key, created_at = now();
  delete from public.push_subs s where s.user_id = me and s.endpoint not in (
    select k.endpoint from public.push_subs k where k.user_id = me order by k.created_at desc, k.endpoint = save_push.endpoint desc limit 5);
end $$;
create or replace function public.delete_push(endpoint text) returns void
language sql security definer set search_path = public as $$
  delete from public.push_subs s where s.endpoint = delete_push.endpoint and s.user_id = auth.uid()
$$;

-- asks the function to send what is queued. The request leaves only once the post is saved
create or replace function private.flush_push() returns void
language plpgsql security definer set search_path = public as $$
begin
  execute 'select net.http_post(url := $1, body := $2, headers := $3)'
    using 'https://chcstlftjwhcbqkuohmp.supabase.co/functions/v1/push', '{}'::jsonb, '{"Content-Type": "application/json"}'::jsonb;
exception when others then
  raise warning 'could not ask for notifications: %', sqlerrm;
end $$;
revoke execute on function private.flush_push() from public, anon, authenticated;

-- tell everyone whose area a new request falls in. One alert per person per request.
create or replace function private.send_alerts(post uuid) returns void
language plpgsql security definer set search_path = public as $$
declare p public.posts; r record; what text; happened text; near_text text; link text; stop_link text; subject text; plain text; a uuid;
  by_email boolean; by_text boolean; plain_label text; queued boolean := false;
begin
  select * into p from public.posts where id = post;
  if p.id is null or p.kind <> 'ask' or p.status <> 'open' then return; end if;
  perform pg_advisory_xact_lock(hashtext('alerting'));   -- one post at a time: keeps the counts right and cannot deadlock
  what := case p.category when 'bike_theft' then 'Bike theft' when 'hit_and_run' then 'Hit and run' when 'car_damage' then 'Car damage'
                          when 'lost_property' then 'Lost property' else 'Other' end;
  happened := to_char(p.happened_at at time zone 'Europe/London', 'Dy FMDD Mon, HH24:MI');
  link := 'https://imgoingtosnit.ch/?post=' || p.id;
  for r in
    select * from (
      select distinct on (x.user_id) x.user_id, x.label, round(private.reach(x.lat, x.lng, p.lat, p.lng, p.path))::int as distance
        from public.alert_areas x join public.profiles pr on pr.id = x.user_id
       where x.user_id <> p.author and not pr.banned and private.is_in(x.user_id)
         and private.reach(x.lat, x.lng, p.lat, p.lng, p.path) <= x.radius_m
         and not exists (select 1 from public.blocks b where (b.blocker = x.user_id and b.blocked = p.author) or (b.blocker = p.author and b.blocked = x.user_id))
       order by x.user_id, private.reach(x.lat, x.lng, p.lat, p.lng, p.path)
    ) near_by order by distance limit 200
  loop
    -- no more than 20 alerts a day, and no more than 3 caused by the same person. Counted where deleting a post or
    -- an account does not clear it: rows belong to the poster and follow them if they sign up again (m10.sql)
    continue when (select count(*) from public.rate_events e where e.kind = 'alerted:' || r.user_id and e.at > now() - interval '1 day') >= 20;
    continue when (select count(*) from public.rate_events e where e.user_id = p.author and e.kind = 'alerted:' || r.user_id and e.at > now() - interval '1 day') >= 3;
    a := null;
    insert into public.alerts (user_id, post_id, label, distance_m) values (r.user_id, p.id, r.label, r.distance)
      on conflict do nothing returning id into a;
    continue when a is null;
    insert into public.rate_events (user_id, kind) values (p.author, 'alerted:' || r.user_id);
    insert into public.alert_prefs (user_id) values (r.user_id) on conflict do nothing;
    near_text := case when r.distance < 1000 then greatest(100, round(r.distance / 100.0) * 100)::int || ' m'
                      else round(r.distance / 1609.34, 1) || ' miles' end;
    -- the poster's own words are never put in a message, so nobody can use SNITCH to send theirs to strangers
    by_email := false; by_text := false;
    select 'https://imgoingtosnit.ch/?stop=' || stop_token into stop_link from public.alert_prefs where user_id = r.user_id;
    if (select email from public.alert_prefs where user_id = r.user_id)
       and (select count(*) from public.outbound o where o.user_id = r.user_id and o.channel = 'email' and o.kind = 'alert' and o.at > now() - interval '1 day') < 10 then
      subject := 'SNITCH: ' || lower(what) || ' request near ' || r.label;
      plain := 'Someone is asking for footage.' || E'\n\n' || what || ', about ' || near_text || ' from "' || r.label || '".' || E'\n'
        || 'When: ' || happened || E'\n\nSee it: ' || link || E'\n\nStop these emails: ' || stop_link;
      by_email := private.send('email', 'alert', r.user_id, (select u.email from auth.users u where u.id = r.user_id), subject, plain,
        '<p>Someone is asking for footage.</p><p><b>' || what || '</b>, about ' || near_text || ' from "' || private.html_escape(r.label)
        || '".<br>When: ' || happened || '</p><p><a href="' || link || '">See the request</a></p><p style="font-size:12px"><a href="'
        || stop_link || '">Stop these emails</a></p>');
    end if;
    if (select sms and phone is not null from public.alert_prefs where user_id = r.user_id)
       and (select count(*) from public.outbound o where o.user_id = r.user_id and o.channel = 'sms' and o.kind = 'alert' and o.at > now() - interval '1 day') < 5 then
      plain_label := trim(regexp_replace(r.label, '[^A-Za-z0-9 .''-]', '', 'g'));   -- other characters would double the price of a text
      by_text := private.send('sms', 'alert', r.user_id, (select phone from public.alert_prefs where user_id = r.user_id), null,
        'SNITCH: ' || lower(what) || ' near ' || coalesce(nullif(plain_label, ''), 'your area') || ', ' || happened || '. ' || link);
    end if;
    if exists (select 1 from public.push_subs s where s.user_id = r.user_id) then
      insert into public.push_queue (user_id, title, body, url)
      values (r.user_id, what || ' request near ' || r.label, 'About ' || near_text || ' away. ' || happened, link);
      queued := true;
    end if;
    update public.alerts set emailed = by_email, texted = by_text where id = a;
  end loop;
  if queued then perform private.flush_push(); end if;
end $$;
revoke execute on function private.send_alerts(uuid) from public, anon, authenticated;

create or replace function public.alert_on_post() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform private.send_alerts(new.id);
  return null;
exception when query_canceled or others then
  raise warning 'alerts failed: %', sqlerrm;   -- a problem with alerts must never stop someone posting
  return null;
end $$;
drop trigger if exists posts_alerts on public.posts;
create trigger posts_alerts after insert on public.posts for each row when (new.kind = 'ask') execute function public.alert_on_post();

create or replace function public.my_alerts() returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); pr public.alert_prefs;
begin
  if me is null then raise exception 'not_allowed'; end if;
  perform private.purge_m11();
  select * into pr from public.alert_prefs where user_id = me;
  return jsonb_build_object(
    'areas', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'label', label, 'lat', lat, 'lng', lng, 'radius_m', radius_m) order by created_at)
                         from public.alert_areas where user_id = me), '[]'::jsonb),
    'email', coalesce(pr.email, true), 'sms', coalesce(pr.sms, false),
    'phone', case when pr.phone is not null then '•••• ' || right(pr.phone, 3) end,
    'pending', pr.pending_phone is not null and pr.code_expires > now(),
    'email_ready', private.channel_ready('email'), 'sms_ready', private.channel_ready('sms'),
    'can_text', exists (select 1 from public.profiles where id = me and (invited or is_moderator)),
    'recent', coalesce((select jsonb_agg(x order by x.created_at desc) from (
        select a.id, a.post_id, a.label, a.distance_m, a.seen, a.created_at, p.category, p.title, p.lat, p.lng, p.happened_at
          from public.alerts a join public.posts p on p.id = a.post_id
         where a.user_id = me and p.status = 'open' and p.expires_at > now() and not public.blocked_with(p.author)
         order by a.created_at desc limit 30) x), '[]'::jsonb));
end $$;

create or replace function public.alerts_seen() returns void
language sql security definer set search_path = public as $$
  update public.alerts set seen = true where user_id = auth.uid() and not seen
$$;

create or replace function public.save_area(area uuid, label text, lat double precision, lng double precision, radius_m integer) returns uuid
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); name text := trim(coalesce(label, '')); out_id uuid;
begin
  if me is null or not public.is_active_user() then raise exception 'not_allowed'; end if;
  if not exists (select 1 from public.profiles where id = me and terms_version = public.terms_version()) then raise exception 'terms_needed'; end if;
  if not private.is_in(me) then raise exception 'invite_needed'; end if;
  if not public.is_moderator() and not private.in_pilot(lat, lng) then raise exception 'outside_pilot'; end if;
  -- a name is only for its owner, but it is put in their messages, so no links or addresses
  if name !~ '^[[:alnum:] .,''()&-]{1,24}$' or name ~* '(https?|www\.|\.(com|co|uk|net|org))' then raise exception 'area_name'; end if;
  perform pg_advisory_xact_lock(hashtext(me::text || 'area'));
  if area is null then
    if (select count(*) from public.alert_areas a where a.user_id = me) >= 3 then raise exception 'area_limit'; end if;
    insert into public.alert_areas (user_id, label, lat, lng, radius_m)
      values (me, name, round(lat::numeric, 3), round(lng::numeric, 3), radius_m) returning id into out_id;
  else
    update public.alert_areas a set label = name, lat = round(save_area.lat::numeric, 3), lng = round(save_area.lng::numeric, 3), radius_m = save_area.radius_m
     where a.id = area and a.user_id = me returning a.id into out_id;
    if out_id is null then raise exception 'not_allowed'; end if;
  end if;
  insert into public.alert_prefs (user_id) values (me) on conflict do nothing;
  return out_id;
end $$;

create or replace function public.delete_area(area uuid) returns void
language sql security definer set search_path = public as $$
  delete from public.alert_areas where id = area and user_id = auth.uid()
$$;

create or replace function public.set_alert_channels(by_email boolean, by_sms boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not_allowed'; end if;
  insert into public.alert_prefs (user_id) values (auth.uid()) on conflict do nothing;
  update public.alert_prefs set email = coalesce(by_email, email), sms = coalesce(by_sms, sms) and phone is not null where user_id = auth.uid();
end $$;

-- ---------- confirming a mobile number ----------
-- UK mobiles only, and few attempts: otherwise someone could have us send paid texts all day
create or replace function public.request_phone_code(phone text) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); num text := regexp_replace(coalesce(phone, ''), '[^0-9+]', '', 'g'); code text; h text;
begin
  if me is null or not public.is_active_user() then raise exception 'not_allowed'; end if;
  -- texts are for invited members even when the pilot is open, so throwaway accounts cannot spend them
  if not exists (select 1 from public.profiles where id = me and (invited or is_moderator)) then raise exception 'invite_needed'; end if;
  if num ~ '^07' then num := '+44' || substr(num, 2); elsif num ~ '^447' then num := '+' || num; end if;
  if num !~ '^\+447[1-57-9][0-9]{8}$' then raise exception 'phone_number'; end if;
  if not private.channel_ready('sms') then raise exception 'sms_off'; end if;
  perform pg_advisory_xact_lock(hashtext(me::text || 'code'));
  h := encode(sha256(convert_to(num, 'UTF8')), 'hex');
  perform pg_advisory_xact_lock(hashtext('code ' || h));   -- one at a time for each number, whoever asks
  perform pg_advisory_xact_lock(hashtext('all codes'));
  if (select count(*) from public.outbound o where o.kind = 'code' and o.at > now() - interval '1 day')
     >= (select code_daily_cap from public.app_settings) then raise exception 'sms_failed'; end if;
  if (select count(*) from public.rate_events e where e.user_id = me and e.kind = 'code' and e.at > now() - interval '1 day') >= 3
     or (select count(*) from public.outbound o where o.channel = 'sms' and o.kind = 'code' and o.target = h and o.at > now() - interval '1 day') >= 3 then
    raise exception 'rate_limited';
  end if;
  insert into public.rate_events (user_id, kind) values (me, 'code');
  code := lpad(((('x' || substr(encode(sha256(convert_to(gen_random_uuid()::text, 'UTF8')), 'hex'), 1, 8))::bit(32)::bigint) % 1000000)::text, 6, '0');
  insert into public.alert_prefs (user_id) values (me) on conflict do nothing;
  update public.alert_prefs p set pending_phone = num, code_hash = encode(sha256(convert_to(me::text || code, 'UTF8')), 'hex'),
    code_expires = now() + interval '10 minutes', code_tries = 0 where p.user_id = me;
  if not private.send('sms', 'code', me, num, null, 'SNITCH code: ' || code || '. It lasts 10 minutes. If you did not ask for it, ignore this.') then
    raise exception 'sms_failed';
  end if;
end $$;

-- false for a wrong or old code (so that the try is counted)
create or replace function public.confirm_phone_code(code text) returns boolean
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); p public.alert_prefs;
begin
  if me is null then raise exception 'not_allowed'; end if;
  select * into p from public.alert_prefs where user_id = me for update;
  if p.pending_phone is null or p.code_expires < now() or p.code_tries >= 5 then return false; end if;
  if p.code_hash <> encode(sha256(convert_to(me::text || trim(coalesce(code, '')), 'UTF8')), 'hex') then
    update public.alert_prefs set code_tries = code_tries + 1 where user_id = me;
    return false;
  end if;
  update public.alert_prefs set phone = null, sms = false where phone = p.pending_phone and user_id <> me;   -- numbers change hands
  update public.alert_prefs set phone = pending_phone, sms = true, pending_phone = null, code_hash = null, code_expires = null where user_id = me;
  return true;
end $$;

create or replace function public.remove_phone() returns void
language sql security definer set search_path = public as $$
  update public.alert_prefs set phone = null, pending_phone = null, code_hash = null, code_expires = null, sms = false where user_id = auth.uid()
$$;

-- the "stop these emails" link works without signing in
create or replace function public.stop_alerts(token uuid) returns void
language sql security definer set search_path = public as $$
  with stopped as (update public.alert_prefs set email = false, sms = false where stop_token = token returning user_id)
  delete from public.push_subs where user_id in (select user_id from stopped)
$$;

-- for "download my data"
create or replace function public.my_alert_data() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'areas', coalesce((select jsonb_agg(jsonb_build_object('name', label, 'lat', lat, 'lng', lng, 'radius_m', radius_m, 'created_at', created_at)) from public.alert_areas where user_id = auth.uid()), '[]'::jsonb),
    'settings', (select jsonb_build_object('email', email, 'texts', sms, 'phone', phone, 'unconfirmed_phone', pending_phone) from public.alert_prefs where user_id = auth.uid()),
    'alerts', coalesce((select jsonb_agg(jsonb_build_object('post_id', post_id, 'area', label, 'emailed', emailed, 'texted', texted, 'at', created_at)) from public.alerts where user_id = auth.uid()), '[]'::jsonb),
    'feedback', coalesce((select jsonb_agg(jsonb_build_object('body', body, 'at', created_at)) from public.feedback where user_id = auth.uid()), '[]'::jsonb),
    'notification_devices', coalesce((select jsonb_agg(jsonb_build_object('address', endpoint, 'since', created_at)) from public.push_subs where user_id = auth.uid()), '[]'::jsonb),
    'invited', (select invited from public.profiles where id = auth.uid()))
$$;

-- ---------- pilot figures ----------
-- one line per post with no member in it, so the figures survive posts being deleted
create table if not exists public.post_stats (
  post_id uuid primary key,
  kind text not null,
  created_at timestamptz not null,
  first_reply_at timestamptz,
  removed boolean not null default false
);
alter table public.post_stats enable row level security;
revoke all on public.post_stats from anon, authenticated;
insert into public.post_stats (post_id, kind, created_at, first_reply_at, removed)
  select p.id, p.kind, p.created_at, (select min(r.created_at) from public.replies r where r.post_id = p.id), p.status = 'removed' from public.posts p
  on conflict do nothing;

create or replace function public.count_post() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_table_name = 'replies' then
    update public.post_stats set first_reply_at = coalesce(first_reply_at, new.created_at) where post_id = new.post_id;
  elsif tg_op = 'INSERT' then
    insert into public.post_stats (post_id, kind, created_at) values (new.id, new.kind, new.created_at) on conflict do nothing;
  else
    update public.post_stats set removed = new.status = 'removed' where post_id = new.id;
  end if;
  return null;
end $$;
drop trigger if exists posts_count on public.posts;
create trigger posts_count after insert or update of status on public.posts for each row execute function public.count_post();
drop trigger if exists replies_count on public.replies;
create trigger replies_count after insert on public.replies for each row execute function public.count_post();

create or replace function public.mod_pilot() returns jsonb
language plpgsql security definer set search_path = public as $$
declare s public.app_settings;
begin
  if not public.is_moderator() then raise exception 'not_moderator'; end if;
  perform private.purge_m11();
  select * into s from public.app_settings;
  return jsonb_build_object(
    'invite_required', s.invite_required, 'area_name', s.pilot_name, 'lat', s.pilot_lat, 'lng', s.pilot_lng, 'radius_m', s.pilot_radius_m,
    'email_ready', private.channel_ready('email'), 'sms_ready', private.channel_ready('sms'),
    'invites', coalesce((select jsonb_agg(jsonb_build_object('code', code, 'note', note, 'uses', uses, 'max_uses', max_uses) order by created_at desc)
                           from public.invites where not revoked), '[]'::jsonb),
    -- requests old enough to have had their 48 hours
    'requests', (select count(*) from public.post_stats where kind = 'ask' and not removed and created_at <= now() - interval '48 hours'),
    'matched', (select count(*) from public.post_stats where kind = 'ask' and not removed and created_at <= now() - interval '48 hours'
                  and first_reply_at <= created_at + interval '48 hours'),
    'median_minutes', (select round((percentile_cont(0.5) within group (order by extract(epoch from first_reply_at - created_at) / 60))::numeric)
                         from public.post_stats where kind = 'ask' and not removed and first_reply_at is not null),
    'members', (select count(*) from public.profiles where not banned),
    'invited', (select count(*) from public.profiles where invited),
    'watching', (select count(distinct user_id) from public.alert_areas),
    'alerts', (select count(*) from public.alerts where created_at > now() - interval '7 days'),
    'emails_today', (select count(*) from public.outbound where channel = 'email' and at > now() - interval '1 day'),
    'texts_today', (select count(*) from public.outbound where channel = 'sms' and at > now() - interval '1 day'),
    'safety_reports', (select count(*) from public.reports where status = 'open'));
end $$;

create or replace function public.mod_set_pilot(invite_required boolean, area_name text, lat double precision, lng double precision, radius_m integer) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_moderator() then raise exception 'not_moderator'; end if;
  if (lat is null) <> (lng is null) or (lat is null) <> (radius_m is null) then raise exception 'area_incomplete'; end if;
  update public.app_settings s set invite_required = coalesce(mod_set_pilot.invite_required, s.invite_required),
    pilot_name = left(area_name, 40), pilot_lat = lat, pilot_lng = lng, pilot_radius_m = radius_m where s.only_row;
end $$;

create or replace function public.mod_create_invite(uses integer, note text) returns text
language plpgsql security definer set search_path = public as $$
declare letters constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; bytes bytea; out_code text := ''; i integer;
begin
  if not public.is_moderator() then raise exception 'not_moderator'; end if;
  bytes := sha256(convert_to(gen_random_uuid()::text || gen_random_uuid()::text, 'UTF8'));
  for i in 0..7 loop out_code := out_code || substr(letters, 1 + get_byte(bytes, i) % 32, 1); end loop;
  insert into public.invites (code, max_uses, note, created_by) values (out_code, coalesce(uses, 1), left(note, 60), auth.uid());
  return out_code;
end $$;

create or replace function public.mod_revoke_invite(code text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_moderator() then raise exception 'not_moderator'; end if;
  update public.invites i set revoked = true where i.code = mod_revoke_invite.code;
end $$;

-- ---------- feedback and support ----------
create or replace function public.send_feedback(body text) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); words text := trim(coalesce(body, '')); owner text := private.secret('feedback_to');
begin
  if me is null then raise exception 'not_allowed'; end if;     -- banned members may still write to support
  if char_length(words) not between 3 and 1000 then raise exception 'feedback_length'; end if;
  perform pg_advisory_xact_lock(hashtext(me::text || 'feedback'));
  if (select count(*) from public.rate_events e where e.user_id = me and e.kind = 'feedback' and e.at > now() - interval '1 day') >= 5 then
    raise exception 'rate_limited';
  end if;
  insert into public.rate_events (user_id, kind) values (me, 'feedback');
  insert into public.feedback (user_id, body) values (me, words);
  -- a nudge to the owner, without what was written
  if owner is not null and (select count(*) from public.outbound o where o.kind = 'note' and o.at > now() - interval '1 hour') = 0 then
    perform private.send('email', 'note', null, owner, 'SNITCH: new feedback', 'There is new feedback under Account > Moderation.',
      '<p>There is new feedback under Account &gt; Moderation.</p>');
  end if;
end $$;

create or replace function public.mod_feedback() returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_moderator() then raise exception 'not_moderator'; end if;
  perform private.purge_m11();
  return coalesce((select jsonb_agg(x order by x.created_at) from (
      select f.id, f.body, f.created_at, left(f.user_id::text, 4) as member, u.email as reply_to
        from public.feedback f left join auth.users u on u.id = f.user_id where not f.done order by f.created_at limit 50) x), '[]'::jsonb);
end $$;

create or replace function public.mod_feedback_done(item uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_moderator() then raise exception 'not_moderator'; end if;
  update public.feedback set done = true where id = item;
end $$;

-- ---------- old data ----------
-- what the privacy notice promises. Runs when anyone posts or opens the screens that hold it, and daily if pg_cron is on
create or replace function private.purge_m11() returns void
language sql security definer set search_path = public as $$
  delete from public.alerts where created_at < now() - interval '30 days';
  delete from public.feedback where created_at < now() - interval '12 months';
  delete from public.post_stats where created_at < now() - interval '24 months';
  delete from public.outbound where at < now() - interval '2 days';
  delete from public.push_queue where created_at < now() - interval '1 day';
  update public.alert_prefs set pending_phone = null, code_hash = null, code_expires = null where code_expires < now();
$$;
revoke execute on function private.purge_m11() from public, anon, authenticated;
create or replace function public.purge_alerts() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform private.purge_m11();
  return null;
exception when others then
  raise warning 'clean-up failed: %', sqlerrm;   -- never stops someone posting
  return null;
end $$;
drop trigger if exists posts_purge_alerts on public.posts;
create trigger posts_purge_alerts after insert on public.posts for each statement execute function public.purge_alerts();
do $$ begin
  create extension if not exists pg_cron;
  perform cron.schedule('snitch-purge', '17 3 * * *', 'select private.purge_m11()');
exception when others then raise notice 'pg_cron not available: old data is removed when the app is used';
end $$;

-- ---------- requests for things that have not happened yet ----------
-- Replaces the check from m10.sql (so run this file again if m10.sql is ever re-run). "I want footage" and free posts
-- can be up to 90 days ahead; footage someone already has cannot. A future post stays up until a week after its date.
create or replace function public.sane_post_time() returns trigger language plpgsql as $$
begin
  if new.happened_at < now() - interval '5 years'
     or new.happened_at > now() + (case when new.kind = 'sale' then interval '1 day' else interval '91 days' end) then
    raise exception 'post_time';
  end if;
  if new.happened_at > now() + interval '1 day' and new.category in ('bike_theft', 'hit_and_run', 'car_damage') then
    raise exception 'future_crime';
  end if;
  new.expires_at := greatest(new.expires_at, new.happened_at + interval '7 days');
  return new;
end $$;

-- so the setup screens can say truthfully whether emails and texts will arrive, before anyone has signed in
create or replace function public.alert_channels() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('email', private.channel_ready('email'), 'sms', private.channel_ready('sms'))
$$;
revoke execute on function public.alert_channels() from public;
grant execute on function public.alert_channels() to anon, authenticated;

-- ---------- who may call what ----------
do $$
declare f text;
begin
  foreach f in array array['redeem_invite(text)', 'pilot_info()', 'my_alerts()', 'alerts_seen()',
    'save_area(uuid, text, double precision, double precision, integer)', 'delete_area(uuid)', 'set_alert_channels(boolean, boolean)',
    'request_phone_code(text)', 'confirm_phone_code(text)', 'remove_phone()', 'my_alert_data()', 'mod_pilot()',
    'mod_set_pilot(boolean, text, double precision, double precision, integer)', 'mod_create_invite(integer, text)', 'mod_revoke_invite(text)',
    'send_feedback(text)', 'mod_feedback()', 'mod_feedback_done(uuid)', 'save_push(text, text, text)', 'delete_push(text)'] loop
    execute 'revoke execute on function public.' || f || ' from public, anon';
    execute 'grant execute on function public.' || f || ' to authenticated';
  end loop;
end $$;
revoke execute on function public.stop_alerts(uuid) from public;
grant execute on function public.stop_alerts(uuid) to anon, authenticated;
