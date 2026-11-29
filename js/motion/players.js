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

// ── 예전 「「이름」 기록과 견주기」(한 번만 묶고 잊던 버튼)로 묶었던 이름 옮기기 — 이 기기에서 처음 한 번만
//  · 그 버튼으로 받은 코치 결과(sl_motion_coach 값)에는 같이 견준 이름(alias)과, 결과를 만든 기록 번호(스냅숏의 마지막 기록)가 남아 있다
//  · 기록 번호로 저장 기록(sl_motion_log)의 이름을 찾아 alias 와 묶는다. 저장 전 기록 · 지운 기록은 이름을 알 수 없어 건너뛴다
//  · 새 결과(name 칸이 있음)는 이미 이 묶음으로 만든 것이라 보지 않는다
export const MIGRATED_KEY = 'sl_motion_players_old';

// 옛 코치 결과들 + 저장 기록 → 묶을 이름 쌍 [[결과를 만든 이름, 같이 견준 이름], ...]
export function oldLinkPairs(results, log) {
  const nameOf = new Map(log.map((e) => [String(e.id), clean(e.name)]));
  return results.filter((r) => r && !('name' in r) && Array.isArray(r.alias)).flatMap((r) => {
    const sessions = (r.snapshot && r.snapshot.sessions) || [], last = sessions[sessions.length - 1];
    const name = last ? nameOf.get(String(last.session_id)) : '';
    return name ? r.alias.map((other) => [name, other]) : [];
  });
}

// 이름 쌍들을 차례로 묶는다 → 새 links
export const linkPairs = (links, pairs) => pairs.reduce((acc, [name, other]) => linkNames(acc, name, other), links);

// 처음 한 번 옮긴다 → 옮긴 쌍 수. 옮겼다는 표시(MIGRATED_KEY)를 남겨, 나중에 사용자가 푼 묶음을 되살리지 않는다
//  · 표시를 먼저 쓴다 — 묶음만 써지고 표시가 못 써지면 다음에 또 옮겨 푼 묶음이 되살아난다
//  · 묶음을 못 쓰면 표시를 지운다(다음에 다시 해 본다)
export function migrateOldLinks(results, log, storage = localStorage) {
  try {
    if (storage.getItem(MIGRATED_KEY)) return 0;
    storage.setItem(MIGRATED_KEY, '1');
    const pairs = oldLinkPairs(results, log);
    if (pairs.length && !writePlayers(linkPairs(readPlayers(storage), pairs), storage)) {
      storage.removeItem(MIGRATED_KEY);
      return 0;
    }
    return pairs.length;
  } catch (e) {
    console.warn('[motion] 예전 같은 선수 묶음을 옮기지 못했어요', e);
    return 0;
  }
}
