// Bag3r: exclui uma conta e todos os dados dela no servidor (LGPD, art. 18).
// Pode: a própria pessoa (adulto), ou o responsável de uma criança. A criança pede ao responsável.
// O histórico de conversas fica só nos aparelhos; o app apaga o do aparelho de quem excluiu.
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
  let body: any; try { body = await req.json(); } catch { body = {}; }
  const alvo = typeof body?.alvo === 'string' && body.alvo ? body.alvo : who.data.user.id;
  if (!/^[0-9a-f-]{36}$/i.test(alvo)) return json({ erro: 'invalido' }, 400);
  const pode = await admin.rpc('bag3r_pode_excluir', { p_caller: who.data.user.id, p_alvo: alvo });
  if (pode.error || pode.data !== 'ok') return json({ erro: pode.data || 'falhou' }, 403);
  // arquivos em trânsito (fotos, áudios) enviados por essa conta
  try {
    const l = await admin.storage.from('transit').list(alvo, { limit: 1000 });
    const nomes = (l.data || []).map(f => `${alvo}/${f.name}`);
    if (nomes.length) await admin.storage.from('transit').remove(nomes);
  } catch (_) { /* segue */ }
  const r = await admin.auth.admin.deleteUser(alvo); // apaga em cascata: perfil, aparelhos, amizades, relatórios, avisos
  if (r.error) return json({ erro: 'falhou' }, 400);
  return json({ ok: true });
});
