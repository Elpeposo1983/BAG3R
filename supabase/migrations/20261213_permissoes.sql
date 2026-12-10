-- Bag3r 7.3: o responsável autoriza (ou não) a câmera nas videochamadas e a criação de figurinhas/GIFs.
-- Sem escolha do responsável, fica liberado (como era antes).

create table if not exists public.permissoes (
  crianca uuid primary key references auth.users on delete cascade,
  camera boolean not null default true,
  figurinhas boolean not null default true,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users on delete set null
);
alter table public.permissoes enable row level security;
revoke all on public.permissoes from anon, authenticated;

create or replace function private.permissoes_de(u uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('camera', coalesce((select camera from public.permissoes where crianca = u), true),
                            'figurinhas', coalesce((select figurinhas from public.permissoes where crianca = u), true)) $$;

create or replace function public.bag3r_definir_permissao(p_crianca uuid, p_chave text, p_valor boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform private.exige_resp_de(p_crianca);
  if p_chave not in ('camera', 'figurinhas') or p_valor is null then raise exception 'permissao_invalida'; end if;
  insert into public.permissoes(crianca, updated_by) values (p_crianca, auth.uid()) on conflict (crianca) do nothing;
  if p_chave = 'camera' then update public.permissoes set camera = p_valor, updated_at = now(), updated_by = auth.uid() where crianca = p_crianca;
  else update public.permissoes set figurinhas = p_valor, updated_at = now(), updated_by = auth.uid() where crianca = p_crianca; end if;
  return private.permissoes_de(p_crianca);
end $$;

create or replace function public.bag3r_estado() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'papel', p.papel, 'status', p.status, 'admin', p.is_admin and p.papel = 'responsavel', 'nome', p.nome,
    'bloqueado', private.bloqueado(p.user_id),
    'permissoes', private.permissoes_de(p.user_id),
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
        'permissoes', private.permissoes_de(p.user_id),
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

create or replace function public.bag3r_chamada_video(p_outro uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); n int; dev uuid; txt text;
begin
  -- só criança ligando para outra criança (com responsável não precisa avisar)
  if private.papel(me) = 'crianca' and not (private.permissoes_de(me)->>'camera')::boolean then raise exception 'camera_bloqueada'; end if;
  if private.papel(me) <> 'crianca' or private.papel(p_outro) <> 'crianca' then return 0; end if;
  if not private.pode_falar(me, p_outro) then raise exception 'nao_pode'; end if;
  -- várias tentativas seguidas para a mesma criança viram um aviso só
  if exists(select 1 from public.alertas where tipo = 'chamada' and acionado_por = me and outro = p_outro and criado_em > now() - interval '3 minutes') then return 0; end if;
  if (select count(*) from public.alertas where tipo = 'chamada' and acionado_por = me and criado_em > now() - interval '1 hour') >= 60 then return 0; end if;
  txt := coalesce(private.nome_de(me), 'Seu filho') || ' iniciou uma chamada de vídeo com ' || coalesce(private.nome_de(p_outro), 'outra criança') || '.';
  insert into public.alertas(responsavel, crianca, acionado_por, outro, tipo)
    select distinct r.responsavel, r.crianca, me, p_outro, 'chamada' from public.responsaveis r where r.crianca in (me, p_outro);
  get diagnostics n = row_count;
  for dev in select distinct d.id from public.responsaveis r join public.devices d on d.user_id = r.responsavel
              where r.crianca in (me, p_outro) loop
    perform private.avisar_aparelho(dev, 'chamada', txt);
  end loop;
  return n;
end $$;

do $$
begin
  revoke all on function private.permissoes_de(uuid) from public, anon, authenticated;
  revoke all on function public.bag3r_definir_permissao(uuid, text, boolean) from public, anon;
  grant execute on function public.bag3r_definir_permissao(uuid, text, boolean) to authenticated;
end $$;
