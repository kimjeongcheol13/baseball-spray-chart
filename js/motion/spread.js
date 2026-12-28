// 동작 분석 — 숫자의 흔들림 폭(±) 재기 (순수 함수)
//  · 같은 영상이라도 계산 방법을 조금만 바꾸면 피크 값이 달라진다. 그 폭을 함께 보여 줘야 「지난번보다 빨라졌다」 같은 말을 믿을 수 있다
//  · 바꿔 보는 것 두 가지
//     1) 평활 폭을 0.6배 · 1.4배로(다듬기를 덜 · 더 했을 때)
//     2) 피크가 난 프레임과 그 앞뒤 한 프레임을 하나씩 가까운 깨끗한 프레임 사이 값으로 바꿔서(피크가 프레임 하나에 기대고 있는지, between)
//        튐으로 뺀 프레임은 처음 계산 그대로 고정한다 — 튐 판정이 기기마다 갈리는 흔들림은 이 폭에 들어가지 않는다
//    임팩트 · 릴리스 순간은 처음 계산한 자리로 고정한다. 흔들림 폭 = 처음 값에서 가장 멀어진 거리
//  · 이 폭은 「같은 영상 안」의 흔들림이다. 엔진이 사람을 다르게 잡으면(가려짐 · 흐린 화면) 다시 분석했을 때 이보다 더 달라질 수 있다
import { analyzeMotion, rivalOf, handPeaks } from './analyze.js?v=56';
import { LM, visible } from './landmarks.js?v=16';
import { MOMENT_SPLIT_S, SIGHT_GAP_S, TAIL_GAP_AFTER_S } from './rules.js?v=22';
import { frameCell } from './timeaxis.js?v=1';

// 넓히는 쪽은 1.4배: 꼭대기를 덜 깎는 다듬기(boost.js smoothPeaks)는 1.6배면 깨끗한 동작에서도 폭이 16% 로 나왔다.
//  1.4배면 60fps 투구 길이(0.16초)에서 9% — 예전 다듬기의 1.6배(10%)와 비슷하다(계산으로 맞춤, 2026-12-16)
const SMOOTH_SCALES = [0.6, 1.4];
// 분리각이 동작 내내 이만큼도 안 변하면(°) 몸의 꼬임이 아니라 골반선 · 어깨선이 처음부터 어긋나게 잡힌 값으로 본다
//  · 실제 중계 영상(2026-11-23): 문제 장면을 9번 분석하니 동작 중 변한 폭이 2~8° 였고 분리각이 부호에 따라 28° · 0° 로 갈렸다.
//    정상 투구 장면은 3번 모두 28~37° 변했다 → 두 무리 사이인 15° 로 둔다. 영상 두 장면으로 정한 값이라 더 확인이 필요하다
const SEP_STATIC = 15;
const DROP_AROUND = [-1, 0, 1];
export const SPREAD_KEYS = ['pelvisPeak', 'trunkPeak', 'maxSeparation'];
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const EMPTY = { world: null, image: null };

