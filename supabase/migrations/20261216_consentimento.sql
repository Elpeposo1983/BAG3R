-- Bag3r 7.6: consentimento dos responsáveis (LGPD art. 14) e aviso de privacidade.
-- 1. Uma criança só fala com amigos depois que pelo menos um responsável dela aceita o Termo de Consentimento
--    na versão atual. Com os próprios responsáveis ela sempre fala (para eles poderem resolver).
-- 2. O responsável pode revogar o consentimento a qualquer hora (a criança volta a só falar com os responsáveis).
-- 3. Cada pessoa registra que leu o Aviso de Privacidade.
-- 4. "Baixar meus dados" (LGPD art. 18): tudo o que o servidor guarda sobre a pessoa (e os filhos, se responsável).
-- 5. Prazos de guarda aplicados todo dia.

create or replace function private.versao_termos() returns text language sql immutable as $$ select '2026-12-10' $$;

create table if not exists public.consentimentos (
  crianca uuid not null references auth.users on delete cascade,
  responsavel uuid not null references auth.users on delete cascade,
  versao text not null,
  aceito_em timestamptz not null default now(),
  revogado_em timestamptz,
  primary key (crianca, responsavel, versao)
);
alter table public.consentimentos enable row level security;
revoke all on public.consentimentos from anon, authenticated;

alter table public.profiles add column if not exists privacidade_versao text;
alter table public.profiles add column if not exists privacidade_em timestamptz;

create or replace function private.tem_consentimento(c uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.consentimentos k join public.responsaveis r on r.crianca = k.crianca and r.responsavel = k.responsavel
                 where k.crianca = c and k.versao = private.versao_termos() and k.revogado_em is null) $$;

-- conta ativa = status ativo e, se for criança, com consentimento de um responsável
create or replace function private.ativo(u uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select p.status = 'ativo' and (p.papel <> 'crianca' or private.tem_consentimento(p.user_id))
                     from public.profiles p where p.user_id = u), false) $$;

