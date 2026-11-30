-- =============================================================================
-- Farsh – The Decor Hub · catalogue database setup
--
-- HOW TO RUN: Supabase dashboard → SQL Editor → New query → paste this whole
-- file → Run. It is safe to run more than once.
--
-- What it creates:
--   • admins       – staff login accounts with an Active / Inactive status;
--                    only Active accounts may manage the website
--   • categories   – product categories shown on the website
--   • products     – the product catalogue
--   • storage bucket "catalog" for category / product photos
--   • Row Level Security so that EVERYONE can read published items, but ONLY
--     ACTIVE accounts in `admins` can create, change or delete anything.
-- =============================================================================

-- ---------------------------------------------------------------- admins ----
-- Every login account (staff member) gets a row here automatically when they
-- sign up, with status 'inactive'. Only 'active' accounts can use the admin
-- panel. To approve someone: Supabase → Table Editor → admins → set their
-- status to active (or an active admin can do it in the panel's Team page).
create table if not exists public.admins (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  email      text,
  created_at timestamptz not null default now()
);
-- columns added after the first version (safe to run again)
alter table public.admins add column if not exists full_name text not null default '';
alter table public.admins add column if not exists status text not null default 'inactive';
alter table public.admins add column if not exists updated_at timestamptz not null default now();
alter table public.admins drop constraint if exists admins_status_check;
alter table public.admins add constraint admins_status_check check (status in ('active', 'inactive'));

alter table public.admins enable row level security;

-- Helper used by every policy below: "is the signed-in person an ACTIVE admin?"
-- SECURITY DEFINER lets it read `admins` regardless of the caller's own
-- permissions. (Supabase's security advisor lists it as callable by anyone.
-- That is needed: the read policies call it for visitors too, and it only
-- answers "is the person asking an active admin?".)
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.admins where user_id = auth.uid() and status = 'active');
$$;

-- Everyone may see their own row (to know whether they are approved yet);
-- active admins may see the whole team.
drop policy if exists "Users can see their own admin row" on public.admins;
drop policy if exists "Users see their own row, admins see the team" on public.admins;
create policy "Users see their own row, admins see the team" on public.admins
  for select to authenticated using (user_id = auth.uid() or public.is_admin());

-- Active admins may switch OTHER people between active and inactive (never
-- themselves, so nobody locks themselves out). Rows are only ever created by
-- the sign-up trigger below; nobody can insert or delete them through the API.
drop policy if exists "Admins can approve other accounts" on public.admins;
create policy "Admins can approve other accounts" on public.admins
  for update to authenticated
  using (public.is_admin() and user_id <> auth.uid())
  with check (public.is_admin() and user_id <> auth.uid());

revoke all on public.admins from anon, authenticated;
grant select on public.admins to authenticated;
grant update (status) on public.admins to authenticated;

-- New sign-ups get an inactive row automatically.
create or replace function public.handle_new_staff_account()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.admins (user_id, email, full_name, status)
  values (new.id, new.email, left(coalesce(new.raw_user_meta_data ->> 'full_name', ''), 120), 'inactive')
  on conflict (user_id) do nothing;
  return new;
end;
$$;
revoke execute on function public.handle_new_staff_account() from public, anon, authenticated;

drop trigger if exists on_auth_user_created_staff on auth.users;
create trigger on_auth_user_created_staff after insert on auth.users
  for each row execute function public.handle_new_staff_account();

-- Accounts that existed before this trigger: add them as inactive.
insert into public.admins (user_id, email, status)
select u.id, u.email, 'inactive' from auth.users u
on conflict (user_id) do nothing;

-- ------------------------------------------------------- updated_at stamp ----
create or replace function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists admins_touch on public.admins;
create trigger admins_touch before update on public.admins
  for each row execute function public.touch_updated_at();

-- ------------------------------------------------------------ categories ----
create table if not exists public.categories (
  id               text primary key check (id ~ '^[a-z0-9][a-z0-9-]*$'),
  slug             text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]*$'),
  name             text not null check (length(name) between 1 and 120),
  singular         text not null default '',
  tagline          text not null default '',
  description      text not null default '',
  image            text not null default '',
  visualizer_label text not null default '',
  -- where this category can be used in the visualizers:
  -- walls | floor | terrace | curtains | upholstery | cushions
  placements       text[] not null default '{}',
  sort_order       integer not null default 0,
  published        boolean not null default true,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

