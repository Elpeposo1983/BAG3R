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
select pg_temp.ok(not private.ativo(:A), 'sem consentimento a criança ainda não está liberada');
select pg_temp.ok(public.bag3r_consentir(:A, private.versao_termos()), 'Pedro aceita o termo de consentimento');
reset role;
select pg_temp.ok((select status = 'ativo' from public.profiles where user_id = :A), 'Lucas ficou ativo');
select pg_temp.ok(pg_temp.envia(:A, (select id from u where n = 'P')), 'Lucas fala com o pai');
select pg_temp.ok(pg_temp.envia((select id from u where n = 'P'), :A), 'pai fala com Lucas');
select pg_temp.ok(not pg_temp.envia(:A, :B), 'Lucas ainda não fala com João');

-- co-responsável (mãe)
select pg_temp.como((select id from u where n = 'P')); set role authenticated;
select public.bag3r_convite_resp(array[:A]::uuid[]) as cm \gset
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
select public.bag3r_consentir(:B, private.versao_termos());
reset role;

-- amizade: Lucas pede, os dois lados aprovam
select pg_temp.como(:A); set role authenticated;
select pg_temp.ok(public.bag3r_pedir_amizade('Ninguem') = 'nao_encontrado', 'pedido para nome inexistente');
select pg_temp.ok(public.bag3r_pedir_amizade('Pedro Kahn') = 'nao_encontrado', 'criança não pede amizade a adulto');
select pg_temp.ok(public.bag3r_pedir_amizade('Joao') = 'pedido', 'Lucas pede amizade ao João');
reset role;
select pg_temp.ok((select count(*) from public.alertas where tipo = 'amizade' and responsavel = (select id from u where n = 'Q') and texto like '%quer fazer amizade com%' and crianca = :B) = 1, 'responsável do João é avisado do pedido de amizade');
select pg_temp.ok((select count(*) from public.alertas where tipo = 'amizade' and responsavel = (select id from u where n = 'P') and texto like '%pediu amizade com%' and crianca = :A) = 1, 'responsável do Lucas é avisado do pedido de amizade');
delete from public.alertas where tipo = 'amizade'; -- os testes abaixo contam só os outros avisos
select pg_temp.como(:A); set role authenticated;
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

-- relatório diário (7.1): com quem e por quanto tempo, sem conteúdo
select pg_temp.ok((select enviadas = 1 and recebidas = 1 from public.conversa_dia where crianca = :A and outro = :B), 'resumo do Lucas com o João: enviadas e recebidas');
select pg_temp.ok((select recebidas = 1 and enviadas = 1 from public.conversa_dia where crianca = :B and outro = :A), 'resumo do João com o Lucas');
select pg_temp.ok((select count(*) = 0 from public.conversa_dia where crianca in (select id from u where n in ('P', 'Q', 'M'))), 'adultos não têm resumo');
select pg_temp.ok((select count(*) = 1 from public.conversa_dia where crianca = :A and outro = (select id from u where n = 'P')), 'conversa do Lucas com o pai entra no resumo');
select pg_temp.como((select id from u where n = 'M')); set role authenticated;
select public.bag3r_relatorio(:A) as rel \gset
select pg_temp.ok((:'rel'::jsonb)->0->>'minutos' = '5', 'tempo do dia: uma faixa de 5 minutos');
select pg_temp.ok(jsonb_path_exists(:'rel'::jsonb, '$[0].pessoas[*] ? (@.id == "00000000-0000-0000-0000-00000000000b" && @.minutos == 5 && @.enviadas == 1)'), 'relatório mostra o João com 5 minutos');
reset role;
select pg_temp.como((select id from u where n = 'Q')); set role authenticated;
do $$ begin perform public.bag3r_relatorio('00000000-0000-0000-0000-00000000000a'); raise exception 'x'; exception when others then perform pg_temp.ok(sqlerrm = 'nao_e_seu_filho', 'pai do João não vê relatório do Lucas'); end $$;
reset role;
select pg_temp.como(:A); set role authenticated;
do $$ begin perform public.bag3r_relatorio('00000000-0000-0000-0000-00000000000a'); raise exception 'x'; exception when others then perform pg_temp.ok(sqlerrm = 'nao_e_seu_filho', 'criança não vê o próprio relatório pelo servidor'); end $$;
do $$ begin perform count(*) from public.conversa_dia; raise exception 'x'; exception when others then perform pg_temp.ok(sqlerrm like 'permission denied%', 'tabela de resumo fechada para o app'); end $$;
reset role;

