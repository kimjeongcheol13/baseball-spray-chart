// 동작 분석 — 포즈 프레임 → 야구 지표 (순수 함수 · 화면 · 저장 · MediaPipe 를 모른다)
//  · 입력 frames[i] = { world, image } : world = 골반 중심 3D 좌표(미터, 추정), image = 화면 좌표(0~1). 못 찾은 프레임은 둘 다 null
//  · fps = 실제 시간 기준 초당 표본 수 (슬로모션 영상이면 표본 수 × 배속)
//  · 한 대의 카메라로 추정한 3D 라서 모든 값은 추정치다. 같은 위치에서 찍은 내 영상끼리 비교하는 용도
import { LM, sides, visible } from './landmarks.js?v=1';
import { dist, mid, wrapDeg, jointAngle, yawDeg, tiltFromVertical, elevationDeg } from './geometry.js?v=1';
import { fillGaps, unwrapGaps, smooth, derivative, argMax } from './signal.js?v=2';
import { MIN_FPS } from './rules.js?v=1';

// 지표 계산 규칙의 판. 같은 영상에서 숫자가 달라지게 고치면 올린다 — 저장한 기록의 calc(없으면 1)와 견줘 다시 계산할 기록을 고른다
//  · 2: 뒤집힌 프레임 빼기(flipRuns, 2026-12-01)
export const ANALYSIS_V = 2;
export const oldCalc = (entry) => (entry.calc || 1) < ANALYSIS_V;

const WINDOW_BEFORE_S = 0.5;    // 임팩트 · 릴리스 앞 이만큼에서 회전 피크를 찾는다
const WINDOW_AFTER_S = 0.15;
const STRIDE_LOOKBACK_S = 1.0;  // 앞발 착지는 이 구간 안에서 찾는다
const SMOOTH_S = 0.02;          // 평활 폭(실제 시간 초)
const MIN_FRAMES = 8;
const MIN_VALID_RATIO = 0.5;
const PLANT_MIN_SPEED = 0.5;    // 앞발이 이보다 느리게만 움직였으면(다리 길이/초) 내딛지 않은 것으로 본다
const PLANT_STOP_RATIO = 0.2;   // 앞발 속도가 최대의 이 비율 아래로 떨어지면 착지
const MIN_ROTATION = 150;       // 골반 · 몸통 피크가 둘 다 이보다 느리면(°/s) 스윙 · 투구가 없는 구간으로 본다
const MAX_TURN = 2500;         // 골반선 · 어깨선이 이보다 빨리(°/s) 돈 것으로 나오면 인식 오류로 본다 (사람 몸의 한계를 넉넉히 넘는 값으로 잡은 가정 — 검증 필요)
const TOO_FAST = 2000;         // 다듬은 뒤의 피크가 이보다 크면(°/s) 인식 오류일 가능성이 크다고 알린다 (가정 — 검증 필요)
const MAX_JUMP_RUN = 5;        // 연달아 이만큼 튀면 오류가 아니라 실제로 그 자세라고 보고 받아들인다
const FLIP_MAX_S = 0.5;        // 뒤집힌 구간은 이 길이(초)까지 찾아 뺀다
const FLIP_GAP = 3;            // 프레임 번호 차이가 이만큼 이하(빈 프레임 2개까지)를 건너 튄 것도 한 칸 사이처럼 본다
const FLIP_MIN_DEG = 45;       // 빈칸을 건넌 튐은 이만큼(°) 넘게 바뀌어야 뒤집힘 후보로 본다(고속 영상의 작은 흔들림은 빼려고)
const MIN_FOOT_SPAN = 0.2;     // 두 발목이 다리 길이의 이만큼도 안 벌어졌으면 「앞쪽」 방향을 정할 수 없다고 본다
const TORSO = [LM.L_SHOULDER, LM.R_SHOULDER, LM.L_HIP, LM.R_HIP];

const median = (xs) => { const s = xs.slice().sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : null; };
const fail = (reason, extra = {}) => ({ ok: false, reason, ...extra });

