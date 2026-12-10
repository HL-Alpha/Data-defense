import * as net from './net.js?v=20261210j';
import { TILES, PAIRS, FRAME, L1_LESSONS, KEY_A, L3_TASKS, buildLadder, tracePath,
  COLORS, COLOR_HEX, COLOR_ZH, L2_LETTERS, L2_SOLUTION, L2_ROUTES, L2_LESSONS, L2_TILES, l2SideColors } from './data.js?v=20261210j';

const $ = id => document.getElementById(id);
const SAVE_KEY = 'dbz-player-v3';
const SCREENS = ['s-join', 's-wait', 's-puzzle', 's-lesson', 's-l3', 's-done', 's-ended'];
const PEN_CHECK = 3000, PEN_TAP = 1000, PEN_DNF = 60000;

let state = null;   // 主持人狀態 { round, level: 1~3, status: 'lobby' | 'running' | 'ended' }
let me = null;      // { id, name, round, times: {1: ms, 2: ms, 3: ms}, cur: { level, start, penalty, phase } }
let lastKey = '';

export const fmt = ms => { const s = Math.max(0, ms) / 1000; return `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`; };
const show = id => SCREENS.forEach(s => $(s).classList.toggle('hidden', s !== id));
const save = () => localStorage.setItem(SAVE_KEY, JSON.stringify(me));
const elapsed = () => me && me.cur ? Date.now() - me.cur.start + (me.cur.penalty || 0) : 0;
const shake = el => { el.classList.remove('shake'); void el.offsetWidth; el.classList.add('shake'); };
const setMsg = (el, text, kind = '', icon = '') => { el.textContent = text; if (icon) el.insertAdjacentHTML('afterbegin', `<i class="ic ic-${icon}"></i>`); el.className = 'msg center ' + kind; };
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

function setPhase(phase) {
  me.cur.phase = phase; save();
  net.updatePlayer(me.id, { stage: `L${me.cur.level}${phase === 'read' ? 'R' : ''}` });
}
function penalize(ms) { me.cur.penalty = (me.cur.penalty || 0) + ms; save(); }
function tick() {
  $('timer').innerHTML = me && me.cur ? '<i class="ic ic-clock"></i>' + fmt(elapsed()) : '';
}
function modal(title, html) { $('mdTitle').textContent = title; $('mdBody').innerHTML = html; $('modal').classList.remove('hidden'); }
$('mdClose').onclick = () => $('modal').classList.add('hidden');

// ================= 進場與主持人控制 =================
async function boot() {
  try { await net.init(); } catch (e) { console.error(e); setMsg($('joinMsg'), '連不上伺服器，請重新整理或確認網路。', 'bad'); }
  if (!net.online) $('offline').classList.remove('hidden');
  try { me = JSON.parse(localStorage.getItem(SAVE_KEY)); } catch { me = null; }
  if (me && !me.dnf) me.dnf = {};
  net.watchState(onState);
  setInterval(tick, 200);
}

let liveEnd = false;   // 這支手機是否「親眼」收到主持人按結束
function onState(s) {
  const first = !state;
  liveEnd = !!state && state.status === 'running' && s.status === 'ended' && state.level === s.level && state.round === s.round;
  state = s;
  if (me && me.round !== s.round) {          // 新一輪：回到輸入暱稱
    me = null; localStorage.removeItem(SAVE_KEY);
    if (!first) setMsg($('joinMsg'), '新的一輪開始了，請重新加入！', 'good');
  }
  if (!me) { lastKey = ''; show('s-join'); return; }
  const key = `${s.round}-${s.level}-${s.status}`;
  if (key === lastKey) return;
  lastKey = key;
  route();
}

// 依主持人目前的關卡與狀態，決定玩家畫面
function route() {
  const L = state.level || 1, st = state.status;
  $('who').textContent = me.name;
  if (!net.online) return routeOffline();
  if (me.cur && (me.cur.level !== L || st === 'ended')) recordDnf(me.cur.level); // 主持人結束時還沒完成
  if (me.times[L] != null) return me.dnf[L] ? showDnf(L) : afterLevel(L);         // 這關已有成績
  if (st === 'running') {
    if (!me.cur) { me.cur = { level: L, start: Date.now(), penalty: 0, phase: 'play' }; save(); net.updatePlayer(me.id, { stage: `L${L}` }); }
    return playLevel(L);
  }
  if (st === 'ended') { $('endedText').textContent = `第 ${L} 關已經結束，等主持人開始下一關。`; return show('s-ended'); }
  $('waitText').textContent = `準備好了！等主持人開始「第 ${L} 關」。`;
  show('s-wait');
}

// 未完成：記為「主持人按結束時已用的時間 + 60 秒」，並標記未完成
// 已用時間：手機在線上就用自己的時鐘量（收到結束的當下）；
// 若當時網頁關著，改用伺服器記錄的「開始→結束」時間，避免手機和電腦時鐘不一致。
function recordDnf(L) {
  const st = net.millis(state[`start${L}`]), en = net.millis(state[`end${L}`]);
  const used = liveEnd || st == null || en == null ? Date.now() - me.cur.start : en - st;
  const ms = Math.max(0, used) + (me.cur.penalty || 0) + PEN_DNF;
  me.times[L] = ms; me.dnf[L] = true; me.cur = null; save();
  net.updatePlayer(me.id, { [`l${L}Ms`]: ms, [`dnf${L}`]: true, stage: `X${L}` });
}
function showDnf(L) {
  $('endedText').textContent = `第 ${L} 關時間到，沒有完成。這關記為 ${fmt(me.times[L])}（已用時間＋60 秒）。下一關再加油！`;
  show('s-ended');
}

