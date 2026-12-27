// Bag3r 6.1 — cliente. O servidor (Supabase) só repassa envelopes cifrados;
// histórico, contatos e chaves privadas ficam neste computador.
'use strict';
{
const VERSAO = '7.7.1';
const SB_URL = 'https://kilrigxkhxhuqxdwenqn.supabase.co';
const SB_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImtpbHJpZ3hraHhodXF4ZHdlbnFuIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTY3MDM3NzksImV4cCI6MjExMjI3OTc3OX0.FvQCsZ_hfW3iMCFUQksqHplivhlFEu0wY7iF1IPnb68';
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const te = new TextEncoder(), td = new TextDecoder();
const ERR = {
  nome_invalido: 'Use seu nome real: só letras, de 2 a 25 caracteres.',
  nome_em_uso: 'Já existe alguém com esse nome. Use nome e sobrenome (ex.: Jó Silva).',
  convite_invalido: 'Convite inválido, já usado ou vencido.',
  senha_curta: 'A senha precisa ter pelo menos 8 caracteres.',
  dados_incompletos: 'Preencha todos os campos.',
  nao_encontrado: 'Não encontrei ninguém com esse nome.',
};

function toast(t, ms = 2800) { const el = $('#toast'); el.textContent = t; el.hidden = false; clearTimeout(toast.h); toast.h = setTimeout(() => el.hidden = true, ms); }

/* ---------- lançador local (janela do Windows) ---------- */
const DESKTOP = location.hostname === '127.0.0.1';
const PLATAFORMA = DESKTOP ? 'windows' : /Android/i.test(navigator.userAgent) ? 'android' : /iPhone|iPad|iPod/i.test(navigator.userAgent) ? 'ios' : 'web';
const local = (p, o = {}) => !DESKTOP ? Promise.reject(new Error('web')) : fetch(p, { ...o, headers: { 'X-Bag3r': '1', ...(o.headers || {}) } });
const ping = () => local('/local/ping').catch(() => {});
if (DESKTOP) { ping(); setInterval(ping, 20000); }
if (!DESKTOP && 'serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

/* ---------- Supabase ---------- */
if (!window.supabase) {
  document.body.innerHTML = '<div style="padding:40px;font:16px system-ui;text-align:center">Sem internet para iniciar o Bag3r.<br><br><button onclick="location.reload()" style="padding:10px 18px">Tentar de novo</button></div>';
  throw new Error('supabase-js indisponível');
}
// 7.4: link de recuperação do administrador (chega por e-mail). Lido antes de criar o cliente e tirado da barra de endereço.
const RECUPERAR = (() => {
  const q = new URLSearchParams(location.search); if (!q.has('recuperar')) return null;
  const h = new URLSearchParams(location.hash.slice(1));
  const r = { tok: h.get('access_token') || '', err: h.get('error_description') || q.get('error_description') || '' };
  history.replaceState(null, '', location.pathname); return r;
})();
const sb = window.supabase.createClient(SB_URL, SB_KEY, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: 'bag3r-sessao' } });

/* ---------- banco local (IndexedDB, um por conta) ---------- */
let DB = null;
const idb = r => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
function openDB(uid) {
  const r = indexedDB.open('bag3r-' + uid, 1);
  r.onupgradeneeded = () => { const d = r.result; d.createObjectStore('kv'); d.createObjectStore('contacts', { keyPath: 'id' }); d.createObjectStore('msgs', { keyPath: 'id' }).createIndex('chat', 'chat'); d.createObjectStore('blobs'); };
  return idb(r);
}
const st = (n, m = 'readonly') => DB.transaction(n, m).objectStore(n);
const get = (n, k) => idb(st(n).get(k));
const put = (n, v, k) => idb(k === undefined ? st(n, 'readwrite').put(v) : st(n, 'readwrite').put(v, k));
const all = n => idb(st(n).getAll());
const byChat = c => idb(st('msgs').index('chat').getAll(c));
// Relógio do Bag3r = relógio do servidor. Aparelhos com hora errada (adiantada/atrasada) deixavam as
// mensagens fora de ordem; agora toda mensagem usa a hora do servidor.
let RELOGIO = 0;
const agora = () => Date.now() + RELOGIO;
async function acertarRelogio() {
  try {
    const t0 = Date.now(); const { data, error } = await sb.rpc('bag3r_agora'); const t1 = Date.now();
    if (!error && data) { const srv = Date.parse(data); if (srv) RELOGIO = Math.round(srv - (t0 + t1) / 2); }
  } catch {}
}
// altera uma mensagem dentro de uma única transação (evita que duas atualizações se apaguem)
function patchMsg(id, fn) {
  return new Promise((ok, no) => {
    const t = DB.transaction('msgs', 'readwrite'), s = t.objectStore('msgs'), r = s.get(id); let out = null;
    r.onsuccess = () => { const m = r.result; if (m && fn(m) !== false) { s.put(m); out = m; } };
    t.oncomplete = () => ok(out); t.onerror = () => no(t.error); t.onabort = () => no(t.error);
  });
}

/* ---------- criptografia ---------- */
function b64(buf) { const u = new Uint8Array(buf); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); }
function ub64(s) { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; }
const EC = { name: 'ECDH', namedCurve: 'P-256' }, DS = { name: 'ECDSA', namedCurve: 'P-256' };
const pubJwk = j => ({ kty: 'EC', crv: 'P-256', x: j.x, y: j.y });
let K = null; // {dev, e, s, pub}
async function newKeys() {
  const e = await crypto.subtle.generateKey(EC, false, ['deriveBits']);
  const s = await crypto.subtle.generateKey(DS, false, ['sign', 'verify']);
  const pub = JSON.stringify({ e: pubJwk(await crypto.subtle.exportKey('jwk', e.publicKey)), s: pubJwk(await crypto.subtle.exportKey('jwk', s.publicKey)) });
  return { e, s, pub };
}
async function aesKey(priv, pub, salt) {
  const bits = await crypto.subtle.deriveBits({ name: 'ECDH', public: pub }, priv, 256);
  const hk = await crypto.subtle.importKey('raw', bits, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt, info: te.encode('bag3r-v6') }, hk, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
async function seal(pubStr, bytes) {
  const their = await crypto.subtle.importKey('jwk', JSON.parse(pubStr).e, EC, false, []);
  const eph = await crypto.subtle.generateKey(EC, true, ['deriveBits']);
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const k = await aesKey(eph.privateKey, their, salt);
  const c = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k, bytes);
  return JSON.stringify({ v: 6, e: pubJwk(await crypto.subtle.exportKey('jwk', eph.publicKey)), s: b64(salt), i: b64(iv), c: b64(c) });
}
async function unseal(payload) {
  const p = JSON.parse(payload);
  const ep = await crypto.subtle.importKey('jwk', p.e, EC, false, []);
  const k = await aesKey(K.e.privateKey, ep, ub64(p.s));
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: ub64(p.i) }, k, ub64(p.c)));
}
const signStr = async s => b64(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, K.s.privateKey, te.encode(s)));
async function verifyStr(pubStr, s, sig) {
  const k = await crypto.subtle.importKey('jwk', JSON.parse(pubStr).s, DS, false, ['verify']);
  return crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, k, ub64(sig), te.encode(s));
}

/* ---------- estado ---------- */
let ME = null;      // {uid, username, admin}
let CUR = null;     // id do contato aberto
let CH = null;      // canal de tempo real
const devCache = new Map(), userDevs = new Map(), urls = new Map();

async function deviceInfo(id) {
  if (devCache.has(id)) return devCache.get(id);
  const { data, error } = await sb.from('devices').select('id,user_id,public_key').eq('id', id).maybeSingle();
  if (error) throw Object.assign(error, { retry: true });
  if (data) devCache.set(id, data);
  return data;
}
const DEVID = new Map();
async function devicesById(uid, fresh) {
  const c = DEVID.get(uid);
  if (!fresh && c && Date.now() - c.at < 120000) return c.rows;
  const { data, error } = await sb.rpc('find_devices', { p_uid: uid });
  if (error) throw error;
  DEVID.set(uid, { at: Date.now(), rows: data || [] });
  return data || [];
}
const dn = c => (c && (c.alias || c.name)) || '?';
async function devicesOf(username, fresh) {
  const c = userDevs.get(username.toLowerCase());
  if (!fresh && c && Date.now() - c.at < 120000) return c.rows;
  const { data, error } = await sb.rpc('find_user', { p_username: username });
  if (error) throw error;
  userDevs.set(username.toLowerCase(), { at: Date.now(), rows: data || [] });
  return data || [];
}

/* ---------- entrar / criar conta ---------- */
let signMode = false;
function setMode(s) {
  signMode = s; $('#tLogin').setAttribute('aria-selected', !s); $('#tSign').setAttribute('aria-selected', s);
  $('#signExtra').hidden = !s; $('#aGo').textContent = s ? 'Criar conta' : 'Entrar'; $('#aErr').textContent = '';
  $('#aPass').autocomplete = s ? 'new-password' : 'current-password';
}
$('#tLogin').onclick = () => setMode(false); $('#tSign').onclick = () => setMode(true);
document.addEventListener('click', e => { const b = e.target.closest('.eye'); if (!b) return; const i = b.parentElement.querySelector('input'); i.type = i.type === 'password' ? 'text' : 'password'; b.setAttribute('aria-label', i.type === 'password' ? 'Ver senha' : 'Esconder senha'); });

$('#fAuth').addEventListener('submit', async e => {
  e.preventDefault();
  const u = normNome($('#aUser').value), p = $('#aPass').value, btn = $('#aGo');
  $('#aErr').textContent = '';
  if (signMode && p !== $('#aPass2').value) { $('#aErr').textContent = 'As senhas não são iguais.'; return; }
  if (signMode && !$('#aRegras').checked) { $('#aErr').textContent = 'Leia e aceite as regras e o Aviso de Privacidade para criar a conta.'; return; }
  if (signMode) try { sessionStorage.setItem('bag3r-priv', TERMOS_TXT.VERSAO); } catch {}
  btn.disabled = true; btn.textContent = signMode ? 'Criando…' : 'Entrando…';
  try { signMode ? await signup(u, p, $('#aInv').value.trim()) : await login(u, p); }
  catch (er) { $('#aErr').textContent = er.message || 'Algo deu errado. Tente de novo.'; }
  finally { btn.disabled = false; btn.textContent = signMode ? 'Criar conta' : 'Entrar'; }
  try { if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission().then(p => { if (p === 'granted' && ME) setupPush(false); }); } catch {}
});

async function login(username, password) {
  const { data: email, error: e1 } = await sb.rpc('bag3r_email', { p_username: username });
  if (e1) throw new Error('Sem conexão com o servidor.');
  const { data, error } = await sb.auth.signInWithPassword({ email, password });
  if (error) throw new Error('Usuário ou senha incorretos.');
  await startSession(data.user, username);
}
async function signup(username, password, invite) {
  if (!NOME_RE.test(username)) throw new Error(ERR.nome_invalido);
  if (password.length < 8) throw new Error(ERR.senha_curta);
  const keys = await newKeys();
  let r, j = {};
  try {
    r = await fetch(SB_URL + '/functions/v1/cadastro', { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: SB_KEY, Authorization: 'Bearer ' + SB_KEY }, body: JSON.stringify({ username, password, invite, public_key: keys.pub, platform: PLATAFORMA }) });
    j = await r.json();
  } catch { throw new Error('Sem conexão com o servidor.'); }
  if (!r.ok || !j.ok) throw new Error(ERR[j.erro] || 'Não foi possível criar a conta.');
  const { data, error } = await sb.auth.signInWithPassword({ email: j.email, password });
  if (error) throw new Error('Conta criada, mas não consegui entrar. Tente pela aba Entrar.');
  DB = await openDB(data.user.id);
  await put('kv', { dev: j.device_id, e: keys.e, s: keys.s, pub: keys.pub }, 'keys');
  await startSession(data.user, username);
}

async function startSession(user, username) {
  if (!DB) DB = await openDB(user.id);
  await acertarRelogio();
  await put('kv', { username }, 'me');
  K = await get('kv', 'keys');
  if (K) { // o aparelho ainda existe no servidor?
    const { data } = await sb.from('devices').select('id').eq('id', K.dev).maybeSingle();
    if (!data) K = null;
  }
  if (!K) {
    const keys = await newKeys();
    const { data, error } = await sb.from('devices').insert({ user_id: user.id, public_key: keys.pub, platform: PLATAFORMA }).select('id').single();
    if (error) throw new Error('Não consegui registrar este computador.');
    K = { dev: data.id, ...keys };
    await put('kv', K, 'keys');
  }
  const { data: prof } = await sb.from('profiles').select('is_admin').eq('user_id', user.id).maybeSingle();
  ME = { uid: user.id, username, admin: !!(prof && prof.is_admin) };
  $('#auth').hidden = true; $('#main').hidden = false;
  try { await sb.rpc('bag3r_definir_nome', { p_nome: username }); } catch {}
  await carregarFamilia(true);
  await renderList();
  listen(); await fetchInbox();
  if (ME.admin) checkLocalInvites();
  afterLogin();
}

/* ---------- receber ---------- */
const seen = new Set(); let queue = Promise.resolve();
const enqueue = env => { queue = queue.then(() => handle(env)).catch(e => console.error(e)); return queue; };
async function fetchInbox() {
  if (!K) return;
  const { data, error } = await sb.from('envelopes').select('id,payload,media_id,created_at').eq('recipient_device', K.dev).order('created_at').limit(200);
  if (error) { setNet(false); return; }
  setNet(true);
  for (const env of data) enqueue(env);
  await queue;
  if (data.length === 200) fetchInbox();
}
function listen() {
  if (CH) sb.removeChannel(CH);
  CH = sb.channel('caixa-' + K.dev)
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'envelopes', filter: 'recipient_device=eq.' + K.dev }, p => enqueue(p.new))
    .subscribe(s => { if (s === 'SUBSCRIBED') fetchInbox(); });
}
async function handle(env) {
  if (seen.has(env.id)) return; seen.add(env.id);
  try {
    const inner = JSON.parse(td.decode(await unseal(env.payload)));
    const dv = await deviceInfo(inner.d);
    if (!dv || !(await verifyStr(dv.public_key, inner.b, inner.s))) throw new Error('assinatura inválida');
    const body = JSON.parse(inner.b);
    if (body.from !== dv.user_id || body.to !== K.dev) throw new Error('remetente inválido');
    await ingest(body, env);
  } catch (e) {
    if (e && e.retry) { seen.delete(env.id); return; }
    console.warn('envelope descartado', e);
  }
  await sb.from('envelopes').delete().eq('id', env.id);
}

const KEEP = ['msg', 'img', 'audio', 'video', 'file', 'sticker', 'loc', 'poll', 'duel', 'duelres', 'gsys'];
const okAvatar = a => typeof a === 'string' && a.length < 90000 && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(a);
const cleanMembers = ms => Array.isArray(ms) ? ms.filter(x => x && typeof x.id === 'string' && typeof x.name === 'string').slice(0, 100).map(x => ({ id: x.id, name: x.name.slice(0, 20) })) : [];
const cleanReply = r => r && typeof r.id === 'string' ? { id: r.id, name: String(r.name || '').slice(0, 20), text: String(r.text || '').slice(0, 120) } : null;
const delKey = (n, k) => idb(st(n, 'readwrite').delete(k));

async function ingest(b, env) {
  if (typeof b.t !== 'string' || typeof b.id !== 'string') return;
  const mine = b.from === ME.uid;
  if (!mine) { const s = await get('contacts', b.from); if (s && s.blocked) return; }
  if (b.t === 'call' || b.t === 'callans' || b.t === 'callend') return onCallSignal(b, mine);
  if (b.t === 'rcpt') return onRcpt(b, mine);
  if (b.t === 'vote') return onVote(b, mine);
  if (b.t === 'rename') return onRename(b, mine);
  if (b.t === 'adminrename') return mine ? undefined : onAdminRename(b);
  if (b.t === 'typing') return onTyping(b, mine);
  if (b.t === 'syncreq' || b.t === 'syncpart') return mine ? onSync(b) : undefined;
  if (b.t === 'gkick') return onKick(b, mine);
  if (b.t === 'relatorio') return onRelatorio(b, mine);
  if (b.t === 'escondida') return mine && typeof b.msg === 'string' ? esconderAqui(b.msg) : undefined;
  let chatId, c;
  if (b.group && typeof b.group.id === 'string') {
    chatId = b.group.id; c = await get('contacts', chatId);
    const g = b.group, gts = +g.ts || 0;
    if (!c) c = { id: chatId, group: true, name: String(g.name || 'Grupo').slice(0, 40), members: cleanMembers(g.members), gts, owner: g.owner, unread: 0 };
    else if (gts > (c.gts || 0)) { c.name = String(g.name || c.name).slice(0, 40); c.members = cleanMembers(g.members); c.gts = gts; }
    if (c.members.some(x => x.id === ME.uid)) c.left = false;
  } else {
    chatId = mine ? b.peer : b.from;
    c = (await get('contacts', chatId)) || { id: chatId, name: String(mine ? b.peerName : b.name).slice(0, 25), unread: 0 };
    if (!mine && typeof b.name === 'string' && b.name && c.name !== b.name.slice(0, 25)) c.name = b.name.slice(0, 25);
  }
  if (!chatId) return;
  if (b.t === 'del') return; // no Bag3r nenhuma mensagem é apagada (nem por crianças nem por responsáveis)
  if (b.t === 'profile') {
    if (!b.group && !mine && okAvatar(b.avatar)) { c.avatar = b.avatar; await put('contacts', c); renderList(); if (CUR === chatId) headerFor(c); }
    return;
  }
  if (b.t === 'gleave') {
    if (!c.group) return;
    c.members = (c.members || []).filter(x => x.id !== b.from); await put('contacts', c);
    await addSys(c, (mine ? 'Você' : String(b.name).slice(0, 20)) + ' saiu do grupo', b.ts);
    return;
  }
  if (!KEEP.includes(b.t)) return;
  if (await get('msgs', b.id)) return;
  const m = { id: b.id, chat: chatId, from: b.from, fromName: String(b.name || '').slice(0, 20), mine, ts: (env && Date.parse(env.created_at)) || +b.ts || agora(), sts: +b.ts || undefined, t: b.t, text: String(b.text || '').slice(0, 8000), game: b.game, seed: b.seed | 0, score: b.score | 0, ref: b.ref, status: 'sent', reply: cleanReply(b.reply) };
  Object.assign(m, cleanExtra(b));
  if (['img', 'audio', 'video', 'file'].includes(b.t) || (b.t === 'sticker' && b.media)) m.media = await fetchMedia(b.media, b.t);
  if (!mine && ehCrianca() && !comMeuResp(chatId) && (m.t === 'msg' || m.t === 'poll')) {
    const f = FILTRO(m.text + ' ' + (m.poll ? JSON.stringify(m.poll) : ''));
    if (f.sexual || f.ofensa) { m.filtro = f.sexual ? 'sexual' : 'ofensa'; if (f.sexual && m.from) avisarFiltro('sexual', m.from); }
  }
  if (!mine) { const l = (await get('kv', 'escondidas')) || []; if (l.includes(m.id)) { m.denunciada = true; if (m.media && m.media.blob && m.t !== 'sticker') { try { await delKey('blobs', m.media.blob); } catch {} m.media = { ...m.media, blob: null }; } } }
  await put('msgs', m);
  if (!mine && b.t !== 'gsys') queueRcpt(b.from, m.fromName, 'd', m.id);
  c.last = Math.max(c.last || 0, m.ts); c.preview = preview(m, c);
  const viewing = CUR === chatId && !document.hidden;
  if (!mine && !viewing) c.unread = (c.unread || 0) + 1;
  await put('contacts', c);
  renderList();
  if (CUR === chatId) { headerFor(c); renderMsgs(); if (viewing) markRead(chatId); }
  if (!mine && !viewing) notify(dn(c), (c.group ? m.fromName + ': ' : '') + preview(m, c, true));
}
async function fetchMedia(md, t) {
  md = md || {};
  const { data, error } = await sb.storage.from('transit').download(md.path);
  if (error) throw Object.assign(new Error('mídia'), { retry: !/not.?found|404/i.test(error.message || '') });
  const k = await crypto.subtle.importKey('raw', ub64(md.k), 'AES-GCM', false, ['decrypt']);
  const raw = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: ub64(md.iv) }, k, await data.arrayBuffer());
  const okType = { sticker: /^image\/(png|webp|jpeg|gif)$/, img: /^image\/(jpeg|png|webp|gif)$/, audio: /^audio\/(webm|mp4|ogg|mpeg|aac)(;[\w=.,\s-]*)?$/, video: /^video\/(mp4|webm|quicktime|3gpp)$/, file: /^[\w.+-]+\/[\w.+-]+$/ }[t];
  const type = okType.test(md.mime || '') ? md.mime : { sticker: 'image/png', img: 'image/jpeg', audio: 'audio/webm', video: 'video/mp4', file: 'application/octet-stream' }[t];
  const blobId = crypto.randomUUID();
  await put('blobs', new Blob([raw], { type }), blobId);
  return { blob: blobId, w: md.w | 0, h: md.h | 0, dur: +md.dur || 0, name: md.name ? cleanName(md.name) : undefined, size: +md.size || 0 };
}
async function addSys(c, text, ts, t = 'sys') {
  const m = { id: crypto.randomUUID(), chat: c.id, from: '', mine: false, ts: +ts || agora(), t, text };
  await put('msgs', m);
  c.last = Math.max(c.last || 0, m.ts); c.preview = text; await put('contacts', c);
  renderList(); if (CUR === c.id) renderMsgs();
}
function preview(m, c, bare) {
  if (m.deleted) return 'Mensagem apagada';
  if (m.denunciada) return 'Mensagem denunciada';
  if (m.filtro && !m.filtroVer) return '⚠️ Mensagem escondida pelo filtro';
  const who = !bare && m.mine ? 'Você: ' : '';
  if (m.t === 'img') return who + '📷 Foto';
  if (m.t === 'audio') return who + '🎤 Áudio';
  if (m.t === 'video') return who + '🎬 Vídeo';
  if (m.t === 'sticker') return who + '💟 Figurinha';
  if (m.t === 'loc') return who + '📍 Localização';
  if (m.t === 'poll') return who + '📊 ' + ((m.poll && m.poll.q) || 'Enquete');
  if (m.t === 'file') return who + '📎 ' + ((m.media && m.media.name) || 'Arquivo');
  if (m.t === 'sys' || m.t === 'calllog' || m.t === 'gsys') return m.text;
  if (m.t === 'duel') return (m.mine ? 'Você desafiou' : (m.fromName || dn(c)) + ' desafiou') + ' no ' + Games.name(m.game);
  if (m.t === 'duelres') return 'Resultado do desafio · ' + Games.name(m.game);
  return who + m.text.slice(0, 80);
}
function notify(title, body) {
  try {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    const opt = { body, icon: 'icone.png', badge: 'icone.png', tag: 'bag3r-' + title };
    if (!DESKTOP && navigator.serviceWorker) { navigator.serviceWorker.ready.then(r => r.showNotification(title, opt)).catch(() => {}); return; }
    const n = new Notification(title, opt); n.onclick = () => { window.focus(); n.close(); };
  } catch {}
}

/* ---------- enviar ---------- */
async function recipients(chat, opts = {}) {
  let out = [];
  if (chat.group) {
    for (const mb of chat.members || []) {
      if (mb.id === ME.uid) continue;
      try { out.push(...(await devicesById(mb.id, true))); } catch {}
    }
    if (!out.length && opts.own !== false && (chat.members || []).length > 1) throw new Error('Ninguém do grupo tem aparelho conectado.');
  } else {
    out = await devicesById(chat.id, true);
    if (!out.length) throw new Error(FAM ? motivoRecusa(chat) : dn(chat) + ' não tem nenhum aparelho conectado.');
  }
  if (opts.own !== false) out.push(...(await devicesById(ME.uid)).filter(d => d.device_id !== K.dev));
  return out;
}
function stampBody(chat, body) {
  const full = { ...body, from: ME.uid, name: ME.username, ts: body.ts || agora() };
  if (chat.group) full.group = { id: chat.id, name: chat.name, members: chat.members, ts: chat.gts, owner: chat.owner };
  else { full.peer = chat.id; full.peerName = chat.name; }
  return full;
}
async function deliver(targets, full, mediaId) {
  const rows = [];
  for (const d of targets) {
    const b = JSON.stringify({ ...full, to: d.device_id });
    const inner = JSON.stringify({ b, s: await signStr(b), d: K.dev });
    rows.push({ recipient_device: d.device_id, payload: await seal(d.public_key, te.encode(inner)), media_id: mediaId || null, kind: full.t === 'call' ? 'c' : (KEEP.includes(full.t) || full.t === 'gkick') ? 'm' : 's' });
  }
  if (!rows.length) return;
  const { error } = await sb.from('envelopes').insert(rows);
  if (error) throw Object.assign(new Error('Não foi possível enviar. Verifique a internet.'), { recusa: error.code === '42501' });
}
async function sendBody(chat, body, opts = {}) {
  try { await deliver(await recipients(chat, opts), stampBody(chat, body), body.media ? body.media.id : null); }
  catch (e) { if (e && e.recusa) { carregarFamilia(true); throw new Error(motivoRecusa(chat)); } throw e; }
  if (!chat.group) maybeSendProfile(chat);
}
async function maybeSendProfile(chat) {
  try {
    const av = await get('kv', 'avatar'); const c = await get('contacts', chat.id);
    if (!av || !c || c.avSent === av.v) return;
    c.avSent = av.v; await put('contacts', c);
    await deliver(await recipients(c, { own: false }), stampBody(c, { id: crypto.randomUUID(), t: 'profile', avatar: av.data }));
  } catch {}
}
async function sendLocal(chat, body, extra) {
  if (chat.blocked) { toast('Desbloqueie para enviar.'); return; }
  if (chat.left) { toast('Você saiu deste grupo.'); return; }
  body.id = body.id || crypto.randomUUID(); body.ts = agora();
  const m = { id: body.id, chat: chat.id, from: ME.uid, fromName: ME.username, mine: true, ts: body.ts, t: body.t, text: body.text || '', game: body.game, seed: body.seed, score: body.score, ref: body.ref, reply: body.reply || null, s: body.s, loc: body.loc, poll: body.poll, votes: body.poll ? {} : undefined, status: 'sending', ...(extra || {}) };
  await put('msgs', m);
  const c = (await get('contacts', chat.id)) || chat; c.last = m.ts; c.preview = preview(m, c); await put('contacts', c);
  if (CUR === chat.id) renderMsgs(); renderList();
  let okEnv = true; try { await sendBody(c, body); } catch (e) { okEnv = false; toast(e.message); }
  m.status = okEnv ? 'sent' : 'failed'; if (okEnv) delete m.out; else m.out = body;
  await patchMsg(m.id, x => { x.status = m.status; if (okEnv) delete x.out; else x.out = body; }); if (CUR === chat.id) renderMsgs();
}
async function shrink(file, max = 1600, square) {
  const bmp = await createImageBitmap(file);
  let sx = 0, sy = 0, sw = bmp.width, sh = bmp.height;
  if (square) { const s = Math.min(sw, sh); sx = (sw - s) / 2; sy = (sh - s) / 2; sw = sh = s; }
  const s = Math.min(1, max / Math.max(sw, sh)), w = Math.round(sw * s), h = Math.round(sh * s);
  const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').drawImage(bmp, sx, sy, sw, sh, 0, 0, w, h);
  const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', square ? 0.75 : 0.82));
  return { blob, w, h, canvas: c };
}
async function sendMedia(chat, blob, t, meta) {
  if (chat.blocked) { toast('Desbloqueie para enviar.'); return; }
  if (chat.left) { toast('Você saiu deste grupo.'); return; }
  const blobId = crypto.randomUUID(); await put('blobs', blob, blobId);
  const id = crypto.randomUUID(), ts = agora(), reply = takeReply();
  const m = { id, chat: chat.id, from: ME.uid, fromName: ME.username, mine: true, ts, t, text: '', media: { blob: blobId, ...meta }, reply, status: 'sending' };
  await put('msgs', m); if (CUR === chat.id) renderMsgs();
  try {
    const key = crypto.getRandomValues(new Uint8Array(32)), iv = crypto.getRandomValues(new Uint8Array(12));
    const k = await crypto.subtle.importKey('raw', key, 'AES-GCM', false, ['encrypt']);
    const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k, await blob.arrayBuffer());
    const { data: md, error: e1 } = await sb.from('media').insert({ size_bytes: ct.byteLength }).select('id').single();
    if (e1) throw e1;
    const path = ME.uid + '/' + md.id;
    const { error: e2 } = await sb.storage.from('transit').upload(path, new Blob([ct]), { contentType: 'application/octet-stream' });
    if (e2) throw e2;
    await sendBody(chat, { id, ts, t, reply, media: { id: md.id, path, k: b64(key), iv: b64(iv), mime: blob.type, ...meta } });
    m.status = 'sent';
  } catch (e) { m.status = 'failed'; toast({ img: 'A foto não foi enviada', audio: 'O áudio não foi enviado', video: 'O vídeo não foi enviado', file: 'O arquivo não foi enviado' }[t] + '. Tente de novo.'); }
  await put('msgs', m);
  const c = (await get('contacts', chat.id)) || chat; c.last = ts; c.preview = preview(m, c); await put('contacts', c);
  if (CUR === chat.id) renderMsgs(); renderList();
}
async function sendImage(chat, file) {
  if (!pode('anexos')) { toast(SEM_ANEXO); return; }
  let img; try { img = await shrink(file); } catch { toast('Não consegui abrir essa imagem.'); return; }
  return sendMedia(chat, img.blob, 'img', { w: img.w, h: img.h });
}

