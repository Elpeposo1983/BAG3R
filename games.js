// Jogos do Bag3r: janela flutuante por cima da conversa, com modo desafio.
(()=>{
const CSS=`#gw{position:fixed;top:66px;left:50%;transform:translateX(-50%);width:min(372px,94vw);max-height:calc(100dvh - 150px);display:flex;flex-direction:column;background:#1c1733;color:#f3efff;border-radius:18px;box-shadow:0 18px 50px rgba(0,0,0,.45),0 0 0 1px #3a3163;z-index:10;overflow:hidden}
#gw[hidden],#gw.min{display:none}
#ghead{display:flex;align-items:center;gap:6px;padding:7px 7px 7px 12px;background:#2a2250;cursor:grab;touch-action:none;user-select:none}
#ghead .grip{width:18px;height:18px;opacity:.5;flex:none}
#gtitle{font-size:16px;margin:0;flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#gscore{font-weight:800;color:#ffd23f;font-size:14px;white-space:nowrap}
#gw .gib{width:40px;height:40px;border:0;border-radius:10px;background:#3a3168;color:#fff;font-weight:800;font-size:17px;display:grid;place-items:center;flex:none}
#gw .gib[hidden]{display:none}
#gbody{position:relative;padding:12px;overflow:auto;display:flex;flex-direction:column;align-items:center;gap:10px;min-height:200px}
#gw .menu{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;width:100%}
#gw .tile{display:flex;flex-direction:column;align-items:flex-start;gap:1px;padding:12px;border:0;border-radius:14px;color:#fff;text-align:left;background:var(--tc);box-shadow:inset 0 -4px 0 rgba(0,0,0,.25)}
#gw .tile:last-child{grid-column:1/-1}
#gw .tile svg{width:42px;height:42px;margin-bottom:6px}
#gw .tile b{font-size:17px}
#gw .tile span{font-size:13px;opacity:.9;line-height:1.3}
#gw .tile em{font-style:normal;font-size:13px;margin-top:5px;color:#ffd23f;font-weight:700}
#gw .t-tetris{--tc:#5b3fd1}
#gw .t-snake{--tc:#1d8a54}
#gw .t-g2048{--tc:#c2611b}
#gw .t-memo{--tc:#b3387a}
#gw .t-mole{--tc:#7a5a2e}
#gw .cv{display:block;border-radius:10px;touch-action:none}
#gw .sq{width:min(100%,300px);height:auto;aspect-ratio:1}
#gw .tall{height:min(320px,44dvh);width:auto;aspect-ratio:1/2}
#gw .tw{display:flex;gap:12px;align-items:flex-start}
#gw .side{display:flex;flex-direction:column;gap:6px;font-size:13px;color:#c8bff0}
#gw .side canvas{background:#120f22;border-radius:8px}
#gw .side b{color:#fff}
#gw .pad{display:flex;gap:8px;justify-content:center;flex-wrap:wrap}
#gw .pad button{width:54px;height:46px;border:0;border-radius:12px;background:#3a3168;color:#fff;font-size:20px;touch-action:manipulation;box-shadow:inset 0 -3px 0 rgba(0,0,0,.3)}
#gw .pad button:active{background:#5b3fd1}
#gw .b48{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px;width:min(100%,290px);aspect-ratio:1;background:#120f22;padding:6px;border-radius:12px;touch-action:none}
#gw .b48 div{display:grid;place-items:center;border-radius:8px;font-weight:800;font-size:clamp(16px,6vw,25px);color:#1c1733}
#gw .mem{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;width:min(100%,300px)}
#gw .card{aspect-ratio:1;border:0;border-radius:10px;background:#5b3fd1;font-size:28px;box-shadow:inset 0 -4px 0 rgba(0,0,0,.25);transition:background .2s}
#gw .card span{opacity:0;transition:opacity .2s}
#gw .card.up{background:#f3efff}
#gw .card.up span{opacity:1}
#gw .card.ok{background:#c9f5d8}
#gw .holes{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;width:min(100%,290px);padding:14px;background:#3f7d2f;border-radius:14px}
#gw .hole{position:relative;aspect-ratio:1;border:0;border-radius:50%;background:radial-gradient(ellipse at 50% 72%,#1a0f06 52%,#5a3818 54%,#3f7d2f 70%);overflow:hidden;touch-action:manipulation;padding:0}
#gw .mo{position:absolute;left:20%;width:60%;height:66%;bottom:-80%;background:#8a5a32;border-radius:50% 50% 30% 30%;transition:bottom .12s}
#gw .mo::before,#gw .mo::after{content:"";position:absolute;top:30%;width:12%;height:14%;border-radius:50%;background:#111;left:28%}
#gw .mo::after{left:60%}
#gw .mo i{position:absolute;left:38%;top:48%;width:24%;height:16%;border-radius:50%;background:#ff9bb0}
#gw .hole.up .mo{bottom:6%}
#gw .hole.hit .mo{background:#c0392b;bottom:-30%}
#gw .hint{margin:0;font-size:14px;color:#c8bff0;text-align:center}
#gw .ov{position:absolute;inset:0;background:rgba(18,15,34,.92);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;text-align:center;padding:16px}
#gw .ov b{font-size:28px;color:#ffd23f;line-height:1.1}
#gw .ov div{display:flex;flex-wrap:wrap;gap:8px;justify-content:center;margin-top:6px}
#gw .ov button{min-height:44px;padding:0 14px;border:0;border-radius:12px;background:#ffd23f;color:#1c1733;font-weight:800;font-size:15px}
#gw .ov button+button{background:#3a3168;color:#fff}
#pill{position:fixed;right:14px;bottom:86px;display:flex;align-items:center;gap:8px;min-height:46px;padding:0 16px;border:0;border-radius:999px;background:#1c1733;color:#fff;font-weight:700;font-size:14px;box-shadow:0 8px 24px rgba(0,0,0,.4);z-index:10}
#pill[hidden]{display:none}
#gw .seg{display:flex;width:100%;background:#120f22;border-radius:12px;padding:4px;gap:4px}
#gw .seg button{flex:1;min-height:40px;border:0;border-radius:9px;background:none;color:#c8bff0;font-weight:800;font-size:14px}
#gw .seg button[aria-selected=true]{background:#ffd23f;color:#1c1733}
#gw .goal{width:100%;text-align:center;font-size:14px;background:#2a2250;border-radius:10px;padding:6px 10px;color:#e6defc}
#gw .goal b{color:#ffd23f}
#pill i{font-style:normal;color:#ffd23f}
#pill small{opacity:.7;font-size:13px}`;
const st=document.createElement('style');st.textContent=CSS;document.head.appendChild(st);
const wrap=document.createElement('div');
wrap.innerHTML=`<section id="gw" hidden aria-label="Janela de jogos">
  <div id="ghead">
    <svg class="grip" viewBox="0 0 18 18" fill="currentColor"><circle cx="6" cy="4" r="1.5"/><circle cx="12" cy="4" r="1.5"/><circle cx="6" cy="9" r="1.5"/><circle cx="12" cy="9" r="1.5"/><circle cx="6" cy="14" r="1.5"/><circle cx="12" cy="14" r="1.5"/></svg>
    <button class="gib" id="gback" hidden aria-label="Voltar aos jogos">‹</button>
    <h2 id="gtitle">Jogos do Bag3r</h2><span id="gscore"></span>
    <button class="gib" id="gmin" aria-label="Minimizar">–</button>
    <button class="gib" id="gclose" aria-label="Fechar">×</button>
  </div>
  <div id="gbody"></div>
</section>
<button id="pill" hidden><b>Jogos</b><i></i><small>pausado · toque para voltar</small></button>`;
document.body.append(...wrap.children);
const $=s=>document.querySelector(s);
const W=$('#gw'),B=$('#gbody'),T=$('#gtitle'),S=$('#gscore'),PILL=$('#pill');
let PAUSED=false,ALIVE=false,cur=null,curId=null,timers=[],RNG=Math.random,CH=null,CTX={peer:'contato'},MODE='solo';
const rnd=n=>Math.floor(RNG()*n),rr=n=>Math.floor(Math.random()*n);
const seeded=a=>()=>{a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296};
let recs={};try{recs=JSON.parse(localStorage.getItem('bag3r-rec')||'{}')||{}}catch(e){}
const saveRec=()=>{try{localStorage.setItem('bag3r-rec',JSON.stringify(recs))}catch(e){}};
const every=(fn,ms)=>timers.push(setInterval(()=>{if(!PAUSED)fn()},ms));
const clearT=()=>{timers.forEach(clearInterval);timers=[]};
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function setScore(n){S.textContent=n+' pts';PILL.querySelector('i').textContent=n+' pts'}
const ICON={
tetris:'<svg viewBox="0 0 44 44"><g fill="#ffd23f"><rect x="4" y="22" width="11" height="11" rx="2"/><rect x="16" y="22" width="11" height="11" rx="2"/><rect x="16" y="10" width="11" height="11" rx="2"/><rect x="28" y="22" width="11" height="11" rx="2"/></g></svg>',
snake:'<svg viewBox="0 0 44 44" fill="none"><path d="M6 34h14V20h16V10" stroke="#b8ff6a" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/><circle cx="36" cy="34" r="4" fill="#ff5a3c"/></svg>',
g2048:'<svg viewBox="0 0 44 44"><rect x="3" y="6" width="38" height="32" rx="7" fill="#ffd23f"/><text x="22" y="27" text-anchor="middle" font-size="13" font-weight="800" fill="#1c1733" font-family="Nunito,sans-serif">2048</text></svg>',
memo:'<svg viewBox="0 0 44 44"><rect x="4" y="9" width="17" height="26" rx="3" fill="#f3efff" transform="rotate(-8 12 22)"/><rect x="22" y="9" width="17" height="26" rx="3" fill="#ffd23f" transform="rotate(8 30 22)"/></svg>',
mole:'<svg viewBox="0 0 44 44"><ellipse cx="22" cy="38" rx="18" ry="5" fill="#2a1808"/><path d="M10 38V22a12 12 0 0 1 24 0v16z" fill="#c08a58"/><circle cx="17" cy="21" r="2" fill="#111"/><circle cx="27" cy="21" r="2" fill="#111"/><ellipse cx="22" cy="27" rx="3" ry="2.2" fill="#ff9bb0"/></svg>'};
const GAMES={tetris:{name:'Tetris',desc:'Encaixe as peças e feche linhas',run:tetris},snake:{name:'Cobrinha',desc:'Coma e cresça sem bater',run:snake},g2048:{name:'2048',desc:'Junte números iguais',run:g2048},memo:{name:'Memória',desc:'Ache os 8 pares',run:memo},mole:{name:'Toupeira',desc:'Acerte o máximo que puder em 30 segundos',run:mole}};

function menu(){clearT();cur=null;curId=null;CH=null;ALIVE=false;T.textContent='Jogos do Bag3r';S.textContent='';$('#gback').hidden=true;PILL.querySelector('b').textContent='Jogos';PILL.querySelector('i').textContent='';
const pn=esc(CTX.peer);if(!CTX.sendDuel)MODE='solo';
B.innerHTML=(CTX.sendDuel?'':'<!--')+`<div class="seg" role="tablist"><button data-m="solo" aria-selected="${MODE=='solo'}">Jogar sozinho</button><button data-m="duel" aria-selected="${MODE=='duel'}">Desafiar ${pn}</button></div>`+(CTX.sendDuel?'':'-->')+
(MODE=='duel'?`<p class="hint">Você joga primeiro. ${pn} recebe a mesma partida, com as mesmas peças e cartas, e tenta bater sua pontuação.</p>`:'')+
'<div class="menu">'+Object.entries(GAMES).map(([k,g])=>`<button class="tile t-${k}" data-g="${k}">${ICON[k]}<b>${g.name}</b><span>${MODE=='duel'?'Desafiar neste jogo':g.desc}</span><em>Recorde: ${recs[k]||0}</em></button>`).join('')+'</div>';
B.querySelectorAll('[data-m]').forEach(b=>b.onclick=()=>{MODE=b.dataset.m;menu()});
B.querySelectorAll('[data-g]').forEach(b=>b.onclick=()=>play(b.dataset.g,MODE=='duel'?{from:'me',seed:rr(1e9)}:null))}
function play(id,ch){clearT();curId=id;CH=ch||null;RNG=CH?seeded(CH.seed):Math.random;PAUSED=false;ALIVE=true;$('#gback').hidden=false;T.textContent=(CH?'Desafio · ':'')+GAMES[id].name;PILL.querySelector('b').textContent=GAMES[id].name;B.innerHTML='';setScore(0);
if(CH){const d=el('goal');d.innerHTML=CH.from=='them'?`Meta de ${esc(CTX.peer)}: <b>${CH.target} pts</b>`:`Desafio: ${esc(CTX.peer)} vai jogar esta mesma partida depois`}
cur=GAMES[id].run()||{}}
function over(id,sc){if(!ALIVE)return;ALIVE=false;clearT();const old=recs[id]||0,nr=sc>old;if(nr){recs[id]=sc;saveRec()}
const o=document.createElement('div'),ch=CH,g=GAMES[id].name,pn=esc(CTX.peer);o.className='ov';
if(ch&&ch.from=='them'){const r=sc>ch.target?'win':sc<ch.target?'lose':'tie';
o.innerHTML=`<b>${{win:'Você venceu!',lose:pn+' venceu',tie:'Empate!'}[r]}</b><span>Você ${sc} × ${ch.target} ${pn}</span><div><button data-a="rev">Pedir revanche</button><button data-a="menu">Outros jogos</button></div>`;
try{CTX.finishDuel&&CTX.finishDuel(ch,sc)}catch(e){console.error(e)}}
else if(ch){o.innerHTML=`<b>Desafio enviado</b><span>Você fez ${sc} pontos no ${g}. Agora é a vez de ${pn}.</span><div><button data-a="menu">Outros jogos</button></div>`;
try{CTX.sendDuel&&CTX.sendDuel(id,sc,ch.seed)}catch(e){console.error(e)}}
else o.innerHTML=`<b>${nr?'Novo recorde!':'Fim de jogo'}</b><span>${sc} pontos · recorde ${Math.max(sc,old)}</span><div><button data-a="again">Jogar de novo</button>${CTX.sendDuel?`<button data-a="duel">Desafiar ${pn}</button>`:''}<button data-a="menu">Outros jogos</button></div>`;
B.appendChild(o);
o.onclick=e=>{const a=e.target.dataset.a;if(a=='again')play(id);else if(a=='menu')menu();else if(a=='duel'||a=='rev')play(id,{from:'me',seed:rr(1e9)})}}
function show(){W.hidden=false;W.classList.remove('min');PILL.hidden=true;PAUSED=false}
function close(){clearT();ALIVE=false;W.hidden=true;PILL.hidden=true;W.classList.remove('min')}
$('#gclose').onclick=close;
$('#gmin').onclick=()=>{W.classList.add('min');PAUSED=true;PILL.hidden=false};
PILL.onclick=show;$('#gback').onclick=menu;
const H=$('#ghead');let dr=null;
H.addEventListener('pointerdown',e=>{if(e.target.closest('button'))return;const r=W.getBoundingClientRect();dr={dx:e.clientX-r.left,dy:e.clientY-r.top};H.setPointerCapture(e.pointerId)});
H.addEventListener('pointermove',e=>{if(!dr)return;const r=W.getBoundingClientRect();W.style.transform='none';W.style.left=Math.min(innerWidth-80,Math.max(80-r.width,e.clientX-dr.dx))+'px';W.style.top=Math.min(innerHeight-60,Math.max(0,e.clientY-dr.dy))+'px'});
H.addEventListener('pointerup',()=>dr=null);H.addEventListener('pointercancel',()=>dr=null);
document.addEventListener('keydown',e=>{if(/INPUT|TEXTAREA/.test(e.target.tagName)||!cur||!cur.key||!ALIVE||PAUSED||W.hidden)return;const k={ArrowLeft:'L',ArrowRight:'R',ArrowUp:'U',ArrowDown:'D',a:'L',d:'R',w:'U',s:'D',' ':'S'}[e.key];if(k){e.preventDefault();cur.key(k)}});
window.Games={
  icon:id=>ICON[id]||'',name:id=>(GAMES[id]||{}).name||id,
  open(ctx){CTX=ctx||CTX;if(W.classList.contains('min')){show();return}if(W.hidden||!ALIVE){show();menu()}},
  accept(ch,ctx){CTX=ctx||CTX;show();play(ch.game,{from:'them',seed:ch.seed,target:ch.target,ref:ch.ref,game:ch.game})},
  close};
/* utilidades */
function swipe(el,cb){let sx=null,sy=0;el.addEventListener('pointerdown',e=>{sx=e.clientX;sy=e.clientY});el.addEventListener('pointerup',e=>{if(sx==null||!ALIVE||PAUSED)return;const dx=e.clientX-sx,dy=e.clientY-sy;sx=null;if(Math.max(Math.abs(dx),Math.abs(dy))<22)return cb('T');cb(Math.abs(dx)>Math.abs(dy)?(dx>0?'R':'L'):(dy>0?'D':'U'))})}
function pad(keys){const d=document.createElement('div');d.className='pad';d.innerHTML=keys.map(([k,l,a])=>`<button data-k="${k}" aria-label="${a}">${l}</button>`).join('');d.onclick=e=>{const b=e.target.closest('[data-k]');if(b&&cur&&cur.key&&ALIVE&&!PAUSED)cur.key(b.dataset.k)};B.appendChild(d)}
function el(cls,tag){const d=document.createElement(tag||'div');d.className=cls;B.appendChild(d);return d}
const ARROWS=[['L','◀','Esquerda'],['U','▲','Cima'],['D','▼','Baixo'],['R','▶','Direita']];

/* Cobrinha */
function snake(){const N=16,Z=20,c=el('cv sq','canvas');c.width=c.height=N*Z;const x=c.getContext('2d');
let s=[{x:8,y:8},{x:7,y:8},{x:6,y:8}],d={x:1,y:0},nd=d,sc=0;
const DIR={L:{x:-1,y:0},R:{x:1,y:0},U:{x:0,y:-1},D:{x:0,y:1}};
const food=()=>{let p;do{p={x:rnd(N),y:rnd(N)}}while(s.some(q=>q.x==p.x&&q.y==p.y));return p};let f=food();
function draw(){x.fillStyle='#13241a';x.fillRect(0,0,N*Z,N*Z);x.fillStyle='#1a2f22';for(let i=0;i<N;i++)for(let j=(i%2);j<N;j+=2)x.fillRect(i*Z,j*Z,Z,Z);
x.fillStyle='#ff5a3c';x.beginPath();x.arc(f.x*Z+Z/2,f.y*Z+Z/2,Z/2-3,0,7);x.fill();
s.forEach((p,i)=>{x.fillStyle=i?'#4fd67f':'#b8ff6a';x.beginPath();x.roundRect?x.roundRect(p.x*Z+1,p.y*Z+1,Z-2,Z-2,6):x.rect(p.x*Z+1,p.y*Z+1,Z-2,Z-2);x.fill()})}
every(()=>{d=nd;const h={x:s[0].x+d.x,y:s[0].y+d.y};if(h.x<0||h.y<0||h.x>=N||h.y>=N||s.some(q=>q.x==h.x&&q.y==h.y))return over('snake',sc);
s.unshift(h);if(h.x==f.x&&h.y==f.y){sc+=10;setScore(sc);f=food()}else s.pop();draw()},130);
draw();pad(ARROWS);el('hint','p').textContent='Deslize na tela ou use as setas';
const key=k=>{const v=DIR[k];if(v&&(v.x!=-d.x||v.y!=-d.y))nd=v};swipe(c,key);return{key}}

/* Tetris */
function tetris(){const C=10,R=20,Z=16,wrap=el('tw'),c=document.createElement('canvas');c.className='cv tall';c.width=C*Z;c.height=R*Z;wrap.appendChild(c);
const side=document.createElement('div');side.className='side';side.innerHTML='<span>Próxima</span><canvas width="64" height="64"></canvas><span>Nível <b class="lv">1</b></span><span>Linhas <b class="ln">0</b></span>';wrap.appendChild(side);
const x=c.getContext('2d'),nx=side.querySelector('canvas').getContext('2d');
const P=[[[1,1,1,1]],[[1,1],[1,1]],[[0,1,0],[1,1,1]],[[0,1,1],[1,1,0]],[[1,1,0],[0,1,1]],[[1,0,0],[1,1,1]],[[0,0,1],[1,1,1]]];
const COL=['#3fd0e8','#ffd23f','#b45cff','#4fd67f','#ff5a3c','#3f7bff','#ff9f2e'];
const rot=m=>m[0].map((_,i)=>m.map(r=>r[i]).reverse());
const bd=Array.from({length:R},()=>Array(C).fill(0));
let sc=0,lines=0,acc=0,nextI=rnd(7),p=null;
const lvl=()=>1+Math.floor(lines/10);
const fits=(m,px,py)=>m.every((r,j)=>r.every((v,i)=>!v||(px+i>=0&&px+i<C&&py+j<R&&(py+j<0||!bd[py+j][px+i]))));
function cell(i,y,col){x.fillStyle=col;x.fillRect(i*Z+1,y*Z+1,Z-2,Z-2);x.fillStyle='rgba(255,255,255,.3)';x.fillRect(i*Z+1,y*Z+1,Z-2,3)}
function draw(){x.fillStyle='#120f22';x.fillRect(0,0,C*Z,R*Z);x.fillStyle='#1a1631';for(let i=1;i<C;i++)x.fillRect(i*Z,0,1,R*Z);
bd.forEach((r,y)=>r.forEach((v,i)=>{if(v)cell(i,y,COL[v-1])}));
if(p){let gy=p.y;while(fits(p.m,p.x,gy+1))gy++;x.fillStyle='rgba(255,255,255,.13)';p.m.forEach((r,j)=>r.forEach((v,i)=>{if(v)x.fillRect((p.x+i)*Z+1,(gy+j)*Z+1,Z-2,Z-2)}));p.m.forEach((r,j)=>r.forEach((v,i)=>{if(v)cell(p.x+i,p.y+j,COL[p.c-1])}))}}
function drawNext(){nx.clearRect(0,0,64,64);const m=P[nextI],ox=(64-m[0].length*14)/2,oy=(64-m.length*14)/2;nx.fillStyle=COL[nextI];m.forEach((r,j)=>r.forEach((v,i)=>{if(v)nx.fillRect(ox+i*14+1,oy+j*14+1,12,12)}))}
function spawn(){const i=nextI;nextI=rnd(7);p={m:P[i],c:i+1,x:Math.floor((C-P[i][0].length)/2),y:0};drawNext();if(!fits(p.m,p.x,p.y)){draw();over('tetris',sc);return false}return true}
function lock(){p.m.forEach((r,j)=>r.forEach((v,i)=>{if(v&&p.y+j>=0)bd[p.y+j][p.x+i]=p.c}));let n=0;
for(let y=R-1;y>=0;y--){if(bd[y].every(v=>v)){bd.splice(y,1);bd.unshift(Array(C).fill(0));n++;y++}}
if(n){sc+=[0,100,300,500,800][n]*lvl();lines+=n;side.querySelector('.ln').textContent=lines;side.querySelector('.lv').textContent=lvl();setScore(sc)}spawn()}
function down(){if(fits(p.m,p.x,p.y+1)){p.y++;return true}lock();return false}
spawn();draw();
every(()=>{acc+=50;if(acc>=Math.max(90,600-(lvl()-1)*55)){acc=0;down();if(ALIVE)draw()}},50);
pad([['L','◀','Esquerda'],['U','⟳','Girar'],['R','▶','Direita'],['D','▼','Descer'],['S','⤓','Soltar']]);
el('hint','p').textContent='Toque na peça para girar, deslize para baixo para soltar';
const key=k=>{if(!ALIVE)return;if(k=='L'&&fits(p.m,p.x-1,p.y))p.x--;else if(k=='R'&&fits(p.m,p.x+1,p.y))p.x++;
else if(k=='U'||k=='T'){const m=rot(p.m);for(const dx of[0,-1,1,-2,2])if(fits(m,p.x+dx,p.y)){p.m=m;p.x+=dx;break}}
else if(k=='D'){if(down()){sc+=1;setScore(sc)}}else if(k=='S'){while(ALIVE&&down())sc+=2;setScore(sc)}if(ALIVE)draw()};
swipe(c,k=>key(k=='D'?'S':k));return{key}}

/* 2048 */
function g2048(){let g=Array(16).fill(0),sc=0;const b=el('b48');
const add=()=>{const e=g.map((v,i)=>v?-1:i).filter(i=>i>=0);if(e.length)g[e[rnd(e.length)]]=RNG()<.9?2:4};
const L={L:[[0,1,2,3],[4,5,6,7],[8,9,10,11],[12,13,14,15]]};L.R=L.L.map(r=>[...r].reverse());L.U=[0,1,2,3].map(c=>[c,c+4,c+8,c+12]);L.D=L.U.map(r=>[...r].reverse());
const col=v=>v?`hsl(${(Math.log2(v)*32+20)%360} 85% ${Math.max(48,78-Math.log2(v)*2.5)}%)`:'#2a2445';
const stuck=()=>!g.includes(0)&&g.every((v,i)=>(i%4==3||v!=g[i+1])&&(i>11||v!=g[i+4]));
function draw(){b.innerHTML=g.map(v=>`<div style="background:${col(v)}">${v||''}</div>`).join('')}
function mv(k){const idx=L[k];if(!idx||!ALIVE)return;let ch=false;
idx.forEach(line=>{const a=line.map(i=>g[i]).filter(v=>v),o=[];for(let i=0;i<a.length;i++){if(a[i]==a[i+1]){o.push(a[i]*2);sc+=a[i]*2;i++}else o.push(a[i])}while(o.length<4)o.push(0);line.forEach((i,n)=>{if(g[i]!=o[n])ch=true;g[i]=o[n]})});
if(ch){add();setScore(sc);draw();if(stuck())over('g2048',sc)}}
add();add();draw();swipe(b,mv);pad(ARROWS);el('hint','p').textContent='Deslize para juntar os números';return{key:mv}}

/* Memória */
function memo(){const SY=['🍕','🚀','🎸','🐙','🌵','⚽','🍉','🦊'];const cards=[...SY,...SY];for(let i=cards.length-1;i>0;i--){const j=rnd(i+1);[cards[i],cards[j]]=[cards[j],cards[i]]}let open=[],found=0,miss=0,lock=false;
const m=el('mem');m.innerHTML=cards.map((s,i)=>`<button class="card" data-i="${i}" aria-label="Carta ${i+1}"><span>${s}</span></button>`).join('');
const info=el('hint','p');info.textContent='Toque nas cartas para virar';const pts=()=>Math.max(0,found*100-miss*10);
m.onclick=e=>{const b=e.target.closest('.card');if(!b||lock||!ALIVE||PAUSED||b.classList.contains('up'))return;b.classList.add('up');open.push(b);
if(open.length==2){const[a,c]=open;if(cards[a.dataset.i]==cards[c.dataset.i]){a.classList.add('ok');c.classList.add('ok');open=[];found++;setScore(pts());if(found==8)setTimeout(()=>over('memo',pts()),500)}
else{miss++;lock=true;setScore(pts());setTimeout(()=>{a.classList.remove('up');c.classList.remove('up');open=[];lock=false},800)}info.textContent=`Pares: ${found}/8 · Erros: ${miss}`}};return{}}

/* Toupeira */
function mole(){let sc=0,t=30,up=-1,tick=0;const h=el('holes');h.innerHTML=Array.from({length:9},(_,i)=>`<button class="hole" aria-label="Buraco ${i+1}"><span class="mo"><i></i></span></button>`).join('');
const info=el('hint','p'),show=()=>info.textContent=`Tempo: ${t}s`;show();const hs=h.querySelectorAll('.hole');
every(()=>{t--;show();if(t<=0){hs.forEach(x=>x.classList.remove('up'));over('mole',sc)}},1000);
every(()=>{tick+=100;if(tick>=Math.max(450,900-(30-t)*15)){tick=0;hs.forEach(x=>x.classList.remove('up','hit'));let n;do n=rnd(9);while(n==up);up=n;hs[n].classList.add('up')}},100);
h.addEventListener('pointerdown',e=>{const x=e.target.closest('.hole');if(!x||!ALIVE||PAUSED)return;if(x.classList.contains('up')&&!x.classList.contains('hit')){x.classList.add('hit');sc+=10;setScore(sc)}});return{}}
})();
