\set ON_ERROR_STOP 1
-- ajudantes
create or replace function pg_temp.como(u uuid) returns void language sql as $$ select set_config('request.uid', coalesce(u::text, ''), false) $$;
create or replace function pg_temp.ok(c boolean, msg text) returns void language plpgsql as $$
begin if c is not true then raise exception 'FALHOU: %', msg; end if; raise notice 'ok - %', msg; end $$;
-- envia como o usuário atual (papel authenticated) para o aparelho de "para"; devolve se deu certo
create or replace function pg_temp.envia(de uuid, para uuid) returns boolean language plpgsql as $$
declare dev uuid := (select id from public.devices where user_id = para limit 1);
begin
  perform set_config('request.uid', de::text, false);
  set local role authenticated;
  begin
    insert into public.envelopes(recipient_device, payload, kind) values (dev, 'x', 'm');
    reset role; return true;
  exception when insufficient_privilege then reset role; return false;
  end;
end $$;
create or replace function pg_temp.registra(nome text, convite text) returns uuid language plpgsql as $$
declare u uuid := gen_random_uuid();
begin
  perform public.bag3r_check(nome, convite);
  insert into auth.users(id) values (u);
  perform public.bag3r_register(u, nome, convite, 'pk-' || nome, 'web');
  return u;
end $$;

\set A '''00000000-0000-0000-0000-00000000000a'''
\set B '''00000000-0000-0000-0000-00000000000b'''

begin;
select pg_temp.ok(not pg_temp.envia(:A, :B), 'contas antigas pendentes não conversam');

-- convite de responsável administrador (gerado na implantação)
insert into public.invites(code_hash, expires_at, tipo, admin) values (private.hash_convite('BAG3R-ROOT-0001'), now() + interval '7 days', 'responsavel', true);
create temp table u(n text primary key, id uuid); grant all on u to authenticated;
insert into u values ('P', pg_temp.registra('Pedro Kahn', 'BAG3R-ROOT-0001'));
select pg_temp.ok((select papel = 'responsavel' and status = 'ativo' and is_admin from public.profiles where user_id = (select id from u where n = 'P')), 'convite raiz cria responsável admin');
select pg_temp.ok((select count(*) = 0 from public.invites where code_hash = private.hash_convite('BAG3R-ROOT-0001') and used_by is null), 'convite raiz foi consumido');

-- sem convite não entra mais ninguém
do $$ begin perform public.bag3r_check('Estranho', ''); raise exception 'deveria falhar'; exception when others then perform pg_temp.ok(sqlerrm = 'convite_invalido', 'sem convite: recusado'); end $$;

-- Lucas gera código de vínculo; Pedro vincula
select pg_temp.como(:A); set role authenticated;
select public.bag3r_gerar_vinculo() as cod \gset
reset role;
select pg_temp.como((select id from u where n = 'P')); set role authenticated;
select pg_temp.ok((public.bag3r_vincular('Lucas', 'ERRADO')->>'ok')::boolean = false, 'código errado não vincula');
select pg_temp.ok((public.bag3r_vincular('lucas', :'cod')->>'ok')::boolean, 'código certo vincula');
reset role;
select pg_temp.ok((select status = 'ativo' from public.profiles where user_id = :A), 'Lucas ficou ativo');
select pg_temp.ok(pg_temp.envia(:A, (select id from u where n = 'P')), 'Lucas fala com o pai');
select pg_temp.ok(pg_temp.envia((select id from u where n = 'P'), :A), 'pai fala com Lucas');
select pg_temp.ok(not pg_temp.envia(:A, :B), 'Lucas ainda não fala com João');

-- co-responsável (mãe)
select pg_temp.como((select id from u where n = 'P')); set role authenticated;
select public.bag3r_gerar_convite('coresp') as cm \gset
select public.bag3r_gerar_convite('responsavel') as cq \gset
reset role;
insert into u values ('M', pg_temp.registra('Ana Kahn', :'cm'));
select pg_temp.ok(private.eh_resp((select id from u where n = 'M'), :A), 'mãe virou responsável do Lucas');
insert into u values ('Q', pg_temp.registra('Carlos Souza', :'cq'));
select pg_temp.ok((select papel = 'responsavel' and not is_admin from public.profiles where user_id = (select id from u where n = 'Q')), 'pai do João é responsável, não admin');
select pg_temp.como((select id from u where n = 'Q')); set role authenticated;
do $$ begin perform public.bag3r_gerar_convite('responsavel'); raise exception 'deveria falhar'; exception when others then perform pg_temp.ok(sqlerrm = 'apenas_admin', 'só admin convida outra família'); end $$;
reset role;

