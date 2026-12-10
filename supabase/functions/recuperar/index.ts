// Bag3r: recupera o acesso de um ADMINISTRADOR pelo e-mail de recuperação.
// O e-mail fica guardado no cofre do servidor (vault, "bag3r_email_recuperacao"), nunca no código do app.
// 1) "enviar": manda para esse e-mail um link de acesso (e, se o modelo de e-mail tiver, um código).
// 2) "confirmar": com o link (token) ou o código, define a nova senha do administrador escolhido.
import { createClient } from 'npm:@supabase/supabase-js@2';

const APP = 'https://elpeposo1983.github.io/BAG3R/';
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, 'Content-Type': 'application/json' } });
const URL_SB = Deno.env.get('SUPABASE_URL')!;
const admin = createClient(URL_SB, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const publico = () => createClient(URL_SB, Deno.env.get('SUPABASE_ANON_KEY')!, { auth: { persistSession: false } });
const mascara = (e: string) => { const [u, d] = e.split('@'); return u.slice(0, 1) + '***@' + d.slice(0, 1) + '***' + d.slice(d.indexOf('.')); };

async function contaRecuperacao(email: string) {
  const c = await admin.auth.admin.createUser({ email, email_confirm: true });
  if (!c.error) return c.data.user!;
  for (let page = 1; page <= 10; page++) {
    const l = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    const u = l.data?.users.find(x => (x.email || '').toLowerCase() === email.toLowerCase());
    if (u) { if (!u.email_confirmed_at) await admin.auth.admin.updateUserById(u.id, { email_confirm: true }); return u; }
    if (!l.data || l.data.users.length < 1000) break;
  }
  return null;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ erro: 'metodo' }, 405);
  let body: any; try { body = await req.json(); } catch { return json({ erro: 'json_invalido' }, 400); }
  const e = await admin.rpc('bag3r_email_recuperacao');
  const email = typeof e.data === 'string' ? e.data.trim() : '';
  if (!email) return json({ erro: 'sem_email_de_recuperacao' }, 500);

  if (body?.acao === 'enviar') {
    const u = await contaRecuperacao(email);
    if (!u) return json({ erro: 'falhou' }, 500);
    const r = await publico().auth.signInWithOtp({ email, options: { shouldCreateUser: false, emailRedirectTo: APP + '?recuperar=1' } });
    if (r.error) return json({ erro: 'envio_falhou', detalhe: r.error.message }, 400);
    return json({ ok: true, para: mascara(email) });
  }

  if (body?.acao === 'confirmar') {
    const { usuario, senha, token, codigo } = body;
    if (typeof usuario !== 'string' || typeof senha !== 'string') return json({ erro: 'dados_incompletos' }, 400);
    if (senha.length < 8) return json({ erro: 'senha_curta' }, 400);
    let ok = false;
    if (typeof token === 'string' && token) {
      const w = await admin.auth.getUser(token);
      const u = w.data?.user;
      ok = !!u && (u.email || '').toLowerCase() === email.toLowerCase() && !!u.last_sign_in_at && Date.now() - Date.parse(u.last_sign_in_at) < 60 * 60000;
    } else if (typeof codigo === 'string' && /^\d{6,10}$/.test(codigo.trim())) {
      const v = await publico().auth.verifyOtp({ email, token: codigo.trim(), type: 'email' });
      ok = !v.error && (v.data.user?.email || '').toLowerCase() === email.toLowerCase();
    }
    if (!ok) return json({ erro: 'link_invalido' }, 401);
    const alvo = await admin.rpc('bag3r_admin_por_nome', { p_username: usuario });
    if (alvo.error || !alvo.data) return json({ erro: 'nao_e_admin' }, 404);
    const r = await admin.auth.admin.updateUserById(alvo.data as string, { password: senha });
    if (r.error) return json({ erro: 'falhou' }, 400);
    await admin.rpc('bag3r_aviso_senha', { p_alvo: alvo.data, p_por: null });
    if (typeof token === 'string' && token) await admin.auth.admin.signOut(token).catch(() => {});
    return json({ ok: true });
  }
  return json({ erro: 'acao_invalida' }, 400);
});
