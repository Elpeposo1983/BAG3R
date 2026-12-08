// Bag3r v6 — cliente. O servidor (Supabase) só repassa envelopes cifrados;
// histórico, contatos e chaves privadas ficam neste computador.
'use strict';
{
const VERSAO = '6.0.0';
const SB_URL = 'https://kilrigxkhxhuqxdwenqn.supabase.co';
const SB_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImtpbHJpZ3hraHhodXF4ZHdlbnFuIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTY3MDM3NzksImV4cCI6MjExMjI3OTc3OX0.FvQCsZ_hfW3iMCFUQksqHplivhlFEu0wY7iF1IPnb68';
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const te = new TextEncoder(), td = new TextDecoder();
const ERR = {
  nome_invalido: 'Nome inválido: use de 3 a 20 letras, números, ponto ou _.',
  nome_em_uso: 'Esse nome de usuário já está em uso.',
  convite_invalido: 'Convite inválido, já usado ou vencido.',
  senha_curta: 'A senha precisa ter pelo menos 8 caracteres.',
  dados_incompletos: 'Preencha todos os campos.',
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
const sb = window.supabase.createClient(SB_URL, SB_KEY, { auth: { persistSession: true, autoRefreshToken: true, storageKey: 'bag3r-sessao' } });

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
  const u = $('#aUser').value.trim(), p = $('#aPass').value, btn = $('#aGo');
  $('#aErr').textContent = '';
  if (signMode && p !== $('#aPass2').value) { $('#aErr').textContent = 'As senhas não são iguais.'; return; }
  btn.disabled = true; btn.textContent = signMode ? 'Criando…' : 'Entrando…';
  try { signMode ? await signup(u, p, $('#aInv').value.trim()) : await login(u, p); }
  catch (er) { $('#aErr').textContent = er.message || 'Algo deu errado. Tente de novo.'; }
  finally { btn.disabled = false; btn.textContent = signMode ? 'Criar conta' : 'Entrar'; }
  try { if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission(); } catch {}
});