// k 번째 프레임만 가장 가까운 깨끗한 앞 · 뒤 프레임 사이의 직선 값으로 바꾼 프레임 목록(어느 쪽도 없으면 「못 찾음」)
//  · 깨끗한 프레임 = 골반 · 어깨가 보이고 처음 계산이 튐으로 빼지 않은 프레임(bad[i] 가 아님)
//  · 비우면 안 된다: 빈칸 너머 두 칸 사이에 실제로 빨리 돈 골반(60fps 두 칸 약 60°)을 analyze.js 가 「좌우 뒤집힘」으로 보고 지워
//    피크가 1615 → 663°/s 로 떨어졌고, 엔진(폰 · 컴퓨터 GPU · CPU)에 따라 이 경계를 넘나들어 같은 투구의 신뢰도가 높음 · 낮음으로 뒤집혔다
//  · 바로 옆 두 프레임의 가운데 값도 안 된다: 옆 두 칸이 모두 튄 프레임이면 엉뚱한 값이 들어가 실제 회전이 지워졌다(1613 → 342°/s).
//    가장 가까운 깨끗한 프레임으로 바꾸자 같은 6곳의 폰 · 컴퓨터 GPU · CPU 판정이 엉터리 숫자 두 곳 말고 모두 같아졌다(2026-12-12)
const TORSO = [LM.L_HIP, LM.R_HIP, LM.L_SHOULDER, LM.R_SHOULDER];
const along = (a, b, w) => a + (b - a) * w;
const lerp = (p, q, w) => ({
  x: along(p.x, q.x, w), y: along(p.y, q.y, w), z: along(p.z, q.z, w),
  visibility: Math.min(p.visibility ?? 1, q.visibility ?? 1),
});
const lerpList = (a, b, w) => (a && b ? a.map((p, j) => lerp(p, b[j], w)) : null);
function between(frames, k, bad) {
  const clean = (i) => Boolean(frames[i]) && visible(frames[i].world, ...TORSO) && !bad[i];
  let p = k - 1, q = k + 1;
  while (p >= 0 && !clean(p)) p--;
  while (q < frames.length && !clean(q)) q++;
  if (p < 0 || q >= frames.length) return EMPTY;
  const w = (k - p) / (q - p);
  return { world: lerpList(frames[p].world, frames[q].world, w), image: lerpList(frames[p].image, frames[q].image, w) };
}
const without = (frames, k, bad) => frames.map((f, i) => (i === k ? between(frames, k, bad) : f));

// 분리각이 가장 컸던 프레임(analyze.js 와 같은 구간: 창 시작 ~ 임팩트 · 릴리스)
function separationPeak(result) {
  const s = result.series.separation, from = result.window.from, to = result.events.unshifted;
  let best = null;
  for (let i = from; i <= to; i++) if (num(s[i]) && (best === null || s[i] > s[best])) best = i;
  return best;
}

// input = analyzeMotion 에 넣은 값, base = 그 결과 → { pelvisPeak, trunkPeak, maxSeparation } (각각 흔들림 폭 · 잴 수 없으면 null)
export function estimateSpread(input, base) {
  const out = Object.fromEntries(SPREAD_KEYS.map((k) => [k, null]));
  if (!base || !base.ok) return out;
  const fixed = { ...input, eventIndex: base.events.main, handIndex: base.events.unshifted, smoothScale: 1 }, runs = [];
  for (const smoothScale of SMOOTH_SCALES) runs.push(analyzeMotion({ ...fixed, smoothScale }));
  const peaks = new Set();
  // 분리각을 못 쟀으면(analyze.js MAX_SEPARATION) 그 자리를 빼 보는 계산은 할 필요가 없다
  const sepAt = num(base.metrics.maxSeparation) ? separationPeak(base) : null;
  for (const at of [base.events.pelvisPeak, base.events.trunkPeak, sepAt]) {
    if (at === null || at === undefined) continue;
    for (const d of DROP_AROUND) if (at + d >= 0 && at + d < input.frames.length) peaks.add(at + d);
  }
  //  · 프레임을 바꿔 다시 잴 때는 처음 계산이 튐으로 뺀 프레임을 먼저 빼고 잰다: 한 프레임만 바꿔도 튐 규칙(analyze.js dropJumps)이
  //    「빠른 실제 회전」과 「한 칸 튐」 중 다른 쪽을 골라 실제 회전 4프레임을 지웠고(1595 → 813°/s), 같은 투구가 폰에서만 「낮음」이 됐다.
  //    폰 1595 · 컴퓨터 1613°/s 로 숫자는 맞았다(갤럭시 S22 · 투구 영상 6곳, 2026-12-12)
  const bad = base.jumps.pelvis.map((j, i) => j || base.jumps.trunk[i]);
  for (const k of peaks) runs.push(analyzeMotion({ ...fixed, frames: without(input.frames, k, bad), jumps: base.jumps }));
  //  · 회전 속도는 상한(rules.js SPIN_MAX)으로 비우기 전 값으로 견준다 — 980 인 투구가 다시 잰 한 번에 1010 이 돼 비면
  //    폭이 값 전체가 되어 「흔들림이 커요」로 잘못 알렸다(2026-12-13 독립 검토)
  for (const key of SPREAD_KEYS) out[key] = spreadOf(rawOf(base, key), runs.filter((r) => r.ok).map((r) => rawOf(r, key)));
  // 분리각이 동작 내내 그대로면, 그 값은 처음부터 있던 어긋남과 구분되지 않는다 → 폭을 그 어긋남의 크기만큼으로 넓힌다
  const still = separationStill(base);
  if (still && num(base.metrics.maxSeparation)) out.maxSeparation = Math.max(out.maxSeparation || 0, still.offset);
  return out;
}