// 單機模式（沒設定 Firebase）：三關接著玩
function routeOffline() {
  const L = [1, 2, 3].find(n => me.times[n] == null);
  if (!L) return showDone();
  if (!me.cur || me.cur.level !== L) { me.cur = { level: L, start: Date.now(), penalty: 0, phase: 'play' }; save(); }
  playLevel(L);
}

function playLevel(L) {
  if (L === 3) startL3();
  else startPuzzle(L, me.cur.phase === 'read');
}

function finishLevel(L) {
  const ms = elapsed();
  me.times[L] = ms; me.cur = null; save();
  net.updatePlayer(me.id, { [`l${L}Ms`]: ms, stage: `D${L}` });
  if (!net.online) { L < 3 ? lesson(L, true) : showDone(); return; }
  afterLevel(L);
}

function afterLevel(L) {
  if (L === 3 || (me.times[1] != null && me.times[2] != null && me.times[3] != null)) return showDone();
  lesson(L, false);
}

$('joinBtn').onclick = async () => {
  const name = $('nick').value.trim().replace(/\s+/g, ' ');
  if (!name) { setMsg($('joinMsg'), '請輸入暱稱', 'bad'); shake($('nick')); return; }
  if (!state) { setMsg($('joinMsg'), '連線中，請稍等一下再按…', 'bad'); return; }
  $('joinBtn').disabled = true;
  try {
    const id = await net.joinPlayer({ name, round: state.round, stage: 'wait' });
    me = { id, name, round: state.round, times: {}, dnf: {}, cur: null };
    save(); $('nick').blur();
    lastKey = `${state.round}-${state.level}-${state.status}`;
    route();
  } catch (e) {
    console.error(e); setMsg($('joinMsg'), '加入失敗：' + (e.code || e.message), 'bad');
  } finally { $('joinBtn').disabled = false; }
};
$('nick').addEventListener('keydown', e => { if (e.key === 'Enter') $('joinBtn').click(); });

// ================= 拼圖片外觀 =================
const tileById = Object.fromEntries(TILES.map(t => [t.id, t]));
const partner = new Map(PAIRS.flatMap(([a, b]) => [[a, b], [b, a]]));

function makeTile1(id) {
  const t = tileById[id];
  const el = document.createElement('div');
  el.className = 'tile';
  el.dataset.id = id;
  const pt = { T: '50,0', R: '100,50', B: '50,100', L: '0,50' };
  const lines = [...t.route].map(d => `<polyline points="50,50 ${pt[d]}" />`).join('');
  el.innerHTML = `<svg class="route" viewBox="0 0 100 100" preserveAspectRatio="none">
      <g stroke="#e9a23b" stroke-width="11" stroke-linecap="round" fill="none" opacity=".75">${lines}</g></svg>
    <span class="up">↑</span><span class="ch"></span><span class="nm"></span>
    <span class="ed t"></span><span class="ed r"></span><span class="ed b"></span><span class="ed l"></span>`;
  el.querySelector('.ch').textContent = t.ch;
  el.querySelector('.nm').textContent = t.name;
  ['t', 'r', 'b', 'l'].forEach((k, i) => {
    const e = el.querySelector('.ed.' + k);
    e.textContent = (k === 'l' || k === 'r') ? [...t.e[i]].join('\n') : t.e[i];
    if (t.e[i] === FRAME) e.classList.add('frame');
  });
  return el;
}

const SLOT = c => 20 + 20 * COLORS.indexOf(c);          // 每色在邊上的固定位置
const CIRCLE = { R: [30, 30], B: [70, 30], G: [30, 70], P: [70, 70] };
function portXY(side, c) {
  const p = SLOT(c);
  return { T: [p, 0], B: [p, 100], L: [0, p], R: [100, p] }[side];
}
function inward(side, [x, y], d = 28) {
  return { T: [x, y + d], B: [x, y - d], L: [x + d, y], R: [x - d, y] }[side];
}
function makeTile2(id) {
  const el = document.createElement('div');
  el.className = 'tile t2';
  el.dataset.id = id;
  let paths = '', circles = '';
  COLORS.forEach((c, k) => {
    const [enter, exit] = L2_TILES[id][c];
    const a = portXY(enter, c), b = portXY(exit, c), ia = inward(enter, a), ib = inward(exit, b), m = CIRCLE[c];
    const d = `M${a} Q${ia} ${m} Q${ib} ${b}`;
    paths += `<path d="${d}" stroke="#fff" stroke-width="8" fill="none"/><path d="${d}" stroke="${COLOR_HEX[c]}" stroke-width="4" fill="none" stroke-linecap="round"/>`;
    circles += `<circle cx="${m[0]}" cy="${m[1]}" r="12.5" fill="#fff" stroke="${COLOR_HEX[c]}" stroke-width="3"/>
      <text x="${m[0]}" y="${m[1] + 5}" text-anchor="middle" font-size="15" font-weight="900" fill="${COLOR_HEX[c]}">${L2_LETTERS[id][k]}</text>`;
  });
  el.innerHTML = `<svg viewBox="0 0 100 100">${paths}${circles}<text x="5" y="12" font-size="10" fill="#7a6650">↑</text></svg>`;
  return el;
}

