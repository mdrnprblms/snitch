-- M5: private footage transfer. Run once in the Supabase SQL editor, after m4.sql. Safe to run again.
-- No footage is stored: it goes straight between the two devices. This table only records that an offer was made,
-- so the other person can see it and the database can hold the rules (accepted reply, right person, crime reference).

create table if not exists public.footage_offers (
  id uuid primary key default gen_random_uuid(),
  reply_id uuid not null references public.replies(id) on delete cascade,
  sender uuid not null references public.profiles(id) on delete cascade,
  media text not null check (media in ('video', 'photo')),
  bytes bigint not null check (bytes between 1 and 104857600),
  shows_crime boolean not null,
  crime_ref text,
  status text not null default 'open' check (status in ('open', 'sent', 'cancelled')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '15 minutes')
);
create index if not exists footage_offers_reply_idx on public.footage_offers (reply_id, created_at);

-- who has the footage: on a "wanted" post it is the person who replied, otherwise the person who posted
create or replace function public.prepare_footage_offer() returns trigger
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  select rp.status, rp.sender, rp.owner, p.kind, p.category, p.status as post_status into r
    from public.replies rp join public.posts p on p.id = rp.post_id
   where rp.id = new.reply_id;
  if r is null or r.status <> 'accepted' or r.post_status = 'removed' then raise exception 'footage_not_accepted'; end if;
  if new.sender <> (case when r.kind = 'ask' then r.sender else r.owner end) then raise exception 'footage_wrong_person'; end if;
  -- crime posts already carry a reference; anything else that shows a crime needs one now
  if r.category not in ('lost_property', 'other') then
    new.shows_crime := true;
  elsif new.shows_crime and not coalesce(new.crime_ref ~ '^[A-Za-z0-9/-]{6,20}$', false) then
    raise exception 'footage_ref_needed';
  end if;
  new.status := 'open';
  new.created_at := now();
  new.expires_at := now() + interval '15 minutes';
  return new;
end $$;
drop trigger if exists footage_offers_prepare on public.footage_offers;
create trigger footage_offers_prepare before insert on public.footage_offers
  for each row execute function public.prepare_footage_offer();

create or replace function public.guard_footage_offer_update() returns trigger
language plpgsql as $$
begin
  if old.status <> 'open' then raise exception 'footage_offer_closed'; end if;
  return new;
end $$;
drop trigger if exists footage_offers_guard on public.footage_offers;
create trigger footage_offers_guard before update on public.footage_offers
  for each row execute function public.guard_footage_offer_update();

alter table public.footage_offers enable row level security;

-- replies_read already limits the inner select to the two people involved, minus blocks
drop policy if exists footage_offers_read on public.footage_offers;
create policy footage_offers_read on public.footage_offers for select using (
  exists (select 1 from public.replies r where r.id = reply_id)
);
drop policy if exists footage_offers_insert on public.footage_offers;
create policy footage_offers_insert on public.footage_offers for insert with check (
  sender = auth.uid() and public.is_active_user()
  and exists (select 1 from public.replies r where r.id = reply_id and r.status = 'accepted')
);
drop policy if exists footage_offers_update on public.footage_offers;
create policy footage_offers_update on public.footage_offers for update using (
  exists (select 1 from public.replies r where r.id = reply_id)
);

-- the reference number can be written but not read back, like the one on posts
revoke all on public.footage_offers from anon, authenticated;
grant select (id, reply_id, sender, media, bytes, shows_crime, status, created_at, expires_at)
  on public.footage_offers to authenticated;
grant insert (reply_id, sender, media, bytes, shows_crime, crime_ref) on public.footage_offers to authenticated;
grant update (status) on public.footage_offers to authenticated;