/* ---------- telas ---------- */
const COLORS = ['#2fbf71', '#5b3fd1', '#e0662b', '#1f8fd6', '#c2387a', '#7a5a2e', '#0f9d8a', '#b3261e'];
const color = id => COLORS[[...String(id)].reduce((a, c) => a + c.charCodeAt(0), 0) % COLORS.length];
const initial = n => (String(n || '?').trim()[0] || '?').toUpperCase();
const hhmm = ts => new Date(ts).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
const fmt = s => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');
const GROUP_SVG = '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round"><circle cx="9" cy="8" r="3.2"/><path d="M3 19c.6-3.2 3-5 6-5s5.4 1.8 6 5"/><circle cx="17" cy="9" r="2.6"/><path d="M16 14.2c2.6.2 4.4 1.8 5 4.8"/></svg>';
const avInner = c => c.avatar ? `<img src="${esc(c.avatar)}" alt="">` : c.group ? GROUP_SVG : esc(initial(dn(c)));
function dayLabel(ts) {
  const d = new Date(ts), t = new Date(); const y = new Date(); y.setDate(t.getDate() - 1);
  if (d.toDateString() === t.toDateString()) return 'Hoje';
  if (d.toDateString() === y.toDateString()) return 'Ontem';
  return d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: d.getFullYear() === t.getFullYear() ? undefined : 'numeric' });
}
async function blobUrl(id) { if (urls.has(id)) return urls.get(id); const b = await get('blobs', id); if (!b) return ''; const u = URL.createObjectURL(b); urls.set(id, u); return u; }

// Foguinho (🔥, conversa de dois) e pipoca (🍿, grupo): dias seguidos de conversa, como no TikTok.
// Dois: o dia conta quando os dois mandaram mensagem. Grupo: quando pelo menos 2 pessoas mandaram.
// Se hoje ainda não contou mas ontem sim, a sequência continua viva com ⏳ até o fim do dia.
const FOGO = new Map();
const CONTA_FOGO = new Set(['msg', 'img', 'audio', 'video', 'file', 'sticker', 'loc', 'poll', 'duel', 'duelres']);
const diaDe = ts => { const d = new Date(ts); return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate(); };
const diaAntes = (ts, n) => { const d = new Date(ts); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - n); return d.getTime(); };
async function calcFogo(c) {
  const k = FOGO.get(c.id), hoje = diaDe(agora());
  if (k && k.last === c.last && k.hoje === hoje) return k.v;
  const quem = new Map();
  for (const m of await byChat(c.id)) {
    if (!CONTA_FOGO.has(m.t) || !m.ts) continue;
    const d = diaDe(m.ts); if (!quem.has(d)) quem.set(d, new Set());
    quem.get(d).add(m.mine ? ME.uid : (m.from || 'outro'));
  }
  const conta = d => { const q = quem.get(d); return !!q && (c.group ? q.size >= 2 : q.has(ME.uid) && q.size >= 2); };
  const t = agora(); let ini = conta(hoje) ? 0 : conta(diaDe(diaAntes(t, 1))) ? 1 : -1, n = 0;
  if (ini >= 0) while (conta(diaDe(diaAntes(t, ini + n)))) n++;
  const v = n >= 2 ? { n, risco: ini === 1, ico: c.group ? '🍿' : '🔥' } : null;
  FOGO.set(c.id, { last: c.last, hoje, v });
  return v;
}
function fogoTopo(c) { calcFogo(c).then(v => { const e = $('#cName'); if (CUR !== c.id) return; e.querySelector('.fogo')?.remove(); if (v && !c.blocked && !c.left) e.insertAdjacentHTML('beforeend', fogoHtml(v)); }); }
const fogoHtml = v => v ? ` <span class="fogo" title="${v.n} dias seguidos${v.risco ? ' · conversem hoje para não apagar' : ''}">${v.ico}${v.n}${v.risco ? '⏳' : ''}</span>` : '';
const ciHtml = c => `<button class="ci${c.id === CUR ? ' on' : ''}" data-id="${esc(c.id)}"><div class="av" style="background:${color(c.id)}">${avInner(c)}</div><div class="t"><b>${esc(dn(c))}${fogoHtml(c.fogo)}${c.resp ? ' · responsável' : c.filho ? ' · filho' : ''}${c.blocked ? ' · bloqueado' : ''}</b><small>${esc(c.preview || '')}</small></div>${c.unread ? `<span class="badge">${c.unread}</span>` : ''}</button>`;
async function renderList() {
  if (!DB) return;
  const cs = (await all('contacts')).sort((a, b) => (b.last || 0) - (a.last || 0));
  const total = cs.reduce((a, c) => a + (c.unread || 0), 0);
  document.title = total ? `(${total}) Bag3r` : 'Bag3r';
  if ($('#q').value.trim()) return doSearch();
  const el = $('#chats');
  if (!cs.length) { el.innerHTML = '<div class="empty">Nenhuma conversa ainda.<br>Toque em <b>+</b> e digite o nome de usuário da pessoa, ou crie um grupo.</div>'; return; }
  for (const c of cs) c.fogo = c.blocked || c.left ? null : await calcFogo(c);
  el.innerHTML = cs.map(ciHtml).join('');
  const atual = CUR && cs.find(c => c.id === CUR); if (atual) fogoTopo(atual);
}
$('#chats').addEventListener('click', async e => { const b = e.target.closest('.ci'); if (!b) return; await openChat(b.dataset.id); if (b.dataset.m) setTimeout(() => jumpTo(b.dataset.m), 150); });

function headerFor(c) {
  $('#cName').textContent = dn(c); fogoTopo(c); $('#cAv').innerHTML = avInner(c); $('#cAv').style.background = color(c.id);
  $('#chatv .who small').textContent = c.group ? `${(c.members || []).length} participantes` : 'criptografado de ponta a ponta';
  $('#bVoice').hidden = !!c.group; $('#bVideo').hidden = !!c.group || !pode('camera'); $('#bMic').hidden = !pode('audio');
  const bb = $('#blockbar');
  if (c.blocked || c.left) {
    bb.hidden = false; $('#fSend').hidden = true; $('#recbar').hidden = true;
    bb.innerHTML = c.blocked ? `Você bloqueou ${esc(dn(c))}. <button class="btn sec" id="unblk">Desbloquear</button>` : 'Você não faz mais parte deste grupo.';
    const u = bb.querySelector('#unblk'); if (u) u.onclick = () => setBlocked(c.id, false);
  } else { bb.hidden = true; if (!REC) $('#fSend').hidden = false; }
  updateSub();
}
async function openChat(id) {
  const c = await get('contacts', id); if (!c) return;
  if (travado() && !respIds().has(id)) { mostrarTrava(); return; }
  CUR = id; c.unread = 0; await put('contacts', c);
  $('#noconv').hidden = true; $('#chatv').hidden = false; $('#main').classList.add('inchat');
  takeReply(); headerFor(c);
  await renderMsgs(); renderList(); markRead(id); loadPresence(c); if (window.innerWidth > 700) $('#txt').focus();
}
$('#back').onclick = () => { CUR = null; $('#main').classList.remove('inchat'); $('#chatv').hidden = true; $('#noconv').hidden = false; renderList(); if (FAM) aplicarFamilia(); };

let ALIAS = new Map();
async function loadAliases() { ALIAS = new Map((await all('contacts')).filter(x => !x.group && x.alias).map(x => [x.id, x.alias])); }
async function renderMsgs() {
  const id = CUR; if (!id) return;
  await loadAliases();
  const c = await get('contacts', id);
  const ms = (await byChat(id)).sort((a, b) => a.ts - b.ts);
  if (CUR !== id) return;
  const byId = new Map(ms.map(m => [m.id, m]));
  const answered = new Set(ms.filter(m => m.t === 'duelres' && m.mine).map(m => m.ref));
  const box = $('#msgs'), stick = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
  const frag = document.createDocumentFragment(); let lastDay = '';
  for (const m of ms) {
    const d = dayLabel(m.ts);
    if (d !== lastDay) { const s = document.createElement('div'); s.className = 'day'; s.textContent = d; frag.appendChild(s); lastDay = d; }
    frag.appendChild(await msgEl(m, c, byId, answered));
  }
  box.replaceChildren(frag);
  if (stick || ms.length && ms[ms.length - 1].mine) box.scrollTop = box.scrollHeight;
}
function stamp(m, c) {
  const s = document.createElement('small'); s.textContent = hhmm(m.ts);
  if (!m.mine) return s;
  if (m.status === 'sending') s.textContent += ' · enviando';
  else if (m.status === 'failed') s.textContent += ' · não enviada, toque para tentar de novo';
  else {
    const need = c && c.group ? Math.max(1, (c.members || []).length - 1) : 1;
    const rd = (m.rd || []).length >= need, dl = (m.dlv || []).length >= need;
    const t = document.createElement('span'); t.className = 'tick' + (rd ? ' lido' : ''); t.textContent = rd || dl ? ' ✓✓' : ' ✓';
    t.title = rd ? 'Lida' : dl ? 'Entregue' : 'Enviada'; s.appendChild(t);
  }
  return s;
}
async function msgEl(m, c, byId, answered) {
  const el = document.createElement('div'); el.dataset.id = m.id;
  if (m.t === 'sys' || m.t === 'gsys' || m.t === 'calllog') { el.className = 'sys'; el.textContent = m.text + (m.t === 'calllog' ? ' · ' + hhmm(m.ts) : ''); return el; }
  if (m.t === 'duelres') {
    const duel = byId.get(m.ref); const other = duel ? duel.score : null;
    const me = m.mine ? m.score : other, them = m.mine ? other : m.score;
    el.className = 'res';
    const w = me == null || them == null ? '' : me > them ? 'Você venceu' : me < them ? dn(c) + ' venceu' : 'Empate';
    el.innerHTML = `<span>Resultado · ${esc(Games.name(m.game))}</span><b>Você ${me ?? '?'} × ${them ?? '?'} ${esc(dn(c))}</b><em>${esc(w)}</em>`;
    return el;
  }
  el.className = 'm ' + (m.mine ? 'me' : 'them') + (m.t === 'sticker' && !m.deleted ? ' stk' : '');
  if (c.group && !m.mine) { const w = document.createElement('span'); w.className = 'who2'; w.style.color = color(m.from); w.textContent = ALIAS.get(m.from) || m.fromName || '?'; el.appendChild(w); }
  if (m.deleted) { el.classList.add('del'); el.appendChild(document.createTextNode('🚫 Mensagem apagada')); el.appendChild(stamp(m, c)); bindMenu(el, m, c); return el; }
  if (m.denunciada) { el.classList.add('del'); el.appendChild(document.createTextNode('🚫 Mensagem denunciada e escondida')); el.appendChild(stamp(m, c)); bindMenu(el, m, c); return el; }
  if (m.filtro && !m.filtroVer) {
    el.classList.add('del');
    el.insertAdjacentHTML('beforeend', `⚠️ Mensagem escondida pelo filtro${m.filtro === 'sexual' ? '<br><span class="small">Conteúdo que não é para crianças. Seus responsáveis foram avisados.</span>' : '<br><span class="small">Pode ter palavras que magoam.</span>'}<div class="row" style="justify-content:flex-start;margin-top:6px">${m.filtro === 'ofensa' ? '<button class="btn sec" data-fv style="min-height:30px">Ver mesmo assim</button>' : ''}<button class="btn sec" data-fd style="min-height:30px">Denunciar</button></div>`);
    const v = el.querySelector('[data-fv]'); if (v) v.onclick = async e => { e.stopPropagation(); m.filtroVer = true; await put('msgs', m); renderMsgs(); };
    el.querySelector('[data-fd]').onclick = e => { e.stopPropagation(); denunciar(m, c); };
    el.appendChild(stamp(m, c)); bindMenu(el, m, c); return el;
  }
  if (m.reply) {
    const q = document.createElement('div'); q.className = 'q';
    q.innerHTML = `<b>${esc(m.reply.name === ME.username ? 'Você' : m.reply.name)}</b>${esc(m.reply.text)}`;
    q.onclick = e => { e.stopPropagation(); jumpTo(m.reply.id); }; el.appendChild(q);
  }
  if (m.t === 'duel') {
    el.classList.add('duel');
    const done = answered.has(m.id);
    el.insertAdjacentHTML('beforeend', `<div class="dh">${Games.icon(m.game)}<div><b>Desafio · ${esc(Games.name(m.game))}</b><p>${m.mine ? `Você fez ${m.score} pontos e desafiou ${esc(dn(c))}.` : `${esc(dn(c))} fez ${m.score} pontos. Mesma partida pra você. Consegue bater?`}</p></div></div>` +
      (m.mine ? '' : `<button class="acc"${done ? ' disabled' : ''}>${done ? 'Desafio jogado' : 'Aceitar desafio'}</button>`));
    const b = el.querySelector('.acc');
    if (b && !done) b.onclick = () => Games.accept({ game: m.game, seed: m.seed, target: m.score, ref: m.id }, gameCtx(c));
  } else if (m.t === 'img') {
    const img = document.createElement('img'); img.alt = 'Foto'; img.loading = 'lazy';
    if (m.media) { img.src = await blobUrl(m.media.blob); if (m.media.w) { img.width = m.media.w; img.height = m.media.h; img.style.height = 'auto'; } }
    img.onclick = () => zoom(img.src); el.appendChild(img); semSalvar(img);
  } else if (m.t === 'audio') {
    const a = document.createElement('audio'); a.controls = true; a.preload = 'metadata';
    if (m.media) a.src = await blobUrl(m.media.blob);
    el.appendChild(a); semSalvar(a);
    if (m.media && m.media.dur) { const d = document.createElement('span'); d.className = 'small'; d.textContent = '🎤 ' + fmt(m.media.dur); el.appendChild(d); }
  } else if (m.t === 'sticker') {
    if (m.media) { const i = document.createElement('img'); i.alt = 'Figurinha'; i.src = await blobUrl(m.media.blob); el.appendChild(i); }
    else el.insertAdjacentHTML('beforeend', stickerSvg(m.s));
  } else if (m.t === 'loc' && m.loc) {
    el.appendChild(locCard(m.loc));
  } else if (m.t === 'poll' && m.poll) {
    el.classList.add('pollm'); el.appendChild(pollCard(m, c));
  } else if (m.t === 'video') {
    const v = document.createElement('video'); v.controls = true; v.preload = 'metadata'; v.playsInline = true; v.className = 'vid';
    if (m.media) v.src = await blobUrl(m.media.blob); el.appendChild(v); semSalvar(v);
  } else if (m.t === 'file') {
    const a = document.createElement('a'); a.className = 'file'; a.download = (m.media && m.media.name) || 'arquivo';
    if (m.media && (m.mine || pode('salvar'))) a.href = await blobUrl(m.media.blob);
    a.innerHTML = `<span class="fi">📎</span><span><b>${esc(a.download)}</b><small>${!m.mine && !pode('salvar') ? 'Baixar arquivos não foi liberado pelo seu responsável.' : fmtSize(m.media && m.media.size)}</small></span>`;
    el.appendChild(a);
  } else {
    el.appendChild(document.createTextNode(m.text));
  }
  el.appendChild(stamp(m, c));
  if (m.mine && m.status === 'failed' && m.out) { el.style.cursor = 'pointer'; el.onclick = () => retry(m, c); }
  bindMenu(el, m, c);
  return el;
}
function jumpTo(id) { const t = $('#msgs').querySelector(`[data-id="${CSS.escape(id)}"]`); if (!t) { toast('Essa mensagem não está mais aqui.'); return; } t.scrollIntoView({ block: 'center', behavior: 'smooth' }); t.classList.add('flash'); setTimeout(() => t.classList.remove('flash'), 1400); }
async function retry(m, c) { m.status = 'sending'; await put('msgs', m); renderMsgs(); try { await sendBody(c, m.out); m.status = 'sent'; delete m.out; } catch (e) { m.status = 'failed'; toast(e.message); } await put('msgs', m); renderMsgs(); }
function zoom(src) { const z = document.createElement('div'); z.id = 'zoom'; z.innerHTML = `<img src="${esc(src)}" alt="">`; z.onclick = () => z.remove(); document.body.appendChild(z); semSalvar(z.querySelector('img')); }
// 7.5: sem a permissão "salvar", fotos, vídeos e áudios não oferecem salvar/baixar (o navegador não deixa bloquear print).
function semSalvar(el) {
  if (pode('salvar')) return;
  el.classList.add('nosave'); el.draggable = false; el.addEventListener('contextmenu', e => e.preventDefault());
  if (el.tagName === 'VIDEO' || el.tagName === 'AUDIO') { el.setAttribute('controlsList', 'nodownload noplaybackrate noremoteplayback'); el.disablePictureInPicture = true; el.disableRemotePlayback = true; }
}

/* menu da mensagem: segurar (celular) ou botão direito (PC) */
let LP = null;
function bindMenu(el, m, c) {
  el.addEventListener('contextmenu', e => { e.preventDefault(); msgMenu(m, c); });
  el.addEventListener('pointerdown', e => { if (e.pointerType === 'mouse') return; clearTimeout(LP); LP = setTimeout(() => { LP = null; msgMenu(m, c); }, 550); });
  for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) el.addEventListener(ev, () => clearTimeout(LP));
}
$('#msgs').addEventListener('scroll', () => clearTimeout(LP), { passive: true });
function msgMenu(m, c) {
  const d = dialog(`<div class="menu1">
    ${!m.deleted && !c.blocked && !c.left ? '<button data-a="rep">Responder</button>' : ''}
    ${m.t === 'msg' && !m.deleted ? '<button data-a="cp">Copiar texto</button>' : ''}
    ${ehCrianca() && !c.resp && !m.mine && !m.deleted && !['sys', 'calllog', 'gsys'].includes(m.t) ? '<button data-a="mostrar">Mostrar pro meu responsável</button>' : ''}
    ${m.t === 'sticker' && m.media && !m.deleted && !m.denunciada ? '<button data-a="sv">Salvar nas minhas figurinhas</button>' : ''}
    ${!c.resp && !m.mine && !m.deleted && !m.denunciada && !['sys', 'calllog', 'gsys'].includes(m.t) ? '<button data-a="den" class="perigo">Denunciar e esconder</button>' : ''}
    <button data-x>Cancelar</button></div>`);
  d.onclick = async e => {
    const a = e.target.dataset.a; if (!a && !e.target.closest('[data-x]') && e.target !== d) return; d.remove(); if (!a) return;
    if (a === 'rep') setReply(m, c);
    if (a === 'mostrar') mostrarProResp(c, [m]);
    if (a === 'den') denunciar(m, c);
    if (a === 'cp') { try { await navigator.clipboard.writeText(m.text); toast('Copiado.'); } catch { toast('Não consegui copiar.'); } }
    if (a === 'sv') { const bl = await get('blobs', m.media.blob); if (bl) { await saveSticker(bl); toast('Figurinha salva.'); } }
  };
}

/* 7.4: denunciar e esconder (o texto fica guardado só neste aparelho, escondido; fotos, vídeos e áudios são apagados) */
function denunciar(m, c) {
  const quem = m.fromName || dn(c);
  const d = dialog(`<h3>Denunciar mensagem</h3><p>A mensagem de <b>${esc(quem)}</b> vai sumir da conversa e ${ehCrianca() ? 'seus responsáveis' : 'os responsáveis'} e os de ${esc(quem)} serão avisados. O conteúdo não é enviado para ninguém.</p>
    <p class="small">Recebeu algo que deu medo, vergonha ou que pediu segredo? Denuncie e converse com um adulto de confiança. Você não fez nada de errado.</p>
    <div class="row"><button class="btn sec" data-x>Cancelar</button><button class="btn" id="ok" style="background:var(--err)">Denunciar e esconder</button></div>`);
  d.querySelector('#ok').onclick = async () => {
    d.remove();
    try { await rpc('bag3r_denunciar', { p_outro: m.from || c.id }); } catch (e) { toast(ferr(e)); return; }
    if (m.media && m.media.blob && m.t !== 'sticker') { try { await delKey('blobs', m.media.blob); } catch {} m.media = { ...m.media, blob: null }; }
    m.denunciada = true; await put('msgs', m);
    if (CUR === c.id) renderMsgs();
    meusAparelhos({ t: 'escondida', msg: m.id }); // os outros aparelhos da mesma conta também escondem
    toast('Mensagem escondida. Os responsáveis foram avisados.', 4500);
  };
}

// Avisa (cifrado) só os outros aparelhos desta mesma conta.
async function meusAparelhos(body) {
  try {
    const ds = (await devicesById(ME.uid, true)).filter(d => d.device_id !== K.dev);
    if (ds.length) await deliver(ds, { id: crypto.randomUUID(), ...body, from: ME.uid, name: ME.username, ts: Date.now() });
  } catch (e) { console.warn('aviso aos meus aparelhos', e); }
}
async function esconderAqui(id) {
  const m = await get('msgs', id);
  if (!m) { const l = (await get('kv', 'escondidas')) || []; if (!l.includes(id)) { l.push(id); await put('kv', l.slice(-500), 'escondidas'); } return; }
  if (m.denunciada) return;
  if (m.media && m.media.blob && m.t !== 'sticker') { try { await delKey('blobs', m.media.blob); } catch {} m.media = { ...m.media, blob: null }; }
  m.denunciada = true; await put('msgs', m);
  const c = await get('contacts', m.chat); if (c && c.preview) { c.preview = preview(m, c); await put('contacts', c); renderList(); }
  if (CUR === m.chat) renderMsgs();
}

/* responder */
let REPLY = null;
function setReply(m, c) {
  REPLY = { id: m.id, name: m.mine ? ME.username : (m.fromName || c.name), text: preview(m, c, true).slice(0, 120) };
  $('#rbName').textContent = REPLY.name === ME.username ? 'Você' : REPLY.name; $('#rbText').textContent = REPLY.text;
  $('#replybar').hidden = false; $('#txt').focus();
}
function takeReply() { const r = REPLY; REPLY = null; $('#replybar').hidden = true; return r; }
$('#rbX').onclick = () => takeReply();

/* 7.5: filtro de conteúdo. Roda só no aparelho da criança, antes de cifrar (ao enviar) e depois de decifrar (ao receber).
   O texto nunca sai do aparelho por causa do filtro: o servidor recebe só a categoria, para avisar os responsáveis. */
