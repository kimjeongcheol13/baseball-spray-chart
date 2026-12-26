// 동작 분석 — 실험 측정으로 잰 공 숫자 기록(sl_motion_balls). 이 키를 읽고 쓰는 곳은 이 파일뿐이다
//  · 동작 기록(sl_motion_log)과 따로 둔다: 공 숫자는 동작 분석 없이도 잴 수 있고, 한 영상에서 여러 번 잰다
//  · 이 기기에만 둔다(올리지 않는다). 기록 하나 = { id, at, name, mode, kind, hand, value }
//    value: speed { kmh, low, high } · spin { rpm, low, high } · move { arm, armLow, armHigh, ivb, ivbLow, ivbHigh }(팔 쪽 +)
//           launch { deg, kmh(길이 기준 없으면 null) }
//    구속에는 { basis: 'release'(놓는 순간 속도), how: 'hand' | 'auto' | 'ai'(잰 방법) }도 붙는다. 없으면 옛 기록 — 읽는 법은 stuff.js savedSpeed
const KEY = 'sl_motion_balls';
const MAX_ENTRIES = 300;   // 넘으면 가장 오래된 것부터 빠진다(한 개 약 0.2KB)
const KINDS = new Set(['speed', 'spin', 'move', 'launch']);

const valid = (e) => !!(e && e.id && KINDS.has(e.kind) && e.value && typeof e.value === 'object');

// 저장된 공 기록(최신이 앞). 못 읽거나 깨졌으면 빈 배열
export function loadBalls(storage = localStorage) {
  let raw;
  try { raw = storage.getItem(KEY); } catch (e) { console.warn('[motion] 공 기록을 읽지 못했어요', e); return []; }
  if (!raw) return [];
  try {
    const list = JSON.parse(raw);
    return Array.isArray(list) ? list.filter(valid) : [];
  } catch (e) { console.warn('[motion] 공 기록 형식이 올바르지 않아요', e); return []; }
}

function writeBalls(list, storage) {
  try { storage.setItem(KEY, JSON.stringify(list)); return true; } catch (e) { console.warn('[motion] 공 기록을 저장하지 못했어요', e); return false; }
}

const newId = () => (globalThis.crypto && crypto.randomUUID ? crypto.randomUUID() : `b${Date.now()}${Math.random().toString(36).slice(2, 8)}`);

// { name, mode, kind, hand, value, … } → 저장한 기록 | null(저장 실패 · 형식 틀림)
export function addBall(entry, storage = localStorage, now = new Date()) {
  const saved = { ...entry, id: newId(), at: now.toISOString(), name: (entry.name || '').trim() };
  if (!valid(saved)) return null;
  return writeBalls([saved].concat(loadBalls(storage)).slice(0, MAX_ENTRIES), storage) ? saved : null;
}

export function removeBall(id, storage = localStorage) {
  return writeBalls(loadBalls(storage).filter((e) => e.id !== id), storage);
}

// 같은 선수(이름 글자 그대로) · 같은 종류(투수/타자)의 기록 — 최신이 앞
export const ballsOf = (list, name, mode) => list.filter((e) => e.name === (name || '').trim() && e.mode === mode);

// 잰 것마다 가장 최근 하나 → { speed, spin, move, launch } (없는 것은 빠진다)
export function latestByKind(list) {
  const out = {};
  for (const e of list) if (!out[e.kind]) out[e.kind] = e;
  return out;
}
