import * as net from './net.js';

const $ = id => document.getElementById(id);
const LV_NAME = { 1: '邊緣拼圖', 2: '四色交錯', 3: '旋轉鬼腳圖' };
const fmt = ms => { const s = Math.max(0, ms) / 1000; return `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`; };
let state = { status: 'lobby', round: 1, level: 1 }, players = [], unwatch = null, seen = new Set();

// QR code：指向上一層的玩家頁
const gameUrl = new URL('./', import.meta.url).href;
$('url').textContent = gameUrl;
const qr = qrcode(0, 'M');
qr.addData(gameUrl); qr.make();
$('qr').innerHTML = qr.createSvgTag({ cellSize: 8, margin: 0, scalable: true });

function row(rank, name, main, sub, key) {
  const li = document.createElement('li');
  li.innerHTML = '<span class="rk"></span><span class="nm"></span><span class="tt"></span>';
  li.children[0].textContent = rank;
  li.children[1].textContent = name;
  li.children[2].textContent = main;
  if (sub) { const s = document.createElement('small'); s.textContent = sub; li.children[2].appendChild(s); }
  if (key && !seen.has(key)) { li.classList.add('new'); seen.add(key); }
  return li;
}
function fill(ul, items, emptyText) {
  ul.innerHTML = '';
  if (!items.length) { const e = document.createElement('div'); e.className = 'empty'; e.textContent = emptyText; ul.appendChild(e); }
  items.forEach(li => ul.appendChild(li));
}

function render() {
  const L = state.level || 1, key = `l${L}Ms`;
  // 本關排名
  const done = players.filter(p => p[key] != null).sort((a, b) => a[key] - b[key]);
  fill($('lbLevel'), done.slice(0, 8).map((p, i) => row(i + 1, p.name, fmt(p[key]), '', `${L}-${p.id}`)),
    state.status === 'lobby' ? '按「開始本關」後，完成的人會出現在這裡' : '還沒有人完成…');
  // 累計總排名：先比完成關數，再比總時間
  const tot = players.map(p => {
    const ts = [1, 2, 3].filter(n => n <= L && p[`l${n}Ms`] != null).map(n => p[`l${n}Ms`]);
    return { p, n: ts.length, sum: ts.reduce((a, b) => a + b, 0) };
  }).filter(x => x.n > 0).sort((a, b) => b.n - a.n || a.sum - b.sum);
  fill($('lbTotal'), tot.slice(0, 8).map((x, i) => row(i + 1, x.p.name, fmt(x.sum), x.n < L ? `完成 ${x.n}/${L} 關` : '')),
    '完成第一關後開始累計');
  // 統計與進度
  const playing = players.filter(p => p.stage === `L${L}` || p.stage === `L${L}R`);
  $('nJoined').textContent = players.length;
  $('nPlaying').textContent = playing.length;
  $('nDone').textContent = done.length;
  const chips = $('chips');
  chips.innerHTML = '';
  const label = p => {
    if (p[key] != null) return ['fin', '完成'];
    if (p.stage === `L${L}R`) return ['play', L === 2 ? '讀單字' : '讀口令'];
    if (p.stage === `L${L}`) return ['play', '進行中'];
    if (p.stage === `X${L}`) return ['dnf', '未完成'];
    return ['', '等待'];
  };
  players.filter(p => p[key] == null).forEach(p => {
    const [cls, t] = label(p);
    const ch = document.createElement('span');
    ch.className = 'chip ' + cls; ch.textContent = p.name;
    const i = document.createElement('i'); i.textContent = t; ch.appendChild(i);
    chips.appendChild(ch);
  });
}

function onState(s) {
  const roundChanged = !unwatch || s.round !== state.round;
  state = { level: 1, ...s };
  const L = state.level;
  $('lvTag').textContent = `第 ${L} 關`;
  $('lvTag').className = 'lvtag l' + L;
  $('lvName').textContent = LV_NAME[L];
  const pill = $('statePill');
  pill.textContent = { lobby: '等待開始', running: '進行中', ended: '本關結束' }[state.status] || state.status;
  pill.className = 'state-pill ' + state.status;
  $('startBtn').disabled = state.status === 'running';
  $('endBtn').disabled = state.status !== 'running';
  $('nextBtn').disabled = L >= 3 || state.status === 'running';
  if (roundChanged) {
    if (unwatch) unwatch();
    seen = new Set();
    unwatch = net.watchPlayers(state.round, ps => { players = ps; render(); });
  }
  render();
}

const set = patch => net.setState({ round: state.round, level: state.level, status: state.status, ...patch })
  .catch(e => alert('寫入失敗：' + (e.code || e.message)));
$('startBtn').onclick = () => set({ status: 'running' });
$('endBtn').onclick = () => set({ status: 'ended' });
$('nextBtn').onclick = () => set({ level: state.level + 1, status: 'lobby' });
$('newBtn').onclick = () => {
  if (!confirm('開始新一輪？排行榜會清空，所有玩家要重新加入。')) return;
  set({ status: 'lobby', level: 1, round: (state.round || 1) + 1 });
};

(async () => {
  try { await net.init(); } catch (e) { console.error(e); }
  if (!net.online) $('offlineNote').classList.remove('hidden');
  net.watchState(onState);
})();
