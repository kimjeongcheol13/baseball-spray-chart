// 동작 분석 — 숫자의 흔들림 폭(±) 재기 (순수 함수)
//  · 같은 영상이라도 계산 방법을 조금만 바꾸면 피크 값이 달라진다. 그 폭을 함께 보여 줘야 「지난번보다 빨라졌다」 같은 말을 믿을 수 있다
//  · 바꿔 보는 것 두 가지
//     1) 평활 폭을 0.6배 · 1.6배로(다듬기를 덜 · 더 했을 때)
//     2) 피크가 난 프레임과 그 앞뒤 한 프레임을 하나씩 「못 찾음」으로 바꿔서(피크가 프레임 하나에 기대고 있는지)
//    임팩트 · 릴리스 순간은 처음 계산한 자리로 고정한다. 흔들림 폭 = 처음 값에서 가장 멀어진 거리
//  · 이 폭은 「같은 영상 안」의 흔들림이다. 엔진이 사람을 다르게 잡으면(가려짐 · 흐린 화면) 다시 분석했을 때 이보다 더 달라질 수 있다
import { analyzeMotion, rivalOf, handPeaks } from './analyze.js?v=22';

const SMOOTH_SCALES = [0.6, 1.6];
// 분리각이 동작 내내 이만큼도 안 변하면(°) 몸의 꼬임이 아니라 골반선 · 어깨선이 처음부터 어긋나게 잡힌 값으로 본다
//  · 실제 중계 영상(2026-11-23): 문제 장면을 9번 분석하니 동작 중 변한 폭이 2~8° 였고 분리각이 부호에 따라 28° · 0° 로 갈렸다.
//    정상 투구 장면은 3번 모두 28~37° 변했다 → 두 무리 사이인 15° 로 둔다. 영상 두 장면으로 정한 값이라 더 확인이 필요하다
const SEP_STATIC = 15;
const DROP_AROUND = [-1, 0, 1];
export const SPREAD_KEYS = ['pelvisPeak', 'trunkPeak', 'maxSeparation'];
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const EMPTY = { world: null, image: null };

// k 번째 프레임만 앞뒤 프레임의 가운데 값으로 바꾼 프레임 목록(앞뒤 중 하나라도 없으면 「못 찾음」)
//  · 비우면 안 된다: 빈칸 너머 두 칸 사이에 실제로 빨리 돈 골반(60fps 두 칸 약 60°)을 analyze.js 가 「좌우 뒤집힘」으로 보고 지워
//    피크가 1615 → 663°/s 로 떨어졌고, 엔진(폰 · 컴퓨터 GPU · CPU)에 따라 이 경계를 넘나들어 같은 투구의 신뢰도가 높음 · 낮음으로 뒤집혔다.
//    가운데 값으로 바꾸면 같은 6곳의 컴퓨터 GPU · CPU 판정이 3곳 → 5곳 같아졌고, 엉터리 숫자 두 곳은 그대로 「낮음」이었다(2026-12-12)
const midPoint = (p, q) => ({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2, z: (p.z + q.z) / 2, visibility: Math.min(p.visibility ?? 1, q.visibility ?? 1) });
const midList = (a, b) => (a && b ? a.map((p, j) => midPoint(p, b[j])) : null);
const midFrame = (p, q) => (p && q && p.world && q.world ? { world: midList(p.world, q.world), image: midList(p.image, q.image) } : EMPTY);
const without = (frames, k) => frames.map((f, i) => (i === k ? midFrame(frames[k - 1], frames[k + 1]) : f));

// 분리각이 가장 컸던 프레임(analyze.js 와 같은 구간: 창 시작 ~ 임팩트 · 릴리스)
function separationPeak(result) {
  const s = result.series.separation, from = result.window.from, to = result.events.main;
  let best = null;
  for (let i = from; i <= to; i++) if (num(s[i]) && (best === null || s[i] > s[best])) best = i;
  return best;
}

// input = analyzeMotion 에 넣은 값, base = 그 결과 → { pelvisPeak, trunkPeak, maxSeparation } (각각 흔들림 폭 · 잴 수 없으면 null)
export function estimateSpread(input, base) {
  const out = Object.fromEntries(SPREAD_KEYS.map((k) => [k, null]));
  if (!base || !base.ok) return out;
  const fixed = { ...input, eventIndex: base.events.main, smoothScale: 1 }, runs = [];
  for (const smoothScale of SMOOTH_SCALES) runs.push(analyzeMotion({ ...fixed, smoothScale }));
  const peaks = new Set();
  // 분리각을 못 쟀으면(analyze.js MAX_SEPARATION) 그 자리를 빼 보는 계산은 할 필요가 없다
  const sepAt = num(base.metrics.maxSeparation) ? separationPeak(base) : null;
  for (const at of [base.events.pelvisPeak, base.events.trunkPeak, sepAt]) {
    if (at === null || at === undefined) continue;
    for (const d of DROP_AROUND) if (at + d >= 0 && at + d < input.frames.length) peaks.add(at + d);
  }
  for (const k of peaks) runs.push(analyzeMotion({ ...fixed, frames: without(input.frames, k) }));
  for (const key of SPREAD_KEYS) out[key] = spreadOf(base.metrics[key], runs.filter((r) => r.ok).map((r) => r.metrics[key]));
  // 분리각이 동작 내내 그대로면, 그 값은 처음부터 있던 어긋남과 구분되지 않는다 → 폭을 그 어긋남의 크기만큼으로 넓힌다
  const still = separationStill(base);
  if (still && num(base.metrics.maxSeparation)) out.maxSeparation = Math.max(out.maxSeparation || 0, still.offset);
  return out;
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
  const s = result.series.separation.slice(result.window.from, result.events.main + 1).filter(num);
  if (s.length < 3) return null;
  const lo = Math.min(...s), hi = Math.max(...s);
  return hi - lo < SEP_STATIC ? { from: lo, to: hi, offset: s.reduce((a, v) => a + Math.abs(v), 0) / s.length } : null;
}

// 손이 가장 빠른 순간 후보가 둘인가 → [첫째 프레임, 둘째 프레임] | null (자동으로 고른 임팩트 · 릴리스가 분석마다 바뀔 수 있다)
export function rivalEvents(result) {
  if (!result || !result.ok) return null;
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

// 저장용: 반올림한 흔들림 폭 { key: 정수 | null }
export const roundSpread = (spread) => Object.fromEntries(SPREAD_KEYS.map((k) => [k, num(spread && spread[k]) ? Math.round(spread[k]) : null]));
