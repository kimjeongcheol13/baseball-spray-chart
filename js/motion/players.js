// 동작 분석 — 같은 선수 묶음: 저장 이름이 달라도(「세인트루이스 시절 오승환」 · 「오승환 2023」) 한 번 묶으면 이 기기에 기억한다
//  · 앱은 영상으로 선수를 알아보지 않는다. 기본은 이름 글자가 같아야 같은 선수이고, 다른 이름은 사용자가 묶어야 같은 선수가 된다
//  · links = { 이름: 대표 이름 } — 대표 이름 자신은 적지 않는다. 묶음 = 대표 이름 + 대표 이름을 가리키는 이름들
//  · 저장한 기록의 이름은 바꾸지 않는다. AI 훈련 코치 · 측정 숫자 내보내기 · 내 기록 추이 · 촬영 점검의 지난 기록이 이 묶음을 쓴다
export const PLAYERS_KEY = 'sl_motion_players';

const clean = (name) => (name || '').trim();

// 이름 → 그 묶음의 대표 이름 (묶지 않은 이름은 자기 자신). hasOwn — 「constructor」 같은 이름이 Object 기본 칸을 읽지 않게
export const rootOf = (links, name) => { const n = clean(name); return Object.hasOwn(links, n) ? links[n] : n; };

// 같은 선수인지
export const samePerson = (links, a, b) => rootOf(links, a) === rootOf(links, b);

// 이름 → 같은 묶음의 이름 전부 [대표 이름, ...나머지]
export function namesOf(links, name) {
  const root = rootOf(links, name);
  return [root, ...Object.keys(links).filter((n) => links[n] === root)];
}

// name 의 묶음 전체를 other 의 묶음에 합친다(대표 = other 쪽 대표) → 새 links
export function linkNames(links, name, other) {
  const from = rootOf(links, name), to = rootOf(links, other);
  if (!from || !to || from === to) return links;
  const next = { ...links };
  for (const n of namesOf(links, from)) next[n] = to;
  return next;
}

// name 하나만 묶음에서 뺀다 → 새 links. name 이 대표였으면 남은 이름 중 첫째가 대표가 된다
export function unlinkName(links, name) {
  const n = clean(name), rest = namesOf(links, n).filter((x) => x !== n);
  const next = { ...links };
  delete next[n];
  if (rootOf(links, n) === n && rest.length) {
    const [root, ...others] = rest;
    delete next[root];
    for (const x of others) next[x] = root;
  }
  return next;
}

// 묶기 버튼 순서: 지금 이름과 같은 한글 낱말(2글자 이상, 예: 오승환)이 들어간 이름을 앞에 → { shared, rest }
const wordsOf = (name) => clean(name).split(/[^가-힣]+/).filter((w) => w.length >= 2);
export function splitByWord(name, others) {
  const mine = new Set(wordsOf(name));
  const shares = (n) => wordsOf(n).some((w) => mine.has(w));
  return { shared: others.filter(shares), rest: others.filter((n) => !shares(n)) };
}

// ── 저장소 (읽기 실패는 빈 묶음, 쓰기 실패는 false — 이번 실행에서만 묶인다)
export function readPlayers(storage = localStorage) {
  try { return JSON.parse(storage.getItem(PLAYERS_KEY)) || {}; } catch (e) { return {}; }
}

export function writePlayers(links, storage = localStorage) {
  try { storage.setItem(PLAYERS_KEY, JSON.stringify(links)); return true; } catch (e) { console.warn('[motion] 같은 선수 묶음을 저장하지 못했어요', e); return false; }
}
