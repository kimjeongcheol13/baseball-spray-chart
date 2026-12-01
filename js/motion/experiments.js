// 동작 분석 — 실험 측정(베타): 구속 · 공 회전수(투수) · 타구 발사각 · 속도(타자). 계산만 하는 순수 함수
//  · 사람이 영상을 한 프레임씩 넘기며 찍은 시각 · 자리로 계산한다(공을 자동으로 찾지 않는다)
//  · 시각은 영상 시각(초). 슬로모션이면 slow 배 느리게 찍힌 영상이라 실제 시간 = 영상 시간 / slow
//  · fps = 영상 파일의 초당 프레임. 실제 한 프레임 = 1 / (fps × slow) 초
//  · 화면은 page-experiments.js

// 투구 거리(투수판 앞 끝 → 홈플레이트 뒤 끝). 공은 투수판보다 앞에서 놓으니 날아간 거리는 이보다 짧다
export const PITCH_DISTANCE = { pro: 18.44, little: 14.02 };
export const RELEASE_AHEAD_M = 1.5;   // 공을 놓는 곳이 투수판보다 앞선 거리(보통 1.5m 안팎) — 기본 날아간 거리 = 투구 거리 − 이것
export const DEFAULT_FLIGHT_M = Math.round((PITCH_DISTANCE.pro - RELEASE_AHEAD_M) * 100) / 100;
export const FPS_CHOICES = [24, 25, 30, 50, 60, 120, 240];   // 자동으로 재는 값(signal.js COMMON_FPS) + 고속 촬영
// 이 범위를 벗어나면 숫자 옆에 「다시 확인」을 붙인다(찍은 프레임 · 거리 · 촬영 속도가 틀렸을 때가 많다)
export const SANE = { pitchKmh: [40, 170], rpm: [300, 3500], exitKmh: [20, 200], launchDeg: [-60, 80] };
const MIN_FRAMES = 2;            // 두 시각 사이가 이보다 적은 프레임이면 계산하지 않는다(±1 프레임이 결과를 뒤집는다)
const MIN_FRAMES_PER_TURN = 4;   // 한 바퀴가 이보다 적은 프레임이면 실제 회전을 놓쳤을 수 있다

const MS_TO_KMH = 3.6;
const DEG = 180 / Math.PI;
const inRange = (v, [lo, hi]) => v >= lo && v <= hi;
const round = (v, step = 1) => Math.round(v / step) * step;

// 두 영상 시각 사이 → { frames(영상 프레임 수), dt(실제 초) } | null(순서가 틀렸거나 너무 가깝다)
export function span(t1, t2, fps, slow) {
  if (!(t2 > t1) || !(fps > 0) || !(slow > 0)) return null;
  const frames = Math.round((t2 - t1) * fps);
  if (frames < MIN_FRAMES) return null;
  return { frames, dt: frames / (fps * slow) };
}

// 사건(공을 놓음 · 미트에 닿음)은 두 프레임 사이 어딘가에서 일어난다 → 양 끝 ±1 프레임의 실제 시간 범위
const dtRange = (s, fps, slow) => [(s.frames - 1) / (fps * slow), (s.frames + 1) / (fps * slow)];

// 구속: 공을 놓은 시각 t1 → 미트에 닿은 시각 t2, 날아간 거리 distance(m) → km/h
//  · 날아간 동안의 평균 속도라 구속계(놓는 순간의 최고 속도)보다 조금 낮게 나온다
export function pitchSpeed({ t1, t2, fps, slow, distance }) {
  const s = span(t1, t2, fps, slow);
  if (!s || !(distance > 0)) return null;
  const [lo, hi] = dtRange(s, fps, slow), kmh = (dt) => distance / dt * MS_TO_KMH;
  const value = kmh(s.dt);
  return { kmh: round(value), low: round(kmh(hi)), high: round(kmh(lo)), frames: s.frames, sane: inRange(value, SANE.pitchKmh) };
}

// 회전수: 실밥 모양을 정한 시각 t1 → 같은 모양이 turns 바퀴 뒤 다시 보인 시각 t2 → rpm
//  · 한 바퀴가 몇 프레임 안 되면 그 사이 실제로 더 돌았는지 영상으로 알 수 없다(tooFast)
export function spinRate({ t1, t2, fps, slow, turns = 1 }) {
  const s = span(t1, t2, fps, slow);
  if (!s || !(turns > 0)) return null;
  const [lo, hi] = dtRange(s, fps, slow), rpm = (dt) => turns / dt * 60;
  const value = rpm(s.dt);
  return {
    rpm: round(value, 10), low: round(rpm(hi), 10), high: round(rpm(lo), 10), frames: s.frames,
    tooFast: s.frames / turns < MIN_FRAMES_PER_TURN, sane: inRange(value, SANE.rpm),
  };
}

// 화면 비율 두 점(0~1) 사이의 픽셀 거리 · 방향. size = { width, height } 영상 픽셀
const delta = (p, q, size) => ({ dx: (q.x - p.x) * size.width, dy: (q.y - p.y) * size.height });
const length = (d) => Math.hypot(d.dx, d.dy);

// 타구: 맞은 직후 공 a → 몇 프레임 뒤 공 b(각 { t, x, y }), 길이 아는 두 점 ruler { p, q, meters }
//  · 발사각 = 화면에서 위로 뜬 각(옆에서 찍어 공이 화면과 나란히 날아갈 때만 맞다). 기준 길이가 없으면 속도는 빼고 각만
//  · 공이 카메라 쪽 · 먼 쪽으로 날아가면 각도 속도도 작게 나온다
export function launch({ a, b, ruler, fps, slow, size }) {
  const s = span(a.t, b.t, fps, slow);
  if (!s) return null;
  const d = delta(a, b, size);
  if (!length(d)) return null;
  const deg = Math.atan2(-d.dy, Math.abs(d.dx)) * DEG;
  const out = { deg: round(deg), frames: s.frames, saneDeg: inRange(deg, SANE.launchDeg), kmh: null, sane: true };
  const px = ruler ? length(delta(ruler.p, ruler.q, size)) : 0;
  if (!px || !(ruler.meters > 0)) return out;
  const kmh = length(d) * (ruler.meters / px) / s.dt * MS_TO_KMH;
  return { ...out, kmh: round(kmh), sane: inRange(kmh, SANE.exitKmh) };
}