// ================= 第 1、2 關：拼圖（點兩片互換） =================
const LV = {
  1: {
    stage: 'L1', solution: 'FBHDIAGCE', make: makeTile1, cls: 'lv1',
    step: '第 1 關｜邊緣拼圖', hint: '點兩片互換位置',
    rules: `<p>九片拼圖已經放在底板上，但位置被打亂了。<b>點一片、再點另一片，兩片就會互換</b>（箭頭朝上，不旋轉）。</p>
      <p>・相鄰兩邊要是「情境＋正確行動」<br>・寫「外框」的邊要朝外<br>・粗線從左上入口連到右下出口</p>
      <p class="muted">排好按「檢查拼圖」，接錯的邊會用紅線標出來，答錯罰 3 秒。</p>`,
    markers: [{ side: 'L', i: 0, f: .5, label: '入口', color: '#c8402f' }, { side: 'R', i: 2, f: .5, label: '出口', color: '#c8402f' }],
    // 某片某一邊是否正確：n 是那一邊的鄰居（-1 表示外框）
    edgeOk(board, i, side, n) {
      const k = 'TRBL'.indexOf(side), t = tileById[board[i]];
      return n < 0 ? t.e[k] === FRAME : partner.get(t.e[k]) === tileById[board[n]].e[(k + 2) % 4];
    },
    reads: [{ key: 'S', order: 'FBHAIDGCE', color: '#c8402f', label: '口令' }],
    readHint: '沿粗線從入口到出口，依序點每一片',
  },
  2: {
    stage: 'L2', solution: L2_SOLUTION, make: makeTile2, cls: 'lv2',
    step: '第 2 關｜四色交錯', hint: '四條彩線都要接通',
    rules: `<p>九片已放在底板上但位置被打亂。<b>點一片、再點另一片就會互換</b>（箭頭朝上，不旋轉）。</p>
      <p>・相鄰兩邊的彩線要<b>同色、同位置</b>接起來<br>・紅、藍、綠、紫各從自己的 IN 走到 OUT，九片各經過一次<br>・外圍除了標示的 IN／OUT，不能有線露出去</p>
      <p class="muted">排好按「檢查拼圖」，答錯罰 3 秒。接著沿每條顏色的線讀出字母。</p>`,
    markers: [
      { side: 'L', i: 0, c: 'R', label: 'IN' }, { side: 'R', i: 2, c: 'R', label: 'OUT' },
      { side: 'T', i: 2, c: 'B', label: 'IN' }, { side: 'B', i: 0, c: 'B', label: 'OUT' },
      { side: 'L', i: 2, c: 'G', label: 'IN' }, { side: 'R', i: 0, c: 'G', label: 'OUT' },
      { side: 'B', i: 2, c: 'P', label: 'IN' }, { side: 'T', i: 0, c: 'P', label: 'OUT' }],
    edgeOk(board, i, side, n) {
      const opp = { T: 'B', B: 'T', L: 'R', R: 'L' }, id = board[i];
      return n < 0 ? l2SideColors(id, side) === l2SideColors(L2_SOLUTION[i], side)   // 外框：只能有指定的 IN/OUT
        : l2SideColors(id, side) === l2SideColors(board[n], opp[side]);
    },
    reads: COLORS.map(c => ({ key: c, order: L2_ROUTES[c].order, color: COLOR_HEX[c], label: COLOR_ZH[c], letterIdx: COLORS.indexOf(c) })),
    readHint: '選一個顏色，從它的 IN 開始，沿線依序點每一片',
  },
};

let pz = null;  // { lv, board[], sel, reading, cur, progress{} }

function startPuzzle(n, reading = false) {
  const L = LV[n];
  let board;
  if (reading) board = [...L.solution];
  else do { board = shuffle([...L.solution]); } while (board.join('') === L.solution);
  pz = { n, L, board, sel: -1, reading: false, cur: 0, progress: reading && me.cur && me.cur.readProg ? { ...me.cur.readProg } : {} };
  show('s-puzzle');
  $('pzStep').textContent = L.step;
  $('pzStep').className = 'step c' + n;
  $('pzHint').textContent = L.hint;
  $('pzWrap').className = 'bwrap ' + L.cls;
  setMsg($('pzMsg'), reading ? '' : '');
  drawMarkers(L);
  $('checkBtn').classList.remove('hidden');
  $('readBox').classList.add('hidden');
  renderBoard();
  if (reading) enterReading();
  else if (!sessionStorage.getItem('seenRules' + n)) { sessionStorage.setItem('seenRules' + n, 1); modal(L.step, L.rules); }
}
$('pzRules').onclick = () => modal(pz.L.step, pz.L.rules);

