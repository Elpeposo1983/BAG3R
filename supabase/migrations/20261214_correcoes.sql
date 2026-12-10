-- Bag3r 7.4: correções de segurança e privacidade depois da simulação com 100 crianças e 200 responsáveis.
-- 1. Denunciar e esconder uma mensagem recebida (avisa responsáveis e administrador).
-- 2. O administrador só redefine senha/nome de RESPONSÁVEIS; criança, só os próprios responsáveis.
-- 3. Conta aberta em aparelho novo: avisa a própria pessoa e, se for criança, os responsáveis.
-- 4. Limite de pedidos de amizade (20 por dia).
-- 5. Permissão de enviar localização.
-- 6. Exclusão de conta (LGPD art. 18) e recuperação do administrador por e-mail (funções do servidor).
-- 7. Limpeza de permissões que sobravam nas tabelas.

create table if not exists public.tentativas (
  user_id uuid not null references auth.users on delete cascade,
  tipo text not null,
  em timestamptz not null default now()
);
create index if not exists tentativas_idx on public.tentativas(user_id, tipo, em);
alter table public.tentativas enable row level security;
revoke all on public.tentativas from anon, authenticated;

-- alertas: novos tipos e texto já pronto (do ponto de vista de quem recebe)
alter table public.alertas drop constraint if exists alertas_tipo_check;
alter table public.alertas add constraint alertas_tipo_check check (tipo in ('mostrar', 'chamada', 'denuncia', 'aparelho', 'senha', 'conta'));
alter table public.alertas add column if not exists texto text;

create or replace function public.bag3r_alertas() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'tipo', a.tipo, 'crianca', private.nome_de(a.crianca), 'em', a.criado_em, 'lido', a.lido,
           'texto', coalesce(a.texto, case when a.tipo = 'chamada'
             then coalesce(private.nome_de(a.acionado_por), 'Seu filho') || ' iniciou uma chamada de vídeo com ' || coalesce(private.nome_de(a.outro), 'outra criança') || '.'
             else 'O botão “Mostrar pro responsável” foi acionado em uma conversa de que ' || coalesce(private.nome_de(a.crianca), 'seu filho') || ' faz parte.' end))
         order by a.criado_em desc, a.id desc), '[]'::jsonb)
    from (select * from public.alertas where responsavel = auth.uid() order by criado_em desc, id desc limit 50) a $$;

-- avisa (lista + push) uma pessoa
create or replace function private.alertar(para uuid, sobre uuid, v_tipo text, v_texto text, por uuid default null, v_outro uuid default null, sem_push uuid default null) returns void
language plpgsql security definer set search_path = '' as $$
declare dev uuid;
begin
  if para is null then return; end if;
  insert into public.alertas(responsavel, crianca, acionado_por, outro, tipo, texto) values (para, coalesce(sobre, para), por, v_outro, v_tipo, v_texto);
  for dev in select id from public.devices where user_id = para and id is distinct from sem_push loop
    perform private.avisar_aparelho(dev, 'aviso', v_texto);
  end loop;
end $$;