-- alerta do "Mostrar pro responsável"

insert into public.push_subs(endpoint, device_id) select 'https://push/q', id from public.devices where user_id = (select id from u where n = 'Q');
select count(*) as antes_al from net.calls \gset
select pg_temp.como(:A); set role authenticated;
select pg_temp.ok(public.bag3r_alerta_mostrar(array[:B, (select id from u where n = 'P')]::uuid[]) = 3, 'alerta vai para pai, mãe do Lucas e pai do João');
reset role;
select pg_temp.ok((select count(*) from net.calls where id > 0) = :antes_al + 1 and (select body->>'tipo' from net.calls order by id desc limit 1) = 'alerta', 'aviso push de alerta para o pai do João');
select pg_temp.como((select id from u where n = 'Q')); set role authenticated;
select pg_temp.ok((public.bag3r_estado()->>'alertas')::int = 1, 'pai do João tem 1 alerta novo');
select pg_temp.ok((public.bag3r_alertas()->0 ? 'crianca') and jsonb_array_length(public.bag3r_alertas()) = 1, 'alerta diz só o filho envolvido');
select pg_temp.ok(not (public.bag3r_alertas()->0 ? 'acionado_por'), 'alerta não diz quem apertou');
select public.bag3r_alertas_lidos();
select pg_temp.ok((public.bag3r_estado()->>'alertas')::int = 0, 'alertas marcados como lidos');
do $$ begin perform public.bag3r_alerta_mostrar('{}'); raise exception 'x'; exception when others then perform pg_temp.ok(sqlerrm = 'apenas_crianca', 'responsável não aciona alerta'); end $$;
reset role;
select count(*) as antes_rel from net.calls \gset
select private.relatorio_do_dia() as nrel \gset
select pg_temp.ok(:nrel >= 1 and (select count(*) from net.calls where body->>'tipo' = 'relatorio') >= 1, 'aviso diário do relatório para responsáveis');

-- videochamada entre crianças (7.2)
select count(*) as antes_ch from net.calls \gset
select pg_temp.como(:A); set role authenticated;
select pg_temp.ok(public.bag3r_chamada_video(:B) = 3, 'videochamada avisa pai, mãe do Lucas e pai do João');
select pg_temp.ok(public.bag3r_chamada_video(:B) = 0, 'nova tentativa logo depois não repete o aviso');
select pg_temp.ok(public.bag3r_chamada_video((select id from u where n = 'P')) = 0, 'ligar para o próprio pai não gera aviso');
reset role;
select pg_temp.ok((select body->>'texto' from net.calls where body->>'tipo' = 'chamada' order by id desc limit 1) like '% iniciou uma chamada de vídeo com %', 'push da chamada leva o texto');
select pg_temp.como((select id from u where n = 'Q')); set role authenticated;
select pg_temp.ok((public.bag3r_alertas()->0->>'tipo') = 'chamada' and (public.bag3r_alertas()->0->>'texto') like '% iniciou uma chamada de vídeo com %', 'pai do João vê o aviso da chamada');
select pg_temp.ok(not (public.bag3r_alertas()::text like '%acionado_por%'), 'lista não expõe ids internos');
reset role;

