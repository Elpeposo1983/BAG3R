-- Bag3r 7: controle parental.
--
-- Ideias principais
--  * Toda conta tem um papel: 'crianca' ou 'responsavel'.
--  * Uma criança só fica ativa depois que um responsável a vincula ou aprova.
--  * Criança só conversa com: os próprios responsáveis e amigos aprovados
--    pelos responsáveis dos DOIS lados. O servidor recusa qualquer outro envio.
--  * Responsáveis veem contatos, atividade e definem horários, mas NUNCA o
--    conteúdo: as mensagens continuam cifradas de ponta a ponta.
--  * Horário de uso: fora do horário a criança só consegue falar com os
--    próprios responsáveis, e não recebe avisos de mensagem.

-- ---------- perfis ----------
-- Contas que já existiam viram crianças aguardando um responsável.
-- Nenhuma delas continua administradora: a administração passa a ser de um responsável.
-- (Só na primeira vez que a migração roda.)
do $$
begin
  if not exists(select 1 from information_schema.columns where table_schema = 'public' and table_name = 'profiles' and column_name = 'papel') then
    alter table public.profiles add column papel text not null default 'crianca' check (papel in ('crianca', 'responsavel'));
    update public.profiles set is_admin = false;
  end if;
end $$;
alter table public.profiles
  add column if not exists papel text not null default 'crianca' check (papel in ('crianca', 'responsavel')),
  add column if not exists status text not null default 'pendente' check (status in ('pendente', 'ativo', 'suspenso')),
  add column if not exists nome text,
  add column if not exists vinculo_hash text,
  add column if not exists vinculo_expira timestamptz,
  add column if not exists vinculo_tentativas int not null default 0;


revoke all on public.profiles from anon, authenticated;
grant select (user_id, is_admin, papel, status, nome, created_at) on public.profiles to authenticated;

-- ---------- convites ----------
alter table public.invites
  add column if not exists tipo text check (tipo in ('crianca', 'responsavel', 'coresp')),
  add column if not exists responsavel uuid references auth.users(id) on delete cascade,
  add column if not exists admin boolean not null default false;
-- tipo nulo = convite antigo: cria criança pendente, sem responsável.

revoke all on public.invites from anon, authenticated;
grant select (used_by, expires_at, tipo, created_by) on public.invites to authenticated;

-- ---------- vínculos responsável -> criança ----------
create table if not exists public.responsaveis (
  crianca uuid not null references auth.users(id) on delete cascade,
  responsavel uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (crianca, responsavel)
);
create index if not exists responsaveis_resp on public.responsaveis(responsavel);
alter table public.responsaveis enable row level security;
revoke all on public.responsaveis from anon, authenticated;

-- ---------- amizades (precisam do ok de um responsável de cada lado) ----------
create table if not exists public.amizades (
  a uuid not null references auth.users(id) on delete cascade,
  b uuid not null references auth.users(id) on delete cascade,
  pedido_por uuid references auth.users(id) on delete set null,
  ok_a boolean not null default false,
  ok_b boolean not null default false,
  ok_a_por uuid references auth.users(id) on delete set null,
  ok_b_por uuid references auth.users(id) on delete set null,
  ativa boolean generated always as (ok_a and ok_b) stored,
  created_at timestamptz not null default now(),
  primary key (a, b),
  check (a < b)
);
create index if not exists amizades_b on public.amizades(b);
alter table public.amizades enable row level security;
revoke all on public.amizades from anon, authenticated;

-- ---------- horários de uso ----------
-- regras: [{"d":[1,2,3,4,5],"i":"21:30","f":"07:00"}, ...]
-- d = dias da semana em que o bloqueio COMEÇA (0 = domingo ... 6 = sábado),
-- i/f = início e fim do bloqueio (se f <= i, o bloqueio passa da meia-noite).
create table if not exists public.horarios (
  crianca uuid primary key references auth.users(id) on delete cascade,
  regras jsonb not null default '[]'::jsonb check (jsonb_typeof(regras) = 'array'),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null
);
alter table public.horarios enable row level security;
revoke all on public.horarios from anon, authenticated;

