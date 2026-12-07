-- M10: data download, account deletion, retention and the fixes from the security review (reviews/M10.md).
-- Run once in the Supabase SQL editor, after m7.sql. Safe to run again.
-- It replaces some functions from earlier files: if you ever run m6.sql or m7.sql again, run this again afterwards.

-- ---------- permissions ----------
-- guests get nothing, whatever the project's defaults were
revoke all on all tables in schema public from anon;
-- before this, someone using the database directly could post with an expiry years away, or change fields the app never changes
revoke insert, update on public.posts from authenticated;
grant insert (author, kind, category, title, price_pence, lat, lng, happened_at, crime_ref) on public.posts to authenticated;
grant update (title, status) on public.posts to authenticated;
-- the app shows member codes, never display names, so nobody needs to set one
revoke update (display_name) on public.profiles from authenticated;

create or replace function public.sane_post_time() returns trigger language plpgsql as $$
begin
  if new.happened_at > now() + interval '1 day' or new.happened_at < now() - interval '5 years' then raise exception 'post_time'; end if;
  return new;
end $$;
drop trigger if exists posts_time on public.posts;
create trigger posts_time before insert on public.posts for each row execute function public.sane_post_time();

-- ---------- limits that cannot be raced or reset ----------
alter table public.rate_events add column if not exists fingerprint text;

create or replace function public.rate_limit() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return new; end if;
  perform pg_advisory_xact_lock(hashtext(auth.uid()::text || tg_argv[0]));   -- one at a time, so parallel requests are counted
  delete from public.rate_events where at < now() - interval '2 days';
  if (select count(*) from public.rate_events
       where user_id = auth.uid() and kind = tg_argv[0] and at > now() - tg_argv[2]::interval) >= tg_argv[1]::int then
    raise exception 'rate_limited';
  end if;
  insert into public.rate_events (user_id, kind) values (auth.uid(), tg_argv[0]);
  return new;
end $$;
-- changing a title again and again would refill the moderator's queue
drop trigger if exists posts_title_rate on public.posts;
create trigger posts_title_rate before update of title on public.posts for each row
  when (new.title is distinct from old.title) execute function public.rate_limit('title', '20', '1 day');

-- ---------- withdrawing a reply cancels any footage on offer in it ----------
create or replace function public.cancel_offers_on_close() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status <> 'accepted' then
    update public.footage_offers set status = 'cancelled' where reply_id = new.id and status = 'open';
  end if;
  return null;
end $$;
drop trigger if exists replies_cancel_offers on public.replies;
create trigger replies_cancel_offers after update of status on public.replies for each row execute function public.cancel_offers_on_close();

-- ---------- reports keep pointing at the right thing, even after it is deleted ----------
alter table public.reports add column if not exists target text check (target in ('post', 'reply', 'stream'));
alter table public.reports add column if not exists chat jsonb;                    -- copied if the conversation is deleted while the report is open
alter table public.reports add column if not exists reported_fingerprint text;     -- set only if the reported account deletes itself
update public.reports set target = case when stream_id is not null then 'stream' when reply_id is not null then 'reply' when post_id is not null then 'post' end
 where target is null;
-- Reports now outlive what they point at, including the person who made them. The links are checked at the end of
-- each change ("deferred"), because deleting an account touches the same report more than once.
do $$
declare l record;
begin
  for l in select * from (values ('reporter', 'profiles'), ('reported_user', 'profiles'), ('post_id', 'posts'),
                                 ('reply_id', 'replies'), ('offer_id', 'footage_offers'), ('stream_id', 'streams')) as x(col, ref) loop
    execute format('alter table public.reports drop constraint if exists reports_%s_fkey', l.col);
    execute format('alter table public.reports add constraint reports_%s_fkey foreign key (%I) references public.%I(id) on delete set null deferrable initially deferred', l.col, l.col, l.ref);
  end loop;
end $$;

create or replace function public.mark_report_target() returns trigger language plpgsql as $$
begin
  new.target := case when new.stream_id is not null then 'stream' when new.reply_id is not null then 'reply' else 'post' end;
  new.chat := null; new.reported_fingerprint := null;
  return new;