-- permissões: câmera e figurinhas (7.3)
select pg_temp.como(:A); set role authenticated;
select pg_temp.ok((public.bag3r_estado()->'permissoes') = '{"anexos": true, "audio": true, "camera": true, "salvar": true, "figurinhas": true, "localizacao": true}', 'sem escolha do responsável: tudo liberado');
do $$ begin perform public.bag3r_definir_permissao('00000000-0000-0000-0000-00000000000a', 'camera', false); raise exception 'x'; exception when others then perform pg_temp.ok(sqlerrm = 'nao_e_seu_filho', 'criança não muda as próprias permissões'); end $$;
reset role;
select pg_temp.como((select id from u where n = 'Q')); set role authenticated;
do $$ begin perform public.bag3r_definir_permissao('00000000-0000-0000-0000-00000000000a', 'camera', false); raise exception 'x'; exception when others then perform pg_temp.ok(sqlerrm = 'nao_e_seu_filho', 'pai do João não muda permissões do Lucas'); end $$;
reset role;
select pg_temp.como((select id from u where n = 'M')); set role authenticated;
select pg_temp.ok((public.bag3r_definir_permissao(:A, 'camera', false)->>'camera') = 'false', 'mãe desliga a câmera do Lucas');
select pg_temp.ok((public.bag3r_definir_permissao(:A, 'figurinhas', false)->>'figurinhas') = 'false', 'mãe desliga as figurinhas do Lucas');
select pg_temp.ok((public.bag3r_painel()->'filhos'->0->'permissoes'->>'camera') = 'false', 'painel mostra a permissão');
do $$ begin perform public.bag3r_definir_permissao('00000000-0000-0000-0000-00000000000a', 'outra', false); raise exception 'x'; exception when others then perform pg_temp.ok(sqlerrm = 'permissao_invalida', 'permissão desconhecida recusada'); end $$;
reset role;
select pg_temp.como(:A); set role authenticated;
select pg_temp.ok((public.bag3r_estado()->'permissoes'->>'camera') = 'false', 'Lucas vê que a câmera está desligada');
do $$ begin perform public.bag3r_chamada_video('00000000-0000-0000-0000-00000000000b'); raise exception 'x'; exception when others then perform pg_temp.ok(sqlerrm = 'camera_bloqueada', 'servidor recusa videochamada com câmera desligada'); end $$;
reset role;
select pg_temp.como((select id from u where n = 'P')); set role authenticated;
select public.bag3r_definir_permissao(:A, 'camera', true);
reset role;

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
select pg_temp.ok(not public.bag3r_pode_administrar((select id from u where n = 'P'), (select id from u where n = 'S')), 'admin NÃO redefine senha de criança de outra família');
select pg_temp.ok(public.bag3r_pode_administrar((select id from u where n = 'P'), (select id from u where n = 'Q')), 'admin redefine senha de outro responsável');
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
-- correções 7.4
select pg_temp.como(:A); set role authenticated;
select pg_temp.ok(public.bag3r_denunciar(:B) = 3, 'denúncia avisa pai e mãe do Lucas e o pai do João');
do $$ begin perform public.bag3r_denunciar((select id from u where n = 'S')); raise exception 'x'; exception when others then perform pg_temp.ok(sqlerrm = 'nao_pode', 'não denuncia quem não conhece'); end $$;
reset role;
select pg_temp.como((select id from u where n = 'Q')); set role authenticated;
select pg_temp.ok(public.bag3r_alertas()->0->>'tipo' = 'denuncia' and public.bag3r_alertas()->0->>'texto' like 'Uma mensagem enviada por % foi denunciada por quem a recebeu.%', 'pai do João é avisado sem saber quem denunciou');
reset role;
insert into public.devices(user_id, public_key, platform) values (:A, 'pk-novo', 'ios');
select pg_temp.como(:A); set role authenticated;
select pg_temp.ok(public.bag3r_alertas()->0->>'tipo' = 'aparelho', 'Lucas é avisado do aparelho novo');
reset role;
select pg_temp.como((select id from u where n = 'M')); set role authenticated;
select pg_temp.ok(public.bag3r_alertas()->0->>'texto' like 'A conta de % foi aberta em um aparelho novo (iPhone/iPad).', 'mãe é avisada do aparelho novo do Lucas');
select pg_temp.ok((public.bag3r_definir_permissao(:A, 'localizacao', false)->>'localizacao') = 'false', 'mãe desliga a localização do Lucas');
reset role;
select pg_temp.como(:A); set role authenticated;
do $$ declare n int := 0; begin
  for i in 1..25 loop begin perform public.bag3r_pedir_amizade('Ninguem'); n := n + 1; exception when others then perform pg_temp.ok(sqlerrm = 'pedidos_demais', 'limite de pedidos de amizade por dia'); exit; end; end loop;
  perform pg_temp.ok(n < 25, 'pedidos param antes de 25');