// 프레임마다 값을 뽑아(없으면 null) 빈 곳을 잇고 평활한 시계열. 값이 하나도 없으면 null
function smoothSeries(frames, pick, sigma, unwrap = false) {
  const raw = frames.map(pick), filled = fillGaps(unwrap ? unwrapGaps(raw) : raw);   // 각도는 먼저 이어 붙이고 메운다(signal.js unwrapGaps)
  if (!filled) return null;
  return smooth(filled, sigma);
}

// a · b 프레임 사이 각도가 사람 몸이 돌 수 없을 만큼(MAX_TURN) 빨리 바뀌었는지 — 튐을 가르는 규칙은 여기 하나
const turnsTooFast = (values, a, b, dt) => Math.abs(wrapDeg(values[b] - values[a])) / ((b - a) * dt) > MAX_TURN;

// 뒤집힘의 앞 · 뒤 경계가 되는 튐: 바로 옆 프레임이면 MAX_TURN 규칙 그대로
//  · 짧은 빈칸(FLIP_GAP 프레임 이하)을 건넜으면 빈칸 길이로 나누지 않고 한 칸 기준으로 본다(단 FLIP_MIN_DEG 이상).
//    나누면 빈칸 뒤 뒤집힘이 한계 안으로 들어왔다([-152, 빈칸, -23] 은 30fps 두 칸 사이 1935°/s)
function flipStep(values, a, b, dt) {
  if (turnsTooFast(values, a, b, dt)) return true;
  const d = Math.abs(wrapDeg(values[b] - values[a]));
  return b - a <= FLIP_GAP && d > Math.max(MAX_TURN * dt, FLIP_MIN_DEG);
}

// 좌우 · 앞뒤가 몇 프레임 뒤집혔다 돌아온 구간 → 그 프레임 번호들
//  · 앞 값과만 견주면 안 된다: 뒤집힌 첫 프레임만 빠지고, 다음 프레임은 두 칸 사이로 나눠 재서 한계 안으로 들어와 남았다
//    (k1.mp4 골반 -152 → -23 · -12 · -11 · -10 → -104°: 남은 세 프레임이 앞쪽 피크를 978°/s 로 만들었다, 2026-12-01)
//  · 튀어 나갔다가 FLIP_MAX_S 안에 처음 값 쪽으로 다시 튀어 돌아와야 뺀다 — 빠르게 돌고 돌아오지 않는 실제 회전은 그대로 둔다
//  · 뒤집힌 쪽이 양옆(앞 · 뒤 구간)을 합친 것보다 길면 어느 쪽이 맞는지 모르므로 빼지 않는다(dropJumps 의 원래 규칙에 맡긴다)
//  · ponytail: FLIP_MAX_S 보다 긴 뒤집힘은 실제 자세로 남긴다 — 그런 영상이 나오면 그 길이를 늘린다
function flipRuns(values, dt) {
  const idx = values.flatMap((v, i) => (v === null ? [] : [i]));
  const gap = (a, b) => Math.abs(wrapDeg(values[b] - values[a]));
  const step = (k) => flipStep(values, idx[k - 1], idx[k], dt);
  const runEnd = (k) => { while (k + 1 < idx.length && !step(k + 1)) k++; return idx[k]; };
  const span = Math.round(FLIP_MAX_S / dt), out = [];
  let from = idx[0];   // 지금 구간(마지막 튐 뒤)의 첫 프레임
  for (let n = 1; n < idx.length; n++) {
    if (!step(n)) continue;
    const before = idx[n - 1], away = gap(before, idx[n]);
    let m = n + 1;   // 처음 값 쪽으로 다시 튀어 돌아온 자리
    while (m < idx.length && idx[m] - idx[n] <= span && !(step(m) && gap(before, idx[m]) < away)) m++;
    const back = m < idx.length && idx[m] - idx[n] <= span;
    const sides = (before - from + 1) + (back ? runEnd(m) - idx[m] + 1 : 0);
    if (back && idx[m] - idx[n] < sides) {
      out.push(...idx.slice(n, m));
      n = m;
    } else from = idx[n];
  }
  return out;
}

