-- Pedido de amizade novo: avisa (lista de avisos + notificação no celular) os responsáveis que precisam aprovar.
alter table public.alertas drop constraint alertas_tipo_check;
alter table public.alertas add constraint alertas_tipo_check
  check (tipo = any (array['mostrar','chamada','denuncia','aparelho','senha','conta','filtro','amizade']));

create or replace function public.bag3r_pedir_amizade(p_nome text, p_crianca uuid default null)
returns text language plpgsql security definer set search_path to '' as $function$
declare me uuid := auth.uid(); quem uuid := coalesce(p_crianca, auth.uid()); outro uuid; x uuid; y uuid; pelo_resp boolean := false;
        r uuid; n_quem text; n_outro text;
begin
  if p_crianca is not null then perform private.exige_resp_de(p_crianca); pelo_resp := true; end if;
  if private.papel(quem) <> 'crianca' or not private.ativo(quem) then raise exception 'conta_nao_ativa'; end if;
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

  -- avisos para quem precisa aprovar
  n_quem := coalesce(private.nome_de(quem), 'Uma criança'); n_outro := coalesce(private.nome_de(outro), 'outra criança');
  for r in select responsavel from public.responsaveis where crianca = outro loop
    perform private.alertar(r, outro, 'amizade',
      n_quem || ' quer fazer amizade com ' || n_outro || ' no Bag3r. Abra Ajustes > Família para aprovar ou recusar.', me, quem);
  end loop;
  if not pelo_resp then
    for r in select responsavel from public.responsaveis where crianca = quem loop
      perform private.alertar(r, quem, 'amizade',
        n_quem || ' pediu amizade com ' || n_outro || ' no Bag3r. Abra Ajustes > Família para aprovar ou recusar.', me, outro);
    end loop;
  end if;
  return 'pedido';
end $function$;
