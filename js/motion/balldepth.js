// 동작 분석 — 앞 · 뒤(포수 쪽 · 투수 쪽 · 비스듬히)에서 찍은 영상의 타구: 공 자리와 시각으로 입체 길을 풀어 발사각 · 속도를 낸다 (순수 함수)
//  · 옆에서 찍으면 화면에 그린 길이 곧 공의 길이다. 앞 · 뒤에서는 공이 카메라에서 멀어지며(다가오며) 화면에서 갈수록 덜 움직인다
//    그 덜 움직이는 정도가 「카메라 ~ 타자 거리」에 대한 앞뒤 빠르기다 → 거리만 알면 앞뒤 빠르기가 나온다
//  · 그 거리는 영상 한 개로는 알 수 없다(가까이서 넓게 찍은 것과 멀리서 당겨 찍은 것이 똑같이 보인다)
//    → 사람이 적은 거리를 쓰고, 없으면 폰 기본 카메라(1배)로 어림한다. 어림한 것은 범위에 넣고 화면에 늘 알린다
//  · 카메라가 내려다본 각도는 타자 발이 화면 어디 있나와 폰을 든 높이로 어림한다
//  · 공을 찾는 것은 autoball.js, 화면은 page-autoball.js
import { GRAVITY } from './experiments.js?v=11';

const MS_TO_KMH = 3.6, DEG = 180 / Math.PI;
const PHONE_FOCAL = 0.8;         // 폰 기본 카메라(1배) 초점 거리 ÷ 영상 긴 변 — 화각 65° 안팎(흔들림 보정으로 조금 잘린 화면)
const FOCAL_ERR = 0.15;          // 폰마다 · 흔들림 보정마다 다른 정도
const DISTANCE_ERR = 0.15;       // 적어 넣은 카메라 ~ 타자 거리가 틀렸을 수 있는 정도
const CAMERA_HEIGHT_M = 1.3;     // 폰을 든 높이(서서 그물 뒤에서 · 삼각대)
const CAMERA_HEIGHT_ERR_M = 0.4;
const ANKLE_M = 0.08;            // 발목 관절은 땅에서 이만큼 위
const DRAG_PER_M = 0.006;        // 공기 저항으로 느려지는 몫(1/m): 감속 = 이것 × 속도² — 맞은 순간 속도로 되돌린다
const MIN_BALLS = 3;             // 셋보다 적으면 앞뒤 빠르기를 못 푼다
const CONTACT_SCAN_S = [0.01, 0.002];   // 맞은 시각을 이 간격으로 거슬러 보고, 가장 가까운 곳 앞뒤를 더 잘게

// 가우스 소거로 A x = b
function solveLinear(A, b) {
  const n = b.length, m = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    const p = m.reduce((best, row, r) => (r >= c && Math.abs(row[c]) > Math.abs(m[best][c]) ? r : best), c);
    if (Math.abs(m[p][c]) < 1e-12) return null;
    [m[c], m[p]] = [m[p], m[c]];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const k = m[r][c] / m[c][c];
      for (let j = c; j <= n; j++) m[r][j] -= k * m[c][j];
    }
  }
  return m.map((row, i) => row[n] / row[i]);
}

// 화면 자리(px) → 수평으로 세운 카메라에서 본 방향 { u(옆), w(아래) } — 앞으로 1m 갈 때 옆 · 아래로 가는 m
function ray({ x, y }, { f, cx, cy, tilt }) {
  const sx = (x - cx) / f, sy = (y - cy) / f, c = Math.cos(tilt), s = Math.sin(tilt);
  const down = sy * c + s, ahead = c - sy * s;
  return { u: sx / ahead, w: down / ahead, ahead };
}

// size = 영상 크기 · pxPerM = 타자 자리에서 1m 가 몇 px · feet = 두 발목 가운데(px) · distanceM = 적은 카메라 ~ 타자 거리(없으면 폰 1배로 어림)
// focal · height = 어림의 몫(범위를 잴 때 1 ± 오차로 바꾼다) → { f, cx, cy, tilt, distanceM }
export function cameraOf({ size, pxPerM, feet, distanceM, focal = 1, height = 1 }) {
  const long = Math.max(size.width, size.height);
  const f = distanceM > 0 ? distanceM * focal * pxPerM : PHONE_FOCAL * focal * long;
  const dist = f / pxPerM, cy = size.height / 2;
  const below = Math.atan2(CAMERA_HEIGHT_M * height - ANKLE_M, dist), onScreen = Math.atan2(feet.y - cy, f);
  return { f, cx: size.width / 2, cy, tilt: below - onScreen, distanceM: dist };
}

// 공들 [{ t, x, y }] 이 시각 t0 에 화면 자리 at(px · 카메라에서 distanceM)의 깊이에서 맞았다
// → [맞은 자리 옆, 아래(m · 수평 카메라 기준), 빠르기 옆, 아래, 앞(m/초)] | null
//  · 공 = 맞은 자리 + 빠르기 × 지난 시간 + 중력. 미지수 다섯이 선형이라 최소제곱으로 바로 푼다
//  · 멀리 간 공일수록 화면 1px 이 큰 거리라 가까운 공을 더 믿는다(한 번 푼 앞뒤 자리로 다시 무게를 준다)
function solve(balls, t0, at, cam) {
  if (balls.length < MIN_BALLS) return null;
  const z0 = cam.distanceM * ray(at, cam).ahead;
  const rows = balls.map((b) => ({ ...ray(b, cam), dt: b.t - t0 }));
  let v = null;
  for (let pass = 0; pass < 2; pass++) {
    const A = Array.from({ length: 5 }, () => Array(5).fill(0)), rhs = Array(5).fill(0);
    const add = (row, val, weight) => row.forEach((a, i) => { rhs[i] += weight * a * val; row.forEach((c, j) => { A[i][j] += weight * a * c; }); });
    for (const { u, w, dt } of rows) {
      const z = v ? Math.max(0.5, z0 + v[2] * dt) : z0, weight = 1 / (z * z);
      add([1, 0, dt, 0, -u * dt], u * z0, weight);
      add([0, 1, 0, dt, -w * dt], w * z0 - GRAVITY * dt * dt / 2, weight);
    }
    const x = solveLinear(A, rhs);
    if (!x) return null;
    if (pass) return x;
    v = x.slice(2);
  }
  return null;
}