end $$;
reset role;
select pg_temp.ok(public.bag3r_pode_excluir(:A, :A) = 'peca_ao_responsavel', 'criança não exclui a própria conta sozinha');
select pg_temp.ok(public.bag3r_pode_excluir((select id from u where n = 'P'), :A) = 'ok', 'responsável exclui conta do filho');
select pg_temp.ok(public.bag3r_pode_excluir((select id from u where n = 'Q'), :A) = 'nao_autorizado', 'pai do João não exclui o Lucas');
select pg_temp.ok(public.bag3r_pode_excluir((select id from u where n = 'M'), (select id from u where n = 'M')) = 'ok', 'mãe pode excluir a própria conta (o Lucas tem outro responsável)');
select pg_temp.ok(public.bag3r_pode_excluir((select id from u where n = 'Q'), (select id from u where n = 'Q')) = 'ultimo_responsavel', 'único responsável do João não sai sozinho');
select pg_temp.ok(public.bag3r_pode_excluir((select id from u where n = 'P'), (select id from u where n = 'P')) = 'ultimo_admin', 'único administrador não exclui a conta');
select pg_temp.ok(public.bag3r_admin_por_nome('Pedro Kahn') = (select id from u where n = 'P') and public.bag3r_admin_por_nome('Joao') is null, 'recuperação só vale para administrador');
select public.bag3r_aviso_senha(:A, (select id from u where n = 'P'));
select pg_temp.como(:A); set role authenticated;
select pg_temp.ok(public.bag3r_alertas()->0->>'tipo' = 'senha', 'Lucas é avisado da troca de senha');
reset role;

-- 7.5: permissões novas, filtro, vínculo e acesso só aos próprios filhos
select pg_temp.como((select id from u where n = 'M')); set role authenticated;
select pg_temp.ok((public.bag3r_definir_permissao(:A, 'anexos', false)->>'anexos') = 'false', 'mãe desliga anexos do Lucas');
select pg_temp.ok((public.bag3r_definir_permissao(:A, 'salvar', false)->>'salvar') = 'false', 'mãe desliga salvar fotos do Lucas');
select pg_temp.ok((public.bag3r_definir_permissao(:A, 'audio', false)->>'audio') = 'false', 'mãe desliga áudio do Lucas');
select public.bag3r_alertas_lidos();
reset role;
select pg_temp.como((select id from u where n = 'Q')); set role authenticated;
do $$ begin perform public.bag3r_definir_permissao('00000000-0000-0000-0000-00000000000a'::uuid, 'audio', true); raise exception 'x'; exception when others then perform pg_temp.ok(sqlerrm <> 'x', 'pai do João não mexe nas permissões do Lucas'); end $$;
select pg_temp.ok(not public.bag3r_filtro('ofensa'), 'filtro: responsável não usa');
select public.bag3r_alertas_lidos();
reset role;
select pg_temp.como(:A); set role authenticated;
select pg_temp.ok(not public.bag3r_filtro('ofensa') and not public.bag3r_filtro('ofensa'), 'filtro: 1ª e 2ª ofensa não avisam');
select pg_temp.ok(public.bag3r_filtro('ofensa'), 'filtro: 3ª ofensa do dia avisa');
select pg_temp.ok(not public.bag3r_filtro('ofensa'), 'filtro: 4ª ofensa não repete o aviso');
select pg_temp.ok(public.bag3r_filtro('sexual') and not public.bag3r_filtro('sexual'), 'filtro: conteúdo sexual avisa uma vez a cada 6 h');
select pg_temp.ok(public.bag3r_filtro('risco'), 'filtro: risco avisa');
select pg_temp.ok(public.bag3r_filtro('sexual', true, :B), 'filtro: mensagem de aliciamento recebida avisa');
select pg_temp.ok(not public.bag3r_filtro('ofensa', true, :B), 'filtro: ofensa recebida só esconde');
do $$ begin perform public.bag3r_filtro('sexual', true, (select id from u where n = 'S')); raise exception 'x'; exception when others then perform pg_temp.ok(sqlerrm = 'nao_pode', 'filtro: não acusa quem não é contato'); end $$;
reset role;
select pg_temp.como((select id from u where n = 'M')); set role authenticated;
select pg_temp.ok((select count(*) from jsonb_array_elements(public.bag3r_alertas()) a where a->>'tipo' = 'filtro' and not (a->>'lido')::boolean) = 4, 'mãe recebe 4 avisos do filtro');
select pg_temp.ok(not exists(select 1 from jsonb_array_elements(public.bag3r_alertas()) a where a->>'tipo' = 'filtro' and a->>'texto' ~* '(idiota|burro)'), 'aviso do filtro não leva o texto');
reset role;
select pg_temp.como((select id from u where n = 'Q')); set role authenticated;
select pg_temp.ok(not exists(select 1 from jsonb_array_elements(public.bag3r_alertas()) a where a->>'tipo' = 'filtro'), 'pai do João não recebe avisos do filtro do Lucas');
reset role;
-- vínculo: criança que já tem responsável não pode ser vinculada por outro adulto
select pg_temp.como(:A); set role authenticated; select public.bag3r_gerar_vinculo() as cod2 \gset
reset role; select pg_temp.como((select id from u where n = 'Q')); set role authenticated;
select set_config('t.cod2', :'cod2', false);
do $$ begin perform public.bag3r_vincular('Lucas', current_setting('t.cod2')); raise exception 'x'; exception when others then perform pg_temp.ok(sqlerrm = 'ja_tem_responsavel', 'outro adulto não vira responsável do Lucas com código'); end $$;
select pg_temp.ok(not private.eh_resp((select id from u where n = 'Q'), :A), 'pai do João continua sem acesso ao Lucas');
select pg_temp.ok((select count(*) from public.find_user('Lucas')) = 0 and (select count(*) from public.find_devices(:A)) = 0, 'pai do João não acha nem vê aparelhos do Lucas');
do $$ begin perform public.bag3r_relatorio('00000000-0000-0000-0000-00000000000a'::uuid); raise exception 'x'; exception when others then perform pg_temp.ok(sqlerrm <> 'x', 'pai do João não vê relatório do Lucas'); end $$;
select pg_temp.ok(not pg_temp.envia((select id from u where n = 'Q'), :A), 'pai do João não manda mensagem para o Lucas');
reset role;
-- denúncia: admin de fora não recebe nomes
select pg_temp.ok(public.bag3r_pode_administrar((select id from u where n = 'P'), :B) = false, 'admin não administra criança de outra família');

