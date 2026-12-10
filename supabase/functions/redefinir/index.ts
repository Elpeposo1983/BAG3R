// Bag3r: define uma senha nova para quem esqueceu a sua.
// Pode: o responsável da criança; o administrador só redefine a senha de responsáveis.
// O dono da conta (e os responsáveis, se for criança) recebe um aviso.
import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ erro: 'metodo' }, 405);
  const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const who = await admin.auth.getUser(jwt);
  if (who.error || !who.data.user) return json({ erro: 'nao_autorizado' }, 401);

  let body: any;
  try { body = await req.json(); } catch { return json({ erro: 'json_invalido' }, 400); }
  const { username, password } = body ?? {};
  if (typeof username !== 'string' || typeof password !== 'string') return json({ erro: 'dados_incompletos' }, 400);
  if (password.length < 8) return json({ erro: 'senha_curta' }, 400);

  const u = await admin.rpc('bag3r_uid', { p_username: username });
  if (u.error || !u.data) return json({ erro: 'nao_encontrado' }, 404);
  const pode = await admin.rpc('bag3r_pode_administrar', { p_caller: who.data.user.id, p_alvo: u.data });
  if (pode.error || pode.data !== true) return json({ erro: 'apenas_responsavel' }, 403);
  const r = await admin.auth.admin.updateUserById(u.data as string, { password });
  if (r.error) return json({ erro: 'falhou' }, 400);
  await admin.rpc('bag3r_aviso_senha', { p_alvo: u.data, p_por: who.data.user.id }); // a pessoa (e os responsáveis) ficam sabendo
  return json({ ok: true });
});
