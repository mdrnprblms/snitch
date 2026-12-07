-- M6: reports, moderation, automatic flags, rate limits and an audit log.
-- Run once in the Supabase SQL editor, after m5.sql. Safe to run again.
-- Then make yourself the moderator (use the email you sign in with):
--   update public.profiles set is_moderator = true where id = (select id from auth.users where email = 'YOUR EMAIL');

-- ---------- profiles: people can read names only, and change only their own name ----------
-- (before this, any signed-in person could see who was banned and who the moderators were)
drop policy if exists profiles_update_own on public.profiles;
drop policy if exists profiles_mod_ban on public.profiles;
revoke all on public.profiles from anon, authenticated;
grant select (id, display_name) on public.profiles to authenticated;
grant update (display_name) on public.profiles to authenticated;
create policy profiles_update_own on public.profiles for update using (auth.uid() = id) with check (auth.uid() = id);

-- ---------- moderators act only through the functions below, so everything is logged ----------
drop policy if exists posts_mod_update on public.posts;
drop policy if exists reports_mod_update on public.reports;

-- ---------- reports ----------
alter table public.reports alter column reporter drop not null;   -- automatic flags have no reporter
alter table public.reports add column if not exists reply_id uuid references public.replies(id) on delete set null;
alter table public.reports add column if not exists offer_id uuid references public.footage_offers(id) on delete set null;
alter table public.reports add column if not exists auto boolean not null default false;
alter table public.reports add column if not exists snapshot text;   -- the words reported, kept even if the author deletes them

-- who is being reported is worked out here, never taken from the page
create or replace function public.prepare_report() returns trigger
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  if new.auto then return new; end if;
  new.status := 'open';
  if new.offer_id is not null then
    select o.reply_id into new.reply_id from public.footage_offers o where o.id = new.offer_id;
    if new.reply_id is null then raise exception 'report_not_found'; end if;
  end if;
  if new.reply_id is not null then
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
             and x.offer_id is not distinct from new.offer_id) then raise exception 'report_exists'; end if;
  return new;
end $$;
drop trigger if exists reports_prepare on public.reports;
create trigger reports_prepare before insert on public.reports for each row execute function public.prepare_report();

revoke all on public.reports from anon, authenticated;
grant select on public.reports to authenticated;   -- row level security: moderators only
grant insert (reporter, post_id, reply_id, offer_id, reason, details) on public.reports to authenticated;

-- ---------- automatic flags: post titles and first replies that look like they identify someone ----------
create or replace function public.identifying(t text) returns text language sql immutable as $$
  select case
    when t ~* '\m[a-z]{2}[0-9]{2} ?[a-z]{3}\M' or t ~ '\m[A-Z][0-9]{1,3} ?[A-Z]{3}\M' or t ~ '\m[A-Z]{3} ?[0-9]{1,3}[A-Z]\M' then 'a number plate'
    when t ~* '\m[a-z]{1,2}[0-9][a-z0-9]? ?[0-9][a-z]{2}\M' then 'a postcode'
    when t ~ '\m[0-9]{1,4}[a-z]? [A-Z][a-z]+ (Road|Street|Lane|Avenue|Close|Drive|Way|Court|Gardens|Place|Crescent|Terrace)\M' then 'a home address'
    when t ~ '\m(Mr|Mrs|Ms|Miss|Dr)\.? [A-Z][a-z]+' or t ~* '\m((his|her|their) name is|named|goes by)\M' then 'a name'
    when t ~* '(@[a-z0-9_.]{3,}|\m(instagram|snapchat|tiktok|facebook)\M)' then 'a social media account'
  end
$$;

create or replace function public.flag_post() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if public.identifying(new.title) is not null
     and not exists (select 1 from public.reports where auto and status = 'open' and post_id = new.id and reply_id is null) then
    insert into public.reports (auto, post_id, reported_user, reason, details, snapshot)
    values (true, new.id, new.author, 'naming', 'Automatic check: looks like ' || public.identifying(new.title), new.title);
  end if;
  return null;