const FILTRO = (() => {
  const SIN = { vc: 'voce', ce: 'voce', voc: 'voce', ngm: 'ninguem', vsf: 'vai se foder', tnc: 'tomar no cu', pqp: 'puta que pariu', fdp: 'filho da puta', krl: 'caralho', crl: 'caralho', prr: 'porra', pnc: 'pau no cu', q: 'que', oq: 'o que', pq: 'porque', tb: 'tambem', mt: 'muito', nd: 'nada', td: 'tudo', tds: 'todos', blz: 'beleza', msm: 'mesmo', vdd: 'verdade', cmg: 'comigo' };
  const LEET = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', 8: 'b', '@': 'a', $: 's', '!': 'i' };
  const norm = t => {
    let x = String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[0134578@$!]/g, ch => LEET[ch]).replace(/[^a-z0-9]+/g, ' ').trim();
    const tk = []; let solta = '';
    for (const w of x.split(' ')) { if (w.length === 1 && (solta || !'aeo'.includes(w))) { solta += w; continue; } if (solta) { tk.push(solta); solta = ''; } tk.push(w); }
    if (solta) tk.push(solta);
    return ' ' + tk.map(w => (SIN[w] || w)).join(' ').split(' ').map(w => w.replace(/(.)\1+/g, '$1')).join(' ') + ' ';
  };
  const L = l => l.map(norm).map(x => x.trim());
  const OFENSA = L(['idiota', 'imbecil', 'burro', 'burra', 'retardado', 'retardada', 'otario', 'otaria', 'babaca', 'trouxa', 'nojento', 'nojenta', 'porra', 'caralho', 'merda', 'bosta', 'puta', 'puto', 'viado', 'viadinho', 'bicha', 'sapatao', 'vagabundo', 'vagabunda', 'piranha', 'vadia', 'arrombado', 'arrombada', 'cuzao', 'cu', 'filho da puta', 'vai se foder', 'vai se fuder', 'foda se', 'fodase', 'foder', 'fuder', 'fodido', 'fodida', 'desgracado', 'desgracada', 'corno', 'mongol', 'mongoloide', 'aleijado', 'escroto', 'escrota', 'canalha', 'cretino', 'cretina', 'lixo humano', 'seu lixo', 'sua lixo', 'voce e um lixo', 'voce e uma lixo', 'seu feio', 'sua feia', 'seu gordo', 'sua gorda', 'baleia', 'seu macaco', 'sua macaca', 'pau no cu', 'tomar no cu', 'puta que pariu', 'ninguem gosta de voce', 'ninguem te ama', 'ninguem te suporta', 'todo mundo te odeia', 'te odeio', 'odeio voce', 'vou te bater', 'vou te socar', 'vou te espancar', 'te pego na saida', 'vou te pegar na saida', 'vou espalhar', 'vou contar pra todo mundo', 'vou postar sua foto', 'vai se matar', 'se mata logo', 'morre logo', 'tomara que voce morra', 'some daqui', 'ninguem quer voce',
    'devia morrer', 'deveria morrer', 'devia se matar', 'deveria se matar', 'merece morrer', 'tinha que morrer', 'quero que voce morra', 'morra', 'morre ai', 'morre voce',
    'vou te matar', 'vou matar voce', 'te mato', 'vou te esfaquear', 'vou te furar', 'vou te quebrar', 'vou acabar com voce', 'vou acabar contigo',
    'tomar no', 'tomar na', 'toma no', 'toma na', 'tomar no rabo', 'brioco', 'toba', 'fiofo', 'furico',
    'foda', 'fode', 'fodeu', 'fude', 'fudeu', 'fudido', 'fudida', 'se fode', 'se fude', 'sifude', 'sifode', 'sefude', 'sefode', 'vai se fode', 'vai se fude', 'nao fode', 'nao enche', 'nao enche o saco',
    'vadia', 'vadiazinha', 'putinha', 'putinho', 'putaria', 'sua cadela', 'sua galinha', 'sua vaca', 'safada', 'safado', 'seu merda', 'sua merda', 'seu bosta', 'sua bosta']);
  // começos de palavra que quase sempre são palavrão (pega conjugações e diminutivos: fodendo, idiotinha, merdinha...)
  const RAIZ = L(['fod', 'fud', 'sifud', 'sifod', 'sefud', 'sefod', 'caralh', 'merd', 'idiot', 'imbecil', 'otari', 'retardad', 'babac', 'vagabund', 'arromb', 'desgrac', 'escrot', 'vadiaz', 'putinh', 'putari', 'cuza', 'arrombad', 'piroc', 'bucet']);
  const SEXUAL = L(['nude', 'nudes', 'manda nude', 'sem roupa', 'peladinha', 'peladinho', 'foto pelada', 'foto pelado', 'foto sem roupa', 'sexo', 'transar', 'punheta', 'buceta', 'piroca', 'porno', 'xvideos', 'tira a roupa', 'tira sua roupa', 'tira a blusa', 'mostra seu corpo', 'mostra o seu corpo', 'mostra o corpo', 'foto do seu corpo', 'nao conta pra ninguem', 'nao conta para ninguem', 'nao fala pra ninguem', 'nao conta pros seus pais', 'nao conta pro seu pai', 'nao conta pra sua mae', 'nao fala pros seus pais', 'nao fala pra sua mae', 'nao fala pro seu pai', 'nosso segredo', 'segredo nosso', 'apaga essa conversa', 'apaga as mensagens', 'apaga tudo depois', 'encontrar escondido', 'vem escondido', 'sem seus pais saberem', 'sem sua mae saber', 'sem seu pai saber']);
  const RISCO = L(['quero morrer', 'queria morrer', 'vou me matar', 'quero me matar', 'me matar', 'nao quero mais viver', 'queria estar morto', 'queria estar morta', 'vou me cortar', 'me cortei', 'me cortar', 'suicidio', 'me suicidar', 'ninguem se importa comigo', 'melhor sem mim', 'sumir pra sempre']);
  const BRINCADEIRA = L(['de rir', 'de tanto rir', 'de vergonha', 'de fome', 'de sono', 'de calor', 'de frio', 'de tedio', 'de saudade', 'no jogo']);
  const tem = (n, l) => l.some(w => n.includes(' ' + w + ' ') || (w.indexOf(' ') < 0 && w.length > 3 && n.includes(' ' + w + 's ')));
  const raiz = n => n.split(' ').some(w => w.length > 3 && RAIZ.some(r => w.startsWith(r)));
  return t => { const n = norm(t); return { ofensa: tem(n, OFENSA) || raiz(n), sexual: tem(n, SEXUAL), risco: tem(n, RISCO) && !tem(n, BRINCADEIRA) }; };
})();
// conversa só entre a criança e um responsável dela: sem filtro (ela precisa poder contar o que aconteceu)
const comMeuResp = id => ((FAM && FAM.responsaveis) || []).some(r => r.id === id);
const avisarFiltro = (cat, outro) => rpc('bag3r_filtro', outro ? { p_cat: cat, p_recebida: true, p_outro: outro } : { p_cat: cat }).catch(() => {});
function apoioRisco() {
  dialog(`<h3>💛 Você não está sozinho</h3><p>Parece que você não está bem. Fale com seu responsável ou com um adulto de confiança. Seus responsáveis vão receber um aviso para conversar com você (eles não veem a mensagem).</p>
    <p>Você também pode ligar para o <b>CVV: 188</b>, de graça, a qualquer hora, ou conversar em <b>cvv.org.br</b>.</p><div class="row"><button class="btn" data-x>Ok</button></div>`);
}

/* compor */
const txt = $('#txt');
txt.addEventListener('input', () => { txt.style.height = 'auto'; txt.style.height = Math.min(140, txt.scrollHeight) + 'px'; });
txt.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && window.innerWidth > 700) { e.preventDefault(); $('#fSend').requestSubmit(); } });
$('#fSend').addEventListener('submit', async e => {
  e.preventDefault(); const v = txt.value.trim(); if (!v || !CUR) return;
  if (ehCrianca() && !comMeuResp(CUR)) {
    const f = FILTRO(v);
    if (f.risco) avisarFiltro('risco');
    if (f.ofensa || f.sexual) {
      if (f.sexual) avisarFiltro('sexual'); if (f.ofensa) avisarFiltro('ofensa');
      dialog(`<h3>🛑 Mensagem não enviada</h3><p>${f.sexual ? 'Essa mensagem tem um conteúdo que não é para o Bag3r.' : 'Essa mensagem tem palavras que podem magoar alguém.'} Que tal escrever de outro jeito?</p><p class="small">Ninguém recebeu. Se isso acontecer várias vezes, seus responsáveis são avisados.</p><div class="row"><button class="btn" data-x>Ok</button></div>`);
      if (f.risco) apoioRisco();
      return;
    }
    if (f.risco) setTimeout(apoioRisco, 400);
  }
  txt.value = ''; txt.style.height = 'auto';
  const c = await get('contacts', CUR); sendLocal(c, { t: 'msg', text: v.slice(0, 8000), reply: takeReply() });
});
$('#bPic').onclick = () => attachMenu();
$('#fPic').onchange = async e => { if (!pode('anexos')) { e.target.value = ''; toast(SEM_ANEXO); return; } const c = await get('contacts', CUR); for (const f of [...e.target.files].slice(0, 10)) await sendFile(c, f); e.target.value = ''; };
txt.addEventListener('paste', async e => { const f = [...(e.clipboardData?.files || [])].find(f => f.type.startsWith('image/')); if (f && CUR) { e.preventDefault(); if (!pode('anexos')) { toast(SEM_ANEXO); return; } sendImage(await get('contacts', CUR), f); } });

/* áudio */
let REC = null;
$('#bMic').onclick = async () => {
  if (!CUR || REC) return;
  if (!pode('audio')) { toast('Gravar áudios não foi liberado pelo seu responsável.'); return; }
  if (!window.MediaRecorder || !navigator.mediaDevices) { toast('Este aparelho não grava áudio pelo navegador.'); return; }
  let stream; try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); }
  catch { toast('Permita o uso do microfone para gravar áudio.'); return; }
  const mime = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus', 'audio/webm'].find(t => MediaRecorder.isTypeSupported(t)) || '';
  const rec = new MediaRecorder(stream, mime ? { mimeType: mime, audioBitsPerSecond: 32000 } : undefined);
  const r = { rec, stream, parts: [], t0: Date.now(), chat: CUR, send: false };
  REC = r;
  rec.ondataavailable = e => { if (e.data && e.data.size) r.parts.push(e.data); };
  rec.onstop = async () => {
    clearInterval(r.tick); stream.getTracks().forEach(t => t.stop());
    REC = null; $('#recbar').hidden = true;
    const c = await get('contacts', r.chat); if (c && CUR === c.id) headerFor(c); else $('#fSend').hidden = false;
    if (!r.send) return;
    const dur = (Date.now() - r.t0) / 1000;
    if (dur < 0.8 || !r.parts.length) { toast('Áudio muito curto.'); return; }
    const blob = new Blob(r.parts, { type: (rec.mimeType || mime || 'audio/webm').split(';')[0] });
    if (c) sendMedia(c, blob, 'audio', { dur: Math.round(dur) });
  };
  rec.start(250);
  $('#recbar').hidden = false; $('#fSend').hidden = true; $('#recT').textContent = '0:00';
  r.tick = setInterval(() => { const s = (Date.now() - r.t0) / 1000; $('#recT').textContent = fmt(s); if (s >= 300) { r.send = true; rec.stop(); } }, 250);
};
$('#recX').onclick = () => { if (REC) { REC.send = false; REC.rec.stop(); } };
$('#recOk').onclick = () => { if (REC) { REC.send = true; REC.rec.stop(); } };

/* jogos */
function gameCtx(c) {
  if (c.group) return { peer: dn(c) };
  return {
    peer: dn(c),
    sendDuel: (game, score, seed) => sendLocal(c, { t: 'duel', game, seed, score }),
    finishDuel: (ch, score) => sendLocal(c, { t: 'duelres', game: ch.game, ref: ch.ref, score }),
  };
}
$('#bGames').onclick = async () => { const c = await get('contacts', CUR); if (c) Games.open(gameCtx(c)); };

/* ---------- chamadas de voz e vídeo ---------- */
const ICE = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }];
let CALL = null, RING = null;
// "Atender"/"Recusar" tocado no aviso de ligação com o app fechado: o app abre com ?atender ou ?recusar
// e responde a ligação assim que ela chegar (vale por 60 s)
let RESPOSTA_LIG = null;
{ const q = new URLSearchParams(location.search), a = q.has('atender') ? 'atender' : q.has('recusar') ? 'recusar' : null;
  if (a) { RESPOSTA_LIG = { a, ate: Date.now() + 60000 }; q.delete(a); history.replaceState(null, '', location.pathname + (q.toString() ? '?' + q : '')); } }
function responderLigacao(a) {
  const C = CALL;
  if (!C || C.role !== 'in' || C.accepted) { RESPOSTA_LIG = { a, ate: Date.now() + 60000 }; return; }
  RESPOSTA_LIG = null;
  if (a === 'atender') $('#cAccept').onclick(); else endCall(null, true, 'recusou');
}
if (!DESKTOP && navigator.serviceWorker) navigator.serviceWorker.addEventListener('message', e => {
  if (e.data && (e.data.t === 'atender' || e.data.t === 'recusar')) responderLigacao(e.data.t);
});
$('#vRemote').muted = true;
function startRing(incoming) {
  pararToque();
  try {
    const ac = new (window.AudioContext || window.webkitAudioContext)();
    const beep = () => { const o = ac.createOscillator(), g = ac.createGain(); o.frequency.value = incoming ? 880 : 440; g.gain.value = 0.08; o.connect(g).connect(ac.destination); o.start(); o.stop(ac.currentTime + (incoming ? 0.4 : 1)); };
    beep(); RING = { ac, t: setInterval(beep, incoming ? 1200 : 3000) };
  } catch {}
  // ligação recebida: o celular vibra o tempo todo enquanto toca (até atender, recusar ou cair)
  if (incoming && navigator.vibrate) {
    const vib = () => { try { navigator.vibrate([800, 400, 800, 1000]); } catch {} };
    vib(); if (RING) RING.v = setInterval(vib, 3000); else RING = { v: setInterval(vib, 3000) };
  }
}
function stopRing() { pararToque(); fecharAvisoLigacao(); }
function pararToque() {
  if (RING) { clearInterval(RING.t); clearInterval(RING.v); if (RING.ac) RING.ac.close().catch(() => {}); RING = null; }
  try { navigator.vibrate && navigator.vibrate(0); } catch {}
}
// Aviso de ligação na tela (notificação que fica até atender ou recusar, com vibração)
const VIB_LIG = [800, 400, 800, 400, 800, 400, 800, 400, 800];
let AVISO_LIG = null;
function avisoLigacao(c, video) {
  try {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    const title = video ? 'Bag3r · videochamada' : 'Bag3r · ligação';
    const opt = { body: `${dn(c)} está ${video ? 'fazendo uma videochamada' : 'ligando'} para você. Toque para atender.`, icon: 'icone.png', badge: 'icone.png',
      tag: 'bag3r-ligacao', renotify: true, requireInteraction: true, vibrate: VIB_LIG, silent: false,
      actions: [{ action: 'atender', title: '✅ Atender' }, { action: 'recusar', title: '❌ Recusar' }] };
    if (!DESKTOP && navigator.serviceWorker) { navigator.serviceWorker.ready.then(r => r.showNotification(title, opt)).catch(() => {}); return; }
    const n = new Notification(title, opt); n.onclick = () => { window.focus(); n.close(); };
    AVISO_LIG = n;
  } catch {}
}
function fecharAvisoLigacao() {
  if (AVISO_LIG) { try { AVISO_LIG.close(); } catch {} AVISO_LIG = null; }
  try { if (!DESKTOP && navigator.serviceWorker) navigator.serviceWorker.ready.then(r => r.getNotifications({ tag: 'bag3r-ligacao' })).then(ns => ns.forEach(n => n.close())).catch(() => {}); } catch {}
}
// Marca d'água na videochamada: o navegador não deixa bloquear print de tela,
// então quem tirar print leva junto o próprio nome, a data e a hora.
let MARCA_T = null;
function marcaDagua(on) {
  const m = $('#marca'); clearInterval(MARCA_T); m.hidden = !on; if (!on) { m.innerHTML = ''; return; }
  const draw = () => { const t = `Bag3r · ${ME.username} · ${new Date().toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' })}`; m.innerHTML = Array.from({ length: 40 }, () => `<span>${esc(t)}</span>`).join(''); };
  draw(); MARCA_T = setInterval(draw, 30000);
}
function showCall(c, state, incoming) {
  $('#call').hidden = false; $('#callName').textContent = dn(c);
  $('#callAv').innerHTML = avInner(c); $('#callAv').style.background = color(c.id);
  $('#callState').textContent = state; $('#cIn').hidden = !incoming; $('#cOn').hidden = incoming;
  $('#cCam').hidden = !(CALL && CALL.video); $('#cMute').classList.remove('off'); $('#cCam').classList.remove('off');
}
const setCallState = s => { $('#callState').textContent = s; };
function iceDone(pc) {
  return new Promise(r => {
    if (pc.iceGatheringState === 'complete') return r();
    const t = setTimeout(r, 2500);
    pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete') { clearTimeout(t); r(); } });
  });
}
function makePC() {
  const pc = new RTCPeerConnection({ iceServers: ICE_NOW });
  pc.ontrack = e => {
    const s = e.streams[0];
    if (e.track.kind === 'video') { const v = $('#vRemote'); v.srcObject = s; v.classList.add('on'); $('.cinfo').style.visibility = 'hidden'; marcaDagua(true); }
    else { $('#aRemote').srcObject = s; $('#aRemote').play().catch(() => {}); }
  };
  pc.onconnectionstatechange = () => {
    if (!CALL || CALL.pc !== pc) return;
    const s = pc.connectionState;
    if (s === 'connected' && !CALL.t0) { const C = CALL; C.t0 = Date.now(); stopRing(); setCallState('0:00'); C.tick = setInterval(() => setCallState(fmt((Date.now() - C.t0) / 1000)), 1000); }
    if (s === 'failed') endCall('Não foi possível conectar. A rede pode estar bloqueando a chamada.', true);
  };
  return pc;
}
const getMedia = video => navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true }, video: video ? { facingMode: 'user', width: { ideal: 640 } } : false });
function showLocal(stream, video) { const v = $('#vLocal'); v.srcObject = stream; v.classList.toggle('on', !!video); }
async function sendSignal(c, body, own) {
  const full = stampBody(c, { id: crypto.randomUUID(), ...body });
  const targets = own ? (await devicesById(ME.uid, true)).filter(d => d.device_id !== K.dev) : await recipients(c, { own: false });
  await deliver(targets, full);
}
async function addCallLog(c, text) { const cc = (await get('contacts', c.id)) || c; await addSys(cc, text, agora(), 'calllog'); }
function logCall(C, text) { if (!C || C.logged) return; C.logged = true; addCallLog(C.chat, text); }
const durText = C => `${C.video ? 'Videochamada' : 'Ligação'} · ${fmt((Date.now() - C.t0) / 1000)}`;
function cleanupCall() {
  const C = CALL; CALL = null; stopRing();
  if (C) { clearTimeout(C.timeout); clearInterval(C.tick); try { C.pc && C.pc.close(); } catch {} if (C.local) C.local.getTracks().forEach(t => t.stop()); }
  for (const v of ['#vRemote', '#vLocal']) { $(v).srcObject = null; $(v).classList.remove('on'); }
  $('#aRemote').srcObject = null; $('.cinfo').style.visibility = ''; $('#call').hidden = true;
  marcaDagua(false);
}
function endCall(msg, tell, why) {
  const C = CALL; if (!C) return;
  if (tell) sendSignal(C.chat, { t: 'callend', cid: C.id, why: why || 'fim' }).catch(() => {});
  if (C.t0) logCall(C, durText(C));
  else if (C.role === 'out') logCall(C, msg === 'Sem resposta' ? 'Ligação não atendida' : 'Ligação cancelada');
  else if (why === 'recusou') logCall(C, 'Chamada recusada');
  cleanupCall(); if (msg) toast(msg);
}
async function startCall(video) {
  const c = await get('contacts', CUR); if (!c || c.group) return;
  if (CALL) { toast('Já existe uma chamada em andamento.'); return; }
  if (c.blocked) { toast('Desbloqueie para ligar.'); return; }
  if (video && !pode('camera')) { toast('Seu responsável não liberou a câmera nas chamadas. Faça uma ligação de voz.', 4000); return; }
  if (!navigator.mediaDevices || !window.RTCPeerConnection) { toast('Este aparelho não faz chamadas pelo navegador.'); return; }
  await loadIce();
  let local; try { local = await getMedia(video); } catch { toast(video ? 'Permita câmera e microfone para a videochamada.' : 'Permita o microfone para ligar.'); return; }
  const pc = makePC(); local.getTracks().forEach(t => pc.addTrack(t, local));
  const C = CALL = { id: crypto.randomUUID(), chat: c, pc, local, video: !!video, role: 'out' };
  showCall(c, 'Chamando…', false); showLocal(local, video);
  try {
    await pc.setLocalDescription(await pc.createOffer()); await iceDone(pc);
    if (CALL !== C) return;
    // videochamada de criança: o servidor confere a câmera e avisa os responsáveis (se for com outra criança)
    if (video && ehCrianca()) {
      try { await rpc('bag3r_chamada_video', { p_outro: c.id }); }
      catch (e) { if (/camera_bloqueada/.test(String(e && (e.message || e.code) || '') + JSON.stringify(e || {}))) { carregarFamilia(true); endCall('Seu responsável não liberou a câmera nas chamadas. Faça uma ligação de voz.', false); return; } console.warn('aviso de chamada', e); }
      if (CALL !== C) return;
    }
    await sendSignal(c, { t: 'call', cid: C.id, video: !!video, sdp: pc.localDescription.sdp });
    if (CALL !== C) return;
    setCallState('Tocando…'); startRing(false);
    C.timeout = setTimeout(() => { if (CALL === C && !C.t0 && !C.answered) endCall('Sem resposta', true); }, 45000);
  } catch (e) { endCall(e.message || 'Não foi possível ligar.', false); }
}
async function onCallSignal(b, mine) {
  if (mine) { if (b.t === 'callend' && CALL && CALL.id === b.cid && CALL.role === 'in' && !CALL.accepted) cleanupCall(); return; }
  if (Date.now() - (+b.ts || 0) > 60000) return;
  const c = (await get('contacts', b.from)) || { id: b.from, name: String(b.name || '').slice(0, 20), unread: 0 };
  if (b.t === 'call') {
    if (typeof b.sdp !== 'string' || typeof b.cid !== 'string') return;
    if (CALL) { sendSignal(c, { t: 'callend', cid: b.cid, why: 'ocupado' }).catch(() => {}); await addCallLog(c, 'Chamada perdida (você estava em outra ligação)'); return; }
    if (!(await get('contacts', c.id))) await put('contacts', c);
    const C = CALL = { id: b.cid, chat: c, role: 'in', video: !!b.video, offer: b.sdp };
    showCall(c, b.video ? 'Videochamada recebida' : 'Ligação recebida', true); startRing(true);
    // com o app em segundo plano a vibração do navegador não funciona: o aviso na tela vibra no lugar dela
    if (RESPOSTA_LIG && Date.now() < RESPOSTA_LIG.ate) { const a = RESPOSTA_LIG.a; RESPOSTA_LIG = null; setTimeout(() => responderLigacao(a), 0); }
    else if (document.hidden) avisoLigacao(c, b.video);
    C.timeout = setTimeout(() => { if (CALL === C && !C.accepted) { logCall(C, 'Chamada perdida'); cleanupCall(); } }, 45000);
  } else if (b.t === 'callans') {
    const C = CALL; if (!C || C.id !== b.cid || C.role !== 'out' || C.answered) return;
    C.answered = true; clearTimeout(C.timeout); stopRing(); setCallState('Conectando…');
    try { await C.pc.setRemoteDescription({ type: 'answer', sdp: b.sdp }); } catch { endCall('Falha ao conectar.', true); }
  } else if (b.t === 'callend') {
    const C = CALL; if (!C || C.id !== b.cid) return;
    const why = { ocupado: 'Ocupado', recusou: 'Chamada recusada' }[b.why] || 'Chamada encerrada';
    if (C.t0) logCall(C, durText(C));
    else if (C.role === 'in') logCall(C, 'Chamada perdida');
    else logCall(C, b.why === 'ocupado' ? 'Ligação: ocupado' : b.why === 'recusou' ? 'Ligação recusada' : 'Ligação não atendida');
    cleanupCall(); toast(why);
  }
}
$('#bVoice').onclick = () => startCall(false);
$('#bVideo').onclick = () => startCall(true);
$('#cAccept').onclick = async () => {
  const C = CALL; if (!C || C.role !== 'in' || C.accepted) return;
  C.accepted = true; stopRing(); clearTimeout(C.timeout);
  await loadIce();
  let local;
  if (C.video && !pode('camera')) { C.video = false; toast('Seu responsável não liberou a câmera: você entra só com áudio.', 4000); }
  try { local = await getMedia(C.video); }
  catch { try { local = await getMedia(false); C.video = false; } catch { toast('Permita o microfone para atender.'); endCall(null, true); return; } }
  if (CALL !== C) { local.getTracks().forEach(t => t.stop()); return; }
  const pc = makePC(); C.pc = pc; C.local = local; local.getTracks().forEach(t => pc.addTrack(t, local)); showLocal(local, C.video);
  $('#cIn').hidden = true; $('#cOn').hidden = false; $('#cCam').hidden = !C.video; setCallState('Conectando…');
  try {
    await pc.setRemoteDescription({ type: 'offer', sdp: C.offer });
    await pc.setLocalDescription(await pc.createAnswer()); await iceDone(pc);
    await sendSignal(C.chat, { t: 'callans', cid: C.id, sdp: pc.localDescription.sdp });
    sendSignal(C.chat, { t: 'callend', cid: C.id, why: 'atendida' }, true).catch(() => {});
  } catch { endCall('Falha ao atender.', true); }
};
$('#cDecline').onclick = () => endCall(null, true, 'recusou');
$('#cEnd').onclick = () => endCall(null, true);
$('#cMute').onclick = () => { if (!CALL || !CALL.local) return; const on = CALL.local.getAudioTracks().some(t => t.enabled); CALL.local.getAudioTracks().forEach(t => t.enabled = !on); $('#cMute').classList.toggle('off', on); };
$('#cCam').onclick = () => { if (!CALL || !CALL.local) return; const on = CALL.local.getVideoTracks().some(t => t.enabled); CALL.local.getVideoTracks().forEach(t => t.enabled = !on); $('#cCam').classList.toggle('off', on); };