function drawMarkers(L) {
  const wrap = $('pzWrap');
  wrap.querySelectorAll('.mk').forEach(m => m.remove());
  for (const mk of L.markers) {
    const el = document.createElement('div');
    el.className = 'mk mk-' + mk.side;
    const frac = mk.c ? (mk.i * 100 + SLOT(mk.c)) / 300 : (mk.i + mk.f) / 3;
    const along = `calc(var(--pad) + (100% - 2 * var(--pad)) * ${frac})`;
    if (mk.side === 'L' || mk.side === 'R') el.style.top = along; else el.style.left = along;
    el.style.setProperty('--mc', mk.c ? COLOR_HEX[mk.c] : mk.color);
    const txt = mk.c ? COLOR_ZH[mk.c] + mk.label : mk.label;
    el.textContent = (mk.side === 'L' || mk.side === 'R') ? [...txt].join('\n') : txt;   // 左右兩側直排
    wrap.appendChild(el);
  }
}

function renderBoard() {
  const b = $('board');
  b.innerHTML = '';
  pz.board.forEach((id, i) => {
    const slot = document.createElement('div');
    slot.className = 'slot';
    const tile = pz.L.make(id);
    if (i === pz.sel) tile.classList.add('sel');
    slot.appendChild(tile);
    if (pz.reading) {
      const r = pz.L.reads[pz.cur], k = r.order.slice(0, pz.progress[r.key] || 0).indexOf(id);
      if (k >= 0) { const s = document.createElement('span'); s.className = 'stamp'; s.textContent = k + 1; s.style.background = r.color; slot.appendChild(s); }
    }
    slot.onclick = () => pz.reading ? readTap(i, slot) : swapTap(i);
    b.appendChild(slot);
  });
}

function swapTap(i) {
  if (pz.sel < 0) pz.sel = i;
  else if (pz.sel === i) pz.sel = -1;
  else { [pz.board[pz.sel], pz.board[i]] = [pz.board[i], pz.board[pz.sel]]; pz.sel = -1; }
  setMsg($('pzMsg'), '');
  renderBoard();
}

// 逐條邊檢查：相鄰的兩片之間算一條接縫，外圍每一邊各算一條
function checkEdges() {
  const bad = [];
  for (let i = 0; i < 9; i++) {
    const r = Math.floor(i / 3), c = i % 3;
    const nb = { T: r > 0 ? i - 3 : -1, R: c < 2 ? i + 1 : -1, B: r < 2 ? i + 3 : -1, L: c > 0 ? i - 1 : -1 };
    for (const side of 'TRBL') {
      const n = nb[side];
      if (n >= 0 && (side === 'T' || side === 'L')) continue;   // 接縫只檢查一次
      if (!pz.L.edgeOk(pz.board, i, side, n)) bad.push({ r, c, side, outer: n < 0 });
    }
  }
  return bad;
}
function drawEdgeMarks(bad) {
  const b = $('board');
  b.querySelectorAll('.emark').forEach(e => e.remove());
  for (const e of bad) {
    const m = document.createElement('div');
    m.className = 'emark ' + (e.side === 'T' || e.side === 'B' ? 'h' : 'v');
    const x = e.c + (e.side === 'R' ? 1 : 0), y = e.r + (e.side === 'B' ? 1 : 0);
    if (e.side === 'T' || e.side === 'B') { m.style.left = `calc(${e.c} * 100% / 3 + 100% / 30)`; m.style.top = `calc(${y} * 100% / 3)`; }
    else { m.style.top = `calc(${e.r} * 100% / 3 + 100% / 30)`; m.style.left = `calc(${x} * 100% / 3)`; }
    b.appendChild(m);
  }
}

$('checkBtn').onclick = () => {
  const bad = checkEdges();
  if (bad.length) {
    penalize(PEN_CHECK);
    const seams = bad.filter(e => !e.outer).length, outer = bad.length - seams;
    const parts = [seams ? `${seams} 條接縫接錯` : '', outer ? `${outer} 條外圍邊不對` : ''].filter(Boolean).join('、');
    setMsg($('pzMsg'), `有 ${parts}（紅線），罰 3 秒！`, 'bad');
    drawEdgeMarks(bad);
    shake($('board'));
  } else {
    setPhase('read');
    enterReading();
  }
};

function enterReading() {
  pz.reading = true; pz.sel = -1;
  pz.cur = Math.max(0, pz.L.reads.findIndex(x => (pz.progress[x.key] || 0) < x.order.length));
  $('checkBtn').classList.add('hidden');
  $('readBox').classList.remove('hidden');
  $('pzHint').textContent = pz.n === 1 ? '拼圖完成！讀出口令' : '拼圖完成！讀出四個單字';
  setMsg($('pzMsg'), pz.L.readHint, 'good');
  renderReadUI();
  renderBoard();
  [...$('board').children].forEach(s => s.classList.add('ok'));
}

function renderReadUI() {
  const L = pz.L, tabs = $('tabs');
  tabs.innerHTML = '';
  tabs.classList.toggle('hidden', L.reads.length < 2);
  L.reads.forEach((r, k) => {
    const b = document.createElement('button');
    const done = (pz.progress[r.key] || 0) === r.order.length;
    b.textContent = r.label + '';
    b.style.setProperty('--tc', r.color);
    b.className = (k === pz.cur ? 'on ' : '') + (done ? 'done' : '');
    b.onclick = () => { pz.cur = k; renderReadUI(); renderBoard(); };
    tabs.appendChild(b);
  });
  const r = L.reads[pz.cur], n = pz.progress[r.key] || 0, slots = $('slots');
  slots.innerHTML = '';
  slots.style.setProperty('--tc', r.color);
  [...r.order].forEach((id, k) => {
    const s = document.createElement('span');
    s.textContent = k < n ? letterOf(r, id) : '';
    if (k === n) s.className = 'next';
    slots.appendChild(s);
  });
}
const letterOf = (r, id) => r.letterIdx == null ? tileById[id].ch : L2_LETTERS[id][r.letterIdx];

