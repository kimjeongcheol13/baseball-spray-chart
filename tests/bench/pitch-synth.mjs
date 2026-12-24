// 구속 벤치마크용 합성 투구 영상 — 투수 뒤(놓는 프레임 벤치는 포수 뒤도) 폰에서 찍은 것처럼 그린다(정답을 안다). 앱 코드는 부르지 않는다.
//  · tests/motion-automove.test.js 의 paint() 를 넓혔다: 공기 저항 · 중력 · 회전 힘으로 나는 공, 걸음 수만큼 뒤에 선 카메라,
//    셔터 번짐 · 노이즈, 끝 가림(투수 다리) · 중간 가림 · 잡힌 뒤 얼룩
//  · 프레임 i 는 영상 시각 i/fps 에 노출을 시작한다(앱도 그 시각으로 받는다)

// ── 세상(m · 초) ─────────────────────────────────────────────
export const WORLD = {
  plateZ: 18.44,        // 투수판(z=0) → 홈플레이트 뒤 꼭짓점
  releaseZ: 1.5,        // 놓는 곳: 투수판 1.5m 앞
  releaseX: 0.4, releaseY: 1.8,   // 오른손 투수를 뒤에서 본 팔 쪽 · 높이
  gloveX: -0.4, gloveY: 1.3,
  stepM: 0.75,          // 어른 한 걸음(앱 cameraFromSteps 와 같다)
  camY: 1.5,            // 카메라 높이
  heightM: 1.7,         // 투수 키 — 앱의 기본 키(autoball.js NOMINAL_HEIGHT_M)와 같게 둬 px/m 가 정답이 되게
};
export const FLIGHT_M = WORLD.plateZ - WORLD.releaseZ;   // 16.94 — 앱 기본 「날아간 거리」와 같다

// 공기 저항: a = −k|v|v, k = ½ρ·Cd·A / m
export const AIR = { rho: 1.2, cd: 0.35, radiusM: 0.0366, massKg: 0.145 };
export const DRAG_K = 0.5 * AIR.rho * AIR.cd * Math.PI * AIR.radiusM ** 2 / AIR.massKg;
const G = 9.81;

// 구종: 회전 힘(위 + · 아래 −, 옆) m/s² 과 노리는 곳(홈에서 x · y)
//  · 커브 보통 = 회전으로 더 떨어지는 양 약 −35 cm(0.5초 비행 · 실제 커브 흔한 값), 큰 낙차 = 그 1.7배(느리면 1m 넘게)
export const PITCHES = {
  fast: { name: '직구', liftMs2: 3.5, sideMs2: -1.0, aim: { x: 0, y: 0.8 } },
  curve: { name: '커브(보통 낙차)', liftMs2: -3.0, sideMs2: 1.5, aim: { x: 0.1, y: 0.5 } },
  curveBig: { name: '커브(큰 낙차)', liftMs2: -5.0, sideMs2: 2.0, aim: { x: 0.1, y: 0.5 } },
};

// ── 비행 ─────────────────────────────────────────────────────
const DT = 1e-4;

function fly(v0, pitch) {
  const pts = [];
  let p = { x: WORLD.releaseX, y: WORLD.releaseY, z: WORLD.releaseZ }, v = { ...v0 }, t = 0;
  while (p.z < WORLD.plateZ && t < 3) {
    pts.push({ t, ...p });
    const s = Math.hypot(v.x, v.y, v.z);
    v = {
      x: v.x + (-DRAG_K * s * v.x + pitch.sideMs2) * DT,
      y: v.y + (-DRAG_K * s * v.y - G + pitch.liftMs2) * DT,
      z: v.z + (-DRAG_K * s * v.z) * DT,
    };
    p = { x: p.x + v.x * DT, y: p.y + v.y * DT, z: p.z + v.z * DT };
    t += DT;
  }
  const last = pts[pts.length - 1], u = (WORLD.plateZ - last.z) / (p.z - last.z);
  const hit = { t: last.t + u * DT, x: last.x + u * (p.x - last.x), y: last.y + u * (p.y - last.y), z: WORLD.plateZ };
  return { pts, hit };
}