/* ---------- diálogos ---------- */
function dialog(html) {
  const d = document.createElement('div'); d.className = 'dlg'; d.innerHTML = `<div class="card" role="dialog" aria-modal="true">${html}</div>`;
  d.addEventListener('click', e => { if (e.target === d || e.target.closest('[data-x]')) d.remove(); });
  document.body.appendChild(d); const f = d.querySelector('input:not([type=checkbox]),textarea'); if (f && window.innerWidth > 700) f.focus(); return d;
}
async function contactByName(u) {
  const rows = await devicesOf(u, true);
  if (!rows.length) return null;
  const id = rows[0].user_id;
  const c = (await get('contacts', id)) || { id, name: u, unread: 0, last: Date.now(), preview: '' };
  await put('contacts', c); return c;
}
$('#bNew').onclick = () => {
  const d = dialog(`<div class="tabs"><button data-t="p" aria-selected="true">Conversa</button><button data-t="g" aria-selected="false">Novo grupo</button></div>
  <form id="fP"><label class="field"><span>Nome da pessoa no Bag3r</span><input class="inp" name="u" autocomplete="off" placeholder="Ex.: Jó"></label><label class="field"><span>Salvar como (opcional, só você vê)</span><input class="inp" name="al" autocomplete="off" maxlength="40" placeholder="Ex.: Jó pedreiro"></label><div class="erro"></div><div class="row"><button type="button" class="btn sec" data-x>Cancelar</button><button class="btn">Abrir conversa</button></div>${ehCrianca() ? '<p class="small" style="margin-bottom:0">Se ainda não forem amigos, o Bag3r manda um pedido de amizade para os responsáveis aprovarem.</p>' : ''}</form>
  <form id="fG" hidden><label class="field"><span>Nome do grupo</span><input class="inp" name="n" maxlength="40"></label><span class="small">Participantes</span><div class="mlist" id="gl"></div>
  <label class="field"><span>Adicionar mais alguém pelo nome de usuário (separe por vírgula)</span><input class="inp" name="x" autocomplete="off"></label><div class="erro"></div><div class="row"><button type="button" class="btn sec" data-x>Cancelar</button><button class="btn">Criar grupo</button></div></form>`);
  d.querySelectorAll('[data-t]').forEach(b => b.onclick = () => { const g = b.dataset.t === 'g'; d.querySelector('#fP').hidden = g; d.querySelector('#fG').hidden = !g; d.querySelectorAll('[data-t]').forEach(x => x.setAttribute('aria-selected', x === b)); });
  all('contacts').then(cs => { const pp = cs.filter(c => !c.group && !c.blocked); d.querySelector('#gl').innerHTML = pp.length ? pp.map(c => `<label><input type="checkbox" value="${esc(c.id)}"> ${esc(dn(c))}</label>`).join('') : '<span class="small">Você ainda não tem conversas. Digite os nomes abaixo.</span>'; });
  d.querySelector('#fP').onsubmit = async e => {
    e.preventDefault(); const u = e.target.u.value.trim(), er = e.target.querySelector('.erro');
    if (!u) return; if (u.toLowerCase() === ME.username.toLowerCase()) { er.textContent = 'Esse é você.'; return; }
    try { const c = await contactByName(u); if (!c) { if (ehCrianca()) { if (await pedirAmizade(u, er)) d.remove(); } else er.textContent = 'Não encontrei ninguém com esse nome.'; return; } const al = e.target.al.value.trim(); if (al && al !== c.name) { c.alias = al.slice(0, 40); await put('contacts', c); } d.remove(); await renderList(); openChat(c.id); }
    catch { er.textContent = 'Sem conexão com o servidor.'; }
  };
  d.querySelector('#fG').onsubmit = async e => {
    e.preventDefault(); const f = e.target, er = f.querySelector('.erro'), name = f.n.value.trim();
    if (!name) { er.textContent = 'Dê um nome ao grupo.'; return; }
    const members = [{ id: ME.uid, name: ME.username }];
    for (const cb of f.querySelectorAll('input[type=checkbox]:checked')) { const c = await get('contacts', cb.value); if (c) members.push({ id: c.id, name: c.name }); }
    try {
      for (const u of f.x.value.split(',').map(s => s.trim()).filter(Boolean)) {
        const c = await contactByName(u); if (!c) { er.textContent = ehCrianca() ? `"${u}" ainda não é seu amigo aprovado.` : `Não encontrei "${u}".`; return; }
        if (!members.some(m => m.id === c.id)) members.push({ id: c.id, name: c.name });
      }
    } catch { er.textContent = 'Sem conexão com o servidor.'; return; }
    if (members.length < 2) { er.textContent = 'Escolha pelo menos uma pessoa.'; return; }
    const g = { id: crypto.randomUUID(), group: true, name, members, gts: Date.now(), owner: ME.uid, unread: 0, last: Date.now(), preview: '' };
    await put('contacts', g); d.remove(); await renderList(); await openChat(g.id);
    sendLocal(g, { t: 'gsys', text: `${ME.username} criou o grupo "${name}"` });
  };
};

$('#bMenu').onclick = async () => {
  const c = await get('contacts', CUR); if (!c) return;
  const d = dialog(`<h3>${esc(dn(c))}</h3>${!c.group && c.alias ? `<p class="small" style="margin:-6px 0 10px">Nome no Bag3r: ${esc(c.name)}</p>` : ''}<div class="menu1">
    ${c.group ? `<button data-a="mem">Participantes (${(c.members || []).length})</button>${c.left ? '' : '<button data-a="add">Adicionar pessoas</button><button data-a="ren">Mudar nome do grupo</button>'}${!c.left && c.owner === ME.uid ? '<button data-a="rem" class="perigo">Remover pessoa</button>' : ''}` : `<button data-a="alias">Salvar como…</button>${ehCrianca() && c.resp ? '' : `<button data-a="blk"${c.blocked ? '' : ' class="perigo"'}>${c.blocked ? 'Desbloquear' : 'Bloquear'} ${esc(dn(c))}</button>`}`}
    ${ehCrianca() && !c.resp ? '<button data-a="mostrar">Mostrar esta conversa pro meu responsável</button>' : ''}
    ${c.group && !c.left ? '<button data-a="sair" class="perigo">Sair do grupo</button>' : ''}
    <button data-x>Fechar</button></div>`);
  d.onclick = async e => {
    const a = e.target.dataset.a; if (!a) return; d.remove();
    if (a === 'blk') setBlocked(c.id, !c.blocked);
    if (a === 'mostrar') mostrarConversa(c);
    if (a === 'alias') aliasDialog(c);
    if (a === 'mem') dialog(`<h3>Participantes</h3><div class="mlist">${(c.members || []).map(m => `<label>${esc(m.id === ME.uid ? 'Você' : (ALIAS.get(m.id) || m.name))}${m.id === c.owner ? ' <span class="small">(criou o grupo)</span>' : ''}</label>`).join('')}</div><div class="row"><button class="btn" data-x>Fechar</button></div>`);
    if (a === 'add') addMembers(c);
    if (a === 'ren') renameGroup(c);
    if (a === 'rem') removeMember(c);
    if (a === 'sair') confirmDlg(`Sair do grupo "${c.name}"?`, async () => {
      try { await sendBody(c, { id: crypto.randomUUID(), t: 'gleave' }); } catch {}
      c.left = true; c.members = (c.members || []).filter(m => m.id !== ME.uid); await put('contacts', c);
      await addSys(c, 'Você saiu do grupo'); headerFor(c);
    });
  };
};
function confirmDlg(q, ok) {
  const d = dialog(`<p style="margin-top:0">${esc(q)}</p><div class="row"><button class="btn sec" data-x>Cancelar</button><button class="btn" id="ok" style="background:var(--err)">Confirmar</button></div>`);
  d.querySelector('#ok').onclick = () => { d.remove(); ok(); };
}
async function setBlocked(id, on) {
  const c = await get('contacts', id); if (!c) return;
  if (on && ehCrianca() && (c.resp || respIds().has(id))) { toast('Você não pode bloquear seu responsável.'); return; }
  c.blocked = on; await put('contacts', c); toast(on ? `${dn(c)} foi bloqueado.` : `${dn(c)} foi desbloqueado.`);
  renderList(); if (CUR === id) headerFor(c);
}
async function groupChange(c, text) {
  c.gts = Date.now(); await put('contacts', c); headerFor(c); renderList();
  await sendLocal(c, { t: 'gsys', text });
}
async function addMembers(c) {
  const cs = (await all('contacts')).filter(x => !x.group && !x.blocked && !(c.members || []).some(m => m.id === x.id));
  const d = dialog(`<h3>Adicionar pessoas</h3><form><div class="mlist">${cs.map(x => `<label><input type="checkbox" value="${esc(x.id)}"> ${esc(dn(x))}</label>`).join('') || '<span class="small">Nenhum contato fora do grupo.</span>'}</div>
    <label class="field"><span>Ou digite nomes de usuário (separe por vírgula)</span><input class="inp" name="x" autocomplete="off"></label><div class="erro"></div><div class="row"><button type="button" class="btn sec" data-x>Cancelar</button><button class="btn">Adicionar</button></div></form>`);
  d.querySelector('form').onsubmit = async e => {
    e.preventDefault(); const er = e.target.querySelector('.erro'), add = [];
    for (const cb of e.target.querySelectorAll('input[type=checkbox]:checked')) { const x = await get('contacts', cb.value); if (x) add.push({ id: x.id, name: x.name }); }
    try { for (const u of e.target.x.value.split(',').map(s => s.trim()).filter(Boolean)) { const x = await contactByName(u); if (!x) { er.textContent = `Não encontrei "${u}".`; return; } add.push({ id: x.id, name: x.name }); } }
    catch { er.textContent = 'Sem conexão com o servidor.'; return; }
    const novos = add.filter((x, i) => !(c.members || []).some(m => m.id === x.id) && add.findIndex(y => y.id === x.id) === i);
    if (!novos.length) { d.remove(); return; }
    c.members = [...(c.members || []), ...novos]; d.remove();
    await groupChange(c, `${ME.username} adicionou ${novos.map(x => x.name).join(', ')}`);
  };
}
function renameGroup(c) {
  const d = dialog(`<h3>Nome do grupo</h3><form><input class="inp" name="n" maxlength="40" value="${esc(c.name)}"><div class="row"><button type="button" class="btn sec" data-x>Cancelar</button><button class="btn">Salvar</button></div></form>`);
  d.querySelector('form').onsubmit = async e => { e.preventDefault(); const n = e.target.n.value.trim(); if (!n || n === c.name) { d.remove(); return; } c.name = n; d.remove(); await groupChange(c, `${ME.username} mudou o nome do grupo para "${n}"`); };
}

$('#bCfg').onclick = async () => {
  const av = await get('kv', 'avatar');
  const d = dialog(`<div style="display:flex;align-items:center;gap:12px;margin-bottom:6px"><div class="av big" style="background:${color(ME.uid)}">${av ? `<img src="${esc(av.data)}" alt="">` : esc(initial(ME.username))}</div><div><b style="font-size:18px">${esc(ME.username)}</b><p class="small" style="margin:2px 0 0">${ehResp() ? (ME.admin ? 'Responsável administrador · ' : 'Responsável · ') : ehCrianca() ? 'Conta de criança · ' : ''}Bag3r ${VERSAO}</p></div></div>
  <div class="menu1" style="margin-top:12px">
  <button data-a="foto">Foto de perfil</button>
  <button data-a="nome">Mudar meu nome</button>
  <button data-a="senha">Trocar minha senha</button>
  ${DESKTOP ? '' : '<button data-a="push">Ativar avisos de mensagem</button>'}
  <button data-a="sync">Trazer conversas de outro aparelho</button>
  ${ehResp() ? '<button data-a="fam">Família</button>' : ''}
  ${ehCrianca() ? '<button data-a="amigos">Meus amigos</button>' : ''}
  ${ehResp() || ME.admin ? '<button data-a="reset">Redefinir a senha de um filho</button><button data-a="nomeadm">Mudar o nome de um filho</button>' : ''}
  ${ME.admin ? '<button data-a="inv">Convites em lote (antigos)</button>' : ''}
  <button data-a="regras">Regras do Bag3r</button>
  <button data-a="priv">Privacidade e termos</button>
  <button data-a="dados">Baixar meus dados</button>
  <button data-a="aps">Aparelhos conectados</button>
  <button data-a="bk">Fazer backup cifrado</button>
  <button data-a="rs">Restaurar backup</button>
  <button data-a="out" class="perigo">Sair desta conta</button>
  <button data-a="exc" class="perigo">Excluir minha conta</button>
  <button data-x>Fechar</button></div><input type="file" id="avIn" accept="image/*" hidden>`);
  d.onclick = e => { const a = e.target.dataset.a; if (!a) return; if (a === 'foto') { d.querySelector('#avIn').click(); return; } d.remove(); ({ fam: painelFamilia, amigos: meusAmigos, senha: passDialog, inv: invites, reset: resetDialog, bk: backupDialog, rs: restoreDialog, out: logout, push: pushDialog, nome: () => renameDialog(false), nomeadm: () => renameDialog(true), regras: () => showRules(false), aps: aparelhosDialog, priv: () => privacidadeDialog(false), dados: baixarDados, exc: () => excluirConta(null), sync: () => requestSync().catch(() => toast('Sem conexão com o servidor.')) })[a](); };
  d.querySelector('#avIn').onchange = async e => { const f = e.target.files[0]; d.remove(); if (f) setAvatar(f); };
};
async function setAvatar(file) {
  let img; try { img = await shrink(file, 160, true); } catch { toast('Não consegui abrir essa imagem.'); return; }
  const data = img.canvas.toDataURL('image/jpeg', 0.75);
  await put('kv', { v: Date.now(), data }, 'avatar'); toast('Foto atualizada. Enviando para seus contatos…');
  for (const c of await all('contacts')) if (!c.group && !c.blocked) await maybeSendProfile(c);
}
function passDialog() {
  const d = dialog(`<h3>Trocar minha senha</h3><form><label class="field"><span>Nova senha</span><div class="pw"><input class="inp" name="p" type="password" minlength="8" required autocomplete="new-password"><button type="button" class="eye" aria-label="Ver senha">👁</button></div></label>
    <label class="field"><span>Repita a nova senha</span><div class="pw"><input class="inp" name="p2" type="password" required autocomplete="new-password"><button type="button" class="eye" aria-label="Ver senha">👁</button></div></label><div class="erro"></div><div class="row"><button type="button" class="btn sec" data-x>Cancelar</button><button class="btn">Salvar</button></div></form>`);
  d.querySelector('form').onsubmit = async e => {
    e.preventDefault(); const er = e.target.querySelector('.erro');
    if (e.target.p.value !== e.target.p2.value) { er.textContent = 'As senhas não são iguais.'; return; }
    const { error } = await sb.auth.updateUser({ password: e.target.p.value });
    if (error) { er.textContent = 'Não consegui trocar a senha. Tente de novo.'; return; }
    d.remove(); toast('Senha trocada.');
  };
}
function resetDialog(nome) {
  const sug = Array.from(crypto.getRandomValues(new Uint8Array(10)), x => 'abcdefghjkmnpqrstuvwxyz23456789'[x % 31]).join('');
  const d = dialog(`<h3>Redefinir a senha de alguém</h3><p class="small">Para quem esqueceu a senha. Passe a senha nova para a pessoa e peça para ela trocar depois em Ajustes.</p>
   <form><label class="field"><span>Nome de usuário da pessoa</span><input class="inp" name="u" required autocomplete="off" value="${esc(typeof nome === 'string' ? nome : '')}"></label>
   <label class="field"><span>Senha nova</span><input class="inp" name="p" required minlength="8" value="${sug}" autocomplete="off"></label><div class="erro"></div>
   <div class="row"><button type="button" class="btn sec" data-x>Cancelar</button><button class="btn">Redefinir</button></div></form>`);
  d.querySelector('form').onsubmit = async e => {
    e.preventDefault(); const er = e.target.querySelector('.erro'), u = e.target.u.value.trim(), p = e.target.p.value;
    try {
      const { data } = await sb.auth.getSession();
      const r = await fetch(SB_URL + '/functions/v1/redefinir', { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: SB_KEY, Authorization: 'Bearer ' + (data.session && data.session.access_token) }, body: JSON.stringify({ username: u, password: p }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.ok) { er.textContent = { nao_encontrado: 'Não encontrei ninguém com esse nome.', senha_curta: ERR.senha_curta, apenas_admin: 'Só o administrador pode fazer isso.', apenas_responsavel: 'Só o responsável dessa criança pode fazer isso.' }[j.erro] || 'Não consegui redefinir.'; return; }
      d.querySelector('.card').innerHTML = `<h3>Senha redefinida</h3><p>A nova senha de <b>${esc(u)}</b> é:</p><div class="codes">${esc(p)}</div><div class="row"><button class="btn sec" id="cp">Copiar</button><button class="btn" data-x>Fechar</button></div>`;
      d.querySelector('#cp').onclick = async () => { try { await navigator.clipboard.writeText(p); toast('Copiado.'); } catch {} };
    } catch { er.textContent = 'Sem conexão com o servidor.'; }
  };
}
/* 7.4: aparelhos conectados */
async function aparelhosDialog() {
  const { data, error } = await sb.from('devices').select('id,platform,created_at,last_seen').eq('user_id', ME.uid);
  if (error) { toast('Sem conexão com o servidor.'); return; }
  const L = (data || []).sort((a, b) => (a.id === K.dev ? -1 : b.id === K.dev ? 1 : Date.parse(b.last_seen || 0) - Date.parse(a.last_seen || 0)));
  const d = dialog(`<h3>Aparelhos conectados</h3><p class="small" style="margin-top:-4px">Onde a sua conta está aberta. Não reconhece algum? Remova e troque a senha.</p>
    <div class="mlist">${L.map(a => `<label style="justify-content:space-between"><span><b>${esc(PLAT[a.platform] || 'Outro')}</b>${a.id === K.dev ? ' · <b>este aparelho</b>' : ''}<br><span class="small">${a.created_at ? 'Desde ' + esc(new Date(a.created_at).toLocaleDateString('pt-BR')) + ' · ' : ''}visto ${esc(fmtVisto(a.last_seen))}</span></span>${a.id === K.dev ? '' : `<button class="btn sec" data-rm="${esc(a.id)}" style="min-height:34px">Remover</button>`}</label>`).join('')}</div>
    <div class="row"><button class="btn" data-x>Fechar</button></div>`);
  d.querySelectorAll('[data-rm]').forEach(b => b.onclick = e => { e.preventDefault(); confirmDlg('Remover esse aparelho? Ele sai da sua conta e para de receber mensagens. Os outros aparelhos também vão precisar entrar de novo.', async () => {
    const { error: er } = await sb.from('devices').delete().eq('id', b.dataset.rm).eq('user_id', ME.uid);
    if (er) { toast('Não consegui remover.'); return; }
    try { await sb.auth.signOut({ scope: 'others' }); } catch {}
    d.remove(); toast('Aparelho removido. Se não era você, troque a sua senha agora.', 5000); aparelhosDialog();
  }); });
}

/* 7.4: excluir conta (LGPD). alvo null = a própria conta; ou o id de um filho (só o responsável). */
const ERR_EXCLUIR = {
  peca_ao_responsavel: 'Quem exclui a conta de uma criança é o responsável dela, em Ajustes → Família.',
  ultimo_responsavel: 'Você é o único responsável de uma criança. Convide o outro responsável ou exclua a conta da criança antes.',
  ultimo_admin: 'Você é o único administrador do Bag3r. Passe a administração para outro responsável antes.',
  nao_autorizado: 'Você não pode excluir essa conta.',
};
function excluirConta(f) {
  if (!f && ehCrianca()) { dialog(`<h3>Excluir minha conta</h3><p>${ERR_EXCLUIR.peca_ao_responsavel}</p><div class="row"><button class="btn" data-x>Entendi</button></div>`); return; }
  const nome = f ? f.nome : ME.username;
  const d = dialog(`<h3>Excluir ${f ? 'a conta de ' + esc(nome) : 'minha conta'}</h3>
    <p>Isso apaga do servidor a conta de <b>${esc(nome)}</b>: nome, aparelhos, amizades, horários, relatórios e avisos. Não dá para desfazer.</p>
    <p class="small">As conversas ficam só nos aparelhos. ${f ? `As do aparelho de ${esc(nome)} somem quando ele abrir o app (a conta não existe mais).` : 'As deste aparelho também serão apagadas.'}</p>
    <form><label class="field"><span>Para confirmar, digite EXCLUIR</span><input class="inp" name="c" autocomplete="off"></label><div class="erro"></div>
    <div class="row"><button type="button" class="btn sec" data-x>Cancelar</button><button class="btn" style="background:var(--err)">Excluir</button></div></form>`);
  d.querySelector('form').onsubmit = async e => {
    e.preventDefault(); const er = e.target.querySelector('.erro');
    if (e.target.c.value.trim().toUpperCase() !== 'EXCLUIR') { er.textContent = 'Digite EXCLUIR para confirmar.'; return; }
    try {
      const { data } = await sb.auth.getSession();
      const r = await fetch(SB_URL + '/functions/v1/excluir', { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: SB_KEY, Authorization: 'Bearer ' + (data.session && data.session.access_token) }, body: JSON.stringify(f ? { alvo: f.id } : {}) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.ok) { er.textContent = ERR_EXCLUIR[j.erro] || 'Não consegui excluir. Tente de novo.'; return; }
    } catch { er.textContent = 'Sem conexão com o servidor.'; return; }
    d.remove();
    if (f) { toast(`A conta de ${nome} foi excluída.`, 4500); painelFamilia(); return; }
    try { if (CH) await sb.removeChannel(CH); } catch {}
    try { DB && DB.close(); indexedDB.deleteDatabase('bag3r-' + ME.uid); } catch {}
    try { localStorage.removeItem('bag3r-sessao'); } catch {}
    try { await sb.auth.signOut({ scope: 'local' }); } catch {}
    alert('Sua conta foi excluída.'); location.reload();
  };
}

/* 7.4: recuperar o acesso de administrador pelo e-mail de recuperação */
const ERR_REC = { link_invalido: 'O link ou o código venceu. Peça outro.', nao_e_admin: 'Não encontrei nenhum administrador com esse nome.', senha_curta: 'A senha precisa ter pelo menos 8 caracteres.', envio_falhou: 'O servidor não conseguiu mandar o e-mail agora. Tente daqui a alguns minutos.', dados_incompletos: 'Preencha tudo.' };
async function chamarRecuperar(body) {
  const r = await fetch(SB_URL + '/functions/v1/recuperar', { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: SB_KEY }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({})); if (!r.ok || !j.ok) throw new Error(j.erro || 'falhou'); return j;
}
function recuperarDialog(tok) {
  const form = `<form id="rf">${tok ? '' : '<label class="field"><span>Código que chegou no e-mail (se tiver)</span><input class="inp" name="cod" inputmode="numeric" autocomplete="one-time-code"></label>'}
    <label class="field"><span>Nome do administrador no Bag3r</span><input class="inp" name="u" required autocomplete="username"></label>
    <label class="field"><span>Senha nova</span><div class="pw"><input class="inp" name="p" type="password" minlength="8" required autocomplete="new-password"><button type="button" class="eye" aria-label="Ver senha">👁</button></div></label>
    <label class="field"><span>Repita a senha nova</span><div class="pw"><input class="inp" name="p2" type="password" required autocomplete="new-password"><button type="button" class="eye" aria-label="Ver senha">👁</button></div></label>
    <div class="erro"></div><div class="row"><button type="button" class="btn sec" data-x>Cancelar</button><button class="btn">Salvar senha nova</button></div></form>`;
  const d = dialog(tok ? `<h3>Recuperar acesso de administrador</h3><p class="small">Link confirmado. Escolha a senha nova.</p>${form}`
    : `<h3>Esqueci a senha de administrador</h3><p class="small">Só para o responsável administrador. Vamos mandar um link para o e-mail de recuperação cadastrado no servidor. Abra o link <b>neste aparelho</b>.</p><div class="erro" id="re"></div><div class="row"><button class="btn sec" data-x>Cancelar</button><button class="btn" id="env">Mandar o e-mail</button></div><div id="rp" hidden>${form}</div>`);
  const ligar = () => {
    d.querySelector('#rf').onsubmit = async e => {
      e.preventDefault(); const f = e.target, er = f.querySelector('.erro');
      if (f.p.value !== f.p2.value) { er.textContent = 'As senhas não são iguais.'; return; }
      const body = { acao: 'confirmar', usuario: normNome(f.u.value), senha: f.p.value };
      if (tok) body.token = tok; else { body.codigo = (f.cod.value || '').replace(/\D/g, ''); if (!body.codigo) { er.textContent = 'Abra o link do e-mail neste aparelho ou digite o código.'; return; } }
      try { await chamarRecuperar(body); } catch (x) { er.textContent = ERR_REC[x.message] || 'Não consegui. Tente de novo.'; return; }
      d.remove(); $('#aUser').value = body.usuario; $('#aPass').value = ''; setMode(false);
      toast('Senha nova salva. Entre com ela.', 5000);
    };
  };
  if (tok) { ligar(); return; }
  d.querySelector('#env').onclick = async () => {
    const b = d.querySelector('#env'); b.disabled = true; d.querySelector('#re').textContent = '';
    try { const j = await chamarRecuperar({ acao: 'enviar' }); b.parentElement.hidden = true; d.querySelector('#rp').hidden = false; d.querySelector('#rp').insertAdjacentHTML('afterbegin', `<p>E-mail enviado para <b>${esc(j.para)}</b>. Abra o link neste aparelho (a tela de senha nova abre sozinha) ou digite o código, se o e-mail trouxer um.</p>`); ligar(); }
    catch (x) { b.disabled = false; d.querySelector('#re').textContent = ERR_REC[x.message] || 'Não consegui mandar o e-mail agora.'; }
  };
}
$('#aRec').onclick = () => recuperarDialog(null);
if (RECUPERAR) setTimeout(() => { if (RECUPERAR.tok) recuperarDialog(RECUPERAR.tok); else toast('O link de recuperação venceu ou já foi usado. Peça outro.', 6000); }, 300);

/* 7.6: Aviso de Privacidade, Termo de Consentimento (LGPD art. 14) e "baixar meus dados" */
const TERMOS_TXT = window.BAG3R_TERMOS;
let TERMOS = null, TERMOS_ABRINDO = false;
const docBox = html => `<div class="doc">${html}</div>`;
async function carregarTermos() { try { TERMOS = await rpc('bag3r_termos'); } catch { TERMOS = null; } return TERMOS; }
async function verificarTermos() {
  if (!ME || TERMOS_ABRINDO || $('.dlg')) { if (ME && !TERMOS_ABRINDO) setTimeout(verificarTermos, 4000); return; }
  if (!(await carregarTermos())) return;
  TERMOS_ABRINDO = true;
  try {
    if (!TERMOS.privacidade_ok) {
      let ja = null; try { ja = sessionStorage.getItem('bag3r-priv'); } catch {}
      if (ja === TERMOS.versao) { try { await rpc('bag3r_aceitar_privacidade', { p_versao: TERMOS.versao }); TERMOS.privacidade_ok = true; } catch {} }
      else { await privacidadeDialog(true); return; }
    }
    if (ehResp()) { const f = (TERMOS.filhos || []).find(x => !x.tem); if (f) { await consentimentoDialog(f); return; } }
    if (ehCrianca() && FAM.status === 'ativo' && TERMOS.consentimento === false && !sessionStorage.getItem('bag3r-semcons')) {
      try { sessionStorage.setItem('bag3r-semcons', '1'); } catch {}
      dialog(`<h3>⏳ Falta o seu responsável</h3><p>Seu responsável ainda precisa aceitar o termo do Bag3r. Até lá, você só conversa com seus responsáveis.</p><p class="small">Peça para ele abrir o Bag3r: o termo aparece sozinho.</p><div class="row"><button class="btn" data-x>Ok</button></div>`);
    }
  } finally { TERMOS_ABRINDO = false; }
}
function privacidadeDialog(aceite) {
  return new Promise(ok => {
    const crianca = ehCrianca();
    const d = dialog(`${docBox(crianca ? TERMOS_TXT.criancas + '<details><summary>Ler o aviso completo</summary>' + TERMOS_TXT.privacidade + '</details>' : TERMOS_TXT.privacidade + '<hr>' + TERMOS_TXT.criancas)}
      <p class="small" style="margin:8px 0 0">Também em <a href="privacidade.html" target="_blank" rel="noopener">elpeposo1983.github.io/BAG3R/privacidade.html</a></p>
      <div class="row">${aceite ? '<button class="btn sec" data-x>Depois</button><button class="btn" id="ok">Li e entendi</button>' : '<button class="btn" data-x>Fechar</button>'}</div>`);
    d.querySelector('.card').style.width = 'min(640px,100%)';
    new MutationObserver((_, o) => { if (!d.isConnected) { o.disconnect(); ok(); } }).observe(document.body, { childList: true });
    const b = d.querySelector('#ok');
    if (b) b.onclick = async () => { try { await rpc('bag3r_aceitar_privacidade', { p_versao: TERMOS_TXT.VERSAO }); if (TERMOS) TERMOS.privacidade_ok = true; } catch (e) { toast(ferr(e)); return; } d.remove(); setTimeout(verificarTermos, 600); };
  });
}
// f: { id, nome }. depois: chamado quando o consentimento foi dado.
function consentimentoDialog(f, depois) {
  return new Promise(ok => {
    const d = dialog(`${docBox(TERMOS_TXT.consentimento(esc(f.nome), esc(ME.username)))}
      <details style="margin:8px 0"><summary>Ler o Aviso de Privacidade</summary>${docBox(TERMOS_TXT.privacidade)}</details>
      <form><div class="mlist">
        <label><input type="checkbox" required style="flex:none"> Sou pai, mãe ou responsável legal por ${esc(f.nome)}.</label>
        <label><input type="checkbox" required style="flex:none"> Li o Aviso de Privacidade e este Termo.</label>
        <label><input type="checkbox" required style="flex:none"> Autorizo o tratamento dos dados de ${esc(f.nome)} descritos acima, para essas finalidades.</label>
      </div><div class="erro"></div>
      <p class="small">Sem o consentimento, ${esc(f.nome)} só conversa com os responsáveis.</p>
      <div class="row"><button type="button" class="btn sec" data-x>Agora não</button><button class="btn">Aceito e autorizo</button></div></form>`);
    d.querySelector('.card').style.width = 'min(640px,100%)';
    new MutationObserver((_, o) => { if (!d.isConnected) { o.disconnect(); ok(); } }).observe(document.body, { childList: true });
    d.querySelector('form').onsubmit = async e => {
      e.preventDefault(); const er = e.target.querySelector('.erro');
      if ([...e.target.querySelectorAll('input[type=checkbox]')].some(x => !x.checked)) { er.textContent = 'Marque as três confirmações.'; return; }
      try { await rpc('bag3r_consentir', { p_crianca: f.id, p_versao: TERMOS_TXT.VERSAO }); } catch (x) { er.textContent = ferr(x); return; }
      d.remove(); toast(`Consentimento registrado. ${f.nome} pode conversar com os amigos aprovados.`, 4500);
      await carregarTermos(); if (depois) depois(); else setTimeout(verificarTermos, 600);
    };
  });
}
function revogarDialog(f, depois) {
  confirmDlg(`Revogar o seu consentimento para ${f.nome} usar o Bag3r? Se nenhum outro responsável tiver consentido, ${f.nome} passa a falar só com os responsáveis. Os dados continuam no servidor até você excluir a conta.`, async () => {
    try { const ainda = await rpc('bag3r_revogar_consentimento', { p_crianca: f.id }); toast(ainda ? 'Consentimento revogado. O de outro responsável continua valendo.' : `Consentimento revogado. ${f.nome} agora só fala com os responsáveis.`, 5000); await carregarTermos(); if (depois) depois(); }
    catch (e) { toast(ferr(e)); }
  });
}
async function baixarDados() {
  let j; try { j = await rpc('bag3r_meus_dados'); } catch (e) { toast(ferr(e)); return; }
  const blob = new Blob([JSON.stringify(j, null, 2)], { type: 'application/json' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `bag3r-meus-dados-${new Date().toLocaleDateString('sv')}.json`; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  toast(ehResp() ? 'Arquivo com os seus dados e os dos seus filhos baixado.' : 'Arquivo com os seus dados baixado.', 4500);
}

async function logout() { try { if (CH) await sb.removeChannel(CH); await sb.auth.signOut(); } catch {} location.reload(); }

/* ---------- 6.2: presença, avisos, recibos, digitando, arquivos, transferência, grupos, busca ---------- */
const cleanName = n => String(n || 'arquivo').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').slice(0, 120);
const fmtSize = b => !b ? '' : b < 1024 ? b + ' B' : b < 1048576 ? (b / 1024).toFixed(0) + ' KB' : (b / 1048576).toFixed(1).replace('.', ',') + ' MB';
const MAXB = 25 * 1024 * 1024;
const SEM_ANEXO = 'Enviar fotos, vídeos e arquivos não foi liberado pelo seu responsável.';
async function sendFile(chat, f) {
  if (!pode('anexos')) { toast(SEM_ANEXO); return; }
  if (/^image\/(jpeg|png|webp|heic|heif|bmp)$/.test(f.type)) return sendImage(chat, f);
  if (f.type === 'image/gif' && !pode('figurinhas')) { toast('Seu responsável não liberou o envio de GIFs.'); return; }
  if (f.type === 'image/gif' && f.size <= 8 * 1024 * 1024) { let w = 0, h = 0; try { const bm = await createImageBitmap(f); w = bm.width; h = bm.height; } catch {} return sendMedia(chat, f, 'img', { w, h }); }
  if (f.size > MAXB) { toast(`"${f.name}" passa de 25 MB e não pode ser enviado.`); return; }
  if (/^video\/(mp4|webm|quicktime|3gpp)$/.test(f.type)) return sendMedia(chat, f, 'video', { size: f.size });
  return sendMedia(chat, f, 'file', { name: cleanName(f.name), size: f.size });
}

/* presença ("online", "visto por último") e aviso de "digitando…" */
let BEAT = null, PRES = { chat: null, text: '' };
const TYPING = new Map();
async function beat() { if (!K || document.hidden) return; try { await sb.from('devices').update({ last_seen: new Date().toISOString() }).eq('id', K.dev); } catch {} }
function seenLabel(ts) { const d = dayLabel(ts); return (d === 'Hoje' ? 'hoje' : d === 'Ontem' ? 'ontem' : 'em ' + d) + ' às ' + hhmm(ts); }
async function loadPresence(c) {
  if (!c || c.group) { PRES = { chat: c && c.id, text: '' }; return updateSub(); }
  try {
    const { data } = await sb.from('devices').select('last_seen').eq('user_id', c.id);
    const last = Math.max(0, ...(data || []).map(d => Date.parse(d.last_seen) || 0));
    PRES = { chat: c.id, text: !last ? '' : Date.now() - last < 60000 ? 'online' : 'visto por último ' + seenLabel(last) };
  } catch {}
  updateSub();
}
async function updateSub() {
  if (!CUR) return; const c = await get('contacts', CUR); if (!c) return;
  const el = $('#chatv .who small'), ty = TYPING.get(CUR);
  if (ty && ty.until > Date.now()) { el.textContent = c.group ? `${ty.name} está digitando…` : 'digitando…'; return; }
  el.textContent = c.group ? `${(c.members || []).length} participantes` : (PRES.chat === CUR && PRES.text) || 'criptografado de ponta a ponta';
}
function onTyping(b, mine) {
  if (mine || Date.now() - (+b.ts || 0) > 8000) return;
  const chat = b.group && b.group.id ? b.group.id : b.from;
  TYPING.set(chat, { name: String(b.name || '').slice(0, 20), until: Date.now() + 6000 });
  if (CUR === chat) { updateSub(); setTimeout(updateSub, 6100); }
}
let TY = 0;
$('#txt').addEventListener('input', async () => {
  if (!CUR || Date.now() - TY < 4000 || !$('#txt').value.trim()) return;
  TY = Date.now();
  const c = await get('contacts', CUR); if (!c || c.blocked || c.left) return;
  try { await deliver(await recipients(c, { own: false }), stampBody(c, { id: crypto.randomUUID(), t: 'typing' })); } catch {}
});
$('#fSend').addEventListener('submit', () => { TY = 0; });

/* entregue e lido (✓✓) */
const RQ = new Map(); let RT = null, RS = null;
const renderSoon = () => { clearTimeout(RS); RS = setTimeout(renderMsgs, 120); };
function queueRcpt(to, name, k, id) {
  if (!to) return;
  const key = to + '|' + k, e = RQ.get(key) || { to, name, k, refs: [] };
  e.refs.push(id); RQ.set(key, e); clearTimeout(RT); RT = setTimeout(flushRcpt, 700);
}
async function flushRcpt() {
  const items = [...RQ.values()]; RQ.clear();
  for (const e of items) {
    try {
      const c = await get('contacts', e.to); if (c && c.blocked) continue;
      const targets = await devicesById(e.to);
      for (let i = 0; i < e.refs.length; i += 300) await deliver(targets, stampBody({ id: e.to, name: e.name }, { id: crypto.randomUUID(), t: 'rcpt', k: e.k, refs: e.refs.slice(i, i + 300) }));
    } catch {}
  }
}
async function markRead(chatId) {
  if (document.hidden || !chatId) return;
  for (const m of await byChat(chatId)) {
    if (m.mine || m.readSent || !m.from || m.t === 'gsys' || !KEEP.includes(m.t)) continue;
    m.readSent = true; await put('msgs', m); queueRcpt(m.from, m.fromName, 'r', m.id);
  }
}
async function onRcpt(b, mine) {
  if (mine || !Array.isArray(b.refs)) return;
  let touched = null;
  for (const id of b.refs.slice(0, 300)) {
    if (typeof id !== 'string') continue;
    const m = await get('msgs', id); if (!m || !m.mine) continue;
    const d = new Set(m.dlv || []), r = new Set(m.rd || []);
    d.add(b.from); if (b.k === 'r') r.add(b.from);
    m.dlv = [...d]; m.rd = [...r]; await put('msgs', m); touched = m.chat;
  }
  if (touched && CUR === touched) renderSoon();
}

/* avisos com o app fechado (celular) */
const b64uBytes = s => ub64(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
async function setupPush(ask) {
  if (DESKTOP || !('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return 'sem';
  if (Notification.permission === 'default' && ask) { try { await Notification.requestPermission(); } catch {} }
  if (Notification.permission !== 'granted') return Notification.permission === 'denied' ? 'negado' : 'pendente';
  try {
    const reg = await navigator.serviceWorker.ready;
    const { data: key } = await sb.rpc('bag3r_vapid'); if (!key) return 'erro';
    const appKey = b64uBytes(key);
    let sub = await reg.pushManager.getSubscription();
    if (sub && sub.options && sub.options.applicationServerKey && b64(sub.options.applicationServerKey) !== b64(appKey)) { await sub.unsubscribe(); sub = null; }
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: appKey });
    const j = sub.toJSON();
    const { error } = await sb.from('push_subs').upsert({ endpoint: j.endpoint, device_id: K.dev, p256dh: j.keys.p256dh, auth: j.keys.auth }, { onConflict: 'endpoint' });
    return error ? 'erro' : 'ok';
  } catch (e) { console.warn('avisos', e); return 'erro'; }
}
async function pushDialog() {
  const r = await setupPush(true);
  const msg = {
    ok: 'Avisos ativados. Você vai ser avisado de mensagens novas mesmo com o Bag3r fechado.',
    negado: 'Os avisos estão bloqueados para o Bag3r. Libere nas configurações do navegador ou do celular (Notificações) e tente de novo.',
    pendente: 'Os avisos não foram liberados.',
    sem: /iPhone|iPad/.test(navigator.userAgent) ? 'No iPhone, os avisos só funcionam com o Bag3r adicionado à Tela de Início (Compartilhar → Adicionar à Tela de Início). Abra por lá e tente de novo.' : 'Este navegador não aceita avisos com o app fechado.',
    erro: 'Não consegui ativar os avisos agora. Tente de novo em instantes.',
  }[r];
  dialog(`<h3>Avisos</h3><p>${esc(msg)}</p><div class="row"><button class="btn" data-x>Ok</button></div>`);
}
function closePushNotes() { try { if (!DESKTOP && navigator.serviceWorker) navigator.serviceWorker.ready.then(r => r.getNotifications({ tag: 'bag3r-novas' })).then(ns => ns.forEach(n => n.close())).catch(() => {}); } catch {} }

/* servidor de apoio das chamadas (TURN) */
let ICE_NOW = ICE, ICE_AT = 0;
async function loadIce() {
  if (Date.now() - ICE_AT < 3600e3) return;
  try {
    const { data } = await sb.auth.getSession();
    const r = await fetch(SB_URL + '/functions/v1/turn', { headers: { apikey: SB_KEY, Authorization: 'Bearer ' + (data.session && data.session.access_token) }, signal: AbortSignal.timeout(3500) });
    const j = await r.json();
    if (Array.isArray(j) && j.length) { ICE_NOW = j; ICE_AT = Date.now(); }
  } catch {}
}

/* histórico em aparelho novo */
async function exportData() {
  const contacts = await all('contacts'), msgs = (await all('msgs')).map(m => { const { out, ...r } = m; return r; });
  const keys = await idb(st('blobs').getAllKeys()), blobs = {};
  for (const k of keys) { const b = await get('blobs', k); if (b) blobs[k] = { t: b.type, d: b64(await b.arrayBuffer()) }; }
  return { v: 6, user: ME.uid, contacts, msgs, blobs, avatar: await get('kv', 'avatar') };
}
async function importData(data) {
  if (data.user !== ME.uid) throw new Error('outra conta');
  for (const [k, b] of Object.entries(data.blobs || {})) await put('blobs', new Blob([ub64(b.d)], { type: b.t }), k);
  for (const m of data.msgs || []) if (!(await get('msgs', m.id))) await put('msgs', m);
  for (const c of data.contacts || []) { const old = await get('contacts', c.id); await put('contacts', old ? { ...c, ...old, last: Math.max(old.last || 0, c.last || 0) } : { ...c, unread: 0 }); }
  if (data.avatar && !(await get('kv', 'avatar'))) await put('kv', data.avatar, 'avatar');
  renderList(); if (CUR) renderMsgs();
}
const myOtherDevices = async () => (await devicesById(ME.uid, true)).filter(d => d.device_id !== K.dev);
async function requestSync() {
  const targets = await myOtherDevices();
  if (!targets.length) { toast('Não há outro aparelho seu conectado ao Bag3r.'); return; }
  await deliver(targets, stampBody({ id: ME.uid, name: ME.username }, { id: crypto.randomUUID(), t: 'syncreq', dev: K.dev, plat: PLATAFORMA }));
  toast('Pedido enviado. Abra o Bag3r no outro aparelho e confirme lá.', 7000);
}
async function offerSync() {
  try {
    if ((await idb(st('msgs').count())) > 0) return;
    if (!(await myOtherDevices()).length) return;
    const d = dialog(`<h3>Trazer suas conversas?</h3><p>Este aparelho está sem conversas. Posso pedir para outro aparelho seu, que esteja com o Bag3r aberto, enviar o histórico pra cá, criptografado.</p><div class="row"><button class="btn sec" data-x>Agora não</button><button class="btn" id="ok">Pedir</button></div>`);
    d.querySelector('#ok').onclick = () => { d.remove(); requestSync().catch(() => toast('Sem conexão com o servidor.')); };
  } catch {}
}
const PLATN = { windows: 'computador Windows', android: 'celular Android', ios: 'iPhone', web: 'navegador' };
async function onSync(b) {
  if (b.t === 'syncreq') {
    if (b.dev === K.dev || Date.now() - (+b.ts || 0) > 10 * 60000) return;
    const d = dialog(`<h3>Enviar suas conversas?</h3><p>Um aparelho seu (${esc(PLATN[b.plat] || 'novo aparelho')}) pediu o histórico de conversas. Só aceite se foi você que pediu.</p><div class="row"><button class="btn sec" data-x>Recusar</button><button class="btn" id="ok">Enviar</button></div>`);
    d.querySelector('#ok').onclick = async () => { d.remove(); toast('Enviando conversas…', 10000); try { await sendSync(b.dev); toast('Conversas enviadas para o outro aparelho.'); } catch (e) { toast('Não consegui enviar as conversas.'); } };
    return;
  }
  const md = b.media || {};
  if (typeof b.sid !== 'string' || !(b.n > 0) || b.n > 60 || !(b.i >= 0 && b.i < b.n)) return;
  const { data, error } = await sb.storage.from('transit').download(md.path);
  if (error) throw Object.assign(new Error('parte'), { retry: !/not.?found|404/i.test(error.message || '') });
  const k = await crypto.subtle.importKey('raw', ub64(md.k), 'AES-GCM', false, ['decrypt']);
  const raw = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: ub64(md.iv) }, k, await data.arrayBuffer()));
  await put('kv', raw, `sync:${b.sid}:${b.i}`);
  for (let i = 0; i < b.n; i++) if (!(await get('kv', `sync:${b.sid}:${i}`))) return;
  const parts = [];
  for (let i = 0; i < b.n; i++) { parts.push(await get('kv', `sync:${b.sid}:${i}`)); await delKey('kv', `sync:${b.sid}:${i}`); }
  try { await importData(JSON.parse(td.decode(await new Blob(parts).arrayBuffer()))); toast('Conversas trazidas do outro aparelho.'); }
  catch { toast('Não consegui ler as conversas recebidas.'); }
}
async function sendSync(dev) {
  const target = (await myOtherDevices()).filter(d => d.device_id === dev);
  if (!target.length) throw new Error('aparelho não encontrado');
  const bytes = te.encode(JSON.stringify(await exportData()));
  const sid = crypto.randomUUID(), PART = 20 * 1024 * 1024, n = Math.max(1, Math.ceil(bytes.length / PART));
  const key = crypto.getRandomValues(new Uint8Array(32)), k = await crypto.subtle.importKey('raw', key, 'AES-GCM', false, ['encrypt']);
  for (let i = 0; i < n; i++) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k, bytes.subarray(i * PART, (i + 1) * PART));
    const { data: md, error } = await sb.from('media').insert({ size_bytes: ct.byteLength }).select('id').single(); if (error) throw error;
    const path = ME.uid + '/' + md.id;
    const up = await sb.storage.from('transit').upload(path, new Blob([ct]), { contentType: 'application/octet-stream' }); if (up.error) throw up.error;
    await deliver(target, stampBody({ id: ME.uid, name: ME.username }, { id: crypto.randomUUID(), t: 'syncpart', sid, i, n, media: { id: md.id, path, k: b64(key), iv: b64(iv) } }), md.id);
  }
}