-- ---------- uso diário (só contagem, sem destinatário nem conteúdo) ----------
create table if not exists public.uso_diario (
  user_id uuid not null references auth.users(id) on delete cascade,
  dia date not null,
  envios int not null default 0,
  primary key (user_id, dia)
);
alter table public.uso_diario enable row level security;
revoke all on public.uso_diario from anon, authenticated;

-- =====================================================================
-- Funções internas
-- =====================================================================
create or replace function private.agora_sp() returns timestamp
language sql stable set search_path = '' as $$ select now() at time zone 'America/Sao_Paulo' $$;

create or replace function private.papel(u uuid) returns text
language sql stable security definer set search_path = '' as $$
  select papel from public.profiles where user_id = u $$;

create or replace function private.ativo(u uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select status = 'ativo' from public.profiles where user_id = u), false) $$;

create or replace function private.eh_resp(resp uuid, cri uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.responsaveis where responsavel = resp and crianca = cri) $$;

create or replace function private.amigos(x uuid, y uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.amizades where a = least(x, y) and b = greatest(x, y) and ativa) $$;

-- A criança está dentro de um horário bloqueado agora?
create or replace function private.bloqueado(cri uuid, quando timestamp default null) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  t timestamp := coalesce(quando, private.agora_sp());
  hoje int := extract(dow from t)::int;
  ontem int := (extract(dow from t)::int + 6) % 7;
  hora time := t::time;
  r jsonb; ini time; fim time; dias int[];
begin
  if coalesce(private.papel(cri), '') <> 'crianca' then return false; end if;
  for r in select jsonb_array_elements(coalesce((select regras from public.horarios where crianca = cri), '[]'::jsonb)) loop
    begin
      ini := (r->>'i')::time; fim := (r->>'f')::time;
      dias := array(select jsonb_array_elements_text(r->'d')::int);
    exception when others then continue;
    end;
    if ini < fim then
      if hoje = any(dias) and hora >= ini and hora < fim then return true; end if;
    else -- passa da meia-noite (ou dia inteiro, se ini = fim)
      if hoje = any(dias) and hora >= ini then return true; end if;
      if ontem = any(dias) and hora < fim then return true; end if;
    end if;
  end loop;
  return false;
end $$;

-- Os dois podem se ver (achar aparelhos/chaves)? Não olha o horário.
create or replace function private.pode_ver(de uuid, para uuid) returns boolean
language plpgsql stable security definer set search_path = '' as $$
begin
  if de is null or para is null then return false; end if;
  if de = para then return true; end if;
  -- responsável e o próprio filho sempre se veem (mesmo pendente ou suspenso)
  if private.eh_resp(de, para) or private.eh_resp(para, de) then return true; end if;
  if not private.ativo(de) or not private.ativo(para) then return false; end if;
  if private.papel(de) = 'responsavel' and private.papel(para) = 'responsavel' then return true; end if;
  return private.amigos(de, para);
end $$;

-- Pode mandar mensagem agora? Igual a pode_ver, mais o horário de uso.
create or replace function private.pode_falar(de uuid, para uuid) returns boolean
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.pode_ver(de, para) then return false; end if;
  if de = para or private.eh_resp(de, para) or private.eh_resp(para, de) then return true; end if;
  if private.bloqueado(de) then return false; end if;
  return true;
end $$;

create or replace function private.pode_enviar(dev uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select private.pode_falar(auth.uid(), d.user_id) from public.devices d where d.id = dev), false) $$;

create or replace function private.uid_por_nome(n text) returns uuid
language sql stable security definer set search_path = '' as $$
  select user_id from public.profiles where username_hash = private.uhash(n) $$;

create or replace function private.nome_de(u uuid) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce(nome, 'Conta sem nome') from public.profiles where user_id = u $$;

create or replace function private.gerar_codigo(n int) returns text
language sql volatile set search_path = '' as $$
  select string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', (get_byte(b, i) % 32) + 1, 1), '')
  from (select extensions.gen_random_bytes(n) b) x, generate_series(0, n - 1) i $$;

