// 連線層：有 Firebase 設定就用 Firestore，沒有就是單機模式。
import { firebaseConfig } from './firebase-config.js';

const FB = 'https://www.gstatic.com/firebasejs/12.18.0/';
export const online = !!(firebaseConfig && firebaseConfig.apiKey &&
  !String(firebaseConfig.apiKey).startsWith('PASTE') && firebaseConfig.projectId);

let fs = null, db = null;

export async function init() {
  if (!online) return false;
  const app = await import(FB + 'firebase-app.js');
  fs = await import(FB + 'firebase-firestore.js');
  db = fs.getFirestore(app.initializeApp(firebaseConfig));
  return true;
}

const DEFAULT_STATE = { status: 'lobby', round: 1, level: 1 };

// 遊戲狀態：game/state = { status: 'lobby' | 'running' | 'ended', round }
export function watchState(cb) {
  if (!online) { cb({ status: 'running', round: 0, level: 1 }); return () => {}; }
  return fs.onSnapshot(fs.doc(db, 'game', 'state'), snap => {
    cb(snap.exists() ? { ...DEFAULT_STATE, ...snap.data() } : DEFAULT_STATE);
  }, err => console.error(err));
}

export const NOW = '__server_now__';   // 用伺服器時間寫入（各裝置時鐘可能差好幾秒）
export async function setState(patch) {
  if (!online) return;
  const data = Object.fromEntries(Object.entries(patch).map(([k, v]) => [k, v === NOW ? fs.serverTimestamp() : v]));
  await fs.setDoc(fs.doc(db, 'game', 'state'), { ...data, updatedAt: fs.serverTimestamp() }, { merge: true });
}
export const millis = t => t == null ? null : typeof t === 'number' ? t : t.toMillis ? t.toMillis() : null;

export async function joinPlayer(data) {
  if (!online) return 'local-' + Math.random().toString(36).slice(2);
  const ref = await fs.addDoc(fs.collection(db, 'players'), { ...data, updatedAt: fs.serverTimestamp() });
  return ref.id;
}

export async function updatePlayer(id, patch) {
  if (!online || !id || id.startsWith('local-')) return;
  try {
    await fs.updateDoc(fs.doc(db, 'players', id), { ...patch, updatedAt: fs.serverTimestamp() });
  } catch (e) { console.error(e); }
}

export function watchPlayers(round, cb) {
  if (!online) { cb([]); return () => {}; }
  const q = fs.query(fs.collection(db, 'players'), fs.where('round', '==', round));
  return fs.onSnapshot(q, snap => cb(snap.docs.map(d => ({ id: d.id, ...d.data() }))),
    err => console.error(err));
}