/* remover alguém do grupo (só quem criou) */
function removeMember(c) {
  const others = (c.members || []).filter(m => m.id !== ME.uid);
  const d = dialog(`<h3>Remover do grupo</h3><div class="menu1">${others.map(m => `<button data-id="${esc(m.id)}" class="perigo">${esc(ALIAS.get(m.id) || m.name)}</button>`).join('') || '<span class="small">Não há outras pessoas no grupo.</span>'}<button data-x>Cancelar</button></div>`);
  d.onclick = e => {
    const id = e.target.dataset.id; if (!id) return; d.remove();
    const x = others.find(m => m.id === id); if (!x) return;
    confirmDlg(`Remover ${x.name} do grupo?`, async () => {
      c.members = c.members.filter(m => m.id !== id);
      try { const t = await devicesById(x.id, true); await deliver(t, stampBody({ id: x.id, name: x.name }, { id: crypto.randomUUID(), t: 'gkick', gid: c.id, gname: c.name })); } catch {}
      await groupChange(c, `${ME.username} removeu ${x.name}`);
    });
  };
}
async function onKick(b, mine) {
  if (mine || typeof b.gid !== 'string') return;
  const c = await get('contacts', b.gid);
  if (!c || !c.group || c.owner !== b.from) return;
  c.left = true; c.members = (c.members || []).filter(m => m.id !== ME.uid); c.gts = Date.now(); await put('contacts', c);
  await addSys(c, `Você foi removido do grupo por ${String(b.name || '').slice(0, 20)}`);
  if (CUR === c.id) headerFor(c);
}

/* busca */
let QT = null;
$('#q').addEventListener('input', () => { clearTimeout(QT); QT = setTimeout(() => $('#q').value.trim() ? doSearch() : renderList(), 200); });
function snip(t, q) { const i = t.toLowerCase().indexOf(q); const a = Math.max(0, i - 30); return (a ? '…' : '') + t.slice(a, i + q.length + 50) + (i + q.length + 50 < t.length ? '…' : ''); }
async function doSearch() {
  const q = $('#q').value.trim().toLowerCase(); if (!q) return renderList();
  const cs = await all('contacts'), byId = new Map(cs.map(c => [c.id, c]));
  const chats = cs.filter(c => (c.name + ' ' + (c.alias || '')).toLowerCase().includes(q));
  const ms = q.length < 2 ? [] : (await all('msgs')).filter(m => !m.deleted && m.text && m.t !== 'sys' && m.text.toLowerCase().includes(q)).sort((a, b) => b.ts - a.ts).slice(0, 60);
  $('#chats').innerHTML = (chats.length ? '<div class="sec">Conversas</div>' + chats.map(ciHtml).join('') : '') +
    (ms.length ? '<div class="sec">Mensagens</div>' + ms.map(m => { const c = byId.get(m.chat) || { id: m.chat, name: '?' }; return `<button class="ci" data-id="${esc(c.id)}" data-m="${esc(m.id)}"><div class="av" style="background:${color(c.id)}">${avInner(c)}</div><div class="t"><b>${esc(c.name)} <span class="small">· ${esc(dayLabel(m.ts))}</span></b><small>${esc(snip(m.text, q))}</small></div></button>`; }).join('') : '') ||
    '<div class="empty">Nada encontrado.</div>';
}

async function afterLogin() {
  beat(); clearInterval(BEAT); BEAT = setInterval(beat, 25000);
  closePushNotes();
  if (!DESKTOP && 'Notification' in window && Notification.permission === 'granted') setupPush(false);
  if (!(ehCrianca() && FAM.status === 'pendente')) { setTimeout(offerSync, 1500); checkRules(); }
  setTimeout(() => enviarRelatorio(false), 4000);
  setTimeout(verificarTermos, 2500);
  if (/[?&]familia/.test(location.search)) { history.replaceState(null, '', location.pathname); if (ehResp()) setTimeout(painelFamilia, 800); }
}
document.addEventListener('visibilitychange', async () => {
  if (document.hidden || !ME) return;
  beat(); closePushNotes();
  if (CUR) { markRead(CUR); loadPresence(await get('contacts', CUR)); }
});

/* ---------- 6.3: figurinhas, GIFs, localização e enquetes ---------- */
const INK = '#1b1b1b';
const FACES = {
  feliz: `<circle cx="78" cy="82" r="8" fill="${INK}"/><circle cx="122" cy="82" r="8" fill="${INK}"/><path d="M72 102 Q100 130 128 102" stroke="${INK}" stroke-width="6" fill="none" stroke-linecap="round"/>`,
  rindo: `<path d="M66 86 Q78 70 90 86M110 86 Q122 70 134 86" stroke="${INK}" stroke-width="6" fill="none" stroke-linecap="round"/><path d="M70 100 Q100 142 130 100 Z" fill="${INK}"/><path d="M84 116 Q100 128 116 116 Q100 134 84 116" fill="#ff7a8a"/><ellipse cx="58" cy="98" rx="6" ry="9" fill="#7fd3ff"/><ellipse cx="142" cy="98" rx="6" ry="9" fill="#7fd3ff"/>`,
  amor: `<path d="M78 92 C66 80 72 68 78 76 C84 68 90 80 78 92Z M122 92 C110 80 116 68 122 76 C128 68 134 80 122 92Z" fill="#e0263b"/><path d="M76 104 Q100 128 124 104" stroke="${INK}" stroke-width="6" fill="none" stroke-linecap="round"/>`,
  sono: `<path d="M68 86 L88 86M112 86 L132 86" stroke="${INK}" stroke-width="6" stroke-linecap="round"/><circle cx="100" cy="112" r="7" stroke="${INK}" stroke-width="5" fill="none"/><text x="146" y="48" font-family="Arial" font-weight="900" font-size="26" fill="${INK}">Zz</text>`,
  piscando: `<circle cx="78" cy="82" r="8" fill="${INK}"/><path d="M112 84 Q122 74 132 84" stroke="${INK}" stroke-width="6" fill="none" stroke-linecap="round"/><path d="M72 102 Q100 130 128 102" stroke="${INK}" stroke-width="6" fill="none" stroke-linecap="round"/><ellipse cx="108" cy="118" rx="8" ry="6" fill="#ff7a8a"/>`,
  triste: `<circle cx="78" cy="84" r="8" fill="${INK}"/><circle cx="122" cy="84" r="8" fill="${INK}"/><path d="M76 120 Q100 100 124 120" stroke="${INK}" stroke-width="6" fill="none" stroke-linecap="round"/><ellipse cx="128" cy="102" rx="5" ry="8" fill="#7fd3ff"/>`,
  surpreso: `<circle cx="78" cy="82" r="13" fill="#fff" stroke="${INK}" stroke-width="4"/><circle cx="122" cy="82" r="13" fill="#fff" stroke="${INK}" stroke-width="4"/><circle cx="78" cy="82" r="6" fill="${INK}"/><circle cx="122" cy="82" r="6" fill="${INK}"/><ellipse cx="100" cy="116" rx="10" ry="13" fill="${INK}"/>`,
  legal: `<rect x="62" y="72" width="32" height="20" rx="7" fill="${INK}"/><rect x="106" y="72" width="32" height="20" rx="7" fill="${INK}"/><path d="M94 78 L106 78" stroke="${INK}" stroke-width="5"/><path d="M80 110 Q104 122 124 104" stroke="${INK}" stroke-width="6" fill="none" stroke-linecap="round"/>`,
  bravo: `<path d="M64 68 L90 80M136 68 L110 80" stroke="${INK}" stroke-width="7" stroke-linecap="round"/><circle cx="80" cy="88" r="7" fill="${INK}"/><circle cx="120" cy="88" r="7" fill="${INK}"/><path d="M78 120 Q100 106 122 120" stroke="${INK}" stroke-width="6" fill="none" stroke-linecap="round"/>`,
  pensando: `<circle cx="74" cy="78" r="7" fill="${INK}"/><circle cx="116" cy="78" r="7" fill="${INK}"/><path d="M84 112 L118 106" stroke="${INK}" stroke-width="6" stroke-linecap="round"/><text x="146" y="52" font-family="Arial" font-weight="900" font-size="34" fill="${INK}">?</text>`,
};
const STK = [
  ['bomdia', '#ffc93c', 'feliz', 'Bom dia!'], ['boanoite', '#7b6be0', 'sono', 'Boa noite'], ['kkk', '#2fbf71', 'rindo', 'kkkkk'], ['valeu', '#1f8fd6', 'piscando', 'Valeu!'],
  ['teamo', '#ff6b9a', 'amor', 'Te amo'], ['saudade', '#9b8be0', 'triste', 'Saudade'], ['oque', '#ff8a3c', 'surpreso', 'O quê?!'], ['fechado', '#0fb39a', 'legal', 'Fechado!'],
  ['affe', '#e0452b', 'bravo', 'Affe'], ['hmm', '#c9a06a', 'pensando', 'Hmm…'], ['parabens', '#ff5aa5', 'rindo', 'Parabéns!'], ['chegando', '#2fbf71', 'piscando', 'Tô chegando'],
  ['sim', '#3ccf7a', 'feliz', 'Sim!'], ['nao', '#e0452b', 'bravo', 'Não'], ['obrigado', '#ffc93c', 'amor', 'Obrigado!'], ['quesono', '#8597a8', 'sono', 'Que sono'],
];
function stickerSvg(id) {
  const s = STK.find(x => x[0] === id) || STK[0];
  return `<svg viewBox="0 0 200 200" role="img" aria-label="${esc(s[3])}"><circle cx="100" cy="92" r="72" fill="${s[1]}" stroke="${INK}" stroke-width="5"/><ellipse cx="74" cy="50" rx="18" ry="9" fill="#fff" opacity=".35"/>${FACES[s[2]]}<rect x="22" y="150" width="156" height="38" rx="19" fill="#fff" stroke="${INK}" stroke-width="4"/><text x="100" y="176" text-anchor="middle" font-family="Nunito,Segoe UI,Arial,sans-serif" font-weight="900" font-size="21" fill="${INK}">${esc(s[3])}</text></svg>`;
}
function cleanPoll(p) {
  if (!p || typeof p.q !== 'string' || !Array.isArray(p.opts)) return null;
  const opts = p.opts.filter(o => typeof o === 'string' && o.trim()).slice(0, 12).map(o => o.slice(0, 100));
  return opts.length < 2 ? null : { q: p.q.slice(0, 200), opts, multi: !!p.multi };
}
function cleanExtra(b) {
  const x = {};
  if (b.t === 'sticker' && typeof b.s === 'string') x.s = b.s.slice(0, 20);
  if (b.t === 'loc' && b.loc && isFinite(b.loc.lat) && isFinite(b.loc.lng) && Math.abs(b.loc.lat) <= 85 && Math.abs(b.loc.lng) <= 180) x.loc = { lat: +b.loc.lat, lng: +b.loc.lng, acc: Math.max(0, Math.round(+b.loc.acc || 0)) };
  if (b.t === 'poll') { x.poll = cleanPoll(b.poll); x.votes = {}; }
  return x;
}

