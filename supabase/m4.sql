-- M4: replies, messages, mutes, blocking that works in both directions, and two fixes to M2/M3.
-- Run once in the Supabase SQL editor, after schema.sql. Safe to run again.

-- is there a block between me and this person, whichever of us made it?
create or replace function public.blocked_with(other uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.blocks b
                 where (b.blocker = auth.uid() and b.blocked = other)
                    or (b.blocker = other and b.blocked = auth.uid()))
$$;

-- a reply to a post; the post's author accepts or declines it
create table if not exists public.replies (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts(id) on delete cascade,
  sender uuid not null references public.profiles(id) on delete cascade,
  owner uuid not null references public.profiles(id) on delete cascade,
  message text not null,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'withdrawn')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (post_id, sender),
  constraint reply_length check (char_length(message) between 1 and 280),
  constraint reply_no_contacts check (message !~* '(@|https?://|www\.|[0-9]([ ().-]*[0-9]){8,})'),
  constraint reply_not_own_post check (sender <> owner)
);

create or replace function public.prepare_reply() returns trigger
language plpgsql security definer set search_path = public as $$
declare author_id uuid;
begin
  select p.author into author_id from public.posts p
   where p.id = new.post_id and p.status = 'open' and p.expires_at > now();
  if author_id is null then raise exception 'post_closed'; end if;
  new.owner := author_id;
  new.status := 'pending';
  return new;
end $$;
drop trigger if exists replies_prepare on public.replies;
create trigger replies_prepare before insert on public.replies
  for each row execute function public.prepare_reply();

create or replace function public.guard_reply_update() returns trigger
language plpgsql as $$
begin
  if auth.uid() = old.owner and old.status = 'pending' and new.status in ('accepted', 'declined') then
    null;
  elsif auth.uid() = old.sender and old.status in ('pending', 'accepted') and new.status = 'withdrawn' then
    null;
  else
    raise exception 'reply_change_not_allowed';
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists replies_guard on public.replies;
create trigger replies_guard before update on public.replies
  for each row execute function public.guard_reply_update();

-- chat, only once a reply has been accepted
create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  reply_id uuid not null references public.replies(id) on delete cascade,
  sender uuid not null references public.profiles(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 500),
  created_at timestamptz not null default now()
);
create index if not exists messages_reply_idx on public.messages (reply_id, created_at);

create table if not exists public.mutes (
  muter uuid not null references public.profiles(id) on delete cascade,
  muted uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (muter, muted)
);

alter table public.replies  enable row level security;
alter table public.messages enable row level security;
alter table public.mutes    enable row level security;

drop policy if exists replies_read on public.replies;
create policy replies_read on public.replies for select using (
  (sender = auth.uid() and not public.blocked_with(owner)) or (owner = auth.uid() and not public.blocked_with(sender))
);
drop policy if exists replies_insert on public.replies;
create policy replies_insert on public.replies for insert with check (
  sender = auth.uid() and public.is_active_user() and not public.blocked_with(owner)
);
drop policy if exists replies_update on public.replies;
create policy replies_update on public.replies for update using (
  (sender = auth.uid() and not public.blocked_with(owner)) or (owner = auth.uid() and not public.blocked_with(sender))
) with check (sender = auth.uid() or owner = auth.uid());

-- replies_read already limits the inner select to the two people involved, minus blocks
drop policy if exists messages_read on public.messages;
create policy messages_read on public.messages for select using (
  exists (select 1 from public.replies r where r.id = reply_id)
);
drop policy if exists messages_insert on public.messages;
create policy messages_insert on public.messages for insert with check (
  sender = auth.uid() and public.is_active_user()
  and exists (select 1 from public.replies r where r.id = reply_id and r.status = 'accepted')
);

drop policy if exists mutes_own on public.mutes;
create policy mutes_own on public.mutes for all using (muter = auth.uid()) with check (muter = auth.uid());

-- fix 1: a blocked person could still see the blocker's posts. Repliers keep sight of a post after it closes.
drop policy if exists posts_read on public.posts;
create policy posts_read on public.posts for select using (
  author = auth.uid() or public.is_moderator()
  or (status <> 'removed' and not public.blocked_with(author)
      and ((status = 'open' and expires_at > now())
           or exists (select 1 from public.replies r where r.post_id = posts.id and r.sender = auth.uid())))
);

-- fix 2: authors could undo a moderator's removal, or extend their own expiry
create or replace function public.guard_post_update() returns trigger
language plpgsql as $$
begin
  if auth.uid() is not null and not public.is_moderator() then
    if old.status = 'removed' then raise exception 'post_removed'; end if;
    new.author := old.author;
    new.created_at := old.created_at;
    new.expires_at := old.expires_at;
  end if;
  return new;
end $$;
drop trigger if exists posts_guard on public.posts;
create trigger posts_guard before update on public.posts
  for each row execute function public.guard_post_update();

-- fix 3: crime reference numbers could be read by any signed-in user through the API
revoke select on public.posts from authenticated;
grant select (id, author, kind, category, title, price_pence, lat, lng, happened_at, status, expires_at, created_at)
  on public.posts to authenticated;

revoke all on public.replies, public.messages, public.mutes from anon, authenticated;
grant select on public.replies, public.messages, public.mutes to authenticated;
grant insert (post_id, sender, message) on public.replies to authenticated;
grant update (status) on public.replies to authenticated;
grant insert (reply_id, sender, body) on public.messages to authenticated;
grant insert, delete on public.mutes to authenticated;