create or replace function private.hash_codigo(c text) returns text
language sql immutable set search_path = '' as $$
  select encode(extensions.digest(upper(regexp_replace(coalesce(c, ''), '\s', '', 'g')), 'sha256'), 'hex') $$;

-- Os convites antigos foram gravados com upper(trim(c)); os novos usam o mesmo formato.
create or replace function private.hash_convite(c text) returns text
language sql immutable set search_path = '' as $$
  select encode(extensions.digest(upper(trim(coalesce(c, ''))), 'sha256'), 'hex') $$;

-- =====================================================================
-- Regras de acesso (RLS)
-- =====================================================================
drop policy if exists "entregar" on public.envelopes;
create policy "entregar" on public.envelopes for insert to authenticated
  with check ((select private.pode_enviar(recipient_device)));

drop policy if exists "ver chaves" on public.devices;
create policy "ver chaves" on public.devices for select to authenticated
  using (user_id = (select auth.uid()) or private.pode_ver((select auth.uid()), user_id));

drop policy if exists "admin ve convites" on public.invites;
drop policy if exists "responsavel ve convites que criou" on public.invites;
create policy "responsavel ve convites que criou" on public.invites for select to authenticated
  using (created_by = (select auth.uid()) or (select private.is_admin()));

-- Quem pode ser achado pelo nome ou id: só quem já tem vínculo/amizade.
create or replace function public.find_user(p_username text)
returns table(user_id uuid, device_id uuid, public_key text)
language sql stable security definer set search_path = '' as $$
  select d.user_id, d.id, d.public_key from public.profiles p join public.devices d on d.user_id = p.user_id
  where p.username_hash = private.uhash(p_username) and private.pode_ver(auth.uid(), p.user_id) $$;

create or replace function public.find_devices(p_uid uuid)
returns table(user_id uuid, device_id uuid, public_key text)
language sql stable security definer set search_path = '' as $$
  select d.user_id, d.id, d.public_key from public.devices d
  where d.user_id = p_uid and private.pode_ver(auth.uid(), p_uid) $$;

-- Administrador agora é um responsável marcado como admin.
create or replace function private.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select is_admin and papel = 'responsavel' and status = 'ativo' from public.profiles where user_id = auth.uid()), false) $$;