// 앞 프레임에서 사람 몸이 돌 수 없는 만큼 튄 각도는 인식 오류(카메라 한 대라 좌우 · 앞뒤가 순간 뒤집힌다)로 보고 뺀다
//  → { values(뺀 자리는 null), jump(프레임별 뺐는지) }. 빼지 않으면 한 프레임 튄 것이 수천 °/s 피크로 잡힌다
//  · 먼저 튀었다 돌아온 구간을 통째로 빼고, 남은 것은 앞 값과 견줘 뺀다(돌아오지 않고 이어지면 실제 자세로 받아들인다)
export function dropJumps(values, dt) {
  const out = values.slice(), jump = values.map(() => false);
  for (const i of flipRuns(values, dt)) { out[i] = null; jump[i] = true; }
  let prevI = -1, run = 0;
  for (let i = 0; i < out.length; i++) {
    if (out[i] === null) continue;
    const tooFast = prevI >= 0 && turnsTooFast(out, prevI, i, dt);
    if (tooFast && run < MAX_JUMP_RUN) { out[i] = null; jump[i] = true; run++; continue; }
    prevI = i; run = 0;
  }
  return { values: out, jump };
}

// 골반선 · 어깨선의 수평 방향(도)과 각속도(도/초). jump = 튀어서 뺀 프레임
function rotationSeries(frames, sigma, dt) {
  const yaw = (a, b) => dropJumps(frames.map((f) => (visible(f.world, a, b) ? yawDeg(f.world[a], f.world[b]) : null)), dt);
  const tidy = (values) => { const filled = fillGaps(unwrapGaps(values)); return filled && smooth(filled, sigma); };
  const pelvis = yaw(LM.L_HIP, LM.R_HIP), trunk = yaw(LM.L_SHOULDER, LM.R_SHOULDER);
  const pelvisYaw = tidy(pelvis.values), trunkYaw = tidy(trunk.values);
  if (!pelvisYaw || !trunkYaw) return null;
  return { pelvisYaw, trunkYaw, pelvisVel: derivative(pelvisYaw, dt), trunkVel: derivative(trunkYaw, dt), jump: pelvis.jump.map((j, i) => j || trunk.jump[i]) };
}

// 손 속도(m/초, 골반 기준) — 투구는 던지는 손목, 타격은 두 손목의 가운데
function handSpeedSeries(frames, mode, side, sigma, dt) {
  const hand = (f) => {
    const rear = visible(f.world, side.rear.wrist) ? f.world[side.rear.wrist] : null;
    if (mode === 'pitch') return rear;
    const lead = visible(f.world, side.lead.wrist) ? f.world[side.lead.wrist] : null;
    return rear && lead ? mid(rear, lead) : rear || lead;
  };
  const axis = (k) => smoothSeries(frames, (f) => { const p = hand(f); return p ? p[k] : null; }, sigma);
  const x = axis('x'), y = axis('y'), z = axis('z');
  if (!x || !y || !z) return null;
  const vx = derivative(x, dt), vy = derivative(y, dt), vz = derivative(z, dt);
  return vx.map((_, i) => Math.hypot(vx[i], vy[i], vz[i]));
}

// 타깃 쪽으로 도는 방향(+1 | -1): 구간 동안 골반이 실제로 돈 쪽
function rotationDirection(rot, win, main) {
  const net = rot.pelvisYaw[main] - rot.pelvisYaw[win.from];
  if (Math.abs(net) > 1) return Math.sign(net);
  const abs = rot.pelvisVel.map(Math.abs);
  return Math.sign(rot.pelvisVel[argMax(abs, win.from, win.to)]) || 1;
}

// 구간 안에서 가장 빠른 순간. 타깃 쪽 회전이 없었으면 null
function peakIn(values, win) {
  const i = argMax(values, win.from, win.to);
  return i >= 0 && values[i] > 0 ? i : null;
}