end $$;
drop trigger if exists reports_target on public.reports;   -- runs after reports_prepare (alphabetical order)
create trigger reports_target before insert on public.reports for each row execute function public.mark_report_target();

create or replace function public.keep_reported_chat(reply uuid) returns void
language sql security definer set search_path = public as $$
  update public.reports r set chat = coalesce((select jsonb_agg(jsonb_build_object('reported', m.sender = r.reported_user, 'body', m.body, 'at', m.created_at) order by m.created_at)
                                                 from public.messages m where m.reply_id = reply), '[]'::jsonb)
   where r.reply_id = reply and r.status = 'open' and not r.auto and r.chat is null;
$$;
revoke execute on function public.keep_reported_chat(uuid) from public, anon, authenticated;
create or replace function public.keep_chat_on_delete() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public.keep_reported_chat(old.id);
  return old;
end $$;
drop trigger if exists replies_keep_chat on public.replies;
create trigger replies_keep_chat before delete on public.replies for each row execute function public.keep_chat_on_delete();

-- ---------- a ban or a warning is not shaken off by deleting the account and signing up again ----------
-- only a one-way fingerprint of the email address is kept, and only for accounts with something outstanding
create table if not exists public.kept_emails (
  fingerprint text primary key,
  banned boolean not null default false,
  warnings jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);
alter table public.kept_emails enable row level security;
revoke all on public.kept_emails from anon, authenticated;

create or replace function public.email_fingerprint(email text) returns text language sql immutable as $$
  select encode(sha256(convert_to(lower(trim(email)), 'UTF8')), 'hex')
$$;
revoke execute on function public.email_fingerprint(text) from public, anon, authenticated;

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare k public.kept_emails; fp text := public.email_fingerprint(new.email);
begin
  select * into k from public.kept_emails x where x.fingerprint = fp;
  insert into public.profiles (id, banned) values (new.id, coalesce(k.banned, false)) on conflict do nothing;
  if fp is not null then
    update public.rate_events set user_id = new.id where fingerprint = fp;
    update public.reports set reported_user = new.id, reported_fingerprint = null where reported_fingerprint = fp;
    if k.fingerprint is not null then
      insert into public.warnings (user_id, note, created_at)
        select new.id, w->>'note', (w->>'at')::timestamptz from jsonb_array_elements(k.warnings) w;
      if not k.banned then delete from public.kept_emails where fingerprint = fp; end if;
    end if;
  end if;
  return new;
end $$;

-- lifting a ban also forgets the fingerprint
create or replace function public.forget_fingerprint() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.banned and not new.banned then
    delete from public.kept_emails k using auth.users u where u.id = new.id and k.fingerprint = public.email_fingerprint(u.email);
  end if;
  return null;
end $$;
drop trigger if exists profiles_forget_fingerprint on public.profiles;
create trigger profiles_forget_fingerprint after update of banned on public.profiles for each row execute function public.forget_fingerprint();