-- Quem pode redefinir senha / mudar nome de outra pessoa (usado pelas edge functions).
create or replace function public.bag3r_pode_administrar(p_caller uuid, p_alvo uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_caller is not null and p_alvo is not null and (
    private.eh_resp(p_caller, p_alvo)
    or coalesce((select is_admin and papel = 'responsavel' and status = 'ativo' from public.profiles where user_id = p_caller), false)) $$;

-- =====================================================================
-- Cadastro
-- =====================================================================
create or replace function public.bag3r_check(p_username text, p_invite text)
returns text language plpgsql security definer set search_path = '' as $$
declare tem_convite boolean := exists(select 1 from public.invites where code_hash = private.hash_convite(p_invite) and used_by is null and expires_at > now());
begin
  if not private.nome_ok(p_username) then raise exception 'nome_invalido'; end if;
  if exists(select 1 from public.profiles where username_hash = private.uhash(p_username)) then raise exception 'nome_em_uso'; end if;
  -- Sem convite só se o sistema estiver vazio (primeira conta = responsável administrador).
  if not tem_convite and (trim(coalesce(p_invite, '')) <> '' or exists(select 1 from public.profiles)) then raise exception 'convite_invalido'; end if;
  return public.bag3r_email(p_username);
end $$;

create or replace function public.bag3r_register(p_user uuid, p_username text, p_invite text, p_public_key text, p_platform text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare inv public.invites; dev uuid; v_papel text := 'crianca'; v_status text := 'pendente'; v_admin boolean := false;
begin
  update public.invites set used_by = p_user, used_at = now()
   where code_hash = private.hash_convite(p_invite) and used_by is null and expires_at > now()
   returning * into inv;
  if inv.code_hash is null then
    if trim(coalesce(p_invite, '')) <> '' or exists(select 1 from public.profiles) then raise exception 'convite_invalido'; end if;
    v_papel := 'responsavel'; v_status := 'ativo'; v_admin := true;
  elsif inv.tipo in ('responsavel', 'coresp') then
    v_papel := 'responsavel'; v_status := 'ativo'; v_admin := inv.admin;
  end if;
  insert into public.profiles(user_id, username_hash, is_admin, papel, status, nome)
  values (p_user, private.uhash(p_username), v_admin, v_papel, v_status, regexp_replace(trim(p_username), '\s+', ' ', 'g'));
  -- convite de filho: já fica ligado ao responsável, mas ele ainda confirma no painel
  if inv.tipo = 'crianca' and inv.responsavel is not null then
    insert into public.responsaveis(crianca, responsavel) values (p_user, inv.responsavel);
  end if;
  -- convite de co-responsável: passa a cuidar dos mesmos filhos de quem convidou
  if inv.tipo = 'coresp' and inv.responsavel is not null then
    insert into public.responsaveis(crianca, responsavel)
    select crianca, p_user from public.responsaveis where responsavel = inv.responsavel
    on conflict do nothing;
  end if;
  insert into public.devices(user_id, public_key, platform) values (p_user, p_public_key, p_platform) returning id into dev;
  return dev;
end $$;

create or replace function public.bag3r_rename_save(p_uid uuid, p_new text) returns void
language sql security definer set search_path = '' as $$
  update public.profiles set username_hash = private.uhash(p_new), nome = regexp_replace(trim(p_new), '\s+', ' ', 'g') where user_id = p_uid $$;

-- Contas antigas não tinham o nome guardado; o app manda e o servidor confere pelo hash.
create or replace function public.bag3r_definir_nome(p_nome text) returns boolean
language sql security definer set search_path = '' as $$
  with u as (update public.profiles set nome = regexp_replace(trim(p_nome), '\s+', ' ', 'g')
    where user_id = auth.uid() and username_hash = private.uhash(p_nome) and nome is distinct from regexp_replace(trim(p_nome), '\s+', ' ', 'g') returning 1)
  select exists(select 1 from u) $$;

-- =====================================================================
-- Estado da própria conta
-- =====================================================================
create or replace function public.bag3r_estado() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'papel', p.papel, 'status', p.status, 'admin', p.is_admin and p.papel = 'responsavel', 'nome', p.nome,
    'bloqueado', private.bloqueado(p.user_id),
    'horarios', coalesce((select regras from public.horarios where crianca = p.user_id), '[]'::jsonb),
    'responsaveis', coalesce((select jsonb_agg(jsonb_build_object('id', r.responsavel, 'nome', private.nome_de(r.responsavel)))
                              from public.responsaveis r where r.crianca = p.user_id), '[]'::jsonb),
    'filhos', coalesce((select jsonb_agg(jsonb_build_object('id', r.crianca, 'nome', private.nome_de(r.crianca)))
                        from public.responsaveis r where r.responsavel = p.user_id), '[]'::jsonb),
    'amigos', coalesce((select jsonb_agg(jsonb_build_object('id', case when z.a = p.user_id then z.b else z.a end,
                                   'nome', private.nome_de(case when z.a = p.user_id then z.b else z.a end), 'ativa', z.ativa))
                        from public.amizades z where p.user_id in (z.a, z.b)), '[]'::jsonb))
  from public.profiles p where p.user_id = auth.uid() $$;

-- =====================================================================
-- Vínculo de um filho por código (para contas criadas com convite antigo)
-- =====================================================================
create or replace function public.bag3r_gerar_vinculo() returns text
language plpgsql security definer set search_path = '' as $$
declare c text := private.gerar_codigo(6);
begin
  if coalesce(private.papel(auth.uid()), '') <> 'crianca' then raise exception 'apenas_crianca'; end if;
  update public.profiles set vinculo_hash = private.hash_codigo(c), vinculo_expira = now() + interval '30 minutes', vinculo_tentativas = 0
   where user_id = auth.uid();
  return c;
end $$;

create or replace function public.bag3r_vincular(p_nome text, p_codigo text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); alvo public.profiles;
begin
  if private.papel(me) <> 'responsavel' or not private.ativo(me) then raise exception 'apenas_responsavel'; end if;
  select * into alvo from public.profiles where username_hash = private.uhash(p_nome) and papel = 'crianca';
  if alvo.user_id is null or alvo.vinculo_hash is null or alvo.vinculo_expira < now() or alvo.vinculo_tentativas >= 5 then
    raise exception 'codigo_invalido';
  end if;
  if alvo.vinculo_hash <> private.hash_codigo(p_codigo) then
    update public.profiles set vinculo_tentativas = vinculo_tentativas + 1 where user_id = alvo.user_id;
    return jsonb_build_object('ok', false);
  end if;
  insert into public.responsaveis(crianca, responsavel) values (alvo.user_id, me) on conflict do nothing;
  update public.profiles set status = case when status = 'pendente' then 'ativo' else status end,
         vinculo_hash = null, vinculo_expira = null, vinculo_tentativas = 0
   where user_id = alvo.user_id;
  return jsonb_build_object('ok', true, 'id', alvo.user_id, 'nome', private.nome_de(alvo.user_id));
end $$;

-- =====================================================================
-- Painel do responsável
-- =====================================================================
create or replace function private.exige_resp_de(cri uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.eh_resp(auth.uid(), cri) or not private.ativo(auth.uid()) then raise exception 'nao_e_seu_filho'; end if;
end $$;

create or replace function public.bag3r_definir_status(p_crianca uuid, p_status text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.exige_resp_de(p_crianca);
  if p_status not in ('ativo', 'suspenso') then raise exception 'status_invalido'; end if;
  update public.profiles set status = p_status where user_id = p_crianca and papel = 'crianca';
end $$;

create or replace function public.bag3r_definir_horarios(p_crianca uuid, p_regras jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.exige_resp_de(p_crianca);
  if jsonb_typeof(p_regras) <> 'array' or jsonb_array_length(p_regras) > 20 then raise exception 'regras_invalidas'; end if;
  insert into public.horarios(crianca, regras, updated_at, updated_by) values (p_crianca, p_regras, now(), auth.uid())
  on conflict (crianca) do update set regras = excluded.regras, updated_at = now(), updated_by = auth.uid();
end $$;

create or replace function public.bag3r_desvincular(p_crianca uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.exige_resp_de(p_crianca);
  if (select count(*) from public.responsaveis where crianca = p_crianca) <= 1 then raise exception 'ultimo_responsavel'; end if;
  delete from public.responsaveis where crianca = p_crianca and responsavel = auth.uid();
end $$;

create or replace function public.bag3r_painel() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if private.papel(me) <> 'responsavel' then raise exception 'apenas_responsavel'; end if;
  return jsonb_build_object(
    'filhos', coalesce((select jsonb_agg(f order by f->>'nome') from (
      select jsonb_build_object(
        'id', p.user_id, 'nome', coalesce(p.nome, 'Conta sem nome'), 'status', p.status, 'criado', p.created_at,
        'bloqueado', private.bloqueado(p.user_id),
        'horarios', coalesce((select regras from public.horarios where crianca = p.user_id), '[]'::jsonb),
        'responsaveis', (select jsonb_agg(private.nome_de(r2.responsavel)) from public.responsaveis r2 where r2.crianca = p.user_id),
        'aparelhos', coalesce((select jsonb_agg(jsonb_build_object('plataforma', d.platform, 'visto', d.last_seen, 'desde', d.created_at) order by d.last_seen desc)
                               from public.devices d where d.user_id = p.user_id), '[]'::jsonb),
        'uso', coalesce((select jsonb_agg(jsonb_build_object('dia', u.dia, 'envios', u.envios) order by u.dia)
                         from public.uso_diario u where u.user_id = p.user_id and u.dia > (private.agora_sp())::date - 14), '[]'::jsonb),
        'amigos', coalesce((select jsonb_agg(jsonb_build_object(
                    'id', o.id, 'nome', private.nome_de(o.id), 'ativa', z.ativa,
                    'ok_meu_lado', case when z.a = p.user_id then z.ok_a else z.ok_b end,
                    'ok_outro_lado', case when z.a = p.user_id then z.ok_b else z.ok_a end,
                    'pedido_por', private.nome_de(z.pedido_por), 'desde', z.created_at,
                    'responsaveis_do_outro', (select jsonb_agg(private.nome_de(r3.responsavel)) from public.responsaveis r3 where r3.crianca = o.id))
                    order by z.ativa, private.nome_de(o.id))
                  from public.amizades z cross join lateral (select case when z.a = p.user_id then z.b else z.a end id) o
                  where p.user_id in (z.a, z.b)), '[]'::jsonb)
      ) f
      from public.responsaveis r join public.profiles p on p.user_id = r.crianca
      where r.responsavel = me) x), '[]'::jsonb),
    'convites', coalesce((select jsonb_agg(jsonb_build_object('tipo', i.tipo, 'expira', i.expires_at, 'usado', i.used_by is not null,
                                                           'usado_por', private.nome_de(i.used_by)) order by i.expires_at desc)
                          from public.invites i where i.created_by = me and i.expires_at > now() - interval '30 days'), '[]'::jsonb));
end $$;

-- Gera um convite. 'crianca': para um filho seu. 'coresp': para o outro responsável
-- dos seus filhos. 'responsavel': para outra família (só administrador).
create or replace function public.bag3r_gerar_convite(p_tipo text) returns text
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); c text := 'BAG3R-' || private.gerar_codigo(4) || '-' || private.gerar_codigo(4);
begin
  if private.papel(me) <> 'responsavel' or not private.ativo(me) then raise exception 'apenas_responsavel'; end if;
  if p_tipo not in ('crianca', 'coresp', 'responsavel') then raise exception 'tipo_invalido'; end if;
  if p_tipo = 'responsavel' and not private.is_admin() then raise exception 'apenas_admin'; end if;
  if (select count(*) from public.invites where created_by = me and used_by is null and expires_at > now()) >= 10 then
    raise exception 'convites_demais';
  end if;
  insert into public.invites(code_hash, created_by, expires_at, tipo, responsavel)
  values (private.hash_convite(c), me, now() + interval '7 days', p_tipo, me);
  return c;
end $$;

-- Convites antigos (códigos em lote): continuam existindo, só para o administrador,
-- e quem entrar com eles fica pendente até um responsável vincular.
create or replace function public.importar_convites(codigos text[], dias integer default 50) returns integer
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if not private.is_admin() then raise exception 'apenas administrador'; end if;
  insert into public.invites(code_hash, created_by, expires_at)
  select private.hash_convite(c), auth.uid(), now() + make_interval(days => least(greatest(dias, 1), 365))
  from unnest(codigos) c where trim(c) <> ''
  on conflict (code_hash) do nothing;
  get diagnostics n = row_count; return n;
end $$;

-- =====================================================================
-- Amizades
-- =====================================================================
-- Pedido feito pela própria criança (p_crianca nulo) ou por um responsável em nome do filho.
create or replace function public.bag3r_pedir_amizade(p_nome text, p_crianca uuid default null) returns text
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); quem uuid := coalesce(p_crianca, auth.uid()); outro uuid; x uuid; y uuid; pelo_resp boolean := false;
begin
  if p_crianca is not null then perform private.exige_resp_de(p_crianca); pelo_resp := true; end if;
  if private.papel(quem) <> 'crianca' or not private.ativo(quem) then raise exception 'conta_nao_ativa'; end if;
  outro := private.uid_por_nome(p_nome);
  if outro is null or outro = quem or private.papel(outro) <> 'crianca' or not private.ativo(outro) then
    return 'nao_encontrado';
  end if;
  x := least(quem, outro); y := greatest(quem, outro);
  if exists(select 1 from public.amizades where a = x and b = y) then
    if pelo_resp then
      update public.amizades set ok_a = case when a = quem then true else ok_a end, ok_a_por = case when a = quem then me else ok_a_por end,
                                 ok_b = case when b = quem then true else ok_b end, ok_b_por = case when b = quem then me else ok_b_por end
       where a = x and b = y;
    end if;
    return case when private.amigos(x, y) then 'ja_amigos' else 'ja_pedido' end;
  end if;
  insert into public.amizades(a, b, pedido_por, ok_a, ok_b, ok_a_por, ok_b_por)
  values (x, y, quem,
          pelo_resp and x = quem, pelo_resp and y = quem,
          case when pelo_resp and x = quem then me end, case when pelo_resp and y = quem then me end);
  return 'pedido';
end $$;

-- O responsável aprova/recusa pelo lado do seu filho.
create or replace function public.bag3r_responder_amizade(p_crianca uuid, p_outro uuid, p_aprovar boolean) returns text
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); x uuid := least(p_crianca, p_outro); y uuid := greatest(p_crianca, p_outro);
begin
  perform private.exige_resp_de(p_crianca);
  if not exists(select 1 from public.amizades where a = x and b = y) then raise exception 'nao_encontrado'; end if;
  if not p_aprovar then delete from public.amizades where a = x and b = y; return 'removida'; end if;
  update public.amizades set
    ok_a = case when a = p_crianca then true else ok_a end, ok_a_por = case when a = p_crianca then me else ok_a_por end,
    ok_b = case when b = p_crianca then true else ok_b end, ok_b_por = case when b = p_crianca then me else ok_b_por end
   where a = x and b = y;
  return case when private.amigos(x, y) then 'ativa' else 'aguardando_outro' end;
end $$;

-- A própria criança também pode desfazer uma amizade (ou cancelar um pedido).
create or replace function public.bag3r_desfazer_amizade(p_outro uuid) returns void
language sql security definer set search_path = '' as $$
  delete from public.amizades where a = least(auth.uid(), p_outro) and b = greatest(auth.uid(), p_outro) $$;

-- =====================================================================
-- Contagem de uso e avisos fora do horário
-- =====================================================================
create or replace function private.contar_envio() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null and exists(select 1 from novos where kind = 'm') then
    insert into public.uso_diario(user_id, dia, envios) values (auth.uid(), (private.agora_sp())::date, 1)
    on conflict (user_id, dia) do update set envios = public.uso_diario.envios + 1;
  end if;
  return null;
end $$;
drop trigger if exists contar_envio on public.envelopes;
create trigger contar_envio after insert on public.envelopes referencing new table as novos
  for each statement execute function private.contar_envio();

create or replace function private.ao_chegar_envelope() returns trigger
language plpgsql security definer set search_path = '' as $$
declare dono uuid := (select user_id from public.devices where id = new.recipient_device);
begin
  -- fora do horário de uso a criança não recebe aviso (só dos próprios responsáveis)
  if private.bloqueado(dono) and not private.eh_resp(auth.uid(), dono) then return new; end if;
  if exists(select 1 from public.push_subs where device_id = new.recipient_device) then
    perform net.http_post(
      url := 'https://kilrigxkhxhuqxdwenqn.supabase.co/functions/v1/avisar',
      headers := jsonb_build_object('Content-Type','application/json','x-aviso',(select decrypted_secret from vault.decrypted_secrets where name = 'bag3r_avisar')),
      body := jsonb_build_object('device', new.recipient_device, 'kind', new.kind));
  end if;
  return new;
end $$;

-- =====================================================================
-- Permissões das funções
-- =====================================================================
do $$
declare f text;
begin
  foreach f in array array[
    'bag3r_estado()', 'bag3r_definir_nome(text)', 'bag3r_gerar_vinculo()', 'bag3r_vincular(text,text)',
    'bag3r_definir_status(uuid,text)', 'bag3r_definir_horarios(uuid,jsonb)', 'bag3r_desvincular(uuid)', 'bag3r_painel()',
    'bag3r_gerar_convite(text)', 'bag3r_pedir_amizade(text,uuid)', 'bag3r_responder_amizade(uuid,uuid,boolean)',
    'bag3r_desfazer_amizade(uuid)', 'find_user(text)', 'find_devices(uuid)', 'importar_convites(text[],integer)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
  foreach f in array array['bag3r_pode_administrar(uuid,uuid)', 'bag3r_check(text,text)', 'bag3r_register(uuid,text,text,text,text)', 'bag3r_rename_save(uuid,text)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
  end loop;
end $$;