async function login(username, password) {
  const { data: email, error: e1 } = await sb.rpc('bag3r_email', { p_username: username });
  if (e1) throw new Error('Sem conexão com o servidor.');
  const { data, error } = await sb.auth.signInWithPassword({ email, password });
  if (error) throw new Error('Usuário ou senha incorretos.');
  await startSession(data.user, username);
}
async function signup(username, password, invite) {
  if (!/^[A-Za-z0-9_.]{3,20}$/.test(username)) throw new Error(ERR.nome_invalido);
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
  await renderList();
  listen(); await fetchInbox();
  if (ME.admin) checkLocalInvites();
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
    await ingest(body);
  } catch (e) {
    if (e && e.retry) { seen.delete(env.id); return; }
    console.warn('envelope descartado', e);
  }
  await sb.from('envelopes').delete().eq('id', env.id);
}
const TYPES = ['msg', 'img', 'duel', 'duelres'];
async function ingest(b) {
  if (!TYPES.includes(b.t) || typeof b.id !== 'string') return;
  if (await get('msgs', b.id)) return;
  const mine = b.from === ME.uid, peerId = mine ? b.peer : b.from, peerName = String(mine ? b.peerName : b.name).slice(0, 20);
  const m = { id: b.id, chat: peerId, from: b.from, mine, ts: +b.ts || Date.now(), t: b.t, text: String(b.text || '').slice(0, 8000), game: b.game, seed: b.seed | 0, score: b.score | 0, ref: b.ref, status: 'sent' };
  if (b.t === 'img') {
    const md = b.media || {};
    const { data, error } = await sb.storage.from('transit').download(md.path);
    if (error) throw Object.assign(new Error('mídia'), { retry: !/not.?found|404/i.test(error.message || '') });
    const k = await crypto.subtle.importKey('raw', ub64(md.k), 'AES-GCM', false, ['decrypt']);
    const raw = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: ub64(md.iv) }, k, await data.arrayBuffer());
    const blobId = crypto.randomUUID();
    await put('blobs', new Blob([raw], { type: /^image\//.test(md.mime) ? md.mime : 'image/jpeg' }), blobId);
    m.media = { blob: blobId, w: md.w | 0, h: md.h | 0 };
  }
  await put('msgs', m);
  const c = (await get('contacts', peerId)) || { id: peerId, name: peerName, unread: 0 };
  c.last = Math.max(c.last || 0, m.ts); c.preview = preview(m, c.name);
  const viewing = CUR === peerId && !document.hidden;
  if (!mine && !viewing) c.unread = (c.unread || 0) + 1;
  await put('contacts', c);
  renderList();
  if (CUR === peerId) renderMsgs();
  if (!mine && !viewing) notify(c.name, preview(m, c.name));
}
function preview(m, name) {
  if (m.t === 'img') return '📷 Foto';
  if (m.t === 'duel') return (m.mine ? 'Você desafiou' : name + ' te desafiou') + ' no ' + Games.name(m.game);
  if (m.t === 'duelres') return 'Resultado do desafio · ' + Games.name(m.game);
  return (m.mine ? 'Você: ' : '') + m.text.slice(0, 80);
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
async function sendBody(peer, body) {
  const ts = Date.now();
  const full = { ...body, from: ME.uid, name: ME.username, peer: peer.id, peerName: peer.name, ts: body.ts || ts };
  const theirs = (await devicesOf(peer.name, true)).filter(d => d.user_id === peer.id);
  if (!theirs.length) throw new Error(peer.name + ' não tem nenhum aparelho conectado.');
  const mine = (await devicesOf(ME.username)).filter(d => d.user_id === ME.uid && d.device_id !== K.dev);
  const rows = [];
  for (const d of [...theirs, ...mine]) {
    const b = JSON.stringify({ ...full, to: d.device_id });
    const inner = JSON.stringify({ b, s: await signStr(b), d: K.dev });
    rows.push({ recipient_device: d.device_id, payload: await seal(d.public_key, te.encode(inner)), media_id: body.media ? body.media.id : null });
  }
  const { error } = await sb.from('envelopes').insert(rows);
  if (error) throw new Error('Não foi possível enviar. Verifique a internet.');
}
async function sendLocal(peer, body, localExtra) {
  body.id = body.id || crypto.randomUUID(); body.ts = Date.now();
  const m = { id: body.id, chat: peer.id, from: ME.uid, mine: true, ts: body.ts, t: body.t, text: body.text || '', game: body.game, seed: body.seed, score: body.score, ref: body.ref, status: 'sending', ...(localExtra || {}) };
  await put('msgs', m);
  const c = (await get('contacts', peer.id)) || peer; c.last = m.ts; c.preview = preview(m, c.name); await put('contacts', c);
  if (CUR === peer.id) renderMsgs(); renderList();
  try { await sendBody(peer, body); m.status = 'sent'; delete m.out; }
  catch (e) { m.status = 'failed'; m.out = body; toast(e.message); }
  await put('msgs', m); if (CUR === peer.id) renderMsgs();
}
async function shrink(file) {
  const bmp = await createImageBitmap(file);
  const s = Math.min(1, 1600 / Math.max(bmp.width, bmp.height)), w = Math.round(bmp.width * s), h = Math.round(bmp.height * s);
  const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').drawImage(bmp, 0, 0, w, h);
  const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.82));
  return { blob, w, h };
}
async function sendImage(peer, file) {
  let img; try { img = await shrink(file); } catch { toast('Não consegui abrir essa imagem.'); return; }
  const blobId = crypto.randomUUID(); await put('blobs', img.blob, blobId);
  const id = crypto.randomUUID(), ts = Date.now();
  const m = { id, chat: peer.id, from: ME.uid, mine: true, ts, t: 'img', text: '', media: { blob: blobId, w: img.w, h: img.h }, status: 'sending' };
  await put('msgs', m); if (CUR === peer.id) renderMsgs();
  try {
    const key = crypto.getRandomValues(new Uint8Array(32)), iv = crypto.getRandomValues(new Uint8Array(12));
    const k = await crypto.subtle.importKey('raw', key, 'AES-GCM', false, ['encrypt']);
    const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k, await img.blob.arrayBuffer());
    const { data: md, error: e1 } = await sb.from('media').insert({ size_bytes: ct.byteLength }).select('id').single();
    if (e1) throw e1;
    const path = ME.uid + '/' + md.id;
    const { error: e2 } = await sb.storage.from('transit').upload(path, new Blob([ct]), { contentType: 'application/octet-stream' });
    if (e2) throw e2;
    await sendBody(peer, { id, ts, t: 'img', media: { id: md.id, path, k: b64(key), iv: b64(iv), mime: 'image/jpeg', w: img.w, h: img.h } });
    m.status = 'sent';
  } catch (e) { m.status = 'failed'; toast('A foto não foi enviada. Tente de novo.'); }
  await put('msgs', m);
  const c = (await get('contacts', peer.id)) || peer; c.last = ts; c.preview = '📷 Foto'; await put('contacts', c);
  if (CUR === peer.id) renderMsgs(); renderList();
}

