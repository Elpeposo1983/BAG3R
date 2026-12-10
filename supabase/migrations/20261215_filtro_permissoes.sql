-- Bag3r 7.5: filtro de conteúdo (no aparelho), novas permissões e acesso só aos próprios filhos.
-- 1. Permissões: anexos (fotos, vídeos, arquivos, câmera), salvar fotos/vídeos no aparelho, gravar áudio.
-- 2. Filtro: o aparelho da criança barra mensagens ofensivas antes de enviar. O servidor só recebe a categoria
--    (nunca o texto) para avisar os responsáveis quando for o caso.
-- 3. Vincular filho por código só vale para criança SEM responsável. Quem já tem responsável recebe o
--    outro responsável pelo convite "Convidar o outro responsável" (feito por um responsável atual).
-- 4. Aviso de denúncia para o administrador não diz nomes de crianças de outras famílias.

-- 1. permissões
alter table public.permissoes add column if not exists anexos boolean not null default true;
alter table public.permissoes add column if not exists salvar boolean not null default true;
alter table public.permissoes add column if not exists audio boolean not null default true;

create or replace function private.permissoes_de(u uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'camera', coalesce(p.camera, true), 'figurinhas', coalesce(p.figurinhas, true), 'localizacao', coalesce(p.localizacao, true),
    'anexos', coalesce(p.anexos, true), 'salvar', coalesce(p.salvar, true), 'audio', coalesce(p.audio, true))
  from (select 1) x left join public.permissoes p on p.crianca = u $$;

create or replace function public.bag3r_definir_permissao(p_crianca uuid, p_chave text, p_valor boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform private.exige_resp_de(p_crianca);
  if p_chave not in ('camera', 'figurinhas', 'localizacao', 'anexos', 'salvar', 'audio') or p_valor is null then raise exception 'permissao_invalida'; end if;
  insert into public.permissoes(crianca, updated_by) values (p_crianca, auth.uid()) on conflict (crianca) do nothing;
  execute format('update public.permissoes set %I = $1, updated_at = now(), updated_by = $2 where crianca = $3', p_chave) using p_valor, auth.uid(), p_crianca;
  return private.permissoes_de(p_crianca);
end $$;

-- 2. filtro de conteúdo
alter table public.alertas drop constraint if exists alertas_tipo_check;
alter table public.alertas add constraint alertas_tipo_check check (tipo in ('mostrar', 'chamada', 'denuncia', 'aparelho', 'senha', 'conta', 'filtro'));

-- p_cat: 'ofensa' | 'sexual' | 'risco'; p_recebida: a mensagem chegou para a criança (senão, ela tentou enviar).
create or replace function public.bag3r_filtro(p_cat text, p_recebida boolean default false, p_outro uuid default null) returns boolean
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); v_tipo text; hoje int; r uuid; txt text;
        eu text := coalesce(private.nome_de(auth.uid()), 'Seu filho'); ele text;