/* menu do clipe */
function attachMenu() {
  if (!CUR) return;
  const d = dialog(`<div class="menu1">${pode('anexos') ? '<button data-a="f">📎 Foto, vídeo ou arquivo</button>' : '<p class="small" style="margin:0 0 6px">Enviar fotos, vídeos e arquivos não foi liberado pelo seu responsável.</p>'}<button data-a="s">💟 Figurinha</button><button data-a="l">📍 Localização</button><button data-a="p">📊 Enquete</button><button data-x>Cancelar</button></div>`);
  d.onclick = async e => {
    const a = e.target.dataset.a; if (!a) return; d.remove();
    if (a === 'f') { $('#fPic').click(); return; }
    const c = await get('contacts', CUR); if (!c) return;
    if (c.blocked || c.left) { toast(c.blocked ? 'Desbloqueie para enviar.' : 'Você não faz mais parte deste grupo.'); return; }
    if (a === 'l' && !pode('localizacao')) { toast('Enviar localização não foi liberado pelo seu responsável.'); return; }
    ({ s: stickerPicker, l: sendLocation, p: pollDialog })[a](c);
  };
}

/* figurinhas */
async function makeSticker(f) {
  try {
    const bmp = await createImageBitmap(f), s = Math.min(bmp.width, bmp.height);
    const cv = document.createElement('canvas'); cv.width = cv.height = 256;
    const x = cv.getContext('2d'); x.beginPath(); x.roundRect ? x.roundRect(8, 8, 240, 240, 40) : x.rect(8, 8, 240, 240); x.clip();
    x.drawImage(bmp, (bmp.width - s) / 2, (bmp.height - s) / 2, s, s, 8, 8, 240, 240);
    return await new Promise(r => cv.toBlob(r, 'image/png'));
  } catch { return null; }
}
async function saveSticker(blob) {
  const list = (await get('kv', 'stickers')) || [], id = crypto.randomUUID();
  await put('blobs', blob, id); list.unshift({ blob: id }); await put('kv', list.slice(0, 60), 'stickers');
}
async function stickerPicker(c) {
  const mine = (await get('kv', 'stickers')) || [];
  const mu = await Promise.all(mine.map(x => blobUrl(x.blob)));
  const d = dialog(`<h3>Figurinhas</h3><div class="stkgrid">${STK.map(s => `<button data-s="${s[0]}" aria-label="${esc(s[3])}">${stickerSvg(s[0])}</button>`).join('')}${mine.map((x, i) => mu[i] ? `<button data-m="${i}" aria-label="Minha figurinha"><img src="${esc(mu[i])}" alt=""></button>` : '').join('')}</div>
    <div class="row" style="justify-content:space-between">${pode('figurinhas') ? '<button type="button" class="btn sec" id="mk">Criar com uma foto</button>' : '<span class="small">Criar figurinhas não foi liberado pelo seu responsável.</span>'}<button class="btn sec" data-x>Fechar</button></div><input type="file" id="stkIn" accept="image/*" hidden>`);
  d.onclick = async e => {
    const b = e.target.closest('[data-s],[data-m]'); if (!b) return; d.remove();
    if (b.dataset.s) sendLocal(c, { t: 'sticker', s: b.dataset.s, reply: takeReply() });
    else { const x = mine[+b.dataset.m], blob = x && await get('blobs', x.blob); if (blob) sendMedia(c, blob, 'sticker', { w: 256, h: 256 }); }
  };
  if (d.querySelector('#mk')) d.querySelector('#mk').onclick = e => { e.stopPropagation(); d.querySelector('#stkIn').click(); };
  d.querySelector('#stkIn').onchange = async e => {
    const f = e.target.files[0]; d.remove(); if (!f) return;
    const blob = await makeSticker(f); if (!blob) { toast('Não consegui usar essa imagem.'); return; }
    await saveSticker(blob); sendMedia(c, blob, 'sticker', { w: 256, h: 256 });
  };
}

/* localização */
function sendLocation(c) {
  if (!pode('localizacao')) { toast('Enviar localização não foi liberado pelo seu responsável.'); return; }
  if (!navigator.geolocation) { toast('Este aparelho não informa a localização.'); return; }
  toast('Pegando sua localização…', 8000);
  navigator.geolocation.getCurrentPosition(p => {
    const loc = { lat: +p.coords.latitude.toFixed(6), lng: +p.coords.longitude.toFixed(6), acc: Math.round(p.coords.accuracy || 0) };
    $('#toast').hidden = true;
    const d = dialog(`<h3>Enviar localização</h3><div id="pv"></div><p class="small">Sua localização atual${loc.acc ? `, com precisão de uns ${loc.acc} m` : ''}. Ela vai criptografada, só para ${esc(dn(c))}.</p><div class="row"><button class="btn sec" data-x>Cancelar</button><button class="btn" id="ok">Enviar</button></div>`);
    d.querySelector('#pv').appendChild(locCard(loc));
    d.querySelector('#ok').onclick = () => { d.remove(); sendLocal(c, { t: 'loc', loc, reply: takeReply() }); };
  }, e => toast(e.code === 1 ? 'Permita o acesso à localização para enviar.' : 'Não consegui pegar a localização. Tente de novo.'), { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 });
}
function locCard(loc) {
  const z = 16, n = 2 ** z, W = 240, H = 150;
  const xf = (loc.lng + 180) / 360 * n, r = loc.lat * Math.PI / 180, yf = (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * n;
  const tx = Math.floor(xf), ty = Math.floor(yf), px = (xf - tx) * 256, py = (yf - ty) * 256;
  const box = document.createElement('div');
  let tiles = '';
  for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++)
    tiles += `<img alt="" loading="lazy" src="https://tile.openstreetmap.org/${z}/${tx + dx}/${ty + dy}.png" style="left:${Math.round(dx * 256 - px + W / 2)}px;top:${Math.round(dy * 256 - py + H / 2)}px">`;
  const maps = `https://www.google.com/maps?q=${loc.lat},${loc.lng}`;
  box.innerHTML = `<a class="map" href="${maps}" target="_blank" rel="noopener">${tiles}<span class="pin">📍</span><span class="att">© OpenStreetMap</span></a><div class="locl"><span>📍 Localização${loc.acc ? ` · ±${loc.acc} m` : ''}</span><a href="${maps}" target="_blank" rel="noopener">Abrir no mapa</a></div>`;
  return box;
}

/* enquetes */
function pollDialog(c) {
  const d = dialog(`<h3>Nova enquete</h3><form><label class="field"><span>Pergunta</span><input class="inp" name="q" maxlength="200" required></label><div id="ops"></div>
    <button type="button" class="btn sec" id="addo" style="margin-bottom:10px">+ Opção</button>
    <label style="display:flex;gap:8px;align-items:center;margin-bottom:10px"><input type="checkbox" name="multi" style="width:20px;height:20px"> Permitir mais de uma resposta</label>
    <div class="erro"></div><div class="row"><button type="button" class="btn sec" data-x>Cancelar</button><button class="btn">Enviar</button></div></form>`);
  const ops = d.querySelector('#ops');
  const add = () => { if (ops.children.length >= 12) return; ops.insertAdjacentHTML('beforeend', `<input class="inp" maxlength="100" placeholder="Opção ${ops.children.length + 1}" style="margin-bottom:8px">`); };
  add(); add(); d.querySelector('#addo').onclick = add;
  d.querySelector('form').onsubmit = e => {
    e.preventDefault(); const q = e.target.q.value.trim(), opts = [...ops.querySelectorAll('input')].map(i => i.value.trim()).filter(Boolean);
    if (!q || opts.length < 2) { d.querySelector('.erro').textContent = 'Escreva a pergunta e pelo menos 2 opções.'; return; }
    d.remove(); sendLocal(c, { t: 'poll', poll: { q, opts, multi: e.target.multi.checked } });
  };
}
function pollCard(m, c) {
  const d = document.createElement('div'); d.className = 'poll';
  const votes = m.votes || {}, lists = Object.values(votes).filter(v => Array.isArray(v) && v.length);
  const counts = m.poll.opts.map((_, i) => lists.filter(v => v.includes(i)).length), total = lists.length, my = votes[ME.uid] || [];
  d.innerHTML = `<b class="pq">📊 ${esc(m.poll.q)}</b><span class="small">${m.poll.multi ? 'Escolha uma ou mais opções' : 'Escolha uma opção'}</span>` +
    m.poll.opts.map((o, i) => { const pct = total ? Math.round(counts[i] / total * 100) : 0; return `<button class="po${my.includes(i) ? ' sel' : ''}" data-i="${i}"><span class="pb" style="width:${pct}%"></span><span class="pt">${my.includes(i) ? '✔ ' : ''}${esc(o)}</span><span class="pn">${counts[i]}</span></button>`; }).join('') +
    `<button class="pv">${total} ${total === 1 ? 'voto' : 'votos'}${total ? ' · ver quem votou' : ''}</button>`;
  d.onclick = e => {
    const b = e.target.closest('.po'); if (b) { e.stopPropagation(); castVote(m, c, +b.dataset.i); return; }
    if (e.target.closest('.pv') && total) { e.stopPropagation(); showVotes(m, c); }
  };
  return d;
}
let VOTING = 0;
async function castVote(m, c, i) {
  if (c.blocked || c.left || Date.now() - VOTING < 400) return;
  VOTING = Date.now();
  const ts = Date.now(); let sel = null;
  // lê o voto gravado agora (não o da tela), para não apagar o voto de outra pessoa que acabou de chegar
  const fresh = await patchMsg(m.id, x => {
    if (!x.poll) return false;
    const cur = (x.votes && x.votes[ME.uid]) || [];
    sel = x.poll.multi ? (cur.includes(i) ? cur.filter(v => v !== i) : [...cur, i].sort((a, b) => a - b)) : (cur.includes(i) ? [] : [i]);
    x.votes = { ...(x.votes || {}), [ME.uid]: sel }; x.vts = { ...(x.vts || {}), [ME.uid]: ts };
  });
  if (!fresh) return;
  renderMsgs();
  try { await sendBody(c, { id: crypto.randomUUID(), t: 'vote', ref: m.id, sel, vts: ts }); } catch (e) { toast(e.message); }
}
async function onVote(b) {
  if (typeof b.ref !== 'string' || !Array.isArray(b.sel)) return;
  const ts = +b.vts || +b.ts || Date.now();
  const m = await patchMsg(b.ref, x => {
    if (x.t !== 'poll' || !x.poll) return false;
    if ((x.vts && x.vts[b.from] || 0) > ts) return false; // voto antigo chegando atrasado
    const sel = [...new Set(b.sel.filter(i => Number.isInteger(i) && i >= 0 && i < x.poll.opts.length))].slice(0, x.poll.multi ? 12 : 1);
    x.votes = { ...(x.votes || {}), [b.from]: sel }; x.vts = { ...(x.vts || {}), [b.from]: ts };
  });
  if (m && CUR === m.chat) renderSoon();
}
function showVotes(m, c) {
  const names = new Map((c.members || []).map(x => [x.id, ALIAS.get(x.id) || x.name])); names.set(c.id, dn(c)); names.set(ME.uid, 'Você');
  const votes = m.votes || {};
  dialog(`<h3>${esc(m.poll.q)}</h3>${m.poll.opts.map((o, i) => { const who = Object.entries(votes).filter(([, v]) => Array.isArray(v) && v.includes(i)).map(([u]) => names.get(u) || '?'); return `<p style="margin:8px 0 2px"><b>${esc(o)}</b> <span class="small">(${who.length})</span></p><p class="small" style="margin:0">${who.length ? who.map(esc).join(', ') : 'ninguém'}</p>`; }).join('')}<div class="row"><button class="btn" data-x>Fechar</button></div>`);
}

/* ---------- 6.4: nomes, apelidos e regras ---------- */
const NOME_RE = /^[A-Za-zÀ-ÖØ-öø-ÿ][A-Za-zÀ-ÖØ-öø-ÿ0-9 .'-]{1,24}$/;
const normNome = u => String(u || '').trim().replace(/\s+/g, ' ');
const REGRAS = [
  ['Use seu nome real', 'Só o primeiro nome, sem sobrenome. Ex.: "Jó".'],
  ['Sobrenome só se precisar', 'Se já existir alguém com o seu nome, aí sim acrescente o sobrenome. Ex.: "Jó Silva".'],
  ['Respeito sempre', 'Nada de ofensas, ameaças ou conteúdo que constranja alguém.'],
  ['Convite é pessoal', 'Cada código vale para uma pessoa. Não repasse para quem você não conhece.'],
  ['Seus responsáveis cuidam de você', 'Eles aprovam seus amigos, veem com quem você fala, definem horários e o que fica liberado (como a câmera nas chamadas e criar figurinhas). Eles não leem suas mensagens; você pode mostrar uma conversa para eles quando quiser.'],
  ['Nada de print nas chamadas', 'Não tire print nem grave as videochamadas. A imagem dos seus amigos é deles. Toda videochamada mostra o seu nome e a hora na tela, e os responsáveis são avisados quando uma videochamada começa.'],
  ['Viu algo ruim? Denuncie', 'Segure o dedo na mensagem e toque em “Denunciar e esconder”. Ela some da tela e os responsáveis são avisados. Ninguém pode pedir segredo para você aqui.'],
  ['Filtro de palavras', 'O Bag3r barra mensagens com ofensas antes de enviar e esconde as que chegam assim. Se acontecer várias vezes, ou se for algo sério, seus responsáveis são avisados (sem ver a mensagem).'],
  ['Mensagens não são apagadas', 'No Bag3r ninguém apaga nem muda mensagens, nem as crianças nem os responsáveis: pense antes de enviar.'],
];
const regrasHtml = () => `<ol class="regras">${REGRAS.map(([t, d]) => `<li><b>${esc(t)}</b><span>${esc(d)}</span></li>`).join('')}</ol>`;
async function showRules(primeira) {
  const d = dialog(`<h3>Regras do Bag3r</h3>${regrasHtml()}<div class="row"><button class="btn" id="ok">${primeira ? 'Li e concordo' : 'Fechar'}</button></div>`);
  d.querySelector('#ok').onclick = async () => { d.remove(); if (primeira) await put('kv', { em: Date.now() }, 'regras'); };
}
async function checkRules() { if (!(await get('kv', 'regras'))) showRules(true); }

function aliasDialog(c) {
  const d = dialog(`<h3>Salvar como</h3><p class="small" style="margin-top:-6px">Só você vê esse nome. No Bag3r, a pessoa se chama <b>${esc(c.name)}</b>.</p>
    <form><input class="inp" name="a" maxlength="40" placeholder="Ex.: ${esc(c.name)} pedreiro" value="${esc(c.alias || '')}"><div class="row"><button type="button" class="btn sec" data-x>Cancelar</button><button class="btn">Salvar</button></div></form>`);
  d.querySelector('form').onsubmit = async e => {
    e.preventDefault(); const v = e.target.a.value.trim().slice(0, 40);
    const x = await get('contacts', c.id); if (!x) return;
    if (v && v !== x.name) x.alias = v; else delete x.alias;
    await put('contacts', x); d.remove(); toast(v ? `Salvo como ${v}.` : 'Apelido removido.');
    renderList(); if (CUR === x.id) { headerFor(x); renderMsgs(); }
  };
}

async function callRename(body) {
  const { data } = await sb.auth.getSession();
  const r = await fetch(SB_URL + '/functions/v1/renomear', { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: SB_KEY, Authorization: 'Bearer ' + (data.session && data.session.access_token) }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.ok) throw new Error({ nome_invalido: ERR.nome_invalido, nome_em_uso: ERR.nome_em_uso, nao_encontrado: 'Não encontrei ninguém com esse nome.', apenas_admin: 'Só o administrador pode fazer isso.', apenas_responsavel: 'Só o responsável dessa criança pode fazer isso.' }[j.erro] || 'Não consegui trocar o nome.');
  return j;
}
function renameDialog(adm) {
  const d = dialog(`<h3>${adm ? 'Mudar o nome de alguém' : 'Mudar meu nome'}</h3>
    <p class="small" style="margin-top:-6px">${adm ? 'A pessoa passa a entrar no Bag3r com o nome novo. Avise a ela.' : 'Você passa a entrar no Bag3r com o nome novo. Lembre: nome real, sem sobrenome (só se já existir alguém com o mesmo nome).'}</p>
    <form>${adm ? '<label class="field"><span>Nome atual da pessoa</span><input class="inp" name="atual" required autocomplete="off"></label>' : ''}
    <label class="field"><span>Nome novo</span><input class="inp" name="novo" required maxlength="25" autocomplete="off" value="${adm ? '' : esc(ME.username)}"></label>
    <div class="erro"></div><div class="row"><button type="button" class="btn sec" data-x>Cancelar</button><button class="btn">Salvar</button></div></form>`);
  d.querySelector('form').onsubmit = async e => {
    e.preventDefault(); const er = d.querySelector('.erro'), novo = normNome(e.target.novo.value);
    if (!NOME_RE.test(novo)) { er.textContent = ERR.nome_invalido; return; }
    try {
      if (!adm) {
        await callRename({ novo });
        await applyMyName(novo); d.remove();
        dialog(`<h3>Nome trocado</h3><p>Agora você é <b>${esc(novo)}</b>. Da próxima vez, entre com esse nome.</p><div class="row"><button class="btn" data-x>Ok</button></div>`);
      } else {
        const atual = normNome(e.target.atual.value);
        const j = await callRename({ atual, novo });
        try { await deliver(await devicesById(j.uid, true), stampBody({ id: j.uid, name: '' }, { id: crypto.randomUUID(), t: 'adminrename', newName: novo })); } catch {}
        const c = await get('contacts', j.uid); if (c) { c.name = novo; await put('contacts', c); renderList(); }
        d.remove();
        dialog(`<h3>Nome trocado</h3><p><b>${esc(atual)}</b> agora é <b>${esc(novo)}</b>. Avise a pessoa: o login dela passa a ser com o nome <b>${esc(novo)}</b> (a senha continua a mesma).</p><div class="row"><button class="btn" data-x>Ok</button></div>`);
      }
    } catch (x) { er.textContent = x.message; }
  };
}
async function applyMyName(novo) {
  ME.username = novo; await put('kv', { username: novo }, 'me');
  DEVID.delete(ME.uid);
  await broadcastRename(novo);
}
async function broadcastRename(novo) {
  const uids = new Set();
  for (const c of await all('contacts')) { if (c.group) (c.members || []).forEach(m => uids.add(m.id)); else uids.add(c.id); }
  uids.delete(ME.uid);
  for (const uid of uids) {
    try { await deliver(await devicesById(uid), stampBody({ id: uid, name: '' }, { id: crypto.randomUUID(), t: 'rename', newName: novo })); } catch {}
  }
  try { await deliver(await myOtherDevices(), stampBody({ id: ME.uid, name: ME.username }, { id: crypto.randomUUID(), t: 'rename', newName: novo })); } catch {}
}
async function onRename(b, mine) {
  const novo = normNome(b.newName).slice(0, 25); if (!NOME_RE.test(novo)) return;
  if (mine) { ME.username = novo; await put('kv', { username: novo }, 'me'); return; }
  for (const c of await all('contacts')) {
    if (!c.group && c.id === b.from && c.name !== novo) {
      const antes = c.alias || c.name; c.name = novo; await put('contacts', c);
      await addSys(c, `${antes} agora se chama ${novo}`, b.ts);
    } else if (c.group && (c.members || []).some(m => m.id === b.from)) {
      c.members = c.members.map(m => m.id === b.from ? { ...m, name: novo } : m); await put('contacts', c);
    }
  }
  renderList(); if (CUR) { const c = await get('contacts', CUR); if (c) headerFor(c); renderMsgs(); }
}
async function onAdminRename(b) {
  const novo = normNome(b.newName).slice(0, 25); if (!NOME_RE.test(novo)) return;
  try {
    const { data: email } = await sb.rpc('bag3r_email', { p_username: novo });
    const { data } = await sb.auth.getUser();
    if (!data || !data.user || !email || data.user.email !== email) return; // só aceita se o servidor confirma
  } catch { return; }
  await applyMyName(novo);
  dialog(`<h3>Seu nome mudou</h3><p>O administrador mudou seu nome no Bag3r para <b>${esc(novo)}</b>. Da próxima vez, entre com esse nome (a senha continua a mesma).</p><div class="row"><button class="btn" data-x>Ok</button></div>`);
}

/* ---------- convites (administrador) ---------- */
const ALFA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const genCode = () => { const r = crypto.getRandomValues(new Uint8Array(8)); const p = [...r].map(x => ALFA[x % ALFA.length]).join(''); return `BAG3R-${p.slice(0, 4)}-${p.slice(4)}`; };
async function inviteStats() {
  const { data } = await sb.from('invites').select('used_by,expires_at');
  const now = Date.now(), rows = data || [];
  return { total: rows.length, usados: rows.filter(r => r.used_by).length, validos: rows.filter(r => !r.used_by && Date.parse(r.expires_at) > now).length };
}
async function importCodes(codes, dias) {
  const { data, error } = await sb.rpc('importar_convites', { codigos: codes, dias });
  if (error) throw new Error('Não consegui importar os convites.'); return data;
}
async function invites() {
  const s = await inviteStats();
  const d = dialog(`<h3>Convites</h3><div class="stat"><div><b>${s.validos}</b><span class="small">disponíveis</span></div><div><b>${s.usados}</b><span class="small">usados</span></div><div><b>${s.total}</b><span class="small">no total</span></div></div>
   <form id="fGen"><div style="display:flex;gap:8px"><label class="field" style="flex:1"><span>Quantos</span><input class="inp" name="n" type="number" min="1" max="200" value="10"></label><label class="field" style="flex:1"><span>Validade (dias)</span><input class="inp" name="d" type="number" min="1" max="365" value="50"></label></div>
   <button class="btn roxo" style="width:100%">Gerar convites</button></form>
   <details style="margin-top:14px"><summary class="small" style="cursor:pointer">Importar códigos que já tenho</summary>
   <label class="field" style="margin-top:10px"><span>Um código por linha</span><textarea class="inp" id="paste"></textarea></label><button class="btn sec" id="bImp">Importar</button></details>
   <div id="out"></div><div class="row"><button class="btn sec" data-x>Fechar</button></div>`);
  d.querySelector('#fGen').onsubmit = async e => {
    e.preventDefault(); const n = Math.min(200, Math.max(1, e.target.n.value | 0)), dias = Math.min(365, Math.max(1, e.target.d.value | 0));
    const codes = Array.from({ length: n }, genCode);
    try { await importCodes(codes, dias); showCodes(d.querySelector('#out'), codes, dias); } catch (er) { toast(er.message); }
  };
  d.querySelector('#bImp').onclick = async () => {
    const codes = d.querySelector('#paste').value.split(/\s+/).map(x => x.trim()).filter(Boolean);
    if (!codes.length) return;
    try { const k = await importCodes(codes, 50); toast(`${k} convites importados (validade 50 dias).`); d.remove(); invites(); } catch (er) { toast(er.message); }
  };
}
function showCodes(box, codes, dias) {
  box.innerHTML = `<p class="small" style="margin-top:14px">${codes.length} convites novos, válidos por ${dias} dias. Guarde esta lista: os códigos não ficam visíveis depois.</p><div class="codes">${codes.map(esc).join('\n')}</div><div class="row"><button class="btn sec" id="cp">Copiar</button><button class="btn sec" id="pr">Imprimir / PDF</button></div>`;
  box.querySelector('#cp').onclick = async () => { try { await navigator.clipboard.writeText(codes.join('\n')); toast('Copiado.'); } catch { toast('Não consegui copiar.'); } };
  box.querySelector('#pr').onclick = () => printCodes(codes, dias);
}
function printCodes(codes, dias) {
  const w = window.open('', '_blank', 'width=800,height=900'); if (!w) return;
  const ate = new Date(Date.now() + dias * 864e5).toLocaleDateString('pt-BR');
  w.document.write(`<!DOCTYPE html><title>Convites Bag3r</title><style>body{font:14px Segoe UI,sans-serif;margin:24px}h1{font-size:20px}.g{display:grid;grid-template-columns:repeat(2,1fr);gap:10px}.c{border:1px dashed #999;border-radius:10px;padding:12px}.c b{font:18px Consolas,monospace;display:block;margin:4px 0}.c small{color:#555}</style><h1>Convites do Bag3r</h1><div class="g">${codes.map(c => `<div class="c"><small>Seu convite para o Bag3r</small><b>${esc(c)}</b><small>Válido até ${ate}. Use em “Criar conta”.</small></div>`).join('')}</div>`);
  w.document.close(); w.focus(); setTimeout(() => w.print(), 300);
}
async function checkLocalInvites() {
  try {
    const r = await local('/local/convites'); if (!r.ok) return;
    const codes = (await r.text()).split(/\s+/).map(x => x.trim()).filter(Boolean); if (!codes.length) return;
    const d = dialog(`<h3>Convites encontrados</h3><p>Achei <b>${codes.length}</b> códigos de convite no arquivo <b>convites-importar.txt</b>. Quer ativá-los no servidor com validade de 50 dias?</p><div class="row"><button class="btn sec" data-x>Agora não</button><button class="btn roxo" id="ok">Importar</button></div>`);
    d.querySelector('#ok').onclick = async () => {
      try { const k = await importCodes(codes, 50); await local('/local/convites/feito', { method: 'POST' }); d.remove(); toast(`${k} convites ativados.`); showCodesDialog(codes); } catch (er) { toast(er.message); }
    };
  } catch {}
}
function showCodesDialog(codes) { const d = dialog(`<h3>Convites ativos</h3><div id="out"></div><div class="row"><button class="btn" data-x>Fechar</button></div>`); showCodes(d.querySelector('#out'), codes, 50); }

/* ---------- backup cifrado ---------- */
async function passKey(pass, salt, use) {
  const base = await crypto.subtle.importKey('raw', te.encode(pass), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 310000, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, [use]);
}
function backupDialog() {
  const d = dialog(`<h3>Backup cifrado</h3><p class="small">Gera um arquivo com suas conversas, protegido por uma senha. Você pode guardá-lo no OneDrive ou no Google Drive. Sem essa senha ninguém abre, nem você.</p>
   <form><label class="field"><span>Senha do backup</span><div class="pw"><input class="inp" name="p" type="password" minlength="8" required><button type="button" class="eye" aria-label="Ver senha">👁</button></div></label><div class="row"><button type="button" class="btn sec" data-x>Cancelar</button><button class="btn">Gerar arquivo</button></div></form>`);
  d.querySelector('form').onsubmit = async e => {
    e.preventDefault(); const btn = e.target.querySelector('.btn:not(.sec)'); btn.disabled = true; btn.textContent = 'Gerando…';
    try {
      const contacts = await all('contacts'), msgs = await all('msgs'), keys = await idb(st('blobs').getAllKeys()), blobs = {};
      for (const k of keys) { const b = await get('blobs', k); blobs[k] = { t: b.type, d: b64(await b.arrayBuffer()) }; }
      const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
      const c = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await passKey(e.target.p.value, salt, 'encrypt'), te.encode(JSON.stringify({ v: 6, user: ME.uid, contacts, msgs: msgs.map(m => { const { out, ...r } = m; return r; }), blobs })));
      const file = new Blob([JSON.stringify({ bag3r: 'backup', v: 6, s: b64(salt), i: b64(iv), c: b64(c) })], { type: 'application/octet-stream' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = `bag3r-backup-${new Date().toLocaleDateString('sv')}.bag3r`; a.click();
      d.remove(); toast('Backup gerado. Guarde o arquivo e a senha.');
    } catch { toast('Não consegui gerar o backup.'); btn.disabled = false; btn.textContent = 'Gerar arquivo'; }
  };
}
function restoreDialog() {
  const d = dialog(`<h3>Restaurar backup</h3><form><label class="field"><span>Arquivo .bag3r</span><input class="inp" name="f" type="file" accept=".bag3r" required style="padding-top:10px"></label><label class="field"><span>Senha do backup</span><div class="pw"><input class="inp" name="p" type="password" required><button type="button" class="eye" aria-label="Ver senha">👁</button></div></label><div class="erro"></div><div class="row"><button type="button" class="btn sec" data-x>Cancelar</button><button class="btn">Restaurar</button></div></form>`);
  d.querySelector('form').onsubmit = async e => {
    e.preventDefault(); const er = d.querySelector('.erro');
    try {
      const j = JSON.parse(await e.target.f.files[0].text());
      let data;
      try { data = JSON.parse(td.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: ub64(j.i) }, await passKey(e.target.p.value, ub64(j.s), 'decrypt'), ub64(j.c)))); }
      catch { er.textContent = 'Senha errada ou arquivo danificado.'; return; }
      if (data.user !== ME.uid) { er.textContent = 'Esse backup é de outra conta.'; return; }
      for (const [k, b] of Object.entries(data.blobs || {})) await put('blobs', new Blob([ub64(b.d)], { type: b.t }), k);
      for (const m of data.msgs || []) if (!(await get('msgs', m.id))) await put('msgs', m);
      for (const c of data.contacts || []) { const old = await get('contacts', c.id); await put('contacts', old ? { ...c, last: Math.max(old.last || 0, c.last || 0) } : c); }
      d.remove(); toast('Backup restaurado.'); renderList(); if (CUR) renderMsgs();
    } catch { er.textContent = 'Não consegui ler esse arquivo.'; }
  };
}