create or replace function public.bag3r_consentir(p_crianca uuid, p_versao text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  perform private.exige_resp_de(p_crianca);
  if p_versao is distinct from private.versao_termos() then raise exception 'versao_antiga'; end if;
  insert into public.consentimentos(crianca, responsavel, versao) values (p_crianca, auth.uid(), p_versao)
  on conflict (crianca, responsavel, versao) do update set aceito_em = now(), revogado_em = null;
  return true;
end $$;

create or replace function public.bag3r_revogar_consentimento(p_crianca uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare r uuid; quem text := coalesce(private.nome_de(auth.uid()), 'Um responsável'); filho text;
begin
  perform private.exige_resp_de(p_crianca);
  filho := coalesce(private.nome_de(p_crianca), 'seu filho');
  update public.consentimentos set revogado_em = now() where crianca = p_crianca and responsavel = auth.uid() and revogado_em is null;
  for r in select responsavel from public.responsaveis where crianca = p_crianca and responsavel <> auth.uid() loop
    perform private.alertar(r, p_crianca, 'conta', quem || ' revogou o consentimento para ' || filho || ' usar o Bag3r.'
      || case when private.tem_consentimento(p_crianca) then ' O seu consentimento continua valendo.' else ' Enquanto ninguém consentir, ' || filho || ' só fala com os responsáveis.' end, auth.uid());
  end loop;
  return private.tem_consentimento(p_crianca);
end $$;

create or replace function public.bag3r_aceitar_privacidade(p_versao text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'nao_autorizado'; end if;
  if p_versao is distinct from private.versao_termos() then raise exception 'versao_antiga'; end if;
  update public.profiles set privacidade_versao = p_versao, privacidade_em = now() where user_id = auth.uid();
  return true;
end $$;

-- situação dos termos para quem está usando
create or replace function public.bag3r_termos() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'versao', private.versao_termos(),
    'privacidade_ok', p.privacidade_versao is not distinct from private.versao_termos(),
    'consentimento', case when p.papel = 'crianca' then private.tem_consentimento(p.user_id) end,
    'filhos', coalesce((select jsonb_agg(jsonb_build_object(
                 'id', r.crianca, 'nome', private.nome_de(r.crianca), 'tem', private.tem_consentimento(r.crianca),
                 'meu', exists(select 1 from public.consentimentos k where k.crianca = r.crianca and k.responsavel = p.user_id and k.versao = private.versao_termos() and k.revogado_em is null),
                 'em', (select max(k.aceito_em) from public.consentimentos k where k.crianca = r.crianca and k.responsavel = p.user_id and k.versao = private.versao_termos() and k.revogado_em is null))
                 order by private.nome_de(r.crianca))
               from public.responsaveis r where r.responsavel = p.user_id), '[]'::jsonb))
  from public.profiles p where p.user_id = auth.uid() $$;

-- dados de uma pessoa (uso interno do "baixar meus dados")
create or replace function private.dados_de(u uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'perfil', (select jsonb_build_object('nome', p.nome, 'papel', p.papel, 'status', p.status, 'administrador', p.is_admin, 'criado_em', p.created_at,
                                        'aviso_de_privacidade', jsonb_build_object('versao', p.privacidade_versao, 'em', p.privacidade_em))
                 from public.profiles p where p.user_id = u),
    'aparelhos', coalesce((select jsonb_agg(jsonb_build_object('plataforma', d.platform, 'desde', d.created_at, 'visto_por_ultimo', d.last_seen) order by d.created_at)
                 from public.devices d where d.user_id = u), '[]'::jsonb),
    'avisos_no_aparelho', (select count(*) from public.push_subs s join public.devices d on d.id = s.device_id where d.user_id = u),
    'mensagens_aguardando_entrega', jsonb_build_object('quantidade', (select count(*) from public.envelopes e join public.devices d on d.id = e.recipient_device where d.user_id = u),
                                                       'observacao', 'cifradas de ponta a ponta: o servidor não consegue ler'),
    'responsaveis', coalesce((select jsonb_agg(private.nome_de(r.responsavel)) from public.responsaveis r where r.crianca = u), '[]'::jsonb),
    'filhos', coalesce((select jsonb_agg(private.nome_de(r.crianca)) from public.responsaveis r where r.responsavel = u), '[]'::jsonb),
    'amizades', coalesce((select jsonb_agg(jsonb_build_object('com', private.nome_de(case when z.a = u then z.b else z.a end), 'ativa', z.ativa, 'pedido_por', private.nome_de(z.pedido_por), 'desde', z.created_at))
                 from public.amizades z where u in (z.a, z.b)), '[]'::jsonb),
    'horarios', (select h.regras from public.horarios h where h.crianca = u),
    'permissoes', case when private.papel(u) = 'crianca' then private.permissoes_de(u) end,
    'mensagens_enviadas_por_dia', coalesce((select jsonb_agg(jsonb_build_object('dia', x.dia, 'envios', x.envios) order by x.dia) from public.uso_diario x where x.user_id = u), '[]'::jsonb),
    'relatorio_de_conversas', coalesce((select jsonb_agg(jsonb_build_object('dia', c.dia, 'com', private.nome_de(c.outro), 'enviadas', c.enviadas, 'recebidas', c.recebidas) order by c.dia, private.nome_de(c.outro))
                 from public.conversa_dia c where c.crianca = u), '[]'::jsonb),
    'avisos_recebidos', coalesce((select jsonb_agg(jsonb_build_object('tipo', a.tipo, 'texto', a.texto, 'em', a.criado_em) order by a.criado_em) from public.alertas a where a.responsavel = u), '[]'::jsonb),
    'consentimentos', coalesce((select jsonb_agg(jsonb_build_object('crianca', private.nome_de(k.crianca), 'responsavel', private.nome_de(k.responsavel), 'versao', k.versao, 'aceito_em', k.aceito_em, 'revogado_em', k.revogado_em))
                 from public.consentimentos k where u in (k.crianca, k.responsavel)), '[]'::jsonb),
    'convites_gerados', coalesce((select jsonb_agg(jsonb_build_object('tipo', i.tipo, 'vence', i.expires_at, 'usado', i.used_by is not null)) from public.invites i where i.created_by = u), '[]'::jsonb)) $$;

create or replace function public.bag3r_meus_dados() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'nao_autorizado'; end if;
  if (select count(*) from public.tentativas where user_id = me and tipo = 'dados' and em > now() - interval '1 hour') >= 10 then raise exception 'tente_mais_tarde'; end if;
  insert into public.tentativas(user_id, tipo) values (me, 'dados');
  return jsonb_build_object(
    'gerado_em', now(),
    'observacao', 'Tudo o que o servidor do Bag3r guarda sobre esta conta. O conteúdo das conversas fica só nos aparelhos e é cifrado de ponta a ponta: o servidor não tem como ler.',
    'voce', private.dados_de(me),
    'seus_filhos', coalesce((select jsonb_agg(jsonb_build_object('nome', private.nome_de(r.crianca), 'dados', private.dados_de(r.crianca)))
                             from public.responsaveis r where r.responsavel = me), '[]'::jsonb));
end $$;

-- prazos de guarda
create or replace function private.retencao() returns void
language sql security definer set search_path = '' as $$
  delete from public.tentativas where em < now() - interval '7 days';
  delete from public.uso_diario where dia < (private.agora_sp())::date - 31;
  delete from public.conversa_dia where dia < (private.agora_sp())::date - 31;
  delete from public.conversa_faixa where dia < (private.agora_sp())::date - 31;
  delete from public.alertas where criado_em < now() - interval '90 days';
  delete from public.invites where used_by is null and expires_at < now() - interval '30 days';
$$;

do $$ begin
  if exists(select 1 from pg_namespace where nspname = 'cron') then
    perform cron.unschedule('bag3r-retencao') where exists(select 1 from cron.job where jobname = 'bag3r-retencao');
    perform cron.schedule('bag3r-retencao', '17 7 * * *', 'select private.retencao()');
  end if;
end $$;

do $$ begin
  revoke all on function private.retencao() from public, anon, authenticated;
  revoke all on function private.dados_de(uuid) from public, anon, authenticated;
  revoke all on function public.bag3r_consentir(uuid, text) from public, anon;
  revoke all on function public.bag3r_revogar_consentimento(uuid) from public, anon;
  revoke all on function public.bag3r_aceitar_privacidade(text) from public, anon;
  revoke all on function public.bag3r_termos() from public, anon;
  revoke all on function public.bag3r_meus_dados() from public, anon;
  grant execute on function public.bag3r_consentir(uuid, text), public.bag3r_revogar_consentimento(uuid), public.bag3r_aceitar_privacidade(text),
                            public.bag3r_termos(), public.bag3r_meus_dados() to authenticated;
end $$;
