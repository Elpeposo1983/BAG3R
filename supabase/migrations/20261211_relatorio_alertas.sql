-- Bag3r 7.1: relatório diário para os responsáveis e alerta do "Mostrar pro responsável".
--
-- O servidor continua sem ler nada: ele só já sabia de que conta para qual aparelho cada
-- envelope cifrado vai. Agora guarda um resumo disso para as contas de CRIANÇA:
-- com quem falou em cada dia, quantas mensagens enviou e recebeu e em quais faixas de 5 minutos
-- houve conversa (para estimar o tempo). Nada disso inclui conteúdo. Some depois de 31 dias.

create table if not exists public.conversa_dia (
  crianca uuid not null references auth.users on delete cascade,
  outro uuid not null references auth.users on delete cascade,
  dia date not null,
  enviadas int not null default 0,
  recebidas int not null default 0,
  primeira timestamptz not null default now(),
  ultima timestamptz not null default now(),
  primary key (crianca, dia, outro)
);
create table if not exists public.conversa_faixa (
  crianca uuid not null references auth.users on delete cascade,
  outro uuid not null references auth.users on delete cascade,
  dia date not null,
  faixa smallint not null, -- minuto do dia / 5 (0..287), hora de Brasília
  primary key (crianca, dia, outro, faixa)
);
alter table public.conversa_dia enable row level security;
alter table public.conversa_faixa enable row level security;
revoke all on public.conversa_dia, public.conversa_faixa from anon, authenticated;

-- Alerta para os responsáveis: não diz quem apertou nem qual conversa, só o filho envolvido.
create table if not exists public.alertas (
  id bigint generated always as identity primary key,
  responsavel uuid not null references auth.users on delete cascade,
  crianca uuid not null references auth.users on delete cascade,
  acionado_por uuid references auth.users on delete set null, -- só para limitar abuso; nunca é mostrado
  criado_em timestamptz not null default now(),
  lido boolean not null default false
);
create index if not exists alertas_resp on public.alertas(responsavel, lido, criado_em desc);
alter table public.alertas enable row level security;
revoke all on public.alertas from anon, authenticated;

-- =====================================================================
-- Contagem: agora também por contato (só para crianças)
-- =====================================================================
create or replace function private.contar_envio() returns trigger
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); agora timestamp := private.agora_sp(); d date; f smallint;
begin
  if me is null then return null; end if;
  d := agora::date; f := ((extract(hour from agora) * 60 + extract(minute from agora)) / 5)::smallint;
  if exists(select 1 from novos where kind = 'm') then
    insert into public.uso_diario(user_id, dia, envios) values (me, d, 1)
    on conflict (user_id, dia) do update set envios = public.uso_diario.envios + 1;
  end if;
  -- uma linha por pessoa que recebeu (mensagem de grupo conta para cada membro)
  with alvo as (
    select dv.user_id outro, bool_or(n.kind = 'm') msg
      from novos n join public.devices dv on dv.id = n.recipient_device
     where n.kind in ('m', 'c') and dv.user_id <> me
     group by dv.user_id),
  pares as (
    select me crianca, a.outro, (a.msg)::int env, 0 rec from alvo a where private.papel(me) = 'crianca'
    union all
    select a.outro, me, 0, (a.msg)::int from alvo a where private.papel(a.outro) = 'crianca'),
  dia as (
    insert into public.conversa_dia(crianca, outro, dia, enviadas, recebidas)
    select crianca, outro, d, env, rec from pares
    on conflict (crianca, dia, outro) do update
      set enviadas = public.conversa_dia.enviadas + excluded.enviadas,
          recebidas = public.conversa_dia.recebidas + excluded.recebidas, ultima = now())
  insert into public.conversa_faixa(crianca, outro, dia, faixa)
  select crianca, outro, d, f from pares on conflict do nothing;
  -- faxina de vez em quando
  if random() < 0.01 then
    delete from public.conversa_dia where dia < d - 31;
    delete from public.conversa_faixa where dia < d - 31;
    delete from public.alertas where criado_em < now() - interval '90 days';
  end if;
  return null;
end $$;

-- =====================================================================
-- Relatório diário de um filho (só os responsáveis dele)
-- =====================================================================
create or replace function public.bag3r_relatorio(p_crianca uuid, p_dias int default 7) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare hoje date := (private.agora_sp())::date;
begin
  perform private.exige_resp_de(p_crianca);
  return coalesce((select jsonb_agg(x order by x->>'dia' desc) from (
    select jsonb_build_object(
      'dia', c.dia,
      'minutos', (select count(distinct faixa) * 5 from public.conversa_faixa q where q.crianca = p_crianca and q.dia = c.dia),
      'pessoas', jsonb_agg(jsonb_build_object(
          'id', c.outro, 'nome', coalesce(private.nome_de(c.outro), 'Conta sem nome'),
          'papel', private.papel(c.outro),
          'enviadas', c.enviadas, 'recebidas', c.recebidas,
          'minutos', (select count(*) * 5 from public.conversa_faixa q where q.crianca = p_crianca and q.dia = c.dia and q.outro = c.outro),
          'de', to_char(c.primeira at time zone 'America/Sao_Paulo', 'HH24:MI'),
          'ate', to_char(c.ultima at time zone 'America/Sao_Paulo', 'HH24:MI'))
        order by c.enviadas + c.recebidas desc)) x
    from public.conversa_dia c
    where c.crianca = p_crianca and c.dia > hoje - least(greatest(p_dias, 1), 31)
    group by c.dia) t), '[]'::jsonb);