// 놓는 순간 속도 kmh 로 노리는 곳에 닿게 방향을 맞춘다(몇 번 고쳐 쏜다)
export function throwBall(kmh, pitchKey, pitch = PITCHES[pitchKey]) {
  const speed = kmh / 3.6;
  let ax = 0, ay = 0;   // 노리는 곳보다 얼마나 비켜 겨눌지(m)
  let out = null, v0 = null;
  for (let k = 0; k < 8; k++) {
    const d = { x: pitch.aim.x + ax - WORLD.releaseX, y: pitch.aim.y + ay - WORLD.releaseY, z: FLIGHT_M };
    const n = Math.hypot(d.x, d.y, d.z);
    v0 = { x: speed * d.x / n, y: speed * d.y / n, z: speed * d.z / n };
    out = fly(v0, pitch);
    ax += pitch.aim.x - out.hit.x;
    ay += pitch.aim.y - out.hit.y;
  }
  return {
    ...out,
    releaseKmh: kmh,
    straight: fly(v0, { liftMs2: 0, sideMs2: 0 }).hit,   // 회전 없이 같은 방향 · 빠르기로 던졌을 때 닿는 곳 — 정답 휨 = hit − straight
    flightS: out.hit.t,
    avgKmh: FLIGHT_M / out.hit.t * 3.6,   // 정답: 날아간 동안 평균(앱처럼 16.94m ÷ 시간)
  };
}

// 놓기 전 손에 든 공(s < 0): 어깨를 도는 원을 따라 ARM_S 동안 빨라져 놓는 순간 공 빠르기가 된다. 그전에는 멈춰 있다
//  · r = 어깨에서 잰 거리(m) — 공은 ARM_M, 손목은 그보다 안쪽(WRIST_M)
const ARM_M = 0.7, WRIST_M = 0.55, ARM_S = 0.1;
function onArm(flight, s, r) {
  const u = Math.max(s, -ARM_S), turn = flight.releaseKmh / 3.6 / ARM_M * (u + u * u / (2 * ARM_S));
  return { x: WORLD.releaseX, y: WORLD.releaseY - ARM_M + r * Math.cos(turn), z: WORLD.releaseZ + r * Math.sin(turn) };
}

// 놓은 뒤 s초 공 자리(m) | null(아직 안 놓았다 — flight.inHand 면 손에 든 자리 · 홈에 닿았다)
export function ballAt(flight, s) {
  if (s < 0 && flight.inHand) return onArm(flight, s, ARM_M);
  if (s < 0 || s > flight.hit.t) return null;
  const i = Math.min(Math.floor(s / DT), flight.pts.length - 1), a = flight.pts[i], b = flight.pts[i + 1] || flight.hit;
  const u = (s - a.t) / (b.t - a.t || 1);
  return { x: a.x + u * (b.x - a.x), y: a.y + u * (b.y - a.y), z: a.z + u * (b.z - a.z) };
}

// ── 카메라 ───────────────────────────────────────────────────
// 1080p 폰 영상을 앱이 줄여 보는 크기(page-autoball.js MAX_SIDE 1280) · 1배 렌즈 가로 시야 약 68°
export const SIZE = { width: 1280, height: 720 };
const LOOK_HZ = 30;                    // 앱이 공을 보는 칸(automove.js MAX_FPS) — 놓는 순간을 이 칸 안에 고르게 퍼뜨린다
const poseHz = (fps) => Math.min(fps, 120);   // 앱이 뼈대를 읽는 빠르기(pose.js readFps · READ_CAP) — 30 · 60 · 120, 240fps 파일도 120
const FOCAL_PX = 950;

// 포수 뒤 자리: 홈플레이트에서 뒤로 behindM → 렌즈 배율(투수가 뼈대를 읽을 만큼 크게 찍히는 값) · 높이 CATCHER_Y
//  · 포수 · 심판을 피해 옆으로 비켜 선다(sideM, 3루 쪽 +). 한가운데 낮은 카메라면 공이 한참 화면에 멈춰 보여 앱이 못 찾는다
export const CATCHER_ZOOM = { 4: 1, 6: 2, 10: 3 };
const CATCHER_Y = 2;