// i 번째 근처(±2 프레임)에서 필요한 관절이 다 보이는 프레임
function poseNear(frames, i, space, indexes) {
  for (const d of [0, -1, 1, -2, 2]) {
    const f = frames[i + d];
    if (f && visible(f[space], ...indexes)) return f[space];
  }
  return null;
}

// 화면 좌표의 점 — 가로세로 비율을 곱해 x · y 가 같은 단위가 되게 한다
const imagePoint = (lm, aspect) => ({ x: lm.x * aspect, y: lm.y, z: 0 });

function legLength(frames, space, leg, aspect) {
  const pt = space === 'image' ? (lm) => imagePoint(lm, aspect) : (lm) => lm;
  return median(frames.filter((f) => visible(f[space], leg.hip, leg.knee, leg.ankle))
    .map((f) => dist(pt(f[space][leg.hip]), pt(f[space][leg.knee])) + dist(pt(f[space][leg.knee]), pt(f[space][leg.ankle]))));
}

// 앞발 착지 프레임: 화면에서 앞 발목이 가장 빨리 움직인 뒤 멈춘 순간. 내딛지 않았거나 못 찾으면 null
function findPlant(frames, side, main, fps, aspect, sigma) {
  const leg = legLength(frames, 'image', side.lead, aspect);
  const pick = (k) => (f) => (visible(f.image, side.lead.ankle) ? imagePoint(f.image[side.lead.ankle], aspect)[k] : null);
  const x = smoothSeries(frames, pick('x'), sigma), y = smoothSeries(frames, pick('y'), sigma);
  if (!leg || !x || !y) return null;
  const vx = derivative(x, 1 / fps), vy = derivative(y, 1 / fps);
  const speed = vx.map((_, i) => Math.hypot(vx[i], vy[i]) / leg);
  const from = Math.max(0, main - Math.round(STRIDE_LOOKBACK_S * fps));
  const fastest = argMax(speed, from, main);
  if (fastest < 0 || speed[fastest] < PLANT_MIN_SPEED) return null;
  for (let i = fastest + 1; i <= main; i++) if (speed[i] < speed[fastest] * PLANT_STOP_RATIO) return i;
  return null;
}

// 두 발목 사이 수평 거리의 최대(다리 길이 대비 %)
function strideRatio(frames, side, from, to) {
  const leg = legLength(frames, 'world', side.lead);
  let best = null;
  for (let i = from; i <= to; i++) {
    const w = frames[i].world;
    if (!visible(w, side.lead.ankle, side.rear.ankle)) continue;
    const a = w[side.lead.ankle], b = w[side.rear.ankle], d = Math.hypot(a.x - b.x, a.z - b.z);
    if (best === null || d > best) best = d;
  }
  return leg && best !== null ? (best / leg) * 100 : null;
}

// 착지(없으면 구간 시작) → 임팩트 사이 머리가 움직인 거리(다리 길이 대비 %)
function headMove(frames, side, from, main, aspect) {
  const a = poseNear(frames, from, 'image', [LM.NOSE]), b = poseNear(frames, main, 'image', [LM.NOSE]);
  const leg = legLength(frames, 'image', side.lead, aspect);
  if (!a || !b || !leg) return null;
  return (dist(imagePoint(a[LM.NOSE], aspect), imagePoint(b[LM.NOSE], aspect)) / leg) * 100;
}