-- ---------- download everything about me ----------
create or replace function public.export_my_data() returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'not_allowed'; end if;
  perform pg_advisory_xact_lock(hashtext(me::text || 'export'));
  if (select count(*) from public.rate_events where user_id = me and kind = 'export' and at > now() - interval '1 day') >= 10 then raise exception 'rate_limited'; end if;
  insert into public.rate_events (user_id, kind) values (me, 'export');
  return jsonb_build_object(
    'made_at', now(),
    'account', (select jsonb_build_object('id', p.id, 'email', u.email, 'display_name', p.display_name, 'joined', p.created_at,
                  'banned', p.banned, 'moderator', p.is_moderator, 'approved_to_stream', p.can_stream)
                  from public.profiles p join auth.users u on u.id = p.id where p.id = me),
    'posts', coalesce((select jsonb_agg(to_jsonb(x) - 'author') from public.posts x where x.author = me), '[]'::jsonb),
    -- conversations as the app shows them: the other person is not named, and what you can no longer see is left out
    'conversations', coalesce((select jsonb_agg(jsonb_build_object(
          'post', (select title from public.posts where id = r.post_id), 'you_started_it', r.sender = me, 'status', r.status, 'at', r.created_at,
          'first_reply', case when r.sender = me or (r.status <> 'removed' and not public.blocked_with(r.sender)) then r.message end,
          'messages', coalesce((select jsonb_agg(jsonb_build_object('from_you', m.sender = me, 'text', m.body, 'at', m.created_at) order by m.created_at)
                                  from public.messages m where m.reply_id = r.id
                                   and (m.sender = me or (r.status <> 'removed' and not public.blocked_with(m.sender)))), '[]'::jsonb)))
        from public.replies r where r.sender = me or r.owner = me), '[]'::jsonb),
    'footage_offers_you_made', coalesce((select jsonb_agg(to_jsonb(x) - 'sender' - 'reply_id') from public.footage_offers x where x.sender = me), '[]'::jsonb),
    'blocked', coalesce((select jsonb_agg(blocked) from public.blocks where blocker = me), '[]'::jsonb),
    'muted', coalesce((select jsonb_agg(muted) from public.mutes where muter = me), '[]'::jsonb),
    'reports_you_made', coalesce((select jsonb_agg(jsonb_build_object('reason', reason, 'details', details, 'status', status, 'at', created_at))
                                    from public.reports where reporter = me), '[]'::jsonb),
    -- only reports that led to action: open ones would tip someone off. Who reported, and anything they wrote, is left out
    'reports_about_you', coalesce((select jsonb_agg(jsonb_build_object('reason', x.reason, 'at', x.created_at, 'automatic', x.auto,
          'your_words', case when x.target in ('post', 'stream')
                               or exists (select 1 from public.replies r where r.id = x.reply_id and r.sender = me) then x.snapshot end))
        from public.reports x where x.reported_user = me and x.status = 'actioned'), '[]'::jsonb),
    'warnings', coalesce((select jsonb_agg(jsonb_build_object('note', note, 'at', created_at)) from public.warnings where user_id = me), '[]'::jsonb),
    'appeals', coalesce((select jsonb_agg(jsonb_build_object('text', body, 'status', status, 'at', created_at)) from public.appeals where user_id = me), '[]'::jsonb),
    'streams_you_ran', coalesce((select jsonb_agg(to_jsonb(x) - 'host') from public.streams x where x.host = me), '[]'::jsonb),
    'streams_you_joined', coalesce((select jsonb_agg(jsonb_build_object('title', s.title, 'started', s.started_at, 'removed_from_it', v.kicked))
                                      from public.stream_viewers v join public.streams s on s.id = v.stream_id where v.viewer = me), '[]'::jsonb),
    'streaming_request', (select jsonb_build_object('note', note, 'at', created_at) from public.stream_requests where user_id = me));
end $$;

-- ---------- delete my account ----------
-- removes the sign-in, which takes the profile, posts, conversations, messages and offers with it
create or replace function public.delete_my_account(confirm text) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); fp text; r record;
begin
  if me is null then raise exception 'not_allowed'; end if;
  if confirm is distinct from 'DELETE' then raise exception 'confirm_needed'; end if;
  select public.email_fingerprint(u.email) into fp from auth.users u where u.id = me;
  -- copy any reported conversation before anything in it disappears
  for r in select id from public.replies where sender = me or owner = me loop
    perform public.keep_reported_chat(r.id);
  end loop;
  if fp is not null then
    update public.rate_events set fingerprint = fp where user_id = me;   -- limits carry over for the two days they are kept
    update public.reports set reported_fingerprint = fp where reported_user = me and status = 'open';
    insert into public.kept_emails (fingerprint, banned, warnings)
      select fp, p.banned, coalesce((select jsonb_agg(jsonb_build_object('note', w.note, 'at', w.created_at)) from public.warnings w where w.user_id = me), '[]'::jsonb)
        from public.profiles p where p.id = me
         and (p.banned or exists (select 1 from public.warnings w where w.user_id = me)
              or exists (select 1 from public.reports x where x.reported_fingerprint = fp))
      on conflict (fingerprint) do update set banned = excluded.banned, warnings = excluded.warnings, created_at = now();
  end if;
  delete from auth.users where id = me;
end $$;

revoke execute on function public.export_my_data(), public.delete_my_account(text) from public, anon;
grant execute on function public.export_my_data(), public.delete_my_account(text) to authenticated;