end $$;
drop trigger if exists posts_flag on public.posts;
create trigger posts_flag after insert or update of title on public.posts for each row execute function public.flag_post();

create or replace function public.flag_reply() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if public.identifying(new.message) is not null then
    insert into public.reports (auto, post_id, reply_id, reported_user, reason, details, snapshot)
    values (true, new.post_id, new.id, new.sender, 'naming', 'Automatic check: looks like ' || public.identifying(new.message), new.message);
  end if;
  return null;
end $$;
drop trigger if exists replies_flag on public.replies;
create trigger replies_flag after insert on public.replies for each row execute function public.flag_reply();

-- ---------- rate limits and spam ----------
create table if not exists public.rate_events (
  user_id uuid not null,
  kind text not null,
  at timestamptz not null default now()
);
create index if not exists rate_events_idx on public.rate_events (user_id, kind, at);
alter table public.rate_events enable row level security;
revoke all on public.rate_events from anon, authenticated;

-- arguments: what, how many, in how long. Counted separately so deleting things does not reset the count
create or replace function public.rate_limit() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return new; end if;
  delete from public.rate_events where at < now() - interval '2 days';
  if (select count(*) from public.rate_events
       where user_id = auth.uid() and kind = tg_argv[0] and at > now() - tg_argv[2]::interval) >= tg_argv[1]::int then
    raise exception 'rate_limited';
  end if;
  insert into public.rate_events (user_id, kind) values (auth.uid(), tg_argv[0]);
  return new;
end $$;

drop trigger if exists posts_rate on public.posts;
create trigger posts_rate before insert on public.posts for each row execute function public.rate_limit('post', '10', '1 day');
drop trigger if exists replies_rate on public.replies;
create trigger replies_rate before insert on public.replies for each row execute function public.rate_limit('reply', '20', '1 hour');
drop trigger if exists messages_rate on public.messages;
create trigger messages_rate before insert on public.messages for each row execute function public.rate_limit('message', '20', '1 minute');
drop trigger if exists footage_offers_rate on public.footage_offers;
create trigger footage_offers_rate before insert on public.footage_offers for each row execute function public.rate_limit('offer', '20', '1 hour');
drop trigger if exists reports_rate on public.reports;
create trigger reports_rate before insert on public.reports for each row when (not new.auto) execute function public.rate_limit('report', '20', '1 day');

create or replace function public.no_repeat_post() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.posts p where p.author = new.author and p.status = 'open' and p.expires_at > now()
             and lower(p.title) = lower(new.title)) then raise exception 'duplicate_post'; end if;
  return new;
end $$;
drop trigger if exists posts_no_repeat on public.posts;
create trigger posts_no_repeat before insert on public.posts for each row execute function public.no_repeat_post();

-- ---------- warnings, appeals, audit log ----------
create table if not exists public.warnings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  note text not null check (char_length(note) between 1 and 300),
  created_at timestamptz not null default now()
);
create table if not exists public.appeals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 500),
  status text not null default 'open' check (status in ('open', 'lifted', 'upheld')),
  created_at timestamptz not null default now()
);
create unique index if not exists appeals_one_open on public.appeals (user_id) where status = 'open';
-- no foreign keys: the log must outlive what it describes
create table if not exists public.mod_log (
  id bigint generated always as identity primary key,
  moderator uuid not null,
  action text not null,
  target_user uuid,
  post_id uuid,
  report_id uuid,
  note text,
  created_at timestamptz not null default now()
);
alter table public.warnings enable row level security;
alter table public.appeals  enable row level security;
alter table public.mod_log  enable row level security;

drop policy if exists warnings_read on public.warnings;
create policy warnings_read on public.warnings for select using (user_id = auth.uid() or public.is_moderator());
drop policy if exists appeals_read on public.appeals;
create policy appeals_read on public.appeals for select using (user_id = auth.uid() or public.is_moderator());
drop policy if exists appeals_insert on public.appeals;
create policy appeals_insert on public.appeals for insert with check (user_id = auth.uid());   -- banned people can appeal
drop policy if exists mod_log_read on public.mod_log;
create policy mod_log_read on public.mod_log for select using (public.is_moderator());
drop trigger if exists appeals_rate on public.appeals;
create trigger appeals_rate before insert on public.appeals for each row execute function public.rate_limit('appeal', '3', '1 day');

