-- M7: live streams. Run once in the Supabase SQL editor, after m6.sql. Safe to run again.
-- Video is never stored or sent here: it goes from the streamer's device to each viewer. This file only decides
-- who may go live, who may watch, and lets the streamer or a moderator end it.
-- If you ever run m6.sql again, run this again afterwards (it updates the moderation functions).

-- ---------- limits (change here, then run again) ----------
create or replace function public.stream_limits() returns jsonb language sql immutable as $$
  select jsonb_build_object('viewers', 5, 'minutes', 10, 'per_day', 5, 'delay_seconds', 8)
$$;

-- ---------- who may go live ----------
alter table public.profiles add column if not exists can_stream boolean not null default false;   -- not readable by other people
create table if not exists public.stream_requests (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  note text check (char_length(note) <= 300),
  created_at timestamptz not null default now()
);

-- ---------- streams and who is watching ----------
create table if not exists public.streams (
  id uuid primary key default gen_random_uuid(),
  host uuid not null references public.profiles(id) on delete cascade,
  title text not null check (char_length(title) between 3 and 60),
  lat double precision not null check (lat between 49.5 and 61.5),
  lng double precision not null check (lng between -9 and 2.5),
  started_at timestamptz not null default now(),
  ends_at timestamptz not null,
  last_seen timestamptz not null default now(),   -- the streamer's app checks in every few seconds
  status text not null default 'live' check (status in ('live', 'ended')),
  ended_by text check (ended_by in ('host', 'moderator', 'time', 'lost'))
);
create table if not exists public.stream_viewers (
  stream_id uuid not null references public.streams(id) on delete cascade,
  viewer uuid not null references public.profiles(id) on delete cascade,
  ticket uuid not null default gen_random_uuid(),   -- names the private line between this viewer and the streamer
  last_seen timestamptz not null default now(),
  kicked boolean not null default false,
  primary key (stream_id, viewer)
);
-- no direct access at all: everything goes through the functions below
alter table public.streams        enable row level security;
alter table public.stream_viewers enable row level security;
alter table public.stream_requests enable row level security;
revoke all on public.streams, public.stream_viewers, public.stream_requests from anon, authenticated;

-- streams that have run out of time, or whose streamer has gone quiet, are closed whenever anyone looks.
-- Ended ones are deleted after 30 days unless a report still points at them.
create or replace function public.tidy_streams() returns void
language sql security definer set search_path = public as $$
  update public.streams set status = 'ended', ended_by = case when ends_at <= now() then 'time' else 'lost' end
   where status = 'live' and (ends_at <= now() or last_seen < now() - interval '30 seconds');
  delete from public.streams where status = 'ended' and started_at < now() - interval '30 days';
$$;

create or replace function public.stream_status() returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform public.tidy_streams();
  return public.stream_limits() || jsonb_build_object(
    'approved', coalesce((select (can_stream or is_moderator) and not banned from public.profiles where id = auth.uid()), false),
    'requested', exists (select 1 from public.stream_requests where user_id = auth.uid()),
    'live', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'host', s.host, 'title', s.title, 'lat', s.lat, 'lng', s.lng,
                        'started_at', s.started_at, 'ends_at', s.ends_at, 'mine', s.host = auth.uid()) order by s.started_at desc)
                       from public.streams s
                      where s.status = 'live' and public.is_active_user() and not public.blocked_with(s.host)), '[]'::jsonb));
end $$;

