// Bag3r: troca o nome de login. A própria pessoa troca o seu; o responsável
// troca o do filho; o responsável administrador pode trocar o de qualquer um.
import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, 'Content-Type': 'application/json' } });
const erro = (m: string) => (m.match(/nome_invalido|nome_em_uso/) || ['falhou'])[0];

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ erro: 'metodo' }, 405);
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  const who = await admin.auth.getUser(jwt);
  if (who.error || !who.data.user) return json({ erro: 'nao_autorizado' }, 401);
  let body: any; try { body = await req.json(); } catch { return json({ erro: 'json_invalido' }, 400); }
  const novo = typeof body?.novo === 'string' ? body.novo.trim().replace(/\s+/g, ' ') : '';
  if (!novo) return json({ erro: 'nome_invalido' }, 400);

  let alvo = who.data.user.id;
  if (typeof body.atual === 'string' && body.atual.trim()) {
    const u = await admin.rpc('bag3r_uid', { p_username: body.atual });
    if (u.error || !u.data) return json({ erro: 'nao_encontrado' }, 404);
    if (u.data !== alvo) {
      const pode = await admin.rpc('bag3r_pode_administrar', { p_caller: who.data.user.id, p_alvo: u.data });
      if (pode.error || pode.data !== true) return json({ erro: 'apenas_responsavel' }, 403);
    }
    alvo = u.data as string;
  }
  const chk = await admin.rpc('bag3r_rename_check', { p_uid: alvo, p_new: novo });
  if (chk.error) return json({ erro: erro(chk.error.message || '') }, 400);
  const up = await admin.auth.admin.updateUserById(alvo, { email: chk.data as string, email_confirm: true });
  if (up.error) return json({ erro: 'falhou' }, 400);
  const sv = await admin.rpc('bag3r_rename_save', { p_uid: alvo, p_new: novo });
  if (sv.error) return json({ erro: 'falhou' }, 400);
  return json({ ok: true, uid: alvo, nome: novo });
});