// 수평 카메라 기준 자리 [옆, 아래, 앞](m) → 화면 자리(px)
function pixelOf([side, down, ahead], { f, cx, cy, tilt }) {
  const c = Math.cos(tilt), s = Math.sin(tilt), z = down * s + ahead * c;
  return { x: cx + f * side / z, y: cy + f * (down * c - ahead * s) / z };
}

// 빠르기 → { deg(위 +), kmh(맞은 순간) }
function numbersOf(v, balls, t0) {
  const flat = Math.hypot(v[0], v[2]), ms = Math.hypot(flat, v[1]);
  const meanDt = balls.reduce((s, b) => s + b.t - t0, 0) / balls.length;
  return { deg: Math.atan2(-v[1], flat) * DEG, kmh: (ms + DRAG_PER_M * ms * ms * meanDt) * MS_TO_KMH };
}

// 맞은 순간 meet = { t, p(화면 자리) } · 한 카메라로 → { deg, kmh } | null
export function flightOf(balls, { t, p }, cam) {
  const x = solve(balls, t, p, cam);
  return x && numbersOf(x.slice(2), balls, t);
}

// 맞은 시각: 입체로 푼 길을 거꾸로 이어 손 자리(타자 깊이)를 가장 가까이 지나는 때, earliest 까지
// → { t, gap(m), at(시각 → 그 길 위 화면 자리 px) } | null(거슬러 본 끝에서 가장 가깝다 — 손 곁을 지나간 길이 아니다)
//  · 화면의 곧은 줄로 거꾸로 이으면 안 된다 — 멀어지는 공은 화면에서 갈수록 느려져, 너무 일찍 맞은 것이 되고 속도가 높게 나온다
export function contactTime(balls, hands, cam, earliest) {
  const h = ray(hands, cam), z0 = cam.distanceM * h.ahead, [rough, fine] = CONTACT_SCAN_S;
  const gapAt = (t) => {
    const x = solve(balls, t, hands, cam);
    return x && { t, x, gap: Math.hypot(x[0] - h.u * z0, x[1] - h.w * z0) };
  };
  const scan = (from, to, step) => {
    let best = null;
    for (let t = to; t >= from; t -= step) {
      const g = gapAt(t);
      if (g && (!best || g.gap < best.gap)) best = g;
    }
    return best;
  };
  const near = scan(earliest, balls[0].t, rough);
  if (!near || near.t - rough < earliest) return null;
  const best = scan(near.t - rough, Math.min(balls[0].t, near.t + rough), fine);
  const [side, down, vSide, vDown, vAhead] = best.x;
  const at = (t) => {
    const dt = t - best.t;
    return pixelOf([side + vSide * dt, down + vDown * dt + GRAVITY * dt * dt / 2, z0 + vAhead * dt], cam);
  };
  return { t: best.t, gap: best.gap, at };
}

// 범위를 볼 카메라들: 가운데 + 거리(초점) · 든 높이를 오차만큼 바꾼 네 귀퉁이
function cameras(setup) {
  const near = setup.distanceM > 0 ? DISTANCE_ERR : FOCAL_ERR, h = CAMERA_HEIGHT_ERR_M / CAMERA_HEIGHT_M;
  const corners = [[1 - near, 1 - h], [1 - near, 1 + h], [1 + near, 1 - h], [1 + near, 1 + h]];
  return [cameraOf(setup), ...corners.map(([focal, height]) => cameraOf({ ...setup, focal, height }))];
}

// 공 하나씩 빼고 다시 푼 것들 — 공 자리 흔들림이 결과를 얼마나 흔드나
const leaveOneOut = (balls) => (balls.length > MIN_BALLS ? balls.map((_, i) => balls.filter((__, j) => j !== i)) : [balls]);

// 찾은 타구 { balls, meet: { t, p } } · setup = cameraOf 의 재료
// → { deg, degLow, degHigh, kmh, low, high, distanceM, guessed(거리를 어림했나) } | null(못 풂)
export function depthNumbers({ balls, meet }, setup) {
  const all = cameras(setup), mid = flightOf(balls, meet, all[0]);
  if (!mid) return null;
  const tries = [
    ...all.slice(1).map((cam) => flightOf(balls, meet, cam)),
    ...leaveOneOut(balls).map((some) => flightOf(some, meet, all[0])),
  ].filter(Boolean).concat(mid);
  const range = (key) => [Math.min(...tries.map((n) => n[key])), Math.max(...tries.map((n) => n[key]))];
  const [degLow, degHigh] = range('deg'), [low, high] = range('kmh');
  return { deg: mid.deg, degLow, degHigh, kmh: mid.kmh, low, high, distanceM: all[0].distanceM, guessed: !(setup.distanceM > 0) };
}
