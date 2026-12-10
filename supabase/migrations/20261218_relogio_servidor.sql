-- Hora do servidor: o app acerta o próprio relógio por ela, para as mensagens ficarem na ordem certa
-- mesmo quando o relógio de algum aparelho está adiantado ou atrasado.
create or replace function public.bag3r_agora() returns timestamptz language sql stable set search_path = '' as $$ select now() $$;
revoke execute on function public.bag3r_agora() from public, anon;
grant execute on function public.bag3r_agora() to authenticated;
