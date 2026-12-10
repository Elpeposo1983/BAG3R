-- Responsáveis escolhidos filho por filho.
-- Antes, o convite "outro responsável" ligava a pessoa a TODOS os filhos de quem convidou
-- (errado quando os filhos são de mães/pais diferentes) e não servia para quem já tinha conta.
-- Agora quem convida escolhe os filhos; o código serve para criar conta nova ou para uma conta de
-- responsável que já existe; cada filho mostra seus responsáveis e dá para remover um (nunca o último).

alter table public.invites add column if not exists criancas uuid[];

-- o convite antigo de "outro responsável" (sem escolher filhos) não é mais gerado
create or replace function public.bag3r_gerar_convite(p_tipo text)
returns text language plpgsql security definer set search_path to '' as $function$
declare me uuid := auth.uid(); c text := 'BAG3R-' || private.gerar_codigo(4) || '-' || private.gerar_codigo(4);
begin
  if private.papel(me) <> 'responsavel' or not private.ativo(me) then raise exception 'apenas_responsavel'; end if;
  if p_tipo = 'coresp' then raise exception 'versao_antiga'; end if;
  if p_tipo not in ('crianca', 'responsavel') then raise exception 'tipo_invalido'; end if;
  if p_tipo = 'responsavel' and not private.is_admin() then raise exception 'apenas_admin'; end if;
  if (select count(*) from public.invites where created_by = me and used_by is null and expires_at > now()) >= 10 then
    raise exception 'convites_demais';
  end if;
  insert into public.invites(code_hash, created_by, expires_at, tipo, responsavel)
  values (private.hash_convite(c), me, now() + interval '7 days', p_tipo, me);
  return c;
end $function$;

-- convite de responsável para filhos escolhidos
create or replace function public.bag3r_convite_resp(p_criancas uuid[])
returns text language plpgsql security definer set search_path to '' as $function$
declare me uuid := auth.uid(); c text := 'BAG3R-' || private.gerar_codigo(4) || '-' || private.gerar_codigo(4); k uuid; lista uuid[];
begin
  if private.papel(me) <> 'responsavel' or not private.ativo(me) then raise exception 'apenas_responsavel'; end if;
  select array_agg(distinct x) into lista from unnest(coalesce(p_criancas, '{}')) x;
  if lista is null or cardinality(lista) = 0 then raise exception 'escolha_filho'; end if;
  foreach k in array lista loop perform private.exige_resp_de(k); end loop;
  if (select count(*) from public.invites where created_by = me and used_by is null and expires_at > now()) >= 10 then
    raise exception 'convites_demais';
  end if;
  insert into public.invites(code_hash, created_by, expires_at, tipo, responsavel, criancas)
  values (private.hash_convite(c), me, now() + interval '7 days', 'coresp', me, lista);
  return c;
end $function$;
revoke execute on function public.bag3r_convite_resp(uuid[]) from public, anon;
grant execute on function public.bag3r_convite_resp(uuid[]) to authenticated;

-- liga um responsável aos filhos do convite (só os que ainda são de quem convidou) e avisa os outros responsáveis
create or replace function private.ligar_resp_convite(inv public.invites, novo uuid) returns text[]
language plpgsql security definer set search_path to '' as $function$
declare k uuid; r uuid; nomes text[] := '{}'; n_novo text := coalesce(private.nome_de(novo), 'Uma pessoa');
begin
  for k in select x from unnest(coalesce(inv.criancas, '{}')) x
            where exists(select 1 from public.responsaveis where crianca = x and responsavel = inv.responsavel) loop
    if not exists(select 1 from public.responsaveis where crianca = k and responsavel = novo) then
      for r in select responsavel from public.responsaveis where crianca = k loop
        perform private.alertar(r, k, 'conta', n_novo || ' agora também é responsável de ' || coalesce(private.nome_de(k), 'seu filho') || ' no Bag3r.', novo);
      end loop;
      insert into public.responsaveis(crianca, responsavel) values (k, novo) on conflict do nothing;
    end if;
    nomes := nomes || coalesce(private.nome_de(k), 'Conta sem nome');
  end loop;
  return nomes;
end $function$;
revoke all on function private.ligar_resp_convite(public.invites, uuid) from public, anon, authenticated;