// view 'pitcher': 투수판에서 steps 걸음 뒤 · 'catcher': 홈플레이트 뒤에서 투수를 마주 본다(좌우가 뒤집힌다)
export const camera = ({ view = 'pitcher', steps, behindM, sideM }) => (view === 'pitcher' ? behindPitcher(steps) : behindCatcher(behindM, sideM));

function behindPitcher(steps) {
  const z = -steps * WORLD.stepM;
  const toScreen = (p) => {
    const d = p.z - z;
    return { x: SIZE.width / 2 + FOCAL_PX * p.x / d, y: SIZE.height / 2 - FOCAL_PX * (p.y - WORLD.camY) / d, r: FOCAL_PX * AIR.radiusM / d };
  };
  return { view: 'pitcher', steps, z, toScreen, staturePx: FOCAL_PX * WORLD.heightM / (WORLD.releaseZ - z) };
}

function behindCatcher(behindM, sideM) {
  const z = WORLD.plateZ + behindM, focal = FOCAL_PX * CATCHER_ZOOM[behindM];
  const slope = (p) => ({ x: (sideM - p.x) / (z - p.z), y: (CATCHER_Y - p.y) / (z - p.z) });
  // 놓는 곳과 홈이 화면 가운데를 사이에 두게 겨눈다
  const from = slope({ x: WORLD.releaseX, y: WORLD.releaseY, z: WORLD.releaseZ }), to = slope({ ...PITCHES.fast.aim, z: WORLD.plateZ });
  const toScreen = (p) => {
    const s = slope(p);
    return { x: SIZE.width / 2 + focal * (s.x - (from.x + to.x) / 2), y: SIZE.height / 2 + focal * (s.y - (from.y + to.y) / 2), r: focal * AIR.radiusM / (z - p.z) };
  };
  return { view: 'catcher', z, toScreen, staturePx: focal * WORLD.heightM / (z - WORLD.releaseZ) };
}

// 뼈대 프레임들 — 앱이 읽는 빠르기(poseHz)로 한 장씩, 손목 둘은 그 시각의 정답 자리(automove.js throwScene 이 읽는 모양)
//  → { frames, at(그 칸이 시작하는 영상 시각), main(릴리스가 든 칸) } — 앱도 칸의 시작 시각을 넘긴다(page-autoball.js pitchLook)
//  · 던지는 손목은 놓기 전 앞으로(카메라에서 멀어지게) 뻗고, 놓은 뒤 글러브 쪽 아래로 내려간다(팔로 스루)
//  · 손에 든 공을 그리면(flight.inHand) 놓기 전 손목은 그 공과 함께 돈다
//  · poseEarlyS = 뼈대로 고른 릴리스가 정답보다 이른 시간(초)
const WRIST_BEFORE = { x: 0, y: 0, z: 8 }, WRIST_AFTER = { x: -3, y: -4, z: 2 };   // m/s
const POSE_SPAN_S = 0.1;   // 릴리스 칸 앞뒤로 몇 초
export function poseFrames({ cam, tRel, fps, flight, poseEarlyS }) {
  const unit = (p) => { const s = cam.toScreen(p); return { x: s.x / SIZE.width, y: s.y / SIZE.height }; };
  const hz = poseHz(fps), cell = Math.floor(tRel * hz + 1e-9), n = Math.round(POSE_SPAN_S * hz), frames = [], at = [];
  for (let k = -n; k <= n; k++) {
    const t = (cell + k) / hz, s = t - tRel, v = s < 0 ? WRIST_BEFORE : WRIST_AFTER;
    const image = new Array(33).fill(null);
    image[15] = unit({ x: WORLD.gloveX, y: WORLD.gloveY, z: WORLD.releaseZ });
    image[16] = unit(s < 0 && flight.inHand ? onArm(flight, s, WRIST_M) : { x: WORLD.releaseX + v.x * s, y: WORLD.releaseY + v.y * s, z: WORLD.releaseZ + v.z * s });
    frames.push({ image });
    at.push(t);
  }
  return { frames, at, main: n - Math.round(poseEarlyS * hz) };
}