// 임팩트 · 릴리스 순간의 손 위치 → { front, height } (다리 길이 대비 %, 못 재면 null)
//  · 손 = 투구는 던지는 손목, 타격은 두 손목의 가운데(배트 끝이 아니다). 기준점 = 앞 발목
//  · front = 손이 앞발보다 투수(타깃) 쪽으로 나간 거리(뒤 발목 → 앞 발목 수평 방향, 뒤쪽이면 −), height = 앞 발목보다 높은 정도
//  · 한 프레임 안의 좌표끼리만 잰다(world 좌표는 프레임마다 골반이 원점이라 다른 프레임끼리 견주면 안 된다)
//  · 높이는 앞 발목 · 손만 보이면 잰다. 앞 거리는 뒤 발목까지 보여야 잰다
function handSpot(frames, mode, side, main) {
  const { lead, rear } = side, hands = mode === 'pitch' ? [rear.wrist] : [rear.wrist, lead.wrist];
  const leg = legLength(frames, 'world', lead), w = poseNear(frames, main, 'world', [lead.ankle, ...hands]);
  if (!w || !leg) return { front: null, height: null };
  const foot = w[lead.ankle], hand = hands.length > 1 ? mid(w[hands[0]], w[hands[1]]) : w[hands[0]];
  const pct = (v) => (v / leg) * 100;
  return { front: handFront(w, foot, hand, rear.ankle, leg), height: pct(foot.y - hand.y) };
}

// 손이 앞 발목보다 앞(뒤 발목 → 앞 발목 수평 방향)으로 나간 거리(다리 길이 대비 %) · 뒤 발목이 안 보이거나 두 발이 붙었으면 null
function handFront(w, foot, hand, rearAnkle, leg) {
  if (!visible(w, rearAnkle)) return null;
  const fx = foot.x - w[rearAnkle].x, fz = foot.z - w[rearAnkle].z, span = Math.hypot(fx, fz);
  if (span < MIN_FOOT_SPAN * leg) return null;
  return (((hand.x - foot.x) * fx + (hand.z - foot.z) * fz) / span / leg) * 100;
}

function postureMetrics(frames, mode, side, ev, win, aspect) {
  const { lead, rear } = side;
  const at = (i, idx) => (i === null ? null : poseNear(frames, i, 'world', idx));
  const knee = at(ev.main, [lead.hip, lead.knee, lead.ankle]);
  const torso = at(ev.main, TORSO);
  const out = {
    stride: strideRatio(frames, side, win.from, win.to),
    leadKnee: knee ? jointAngle(knee[lead.hip], knee[lead.knee], knee[lead.ankle]) : null,
    trunkTilt: torso ? tiltFromVertical(mid(torso[LM.L_HIP], torso[LM.R_HIP]), mid(torso[LM.L_SHOULDER], torso[LM.R_SHOULDER])) : null,
  };
  const spot = handSpot(frames, mode, side, ev.main);
  if (mode === 'pitch') {
    const arm = at(ev.plant, [rear.shoulder, rear.elbow, rear.wrist]);
    const slot = at(ev.main, [rear.shoulder, rear.wrist]);
    out.elbowAtPlant = arm ? jointAngle(arm[rear.shoulder], arm[rear.elbow], arm[rear.wrist]) : null;
    out.armAngle = slot ? elevationDeg(slot[rear.shoulder], slot[rear.wrist]) : null;
    out.releaseFront = spot.front;
    out.releaseHeight = spot.height;
  } else {
    out.headMove = headMove(frames, side, ev.plant ?? win.from, ev.main, aspect);
    out.contactFront = spot.front;
    out.contactHeight = spot.height;
  }
  return out;
}

// 피크 순서. 이상적인 순서는 골반 → 몸통 → 손(몸 중심에서 바깥으로)
function sequenceOf(ev, fps) {
  const parts = [['pelvis', ev.pelvisPeak], ['trunk', ev.trunkPeak], ['hand', ev.handPeak]].filter(([, i]) => i !== null);
  const order = parts.slice().sort((a, b) => a[1] - b[1]).map(([k]) => k);
  const complete = parts.length === 3;
  return {
    order,
    proximalToDistal: complete ? ev.pelvisPeak <= ev.trunkPeak && ev.trunkPeak <= ev.handPeak : null,
    pelvisToTrunkMs: ev.pelvisPeak !== null && ev.trunkPeak !== null ? ((ev.trunkPeak - ev.pelvisPeak) / fps) * 1000 : null,
    resolutionMs: 1000 / fps,
  };
}