-- 1. denúncia
create or replace function public.bag3r_denunciar(p_outro uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); n int := 0; r uuid; eu text := coalesce(private.nome_de(auth.uid()), 'Alguém'); ele text := coalesce(private.nome_de(p_outro), 'alguém');
begin
  if me is null or p_outro is null or p_outro = me then raise exception 'invalido'; end if;
  if not private.pode_ver(me, p_outro) then raise exception 'nao_pode'; end if;
  if (select count(*) from public.tentativas where user_id = me and tipo = 'denuncia' and em > now() - interval '1 hour') >= 30 then raise exception 'denuncias_demais'; end if;
  insert into public.tentativas(user_id, tipo) values (me, 'denuncia');
  -- responsáveis de quem denunciou
  for r in select responsavel from public.responsaveis where crianca = me loop
    perform private.alertar(r, me, 'denuncia', eu || ' denunciou uma mensagem recebida de ' || ele || '. O conteúdo foi escondido no aparelho de ' || eu || '. Converse com seu filho.', me, p_outro); n := n + 1;
  end loop;
  -- responsáveis de quem mandou (sem dizer quem denunciou)
  for r in select responsavel from public.responsaveis where crianca = p_outro and responsavel not in (select responsavel from public.responsaveis where crianca = me) loop
    perform private.alertar(r, p_outro, 'denuncia', 'Uma mensagem enviada por ' || ele || ' foi denunciada por quem a recebeu. Converse com seu filho.', null, p_outro); n := n + 1;
  end loop;
  -- administradores (canal de denúncia do Bag3r)
  for r in select user_id from public.profiles where is_admin and papel = 'responsavel' and status = 'ativo'
            and user_id not in (select responsavel from public.responsaveis where crianca in (me, p_outro)) loop
    perform private.alertar(r, me, 'denuncia', 'Denúncia no Bag3r: ' || eu || ' denunciou uma mensagem recebida de ' || ele || '.', me, p_outro); n := n + 1;
  end loop;
  return n;
end $$;

