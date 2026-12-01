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
export const SANE = { pitchKmh: [40, 170], rpm: [300, 3500], exitKmh: [20, 200], launchDeg: [-60, 80], breakCm: [-80, 80] };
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

// ── 무브먼트(2D 추정) ─────────────────────────────────────────
// 포수 뒤 한 대로 찍은 영상: 홈플레이트 양 끝(폭 17인치)으로 홈 거리의 크기를 알고, 카메라 ~ 홈 거리로 앞쪽(투수 쪽) 크기를 키운다
//  · 공은 홈 쪽으로 고른 빠르기로 온다고 본다(공기 저항으로 끝에 조금 느려지는 것은 따지지 않는다)
//  · 첫 공 = 공을 놓은 순간(홈에서 flightM 앞), 마지막 공 = 홈에 닿은 순간. 그 사이 공은 시각으로 거리를 나눈다
//  · 휨 = 놓는 순간의 방향 · 빠르기로 곧게 날아갔을 때보다 홈에서 얼마나 비켜 갔는지(놓는 순간부터 홈까지 — TrackMan IVB 방식). 떠오름 = 세로 휨에서 중력을 뺀 것
export const PLATE_WIDTH_M = 0.432;
export const GRAVITY = 9.81;
const MIN_BALLS = 3;   // 휜 정도(가속도)를 알려면 공이 셋 이상 있어야 한다
const TAP_ERR = 0.003; // 손가락으로 찍은 자리의 흔들림(화면 폭 · 높이 비율 — 폰 화면에서 1px 남짓)

// 3×3 연립방정식(크라메르) — 세 칸짜리 이차식 맞추기에만 쓴다
const det3 = (a) => a[0][0] * (a[1][1] * a[2][2] - a[1][2] * a[2][1])
  - a[0][1] * (a[1][0] * a[2][2] - a[1][2] * a[2][0])
  + a[0][2] * (a[1][0] * a[2][1] - a[1][1] * a[2][0]);

function solve3(m, v) {
  const d = det3(m);
  if (Math.abs(d) < 1e-12) return null;
  return [0, 1, 2].map((c) => det3(m.map((row, r) => row.map((x, k) => (k === c ? v[r] : x)))) / d);
}

// 시각 ts · 값 ys 에 y = c0 + c1·t + c2·t² 를 맞춘다(최소제곱) → [c0, c1, c2] | null
export function fitQuadratic(ts, ys) {
  const s = (f) => ts.reduce((acc, t, i) => acc + f(t, ys[i]), 0);
  const pow = [0, 1, 2, 3, 4].map((k) => s((t) => t ** k));   // Σtᵏ
  const m = [[pow[0], pow[1], pow[2]], [pow[1], pow[2], pow[3]], [pow[2], pow[3], pow[4]]];
  return solve3(m, [0, 1, 2].map((k) => s((t, y) => t ** k * y)));
}

// 화면 비율 점 → 홈 기준 실제 자리(m): 가로 x(화면 오른쪽 +) · 세로 y(위 +). 크기 = 홈에서의 m/px × (카메라 거리 + 앞쪽 거리) / 카메라 거리
function toWorld(ball, ahead, { mPerPx, cameraM, size }) {
  const s = mPerPx * (cameraM + ahead) / cameraM;
  return { x: (ball.x - 0.5) * size.width * s, y: -(ball.y - 0.5) * size.height * s };
}

// list = 시각 순서 공(첫 = 놓는 순간 · 끝 = 홈 도착) → 반올림 전 { hb, ivb, drop(cm), flightS } | null
function fitMovement(list, { geo, flightM, slow }) {
  const ts = list.map((b) => (b.t - list[0].t) / slow), flightS = ts[ts.length - 1];
  if (!ts.every((t, i) => i === 0 || t > ts[i - 1])) return null;   // 같은 프레임 둘 · 순서가 바뀐 공
  const pts = list.map((b, i) => toWorld(b, flightM * (1 - ts[i] / flightS), geo));
  const fx = fitQuadratic(ts, pts.map((p) => p.x)), fy = fitQuadratic(ts, pts.map((p) => p.y));
  if (!fx || !fy) return null;
  const bend = (c2) => c2 * flightS * flightS * 100;   // ½·가속도·T² = c2·T² (m → cm)
  return { hb: bend(fx[2]), ivb: bend(fy[2] + GRAVITY / 2), drop: -bend(fy[2]), flightS };
}