function readTap(i, slot) {
  const r = pz.L.reads[pz.cur], n = pz.progress[r.key] || 0;
  if (n >= r.order.length) return;
  if (pz.board[i] === r.order[n]) {
    pz.progress[r.key] = n + 1;
    if (me.cur) { me.cur.readProg = { ...pz.progress }; save(); }
    if (n + 1 === r.order.length) {
      const word = [...r.order].map(id => letterOf(r, id)).join('');
      setMsg($('pzMsg'), word, 'good', 'check');
      const next = pz.L.reads.findIndex(x => (pz.progress[x.key] || 0) < x.order.length);
      if (next < 0) { setTimeout(finishPuzzle, 900); }
      else setTimeout(() => { pz.cur = next; setMsg($('pzMsg'), pz.L.readHint, 'good'); renderReadUI(); renderBoard(); }, 700);
    }
  } else {
    penalize(PEN_TAP);
    setMsg($('pzMsg'), n === 0 ? '不是這片喔，要從起點開始（罰 1 秒）' : '路線不是往這片（罰 1 秒）', 'bad');
    shake(slot);
  }
  renderReadUI(); renderBoard();
}

function finishPuzzle() { finishLevel(pz.n); }

// ================= 關卡小結 =================
function lesson(n, offlineNext) {
  show('s-lesson');
  $('lsStep').innerHTML = `第 ${n} 關完成 <i class="ic ic-check"></i>`;
  $('lsStep').className = 'step c' + n;
  const body = $('lsBody');
  body.innerHTML = '';
  const add = (q, a, color) => {
    const d = document.createElement('div');
    d.className = 'lesson';
    if (color) d.style.borderColor = color;
    d.innerHTML = '<b></b><span></span>';
    d.querySelector('b').textContent = q; d.querySelector('span').textContent = a;
    body.appendChild(d);
  };
  if (n === 1) {
    $('lsTitle').textContent = '口令：SAFE DATA!';
    L1_LESSONS.forEach(([q, a]) => add(q, a));
  } else {
    $('lsTitle').textContent = '四個資安關鍵字';
    COLORS.forEach(c => add(`${L2_ROUTES[c].word}｜${L2_ROUTES[c].zh}`, L2_LESSONS[c], COLOR_HEX[c]));
  }
  $('lsWait').classList.toggle('hidden', !!offlineNext);
  $('lsNext').classList.toggle('hidden', !offlineNext);
  $('lsNext').onclick = () => routeOffline();
}

// ================= 第 3 關：鬼腳圖 =================
// 只用一把密鑰（配置甲）。第一階段：點數字看路線 → 選字母（解密）；
// 第二階段：點字母看路線往上 → 選數字（加密）；最後收尾題 MERRY XMAS。
const LADDER = buildLadder(KEY_A);
const G = { n: 26, W: 24, X0: 18, top: 30, H: 34 };
const gx = c => G.X0 + c * G.W;
const rungY = (L, c) => G.top + L * G.H + G.H / 2 + ((c % 3) - 1) * 7;
const TASKS = L3_TASKS.map(t => ({
  ...t,
  // 每格：明文字母、密文數字（空白保留成分隔）
  cells: [...t.word].map(ch => ch === ' ' ? null : { ch, num: KEY_A.indexOf(ch) + 1 }),
}));
let l3 = null;  // { task, pos, busy, open }

function drawLadder() {
  const lad = LADDER, bottom = G.top + lad.layers * G.H + 8;
  const w = gx(G.n - 1) + G.X0, h = bottom + 28, svg = $('ladder');
  svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
  svg.setAttribute('width', w); svg.setAttribute('height', h);
  let s = '';
  for (let k = 1; k < 3; k++) {
    const x = (gx(0) - G.W / 2) + k * (G.n * G.W) / 3, y = G.top + k * (bottom - G.top) / 3;
    s += `<line x1="${x}" y1="${G.top}" x2="${x}" y2="${bottom}" stroke="#e6d3b0" stroke-dasharray="4 4"/>`;
    s += `<line x1="${gx(0) - 10}" y1="${y}" x2="${gx(G.n - 1) + 10}" y2="${y}" stroke="#e6d3b0" stroke-dasharray="4 4"/>`;
  }
  for (let c = 0; c < G.n; c++) {
    s += `<line x1="${gx(c)}" y1="${G.top}" x2="${gx(c)}" y2="${bottom}" stroke="#3b2a1e" stroke-width="2"/>`;
    s += `<text id="st${c}" x="${gx(c)}" y="${G.top - 10}" text-anchor="middle" font-size="13" fill="#3b2a1e">${c + 1}</text>`;
    s += `<text id="end${c}" x="${gx(c)}" y="${bottom + 20}" text-anchor="middle" font-size="16" fill="#3b2a1e">${String.fromCharCode(65 + c)}</text>`;
  }
  for (const r of lad.rungs) {
    const y = rungY(r.layer, r.col);
    s += `<line x1="${gx(r.col)}" y1="${y}" x2="${gx(r.col + 1)}" y2="${y}" stroke="#3b2a1e" stroke-width="2"/>`;
  }
  s += `<polyline id="trace" fill="none" stroke="#c8402f" stroke-width="5" stroke-linejoin="round" stroke-linecap="round"/>`;
  svg.innerHTML = s;
  svg.dataset.bottom = bottom;
}