-- 7.6: consentimento, privacidade e meus dados
select pg_temp.ok(private.ativo(:A) and pg_temp.envia(:A, :B), 'com consentimento Lucas fala com o João');
select pg_temp.como((select id from u where n = 'Q')); set role authenticated;
do $$ begin perform public.bag3r_consentir('00000000-0000-0000-0000-00000000000a', private.versao_termos()); raise exception 'x'; exception when others then perform pg_temp.ok(sqlerrm = 'nao_e_seu_filho', 'pai do João não consente pelo Lucas'); end $$;
reset role;
select pg_temp.como((select id from u where n = 'P')); set role authenticated;
do $$ begin perform public.bag3r_consentir('00000000-0000-0000-0000-00000000000a', '2020-01-01'); raise exception 'x'; exception when others then perform pg_temp.ok(sqlerrm = 'versao_antiga', 'termo antigo não vale'); end $$;
select pg_temp.ok((public.bag3r_termos()->'filhos'->0->>'meu')::boolean, 'Pedro vê que consentiu');
select pg_temp.ok(public.bag3r_revogar_consentimento(:A) = false, 'Pedro revoga; a mãe ainda não consentiu');
reset role;
select pg_temp.ok(not private.ativo(:A) and not pg_temp.envia(:A, :B), 'sem consentimento Lucas não fala com o João');
select pg_temp.ok(pg_temp.envia(:A, (select id from u where n = 'P')) and pg_temp.envia((select id from u where n = 'M'), :A), 'mas continua falando com os responsáveis');
select pg_temp.como((select id from u where n = 'M')); set role authenticated;
select pg_temp.ok(public.bag3r_alertas()->0->>'texto' like '%revogou o consentimento%', 'mãe é avisada da revogação');
select pg_temp.ok(public.bag3r_consentir(:A, private.versao_termos()), 'mãe consente');
reset role;
select pg_temp.ok(private.ativo(:A), 'consentimento de um responsável basta');
select pg_temp.como(:A); set role authenticated;
select pg_temp.ok((public.bag3r_termos()->>'consentimento')::boolean and not (public.bag3r_termos()->>'privacidade_ok')::boolean, 'Lucas vê o consentimento e ainda não leu o aviso');
select public.bag3r_aceitar_privacidade(private.versao_termos());
select pg_temp.ok((public.bag3r_termos()->>'privacidade_ok')::boolean, 'Lucas registra que leu o aviso de privacidade');
select pg_temp.ok(public.bag3r_meus_dados()->'voce'->'perfil'->>'papel' = 'crianca' and jsonb_array_length(public.bag3r_meus_dados()->'seus_filhos') = 0, 'Lucas baixa os próprios dados');
reset role;
select pg_temp.como((select id from u where n = 'P')); set role authenticated;
select pg_temp.ok(jsonb_array_length(public.bag3r_meus_dados()->'seus_filhos') = 1 and public.bag3r_meus_dados()->'voce'->'perfil'->>'nome' = 'Pedro Kahn', 'Pedro baixa os dados dele e só do filho dele');
reset role;
select private.retencao();
select pg_temp.ok(true, 'limpeza dos prazos roda');

