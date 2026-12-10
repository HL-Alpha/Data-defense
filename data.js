// 關卡資料：來自「資料保衛戰」Level 1、Level 3 主持人解答頁。

// ---------- Level 1 邊緣拼圖 ----------
// 邊的順序：上、右、下、左。route = 粗線從中心通往哪些邊 (T/R/B/L)。
export const FRAME = '外框';
export const TILES = [
  { id: 'F', name: '資料起點',     ch: 'S', e: [FRAME, '陌生登入連結', '不同網站帳號', FRAME], route: 'LR' },
  { id: 'B', name: '連結查證站',   ch: 'A', e: [FRAME, '有人索取驗證碼', '手機需要解鎖', '官方管道查證'], route: 'LR' },
  { id: 'H', name: '驗證碼保護站', ch: 'F', e: [FRAME, FRAME, '帳號加強保護', '拒絕提供驗證碼'], route: 'LB' },
  { id: 'D', name: '加密通道站',   ch: 'A', e: ['使用不同密碼', '離開共用電腦', '私人訊息傳送', FRAME], route: 'RB' },
  { id: 'I', name: '安全更新站',   ch: 'D', e: ['設定螢幕鎖定', '系統安全更新', '陌生檔案下載', '立即鎖定螢幕'], route: 'LR' },
  { id: 'A', name: '兩步驗證站',   ch: 'E', e: ['啟用兩步驗證', FRAME, '共用電腦用完', '安裝官方更新'], route: 'TL' },
  { id: 'G', name: '備份還原站',   ch: 'T', e: ['使用加密通道', '重要作業遺失', FRAME, FRAME], route: 'TR' },
  { id: 'C', name: '隱私檢查站',   ch: 'A', e: ['先向可信者查證', '照片露出住址', FRAME, '從備份還原'], route: 'LR' },
  { id: 'E', name: '安全終點',     ch: '!', e: ['登出個人帳號', FRAME, FRAME, '遮蔽個人資料'], route: 'LR' },
];

// 情境 ↔ 正確行動
export const PAIRS = [
  ['陌生登入連結', '官方管道查證'],
  ['有人索取驗證碼', '拒絕提供驗證碼'],
  ['不同網站帳號', '使用不同密碼'],
  ['手機需要解鎖', '設定螢幕鎖定'],
  ['帳號加強保護', '啟用兩步驗證'],
  ['離開共用電腦', '立即鎖定螢幕'],
  ['系統安全更新', '安裝官方更新'],
  ['私人訊息傳送', '使用加密通道'],
  ['陌生檔案下載', '先向可信者查證'],
  ['共用電腦用完', '登出個人帳號'],
  ['重要作業遺失', '從備份還原'],
  ['照片露出住址', '遮蔽個人資料'],
];

export const L1_PASS = 'SAFEDATA!';
export const L1_LESSONS = [
  ['為什麼有了密碼，還要兩步驗證？', '降低密碼外洩後被登入的風險。'],
  ['加密後就一定安全嗎？', '仍要確認收件人，也要保護自己的裝置。'],
  ['備份能阻止檔案遺失嗎？', '不能保證，但可以協助還原資料。'],
];

// ---------- Level 3 旋轉鬼腳圖 ----------
// 起點 1~26 走到的終點字母
export const KEY_A = 'ACIEGBFQHDNLKMRJSOXVTUZWPY'; // 配置甲

// hint：full 紅線／faint 淡線／none 不給線。
// 第一階段 dec：給密文數字 → 選明文字母；第二階段 enc：給明文字母 → 選密文數字。
// 密文由 KEY_A 自動算出：HASH = 9 1 17 9、HACK = 9 1 2 13、MERRY XMAS = 14 4 15 15 26  19 14 1 17
export const L3_TASKS = [
  { mode: 'dec', word: 'HASH', zh: '雜湊', hint: 'full' },
  { mode: 'enc', word: 'HACK', zh: '駭入', hint: 'faint' },
  { mode: 'dec', word: 'MERRY XMAS', zh: '聖誕快樂', final: true, hint: 'none' },
];