-- João é vinculado pelo pai dele
select pg_temp.como(:B); set role authenticated; select public.bag3r_gerar_vinculo() as cb \gset
reset role; select pg_temp.como((select id from u where n = 'Q')); set role authenticated;
select pg_temp.ok((public.bag3r_vincular('Joao', :'cb')->>'ok')::boolean, 'João vinculado ao pai dele');
reset role;

-- amizade: Lucas pede, os dois lados aprovam
select pg_temp.como(:A); set role authenticated;
select pg_temp.ok(public.bag3r_pedir_amizade('Ninguem') = 'nao_encontrado', 'pedido para nome inexistente');
select pg_temp.ok(public.bag3r_pedir_amizade('Pedro Kahn') = 'nao_encontrado', 'criança não pede amizade a adulto');
select pg_temp.ok(public.bag3r_pedir_amizade('Joao') = 'pedido', 'Lucas pede amizade ao João');
select pg_temp.ok((select count(*) from public.find_user('Joao')) = 0, 'sem amizade aprovada, não acha o João');
reset role;
select pg_temp.ok(not pg_temp.envia(:A, :B), 'pedido pendente não libera');
select pg_temp.como((select id from u where n = 'Q')); set role authenticated;
do $$ begin perform public.bag3r_responder_amizade('00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b', true); raise exception 'x'; exception when others then perform pg_temp.ok(sqlerrm = 'nao_e_seu_filho', 'pai do João não aprova pelo lado do Lucas'); end $$;
select pg_temp.ok(public.bag3r_responder_amizade(:B, :A, true) = 'aguardando_outro', 'pai do João aprova o lado dele');
reset role;
select pg_temp.ok(not pg_temp.envia(:A, :B), 'falta o lado do Lucas');
select pg_temp.como((select id from u where n = 'M')); set role authenticated;
select pg_temp.ok(public.bag3r_responder_amizade(:A, :B, true) = 'ativa', 'mãe do Lucas aprova: amizade ativa');
select pg_temp.ok(jsonb_array_length(public.bag3r_painel()->'filhos') = 1, 'painel da mãe mostra 1 filho');
reset role;
select pg_temp.ok(pg_temp.envia(:A, :B) and pg_temp.envia(:B, :A), 'amigos conversam nos dois sentidos');
select pg_temp.como(:A); set role authenticated;
select pg_temp.ok((select count(*) from public.find_user('Joao')) = 1, 'agora acha o João');
select pg_temp.ok((select count(*) from public.devices) = 4, 'vê aparelhos: o seu, do João, do pai e da mãe');
reset role;
select pg_temp.ok(not pg_temp.envia((select id from u where n = 'Q'), :A), 'pai do João não fala com o Lucas');
select pg_temp.ok(pg_temp.envia((select id from u where n = 'Q'), (select id from u where n = 'P')), 'responsáveis falam entre si');

-- horário de uso: bloqueado o dia todo
insert into public.push_subs(endpoint, device_id) select 'https://push/lucas', id from public.devices where user_id = :A;
select pg_temp.como((select id from u where n = 'P')); set role authenticated;
select public.bag3r_definir_horarios(:A, '[{"d":[0,1,2,3,4,5,6],"i":"00:00","f":"00:00"}]');
reset role;
select pg_temp.ok(private.bloqueado(:A), 'Lucas está em horário bloqueado');
select pg_temp.ok(not pg_temp.envia(:A, :B), 'bloqueado: não manda para amigo');
select pg_temp.ok(pg_temp.envia(:A, (select id from u where n = 'P')), 'bloqueado: ainda fala com o pai');
select count(*) as antes from net.calls \gset
select pg_temp.ok(pg_temp.envia(:B, :A), 'amigo ainda pode mandar (fica guardado)');
-- o gatilho de aviso real é recriado pela migração
select pg_temp.ok((select count(*) from net.calls) = :antes, 'sem aviso de mensagem durante o bloqueio');
select pg_temp.ok(pg_temp.envia((select id from u where n = 'P'), :A), 'pai manda durante bloqueio');
select pg_temp.ok((select count(*) from net.calls) = :antes + 1, 'mensagem do pai avisa mesmo no bloqueio');
-- regra que atravessa a meia-noite
select pg_temp.como((select id from u where n = 'P')); set role authenticated;
select public.bag3r_definir_horarios(:A, '[{"d":[5],"i":"21:30","f":"07:00"}]');
reset role;
select pg_temp.ok(private.bloqueado(:A, '2026-12-11 22:00'), 'sexta 22h bloqueado');
select pg_temp.ok(private.bloqueado(:A, '2026-12-12 06:59'), 'sábado 6h59 bloqueado');
select pg_temp.ok(not private.bloqueado(:A, '2026-12-12 07:00'), 'sábado 7h liberado');
select pg_temp.ok(not private.bloqueado(:A, '2026-12-10 22:00'), 'quinta 22h liberado');