// ── 가림 ─────────────────────────────────────────────────────
//  · end = 끝 몇 초를 투수 다리(밝은 회색 바지)가 가린다 — 왼쪽에서 휙 들어와 그대로 선다
//  · mid = 날아가는 도중 0.1초(30fps 3장)를 못 본다 · tail = 미트에 잡힌 뒤 포수 몸 얼룩이 크게 뛴다(앱이 대개 떼어 낸다)
//  · late = 잡힌 뒤 공보다 조금 큰(1.2배) 흰 얼룩이 공이 가던 길로 조금 느리게(0.9배) lateS 초 더 간다 — 앱의 꼬리 떼기(꺾임 · 벗어남 · 커짐 · 빨라짐)에 안 걸리는 가장 어려운 꼴
export const OCCLUSIONS = {
  none: { name: '없음' },
  end05: { name: '끝 0.05초', endS: 0.05 },
  end10: { name: '끝 0.1초', endS: 0.1 },
  end15: { name: '끝 0.15초', endS: 0.15 },
  mid3: { name: '중간 3장', midS: 0.1 },
  tail: { name: '잡힌 뒤 얼룩', tail: true },
  late07: { name: '얼룩 따라감 0.07초', lateS: 0.07 },
  late10: { name: '얼룩 따라감 0.1초', lateS: 0.1 },
  late15: { name: '얼룩 따라감 0.15초', lateS: 0.15 },
};
const LEG_SPEED_PX = 3000, LEG_PAD_PX = 25;
const MID_AT = 0.4;   // 중간 가림은 날아간 시간의 이 비율에서 시작
const TAIL_S = 0.12, TAIL_V = { x: -90, y: 660 };   // 잡힌 뒤 얼룩: 이만큼 동안 이 빠르기(px/초)로 뛴다(automove.test 'tail' 과 같은 걸음)
const LATE_R = 1.2, LATE_SPEED = 0.9;   // 따라가는 얼룩: 끝 공 반지름 · 화면 빠르기의 이만큼(미트가 공을 받아 밀리며 조금 느려진다)

// 다리 네모 [x0, y0, x1, y1] 시각 t(놓은 뒤 초)마다 | null
function legBox(scene, s) {
  const { flight, cam, occ } = scene;
  if (!occ.endS) return null;
  const from = flight.hit.t - occ.endS, end = [];
  for (let u = from; u <= flight.hit.t; u += 0.005) end.push(cam.toScreen(ballAt(flight, Math.min(u, flight.hit.t))));
  const x1 = Math.max(...end.map((p) => p.x)) + LEG_PAD_PX, w = Math.max(70, x1 - Math.min(...end.map((p) => p.x)) + LEG_PAD_PX);
  const y0 = Math.min(...end.map((p) => p.y)) - 120;
  const ballX = end[0].x, arrive = from + (x1 - ballX) / LEG_SPEED_PX;   // 오른쪽 가장자리가 공을 덮는 때 = from
  const shift = Math.max(0, (arrive - s) * LEG_SPEED_PX);
  return [x1 - w - shift, y0, x1 - shift, SIZE.height];
}

const inBox = (b, p) => b && p.x >= b[0] && p.x <= b[2] && p.y >= b[1] && p.y <= b[3];

// 그 순간 공이 보이나(가림 정답)
function ballVisible(scene, s) {
  const p = ballAt(scene.flight, s);
  if (!p) return false;
  const { occ, flight } = scene;
  if (occ.midS) { const m0 = MID_AT * flight.hit.t; if (s >= m0 && s < m0 + occ.midS) return false; }
  return !inBox(legBox(scene, s), scene.cam.toScreen(p));
}

// ── 그리기 ───────────────────────────────────────────────────
const BALL_RGB = [246, 246, 240], LEG_RGB = [185, 185, 180], BODY_RGB = [42, 58, 138], CATCHER_RGB = [40, 40, 45];
const NOISE_SD = 2.5, BLUR_N = 6, SHUTTER_OF_FRAME = 0.5;   // 180° 셔터

