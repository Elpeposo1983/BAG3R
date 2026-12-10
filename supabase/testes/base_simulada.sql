-- Simulação mínima do Supabase + esquema atual do Bag3r (antes da migração)
do $$ begin if not exists(select 1 from pg_roles where rolname = 'anon') then create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls; end if; end $$;
create schema auth; create schema extensions; create schema private; create schema vault; create schema net;
create extension pgcrypto schema extensions; create extension unaccent schema extensions;
create table auth.users(id uuid primary key default gen_random_uuid(), email text);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.uid', true), '')::uuid $$;
create view vault.decrypted_secrets as select 'bag3r_avisar'::text name, 'x'::text decrypted_secret;
create table net.calls(id serial, url text, body jsonb);
create function net.http_post(url text, headers jsonb, body jsonb) returns bigint language sql as $$ insert into net.calls(url, body) values (url, body) returning id $$;
grant usage on schema auth, extensions, private, net, vault to anon, authenticated;
grant all on net.calls, net.calls_id_seq to authenticated;
grant select on vault.decrypted_secrets to authenticated;

create table private.config(pepper text); insert into private.config values ('pimenta');
create function private.uhash(u text) returns text language sql stable security definer set search_path = '' as $$
  select encode(extensions.digest((select pepper from private.config) || lower(extensions.unaccent(regexp_replace(trim(u), '\s+', ' ', 'g'))), 'sha256'), 'hex') $$;
create function private.nome_ok(u text) returns boolean language sql immutable set search_path = '' as $$
  select regexp_replace(trim(coalesce(u,'')), '\s+', ' ', 'g') ~ '^[A-Za-zÀ-ÖØ-öø-ÿ][A-Za-zÀ-ÖØ-öø-ÿ0-9 .''-]{1,24}$' $$;

create table public.profiles(user_id uuid primary key references auth.users, username_hash text unique not null, is_admin boolean default false, created_at timestamptz not null default now());
create table public.devices(id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users, public_key text not null, platform text, push_token text, created_at timestamptz not null default now(), last_seen timestamptz not null default now());
create table public.invites(code_hash text primary key, created_by uuid references auth.users, expires_at timestamptz not null, used_by uuid references auth.users, used_at timestamptz);
create table public.media(id uuid primary key default gen_random_uuid(), uploader uuid default auth.uid(), size_bytes bigint, created_at timestamptz default now(), expires_at timestamptz default now() + interval '30 days');
create table public.envelopes(id uuid primary key default gen_random_uuid(), recipient_device uuid not null references public.devices, payload text not null, media_id uuid references public.media, created_at timestamptz not null default now(), expires_at timestamptz default now() + interval '30 days', kind text not null default 'm');
create table public.push_subs(endpoint text primary key, device_id uuid not null references public.devices, p256dh text, auth text, last_push timestamptz, created_at timestamptz default now());
alter table public.profiles enable row level security; alter table public.devices enable row level security; alter table public.invites enable row level security;
alter table public.envelopes enable row level security; alter table public.push_subs enable row level security;
grant all on all tables in schema public to anon, authenticated;

create function private.is_admin() returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select is_admin from public.profiles where user_id = auth.uid()), false) $$;
create function private.my_device(d uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.devices where id = d and user_id = auth.uid()) $$;
create function private.ao_chegar_envelope() returns trigger language plpgsql security definer set search_path = '' as $$ begin return new; end $$;
create trigger avisar_envelope after insert on public.envelopes for each row when (new.kind <> 's') execute function private.ao_chegar_envelope();

create policy "remover aparelho" on public.devices for delete to authenticated using (user_id = auth.uid());
create policy "novo aparelho" on public.devices for insert to authenticated with check (user_id = auth.uid());
create policy "ver chaves" on public.devices for select to authenticated using (true);
create policy "editar aparelho" on public.devices for update to authenticated using (user_id = auth.uid());
create policy "entregar" on public.envelopes for insert to authenticated with check (true);
create policy "receber" on public.envelopes for select to authenticated using (private.my_device(recipient_device));
create policy "admin ve convites" on public.invites for select to authenticated using (private.is_admin());
create policy "perfil proprio" on public.profiles for select to authenticated using (user_id = auth.uid());

create function public.bag3r_email(p_username text) returns text language sql stable security definer set search_path = '' as $$
  select 'u' || left(private.uhash(p_username), 40) || '@bag3r.invalid' $$;
create function public.find_user(p_username text) returns table(user_id uuid, device_id uuid, public_key text) language sql stable security definer set search_path = '' as $$
  select d.user_id, d.id, d.public_key from public.profiles p join public.devices d on d.user_id = p.user_id where p.username_hash = private.uhash(p_username) $$;
create function public.find_devices(p_uid uuid) returns table(user_id uuid, device_id uuid, public_key text) language sql stable security definer set search_path = '' as $$
  select d.user_id, d.id, d.public_key from public.devices d where d.user_id = p_uid $$;
create function public.importar_convites(codigos text[], dias integer default 50) returns integer language plpgsql security definer set search_path = '' as $$
declare n int; begin
  if not private.is_admin() then raise exception 'apenas administrador'; end if;
  insert into public.invites(code_hash, created_by, expires_at) select encode(extensions.digest(upper(trim(c)),'sha256'),'hex'), auth.uid(), now() + make_interval(days => dias) from unnest(codigos) c where trim(c) <> '' on conflict (code_hash) do nothing;
  get diagnostics n = row_count; return n; end $$;
create function public.bag3r_check(p_username text, p_invite text) returns text language plpgsql as $$ begin return ''; end $$;
create function public.bag3r_register(p_user uuid, p_username text, p_invite text, p_public_key text, p_platform text) returns uuid language plpgsql as $$ begin return null; end $$;
create function public.bag3r_rename_save(p_uid uuid, p_new text) returns void language sql as $$ select $$;

-- dados antigos: admin + 3 convidados, convites antigos
insert into auth.users(id) values ('00000000-0000-0000-0000-00000000000a'),('00000000-0000-0000-0000-00000000000b');
insert into public.profiles(user_id, username_hash, is_admin) values ('00000000-0000-0000-0000-00000000000a', private.uhash('Lucas'), true), ('00000000-0000-0000-0000-00000000000b', private.uhash('Joao'), false);
insert into public.devices(user_id, public_key) values ('00000000-0000-0000-0000-00000000000a','pkA'),('00000000-0000-0000-0000-00000000000b','pkB');
insert into public.invites(code_hash, expires_at) values (encode(extensions.digest('BAG3R-OLD1-OLD1','sha256'),'hex'), now() + interval '30 days'), (encode(extensions.digest('BAG3R-OLD2-OLD2','sha256'),'hex'), now() + interval '30 days');