create or replace function public.ask_to_stream(note text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_active_user() then raise exception 'not_allowed'; end if;
  insert into public.stream_requests (user_id, note) values (auth.uid(), nullif(trim(note), '')) on conflict do nothing;
end $$;

create or replace function public.go_live(title text, lat double precision, lng double precision) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s public.streams; lim jsonb := public.stream_limits(); t text := trim(title);
begin
  if not public.is_active_user() or not exists (select 1 from public.profiles where id = auth.uid() and (can_stream or is_moderator)) then
    raise exception 'not_approved'; end if;
  if public.identifying(t) is not null then raise exception 'stream_identifies'; end if;
  perform public.tidy_streams();
  update public.streams x set status = 'ended', ended_by = 'host' where x.host = auth.uid() and x.status = 'live';
  delete from public.rate_events where at < now() - interval '2 days';
  if (select count(*) from public.rate_events where user_id = auth.uid() and kind = 'stream' and at > now() - interval '1 day')
     >= (lim->>'per_day')::int then raise exception 'rate_limited'; end if;
  insert into public.rate_events (user_id, kind) values (auth.uid(), 'stream');
  insert into public.streams (host, title, lat, lng, ends_at)
  values (auth.uid(), t, round(lat::numeric, 3), round(lng::numeric, 3), now() + make_interval(mins => (lim->>'minutes')::int))
  returning * into s;
  return lim || jsonb_build_object('id', s.id, 'ends_at', s.ends_at);
end $$;

create or replace function public.join_stream(stream uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s public.streams; v public.stream_viewers;
begin
  if not public.is_active_user() then raise exception 'not_allowed'; end if;
  perform public.tidy_streams();
  select * into s from public.streams x where x.id = stream and x.status = 'live' for update;   -- one join at a time, so the cap holds
  if s.id is null or public.blocked_with(s.host) then raise exception 'stream_over'; end if;
  if s.host = auth.uid() then raise exception 'stream_own'; end if;
  select * into v from public.stream_viewers x where x.stream_id = s.id and x.viewer = auth.uid();
  if v.kicked then raise exception 'stream_kicked'; end if;
  -- moderators do not take up a place
  if not public.is_moderator() and (select count(*) from public.stream_viewers x join public.profiles p on p.id = x.viewer
       where x.stream_id = s.id and x.viewer <> auth.uid() and not x.kicked and not p.is_moderator
         and x.last_seen > now() - interval '15 seconds') >= (public.stream_limits()->>'viewers')::int then
    raise exception 'stream_full'; end if;
  insert into public.stream_viewers (stream_id, viewer) values (s.id, auth.uid())
    on conflict (stream_id, viewer) do update set ticket = gen_random_uuid(), last_seen = now()
    returning * into v;
  return jsonb_build_object('ticket', v.ticket, 'host', s.host, 'title', s.title, 'ends_at', s.ends_at);
end $$;

-- called every few seconds by the streamer and by each viewer: this is how ending, kicking and blocking take effect
create or replace function public.stream_beat(stream uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s public.streams; v public.stream_viewers;
begin
  perform public.tidy_streams();
  select * into s from public.streams x where x.id = stream;
  if s.id is null then return jsonb_build_object('state', 'ended'); end if;

  if s.host = auth.uid() then
    if s.status <> 'live' or not public.is_active_user() then return jsonb_build_object('state', 'ended', 'by', s.ended_by); end if;
    update public.streams set last_seen = now() where id = s.id;
    return jsonb_build_object('state', 'live', 'ends_at', s.ends_at, 'viewers', coalesce((
      select jsonb_agg(jsonb_build_object('viewer', x.viewer, 'ticket', x.ticket, 'moderator', p.is_moderator))
        from public.stream_viewers x join public.profiles p on p.id = x.viewer
       where x.stream_id = s.id and not x.kicked and not p.banned and x.last_seen > now() - interval '15 seconds'
         and not public.blocked_with(x.viewer)), '[]'::jsonb));
  end if;

  select * into v from public.stream_viewers x where x.stream_id = s.id and x.viewer = auth.uid();
  if v.viewer is null then return jsonb_build_object('state', 'ended'); end if;
  if v.kicked then return jsonb_build_object('state', 'kicked'); end if;
  if s.status <> 'live' or not public.is_active_user() or public.blocked_with(s.host) then
    return jsonb_build_object('state', 'ended', 'by', s.ended_by); end if;
  update public.stream_viewers x set last_seen = now() where x.stream_id = s.id and x.viewer = auth.uid();
  return jsonb_build_object('state', 'live');
end $$;

create or replace function public.leave_stream(stream uuid) returns void
language sql security definer set search_path = public as $$
  update public.stream_viewers set last_seen = now() - interval '1 hour' where stream_id = stream and viewer = auth.uid();
$$;

create or replace function public.end_stream(stream uuid) returns void
language plpgsql security definer set search_path = public as $$
declare s public.streams;
begin
  select * into s from public.streams x where x.id = stream;
  if s.id is null then raise exception 'stream_over'; end if;
  if s.host <> auth.uid() and not public.is_moderator() then raise exception 'not_allowed'; end if;
  if s.status = 'live' then
    update public.streams set status = 'ended', ended_by = case when s.host = auth.uid() then 'host' else 'moderator' end where id = s.id;
    if s.host <> auth.uid() then
      insert into public.mod_log (moderator, action, target_user, note) values (auth.uid(), 'ended stream', s.host, s.title); end if;
  end if;
end $$;

create or replace function public.kick_viewer(stream uuid, who uuid) returns void
language plpgsql security definer set search_path = public as $$
declare s public.streams;
begin
  select * into s from public.streams x where x.id = stream;
  if s.id is null then raise exception 'stream_over'; end if;
  if s.host <> auth.uid() and not public.is_moderator() then raise exception 'not_allowed'; end if;
  update public.stream_viewers x set kicked = true where x.stream_id = s.id and x.viewer = who;
  if s.host <> auth.uid() then
    insert into public.mod_log (moderator, action, target_user, note) values (auth.uid(), 'removed viewer', who, s.title); end if;
end $$;

-- a banned person's stream stops, and they lose the approval
create or replace function public.stop_banned_streams() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.banned and not old.banned then
    update public.streams set status = 'ended', ended_by = 'moderator' where host = new.id and status = 'live';
    new.can_stream := false;
  end if;
  return new;
end $$;
drop trigger if exists profiles_stop_streams on public.profiles;
create trigger profiles_stop_streams before update of banned on public.profiles for each row execute function public.stop_banned_streams();

-- ---------- moderators ----------
create or replace function public.mod_streams() returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_moderator() then raise exception 'not_moderator'; end if;
  perform public.tidy_streams();
  return jsonb_build_object(
    'live', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'host', host, 'title', title, 'started_at', started_at) order by started_at)
                        from public.streams where status = 'live'), '[]'::jsonb),
    'requests', coalesce((select jsonb_agg(jsonb_build_object('user_id', user_id, 'note', note, 'at', created_at) order by created_at)
                            from public.stream_requests), '[]'::jsonb),
    'approved', coalesce((select jsonb_agg(id) from public.profiles where can_stream), '[]'::jsonb));