-- responsáveis escolhidos filho por filho (filhos de mães/pais diferentes)
select pg_temp.como((select id from u where n = 'P')); set role authenticated;
do $$ begin perform public.bag3r_gerar_convite('coresp'); raise exception 'x'; exception when others then perform pg_temp.ok(sqlerrm = 'versao_antiga', 'convite antigo de outro responsável não é mais gerado'); end $$;
select public.bag3r_gerar_convite('crianca') as cbia \gset
reset role;
insert into u values ('BIA', pg_temp.registra('Bia Kahn', :'cbia'));
select pg_temp.ok(not private.eh_resp((select id from u where n = 'M'), (select id from u where n = 'BIA')), 'filha nova do pai não fica ligada à mãe do Lucas');
select pg_temp.como((select id from u where n = 'P')); set role authenticated;
do $$ begin perform public.bag3r_convite_resp('{}'::uuid[]); raise exception 'x'; exception when others then perform pg_temp.ok(sqlerrm = 'escolha_filho', 'convite de responsável exige escolher filho'); end $$;
select public.bag3r_convite_resp(array[(select id from u where n = 'BIA')]::uuid[]) as cbr \gset
reset role;
select pg_temp.como((select id from u where n = 'Q')); set role authenticated;
do $$ begin perform public.bag3r_convite_resp(array['00000000-0000-0000-0000-00000000000a']::uuid[]); raise exception 'x'; exception when others then perform pg_temp.ok(sqlerrm = 'nao_e_seu_filho', 'não convida responsável para filho que não é seu'); end $$;
select pg_temp.ok((public.bag3r_usar_convite_resp(:'cbr')->>'ok')::boolean, 'responsável que já tem conta usa o código');
select pg_temp.ok(not (public.bag3r_usar_convite_resp(:'cbr')->>'ok')::boolean, 'código já usado não vale de novo');
reset role;
select pg_temp.ok(private.eh_resp((select id from u where n = 'Q'), (select id from u where n = 'BIA')), 'ficou responsável só da Bia');
select pg_temp.ok(not private.eh_resp((select id from u where n = 'Q'), :A), 'e não do Lucas');
select pg_temp.ok((select count(*) from public.alertas where tipo = 'conta' and responsavel = (select id from u where n = 'P') and texto like '%agora também é responsável de%' and crianca = (select id from u where n = 'BIA')) = 1, 'quem já cuidava é avisado do novo responsável');
select pg_temp.como((select id from u where n = 'P')); set role authenticated;
select pg_temp.ok(jsonb_array_length(public.bag3r_responsaveis_de((select id from u where n = 'BIA'))) = 2, 'Bia tem 2 responsáveis');
select pg_temp.ok(public.bag3r_remover_responsavel((select id from u where n = 'BIA'), (select id from u where n = 'Q')) = 'ok', 'pai tira o outro responsável da Bia');
do $$ begin perform public.bag3r_remover_responsavel((select id from u where n = 'BIA'), (select id from u where n = 'P')); raise exception 'x'; exception when others then perform pg_temp.ok(sqlerrm = 'ultimo_responsavel', 'não tira o último responsável'); end $$;
reset role;
select pg_temp.ok((select count(*) from public.alertas where tipo = 'conta' and responsavel = (select id from u where n = 'Q') and texto like '%tirou você dos responsáveis de%') = 1, 'quem saiu é avisado');

rollback;