/* ---------- 7.0: família (controle parental) ----------
   O servidor decide quem pode falar com quem; aqui só mostramos o estado
   e damos aos responsáveis as ferramentas. Nada aqui lê mensagens: o que o
   responsável vê da conversa só chega se a criança escolher mostrar. */
let FAM = null;            // resposta de bag3r_estado
let FAM_AT = 0;
const ehCrianca = () => !!FAM && FAM.papel === 'crianca';
const ehResp = () => !!FAM && FAM.papel === 'responsavel';
const respIds = () => new Set(((FAM && FAM.responsaveis) || []).map(r => r.id));
const filhoIds = () => new Set(((FAM && FAM.filhos) || []).map(r => r.id));
const DIAS = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'];
const DIAS_NOME = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const FERR = {
  apenas_responsavel: 'Só um responsável pode fazer isso.', apenas_admin: 'Só o responsável administrador pode fazer isso.',
  nao_e_seu_filho: 'Essa criança não está ligada a você.', codigo_invalido: 'Código vencido ou travado. Peça para a criança gerar outro.',
  convites_demais: 'Você já tem 10 convites sem usar. Espere usarem ou vencerem.', ultimo_responsavel: 'Você é o único responsável dessa criança.', escolha_filho: 'Marque pelo menos um filho.',
  conta_nao_ativa: 'A conta ainda não foi liberada por um responsável.', regras_invalidas: 'Horários inválidos.',
  versao_antiga: 'O app está desatualizado. Feche e abra de novo.', tente_mais_tarde: 'Muitos pedidos agora. Tente daqui a pouco.',
  ja_tem_responsavel: 'Essa criança já tem responsável. Peça para ele te convidar em Família → Convidar o outro responsável.',
  pedidos_demais: 'Muitos pedidos de amizade hoje. Tente de novo amanhã.', denuncias_demais: 'Muitas denúncias em pouco tempo. Fale direto com um responsável.',
};
const ferr = e => { const m = String((e && e.message) || e || ''); const k = Object.keys(FERR).find(x => m.includes(x)); return k ? FERR[k] : 'Sem conexão com o servidor.'; };
async function rpc(n, a) { const { data, error } = await sb.rpc(n, a); if (error) throw error; return data; }

// Hora e dia da semana em Brasília (os horários valem nesse fuso, igual ao servidor).
function agoraSP(d = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Sao_Paulo', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(d).map(x => [x.type, x.value]));
  return { dow: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday), min: (+p.hour) * 60 + (+p.minute) };
}
const minDe = s => { const [h, m] = String(s || '').split(':').map(Number); return h * 60 + (m || 0); };
function bloqueadoEm(regras, d = new Date()) {
  const { dow, min } = agoraSP(d), ontem = (dow + 6) % 7;
  return (regras || []).some(r => {
    const i = minDe(r.i), f = minDe(r.f), ds = r.d || [];
    if (isNaN(i) || isNaN(f)) return false;
    if (i < f) return ds.includes(dow) && min >= i && min < f;
    return (ds.includes(dow) && min >= i) || (ds.includes(ontem) && min < f);
  });
}
function liberaEm(regras) {
  const t = Date.now();
  for (let k = 1; k <= 7 * 24 * 60; k++) { const d = new Date(t + k * 60000); if (!bloqueadoEm(regras, d)) return d; }
  return null;
}
const regraTxt = r => {
  const ds = (r.d || []).slice().sort();
  const dias = ds.length === 7 ? 'todos os dias' : ds.join() === '1,2,3,4,5' ? 'de segunda a sexta' : ds.join() === '0,6' ? 'fim de semana' : ds.map(x => DIAS_NOME[x]).join(', ');
  return `${dias}, das ${r.i} às ${r.f}`;
};
// permissões que o responsável liga/desliga (sem escolha: liberado)
const pode = k => !ehCrianca() || !FAM || !FAM.permissoes || FAM.permissoes[k] !== false;
const travado = () => ehCrianca() && FAM.status === 'ativo' && bloqueadoEm(FAM.horarios);

async function carregarFamilia(force) {
  if (!force && FAM && Date.now() - FAM_AT < 60000) return FAM;
  try { FAM = await rpc('bag3r_estado'); FAM_AT = Date.now(); }
  catch (e) { console.warn('estado da família indisponível', e); return FAM; }
  if (!FAM) return null;
  ME.papel = FAM.papel; ME.admin = !!FAM.admin;
  // garante as conversas com responsáveis / filhos
  for (const p of [...(FAM.responsaveis || []).map(x => ({ ...x, resp: true })), ...(FAM.filhos || []).map(x => ({ ...x, filho: true }))]) {
    const c = await get('contacts', p.id);
    if (!c) await put('contacts', { id: p.id, name: String(p.nome || '').slice(0, 25), unread: 0, last: Date.now(), preview: p.resp ? 'Seu responsável no Bag3r' : 'Seu filho no Bag3r', resp: !!p.resp, filho: !!p.filho });
    else if (c.resp !== !!p.resp || c.filho !== !!p.filho || (p.resp && ehCrianca() && c.blocked)) { c.resp = !!p.resp; c.filho = !!p.filho; if (p.resp && ehCrianca()) c.blocked = false; await put('contacts', c); }
  }
  renderList();
  aplicarFamilia();
  if (FAM.alertas > 0 && !ALERTA_ABRINDO && !$('#dAlertas')) { ALERTA_ABRINDO = true; alertasDialog().finally(() => { ALERTA_ABRINDO = false; }); }
  return FAM;
}

// Mostra/oculta as telas de espera, de horário e o aviso de conta pausada.
function aplicarFamilia() {
  $('#espera').hidden = !(ehCrianca() && FAM.status === 'pendente');
  if (!$('#espera').hidden) telaEspera();
  $('#pausa').hidden = !(ehCrianca() && FAM.status === 'suspenso');
  if (!pode('camera')) $('#bVideo').hidden = true;
  const trava = travado();
  if (trava && !(CUR && respIds().has(CUR))) mostrarTrava(); else $('#trava').hidden = true;
}
function mostrarTrava() {
  const ate = liberaEm(FAM.horarios);
  const amanha = new Date(); amanha.setDate(amanha.getDate() + 1);
  const dia = !ate ? '' : ate.toDateString() === new Date().toDateString() ? 'hoje' : ate.toDateString() === amanha.toDateString() ? 'amanhã' : DIAS_NOME[ate.getDay()];
  $('#travaAte').textContent = ate ? `O Bag3r volta ${dia} às ${hhmm(+ate)}.` : 'Seus responsáveis pausaram o Bag3r por enquanto.';
  $('#travaResp').hidden = !(FAM.responsaveis || []).length;
  $('#trava').hidden = false;
}
function telaEspera() {
  const temResp = (FAM.responsaveis || []).length > 0;
  $('#esperaAviso').hidden = temResp;
  $('#esperaTit').textContent = temResp ? 'Aguardando responsável' : 'Peça para seu responsável';
  $('#esperaTxt').innerHTML = temResp
    ? `Sua conta foi criada. Agora ${esc(FAM.responsaveis.map(r => r.nome).join(' ou '))} precisa abrir o Bag3r e aprovar você em <b>Ajustes → Família</b>.` : '';
  $('#esperaTxt').hidden = !temResp;
  $('#esperaCod').hidden = temResp;
}
const AVISO_RESP = `Esse é um app de conversa criado pelo Lucas Kahn para se comunicar com seus amigos em segurança. Cada criança precisa ser autorizada pelo seu responsável.

Se você quiser saber mais e autorizar seu filho a acessar o aplicativo, me mande uma mensagem.

Pedro Kahn (pai do Lucas)
Meu contato está no grupo de WhatsApp da turma.

Como funciona:
- É um grupo fechado, só para crianças conhecidas e autorizadas pelos seus responsáveis.
- Todo pedido de amizade e todo grupo precisam ser autorizados pelo responsável.
- O responsável tem a conta Família: define os horários de uso, remove amizades, suspende a conta e muda a senha se quiser.
- A criança tem o botão "Mostrar pro meu responsável" para mostrar qualquer conversa.
- As mensagens são privadas e cifradas.

Bag3r: https://elpeposo1983.github.io/BAG3R/`;
$('#esperaCompart').onclick = async () => {
  try { if (navigator.share) { await navigator.share({ title: 'Bag3r', text: AVISO_RESP }); return; } } catch (e) { if (e && e.name === 'AbortError') return; }
  try { await navigator.clipboard.writeText(AVISO_RESP); toast('Mensagem copiada. Cole no WhatsApp do seu responsável.', 4000); } catch { toast('Não consegui copiar. Mostre a tela para seu responsável.'); }
};
$('#esperaGerar').onclick = async () => {
  try {
    const c = await rpc('bag3r_gerar_vinculo');
    $('#esperaBox').hidden = false;
    $('#esperaBox').innerHTML = `<p class="small" style="margin:0 0 6px">Seu responsável abre o Bag3r, vai em <b>Ajustes → Família → Vincular filho</b> e digita:</p>
      <div class="codes" style="text-align:center;font-size:15px">Nome: <b>${esc(ME.username)}</b>\nCódigo: <b style="font-size:24px;letter-spacing:3px">${esc(c)}</b></div><p class="small">O código vale por 30 minutos.</p>`;
  } catch (e) { toast(ferr(e)); }
};
$('#esperaAtualizar').onclick = async () => { await carregarFamilia(true); if (FAM && FAM.status !== 'pendente') toast('Sua conta foi liberada!'); else toast('Ainda aguardando o responsável.'); };
$('#esperaSair').onclick = () => logout();
$('#travaResp').onclick = async () => { const r = (FAM.responsaveis || [])[0]; if (!r) return; $('#trava').hidden = true; await openChat(r.id); };
setInterval(() => { if (ME && FAM) { if (Date.now() - FAM_AT > 5 * 60000) carregarFamilia(true); else aplicarFamilia(); } }, 30000);

// Mensagem amigável quando o servidor recusa um envio.
function motivoRecusa(chat) {
  if (ehCrianca() && FAM.status === 'pendente') return 'Sua conta ainda não foi liberada por um responsável.';
  if (ehCrianca() && FAM.status === 'suspenso') return 'Sua conta está pausada pelo responsável.';
  if (travado()) return 'Fora do horário de uso. Você ainda pode falar com seu responsável.';
  return chat && chat.group ? 'Só dá para mandar para amigos aprovados.' : 'Vocês ainda não são amigos aprovados no Bag3r.';
}

/* ----- criança: amigos ----- */
async function pedirAmizade(nome, er) {
  try {
    const r = await rpc('bag3r_pedir_amizade', { p_nome: nome });
    const t = { pedido: `Pedido enviado! Seu responsável e o responsável de ${nome} precisam aprovar.`, ja_pedido: 'Esse pedido já existe. Falta a aprovação dos responsáveis.', ja_amigos: 'Vocês já são amigos.', nao_encontrado: 'Não encontrei nenhuma criança com esse nome no Bag3r.' }[r] || 'Pronto.';
    if (r === 'nao_encontrado') { if (er) er.textContent = t; return false; }
    toast(t, 4500); carregarFamilia(true); return true;
  } catch (e) { if (er) er.textContent = ferr(e); else toast(ferr(e)); return false; }
}
async function meusAmigos() {
  await carregarFamilia(true);
  const am = (FAM && FAM.amigos) || [];
  const d = dialog(`<h3>Meus amigos</h3>
    <p class="small" style="margin-top:-4px">Para conversar com alguém, peça amizade. Seu responsável e o responsável da outra criança aprovam. Eles <b>não</b> leem suas mensagens.</p>
    <div class="mlist">${am.length ? am.map(a => `<label style="justify-content:space-between"><span>${esc(a.nome)}<br><span class="small">${a.ativa ? 'Amizade aprovada' : 'Aguardando os responsáveis'}</span></span><button class="btn sec" data-des="${esc(a.id)}" data-n="${esc(a.nome)}" style="min-height:34px">${a.ativa ? 'Desfazer' : 'Cancelar'}</button></label>`).join('') : '<span class="small">Você ainda não tem amigos no Bag3r.</span>'}</div>
    <form><label class="field"><span>Pedir amizade (nome da pessoa no Bag3r)</span><input class="inp" name="u" autocomplete="off" placeholder="Ex.: Jó"></label><div class="erro"></div>
    <div class="row"><button type="button" class="btn sec" data-x>Fechar</button><button class="btn">Pedir amizade</button></div></form>`);
  d.querySelectorAll('[data-des]').forEach(b => b.onclick = e => { e.preventDefault(); confirmDlg(`Desfazer a amizade com ${b.dataset.n}?`, async () => { try { await rpc('bag3r_desfazer_amizade', { p_outro: b.dataset.des }); d.remove(); meusAmigos(); } catch (er) { toast(ferr(er)); } }); });
  d.querySelector('form').onsubmit = async e => { e.preventDefault(); const u = normNome(e.target.u.value); if (!u) return; if (await pedirAmizade(u, e.target.querySelector('.erro'))) { d.remove(); meusAmigos(); } };
}

/* ----- criança: mostrar pro responsável ----- */
function linhaMsg(m, c) {
  const quem = m.mine ? ME.username : (m.fromName || dn(c));
  const quando = new Date(m.ts).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  return `[${quando}] ${quem}: ${m.deleted ? '(mensagem apagada)' : preview({ ...m, mine: false }, c, true)}`;
}
async function mostrarProResp(c, msgs) {
  const rs = FAM && FAM.responsaveis || [];
  if (!rs.length) { toast('Você ainda não tem um responsável ligado à sua conta.'); return; }
  const corpo = msgs.map(m => linhaMsg(m, c)).join('\n');
  const texto = `📣 Quero te mostrar ${msgs.length === 1 ? 'uma mensagem' : 'uma conversa'} ${c.group ? 'do grupo' : 'com'} "${dn(c)}":\n\n${corpo}`.slice(0, 7900);
  confirmDlg(`Mandar ${msgs.length === 1 ? 'esta mensagem' : `as últimas ${msgs.length} mensagens desta conversa`} para ${rs.map(r => r.nome).join(' e ')}? Só você decide o que mostrar.`, async () => {
    for (const r of rs) { const rc = await get('contacts', r.id); if (rc) await sendLocal(rc, { t: 'msg', text: texto }); }
    // avisa os responsáveis de todas as crianças da conversa (sem conteúdo e sem dizer quem apertou)
    const ids = c.group ? (c.members || []).map(x => x.id).filter(x => x !== ME.uid) : [c.id];
    try { await rpc('bag3r_alerta_mostrar', { p_participantes: ids }); } catch (e) { console.warn('alerta', e); }
    toast('Enviado para seu responsável.');
  });
}
async function mostrarConversa(c) {
  const ms = (await byChat(c.id)).filter(m => ['msg', 'img', 'audio', 'video', 'file', 'sticker', 'loc', 'poll'].includes(m.t)).sort((a, b) => a.ts - b.ts).slice(-30);
  if (!ms.length) { toast('Não há mensagens para mostrar.'); return; }
  mostrarProResp(c, ms);
}

/* ----- criança: relatório de contatos e grupos para os responsáveis (cifrado) ----- */
async function enviarRelatorio(force) {
  if (!ehCrianca() || FAM.status !== 'ativo' || !(FAM.responsaveis || []).length) return;
  const last = await get('kv', 'relatorio');
  if (!force && last && Date.now() - last.em < 3 * 3600000) return;
  const cs = await all('contacts'), rs = respIds();
  const rel = {
    contatos: cs.filter(c => !c.group && !rs.has(c.id)).map(c => ({ nome: c.name, apelido: c.alias || '', bloqueado: !!c.blocked })).slice(0, 200),
    grupos: cs.filter(c => c.group && !c.left).map(c => ({ nome: c.name, membros: (c.members || []).map(m => m.name) })).slice(0, 100),
  };
  for (const r of FAM.responsaveis) { const rc = await get('contacts', r.id); if (rc) { try { await sendBody(rc, { id: crypto.randomUUID(), t: 'relatorio', rel }, { own: false }); } catch {} } }
  await put('kv', { em: Date.now() }, 'relatorio');
}
async function onRelatorio(b, mine) {
  if (mine || !ehResp() || !filhoIds().has(b.from) || !b.rel) return;
  const limpa = (s, n) => String(s || '').slice(0, n);
  const rel = {
    em: +b.ts || Date.now(),
    contatos: (Array.isArray(b.rel.contatos) ? b.rel.contatos : []).slice(0, 200).map(c => ({ nome: limpa(c.nome, 25), apelido: limpa(c.apelido, 40), bloqueado: !!c.bloqueado })),
    grupos: (Array.isArray(b.rel.grupos) ? b.rel.grupos : []).slice(0, 100).map(g => ({ nome: limpa(g.nome, 40), membros: (Array.isArray(g.membros) ? g.membros : []).slice(0, 100).map(x => limpa(x, 20)) })),
  };
  await put('kv', rel, 'rel-' + b.from);
}