// 결과의 key 숫자 — 회전 속도가 상한으로 비었으면 비우기 전 피크 값(시계열의 피크 프레임) · 50fps 미만으로 비운 것은 그대로 null
const RAW_SERIES = { pelvisPeak: 'pelvisVel', trunkPeak: 'trunkVel' };
function rawOf(r, key) {
  const s = RAW_SERIES[key], at = r.events[key];
  if (num(r.metrics[key]) || !s || !r.quality.notes.includes('tooFast') || !num(at)) return r.metrics[key];
  return r.series[s][at];
}

// 기본값 v0 와 조금씩 바꿔 다시 잰 값들 → 흔들림 폭 | null(v0 를 못 쟀음)
//  · 다시 잰 값 중 하나라도 못 쟀으면(분리각: 좌우를 바꿔 잡은 프레임이 구간에 들어옴) 기본값도 그 옆이라 부풀었을 수 있다 →
//    폭을 값 전체(|v0|)로 둬서 비교에 쓰지 않게 한다(coach.js 흔들림 폭이 값의 일정 비율을 넘으면 뺀다)
export function spreadOf(v0, others) {
  if (!num(v0)) return null;
  if (others.some((v) => !num(v))) return Math.abs(v0);
  return others.length ? Math.max(...others.map((v) => Math.abs(v - v0))) : null;
}

// 분리각이 동작 내내 거의 그대로였나 → { from, to(그 구간의 최소 · 최대 °), offset(평균 크기) } | null
export function separationStill(result) {
  if (!result || !result.ok) return null;
  const s = result.series.separation.slice(result.window.from, result.events.unshifted + 1).filter(num);
  if (s.length < 3) return null;
  const lo = Math.min(...s), hi = Math.max(...s);
  return hi - lo < SEP_STATIC ? { from: lo, to: hi, offset: s.reduce((a, v) => a + Math.abs(v), 0) / s.length } : null;
}

// 손이 가장 빠른 순간 후보가 둘인가 → [첫째 프레임, 둘째 프레임] | null (자동으로 고른 임팩트 · 릴리스가 분석마다 바뀔 수 있다)
export function rivalEvents(result) {
  if (!result || !result.ok || result.events.handPeak === null) return null;   // 손목이 가려 손 속도를 못 쟀다(wristHidden) — 메운 값의 봉우리다
  const h = result.series.handSpeed, first = handPeaks(h)[0];   // 후보가 둘인지는 analyze.js rivalOf 규칙
  const rival = first === undefined ? -1 : rivalOf(h, first, result.fps);
  return rival >= 0 ? [first, rival].sort((a, b) => a - b) : null;
}

// 흔들림 폭이 값의 이 비율 이상인 회전 속도가 있으면 신뢰도를 「낮음」으로 내린다(note 'wobbly')
//  · 중견수 중계 화면(투수 등 쪽): 몸통 437 ± 436 · 골반 689 ± 493 °/s 가 「보통」으로 나왔다. 옆 슬로 리플레이는 32% 이하였다(2026-12-03)
//  · 분리각은 뺀다 — 0 근처 값이 정상일 수 있고, 처음부터 어긋난 경우는 separationStill 이 폭을 넓혀 따로 보인다
const WOBBLY = 0.5, WOBBLY_KEYS = ['pelvisPeak', 'trunkPeak'];
export const wobbly = (result, spread) => WOBBLY_KEYS.some((k) => num(result.metrics[k]) && num(spread[k]) && spread[k] >= WOBBLY * Math.abs(result.metrics[k]));