// 찍은 것이 조금 틀렸을 때를 다시 계산해 볼 목록: 놓는 · 도착 프레임 ±1, 놓는 순간 공 자리 ±TAP_ERR
//  · 놓는 순간의 공이 가장 멀어(카메라 거리의 4~5배) 같은 손떨림도 가장 크게 커진다 — 사이 공은 흔들어 보지 않는다
function wobbles(list, fps) {
  const last = list.length - 1, frame = 1 / fps;
  const nudge = (i, key, d) => list.map((b, k) => (k === i ? { ...b, [key]: b[key] + d } : b));
  return [
    nudge(0, 't', -frame), nudge(0, 't', frame), nudge(last, 't', -frame), nudge(last, 't', frame),
    nudge(0, 'x', -TAP_ERR), nudge(0, 'x', TAP_ERR), nudge(0, 'y', -TAP_ERR), nudge(0, 'y', TAP_ERR),
  ];
}

// 값과 흔든 값들 → { cm, low, high }
function spread(base, tries, key) {
  const vals = [base, ...tries].map((r) => r[key]);
  return { cm: round(base[key]), low: round(Math.min(...vals)), high: round(Math.max(...vals)) };
}

// balls = [{ t, x, y }](영상 시각 순서와 상관없이) · plate = { p, q } 홈플레이트 양 끝 · cameraM = 카메라 ~ 홈 거리 · flightM = 놓는 곳 ~ 홈 거리
//  → { hb(화면 오른쪽 +), ivb(떠오름, 위 +): 각 { cm, low, high } · dropCm(실제로 떨어진 양, 아래 +) · avgKmh · flightS · balls · sane } | null
export function movement({ balls, plate, cameraM, flightM, size, fps, slow }) {
  const list = [...balls].sort((a, b) => a.t - b.t);
  const px = plate ? length(delta(plate.p, plate.q, size)) : 0;
  if (list.length < MIN_BALLS || !px || !(cameraM > 0) || !(flightM > 0) || !(fps > 0) || !(slow > 0)) return null;
  const opts = { geo: { mPerPx: PLATE_WIDTH_M / px, cameraM, size }, flightM, slow };
  const base = fitMovement(list, opts);
  if (!base) return null;
  const tries = wobbles(list, fps).map((l) => fitMovement(l, opts)).filter(Boolean);
  const hb = spread(base, tries, 'hb'), ivb = spread(base, tries, 'ivb'), avgKmh = flightM / base.flightS * MS_TO_KMH;
  const sane = inRange(hb.cm, SANE.breakCm) && inRange(ivb.cm, SANE.breakCm) && inRange(avgKmh, SANE.pitchKmh);
  return { hb, ivb, dropCm: round(base.drop), avgKmh: round(avgKmh), flightS: base.flightS, balls: list.length, sane };
}

// 가로 휨(화면 오른쪽 +) → 투수 팔 쪽 + 로 바꾼다. 포수 뒤에서 보면 우투수의 팔 쪽은 화면 왼쪽
//  → { side: 'arm' | 'glove' | null(범위가 0을 넘나들어 방향을 못 정함), cm, low, high }(팔 쪽 +)
export function armSide(hb, hand) {
  const flip = hand === 'R' ? -1 : 1;
  const [low, high] = [hb.low * flip, hb.high * flip].sort((a, b) => a - b), cm = hb.cm * flip;
  const side = low > 0 ? 'arm' : high < 0 ? 'glove' : null;
  return { side, cm, low, high };
}