-- ---------- moderators ----------
create or replace function public.mod_queue() returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_moderator() then raise exception 'not_moderator'; end if;
  delete from public.reports where created_at < now() - interval '12 months';   -- the privacy notice promises this
  return jsonb_build_object(
    'reports', coalesce((select jsonb_agg(x order by x.created_at) from (
        select r.id, r.target, r.reason, r.details, r.auto, r.created_at, r.snapshot, r.post_id, r.reply_id, r.offer_id, r.stream_id, r.reported_user,
               r.reported_user is null as account_deleted,
               coalesce(pr.banned, false) as banned,
               (select count(*) from public.warnings w where w.user_id = r.reported_user) as warnings,
               -- a conversation is only shown when someone in it reported it
               case when r.target = 'reply' and not r.auto then
                 coalesce(r.chat, (select jsonb_agg(jsonb_build_object('reported', m.sender = r.reported_user, 'body', m.body, 'at', m.created_at) order by m.created_at)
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
  if action = 'warn' and who is null then raise exception 'report_not_found'; end if;
  if action = 'ban' and who is null and r.reported_fingerprint is null then raise exception 'report_not_found'; end if;
  if action = 'ban' and exists (select 1 from public.profiles where id = who and is_moderator) then raise exception 'cannot_ban_moderator'; end if;

  if action = 'warn' then
    if coalesce(trim(note), '') = '' then raise exception 'note_needed'; end if;
    insert into public.warnings (user_id, note) values (who, trim(note));
  end if;
  -- only ever the thing that was reported: a report about a deleted reply must not remove the post it was on
  if action in ('remove', 'ban') then
    if r.target = 'stream' then
      update public.streams set status = 'ended', ended_by = 'moderator' where id = r.stream_id and status = 'live';
    elsif r.target = 'reply' then
      update public.replies set status = 'removed' where id = r.reply_id;
      update public.footage_offers set status = 'cancelled' where reply_id = r.reply_id and status = 'open';
    elsif r.target = 'post' then
      update public.posts set status = 'removed' where id = r.post_id;
    end if;
  end if;
  if action = 'ban' and who is not null then
    update public.profiles set banned = true where id = who;
    update public.posts set status = 'removed' where author = who and status <> 'removed';
    update public.footage_offers set status = 'cancelled' where status = 'open'
      and reply_id in (select id from public.replies where sender = who or owner = who);
    update public.replies set status = 'removed' where (sender = who or owner = who) and status in ('pending', 'accepted');
  elsif action = 'ban' then
    -- they deleted the account: the ban waits for that email address
    insert into public.kept_emails (fingerprint, banned) values (r.reported_fingerprint, true)
      on conflict (fingerprint) do update set banned = true, created_at = now();
  end if;

  -- close this report, and any others about the same thing once it has been removed
  update public.reports x set status = case when action = 'dismiss' then 'dismissed' else 'actioned' end
   where x.id = r.id
      or (action in ('remove', 'ban') and x.status = 'open' and x.target = r.target
          and case r.target when 'stream' then x.stream_id = r.stream_id when 'reply' then x.reply_id = r.reply_id else x.post_id = r.post_id end);
  insert into public.mod_log (moderator, action, target_user, post_id, report_id, note)
  values (auth.uid(), action, who, r.post_id, r.id, nullif(trim(note), ''));
end $$;

-- ---------- live streams: a streamer cannot shut moderators out ----------
create or replace function public.tidy_streams() returns void
language sql security definer set search_path = public as $$
  update public.streams set status = 'ended', ended_by = case when ends_at <= now() then 'time' else 'lost' end
   where status = 'live' and (ends_at <= now() or last_seen < now() - interval '30 seconds');
  delete from public.streams s where s.status = 'ended' and s.started_at < now() - interval '30 days'
     and not exists (select 1 from public.reports r where r.stream_id = s.id);   -- reported ones last as long as the report
$$;

create or replace function public.go_live(title text, lat double precision, lng double precision) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s public.streams; lim jsonb := public.stream_limits(); t text := trim(title);
begin
  if not public.is_active_user() or not exists (select 1 from public.profiles where id = auth.uid() and (can_stream or is_moderator)) then
    raise exception 'not_approved'; end if;
  if public.identifying(t) is not null then raise exception 'stream_identifies'; end if;
  perform pg_advisory_xact_lock(hashtext(auth.uid()::text || 'stream'));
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
declare s public.streams; v public.stream_viewers; moderating boolean := public.is_moderator();
begin
  if not public.is_active_user() then raise exception 'not_allowed'; end if;
  perform public.tidy_streams();
  select * into s from public.streams x where x.id = stream and x.status = 'live' for update;   -- one join at a time, so the cap holds
  if s.id is null or (not moderating and public.blocked_with(s.host)) then raise exception 'stream_over'; end if;
  if s.host = auth.uid() then raise exception 'stream_own'; end if;
  select * into v from public.stream_viewers x where x.stream_id = s.id and x.viewer = auth.uid();
  if v.kicked and not moderating then raise exception 'stream_kicked'; end if;
  -- moderators do not take up a place
  if not moderating and (select count(*) from public.stream_viewers x join public.profiles p on p.id = x.viewer
       where x.stream_id = s.id and x.viewer <> auth.uid() and not x.kicked and not p.is_moderator
         and x.last_seen > now() - interval '15 seconds') >= (public.stream_limits()->>'viewers')::int then
    raise exception 'stream_full'; end if;
  insert into public.stream_viewers (stream_id, viewer) values (s.id, auth.uid())
    -- a removal made while this was running must stand
    on conflict (stream_id, viewer) do update set ticket = gen_random_uuid(), last_seen = now(), kicked = stream_viewers.kicked and not moderating
    returning * into v;
  return jsonb_build_object('ticket', v.ticket, 'host', s.host, 'title', s.title, 'ends_at', s.ends_at);
end $$;

create or replace function public.stream_beat(stream uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s public.streams; v public.stream_viewers; moderating boolean := public.is_moderator();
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
       where x.stream_id = s.id and not p.banned and x.last_seen > now() - interval '15 seconds'
         and (p.is_moderator or (not x.kicked and not public.blocked_with(x.viewer)))), '[]'::jsonb));
  end if;

  select * into v from public.stream_viewers x where x.stream_id = s.id and x.viewer = auth.uid();
  if v.viewer is null then return jsonb_build_object('state', 'ended'); end if;
  if v.kicked and not moderating then return jsonb_build_object('state', 'kicked'); end if;
  if s.status <> 'live' or not public.is_active_user() or (not moderating and public.blocked_with(s.host)) then
    return jsonb_build_object('state', 'ended', 'by', s.ended_by); end if;
  update public.stream_viewers x set last_seen = now() where x.stream_id = s.id and x.viewer = auth.uid();
  return jsonb_build_object('state', 'live');
end $$;

create or replace function public.kick_viewer(stream uuid, who uuid) returns void
language plpgsql security definer set search_path = public as $$
declare s public.streams;
begin
  select * into s from public.streams x where x.id = stream;
  if s.id is null then raise exception 'stream_over'; end if;
  if s.host <> auth.uid() and not public.is_moderator() then raise exception 'not_allowed'; end if;
  if exists (select 1 from public.profiles where id = who and is_moderator) then return; end if;   -- quietly, so this cannot be used to find out who moderates
  update public.stream_viewers x set kicked = true where x.stream_id = s.id and x.viewer = who;
  if s.host <> auth.uid() then
    insert into public.mod_log (moderator, action, target_user, note) values (auth.uid(), 'removed viewer', who, s.title); end if;
end $$;

-- ---------- retention: old things are cleared out whenever someone posts ----------
create or replace function public.purge_old() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  -- posts, with their conversations, a year after they expired
  delete from public.posts where expires_at < now() - interval '12 months';
  delete from public.reports where created_at < now() - interval '12 months';
  delete from public.mod_log where created_at < now() - interval '24 months';
  delete from public.warnings where created_at < now() - interval '24 months';
  delete from public.appeals where created_at < now() - interval '24 months';
  delete from public.kept_emails where created_at < now() - interval '24 months';
  return null;
end $$;
drop trigger if exists posts_purge on public.posts;
create trigger posts_purge after insert on public.posts for each statement execute function public.purge_old();
