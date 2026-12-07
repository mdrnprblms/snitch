-- Stage 2 of docs/RISK-PLAN.md: risks B (finding out who blocked you) and G (collecting and grouping posts).
-- Run once in the Supabase SQL editor, after m10.sql. Safe to run again.
-- If you ever run an earlier file again, run this again afterwards.

-- ---------- B: the block check can no longer be asked about anyone ----------
-- The rules on tables need to call it, so they get a copy in a schema the web API does not expose. The public one
-- stays for the functions that already use it, which run as the database owner; members can no longer call it.
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

create or replace function private.blocked_with(other uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.blocked_with(other)
$$;
revoke execute on function private.blocked_with(uuid) from public, anon;
grant execute on function private.blocked_with(uuid) to authenticated;
revoke execute on function public.blocked_with(uuid) from public, anon, authenticated;

drop policy if exists replies_read on public.replies;
create policy replies_read on public.replies for select using (
  status <> 'removed'
  and ((sender = auth.uid() and not private.blocked_with(owner)) or (owner = auth.uid() and not private.blocked_with(sender)))
);
drop policy if exists replies_insert on public.replies;
create policy replies_insert on public.replies for insert with check (
  sender = auth.uid() and public.is_active_user() and not private.blocked_with(owner)
);
drop policy if exists replies_update on public.replies;
create policy replies_update on public.replies for update using (
  (sender = auth.uid() and not private.blocked_with(owner)) or (owner = auth.uid() and not private.blocked_with(sender))
) with check (sender = auth.uid() or owner = auth.uid());

-- replying to someone who blocked you looks the same as replying to a post that has closed
create or replace function public.prepare_reply() returns trigger
language plpgsql security definer set search_path = public as $$
declare author_id uuid;
begin
  select p.author into author_id from public.posts p
   where p.id = new.post_id and p.status = 'open' and p.expires_at > now() and not public.blocked_with(p.author);
  if author_id is null then raise exception 'post_closed'; end if;
  new.owner := author_id;
  new.status := 'pending';
  return new;
end $$;

-- ---------- G: who wrote a post is no longer readable ----------
-- Reading the table directly now gives only your own posts and ones you have replied to. The map comes from map_posts().
drop policy if exists posts_read on public.posts;
create policy posts_read on public.posts for select using (
  author = auth.uid() or public.is_moderator()
  or (status <> 'removed' and not private.blocked_with(author)
      and exists (select 1 from public.replies r where r.post_id = posts.id and r.sender = auth.uid()))
);
revoke select on public.posts from authenticated;
grant select (id, kind, category, title, price_pence, lat, lng, happened_at, status, expires_at, created_at)
  on public.posts to authenticated;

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
      select p.id, p.kind, p.category, p.title, p.price_pence, p.lat, p.lng, p.happened_at, p.expires_at, p.status, p.created_at,
             p.author = me as mine
        from public.posts p
       where p.status = 'open' and p.expires_at > now() and (p.author = me or staff or not public.blocked_with(p.author))
       order by p.created_at desc limit 1000) x), '[]'::jsonb);
end $$;
revoke execute on function public.map_posts() from public, anon;
grant execute on function public.map_posts() to authenticated;

-- block whoever wrote a post, without being told who that is
create or replace function public.block_poster(post uuid) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); who uuid;
begin
  if me is null then raise exception 'not_allowed'; end if;
  select p.author into who from public.posts p where p.id = post and p.status <> 'removed';
  if who is null or who = me then raise exception 'post_closed'; end if;
  insert into public.blocks (blocker, blocked) values (me, who) on conflict do nothing;
end $$;
revoke execute on function public.block_poster(uuid) from public, anon;
grant execute on function public.block_poster(uuid) to authenticated;

-- blocking and unblocking in turn would show which posts belong together, so there is a daily limit
drop trigger if exists blocks_rate on public.blocks;
create trigger blocks_rate before insert on public.blocks for each row execute function public.rate_limit('block', '20', '1 day');

-- ---------- accepting the rules and Terms of use ----------
-- The app asks before anything is shown. This records it against the account and refuses to take anything from
-- someone who has not accepted the current wording. When the terms change, change the date here and in policy.js.
alter table public.profiles add column if not exists terms_version text;
alter table public.profiles add column if not exists terms_at timestamptz;

create or replace function public.terms_version() returns text language sql immutable as $$ select '2026-12-07'::text $$;

create or replace function public.accept_terms(version text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not_allowed'; end if;
  if version is distinct from public.terms_version() then raise exception 'terms_old'; end if;
  update public.profiles p set terms_version = accept_terms.version, terms_at = now()
   where p.id = auth.uid() and p.terms_version is distinct from accept_terms.version;
end $$;
revoke execute on function public.accept_terms(text) from public, anon;
grant execute on function public.accept_terms(text) to authenticated;

-- for "download my data"
create or replace function public.my_terms() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('version', terms_version, 'at', terms_at) from public.profiles where id = auth.uid()
$$;
revoke execute on function public.my_terms() from public, anon;
grant execute on function public.my_terms() to authenticated;

create or replace function public.require_terms() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not exists (select 1 from public.profiles
       where id = auth.uid() and terms_version = public.terms_version()) then
    raise exception 'terms_needed';
  end if;
  return new;
end $$;
do $$
declare t text;
begin
  foreach t in array array['posts', 'replies', 'messages', 'footage_offers', 'streams'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_terms', t);
    execute format('create trigger %I before insert on public.%I for each row execute function public.require_terms()', t || '_terms', t);
  end loop;
end $$;