/* ---------- telas ---------- */
const COLORS = ['#2fbf71', '#5b3fd1', '#e0662b', '#1f8fd6', '#c2387a', '#7a5a2e', '#0f9d8a', '#b3261e'];
const color = id => COLORS[[...String(id)].reduce((a, c) => a + c.charCodeAt(0), 0) % COLORS.length];
const initial = n => (String(n || '?').trim()[0] || '?').toUpperCase();
const hhmm = ts => new Date(ts).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
function dayLabel(ts) {
  const d = new Date(ts), t = new Date(); const y = new Date(); y.setDate(t.getDate() - 1);
  if (d.toDateString() === t.toDateString()) return 'Hoje';
  if (d.toDateString() === y.toDateString()) return 'Ontem';
  return d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: d.getFullYear() === t.getFullYear() ? undefined : 'numeric' });
}
async function blobUrl(id) { if (urls.has(id)) return urls.get(id); const b = await get('blobs', id); if (!b) return ''; const u = URL.createObjectURL(b); urls.set(id, u); return u; }

async function renderList() {
  if (!DB) return;
  const cs = (await all('contacts')).sort((a, b) => (b.last || 0) - (a.last || 0));
  const el = $('#chats');
  if (!cs.length) { el.innerHTML = '<div class="empty">Nenhuma conversa ainda.<br>Toque em <b>+</b> e digite o nome de usuário da pessoa.</div>'; return; }
  el.innerHTML = cs.map(c => `<button class="ci${c.id === CUR ? ' on' : ''}" data-id="${esc(c.id)}"><div class="av" style="background:${color(c.id)}">${esc(initial(c.name))}</div><div class="t"><b>${esc(c.name)}</b><small>${esc(c.preview || '')}</small></div>${c.unread ? `<span class="badge">${c.unread}</span>` : ''}</button>`).join('');
  const total = cs.reduce((a, c) => a + (c.unread || 0), 0);
  document.title = total ? `(${total}) Bag3r` : 'Bag3r';
}
$('#chats').addEventListener('click', e => { const b = e.target.closest('.ci'); if (b) openChat(b.dataset.id); });

async function openChat(id) {
  const c = await get('contacts', id); if (!c) return;
  CUR = id; c.unread = 0; await put('contacts', c);
  $('#noconv').hidden = true; $('#chatv').hidden = false; $('#main').classList.add('inchat');
  $('#cName').textContent = c.name; $('#cAv').textContent = initial(c.name); $('#cAv').style.background = color(c.id);
  await renderMsgs(); renderList(); $('#txt').focus();
}
$('#back').onclick = () => { CUR = null; $('#main').classList.remove('inchat'); $('#chatv').hidden = true; $('#noconv').hidden = false; renderList(); };

async function renderMsgs() {
  const id = CUR; if (!id) return;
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
function stamp(m) { const s = document.createElement('small'); s.textContent = hhmm(m.ts) + (m.mine ? { sending: ' · enviando', sent: ' ✓', failed: ' · não enviada, toque para tentar de novo' }[m.status] || '' : ''); return s; }
async function msgEl(m, c, byId, answered) {
  const el = document.createElement('div');
  if (m.t === 'duelres') {
    const duel = byId.get(m.ref); const other = duel ? duel.score : null;
    const me = m.mine ? m.score : other, them = m.mine ? other : m.score;
    el.className = 'res';
    const w = me == null || them == null ? '' : me > them ? 'Você venceu' : me < them ? c.name + ' venceu' : 'Empate';
    el.innerHTML = `<span>Resultado · ${esc(Games.name(m.game))}</span><b>Você ${me ?? '?'} × ${them ?? '?'} ${esc(c.name)}</b><em>${esc(w)}</em>`;
    return el;
  }
  el.className = 'm ' + (m.mine ? 'me' : 'them');
  if (m.t === 'duel') {
    el.classList.add('duel');
    const done = answered.has(m.id);
    el.innerHTML = `<div class="dh">${Games.icon(m.game)}<div><b>Desafio · ${esc(Games.name(m.game))}</b><p>${m.mine ? `Você fez ${m.score} pontos e desafiou ${esc(c.name)}.` : `${esc(c.name)} fez ${m.score} pontos. Mesma partida pra você. Consegue bater?`}</p></div></div>` +
      (m.mine ? '' : `<button class="acc"${done ? ' disabled' : ''}>${done ? 'Desafio jogado' : 'Aceitar desafio'}</button>`);
    const b = el.querySelector('.acc');
    if (b && !done) b.onclick = () => Games.accept({ game: m.game, seed: m.seed, target: m.score, ref: m.id }, gameCtx(c));
  } else if (m.t === 'img') {
    const img = document.createElement('img'); img.alt = 'Foto'; img.loading = 'lazy';
    if (m.media) { img.src = await blobUrl(m.media.blob); if (m.media.w) { img.width = m.media.w; img.height = m.media.h; img.style.height = 'auto'; } }
    img.onclick = () => zoom(img.src); el.appendChild(img);
  } else {
    el.appendChild(document.createTextNode(m.text));
  }
  el.appendChild(stamp(m));
  if (m.mine && m.status === 'failed' && m.out) { el.style.cursor = 'pointer'; el.onclick = () => retry(m, c); }
  return el;
}
async function retry(m, c) { m.status = 'sending'; await put('msgs', m); renderMsgs(); try { await sendBody(c, m.out); m.status = 'sent'; delete m.out; } catch (e) { m.status = 'failed'; toast(e.message); } await put('msgs', m); renderMsgs(); }
function zoom(src) { const z = document.createElement('div'); z.id = 'zoom'; z.innerHTML = `<img src="${esc(src)}" alt="">`; z.onclick = () => z.remove(); document.body.appendChild(z); }

/* compor */
const txt = $('#txt');
txt.addEventListener('input', () => { txt.style.height = 'auto'; txt.style.height = Math.min(140, txt.scrollHeight) + 'px'; });
txt.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('#fSend').requestSubmit(); } });
$('#fSend').addEventListener('submit', async e => {
  e.preventDefault(); const v = txt.value.trim(); if (!v || !CUR) return;
  txt.value = ''; txt.style.height = 'auto';
  const c = await get('contacts', CUR); sendLocal(c, { t: 'msg', text: v.slice(0, 8000) });
});
$('#bPic').onclick = () => $('#fPic').click();
$('#fPic').onchange = async e => { const c = await get('contacts', CUR); for (const f of [...e.target.files].slice(0, 10)) await sendImage(c, f); e.target.value = ''; };
txt.addEventListener('paste', async e => { const f = [...(e.clipboardData?.files || [])].find(f => f.type.startsWith('image/')); if (f && CUR) { e.preventDefault(); sendImage(await get('contacts', CUR), f); } });

