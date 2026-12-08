// 동작 분석 — 프레임 번호와 실제 시각 사이의 규칙 (순수 함수)
//  · 왜: 프레임 간격이 늘 고르지는 않다. 30fps 내용을 같은 그림 두 장씩 넣어 「60fps」로 늘린 영상,
//    폰의 가변 프레임률 영상이 그렇다. 간격을 fps 하나로 가정하면 회전 속도가 통째로 2배가 된다
//    (정우주 중계 클립, 2026-12-07: 겹침 위상이 중간에 뒤집혀 60 으로 읽고 골반 1621°/s — 참고 범위 580~766)
//  · times 를 주면 프레임마다 실제 시각(초)을 쓰고, 없으면 fps 로 고른 간격을 만든다
//  · 고른 간격일 때는 예전 식과 같은 값이 나오게 맞췄다(span = (b - a) * dt · steps = 반올림 · after = 올림)
//  · 시간 ↔ 프레임 수 환산은 여기 한 곳에서만 한다 — analyze.js 가 fps 를 직접 곱하지 않게
const isNum = (x) => typeof x === 'number' && Number.isFinite(x);
const clamp = (i, n) => Math.max(0, Math.min(n - 1, i));

// times = 프레임마다 영상 안에서의 시각(초, 오름차순) | null · fps = 고른 간격일 때의 초당 프레임 · n = 프레임 수
export function timeAxis({ times = null, fps, n }) {
  const real = usableTimes(times, n);
  return real ? variableAxis(real) : uniformAxis(fps, n);
}

// fps 숫자를 그냥 받던 함수들이 축도 받을 수 있게 한다(spread.js · 테스트는 숫자를 준다)
export function asAxis(axisOrFps, n) {
  return isNum(axisOrFps) ? uniformAxis(axisOrFps, n) : axisOrFps;
}

// 시각 목록이 모양을 갖췄는지: 길이가 맞고, 모두 숫자이고, 뒤로 가지 않는다 → 목록 | null
//  · 같은 값이 이어지는 것은 여기서는 괜찮다 — 같은 프레임을 두 칸이 읽으면 shownAt 이 같다(doubles.js dropSame 이 뺀다)
export function risingTimes(times, n) {
  if (!Array.isArray(times) || times.length !== n || !n) return null;
  for (let i = 0; i < n; i++) {
    if (!isNum(times[i])) return null;
    if (i && times[i] < times[i - 1]) return null;
  }
  return times;
}

// 계산에 쓸 수 있는 시각 목록인지: 모양이 맞고, 앞보다 반드시 뒤다
//  · 같은 값이 이어지면 안 된다 — span 이 0 이 되어 「한 칸에 돈 각도 / 걸린 시간」이 Infinity 가 된다
export function usableTimes(times, n) {
  if (!risingTimes(times, n) || n < 2) return null;
  for (let i = 1; i < n; i++) if (!(times[i] > times[i - 1])) return null;
  return times;
}

// 시각 목록 → 대표 초당 장 수(간격의 평균). 셀 수 없으면 fallback
export const meanRate = (times, fallback) => (times && times.length > 1 ? (times.length - 1) / (times[times.length - 1] - times[0]) : fallback);

// ── 클립의 프레임 번호 ↔ 영상 시각 ─────────────────────────
//  · 시각의 기준이 둘이다: axis.at() 은 첫 프레임부터(상대), 아래 네 함수는 영상 시작부터(절대)
// clip = { times(프레임마다의 시각 · 없으면 null), start(첫 칸이 나오는 시각), hz(대표 초당 프레임) }
//  · 이 환산은 여기 두 함수만 한다 — 평균 hz 로 따로 계산하면 간격이 들쭉날쭉한 영상에서
//    뼈대가 다른 그림 위에 그려지고, 되풀이 구간과 다시 읽을 구간도 어긋난다

// 프레임 번호 → 그 그림이 나오기 시작하는 시각과 다음 그림으로 넘어가는 시각 [시작, 끝]
export function frameCell(clip, i) {
  const times = clip.times, n = times ? times.length : 0;
  if (!n) return [clip.start + i / clip.hz, clip.start + (i + 1) / clip.hz];
  const j = clamp(i, n);
  const from = times[j];
  return [from, j + 1 < n ? times[j + 1] : from + 1 / clip.hz];
}

// 프레임 번호 → 그 그림이 확실히 보이는 시각(그 칸의 가운데 — 클립 평균 칸이 아니다)
export function frameTime(clip, i) {
  const [from, to] = frameCell(clip, i);
  return (from + to) / 2;
}

// 클립이 차지하는 영상 구간 { start, end } — 저장 · 내보내기 · 기록 비교가 같은 구간을 쓰게
export function clipRange(clip) {
  return { start: clip.start, end: frameCell(clip, clip.frames.length - 1)[1] };
}

// 영상 시각 → 그 시각에 보이는 프레임 번호(클립 양 끝으로 자른다)
export function frameIndexAt(clip, t) {
  const times = clip.times, n = times ? times.length : 0;
  if (!n) return clamp(Math.floor((t - clip.start) * clip.hz), clip.frames.length);
  let lo = 0, hi = n - 1;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (times[mid] <= t) lo = mid; else hi = mid - 1; }
  return lo;
}

function uniformAxis(fps, n) {
  const dt = 1 / fps;
  return {
    uniform: true,
    fps,
    n,
    at: (i) => i * dt,
    span: (a, b) => (b - a) * dt,
    step: () => dt,
    steps: (sec) => Math.round(sec * fps),
    after: (i, sec) => i + Math.ceil(sec * fps),
    before: (i, sec) => i - Math.ceil(sec * fps),
  };
}

function variableAxis(times) {
  const n = times.length;
  const fps = (n - 1) / (times[n - 1] - times[0]);   // 대표 초당 프레임(화면 · 저장 · 규칙 판정에 쓴다)
  const at = (i) => times[clamp(i, n)] - times[0];
  return {
    uniform: false,
    fps,
    n,
    at,
    span: (a, b) => at(b) - at(a),
    // 그 자리에서 한 칸의 시간(초) — 「한 프레임 사이에 돌 수 있는 각도」처럼 한 칸이 기준인 규칙에 쓴다
    step: (i) => { const j = clamp(i, n); return j + 1 < n ? at(j + 1) - at(j) : at(j) - at(Math.max(0, j - 1)); },
    steps: (sec) => Math.round(sec * fps),
    // sec 이상 뒤(앞)로 떨어진 가장 가까운 프레임. 없으면 구간 밖 번호를 돌려준다(부르는 쪽이 자르거나 못 찾는다)
    after: (i, sec) => { let j = clamp(i, n); while (j < n && at(j) - at(i) < sec) j++; return j; },
    before: (i, sec) => { let j = clamp(i, n); while (j >= 0 && at(i) - at(j) < sec) j--; return j; },
  };
}