// 흔들림 폭까지 본 신뢰도 → quality(analyze.js 모양). 흔들림이 크면 「낮음」 + 'wobbly' 를 더한 새 값, 아니면 그대로
export function spreadQuality(result, spread) {
  if (!result.ok || !spread || !wobbly(result, spread)) return result.quality;
  return { ...result.quality, level: 'low', notes: [...result.quality.notes, 'wobbly'] };
}

// 읽을 때마다 순간이 다르게 잡혔으면(rules.js MOMENT_SPLIT_S) 「낮음」 + 'momentSplit' + splitAt(서로 다른 순간들), 아니면 그대로
//  · at = 고른 순간 · others = 다른 읽기가 고른 순간들(모두 영상 초) · slow = 촬영 속도(간격은 실제 시간으로 본다)
export function momentQuality(quality, at, others, slow = 1) {
  const far = (a, b) => Math.abs(a - b) / slow > MOMENT_SPLIT_S;
  const splitAt = others.reduce((list, t) => (list.every((s) => far(s, t)) ? [...list, t] : list), [at]);
  if (splitAt.length === 1) return quality;
  return { ...quality, level: 'low', notes: ['momentSplit', ...quality.notes], splitAt: splitAt.sort((a, b) => a - b) };
}

const seenFrames = (clip) => clip.frames.flatMap((f, i) => (f.world ? [i] : []));

// 앞뒤로는 선수가 보이는데 그 사이에 안 보인 가장 긴 빈칸 → { from, to(영상 초), seconds(실제 시간) } | null
export function longestGap(clip, slow = 1) {
  const seen = seenFrames(clip), gaps = seen.slice(1).flatMap((next, k) => {
    if (next === seen[k] + 1) return [];
    const from = frameCell(clip, seen[k])[1], to = frameCell(clip, next)[0];
    return [{ from, to, seconds: (to - from) / slow }];
  });
  return gaps.reduce((longest, g) => (longest && longest.seconds >= g.seconds ? longest : g), null);
}

const ROUNDING_S = 1e-4;   // 30fps 세 칸이 0.0999… 초로 나온다

// 고른 순간(at, 영상 초) 바로 뒤(rules.js TAIL_GAP_AFTER_S)에 시작해 구간 끝까지 이어지는 빈칸 → { from, to, seconds, toEnd } | null
function tailGap(clip, at, slow) {
  const last = seenFrames(clip).at(-1), end = clip.frames.length - 1;
  if (last === undefined || last === end) return null;
  const from = frameCell(clip, last)[1], to = frameCell(clip, end)[1];
  return (from - at) / slow > TAIL_GAP_AFTER_S + ROUNDING_S ? null : { from, to, seconds: (to - from) / slow, toEnd: true };
}

// 고른 순간(main 번째 장)을 못 믿게 하는 빈칸: 가운데 가장 긴 것 · 맨 뒤 것 중 기준(rules.js SIGHT_GAP_S) 이상. 둘 다면 순간에 더 가까운 쪽 | null
export function sightGap(clip, main, slow = 1) {
  const [at] = frameCell(clip, main), away = (g) => Math.max(g.from - at, at - g.to, 0);
  const gaps = [longestGap(clip, slow), tailGap(clip, at, slow)].filter((g) => g && g.seconds >= SIGHT_GAP_S - ROUNDING_S);
  return gaps.sort((a, b) => away(a) - away(b))[0] || null;
}

// 그런 빈칸(sightGap)이 있으면 「낮음」 + 'sightGap' + gap(안내에 적을 시각과 종류), 아니면 그대로
export function sightGapQuality(quality, gap, mode) {
  if (!gap) return quality;
  return { ...quality, level: 'low', notes: ['sightGap', ...quality.notes], gap: { ...gap, mode } };
}

// 저장용: 반올림한 흔들림 폭 { key: 정수 | null }
export const roundSpread = (spread) => Object.fromEntries(SPREAD_KEYS.map((k) => [k, num(spread && spread[k]) ? Math.round(spread[k]) : null]));