// 畫出起點 s (0-based) 的路線。up=true 時從底下字母往上畫回數字。
// hint：full＝紅線動畫；faint＝淡淡的線、不標終點；none＝不畫線（自己沿圖追）
function trace(s, up, hint = 'full') {
  return new Promise(res => {
    const { moves, end } = tracePath(LADDER, s);
    const bottom = +$('ladder').dataset.bottom;
    let pts = [[gx(s), G.top]];
    for (const m of moves) { const y = rungY(m.layer, Math.min(m.from, m.to)); pts.push([gx(m.from), y], [gx(m.to), y]); }
    pts.push([gx(end), bottom]);
    if (up) pts = pts.reverse();
    const pl = $('trace');
    for (let c = 0; c < G.n; c++) { $('end' + c).setAttribute('fill', '#3b2a1e'); $('st' + c).setAttribute('fill', '#3b2a1e'); }
    const letter0 = String.fromCharCode(65 + end);
    if (hint === 'none') {
      pl.setAttribute('points', '');
      $(up ? 'end' + end : 'st' + s).setAttribute('fill', '#c8402f');
      $('traced').textContent = up ? `${letter0} → ?` : `${s + 1} → ?`;
      return res();
    }
    pl.style.strokeOpacity = hint === 'faint' ? .3 : 1;
    pl.setAttribute('points', pts.map(p => p.join(',')).join(' '));
    const len = pl.getTotalLength();
    pl.style.transition = 'none'; pl.style.strokeDasharray = len; pl.style.strokeDashoffset = len;
    void pl.getBoundingClientRect();
    pl.style.transition = 'stroke-dashoffset .9s ease-in-out'; pl.style.strokeDashoffset = 0;
    const letter = letter0;
    if (up) { $('end' + end).setAttribute('fill', '#c8402f'); $('traced').textContent = `${letter} → …`; }
    else { $('st' + s).setAttribute('fill', '#c8402f'); $('traced').textContent = `${s + 1} → …`; }
    setTimeout(() => {
      if (hint === 'full') $(up ? 'st' + s : 'end' + end).setAttribute('fill', '#c8402f');
      $('traced').textContent = up ? `${letter} → ?` : `${s + 1} → ?`;
      res();
    }, 900);
  });
}

function startL3() {
  show('s-l3');
  const task = Math.min((me.cur && me.cur.l3task) || 0, TASKS.length - 1);   // 中途關掉網頁可接續
  l3 = { task, pos: 0, busy: false, open: false };
  drawLadder();
  if (!sessionStorage.getItem('seenRules3')) { sessionStorage.setItem('seenRules3', 1); modal('第 3 關｜鬼腳圖', L3_RULES); }
  renderTask();
}
const L3_RULES = `<p>數字 1～26 在上面，字母 A～Z 在下面。沿直線走，<b>遇到橫線就換到另一條直線</b>，再繼續走。這張鬼腳圖就是我們的<b>密鑰</b>。</p>
  <p><b>第一階段・解密</b>：點密文數字，看紅線停在哪個字母，再從選項選出那個字母。</p>
  <p><b>第二階段・加密</b>：反過來點明文字母，路線會<b>變淡</b>，看它往上走到哪個數字，再選出那個數字。</p>
  <p><b>最後一題</b>：不給路線了，自己沿著鬼腳圖追！</p>
  <p class="muted">選錯罰 1 秒。看不清楚可以再點一次重播路線。</p>`;
$('l3Rules').onclick = () => modal('第 3 關｜鬼腳圖', L3_RULES);

// 4 個選項：正確答案 + 「直直走」的答案 + 鄰近幾條線（看太快最容易選錯的）
function options(correct, straight, mix) {
  const pick = [correct];
  const cand = mix ? [straight, ...shuffle([correct - 1, correct + 1, correct - 2, correct + 2, straight - 1, straight + 1])]
    : [straight, correct - 1, correct + 1, correct - 2, correct + 2, correct - 3, correct + 3];
  for (const c of [...cand, correct - 3, correct + 3, correct - 4, correct + 4])
    if (c >= 0 && c < G.n && !pick.includes(c) && pick.length < 4) pick.push(c);
  return shuffle(pick);
}

