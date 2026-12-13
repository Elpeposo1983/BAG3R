// Bag3r: acorda o aparelho com um aviso (Web Push) quando chega mensagem ou chamada.
// O aviso de mensagem vai vazio: o servidor não sabe o conteúdo nem quem mandou.
// O alerta do "Mostrar pro responsável" e o aviso do relatório do dia levam só {t:'alerta'|'relatorio'}
// (cifrado para o aparelho), para a notificação mostrar o texto certo. Não dizem quem nem qual conversa.
// O aviso de ligação recebida (envelope kind 'c') leva só {t:'lig'}: o celular mostra "Alguém está te ligando" e vibra.
// O aviso de videochamada entre crianças leva o texto "<criança> iniciou uma chamada de vídeo com <outra>.".
import { createClient } from 'npm:@supabase/supabase-js@2';

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const b64u = (b: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const de64u = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), c => c.charCodeAt(0));
const te = new TextEncoder();
let KEYS: { pub: string; priv: CryptoKey } | null = null;

async function chaves() {
  if (KEYS) return KEYS;
  let { data } = await admin.from('push_config').select('public_key,private_jwk').eq('id', 1).maybeSingle();
  if (!data) {
    const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
    const jwk = await crypto.subtle.exportKey('jwk', kp.privateKey);
    const raw = await crypto.subtle.exportKey('raw', kp.publicKey);
    await admin.from('push_config').insert({ id: 1, public_key: b64u(raw), private_jwk: jwk });
    ({ data } = await admin.from('push_config').select('public_key,private_jwk').eq('id', 1).maybeSingle());
  }
  const priv = await crypto.subtle.importKey('jwk', data!.private_jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  KEYS = { pub: data!.public_key, priv };
  return KEYS;
}
async function jwt(aud: string) {
  const k = await chaves();
  const h = b64u(te.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const p = b64u(te.encode(JSON.stringify({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: 'mailto:bag3r@users.noreply.github.com' })));
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, k.priv, te.encode(h + '.' + p));
  return { t: `${h}.${p}.${b64u(sig)}`, k: k.pub };
}

// RFC 8291 (aes128gcm): cifra o conteúdo para o aparelho.
const cat = (...a: Uint8Array[]) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of a) { o.set(x, i); i += x.length; } return o; };
async function hmac(key: Uint8Array, data: Uint8Array) {
  const k = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, data));
}
async function cifrar(texto: string, p256dh: string, auth: string) {
  const ua = de64u(p256dh), segredo = de64u(auth);
  const eph = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const as = new Uint8Array(await crypto.subtle.exportKey('raw', eph.publicKey));
  const uaKey = await crypto.subtle.importKey('raw', ua, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, eph.privateKey, 256));
  const ikm = await hmac(await hmac(segredo, shared), cat(te.encode('WebPush: info\0'), ua, as, new Uint8Array([1])));
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const prk = await hmac(salt, ikm);
  const cek = (await hmac(prk, cat(te.encode('Content-Encoding: aes128gcm\0'), new Uint8Array([1])))).slice(0, 16);
  const nonce = (await hmac(prk, cat(te.encode('Content-Encoding: nonce\0'), new Uint8Array([1])))).slice(0, 12);
  const k = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, k, cat(te.encode(texto), new Uint8Array([2]))));
  const rs = new Uint8Array([0, 0, 16, 0]); // 4096
  return cat(salt, rs, new Uint8Array([as.length]), as, ct);
}

Deno.serve(async (req) => {
  const url = new URL(req.url);
  if (req.method === 'GET' && url.searchParams.has('init')) { const k = await chaves(); return new Response(k.pub); }
  const secret = req.headers.get('x-aviso') ?? '';
  if (!secret) return new Response('nao_autorizado', { status: 401 });
  let body: any; try { body = await req.json(); } catch { return new Response('json', { status: 400 }); }
  const alerta = ['alerta', 'relatorio', 'chamada', 'aviso'].includes(body.tipo);
  // ligação recebida: vai sempre, sem o intervalo de 15 s e mesmo que o aparelho tenha sido visto há pouco
  // (quem acabou de fechar o app ainda conta como online por 45 s). O app aberto não mostra o aviso duas vezes.
  const lig = !alerta && body.kind === 'c';
  const alvos = alerta || lig
    ? await admin.rpc('bag3r_aviso_alvos', { p_secret: secret, p_device: body.device, p_alerta: true })
    : await admin.rpc('bag3r_aviso_alvos', { p_secret: secret, p_device: body.device });
  if (alvos.error) return new Response('nao_autorizado', { status: 401 });
  let enviados = 0;
  for (const s of (alvos.data as any[]) ?? []) {
    try {
      const { t, k } = await jwt(new URL(s.endpoint).origin);
      const headers: Record<string, string> = { TTL: lig ? '60' : '86400', Urgency: 'high', Authorization: `vapid t=${t}, k=${k}` };
      let corpo: Uint8Array | null = null;
      if ((alerta || lig) && s.p256dh && s.auth) {
        corpo = await cifrar(JSON.stringify(lig ? { t: 'lig' } : { t: body.tipo, txt: typeof body.texto === 'string' ? body.texto.slice(0, 200) : undefined }), s.p256dh, s.auth);
        headers['Content-Encoding'] = 'aes128gcm'; headers['Content-Type'] = 'application/octet-stream';
      } else headers['Content-Length'] = '0';
      const r = await fetch(s.endpoint, { method: 'POST', headers, body: corpo });
      if (r.status === 404 || r.status === 410) await admin.rpc('bag3r_aviso_remover', { p_secret: secret, p_endpoint: s.endpoint });
      else if (r.ok) enviados++;
      await r.body?.cancel();
    } catch (_) { /* segue */ }
  }
  return new Response(JSON.stringify({ ok: true, enviados }), { headers: { 'Content-Type': 'application/json' } });
});
