-- Bag3r 7.2: os responsáveis são avisados quando uma criança inicia videochamada com outra criança.
-- Aviso: "<criança> iniciou uma chamada de vídeo com <outra criança>." para os responsáveis das duas.

alter table public.alertas add column if not exists tipo text not null default 'mostrar' check (tipo in ('mostrar', 'chamada'));
alter table public.alertas add column if not exists outro uuid references auth.users on delete set null;

create or replace function private.avisar_aparelho(dev uuid, tipo text, texto text default null) returns void
language sql security definer set search_path = '' as $$
  select net.http_post(
    url := 'https://kilrigxkhxhuqxdwenqn.supabase.co/functions/v1/avisar',
    headers := jsonb_build_object('Content-Type','application/json','x-aviso',(select decrypted_secret from vault.decrypted_secrets where name = 'bag3r_avisar')),
    body := jsonb_build_object('device', dev, 'tipo', tipo, 'texto', texto))
  where exists(select 1 from public.push_subs where device_id = dev) $$;
drop function if exists private.avisar_aparelho(uuid, text);

create or replace function public.bag3r_chamada_video(p_outro uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); n int; dev uuid; txt text;
begin
  -- só criança ligando para outra criança (com responsável não precisa avisar)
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

-- o limite do botão "Mostrar" conta só os avisos dele
create or replace function public.bag3r_alerta_mostrar(p_participantes uuid[]) returns int
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); n int; dev uuid; envolvidas uuid[];
begin
  if private.papel(me) <> 'crianca' or not private.ativo(me) then raise exception 'apenas_crianca'; end if;
  if (select count(*) from public.alertas where tipo = 'mostrar' and acionado_por = me and criado_em > now() - interval '1 hour') >= 40 then
    raise exception 'alertas_demais';
  end if;
  envolvidas := array[me] || coalesce((select array_agg(x) from (
      select distinct x from unnest(coalesce(p_participantes, '{}'::uuid[])) x
       where x <> me and private.papel(x) = 'crianca' and private.pode_ver(me, x) limit 100) t), '{}'::uuid[]);
  insert into public.alertas(responsavel, crianca, acionado_por, tipo)
    select distinct r.responsavel, r.crianca, me, 'mostrar' from public.responsaveis r where r.crianca = any(envolvidas);
  get diagnostics n = row_count;
  for dev in select distinct d.id from public.responsaveis r join public.devices d on d.user_id = r.responsavel
              where r.crianca = any(envolvidas) loop
    perform private.avisar_aparelho(dev, 'alerta');
  end loop;
  return n;
end $$;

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

-- lista de avisos: no "Mostrar" nunca diz quem apertou; na chamada diz quem ligou para quem
create or replace function public.bag3r_alertas() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'tipo', a.tipo, 'crianca', private.nome_de(a.crianca), 'em', a.criado_em, 'lido', a.lido,
           'texto', case when a.tipo = 'chamada'
             then coalesce(private.nome_de(a.acionado_por), 'Seu filho') || ' iniciou uma chamada de vídeo com ' || coalesce(private.nome_de(a.outro), 'outra criança') || '.'
             else 'O botão “Mostrar pro responsável” foi acionado em uma conversa de que ' || coalesce(private.nome_de(a.crianca), 'seu filho') || ' faz parte.' end)
         order by a.criado_em desc, a.id desc), '[]'::jsonb)
    from (select * from public.alertas where responsavel = auth.uid() order by criado_em desc, id desc limit 50) a $$;

do $$
begin
  revoke all on function public.bag3r_chamada_video(uuid) from public, anon;
  grant execute on function public.bag3r_chamada_video(uuid) to authenticated;
  revoke all on function private.avisar_aparelho(uuid, text, text) from public, anon, authenticated;
  revoke all on function private.relatorio_do_dia() from public, anon, authenticated;
end $$;