function renderTask() {
  const t = TASKS[l3.task], row = $('chipRow'), dec = t.mode === 'dec';
  row.innerHTML = ''; $('optRow').innerHTML = '';
  setMsg($('l3Msg'), '');
  l3.pos = t.cells.findIndex(Boolean); l3.open = false;
  $('keyTag').textContent = dec ? '解密' : '加密';
  $('qLine').innerHTML = t.final ? '<i class="ic ic-tree"></i>最後一題：自己沿著圖追，解開密文' : dec ? `第一階段・解密：依序點數字，選出它走到的字母`
    : `第二階段・加密：依序點字母，選出它走到的數字`;
  $('traced').textContent = dec ? '點下面的數字開始' : '點下面的字母開始';
  row.classList.toggle('small', t.cells.length > 6);
  t.cells.forEach((cell, k) => {
    if (!cell) { const sp = document.createElement('span'); sp.className = 'chip-gap'; row.appendChild(sp); return; }
    const b = document.createElement('button');
    b.className = 'chip num' + (dec ? '' : ' enc');
    b.innerHTML = dec ? `<b>${cell.num}</b><i></i>` : `<b>${cell.ch}</b><i></i>`;
    if (k === l3.pos) b.classList.add('next');
    b.onclick = async () => {
      if (l3.busy || b.classList.contains('got')) return;
      if (k !== l3.pos) { setMsg($('l3Msg'), '請從左邊開始依序點', 'bad'); shake(b); return; }
      l3.busy = true; setMsg($('l3Msg'), '');
      const s = cell.num - 1, e = cell.ch.charCodeAt(0) - 65;
      await trace(s, !dec, t.hint);
      l3.busy = false;
      if (!l3.open) showOptions(t, cell, b, s, e, dec);
    };
    row.appendChild(b);
  });
}

function showOptions(t, cell, chip, s, e, dec) {
  l3.open = true;
  const box = $('optRow'); box.innerHTML = '';
  const mix = t.hint !== 'full';
  const cols = dec ? options(e, s, mix) : options(s, e, mix);
  for (const c of cols) {
    const o = document.createElement('button');
    o.className = 'chip opt';
    o.textContent = dec ? String.fromCharCode(65 + c) : c + 1;
    o.onclick = () => {
      if (l3.busy) return;
      if (c === (dec ? e : s)) {
        chip.querySelector('i').textContent = dec ? cell.ch : cell.num;
        chip.classList.remove('next'); chip.classList.add('got');
        $('traced').textContent = dec ? `${cell.num} → ${cell.ch}` : `${cell.ch} → ${cell.num}`;
        box.innerHTML = ''; l3.open = false;
        const nxt = t.cells.findIndex((x, k) => x && k > l3.pos);
        if (nxt < 0) return taskDone(t);
        l3.pos = nxt;
        $('chipRow').children[nxt].classList.add('next');
      } else {
        penalize(PEN_TAP); shake(o);
        setMsg($('l3Msg'), t.hint === 'none' ? '不對喔（罰 1 秒），沿著圖再追一次' : '不對喔（罰 1 秒），再點一次看線停在哪', 'bad');
      }
    };
    box.appendChild(o);
  }
}

function taskDone(t) {
  const dec = t.mode === 'dec';
  const cipher = t.cells.filter(Boolean).map(x => x.num).join(' ');
  setMsg($('l3Msg'), t.final ? `${t.word}！同一個字母永遠是同一個數字（M＝14、R＝15）→ 密文看多了就能猜，替換密碼不夠安全`
    : dec ? `${cipher} → ${t.word}（${t.zh}）` : `${t.word}（${t.zh}）→ ${cipher}`, 'good', t.final ? 'tree' : 'check');
  if (t.final) xmas();
  l3.task++;
  if (me.cur) { me.cur.l3task = l3.task; save(); }
  if (l3.task >= TASKS.length) return setTimeout(finishGame, 6500);
  const next = TASKS[l3.task];
  setTimeout(() => {
    $('keyBanner').querySelector('b').innerHTML = next.final ? '<i class="ic ic-tree"></i>最後一題！' : '<i class="ic ic-swap"></i>換方向！';
    $('keyBanner').querySelector('span').innerHTML = next.final ? '這次不給路線<br>自己沿著鬼腳圖追！' : '現在改點「字母」<br>看它往上走到哪個「數字」<br>（明文 → 密文＝加密）';
    $('keyBanner').classList.remove('hidden');
    setTimeout(() => { $('keyBanner').classList.add('hidden'); renderTask(); }, 2400);
  }, 1300);
}