-- pausar conta
select pg_temp.como((select id from u where n = 'P')); set role authenticated;
select public.bag3r_definir_status(:A, 'suspenso');
reset role;
select pg_temp.ok(not pg_temp.envia(:A, :B), 'pausado não fala com amigo');
select pg_temp.ok(pg_temp.envia(:A, (select id from u where n = 'P')), 'pausado fala com responsável');
select pg_temp.como((select id from u where n = 'P')); set role authenticated;
select public.bag3r_definir_status(:A, 'ativo');
reset role;

-- desconhecido com convite antigo
insert into u values ('S', pg_temp.registra('Estranho', 'BAG3R-OLD1-OLD1'));
select pg_temp.ok((select papel = 'crianca' and status = 'pendente' from public.profiles where user_id = (select id from u where n = 'S')), 'convite antigo cria conta pendente');
select pg_temp.ok(not pg_temp.envia((select id from u where n = 'S'), :A), 'desconhecido não manda para o Lucas');
select pg_temp.como((select id from u where n = 'S')); set role authenticated;
select pg_temp.ok((select count(*) from public.find_user('Lucas')) = 0, 'desconhecido não acha o Lucas');
select pg_temp.ok((select count(*) from public.devices) = 1, 'desconhecido só vê o próprio aparelho');
do $$ begin perform public.bag3r_pedir_amizade('Lucas'); raise exception 'x'; exception when others then perform pg_temp.ok(sqlerrm = 'conta_nao_ativa', 'pendente não pede amizade'); end $$;
select pg_temp.ok((select count(*) from public.profiles) = 1, 'perfil: só o próprio');
reset role;
-- código de vínculo: 5 erros e trava
select pg_temp.como((select id from u where n = 'S')); set role authenticated; select public.bag3r_gerar_vinculo() as cs \gset
reset role; select pg_temp.como((select id from u where n = 'Q')); set role authenticated;
select set_config('t.cs', :'cs', false);
select public.bag3r_vincular('Estranho', 'AAAAAA') from generate_series(1, 5);
do $$ begin perform public.bag3r_vincular('Estranho', current_setting('t.cs')); exception when others then null; end $$;
reset role;
select pg_temp.ok((select status = 'pendente' from public.profiles where user_id = (select id from u where n = 'S')), 'depois de 5 tentativas erradas o código trava');

-- uso diário
select pg_temp.ok((select envios from public.uso_diario where user_id = :A) >= 3, 'contagem de envios do Lucas');

-- resp. não mexe em filho dos outros
select pg_temp.como((select id from u where n = 'Q')); set role authenticated;
do $$ begin perform public.bag3r_definir_horarios('00000000-0000-0000-0000-00000000000a', '[]'); raise exception 'x'; exception when others then perform pg_temp.ok(sqlerrm = 'nao_e_seu_filho', 'pai do João não muda horário do Lucas'); end $$;
reset role;
select pg_temp.ok(public.bag3r_pode_administrar((select id from u where n = 'P'), (select id from u where n = 'S')), 'admin pode redefinir qualquer um');
select pg_temp.ok(not public.bag3r_pode_administrar((select id from u where n = 'Q'), :A), 'pai do João não redefine senha do Lucas');
select pg_temp.ok(public.bag3r_pode_administrar((select id from u where n = 'M'), :A), 'mãe redefine senha do Lucas');

-- estado do Lucas
select pg_temp.como(:A); set role authenticated;
select jsonb_pretty(public.bag3r_estado());
select pg_temp.ok(not public.bag3r_definir_nome('Outro'), 'não pode pôr nome que não é o seu');
reset role;
select pg_temp.como((select id from u where n = 'P')); set role authenticated;
select jsonb_pretty(public.bag3r_painel());
reset role;
rollback;