-- criar conta com o convite: igual a antes, mas o "outro responsável" fica só com os filhos escolhidos
create or replace function public.bag3r_register(p_user uuid, p_username text, p_invite text, p_public_key text, p_platform text)
returns uuid language plpgsql security definer set search_path to '' as $function$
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
  if inv.tipo = 'crianca' and inv.responsavel is not null then
    insert into public.responsaveis(crianca, responsavel) values (p_user, inv.responsavel);
  end if;
  if inv.tipo = 'coresp' and inv.responsavel is not null then
    perform private.ligar_resp_convite(inv, p_user);
  end if;
  insert into public.devices(user_id, public_key, platform) values (p_user, p_public_key, p_platform) returning id into dev;
  return dev;
end $function$;

-- quem já tem conta de responsável usa o código para ser ligado aos filhos escolhidos
create or replace function public.bag3r_usar_convite_resp(p_codigo text)
returns jsonb language plpgsql security definer set search_path to '' as $function$
declare me uuid := auth.uid(); inv public.invites; nomes text[];
begin
  if private.papel(me) <> 'responsavel' or not private.ativo(me) then raise exception 'apenas_responsavel'; end if;
  if (select count(*) from public.tentativas where user_id = me and tipo = 'convite_resp' and em > now() - interval '1 hour') >= 10 then
    raise exception 'tente_mais_tarde';
  end if;
  insert into public.tentativas(user_id, tipo) values (me, 'convite_resp');
  update public.invites set used_by = me, used_at = now()
   where code_hash = private.hash_convite(p_codigo) and used_by is null and expires_at > now() and tipo = 'coresp'
     and criancas is not null and created_by <> me
   returning * into inv;
  if inv.code_hash is null then return jsonb_build_object('ok', false); end if;
  nomes := private.ligar_resp_convite(inv, me);
  return jsonb_build_object('ok', true, 'filhos', to_jsonb(nomes));
end $function$;
revoke execute on function public.bag3r_usar_convite_resp(text) from public, anon;
grant execute on function public.bag3r_usar_convite_resp(text) to authenticated;

-- responsáveis de um filho
create or replace function public.bag3r_responsaveis_de(p_crianca uuid)
returns jsonb language plpgsql stable security definer set search_path to '' as $function$
begin
  perform private.exige_resp_de(p_crianca);
  return coalesce((select jsonb_agg(jsonb_build_object('id', r.responsavel, 'nome', private.nome_de(r.responsavel), 'eu', r.responsavel = auth.uid())
                                    order by r.created_at) from public.responsaveis r where r.crianca = p_crianca), '[]'::jsonb);
end $function$;
revoke execute on function public.bag3r_responsaveis_de(uuid) from public, anon;
grant execute on function public.bag3r_responsaveis_de(uuid) to authenticated;

-- tirar um responsável de um filho (a si mesmo ou outro), nunca o último; quem sai é avisado
create or replace function public.bag3r_remover_responsavel(p_crianca uuid, p_resp uuid)
returns text language plpgsql security definer set search_path to '' as $function$
declare me uuid := auth.uid(); n_cri text; r uuid;
begin
  perform private.exige_resp_de(p_crianca);
  if not exists(select 1 from public.responsaveis where crianca = p_crianca and responsavel = p_resp) then raise exception 'nao_encontrado'; end if;
  if (select count(*) from public.responsaveis where crianca = p_crianca) <= 1 then raise exception 'ultimo_responsavel'; end if;
  delete from public.responsaveis where crianca = p_crianca and responsavel = p_resp;
  n_cri := coalesce(private.nome_de(p_crianca), 'seu filho');
  if p_resp <> me then
    perform private.alertar(p_resp, null, 'conta', coalesce(private.nome_de(me), 'Outro responsável') || ' tirou você dos responsáveis de ' || n_cri || ' no Bag3r.', me);
  end if;
  for r in select responsavel from public.responsaveis where crianca = p_crianca and responsavel <> me loop
    perform private.alertar(r, p_crianca, 'conta', coalesce(private.nome_de(p_resp), 'Um responsável') || ' deixou de ser responsável de ' || n_cri || ' no Bag3r.', me);
  end loop;
  return 'ok';
end $function$;
revoke execute on function public.bag3r_remover_responsavel(uuid, uuid) from public, anon;
grant execute on function public.bag3r_remover_responsavel(uuid, uuid) to authenticated;