drop trigger if exists categories_touch on public.categories;
create trigger categories_touch before update on public.categories
  for each row execute function public.touch_updated_at();

-- -------------------------------------------------------------- products ----
create table if not exists public.products (
  id                  text primary key check (id ~ '^[a-z0-9][a-z0-9-]*$'),
  category_id         text not null references public.categories (id) on update cascade on delete restrict,
  name                text not null check (length(name) between 1 and 160),
  collection          text not null default '',
  description         text not null default '',
  long_description    text not null default '',
  thumbnail           text,
  texture             jsonb not null,
  price               numeric check (price is null or price >= 0),
  unit                text not null default '',
  availability        text not null default 'in-stock' check (availability in ('in-stock', 'limited', 'on-order')),
  texture_scale       numeric not null default 1 check (texture_scale > 0),
  texture_repeat      jsonb not null default '[1, 1]',
  material_properties jsonb not null default '{"roughness": 0.8, "metalness": 0, "bumpScale": 0.6}',
  color_family        text not null default 'Neutral' check (color_family in ('Neutral', 'Warm', 'Cool', 'Green', 'Dark', 'Pattern')),
  tags                text[] not null default '{}',
  specs               jsonb not null default '[]', -- ordered list of {"label": "...", "value": "..."}
  featured            boolean not null default false,
  sort_order          integer not null default 0,
  published           boolean not null default true,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

create index if not exists products_category_idx on public.products (category_id);

drop trigger if exists products_touch on public.products;
create trigger products_touch before update on public.products
  for each row execute function public.touch_updated_at();

-- ------------------------------------------------------ Row Level Security ----
alter table public.categories enable row level security;
alter table public.products   enable row level security;

grant select on public.categories, public.products to anon, authenticated;
grant insert, update, delete on public.categories, public.products to authenticated;

drop policy if exists "Anyone can read published categories" on public.categories;
create policy "Anyone can read published categories" on public.categories
  for select using (published or public.is_admin());
drop policy if exists "Admins can add categories" on public.categories;
create policy "Admins can add categories" on public.categories
  for insert to authenticated with check (public.is_admin());
drop policy if exists "Admins can edit categories" on public.categories;
create policy "Admins can edit categories" on public.categories
  for update to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists "Admins can delete categories" on public.categories;
create policy "Admins can delete categories" on public.categories
  for delete to authenticated using (public.is_admin());

drop policy if exists "Anyone can read published products" on public.products;
create policy "Anyone can read published products" on public.products
  for select using (published or public.is_admin());
drop policy if exists "Admins can add products" on public.products;
create policy "Admins can add products" on public.products
  for insert to authenticated with check (public.is_admin());
drop policy if exists "Admins can edit products" on public.products;
create policy "Admins can edit products" on public.products
  for update to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists "Admins can delete products" on public.products;
create policy "Admins can delete products" on public.products
  for delete to authenticated using (public.is_admin());

-- ------------------------------------------------------- photo storage ----
-- Public bucket: anyone can VIEW photos by URL; only admins can upload,
-- replace or delete them. Max 10 MB per file, images only.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('catalog', 'catalog', true, 10485760, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Admins can list catalog photos" on storage.objects;
create policy "Admins can list catalog photos" on storage.objects
  for select to authenticated using (bucket_id = 'catalog' and public.is_admin());
drop policy if exists "Admins can upload catalog photos" on storage.objects;
create policy "Admins can upload catalog photos" on storage.objects
  for insert to authenticated with check (bucket_id = 'catalog' and public.is_admin());
drop policy if exists "Admins can replace catalog photos" on storage.objects;
create policy "Admins can replace catalog photos" on storage.objects
  for update to authenticated using (bucket_id = 'catalog' and public.is_admin());
drop policy if exists "Admins can delete catalog photos" on storage.objects;
create policy "Admins can delete catalog photos" on storage.objects
  for delete to authenticated using (bucket_id = 'catalog' and public.is_admin());

-- ------------------------------------------------------------- enquiries ----
-- Messages sent from the website's contact, product, design, quotation and
-- showroom-visit forms. Visitors can only SEND an enquiry (they can never read,
-- change or delete one, not even their own). Only admins can read and manage
-- them in the admin panel (/admin/enquiries).
create table if not exists public.enquiries (
  id          uuid primary key default gen_random_uuid(),
  kind        text not null default 'contact' check (kind in ('contact', 'quotation', 'design', 'product', 'visit')),
  -- how the customer chose to follow up: the website form only, or the form + WhatsApp / email
  channel     text not null default 'form' check (channel in ('form', 'whatsapp', 'email')),
  name        text not null check (length(btrim(name)) between 1 and 120),
  phone       text not null check (length(phone) <= 30 and length(regexp_replace(phone, '\D', '', 'g')) between 7 and 15),
  email       text not null default '' check (length(email) <= 200),
  city        text not null default '' check (length(city) <= 120),
  subject     text not null default '' check (length(subject) <= 200),
  message     text not null default '' check (length(message) <= 5000),
  materials   text[] not null default '{}' check (coalesce(array_length(materials, 1), 0) <= 30),
  -- extra details such as preferred visit date, approximate sizes, design link
  meta        jsonb not null default '{}' check (jsonb_typeof(meta) = 'object' and length(meta::text) <= 4000),
  page        text not null default '' check (length(page) <= 500),
  -- managed by admins only
  status      text not null default 'new' check (status in ('new', 'contacted', 'closed')),
  admin_note  text not null default '' check (length(admin_note) <= 5000),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index if not exists enquiries_created_idx on public.enquiries (created_at desc);
create index if not exists enquiries_status_idx on public.enquiries (status);

drop trigger if exists enquiries_touch on public.enquiries;
create trigger enquiries_touch before update on public.enquiries
  for each row execute function public.touch_updated_at();

-- Simple spam protection: at most 5 enquiries per phone number per hour and
-- 300 enquiries in total per hour. Admins are not limited.
create or replace function public.enquiries_rate_limit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.is_admin() then
    return new;
  end if;
  if (select count(*) from public.enquiries
        where created_at > now() - interval '1 hour'
          -- compare the last 10 digits so "+91 98765 43210" and "098765 43210" count as the same number
          and right(regexp_replace(phone, '\D', '', 'g'), 10) = right(regexp_replace(new.phone, '\D', '', 'g'), 10)) >= 5 then
    raise exception 'Too many enquiries from this phone number. Please try again later or contact us on WhatsApp.'
      using errcode = 'P0001';
  end if;
  if (select count(*) from public.enquiries where created_at > now() - interval '1 hour') >= 300 then
    raise exception 'We are receiving a lot of enquiries right now. Please try again later or contact us on WhatsApp.'
      using errcode = 'P0001';
  end if;
  return new;
end;
$$;

-- only ever runs as a trigger; nobody needs to call it through the API
revoke execute on function public.enquiries_rate_limit() from public, anon, authenticated;

drop trigger if exists enquiries_limit on public.enquiries;
create trigger enquiries_limit before insert on public.enquiries
  for each row execute function public.enquiries_rate_limit();

alter table public.enquiries enable row level security;

-- Visitors may insert ONLY the customer fields; status, admin notes and dates
-- always start from their defaults.
revoke all on public.enquiries from anon, authenticated;
grant insert (kind, channel, name, phone, email, city, subject, message, materials, meta, page)
  on public.enquiries to anon, authenticated;
grant select, update, delete on public.enquiries to authenticated;

drop policy if exists "Anyone can send an enquiry" on public.enquiries;
create policy "Anyone can send an enquiry" on public.enquiries
  for insert to anon, authenticated with check (true);
drop policy if exists "Admins can read enquiries" on public.enquiries;
create policy "Admins can read enquiries" on public.enquiries
  for select to authenticated using (public.is_admin());
drop policy if exists "Admins can update enquiries" on public.enquiries;
create policy "Admins can update enquiries" on public.enquiries
  for update to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists "Admins can delete enquiries" on public.enquiries;
create policy "Admins can delete enquiries" on public.enquiries
  for delete to authenticated using (public.is_admin());