/* ----- responsável: alertas e relatório do dia ----- */
let ALERTA_ABRINDO = false;
const ICONE_ALERTA = { chamada: '📹 ', denuncia: '🚩 ', aparelho: '📱 ', senha: '🔑 ', conta: '👤 ', amizade: '🤝 ' };
const TXT_ALERTA = n => `O botão “Mostrar pro responsável” foi acionado em uma conversa de que ${n ? esc(n) : 'seu filho'} faz parte.`;
const dataHora = ts => new Date(ts).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
async function alertasDialog() {
  let L; try { L = await rpc('bag3r_alertas'); } catch { return; }
  const novos = (L || []).filter(a => !a.lido);
  if (!novos.length) return;
  if (document.hidden) notify(ehResp() ? 'Bag3r · aviso para responsável' : 'Bag3r · aviso', novos[0].texto || 'Há um aviso novo para você no Bag3r.');
  const d = dialog(`<div id="dAlertas"><h3>📣 ${ehResp() ? 'Aviso para responsável' : 'Aviso do Bag3r'}</h3>
    ${novos.map(a => `<div class="regbox"><p style="margin:0">${ICONE_ALERTA[a.tipo] || ''}${a.texto ? esc(a.texto) : TXT_ALERTA(a.crianca)}</p><p class="small" style="margin:4px 0 0">${esc(dataHora(a.em))}</p></div>`).join('')}
    ${novos.some(a => a.tipo === 'mostrar') ? `<p class="small">No “Mostrar pro responsável”, o Bag3r não mostra o conteúdo nem quem apertou. Se a criança for sua, a mensagem que ela escolheu mostrar chega na conversa com você; converse com ela. Se for outra criança da conversa, os responsáveis dela também foram avisados.</p>` : ''}
    <div class="row">${ehResp() && novos.some(a => a.tipo === 'amizade') ? '<button class="btn sec" id="abrirFam">Ver pedidos de amizade</button>' : ''}<button class="btn" data-x>Entendi</button></div></div>`);
  const af = d.querySelector('#abrirFam'); if (af) af.onclick = () => { d.remove(); painelFamilia(); };
  try { await rpc('bag3r_alertas_lidos'); FAM.alertas = 0; } catch {}
  return d;
}
const fmtMin = m => m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ' ' + (m % 60) + ' min' : ''}`;
const nomeDia = dia => { const hoje = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' }); const ontem = new Date(Date.now() - 86400000).toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' }); return dia === hoje ? 'Hoje' : dia === ontem ? 'Ontem' : DIAS_NOME[new Date(dia + 'T12:00').getDay()] + ' ' + dia.slice(8, 10) + '/' + dia.slice(5, 7); };
async function relatorioDialog(f) {
  let R; try { R = await rpc('bag3r_relatorio', { p_crianca: f.id, p_dias: 7 }); } catch (e) { toast(ferr(e)); return; }
  let k = 0;
  const d = dialog(`<h3>Relatório de ${esc(f.nome)}</h3><p class="small" style="margin-top:-4px">Com quem conversou e por quanto tempo. O tempo é aproximado (faixas de 5 minutos com mensagens). O conteúdo continua cifrado: ninguém além das crianças lê.</p><div class="row" id="rDias" style="justify-content:flex-start;flex-wrap:wrap"></div><div id="rCorpo"></div><div class="row"><button class="btn" data-x>Fechar</button></div>`);
  d.querySelector('.card').style.width = 'min(560px,100%)';
  const draw = () => {
    d.querySelector('#rDias').innerHTML = R.map((x, i) => `<button class="btn ${i === k ? '' : 'sec'}" data-k="${i}" style="min-height:34px">${esc(nomeDia(x.dia))}</button>`).join('');
    const x = R[k];
    d.querySelector('#rCorpo').innerHTML = !x ? '<p class="small">Nenhuma conversa nos últimos 7 dias.</p>' : `<p style="margin:10px 0 6px"><b>${esc(nomeDia(x.dia))}:</b> cerca de <b>${fmtMin(x.minutos)}</b> conversando, com ${x.pessoas.length} ${x.pessoas.length === 1 ? 'pessoa' : 'pessoas'}.</p>
      <div class="mlist">${x.pessoas.map(p => `<label style="justify-content:space-between;align-items:flex-start"><span><b>${esc(p.nome)}</b>${p.papel === 'responsavel' ? ' <span class="small">· responsável</span>' : ''}<br><span class="small">${p.enviadas} enviadas · ${p.recebidas} recebidas · das ${esc(p.de)} às ${esc(p.ate)}</span></span><b style="white-space:nowrap">~${fmtMin(p.minutos)}</b></label>`).join('')}</div>`;
  };
  d.querySelector('#rDias').onclick = e => { const b = e.target.closest('[data-k]'); if (b) { k = +b.dataset.k; draw(); } };
  draw();
}
if (!DESKTOP && navigator.serviceWorker) navigator.serviceWorker.addEventListener('message', e => {
  if (!ME || !e.data) return;
  if (e.data.t === 'alerta') carregarFamilia(true);
  if (e.data.t === 'familia' && ehResp()) painelFamilia();
});

/* ----- responsável: painel da família ----- */
const fmtVisto = ts => { if (!ts) return 'nunca'; const d = Date.parse(ts); if (Date.now() - d < 90000) return 'online agora'; return seenLabel(d); };
const PLAT = { android: 'Android', ios: 'iPhone/iPad', windows: 'Windows', web: 'Navegador' };
function barras(uso) {
  const mapa = new Map((uso || []).map(u => [u.dia, u.envios])), dias = [];
  for (let k = 6; k >= 0; k--) { const d = new Date(Date.now() - k * 86400000); const key = d.toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' }); dias.push({ key, n: mapa.get(key) || 0, l: DIAS[new Date(key + 'T12:00').getDay()] }); }
  const max = Math.max(1, ...dias.map(x => x.n));
  return `<div class="barras" role="img" aria-label="Mensagens enviadas nos últimos 7 dias: ${dias.map(x => x.n).join(', ')}">${dias.map(x => `<div><span style="height:${Math.round(x.n / max * 100)}%" title="${x.n} envios"></span><b>${x.n}</b><small>${x.l}</small></div>`).join('')}</div>`;
}
async function painelFamilia() {
  let P;
  try { P = await rpc('bag3r_painel'); } catch (e) { toast(ferr(e)); return; }
  await carregarTermos();
  await carregarFamilia(true);
  let alertas = []; try { alertas = await rpc('bag3r_alertas') || []; } catch {}
  const fs = P.filhos || [];
  const pedidos = [];
  for (const f of fs) for (const a of f.amigos || []) if (!a.ativa && !a.ok_meu_lado) pedidos.push({ f, a });
  const card = async f => {
    const ativos = (f.amigos || []).filter(a => a.ativa), espera = (f.amigos || []).filter(a => !a.ativa && a.ok_meu_lado);
    const visto = (f.aparelhos || [])[0];
    const rel = await get('kv', 'rel-' + f.id);
    const st = { ativo: '<span class="tag ok">Ativo</span>', pendente: '<span class="tag av2">Aguardando sua aprovação</span>', suspenso: '<span class="tag pa">Pausado</span>' }[f.status];
    return `<div class="fcard" data-f="${esc(f.id)}">
      <div class="fh"><div class="av" style="background:${color(f.id)}">${esc(initial(f.nome))}</div><div style="flex:1"><b>${esc(f.nome)}</b><br>${st}${f.bloqueado ? ' <span class="tag pa">Fora do horário agora</span>' : ''}</div></div>
      ${f.status === 'pendente' ? `<p class="small">Uma conta foi criada com um convite seu. Se é seu filho, aprove. Se não reconhece, pause a conta.</p><div class="row" style="justify-content:flex-start"><button class="btn" data-a="aprovar">É meu filho, aprovar</button><button class="btn sec" data-a="pausar">Não reconheço</button></div>` : ''}
      <p class="small" style="margin:8px 0 2px"><b>Visto por último:</b> ${visto ? esc(fmtVisto(visto.visto)) : 'nunca'} · <b>Aparelhos:</b> ${(f.aparelhos || []).map(a => esc(PLAT[a.plataforma] || 'Outro')).join(', ') || 'nenhum'}</p>
      <p class="small" style="margin:8px 0 2px"><b>Mensagens enviadas (7 dias)</b> · só a quantidade, nunca o conteúdo</p>${barras(f.uso)}
      <p class="small" style="margin:10px 0 4px"><b>Amigos aprovados (${ativos.length})</b></p>
      <div class="mlist">${ativos.map(a => `<label style="justify-content:space-between"><span>${esc(a.nome)}<br><span class="small">Responsáveis: ${esc((a.responsaveis_do_outro || []).join(', ') || '—')}</span></span><button class="btn sec" data-des="${esc(a.id)}" data-n="${esc(a.nome)}" style="min-height:34px">Desfazer</button></label>`).join('') || '<span class="small">Nenhum ainda.</span>'}</div>
      ${espera.length ? `<p class="small" style="margin:6px 0"><b>Aguardando o outro responsável:</b> ${espera.map(a => esc(a.nome)).join(', ')}</p>` : ''}
      ${rel ? `<details><summary class="small" style="cursor:pointer">Contatos e grupos no aparelho (atualizado ${esc(seenLabel(rel.em))})</summary>
         <p class="small" style="margin:6px 0 2px"><b>Contatos:</b> ${rel.contatos.map(c => esc(c.nome) + (c.apelido ? ` (“${esc(c.apelido)}”)` : '') + (c.bloqueado ? ' · bloqueado' : '')).join(', ') || 'nenhum'}</p>
         <p class="small" style="margin:6px 0 2px"><b>Grupos:</b></p>${rel.grupos.map(g => `<p class="small" style="margin:0 0 4px">• <b>${esc(g.nome)}</b>: ${g.membros.map(esc).join(', ')}</p>`).join('') || '<p class="small" style="margin:0">nenhum</p>'}</details>` : ''}
      ${(() => { const t = ((TERMOS && TERMOS.filhos) || []).find(x => x.id === f.id); if (!t) return ''; return `<p class="small" style="margin:10px 0 4px"><b>Consentimento (LGPD):</b> ${t.meu ? 'dado por você' + (t.em ? ' em ' + esc(new Date(t.em).toLocaleDateString('pt-BR')) : '') : t.tem ? 'dado por outro responsável' : '<span style="color:var(--err)">falta. Até aceitar, só conversa com os responsáveis</span>'} · ${t.meu ? '<a href="#" data-a="revogar">revogar</a>' : '<a href="#" data-a="consentir">' + (t.tem ? 'também consentir' : 'ler e aceitar o termo') + '</a>'}</p>`; })()}
      <p class="small" style="margin:10px 0 4px"><b>Permissões</b></p>
      <div class="mlist">
        <label style="justify-content:space-between"><span>📹 Câmera nas videochamadas<br><span class="small">Desligada: só ligação de voz.</span></span><input type="checkbox" data-perm="camera"${(f.permissoes || {}).camera !== false ? ' checked' : ''}></label>
        <label style="justify-content:space-between"><span>💟 Criar figurinhas e enviar GIFs<br><span class="small">Desligado: só as figurinhas prontas do Bag3r.</span></span><input type="checkbox" data-perm="figurinhas"${(f.permissoes || {}).figurinhas !== false ? ' checked' : ''}></label>
        <label style="justify-content:space-between"><span>📍 Enviar a localização<br><span class="small">Desligado: não consegue mandar onde está.</span></span><input type="checkbox" data-perm="localizacao"${(f.permissoes || {}).localizacao !== false ? ' checked' : ''}></label>
        <label style="justify-content:space-between"><span>📎 Enviar anexos<br><span class="small">Fotos, vídeos, arquivos e a câmera do aparelho.</span></span><input type="checkbox" data-perm="anexos"${(f.permissoes || {}).anexos !== false ? ' checked' : ''}></label>
        <label style="justify-content:space-between"><span>💾 Salvar fotos e vídeos no aparelho<br><span class="small">Desligado: não aparece salvar/baixar no que recebe.</span></span><input type="checkbox" data-perm="salvar"${(f.permissoes || {}).salvar !== false ? ' checked' : ''}></label>
        <label style="justify-content:space-between"><span>🎤 Gravar áudios<br><span class="small">Desligado: sem mensagens de voz (ligações seguem normais).</span></span><input type="checkbox" data-perm="audio"${(f.permissoes || {}).audio !== false ? ' checked' : ''}></label>
      </div>
      <p class="small" style="margin:10px 0 4px"><b>Horário de uso:</b> ${(f.horarios || []).length ? f.horarios.map(r => 'bloqueado ' + esc(regraTxt(r))).join('; ') : 'sem limite'}</p>
      <div class="row" style="justify-content:flex-start">
        <button class="btn" data-a="relatorio">Relatório do dia</button>
        <button class="btn sec" data-a="horario">Horários</button>
        <button class="btn sec" data-a="amizade">Pedir amizade por ele</button>
        <button class="btn sec" data-a="senha">Nova senha</button>
        <button class="btn sec" data-a="resps">Responsáveis</button>
        ${f.status === 'ativo' ? '<button class="btn sec" data-a="pausar">Pausar conta</button>' : f.status === 'suspenso' ? '<button class="btn" data-a="reativar">Reativar conta</button>' : ''}
        <button class="btn sec" data-a="excluir" style="color:var(--err)">Excluir conta</button>
      </div></div>`;
  };
  const d = dialog(`<h3>Família</h3>
    <p class="small" style="margin-top:-4px">Você vê com quem seus filhos falam e quando usam o Bag3r. O conteúdo das mensagens continua cifrado: nem você nem o servidor conseguem ler.</p>
    ${pedidos.length ? `<div class="regbox"><b>Pedidos de amizade (${pedidos.length})</b>${pedidos.map(({ f, a }) => `<div class="ped"><p style="margin:0 0 6px"><b>${esc(f.nome)}</b> e <b>${esc(a.nome)}</b> querem ser amigos.<br><span class="small">Pedido por ${esc(a.pedido_por)} · Responsáveis de ${esc(a.nome)}: ${esc((a.responsaveis_do_outro || []).join(', ') || 'nenhum')}${a.ok_outro_lado ? ' · já aprovado do outro lado' : ''}</span></p>
       <div class="row" style="justify-content:flex-start"><button class="btn" data-ap="${esc(f.id)}|${esc(a.id)}">Aprovar</button><button class="btn sec" data-rc="${esc(f.id)}|${esc(a.id)}">Recusar</button></div></div>`).join('')}</div>` : ''}
    ${alertas.length ? `<details class="regbox"><summary style="cursor:pointer"><b>📣 Avisos para responsáveis (${alertas.length})</b></summary>${alertas.slice(0, 15).map(a => `<p class="small" style="margin:6px 0 0">${esc(dataHora(a.em))} · ${ICONE_ALERTA[a.tipo] || ''}${a.texto ? esc(a.texto) : TXT_ALERTA(a.crianca)}</p>`).join('')}</details>` : ''}
    ${fs.length ? (await Promise.all(fs.map(card))).join('') : '<p class="small">Nenhuma criança ligada a você ainda. Use <b>Convidar meu filho</b> ou <b>Vincular filho</b> abaixo.</p>'}
    <div class="menu1" style="margin-top:12px">
      <button data-g="crianca">Convidar meu filho (código de convite)</button>
      <button data-g="vincular">Vincular filho que já tem conta</button>
      <button data-g="coresp">Convidar outro responsável (mãe/pai)</button>
      <button data-g="usarcod">Tenho um código de outro responsável</button>
      ${ME.admin ? '<button data-g="responsavel">Convidar outra família (responsável)</button>' : ''}
      <button data-x>Fechar</button></div>
    ${(P.convites || []).length ? `<details style="margin-top:12px"><summary class="small" style="cursor:pointer">Convites que você gerou</summary>${P.convites.map(c => `<p class="small" style="margin:4px 0">${{ crianca: 'Filho', coresp: 'Outro responsável', responsavel: 'Outra família' }[c.tipo] || 'Antigo'} · ${c.usado ? 'usado por ' + esc(c.usado_por) : Date.parse(c.expira) < Date.now() ? 'vencido' : 'vale até ' + esc(new Date(c.expira).toLocaleDateString('pt-BR'))}</p>`).join('')}</details>` : ''}`);
  d.querySelector('.card').style.width = 'min(560px,100%)';
  const reabrir = () => { d.remove(); painelFamilia(); };
  const fam = el => fs.find(f => f.id === el.closest('[data-f]').dataset.f);
  d.querySelectorAll('[data-ap],[data-rc]').forEach(b => b.onclick = async () => {
    const [cri, out] = (b.dataset.ap || b.dataset.rc).split('|');
    try { const r = await rpc('bag3r_responder_amizade', { p_crianca: cri, p_outro: out, p_aprovar: !!b.dataset.ap }); toast(r === 'ativa' ? 'Amizade aprovada. Já podem conversar.' : r === 'aguardando_outro' ? 'Aprovado. Falta o responsável da outra criança.' : 'Pedido recusado.', 4000); reabrir(); }
    catch (e) { toast(ferr(e)); }
  });
  d.querySelectorAll('[data-des]').forEach(b => b.onclick = e => { e.preventDefault(); const f = fam(b); confirmDlg(`Desfazer a amizade de ${f.nome} com ${b.dataset.n}? Eles não vão mais conseguir conversar.`, async () => { try { await rpc('bag3r_responder_amizade', { p_crianca: f.id, p_outro: b.dataset.des, p_aprovar: false }); reabrir(); } catch (er) { toast(ferr(er)); } }); });
  d.querySelectorAll('[data-perm]').forEach(cb => cb.onchange = async () => {
    const f = fam(cb), k = cb.dataset.perm, v = cb.checked;
    try { await rpc('bag3r_definir_permissao', { p_crianca: f.id, p_chave: k, p_valor: v }); toast(`${{ camera: 'Câmera nas videochamadas', figurinhas: 'Criar figurinhas e GIFs', localizacao: 'Enviar a localização', anexos: 'Enviar anexos', salvar: 'Salvar fotos e vídeos', audio: 'Gravar áudios' }[k]} ${v ? 'liberado' : 'desligado'} para ${f.nome}.`); }
    catch (e) { cb.checked = !v; toast(ferr(e)); }
  });
  d.querySelectorAll('[data-a]').forEach(b => b.onclick = async ev => { if (ev && b.tagName === 'A') ev.preventDefault();
    const f = fam(b), a = b.dataset.a;
    const status = async s => { try { await rpc('bag3r_definir_status', { p_crianca: f.id, p_status: s }); reabrir(); } catch (e) { toast(ferr(e)); } };
    if (a === 'aprovar') { d.remove(); consentimentoDialog(f, async () => { try { await rpc('bag3r_definir_status', { p_crianca: f.id, p_status: 'ativo' }); } catch (e) { toast(ferr(e)); } painelFamilia(); }); }
    if (a === 'consentir') { d.remove(); consentimentoDialog(f, () => painelFamilia()); }
    if (a === 'revogar') revogarDialog(f, reabrir);
    if (a === 'reativar') status('ativo');
    if (a === 'pausar') confirmDlg(`Pausar a conta de ${f.nome}? Enquanto estiver pausada, só vai conseguir falar com os responsáveis.`, () => status('suspenso'));
    if (a === 'horario') { d.remove(); horariosDialog(f); }
    if (a === 'relatorio') relatorioDialog(f);
    if (a === 'excluir') { d.remove(); excluirConta(f); }
    if (a === 'senha') { d.remove(); resetDialog(f.nome); }
    if (a === 'resps') responsaveisDialog(f, reabrir);
    if (a === 'amizade') {
      const dd = dialog(`<h3>Pedir amizade por ${esc(f.nome)}</h3><form><label class="field"><span>Nome da outra criança no Bag3r</span><input class="inp" name="u" autocomplete="off"></label><p class="small">O seu lado já fica aprovado. Falta o responsável da outra criança aprovar.</p><div class="erro"></div><div class="row"><button type="button" class="btn sec" data-x>Cancelar</button><button class="btn">Pedir</button></div></form>`);
      dd.querySelector('form').onsubmit = async e => {
        e.preventDefault(); const u = normNome(e.target.u.value), er = e.target.querySelector('.erro'); if (!u) return;
        try { const r = await rpc('bag3r_pedir_amizade', { p_nome: u, p_crianca: f.id }); if (r === 'nao_encontrado') { er.textContent = 'Não encontrei nenhuma criança ativa com esse nome.'; return; } dd.remove(); toast(r === 'ja_amigos' ? 'Eles já são amigos.' : 'Pedido feito. Falta o outro responsável.', 4000); reabrir(); }
        catch (e2) { er.textContent = ferr(e2); }
      };
    }
  });
  d.querySelectorAll('[data-g]').forEach(b => b.onclick = async () => {
    const g = b.dataset.g;
    if (g === 'vincular') { d.remove(); vincularDialog(); return; }
    if (g === 'usarcod') { d.remove(); usarCodigoRespDialog(); return; }
    if (g === 'coresp') { escolherFilhosDialog(fs, reabrir); return; }
    try {
      const c = await rpc('bag3r_gerar_convite', { p_tipo: g });
      const quem = { crianca: 'seu filho', coresp: 'o outro responsável dos seus filhos', responsavel: 'o responsável da outra família' }[g];
      const dd = dialog(`<h3>Convite para ${esc(quem)}</h3><p>Passe este código só para ${esc(quem)}. Ele vale por <b>7 dias</b> e só pode ser usado uma vez.</p><div class="codes" style="text-align:center;font-size:20px">${esc(c)}</div>
        <p class="small">${g === 'crianca' ? 'Depois que a conta for criada, ela aparece aqui para você aprovar.' : g === 'coresp' ? 'A conta criada com ele passa a ser responsável pelos mesmos filhos que você.' : 'Depois, essa pessoa convida e aprova os próprios filhos.'}</p>
        <div class="row"><button class="btn sec" id="cp">Copiar</button><button class="btn" data-x>Fechar</button></div>`);
      dd.querySelector('#cp').onclick = async () => { try { await navigator.clipboard.writeText(c); toast('Copiado.'); } catch {} };
    } catch (e) { toast(ferr(e)); }
  });
}
function mostrarConviteResp(c, nomes) {
  const dd = dialog(`<h3>Convite de responsável</h3><p>Passe este código só para a mãe/pai de <b>${esc(nomes.join(', '))}</b>. Ele vale por <b>7 dias</b> e só pode ser usado uma vez.</p><div class="codes" style="text-align:center;font-size:20px">${esc(c)}</div>
    <p class="small">Quem ainda não tem conta usa o código em <b>Criar conta</b>. Quem já tem conta de responsável vai em <b>Família › Tenho um código de outro responsável</b>. A pessoa fica responsável só por ${esc(nomes.join(', '))}.</p>
    <div class="row"><button class="btn sec" id="cp">Copiar</button><button class="btn" data-x>Fechar</button></div>`);
  dd.querySelector('#cp').onclick = async () => { try { await navigator.clipboard.writeText(c); toast('Copiado.'); } catch {} };
}
function escolherFilhosDialog(fs, depois) {
  if (!fs.length) { toast('Primeiro ligue um filho a você.'); return; }
  const d = dialog(`<h3>Convidar outro responsável</h3><p class="small">Marque só os filhos que essa pessoa vai acompanhar. Filhos de mães ou pais diferentes: faça um convite para cada um.</p>
    <form><div class="mlist">${fs.map(f => `<label style="justify-content:space-between"><span>${esc(f.nome)}</span><input type="checkbox" name="k" value="${esc(f.id)}"${fs.length === 1 ? ' checked' : ''}></label>`).join('')}</div><div class="erro"></div>
    <div class="row"><button type="button" class="btn sec" data-x>Cancelar</button><button class="btn">Gerar código</button></div></form>`);
  d.querySelector('form').onsubmit = async e => {
    e.preventDefault(); const er = e.target.querySelector('.erro');
    const ids = [...e.target.querySelectorAll('input[name=k]:checked')].map(i => i.value);
    if (!ids.length) { er.textContent = 'Marque pelo menos um filho.'; return; }
    try { const c = await rpc('bag3r_convite_resp', { p_criancas: ids }); d.remove(); mostrarConviteResp(c, fs.filter(f => ids.includes(f.id)).map(f => f.nome)); }
    catch (e2) { er.textContent = ferr(e2); }
  };
}
async function responsaveisDialog(f, depois) {
  let L; try { L = await rpc('bag3r_responsaveis_de', { p_crianca: f.id }) || []; } catch (e) { toast(ferr(e)); return; }
  const d = dialog(`<h3>Responsáveis de ${esc(f.nome)}</h3>
    <div class="mlist">${L.map(r => `<label style="justify-content:space-between"><span>${esc(r.nome || 'Conta sem nome')}${r.eu ? ' (você)' : ''}</span>${L.length > 1 ? `<button class="btn sec" data-rm="${esc(r.id)}" data-n="${esc(r.nome || '')}" style="min-height:34px;color:var(--err)">Tirar</button>` : ''}</label>`).join('')}</div>
    <p class="small">${L.length > 1 ? 'Quem sai deixa de ver e de aprovar as coisas de ' + esc(f.nome) + '. Não dá para tirar o último responsável.' : 'Só você é responsável. Pode convidar a mãe/pai dele.'}</p>
    <div class="menu1"><button data-add>Adicionar outro responsável para ${esc(f.nome)}</button><button data-x>Fechar</button></div>`);
  d.querySelector('[data-add]').onclick = async () => { try { const c = await rpc('bag3r_convite_resp', { p_criancas: [f.id] }); d.remove(); mostrarConviteResp(c, [f.nome]); } catch (e) { toast(ferr(e)); } };
  d.querySelectorAll('[data-rm]').forEach(b => b.onclick = () => {
    const eu = L.find(r => r.id === b.dataset.rm)?.eu;
    confirmDlg(eu ? `Deixar de ser responsável de ${f.nome}?` : `Tirar ${b.dataset.n || 'essa pessoa'} dos responsáveis de ${f.nome}? Ela será avisada.`, async () => {
      try { await rpc('bag3r_remover_responsavel', { p_crianca: f.id, p_resp: b.dataset.rm }); d.remove(); toast('Pronto.'); await carregarFamilia(true); if (depois) depois(); }
      catch (e) { toast(ferr(e)); }
    });
  });
}
function usarCodigoRespDialog() {
  const d = dialog(`<h3>Código de outro responsável</h3><p class="small">A mãe/pai da criança gerou um código em <b>Família › Convidar outro responsável</b>. Digite aqui para passar a acompanhar a criança também.</p>
    <form><label class="field"><span>Código</span><input class="inp" name="c" autocomplete="off" required style="text-transform:uppercase"></label><div class="erro"></div>
    <div class="row"><button type="button" class="btn sec" data-x>Cancelar</button><button class="btn">Usar código</button></div></form>`);
  d.querySelector('form').onsubmit = async e => {
    e.preventDefault(); const er = e.target.querySelector('.erro');
    try {
      const r = await rpc('bag3r_usar_convite_resp', { p_codigo: e.target.c.value.trim().toUpperCase() });
      if (!r || !r.ok) { er.textContent = 'Código inválido, vencido ou já usado.'; return; }
      d.remove(); toast(`Agora você também é responsável de ${(r.filhos || []).join(', ')}.`, 5000); await carregarFamilia(true); painelFamilia();
    } catch (e2) { er.textContent = ferr(e2); }
  };
}
function vincularDialog() {
  const d = dialog(`<h3>Vincular filho</h3><p class="small">No aparelho da criança, a tela “Aguardando responsável” tem o botão <b>Gerar código</b>. Digite aqui o nome dela no Bag3r e o código que apareceu.</p>
    <form><label class="field"><span>Nome da criança no Bag3r</span><input class="inp" name="u" autocomplete="off" required></label>
    <label class="field"><span>Código</span><input class="inp" name="c" autocomplete="off" required maxlength="8" style="text-transform:uppercase;letter-spacing:3px"></label><div class="erro"></div>
    <div class="row"><button type="button" class="btn sec" data-x>Cancelar</button><button class="btn">Vincular</button></div></form>`);
  d.querySelector('form').onsubmit = async e => {
    e.preventDefault(); const er = e.target.querySelector('.erro');
    try {
      const r = await rpc('bag3r_vincular', { p_nome: normNome(e.target.u.value), p_codigo: e.target.c.value.trim() });
      if (!r || !r.ok) { er.textContent = 'Nome ou código não conferem.'; return; }
      d.remove(); toast(`${r.nome} agora está ligado a você.`); await carregarFamilia(true); await carregarTermos();
      consentimentoDialog({ id: r.id, nome: r.nome }, () => painelFamilia());
    } catch (e2) { er.textContent = ferr(e2); }
  };
}
function horariosDialog(f) {
  let regras = JSON.parse(JSON.stringify(f.horarios || []));
  const d = dialog(`<h3>Horários de ${esc(f.nome)}</h3><p class="small">Nos horários abaixo o Bag3r fica bloqueado: ${esc(f.nome)} não manda mensagens nem recebe avisos, mas sempre consegue falar com os responsáveis.</p>
    <div id="hl"></div>
    <div class="row" style="justify-content:flex-start"><button class="btn sec" data-p="noite">+ Noite (21:30–07:00)</button><button class="btn sec" data-p="aula">+ Aula (seg–sex 07:00–12:00)</button><button class="btn sec" data-p="nova">+ Outro</button></div>
    <div class="row"><button class="btn sec" data-x>Cancelar</button><button class="btn" id="hs">Salvar</button></div>`);
  const draw = () => {
    d.querySelector('#hl').innerHTML = regras.map((r, k) => `<div class="regbox" data-k="${k}">
      <div class="dias">${DIAS.map((l, i) => `<label title="${DIAS_NOME[i]}"><input type="checkbox" data-d="${i}"${(r.d || []).includes(i) ? ' checked' : ''}><span>${l}</span></label>`).join('')}</div>
      <div style="display:flex;gap:8px;align-items:end"><label class="field" style="flex:1;margin:0"><span>Bloqueia às</span><input class="inp" type="time" data-i value="${esc(r.i)}"></label><label class="field" style="flex:1;margin:0"><span>Libera às</span><input class="inp" type="time" data-fim value="${esc(r.f)}"></label><button class="ib" data-rm aria-label="Remover">✕</button></div></div>`).join('') || '<p class="small">Sem horários: o Bag3r fica liberado o tempo todo.</p>';
  };
  const ler = () => { d.querySelectorAll('[data-k]').forEach(el => { const r = regras[+el.dataset.k]; r.d = [...el.querySelectorAll('[data-d]:checked')].map(x => +x.dataset.d); r.i = el.querySelector('[data-i]').value; r.f = el.querySelector('[data-fim]').value; }); };
  draw();
  d.addEventListener('click', e => {
    const p = e.target.dataset.p, rm = e.target.closest('[data-rm]');
    if (p) { ler(); regras.push(p === 'noite' ? { d: [0, 1, 2, 3, 4, 5, 6], i: '21:30', f: '07:00' } : p === 'aula' ? { d: [1, 2, 3, 4, 5], i: '07:00', f: '12:00' } : { d: [1, 2, 3, 4, 5], i: '13:00', f: '15:00' }); draw(); }
    if (rm) { ler(); regras.splice(+rm.closest('[data-k]').dataset.k, 1); draw(); }
  });
  d.querySelector('#hs').onclick = async () => {
    ler();
    regras = regras.filter(r => r.d.length && /^\d\d:\d\d$/.test(r.i) && /^\d\d:\d\d$/.test(r.f));
    try { await rpc('bag3r_definir_horarios', { p_crianca: f.id, p_regras: regras }); d.remove(); toast('Horários salvos.'); painelFamilia(); }
    catch (e) { toast(ferr(e)); }
  };
}

/* ---------- conexão ---------- */
function setNet(ok) { $('#net').hidden = ok; }
addEventListener('online', () => { setNet(true); fetchInbox(); });
addEventListener('offline', () => setNet(false));
document.addEventListener('visibilitychange', async () => {
  if (document.hidden || !ME) return;
  fetchInbox();
  if (CUR) { const c = await get('contacts', CUR); if (c && c.unread) { c.unread = 0; await put('contacts', c); renderList(); } }
});
setInterval(() => { if (ME) fetchInbox(); }, 60000);
setInterval(() => { if (ME) acertarRelogio(); }, 600000);
setInterval(async () => { if (ME && CUR && !document.hidden) loadPresence(await get('contacts', CUR)); }, 30000);

/* ---------- início ---------- */
$('#regList').innerHTML = regrasHtml();
(async () => {
  try {
    const { data } = await sb.auth.getSession();
    const user = data.session && data.session.user;
    if (user) {
      DB = await openDB(user.id);
      const me = await get('kv', 'me');
      if (me && me.username) { await startSession(user, me.username); return; }
    }
  } catch (e) { console.error(e); }
  $('#auth').hidden = false; $('#aUser').focus();
})();
}