end $$;

-- =====================================================================
-- "Mostrar pro responsável": avisa os responsáveis de todas as crianças da conversa
-- =====================================================================
create or replace function private.avisar_aparelho(dev uuid, tipo text) returns void
language sql security definer set search_path = '' as $$
  select net.http_post(
    url := 'https://kilrigxkhxhuqxdwenqn.supabase.co/functions/v1/avisar',
    headers := jsonb_build_object('Content-Type','application/json','x-aviso',(select decrypted_secret from vault.decrypted_secrets where name = 'bag3r_avisar')),
    body := jsonb_build_object('device', dev, 'tipo', tipo))
  where exists(select 1 from public.push_subs where device_id = dev) $$;

create or replace function public.bag3r_alerta_mostrar(p_participantes uuid[]) returns int
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); n int; dev uuid; envolvidas uuid[];
begin
  if private.papel(me) <> 'crianca' or not private.ativo(me) then raise exception 'apenas_crianca'; end if;
  if (select count(*) from public.alertas where acionado_por = me and criado_em > now() - interval '1 hour') >= 40 then
    raise exception 'alertas_demais';
  end if;
  -- crianças envolvidas: quem apertou + participantes que ela pode ver (amigos aprovados)
  envolvidas := array[me] || coalesce((select array_agg(x) from (
      select distinct x from unnest(coalesce(p_participantes, '{}'::uuid[])) x
       where x <> me and private.papel(x) = 'crianca' and private.pode_ver(me, x) limit 100) t), '{}'::uuid[]);
  insert into public.alertas(responsavel, crianca, acionado_por)
    select distinct r.responsavel, r.crianca, me from public.responsaveis r where r.crianca = any(envolvidas);
  get diagnostics n = row_count;
  for dev in select distinct d.id from public.responsaveis r join public.devices d on d.user_id = r.responsavel
              where r.crianca = any(envolvidas) loop
    perform private.avisar_aparelho(dev, 'alerta');
  end loop;
  return n;
end $$;

create or replace function public.bag3r_alertas() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'crianca', private.nome_de(a.crianca), 'em', a.criado_em, 'lido', a.lido)
                            order by a.criado_em desc), '[]'::jsonb)
    from (select * from public.alertas where responsavel = auth.uid() order by criado_em desc limit 50) a $$;

create or replace function public.bag3r_alertas_lidos() returns void
language sql security definer set search_path = '' as $$
  update public.alertas set lido = true where responsavel = auth.uid() and not lido $$;

-- estado da conta: responsáveis veem quantos alertas não lidos têm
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
                        from public.amizades z where p.user_id in (z.a, z.b)), '[]'::jsonb),
    'alertas', (select count(*) from public.alertas a where a.responsavel = p.user_id and not a.lido))
  from public.profiles p where p.user_id = auth.uid() $$;

-- Aviso de alerta: vai mesmo se o aparelho estiver aberto e sem o intervalo de 15 s.
create or replace function public.bag3r_aviso_alvos(p_secret text, p_device uuid, p_alerta boolean)
returns table(endpoint text, p256dh text, auth text)
language plpgsql security definer set search_path = '' as $$
begin
  if not coalesce(p_alerta, false) then return query select * from public.bag3r_aviso_alvos(p_secret, p_device); return; end if;
  if p_secret is distinct from (select decrypted_secret from vault.decrypted_secrets where name = 'bag3r_avisar') then raise exception 'nao_autorizado'; end if;
  return query update public.push_subs s set last_push = now() where s.device_id = p_device returning s.endpoint, s.p256dh, s.auth;
end $$;

-- Todo dia às 20h30 (Brasília) avisa os responsáveis cujos filhos conversaram hoje.
create or replace function private.relatorio_do_dia() returns int
language plpgsql security definer set search_path = '' as $$
declare dev uuid; n int := 0;
begin
  for dev in select distinct d.id from public.conversa_dia c
               join public.responsaveis r on r.crianca = c.crianca
               join public.devices d on d.user_id = r.responsavel
              where c.dia = (private.agora_sp())::date loop
    perform private.avisar_aparelho(dev, 'relatorio'); n := n + 1;
  end loop;
  return n;
end $$;

do $$
begin
  if exists(select 1 from pg_namespace where nspname = 'cron') then
    perform cron.unschedule('bag3r-relatorio') where exists(select 1 from cron.job where jobname = 'bag3r-relatorio');
    perform cron.schedule('bag3r-relatorio', '30 23 * * *', 'select private.relatorio_do_dia()');
  end if;
end $$;

do $$
declare f text;
begin
  foreach f in array array['bag3r_relatorio(uuid,integer)', 'bag3r_alerta_mostrar(uuid[])', 'bag3r_alertas()', 'bag3r_alertas_lidos()', 'bag3r_estado()'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
  execute 'revoke all on function public.bag3r_aviso_alvos(text,uuid,boolean) from public, anon, authenticated';
  execute 'revoke all on function private.avisar_aparelho(uuid,text) from public, anon, authenticated';
  execute 'revoke all on function private.relatorio_do_dia() from public, anon, authenticated';
end $$;