// 움직이지 않는 배경(얼룩 · 포수) — 카메라마다 한 번
export function background(cam) {
  const { width: W, height: H } = SIZE, data = new Uint8ClampedArray(W * H * 4);
  fillRect(data, 0, 0, W, H, [61, 90, 58]);
  for (let i = 0; i < 460; i++) {
    const c = [50 + (i * 37) % 60, 70 + (i * 53) % 50, 55];
    fillRect(data, (i * 97) % 1330 - 30, (i * 61) % 740 - 10, 30, 18, c);
  }
  const a = cam.toScreen({ x: -0.55, y: 1.2, z: WORLD.plateZ + 0.3 }), b = cam.toScreen({ x: 0.55, y: 0.2, z: WORLD.plateZ + 0.3 });
  fillRect(data, Math.min(a.x, b.x), a.y, Math.abs(b.x - a.x), b.y - a.y, CATCHER_RGB);
  return data;
}

// 투수 몸 네모 [x, y, w, h] · s = 놓은 뒤 초
//  · 투수 뒤: 공 길 옆에서 움직인다 · 포수 뒤: 놓는 팔 바로 옆에 제 크기로(공이 몸 앞을 지나온다)
const BODY_M = { left: -0.3, right: 0.25, speed: 0.5 };
function bodyBox({ cam }, s) {
  if (cam.view === 'pitcher') return [300 + 200 * (s + 0.15), 250, 120, SIZE.height - 250];
  const at = (x, y) => cam.toScreen({ x: x - BODY_M.speed * s, y, z: WORLD.releaseZ });
  const a = at(BODY_M.right, WORLD.heightM), b = at(BODY_M.left, 0);
  return [a.x, a.y, b.x - a.x, b.y - a.y];
}

function fillRect(data, x, y, w, h, rgb) {
  const { width: W, height: H } = SIZE;
  const x0 = Math.max(0, Math.round(x)), y0 = Math.max(0, Math.round(y)), x1 = Math.min(W, Math.round(x + w)), y1 = Math.min(H, Math.round(y + h));
  for (let yy = y0; yy < y1; yy++) {
    for (let xx = x0; xx < x1; xx++) {
      const i = 4 * (yy * W + xx);
      data[i] = rgb[0]; data[i + 1] = rgb[1]; data[i + 2] = rgb[2]; data[i + 3] = 255;
    }
  }
}

// 흰 원 여러 개의 평균 덮임(셔터 번짐) — 가장자리는 반 px 부드럽게
function paintBlur(data, discs, rgb) {
  if (!discs.length) return;
  const { width: W, height: H } = SIZE, R = Math.max(...discs.map((d) => d.r)) + 1;
  const x0 = Math.max(0, Math.floor(Math.min(...discs.map((d) => d.x)) - R)), x1 = Math.min(W - 1, Math.ceil(Math.max(...discs.map((d) => d.x)) + R));
  const y0 = Math.max(0, Math.floor(Math.min(...discs.map((d) => d.y)) - R)), y1 = Math.min(H - 1, Math.ceil(Math.max(...discs.map((d) => d.y)) + R));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      let c = 0;
      for (const d of discs) c += Math.min(1, Math.max(0, d.r + 0.5 - Math.hypot(x + 0.5 - d.x, y + 0.5 - d.y)));
      c /= BLUR_N;
      if (c <= 0) continue;
      const i = 4 * (y * W + x);
      for (let k = 0; k < 3; k++) data[i + k] = data[i + k] * (1 - c) + rgb[k] * c;
    }
  }
}

// 노이즈: 한 번 만든 큰 표에서 프레임마다 다른 곳을 읽는다
let NOISE = null;
function noiseTable(seed) {
  if (NOISE) return NOISE;
  let s = seed >>> 0;
  const rnd = () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  NOISE = new Float32Array(1 << 22);
  for (let i = 0; i < NOISE.length; i++) NOISE[i] = (rnd() + rnd() + rnd() - 1.5) * 2 * NOISE_SD;
  return NOISE;
}

