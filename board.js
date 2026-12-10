import * as net from './net.js?v=20261210e';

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

let view = 'level', viewAuto = true;   // 顯示本關或累計；主持人可手動切換

function rowEl(cls, rank, name, time, sub, key) {
  const li = document.createElement('div');
  li.className = 'rk-row ' + cls;
  li.innerHTML = '<span class="rk"></span><span class="nm"></span><span class="tt"></span>';
  li.children[0].textContent = rank;
  li.children[1].textContent = name;
  li.children[2].textContent = time;
  if (sub) { const s = document.createElement('small'); s.textContent = sub; li.children[2].appendChild(s); li.classList.add('has-sub'); }
  if (key && !seen.has(key)) { li.classList.add('new'); seen.add(key); }
  return li;
}

// 依名次分三區：前 3 名頒獎台、4–10 名、11 名以後小字多欄
function drawRanking(items, emptyText) {
  const box = $('ranking');
  box.innerHTML = '';
  if (!items.length) { const e = document.createElement('div'); e.className = 'empty'; e.textContent = emptyText; box.appendChild(e); return; }
  const zones = [['podium', 0, 3], ['mid', 3, 10], ['rest', 10, Infinity]];
  for (const [cls, a, b] of zones) {
    const part = items.slice(a, b);
    if (!part.length) continue;
    const z = document.createElement('div');
    z.className = 'zone ' + cls;
    part.forEach((it, k) => z.appendChild(rowEl(cls === 'podium' ? 'p' + (k + 1) : '', a + k + 1, it.name, it.time, it.sub, it.key)));
    box.appendChild(z);
  }
}

function render() {
  const L = state.level || 1, key = `l${L}Ms`, dnfKey = `dnf${L}`;
  if (viewAuto) view = (L === 3 && state.status === 'ended') ? 'total' : 'level';
  $('tabLevel').classList.toggle('on', view === 'level');
  $('tabTotal').classList.toggle('on', view === 'total');
  const finished = players.filter(p => p[key] != null && !p[dnfKey]).sort((a, b) => a[key] - b[key]);
  const dnf = players.filter(p => p[key] != null && p[dnfKey]).sort((a, b) => a[key] - b[key]);
  if (view === 'level') {
    $('rankTitle').innerHTML = `<i class="ic ic-trophy"></i>第 ${L} 關排名`;
    drawRanking([...finished, ...dnf].map(p => ({ name: p.name, time: fmt(p[key]), sub: p[dnfKey] ? '未完成' : '', key: `${L}-${p.id}` })),
      state.status === 'lobby' ? '按「開始本關」後，完成的人會出現在這裡' : '還沒有人完成…');
  } else {
    $('rankTitle').innerHTML = `<i class="ic ic-medal"></i>累計總排名（第 1～${L} 關）`;
    // 先比玩過幾關，再比「未完成」的關數，最後比總時間
    const tot = players.map(p => {
      const lv = [1, 2, 3].filter(n => n <= L && p[`l${n}Ms`] != null);
      return { p, n: lv.length, d: lv.filter(n => p[`dnf${n}`]).length, sum: lv.reduce((s, n) => s + p[`l${n}Ms`], 0) };
    }).filter(x => x.n > 0).sort((a, b) => b.n - a.n || a.d - b.d || a.sum - b.sum);
    drawRanking(tot.map(x => ({ name: x.p.name, time: fmt(x.sum),
      sub: [x.n < L ? `玩了 ${x.n}/${L} 關` : '', x.d ? `${x.d} 關未完成` : ''].filter(Boolean).join('，') })), '完成第一關後開始累計');
  }
  const playing = players.filter(p => p[key] == null && (p.stage === `L${L}` || p.stage === `L${L}R`));
  $('nJoined').textContent = players.length;
  $('nPlaying').textContent = playing.length;
  $('nDone').textContent = finished.length;
  const chips = $('chips');
  chips.innerHTML = '';
  for (const p of players.filter(p => p[key] == null)) {
    const t = p.stage === `L${L}R` ? (L === 2 ? '讀單字' : '讀口令') : p.stage === `L${L}` ? '進行中' : '等待';
    const ch = document.createElement('span');
    ch.className = 'chip ' + (t === '等待' ? '' : 'play'); ch.textContent = p.name;
    const i = document.createElement('i'); i.textContent = t; ch.appendChild(i);
    chips.appendChild(ch);
  }
  $('progressBox').classList.toggle('hidden', !chips.children.length);
}
$('tabLevel').onclick = () => { view = 'level'; viewAuto = false; render(); };
$('tabTotal').onclick = () => { view = 'total'; viewAuto = false; render(); };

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
  $('startBtn').disabled = state.status !== 'lobby';           // 只有「等待開始」時能開始
  $('endBtn').disabled = state.status !== 'running';
  $('nextBtn').disabled = L >= 3 || state.status !== 'ended';  // 本關結束後才能前往下一關
  if (roundChanged) {
    if (unwatch) unwatch();
    seen = new Set();
    unwatch = net.watchPlayers(state.round, ps => { players = ps; render(); });
  }
  render();
}

const set = patch => net.setState({ round: state.round, level: state.level, status: state.status, ...patch })
  .catch(e => alert('寫入失敗：' + (e.code || e.message)));
$('startBtn').onclick = () => set({ status: 'running', [`start${state.level}`]: net.NOW });
$('endBtn').onclick = () => set({ status: 'ended', [`end${state.level}`]: net.NOW });
$('nextBtn').onclick = () => { viewAuto = true; set({ level: state.level + 1, status: 'lobby' }); };
$('newBtn').onclick = () => {
  if (!confirm('開始新一輪？排行榜會清空，所有玩家要重新加入。')) return;
  viewAuto = true;
  set({ status: 'lobby', level: 1, round: (state.round || 1) + 1 });
};

(async () => {
  try { await net.init(); } catch (e) { console.error(e); }
  if (!net.online) $('offlineNote').classList.remove('hidden');
  net.watchState(onState);
})();