end $$;

create or replace function public.mod_streamer(target uuid, allowed boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_moderator() then raise exception 'not_moderator'; end if;
  update public.profiles set can_stream = allowed where id = target and not (allowed and banned);
  delete from public.stream_requests where user_id = target;
  if not allowed then update public.streams set status = 'ended', ended_by = 'moderator' where host = target and status = 'live'; end if;
  insert into public.mod_log (moderator, action, target_user) values (auth.uid(), case when allowed then 'allowed streaming' else 'refused streaming' end, target);
end $$;

-- ---------- reports can be about a stream ----------
alter table public.reports add column if not exists stream_id uuid references public.streams(id) on delete set null;

create or replace function public.prepare_report() returns trigger
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  if new.auto then return new; end if;
  new.status := 'open';
  if new.stream_id is not null then
    new.post_id := null; new.reply_id := null; new.offer_id := null;
    select s.host, s.title into r from public.streams s where s.id = new.stream_id;
    if r is null then raise exception 'report_not_found'; end if;
    new.reported_user := r.host;
    new.snapshot := r.title;
  elsif new.offer_id is not null or new.reply_id is not null then
    if new.offer_id is not null then
      select o.reply_id into new.reply_id from public.footage_offers o where o.id = new.offer_id;
      if new.reply_id is null then raise exception 'report_not_found'; end if;
    end if;
    select rp.sender, rp.owner, rp.post_id, rp.message into r from public.replies rp where rp.id = new.reply_id;
    if r is null or auth.uid() not in (r.sender, r.owner) then raise exception 'report_not_found'; end if;
    new.post_id := r.post_id;
    new.reported_user := case when auth.uid() = r.sender then r.owner else r.sender end;
    new.snapshot := r.message;
  else
    select p.author, p.title into r from public.posts p where p.id = new.post_id;
    if r is null then raise exception 'report_not_found'; end if;
    new.reported_user := r.author;
    new.snapshot := r.title;
  end if;
  if new.reported_user = auth.uid() then raise exception 'report_own'; end if;
  if exists (select 1 from public.reports x where x.reporter = auth.uid() and x.status = 'open'
             and x.post_id is not distinct from new.post_id and x.reply_id is not distinct from new.reply_id
             and x.offer_id is not distinct from new.offer_id and x.stream_id is not distinct from new.stream_id) then raise exception 'report_exists'; end if;
  return new;
end $$;
grant insert (stream_id) on public.reports to authenticated;

create or replace function public.mod_queue() returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_moderator() then raise exception 'not_moderator'; end if;
  delete from public.reports where created_at < now() - interval '12 months';   -- the privacy notice promises this
  return jsonb_build_object(
    'reports', coalesce((select jsonb_agg(x order by x.created_at) from (
        select r.id, r.reason, r.details, r.auto, r.created_at, r.snapshot, r.post_id, r.reply_id, r.offer_id, r.stream_id, r.reported_user,
               coalesce(pr.banned, false) as banned,
               (select count(*) from public.warnings w where w.user_id = r.reported_user) as warnings,
               -- a conversation is only shown when someone in it reported it
               case when r.reply_id is not null and not r.auto then
                 coalesce((select jsonb_agg(jsonb_build_object('reported', m.sender = r.reported_user, 'body', m.body, 'at', m.created_at) order by m.created_at)
                             from public.messages m where m.reply_id = r.reply_id), '[]'::jsonb)
               end as chat
          from public.reports r left join public.profiles pr on pr.id = r.reported_user
         where r.status = 'open' order by r.created_at limit 50) x), '[]'::jsonb),
    'appeals', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'user_id', a.user_id, 'body', a.body, 'at', a.created_at) order by a.created_at)
                           from public.appeals a where a.status = 'open'), '[]'::jsonb),
    'banned', coalesce((select jsonb_agg(id) from public.profiles where banned), '[]'::jsonb),
    'log', coalesce((select jsonb_agg(l order by l.id desc) from (
        select id, action, target_user, note, created_at from public.mod_log order by id desc limit 30) l), '[]'::jsonb));