begin
  if me is null or private.papel(me) <> 'crianca' then return false; end if;
  if p_cat not in ('ofensa', 'sexual', 'risco') then raise exception 'invalido'; end if;
  if p_recebida and (p_outro is null or not private.pode_ver(me, p_outro)) then raise exception 'nao_pode'; end if;
  v_tipo := 'filtro_' || p_cat || case when p_recebida then '_r' else '' end;
  if (select count(*) from public.tentativas where user_id = me and em > now() - interval '1 hour' and tipo like 'filtro%') >= 60 then return false; end if;
  insert into public.tentativas(user_id, tipo) values (me, v_tipo);
  select count(*) into hoje from public.tentativas t where t.user_id = me and t.tipo = v_tipo and t.em > now() - interval '24 hours';
  ele := coalesce(private.nome_de(p_outro), 'outra pessoa');
  txt := case
    when p_cat = 'risco' and not p_recebida then
      eu || ' escreveu algo que pode indicar tristeza ou risco de se machucar. A mensagem foi enviada normalmente. Converse com calma; se precisar, o CVV atende pelo 188 (24 horas).'
    when p_cat = 'sexual' and not p_recebida then
      'O filtro do Bag3r barrou uma mensagem de conteúdo sexual que ' || eu || ' tentou enviar. Ninguém recebeu. Converse com seu filho.'
    when p_cat = 'ofensa' and not p_recebida then
      'O filtro do Bag3r barrou mensagens ofensivas que ' || eu || ' tentou enviar hoje (' || hoje || '). Ninguém recebeu. Converse com seu filho.'
    when p_cat = 'sexual' and p_recebida then
      eu || ' recebeu de ' || ele || ' uma mensagem que o filtro considerou sexual ou de aliciamento (pedido de foto, segredo ou encontro escondido). Ela foi escondida. Converse com seu filho.'
    else null end;
  if txt is null then return false; end if;
  -- quando avisar: ofensa enviada na 3ª vez do dia; sexual/risco: no máximo 1 aviso a cada 6 horas (por categoria).
  if p_cat = 'ofensa' and hoje <> 3 then return false; end if;
  if p_cat <> 'ofensa' and (select count(*) from public.tentativas t where t.user_id = me and t.tipo = v_tipo and t.em > now() - interval '6 hours') > 1 then return false; end if;
  for r in select responsavel from public.responsaveis where crianca = me loop
    perform private.alertar(r, me, 'filtro', txt, me, p_outro);
  end loop;
  return true;
end $$;

-- 3. vincular por código: só criança sem responsável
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
  if exists(select 1 from public.responsaveis where crianca = alvo.user_id and responsavel <> me) then
    update public.profiles set vinculo_hash = null, vinculo_expira = null where user_id = alvo.user_id;
    raise exception 'ja_tem_responsavel';
  end if;
  insert into public.responsaveis(crianca, responsavel) values (alvo.user_id, me) on conflict do nothing;
  update public.profiles set status = case when status = 'pendente' then 'ativo' else status end,
         vinculo_hash = null, vinculo_expira = null, vinculo_tentativas = 0
   where user_id = alvo.user_id;
  return jsonb_build_object('ok', true, 'id', alvo.user_id, 'nome', private.nome_de(alvo.user_id));
end $$;

-- 4. denúncia: administrador de fora das famílias é avisado sem nomes
create or replace function public.bag3r_denunciar(p_outro uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); n int := 0; r uuid; eu text := coalesce(private.nome_de(auth.uid()), 'Alguém'); ele text := coalesce(private.nome_de(p_outro), 'alguém');
begin
  if me is null or p_outro is null or p_outro = me then raise exception 'invalido'; end if;
  if not private.pode_ver(me, p_outro) then raise exception 'nao_pode'; end if;
  if (select count(*) from public.tentativas where user_id = me and tipo = 'denuncia' and em > now() - interval '1 hour') >= 30 then raise exception 'denuncias_demais'; end if;
  insert into public.tentativas(user_id, tipo) values (me, 'denuncia');
  for r in select responsavel from public.responsaveis where crianca = me loop
    perform private.alertar(r, me, 'denuncia', eu || ' denunciou uma mensagem recebida de ' || ele || '. O conteúdo foi escondido no aparelho de ' || eu || '. Converse com seu filho.', me, p_outro); n := n + 1;
  end loop;
  for r in select responsavel from public.responsaveis where crianca = p_outro and responsavel not in (select responsavel from public.responsaveis where crianca = me) loop
    perform private.alertar(r, p_outro, 'denuncia', 'Uma mensagem enviada por ' || ele || ' foi denunciada por quem a recebeu. Converse com seu filho.', null, p_outro); n := n + 1;
  end loop;
  for r in select user_id from public.profiles where is_admin and papel = 'responsavel' and status = 'ativo'
            and user_id not in (select responsavel from public.responsaveis where crianca in (me, p_outro)) loop
    perform private.alertar(r, r, 'denuncia', 'Houve uma denúncia de mensagem no Bag3r entre crianças de outras famílias. Os responsáveis delas já foram avisados.'); n := n + 1;
  end loop;
  return n;
end $$;

do $$ begin
  revoke all on function public.bag3r_filtro(text, boolean, uuid) from public, anon;
  grant execute on function public.bag3r_filtro(text, boolean, uuid) to authenticated;
end $$;