// 장면: { flight, cam, occ, tRel(영상 시각), fps, bg, poseEarlyS }
//  · view · behindM · sideM = 카메라 자리(camera) · inHand = 놓기 전 손에 든 공도 그린다 · poseEarlyS = 뼈대 릴리스가 이른 시간
export function makeScene({ kmh, pitch, view, steps, behindM, sideM, occ, fps, phase, inHand = false, poseEarlyS = 0 }) {
  const flight = { ...throwBall(kmh, pitch), inHand }, cam = camera({ view, steps, behindM, sideM });
  // 놓는 순간이 앱이 보는 30fps 칸(automove.js MAX_FPS) 안 어디에 오나(phase 0~1) — 높은 fps 도 30fps 칸 전체에 고르게 퍼뜨린다
  const tRel = 1 + phase / LOOK_HZ;
  return { flight, cam, occ: OCCLUSIONS[occ], tRel, fps, bg: background(cam), tHit: tRel + flight.hit.t, poseEarlyS };
}

// 프레임 i 가 찍는 동안의 공(셔터를 BLUR_N 번 나눠, 보이는 순간만 — 놓은 뒤 초)
function seenMoments(scene, i) {
  const s0 = i / scene.fps - scene.tRel, shutter = SHUTTER_OF_FRAME / scene.fps, out = [];
  for (let k = 0; k < BLUR_N; k++) {
    const s = s0 + shutter * (k + 0.5) / BLUR_N;
    if (ballVisible(scene, s)) out.push(s);
  }
  return out;
}

// 프레임 i 그림 { data, width, height }
export function renderFrame(scene, i) {
  const { cam, flight, occ, tRel, fps } = scene, t0 = i / fps, s0 = t0 - tRel, shutter = SHUTTER_OF_FRAME / fps;
  const data = new Uint8ClampedArray(scene.bg);
  fillRect(data, ...bodyBox(scene, s0), BODY_RGB);
  paintBlur(data, seenMoments(scene, i).map((s) => cam.toScreen(ballAt(flight, s))), BALL_RGB);
  if (occ.tail) paintBlur(data, tailBlob(scene, s0 + shutter / 2), BALL_RGB);
  const leg = legBox(scene, s0 + shutter / 2);
  if (occ.lateS) paintBlur(data, lateMoments(scene, s0, shutter), BALL_RGB);
  if (leg) fillRect(data, leg[0], leg[1], leg[2] - leg[0], leg[3] - leg[1], LEG_RGB);
  addNoise(data, i * 7919 + Math.round(tRel * 1000));
  return { data, width: SIZE.width, height: SIZE.height };
}

function tailBlob(scene, s) {
  const after = s - scene.flight.hit.t;
  if (after < 0 || after > TAIL_S) return [];
  const e = scene.cam.toScreen(scene.flight.hit);
  return new Array(BLUR_N).fill(0).map(() => ({ x: e.x + TAIL_V.x * after, y: e.y + TAIL_V.y * after, r: Math.max(2, 1.5 * e.r) }));
}

// 공이 가던 길을 이어 가는 얼룩(셔터 동안 움직인 만큼 번진다)
function lateMoments({ flight, cam, occ }, s0, shutter) {
  const T = flight.hit.t, e = cam.toScreen(flight.hit), before = cam.toScreen(ballAt(flight, T - 0.01)), out = [];
  const v = { x: LATE_SPEED * (e.x - before.x) / 0.01, y: LATE_SPEED * (e.y - before.y) / 0.01 };
  for (let k = 0; k < BLUR_N; k++) {
    const after = s0 + shutter * (k + 0.5) / BLUR_N - T;
    if (after > 0 && after <= occ.lateS) out.push({ x: e.x + v.x * after, y: e.y + v.y * after, r: LATE_R * e.r });
  }
  return out;
}

function addNoise(data, offset) {
  const n = noiseTable(12345), len = n.length, start = (offset * 104729) % len;
  for (let p = 0, j = start; p < data.length; p += 4, j = (j + 1) % len) {
    const v = n[j];
    data[p] += v; data[p + 1] += v; data[p + 2] += v;
  }
}