-- 2. administrador só sobre responsáveis
create or replace function public.bag3r_pode_administrar(p_caller uuid, p_alvo uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_caller is not null and p_alvo is not null and (
    private.eh_resp(p_caller, p_alvo)
    or (coalesce((select is_admin and papel = 'responsavel' and status = 'ativo' from public.profiles where user_id = p_caller), false)
        and private.papel(p_alvo) = 'responsavel')) $$;

-- senha trocada por outra pessoa: avisa o dono da conta (e os responsáveis, se for criança)
create or replace function public.bag3r_aviso_senha(p_alvo uuid, p_por uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare r uuid; quem text := case when p_por is null then 'pela recuperação por e-mail' else 'por ' || coalesce(private.nome_de(p_por), 'um responsável') end;
        dono text := coalesce(private.nome_de(p_alvo), 'a conta');
begin
  perform private.alertar(p_alvo, p_alvo, 'senha', 'A senha da sua conta foi trocada ' || quem || '.', p_por);
  for r in select responsavel from public.responsaveis where crianca = p_alvo and responsavel is distinct from p_por loop
    perform private.alertar(r, p_alvo, 'senha', 'A senha de ' || dono || ' foi trocada ' || quem || '.', p_por);
  end loop;
end $$;

-- 3. aparelho novo
create or replace function private.ao_novo_aparelho() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r uuid; plat text := coalesce(case new.platform when 'android' then 'Android' when 'ios' then 'iPhone/iPad' when 'windows' then 'Windows' when 'web' then 'navegador' end, 'outro aparelho');
        dono text := coalesce(private.nome_de(new.user_id), 'Seu filho');
begin
  if not exists(select 1 from public.devices where user_id = new.user_id and id <> new.id) then return new; end if; -- primeiro aparelho (cadastro)
  perform private.alertar(new.user_id, new.user_id, 'aparelho',
    'Sua conta foi aberta em um aparelho novo (' || plat || '). Se não foi você, avise um responsável e remova o aparelho em Ajustes → Aparelhos conectados.', null, null, new.id);
  if private.papel(new.user_id) = 'crianca' then
    for r in select responsavel from public.responsaveis where crianca = new.user_id loop
      perform private.alertar(r, new.user_id, 'aparelho', 'A conta de ' || dono || ' foi aberta em um aparelho novo (' || plat || ').');
    end loop;
  end if;
  return new;
end $$;
drop trigger if exists novo_aparelho on public.devices;
create trigger novo_aparelho after insert on public.devices for each row execute function private.ao_novo_aparelho();

-- 4. limite de pedidos de amizade
create or replace function public.bag3r_pedir_amizade(p_nome text, p_crianca uuid default null) returns text
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); quem uuid := coalesce(p_crianca, auth.uid()); outro uuid; x uuid; y uuid; pelo_resp boolean := false;
begin
  if p_crianca is not null then perform private.exige_resp_de(p_crianca); pelo_resp := true; end if;
  if private.papel(quem) <> 'crianca' or not private.ativo(quem) then raise exception 'conta_nao_ativa'; end if;
  -- limite: 20 tentativas por dia (evita pedidos em massa e adivinhar nomes de crianças)
  if (select count(*) from public.tentativas where user_id = me and tipo = 'amizade' and em > now() - interval '24 hours') >= 20 then
    raise exception 'pedidos_demais';
  end if;
  insert into public.tentativas(user_id, tipo) values (me, 'amizade');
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

-- 5. permissão de localização
alter table public.permissoes add column if not exists localizacao boolean not null default true;
create or replace function private.permissoes_de(u uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('camera', coalesce((select camera from public.permissoes where crianca = u), true),
                            'figurinhas', coalesce((select figurinhas from public.permissoes where crianca = u), true),
                            'localizacao', coalesce((select localizacao from public.permissoes where crianca = u), true)) $$;
create or replace function public.bag3r_definir_permissao(p_crianca uuid, p_chave text, p_valor boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform private.exige_resp_de(p_crianca);
  if p_chave not in ('camera', 'figurinhas', 'localizacao') or p_valor is null then raise exception 'permissao_invalida'; end if;
  insert into public.permissoes(crianca, updated_by) values (p_crianca, auth.uid()) on conflict (crianca) do nothing;
  execute format('update public.permissoes set %I = $1, updated_at = now(), updated_by = $2 where crianca = $3', p_chave) using p_valor, auth.uid(), p_crianca;
  return private.permissoes_de(p_crianca);
end $$;

-- 6. exclusão de conta: quem pode excluir quem (a exclusão em si é feita pela função "excluir" do servidor)
create or replace function public.bag3r_pode_excluir(p_caller uuid, p_alvo uuid) returns text
language plpgsql stable security definer set search_path = '' as $$
declare filho uuid;
begin
  if p_caller is null or p_alvo is null then return 'nao_autorizado'; end if;
  if p_caller <> p_alvo then
    if private.papel(p_alvo) = 'crianca' and private.eh_resp(p_caller, p_alvo) then return 'ok'; end if;
    return 'nao_autorizado';
  end if;
  if private.papel(p_alvo) = 'crianca' and exists(select 1 from public.responsaveis where crianca = p_alvo) then return 'peca_ao_responsavel'; end if;
  for filho in select crianca from public.responsaveis where responsavel = p_alvo loop
    if (select count(*) from public.responsaveis where crianca = filho) <= 1 then return 'ultimo_responsavel'; end if;
  end loop;
  if (select is_admin from public.profiles where user_id = p_alvo)
     and (select count(*) from public.profiles where is_admin and papel = 'responsavel' and status = 'ativo') <= 1 then return 'ultimo_admin'; end if;
  return 'ok';
end $$;

-- recuperação do administrador: confere que o nome é de um administrador
create or replace function public.bag3r_admin_por_nome(p_username text) returns uuid
language sql stable security definer set search_path = '' as $$
  select user_id from public.profiles where username_hash = private.uhash(p_username) and is_admin and papel = 'responsavel' $$;

-- 7. permissões que sobravam (o app nunca usou; ficam só as necessárias)
do $$
declare t text;
begin
  foreach t in array array['envelopes', 'media', 'push_subs', 'devices', 'profiles', 'invites'] loop
    execute format('revoke truncate, references, trigger on public.%I from anon, authenticated', t);
  end loop;
  revoke all on public.media, public.push_subs from anon;
  revoke update on public.envelopes from authenticated;
  revoke all on function public.bag3r_aviso_senha(uuid, uuid) from public, anon, authenticated;
  revoke all on function public.bag3r_pode_excluir(uuid, uuid) from public, anon, authenticated;
  revoke all on function public.bag3r_admin_por_nome(text) from public, anon, authenticated;
  revoke all on function private.alertar(uuid, uuid, text, text, uuid, uuid, uuid) from public, anon, authenticated;
  revoke all on function public.bag3r_denunciar(uuid) from public, anon;
  grant execute on function public.bag3r_denunciar(uuid) to authenticated;
end $$;