// 用奇偶交換排序把對應表變成一張鬼腳圖：每一次相鄰交換＝一條橫線。
// 回傳 { layers, rungs: [{layer, col}] }，col 與 col+1 之間有橫線。
export function buildLadder(key) {
  const n = key.length;
  const target = s => key.charCodeAt(s) - 65; // 起點 s (0-based) 應到的欄
  const arr = [...Array(n).keys()];
  const rungs = [];
  let layer = 0, parity = 0, quiet = 0;
  while (quiet < 2) {
    let swapped = false;
    for (let c = parity; c + 1 < n; c += 2) {
      if (target(arr[c]) > target(arr[c + 1])) {
        [arr[c], arr[c + 1]] = [arr[c + 1], arr[c]];
        rungs.push({ layer, col: c });
        swapped = true;
      }
    }
    if (swapped) { layer++; quiet = 0; } else quiet++;
    parity ^= 1;
  }
  return { layers: layer, rungs };
}

// 從起點 s (0-based) 往下走，回傳經過的欄位序列 [{layer, from, to}] 與終點欄
export function tracePath(ladder, s) {
  const byLayer = new Map();
  for (const r of ladder.rungs) {
    if (!byLayer.has(r.layer)) byLayer.set(r.layer, []);
    byLayer.get(r.layer).push(r.col);
  }
  let col = s;
  const moves = [];
  for (let L = 0; L < ladder.layers; L++) {
    const cols = byLayer.get(L) || [];
    if (cols.includes(col)) { moves.push({ layer: L, from: col, to: col + 1 }); col++; }
    else if (cols.includes(col - 1)) { moves.push({ layer: L, from: col, to: col - 1 }); col--; }
  }
  return { moves, end: col };
}

// ---------- Level 2 四色交錯 ----------
// 每片四個字母圈：左上紅、右上藍、左下綠、右下紫。不可旋轉。
export const COLORS = ['R', 'B', 'G', 'P'];
export const COLOR_HEX = { R: '#c8402f', B: '#2f6fb5', G: '#3e8e4f', P: '#7a4c9f' };
export const COLOR_ZH = { R: '紅', B: '藍', G: '綠', P: '紫' };
export const L2_LETTERS = {           // [紅, 藍, 綠, 紫]
  H: 'PCRS', C: 'ANEI', F: 'SEST', A: 'ORIU', I: 'WYWV', D: 'SPLN', G: 'RDFR', B: 'DEAI', E: 'STLA',
};
export const L2_SOLUTION = 'HCFAIDGBE';     // 上排 H C F／中排 A I D／下排 G B E
export const L2_ROUTES = {
  R: { word: 'PASSWORDS', zh: '密碼',     order: 'HCFDIAGBE', in: 'L', out: 'R' },
  B: { word: 'ENCRYPTED', zh: '已加密的', order: 'FCHAIDEBG', in: 'T', out: 'B' },
  G: { word: 'FIREWALLS', zh: '防火牆',   order: 'GAHCIBEDF', in: 'L', out: 'R' },
  P: { word: 'ANTIVIRUS', zh: '防毒軟體', order: 'EDFCIBGAH', in: 'B', out: 'T' },
};
export const L2_LESSONS = {
  R: '不同帳號使用不同密碼，並搭配多因素驗證。',
  B: '加密能保護資料內容；仍須確認對象及保護裝置。',
  G: '依規則管理網路連線；不能阻擋所有資安威脅。',
  P: '協助偵測惡意程式；仍需更新及謹慎下載。',
};
const SIDES = ['T', 'R', 'B', 'L'];
const DIR = { T: [-1, 0], R: [0, 1], B: [1, 0], L: [0, -1] };
// 依解答推出每片每色從哪一邊進、哪一邊出：L2_TILES[id][color] = [進, 出]
export const L2_TILES = (() => {
  const pos = id => { const i = L2_SOLUTION.indexOf(id); return [Math.floor(i / 3), i % 3]; };
  const sideTo = (a, b) => SIDES.find(s => DIR[s][0] === b[0] - a[0] && DIR[s][1] === b[1] - a[1]);
  const opp = { T: 'B', B: 'T', L: 'R', R: 'L' };
  const t = {};
  for (const c of COLORS) {
    const { order, in: inS, out: outS } = L2_ROUTES[c];
    [...order].forEach((id, k) => {
      const p = pos(id);
      const enter = k === 0 ? inS : opp[sideTo(pos(order[k - 1]), p)];
      const exit = k === order.length - 1 ? outS : sideTo(p, pos(order[k + 1]));
      (t[id] = t[id] || {})[c] = [enter, exit];
    });
  }
  return t;
})();
// 某片某一邊有哪些顏色（排序字串，如 "BG"）
export const l2SideColors = (id, side) =>
  COLORS.filter(c => L2_TILES[id][c].includes(side)).join('');