function assessQuality(valid, jump, win, fps, metrics) {
  const inWin = valid.slice(win.from, win.to + 1);
  const windowValid = inWin.filter(Boolean).length / inWin.length;
  const jumpRatio = jump.slice(win.from, win.to + 1).filter(Boolean).length / inWin.length;
  const noRotation = Math.max(metrics.pelvisPeak || 0, metrics.trunkPeak || 0) < MIN_ROTATION;
  const notes = [];
  if (noRotation) notes.push('noRotation');
  if (fps < MIN_FPS) notes.push('lowFps');
  if (windowValid < 0.9) notes.push('lowVisibility');
  if (jumpRatio > 0.1) notes.push('jumpy');
  const tooFast = Math.max(metrics.pelvisPeak || 0, metrics.trunkPeak || 0) > TOO_FAST;
  if (tooFast) notes.push('tooFast');
  const level = noRotation || tooFast || windowValid < 0.7 || jumpRatio > 0.3 ? 'low' : notes.length ? 'mid' : 'high';
  return { level, notes, windowValid, jumpRatio, validRatio: valid.filter(Boolean).length / valid.length };
}

// mode = 'bat' | 'pitch' · hand = 'R' | 'L' · aspect = 영상 가로/세로 · eventIndex = 임팩트 · 릴리스 프레임을 직접 정할 때
//  · smoothScale: 평활 폭에 곱하는 배수(기본 1). 흔들림 폭을 잴 때(spread.js)만 바꾼다
export function analyzeMotion({ frames, mode, hand, fps, aspect = 1, eventIndex = null, smoothScale = 1 }) {
  const n = frames.length, side = sides(hand);
  if (n < MIN_FRAMES) return fail('short');
  const valid = frames.map((f) => visible(f.world, ...TORSO));
  if (valid.filter(Boolean).length / n < MIN_VALID_RATIO) return fail('noPose');

  const sigma = Math.max(1, SMOOTH_S * fps) * smoothScale, dt = 1 / fps;
  const rot = rotationSeries(frames, sigma, dt);
  const handSpeed = handSpeedSeries(frames, mode, side, sigma, dt);
  if (!rot || !handSpeed) return fail('noPose');

  // 자동 임팩트 · 릴리스는 몸통을 찾은 프레임에서만 고른다 — 빈 프레임을 이어 붙인 자리는 속도가 튀기 쉽다
  const auto = argMax(handSpeed.map((v, i) => (valid[i] ? v : null)), 2, n - 3);
  const main = eventIndex === null ? auto : Math.max(0, Math.min(n - 1, eventIndex));
  const win = { from: Math.max(0, main - Math.round(WINDOW_BEFORE_S * fps)), to: Math.min(n - 1, main + Math.round(WINDOW_AFTER_S * fps)) };
  const dir = rotationDirection(rot, win, main);
  // 타깃 쪽 회전을 + 로 맞춘 시계열
  const pelvisVel = rot.pelvisVel.map((v) => v * dir), trunkVel = rot.trunkVel.map((v) => v * dir);
  const separation = rot.pelvisYaw.map((p, i) => wrapDeg(p - rot.trunkYaw[i]) * dir);

  const events = {
    main, auto: eventIndex === null,
    plant: findPlant(frames, side, main, fps, aspect, sigma),
    pelvisPeak: peakIn(pelvisVel, win), trunkPeak: peakIn(trunkVel, win), handPeak: argMax(handSpeed, win.from, win.to),
  };
  const sepPeak = argMax(separation, win.from, main);
  const metrics = {
    pelvisPeak: events.pelvisPeak === null ? null : pelvisVel[events.pelvisPeak],
    trunkPeak: events.trunkPeak === null ? null : trunkVel[events.trunkPeak],
    maxSeparation: sepPeak >= 0 ? Math.max(0, separation[sepPeak]) : null,
    sequence: sequenceOf(events, fps),
    ...postureMetrics(frames, mode, side, events, win, aspect),
  };
  return { ok: true, mode, hand, fps, window: win, series: { pelvisVel, trunkVel, separation, handSpeed }, events, metrics, quality: assessQuality(valid, rot.jump, win, fps, metrics) };
}
