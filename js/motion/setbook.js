// 동작 분석 — 「한꺼번에 분석」한 표(sl_motion_sets). 이 키를 읽고 쓰는 곳은 이 파일뿐이다
//  · 표 하나 = 영상 하나에서 찾은 순간들을 차례로 잰 것. 이 기기에만 둔다(올리지 않는다). 관절 좌표 · 영상은 넣지 않는다
//  · 표 = { id, at, name, mode, hand, slow, model, region(손으로 감싼 네모 | null), auto(false = 네모를 지웠다), fps, calc, video: { sig, name }, rows }
//    줄(rows) = batch.js rowOf 가 만든 것
const KEY = 'sl_motion_sets';
export const MAX_SETS = 50;   // 넘으면 가장 오래된 표부터 빠진다(줄 30개짜리 표 하나 약 12KB)

const valid = (s) => Boolean(s && s.id && s.mode && Array.isArray(s.rows));

// 저장한 표(최신이 앞). 못 읽거나 깨졌으면 빈 배열
export function loadSets(storage = localStorage) {
  let raw;
  try { raw = storage.getItem(KEY); } catch (e) { console.warn('[motion] 표를 읽지 못했어요', e); return []; }
  if (!raw) return [];
  try {
    const list = JSON.parse(raw);
    return Array.isArray(list) ? list.filter(valid) : [];
  } catch (e) { console.warn('[motion] 저장된 표 형식이 올바르지 않아요', e); return []; }
}

function writeSets(list, storage) {
  try { storage.setItem(KEY, JSON.stringify(list)); return true; } catch (e) { console.warn('[motion] 표를 저장하지 못했어요', e); return false; }
}

// 표를 넣는다(같은 id 가 있으면 바꾼다) → 저장 성공 여부
export function putSet(set, storage = localStorage) {
  return updateSet(set.id, set, storage) || writeSets([set].concat(loadSets(storage).filter((s) => s.id !== set.id)).slice(0, MAX_SETS), storage);
}
export const removeSet = (id, storage = localStorage) => writeSets(loadSets(storage).filter((s) => s.id !== id), storage);

// 표 하나의 일부 칸만 바꾼다(선수 이름). 없는 표면(다른 탭에서 지웠다) false
export function updateSet(id, patch, storage = localStorage) {
  const list = loadSets(storage);
  return list.some((s) => s.id === id) && writeSets(list.map((s) => (s.id === id ? { ...s, ...patch } : s)), storage);
}

// 표의 k 번째 줄에서 일부 칸만 바꾼다(구종 · 빼기)
export function updateRow(id, k, patch, storage = localStorage) {
  const set = loadSets(storage).find((s) => s.id === id);
  return Boolean(set) && updateSet(id, { rows: set.rows.map((r, i) => (i === k ? { ...r, ...patch } : r)) }, storage);
}