revoke all on public.warnings, public.appeals, public.mod_log from anon, authenticated;
grant select on public.warnings, public.appeals, public.mod_log to authenticated;
grant insert (user_id, body) on public.appeals to authenticated;

-- ---------- removed conversations disappear for both people ----------
alter table public.replies drop constraint if exists replies_status_check;
alter table public.replies add constraint replies_status_check
  check (status in ('pending', 'accepted', 'declined', 'withdrawn', 'removed'));

create or replace function public.guard_reply_update() returns trigger
language plpgsql as $$
begin
  if new.status = 'removed' and public.is_moderator() then
    null;
  elsif auth.uid() = old.owner and old.status = 'pending' and new.status in ('accepted', 'declined') then
    null;
  elsif auth.uid() = old.sender and old.status in ('pending', 'accepted') and new.status = 'withdrawn' then
    null;
  else
    raise exception 'reply_change_not_allowed';
  end if;
  new.updated_at := now();
  return new;
end $$;

drop policy if exists replies_read on public.replies;
create policy replies_read on public.replies for select using (
  status <> 'removed'
  and ((sender = auth.uid() and not public.blocked_with(owner)) or (owner = auth.uid() and not public.blocked_with(sender)))
);

-- ---------- what the app asks ----------
create or replace function public.my_status() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'moderator', coalesce((select is_moderator and not banned from public.profiles where id = auth.uid()), false),
    'banned', coalesce((select banned from public.profiles where id = auth.uid()), false),
    'warnings', coalesce((select jsonb_agg(jsonb_build_object('note', note, 'at', created_at) order by created_at desc)
                            from public.warnings where user_id = auth.uid()), '[]'::jsonb),
    'appeal', (select jsonb_build_object('status', status, 'at', created_at)
                 from public.appeals where user_id = auth.uid() order by created_at desc limit 1))
$$;

create or replace function public.mod_queue() returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_moderator() then raise exception 'not_moderator'; end if;
  delete from public.reports where created_at < now() - interval '12 months';   -- the privacy notice promises this
  return jsonb_build_object(
    'reports', coalesce((select jsonb_agg(x order by x.created_at) from (
        select r.id, r.reason, r.details, r.auto, r.created_at, r.snapshot, r.post_id, r.reply_id, r.offer_id, r.reported_user,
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
    if r.reply_id is not null then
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
          and x.post_id is not distinct from r.post_id and x.reply_id is not distinct from r.reply_id);
  insert into public.mod_log (moderator, action, target_user, post_id, report_id, note)
  values (auth.uid(), action, who, r.post_id, r.id, nullif(trim(note), ''));
end $$;

create or replace function public.mod_unban(target uuid, note text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_moderator() then raise exception 'not_moderator'; end if;
  update public.profiles set banned = false where id = target;
  update public.appeals set status = 'lifted' where user_id = target and status = 'open';
  insert into public.mod_log (moderator, action, target_user, note) values (auth.uid(), 'unban', target, nullif(trim(note), ''));
end $$;

create or replace function public.mod_uphold(appeal uuid) returns void
language plpgsql security definer set search_path = public as $$
declare who uuid;
begin
  if not public.is_moderator() then raise exception 'not_moderator'; end if;
  update public.appeals set status = 'upheld' where id = appeal and status = 'open' returning user_id into who;
  if who is null then raise exception 'report_not_found'; end if;
  insert into public.mod_log (moderator, action, target_user) values (auth.uid(), 'appeal upheld', who);
end $$;

revoke execute on function public.my_status(), public.mod_queue(), public.mod_act(uuid, text, text),
  public.mod_unban(uuid, text), public.mod_uphold(uuid) from public, anon;
grant execute on function public.my_status(), public.mod_queue(), public.mod_act(uuid, text, text),
  public.mod_unban(uuid, text), public.mod_uphold(uuid) to authenticated;