/* jogos */
function gameCtx(c) {
  return {
    peer: c.name,
    sendDuel: (game, score, seed) => sendLocal(c, { t: 'duel', game, seed, score }),
    finishDuel: (ch, score) => sendLocal(c, { t: 'duelres', game: ch.game, ref: ch.ref, score }),
  };
}
$('#bGames').onclick = async () => { const c = await get('contacts', CUR); if (c) Games.open(gameCtx(c)); };

/* ---------- diálogos ---------- */
function dialog(html) {
  const d = document.createElement('div'); d.className = 'dlg'; d.innerHTML = `<div class="card" role="dialog" aria-modal="true">${html}</div>`;
  d.addEventListener('click', e => { if (e.target === d || e.target.closest('[data-x]')) d.remove(); });
  document.body.appendChild(d); const f = d.querySelector('input,textarea'); if (f) f.focus(); return d;
}
$('#bNew').onclick = () => {
  const d = dialog(`<h3>Nova conversa</h3><form><label class="field"><span>Nome de usuário da pessoa</span><input class="inp" name="u" required autocomplete="off"></label><div class="erro"></div><div class="row"><button type="button" class="btn sec" data-x>Cancelar</button><button class="btn">Abrir conversa</button></div></form>`);
  d.querySelector('form').onsubmit = async e => {
    e.preventDefault(); const u = e.target.u.value.trim(), er = d.querySelector('.erro');
    if (u.toLowerCase() === ME.username.toLowerCase()) { er.textContent = 'Esse é você.'; return; }
    try {
      const rows = await devicesOf(u, true);
      if (!rows.length) { er.textContent = 'Não encontrei ninguém com esse nome.'; return; }
      const id = rows[0].user_id; const c = (await get('contacts', id)) || { id, name: u, unread: 0, last: Date.now(), preview: '' };
      await put('contacts', c); d.remove(); await renderList(); openChat(id);
    } catch { er.textContent = 'Sem conexão com o servidor.'; }
  };
};

$('#bCfg').onclick = () => {
  const d = dialog(`<h3>Ajustes</h3><p class="small">Conectado como <b>${esc(ME.username)}</b>${ME.admin ? ' · administrador' : ''}<br>Bag3r ${VERSAO}</p>
  <div style="display:flex;flex-direction:column;gap:8px;margin-top:12px">
  ${ME.admin ? '<button class="btn roxo" data-a="inv">Convites</button>' : ''}
  <button class="btn sec" data-a="bk">Fazer backup cifrado</button>
  <button class="btn sec" data-a="rs">Restaurar backup</button>
  <button class="btn sec" data-a="out">Sair desta conta</button>
  <button class="btn" data-x>Fechar</button></div>`);
  d.onclick = e => { const a = e.target.dataset.a; if (!a) return; d.remove(); ({ inv: invites, bk: backupDialog, rs: restoreDialog, out: logout })[a](); };
};
async function logout() { try { if (CH) await sb.removeChannel(CH); await sb.auth.signOut(); } catch {} location.reload(); }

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

/* ---------- início ---------- */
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