// 解出 MERRY XMAS：上方垂吊聖誕球＋飄雪＋聖誕樹一筆畫到樹頂星星（不擋點擊）
function xmas() {
  const B = '#3B2A1E', fx = document.createElement('div');
  fx.className = 'xmasfx';
  // 雪
  let h = '';
  for (let i = 0; i < 26; i++)
    h += `<i class="ic ic-snow" style="left:${Math.random() * 100}%;font-size:${12 + Math.random() * 16}px;opacity:${.55 + Math.random() * .45};` +
      `animation-duration:${4 + Math.random() * 3}s;animation-delay:${Math.random() * 2.5}s;--dx:${(Math.random() - .5) * 80}px;--r:${(Math.random() - .5) * 360}deg"></i>`;
  // 垂吊聖誕球：[位置%, 繩長px, 樣式, 大小]
  const balls = [[7, 70, 'stripe', 40], [21, 130, 'red', 50], [36, 46, 'gold', 34], [66, 54, 'green', 36], [80, 120, 'dots', 48], [93, 76, 'gold', 32]];
  const ball = (kind, d) => {
    const fill = { red: '#C8402F', stripe: '#FBF4E6', gold: '#E9A23B', green: '#3E8E4F', dots: '#C8402F' }[kind];
    let deco = '';
    if (kind === 'red') deco = `<path d="M4.5 22h31" stroke="#E9A23B" stroke-width="4"/><path d="M5 27h30" stroke="#FBF4E6" stroke-width="2"/>`;
    if (kind === 'stripe') deco = `<path d="M8 12 30 34M4 21l17 17M15 6l21 21" stroke="#C8402F" stroke-width="3.4"/>`;
    if (kind === 'green') deco = `<circle cx="14" cy="18" r="2.2" fill="#C8402F"/><circle cx="25" cy="27" r="2.2" fill="#E9A23B"/><circle cx="27" cy="15" r="2" fill="#FBF4E6"/>`;
    if (kind === 'dots') deco = `<circle cx="13" cy="16" r="2.6" fill="#FBF4E6"/><circle cx="24" cy="14" r="2" fill="#FBF4E6"/><circle cx="20" cy="26" r="2.8" fill="#FBF4E6"/><circle cx="29" cy="25" r="2" fill="#FBF4E6"/><circle cx="11" cy="28" r="1.8" fill="#FBF4E6"/>`;
    if (kind === 'gold') deco = `<path d="M9 14a13 13 0 0 1 8-6" stroke="#FBF4E6" stroke-width="2.4" stroke-linecap="round"/>`;
    return `<svg width="${d}" height="${d * 1.15}" viewBox="0 -6 40 46"><rect x="15" y="-4" width="10" height="7" rx="1.5" fill="#E9A23B" stroke="${B}" stroke-width="2"/>` +
      `<clipPath id="cb${kind}${d}"><circle cx="20" cy="22" r="16"/></clipPath><circle cx="20" cy="22" r="16" fill="${fill}"/>` +
      `<g clip-path="url(#cb${kind}${d})" fill="none">${deco}</g><circle cx="20" cy="22" r="16" fill="none" stroke="${B}" stroke-width="2.4"/></svg>`;
  };
  balls.forEach(([x, len, kind, d], i) => {
    h += `<div class="orn" style="left:${x}%;animation-delay:${i * .12}s"><div class="swing" style="animation-duration:${1.8 + (i % 3) * .35}s">` +
      `<div class="rope" style="height:${len}px"></div>${ball(kind, d)}</div></div>`;
  });
  // 螺旋聖誕樹：由下往上一筆畫到樹頂
  const W = 220, H = 260, cx = W / 2, top = 46, bot = 238, pts = [];
  for (let k = 0; k <= 240; k++) {
    const t = k / 240, y = bot - t * (bot - top), r = 92 * (1 - t) ** 1.05;
    pts.push([cx + r * Math.sin(t * Math.PI * 2 * 4.5 + Math.PI / 2), y + r * .16 * Math.cos(t * Math.PI * 2 * 4.5 + Math.PI / 2)]);
  }
  const d = 'M' + pts.map(p => p.map(v => v.toFixed(1)).join(' ')).join('L');
  const cum = [0];
  for (let k = 1; k < pts.length; k++) cum.push(cum[k - 1] + Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]));
  let lights = '';
  for (let k = 20; k < 230; k += 18) {
    const [x, y] = pts[k];
    lights += `<circle class="light" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="4.2" fill="${['#C8402F', '#E9A23B', '#2F6FB5', '#FBF4E6'][k % 4]}" stroke="${B}" stroke-width="1.4" style="animation-delay:${.3 + cum[k] / cum[cum.length - 1] * 2.4}s"/>`;
  }
  h += `<svg class="tree" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">` +
    `<path class="trunk" d="M${cx - 10} ${bot + 2}h20v16h-20z" fill="#8A5A3B" stroke="${B}" stroke-width="2.4" stroke-linejoin="round"/>` +
    `<path class="spiral" pathLength="1" d="${d}" fill="none" stroke="${B}" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/>` +
    `<path class="spiral" pathLength="1" d="${d}" fill="none" stroke="#3E8E4F" stroke-width="5.5" stroke-linecap="round" stroke-linejoin="round"/>` +
    lights +
    `<g class="star"><path d="M${cx} 8l7.4 15 16.5 2.4-12 11.6 2.8 16.4L${cx} 45.6l-14.7 7.8 2.8-16.4-12-11.6 16.5-2.4z" fill="#E9A23B" stroke="${B}" stroke-width="2.6" stroke-linejoin="round"/></g></svg>`;
  fx.innerHTML = h;
  document.body.appendChild(fx);
  $('ladder').classList.add('dim');
  setTimeout(() => { fx.classList.add('treeout'); $('ladder').classList.remove('dim'); }, 6200);
  setTimeout(() => fx.classList.add('out'), 9000);
  setTimeout(() => fx.remove(), 10000);
}

function finishGame() { finishLevel(3); }

function showDone() {
  show('s-done');
  const t = me.times, f = n => t[n] != null ? fmt(t[n]) + (me.dnf[n] ? '（未完成）' : '') : '沒玩到';
  const all = [1, 2, 3].every(n => t[n] != null);
  $('finalTime').textContent = all ? fmt(t[1] + t[2] + t[3]) : f(3);
  $('finalLabel').textContent = all ? '三關總時間' : '第 3 關時間';
  $('finalSplit').textContent = `第 1 關 ${f(1)}｜第 2 關 ${f(2)}｜第 3 關 ${f(3)}`;
}

boot();
