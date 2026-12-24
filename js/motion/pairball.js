// 동작 분석(컴퓨터) — 두 영상에서 같은 공 하나를 골라 그 앞뒤의 관절을 읽는다. 화면은 모른다
//  · 같은 소리가 녹음돼 있으면 소리로 시작 차이를 재서 맞춘다(soundsync.js). 한쪽 영상에서만 공을 찾아도 된다
//    그래도 두 영상에서 다 찾아 본다 — 한쪽이 엉뚱한 순간을 골랐으면 서로 달라서 알 수 있다
//  · 소리로 알 수 없으면 두 영상에서 찾은 순간의 간격을 견준다(pairup.js pairMoments)
//  · view = { source(pairfind.js), given(정해진 순간 · 영상 초 | null), picked(사용자가 직접 정했나), cache(앞서 찾은 것을 담아 두는 빈 객체), hooks }
//  · say(글자) = 두 영상에 함께 하는 일을 알릴 때
import { findMarks, readFixed, readMark } from './pairfind.js?v=21';
import { bothInside, pairBySound, pairMoments } from './pairup.js?v=1';
import { loadSound, soundShift } from './soundsync.js?v=1';

const SOUND_MAX = 600e6;   // 이보다 큰 파일은 소리를 풀지 않는다(파일을 통째로 메모리에 올려야 한다)
const READERS = { findMarks, readFixed, readMark, loadSound };   // 테스트는 엔진 없이 돌게 가짜를 넣는다

// → { ok: true, shots: [{ read, mark(영상 초) } 둘], balls(찾은 공의 수), sure(같은 공인지 확인했나), rough(순간을 또렷이 못 찾았나) }
//  | { ok: false, reason: 'stopped'(그만두기) | 'none'(at 번째 영상에서 못 찾음) | 'many'(어느 공끼리 같은지 모름) | 'alone'(한쪽에만 있는 공), at }
export async function readSameBall(views, opt, say, readers = READERS) {
  const job = { views, opt, say, readers, ends: views.map(({ source }) => source.video.duration / source.slow) };
  const shift = views.every((v) => v.picked) ? null : await soundBetween(job);
  const found = await (shift === null ? byMoments(job) : bySound(job, shift));
  if (!found.pair) return { ok: false, ...found };
  const shots = await readShots(job, found.pair, shift);
  if (!shots) return { ok: false, reason: 'stopped' };
  const { sure, rough } = found.pair;
  return { ok: true, shots, balls: found.balls, sure, rough: Boolean(rough || shots.some((shot) => shot.rough)) };
}

// 소리로 잰 시작 차이(영상 2 의 시각 − 영상 1 의 시각 · 초) | null(알 수 없다)
//  · 느리게 늘린 영상은 소리가 없거나 같이 늘어나 있어 견주지 않는다
async function soundBetween({ views, say, readers }) {
  const [a, b] = views.map((v) => v.source.blob), { cache } = views[0];
  if (views.some((v) => v.source.slow !== 1) || Math.max(a.size, b.size) > SOUND_MAX) return null;
  if (cache.sound?.other === b) return cache.sound.shift;
  say('두 영상의 소리를 견주는 중…');
  const first = await readers.loadSound(a), second = first && await readers.loadSound(b);
  cache.sound = { other: b, shift: second ? soundShift(first, second) : null };
  return cache.sound.shift;
}

// ── 같은 공 고르기 → { pair(pairup.js), balls } | { reason, at } ──────────────
// 영상에서 찾은 순간들(실제 초) | null(그만두기)
async function marksOf({ views, opt, readers }, i) {
  const { source, cache, hooks } = views[i];
  cache.found ??= await readers.findMarks(source, opt, hooks);
  return cache.found && cache.found.marks.map((t) => t / source.slow);
}

// 정해진 순간들. 직접 정한 것이 있으면 저장한 기록의 순간은 보지 않는다(소리로 직접 정한 쪽에 맞춘다)
function givenLists(views) {
  const picked = views.some((v) => v.picked);
  return views.map((v) => (v.given !== null && (v.picked || !picked) ? [v.given] : []));
}

async function bySound(job, shift) {
  const pairOf = (lists) => pairBySound(...lists, shift, ...job.ends), given = givenLists(job.views), lists = [[], []];
  if (given.some((list) => list.length)) return pairOf(given) ? { pair: { ...pairOf(given), rough: false }, balls: 1 } : { reason: 'alone' };
  for (const i of [0, 1]) {
    lists[i] = await marksOf(job, i);
    if (!lists[i]) return { reason: 'stopped' };
  }
  if (!lists.some((list) => list.length)) return { reason: 'none', at: 0 };
  return pairOf(lists) ? { pair: pairOf(lists), balls: mostOf(lists) } : { reason: 'alone' };
}

async function byMoments(job) {
  const { views, ends } = job, fixed = views.map(({ given, source }) => (given === null ? null : given / source.slow)), lists = [[], []];
  if (fixed.every((t) => t !== null)) return { pair: { a: fixed[0], b: fixed[1], sure: views.every((v) => v.picked) }, balls: 1 };
  for (const i of fixed[0] === null ? [0, 1] : [1, 0]) {
    if (fixed[i] !== null && lists[1 - i].length === 1) continue;   // 짝이 될 공이 하나뿐이다
    lists[i] = await marksOf(job, i);
    if (!lists[i]) return { reason: 'stopped' };
    if (!lists[i].length && fixed[i] === null) return { reason: 'none', at: i };
  }
  const pair = pairMoments(...lists, ...fixed);
  if (!pair) return { reason: 'many' };
  return bothInside(pair, ...ends) ? { pair, balls: mostOf(lists) } : { reason: 'alone' };
}

const mostOf = (lists) => Math.max(...lists.map((list) => list.length));

// ── 고른 공의 앞뒤 읽기 → [영상 1, 영상 2] | null(그만두기) ──────────────────
//  · 스스로 찾은 순간은 읽은 관절로 다시 다듬는다. 정해진 순간은 그대로 쓴다
//  · 소리로 시작 차이를 알면 공을 찾은 영상(pair.from)만 다듬고, 다른 영상은 그만큼 같이 옮긴다
async function readShots({ views, opt, readers, ends }, { a, b, from = 0 }, shift) {
  const marks = [a * views[0].source.slow, b * views[1].source.slow], shots = [];
  for (const i of from ? [1, 0] : [0, 1]) {
    const { source, given, cache, hooks } = views[i], synced = shift !== null && i !== from;
    const aim = synced ? Math.max(0, Math.min(ends[i], marks[i] + shots[from].mark - marks[from])) : marks[i];
    shots[i] = given !== null || synced ? await readers.readFixed(source, opt, aim, hooks)
      : await readers.readMark(source, opt, aim, hooks, cache.found.whole);
    if (!shots[i]) return null;
  }
  return shots;
}