end $$;

create or replace function public.mod_act(report uuid, action text, note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare r public.reports; who uuid;
begin
  if not public.is_moderator() then raise exception 'not_moderator'; end if;
  if action not in ('dismiss', 'warn', 'remove', 'ban') then raise exception 'unknown_action'; end if;
  select * into r from public.reports x where x.id = report;
  if r.id is null then raise exception 'report_not_found'; end if;
  who := r.reported_user;
  if action in ('warn', 'ban') and who is null then raise exception 'report_not_found'; end if;
  if action = 'ban' and exists (select 1 from public.profiles where id = who and is_moderator) then raise exception 'cannot_ban_moderator'; end if;

  if action = 'warn' then
    if coalesce(trim(note), '') = '' then raise exception 'note_needed'; end if;
    insert into public.warnings (user_id, note) values (who, trim(note));
  end if;
  if action in ('remove', 'ban') then
    if r.stream_id is not null then
      update public.streams set status = 'ended', ended_by = 'moderator' where id = r.stream_id and status = 'live';
    elsif r.reply_id is not null then
      update public.replies set status = 'removed' where id = r.reply_id;
      update public.footage_offers set status = 'cancelled' where reply_id = r.reply_id and status = 'open';
    elsif r.post_id is not null then
      update public.posts set status = 'removed' where id = r.post_id;
    end if;
  end if;
  if action = 'ban' then
    update public.profiles set banned = true where id = who;
    update public.posts set status = 'removed' where author = who and status <> 'removed';
    update public.footage_offers set status = 'cancelled' where status = 'open'
      and reply_id in (select id from public.replies where sender = who or owner = who);
    update public.replies set status = 'removed' where (sender = who or owner = who) and status in ('pending', 'accepted');
  end if;

  -- close this report, and any others about the same thing once it has been removed
  update public.reports x set status = case when action = 'dismiss' then 'dismissed' else 'actioned' end
   where x.id = r.id
      or (action in ('remove', 'ban') and x.status = 'open'
          and x.post_id is not distinct from r.post_id and x.reply_id is not distinct from r.reply_id
          and x.stream_id is not distinct from r.stream_id);
  insert into public.mod_log (moderator, action, target_user, post_id, report_id, note)
  values (auth.uid(), action, who, r.post_id, r.id, nullif(trim(note), ''));
end $$;

revoke execute on function public.tidy_streams() from public, anon, authenticated;
revoke execute on function public.stream_status(), public.ask_to_stream(text), public.go_live(text, double precision, double precision),
  public.join_stream(uuid), public.stream_beat(uuid), public.leave_stream(uuid), public.end_stream(uuid), public.kick_viewer(uuid, uuid),
  public.mod_streams(), public.mod_streamer(uuid, boolean) from public, anon;
grant execute on function public.stream_status(), public.ask_to_stream(text), public.go_live(text, double precision, double precision),
  public.join_stream(uuid), public.stream_beat(uuid), public.leave_stream(uuid), public.end_stream(uuid), public.kick_viewer(uuid, uuid),
  public.mod_streams(), public.mod_streamer(uuid, boolean) to authenticated;
