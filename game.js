import * as net from './net.js?v=20261209d';
import { TILES, PAIRS, FRAME, L1_LESSONS, KEY_A, KEY_B, L3_STAGE_A, L3_STAGE_B, buildLadder, tracePath,
  COLORS, COLOR_HEX, COLOR_ZH, L2_LETTERS, L2_SOLUTION, L2_ROUTES, L2_LESSONS, L2_TILES, l2SideColors } from './data.js?v=20261209d';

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
const setMsg = (el, text, kind = '') => { el.textContent = text; el.className = 'msg center ' + kind; };
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

function setPhase(phase) {
  me.cur.phase = phase; save();
  net.updatePlayer(me.id, { stage: `L${me.cur.level}${phase === 'read' ? 'R' : ''}` });
}
function penalize(ms) { me.cur.penalty = (me.cur.penalty || 0) + ms; save(); }
function tick() {
  $('timer').textContent = me && me.cur ? '⏱ ' + fmt(elapsed()) : '';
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
    b.textContent = r.label + (done ? ' ✓' : '');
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
      setMsg($('pzMsg'), `✅ ${word}`, 'good');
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
  $('lsStep').textContent = `第 ${n} 關完成 ✅`;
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
const LADDERS = { A: buildLadder(KEY_A), B: buildLadder(KEY_B) };
const G = { n: 26, W: 24, X0: 18, top: 30, H: 34 };
const gx = c => G.X0 + c * G.W;
const rungY = (L, c) => G.top + L * G.H + G.H / 2 + ((c % 3) - 1) * 7;
const TASKS = [
  ...L3_STAGE_A.map(q => ({ ...q, key: 'A' })),
  ...L3_STAGE_B.map(q => ({ ...q, key: 'B' })),
  { key: 'B', nums: [1], compare: true },
];
let l3 = null;  // { key, task, filled[], busy }

function drawLadder(which) {
  const lad = LADDERS[which], bottom = G.top + lad.layers * G.H + 8;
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

function trace(num) {
  return new Promise(res => {
    const { moves, end } = tracePath(LADDERS[l3.key], num - 1);
    const bottom = +$('ladder').dataset.bottom, pts = [[gx(num - 1), G.top]];
    for (const m of moves) { const y = rungY(m.layer, Math.min(m.from, m.to)); pts.push([gx(m.from), y], [gx(m.to), y]); }
    pts.push([gx(end), bottom]);
    const pl = $('trace');
    pl.setAttribute('points', pts.map(p => p.join(',')).join(' '));
    const len = pl.getTotalLength();
    pl.style.transition = 'none'; pl.style.strokeDasharray = len; pl.style.strokeDashoffset = len;
    void pl.getBoundingClientRect();
    pl.style.transition = 'stroke-dashoffset .8s ease-in-out'; pl.style.strokeDashoffset = 0;
    for (let c = 0; c < G.n; c++) { $('end' + c).setAttribute('fill', '#3b2a1e'); $('st' + c).setAttribute('fill', '#3b2a1e'); }
    $('st' + (num - 1)).setAttribute('fill', '#c8402f');
    const letter = String.fromCharCode(65 + end);
    $('traced').textContent = `${num} → …`;
    setTimeout(() => { $('end' + end).setAttribute('fill', '#c8402f'); $('traced').textContent = `${num} → ${letter}`; res(letter); }, 800);
  });
}

function startL3() {
  show('s-l3');
  const task = (me.cur && me.cur.l3task) || 0, key = TASKS[task].key;   // 中途關掉網頁可接續
  l3 = { key, task, filled: [], busy: false };
  drawLadder(key);
  $('keyTag').textContent = key === 'A' ? '配置甲' : '配置乙';
  if (!sessionStorage.getItem('seenRules3')) { sessionStorage.setItem('seenRules3', 1); modal('第 3 關｜鬼腳圖', L3_RULES); }
  renderTask();
}
const L3_RULES = `<p>數字 1～26 是起點，字母 A～Z 是終點。由上往下走，<b>遇到橫線就換到另一條直線</b>，再繼續往下。</p>
  <p>下方是密文。<b>依序點每個數字</b>，看它走到哪個字母，就能解出單字。</p>
  <p class="muted">解完三個字後，主持人會換一把密鑰（配置乙），看看同樣的方法會發生什麼事。</p>`;
$('l3Rules').onclick = () => modal('第 3 關｜鬼腳圖', L3_RULES);

function renderTask() {
  const t = TASKS[l3.task], row = $('chipRow');
  row.innerHTML = '';
  setMsg($('l3Msg'), '');
  $('traced').textContent = l3.task === 0 ? '點下面的數字，看它走到哪個字母' : '';
  if (t.compare) {
    $('qLine').textContent = '比較題：從 1 出發，配置甲到 A。換成配置乙呢？（可以先點 1 走走看）';
    const one = document.createElement('button');
    one.className = 'chip num'; one.innerHTML = '<b>1</b><i></i>';
    one.onclick = async () => { if (l3.busy) return; l3.busy = true; await trace(1); l3.busy = false; };
    row.appendChild(one);
    for (const opt of ['A', 'D', 'S', 'Z']) {
      const b = document.createElement('button');
      b.className = 'chip opt'; b.textContent = opt;
      b.onclick = () => {
        if (opt === KEY_B[0]) {
          setMsg($('l3Msg'), '✅ 甲→A、乙→D：換配置就像換密鑰！', 'good');
          setTimeout(finishGame, 900);
        } else { penalize(PEN_TAP); setMsg($('l3Msg'), '不對喔（罰 1 秒），點 1 走走看', 'bad'); shake(b); }
      };
      row.appendChild(b);
    }
    return;
  }
  const no = t.key === 'A' ? l3.task + 1 : l3.task - L3_STAGE_A.length + 1;
  $('qLine').textContent = `密文 ${t.key === 'A' ? '甲' : '乙'}-${no}：依序點每個數字`;
  l3.filled = [];
  t.nums.forEach((n, k) => {
    const b = document.createElement('button');
    b.className = 'chip num'; b.innerHTML = `<b>${n}</b><i></i>`;
    b.onclick = async () => {
      if (l3.busy) return;
      if (k !== l3.filled.length) { setMsg($('l3Msg'), '請從左邊開始依序點', 'bad'); shake(b); return; }
      l3.busy = true;
      const letter = await trace(n);
      b.querySelector('i').textContent = letter; b.classList.add('got');
      l3.filled.push(letter); l3.busy = false;
      if (l3.filled.length === t.nums.length) taskDone(t);
    };
    row.appendChild(b);
  });
}

function taskDone(t) {
  setMsg($('l3Msg'), `✅ ${t.ans}（${t.zh}）`, 'good');
  l3.task++;
  if (me.cur) { me.cur.l3task = l3.task; save(); }
  const next = TASKS[l3.task];
  setTimeout(() => {
    if (next.key !== l3.key) {           // 換密鑰
      l3.key = next.key; drawLadder(next.key);
      $('keyTag').textContent = '配置乙';
      $('keyBanner').classList.remove('hidden');
      setTimeout(() => { $('keyBanner').classList.add('hidden'); renderTask(); }, 2200);
    } else renderTask();
  }, 1000);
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
