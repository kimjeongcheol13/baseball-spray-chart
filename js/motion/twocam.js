// 동작 분석 — 두 대로 찍은 영상 → 3D 관절 (순수 함수 · 화면 · 엔진을 모른다). 컴퓨터 화면(motion-pc.html)만 쓴다
//  · 바둑판 같은 보정판을 쓰지 않는다. 두 영상에 찍힌 선수의 관절이 곧 기준점이다:
//     같은 순간 같은 관절을 본 두 시선은 한 점에서 만나야 한다 → 두 카메라 사이의 방향 · 자리와 시작 시각 차이를 함께 찾는다
//  · 렌즈 화각은 시선이 만나는 것만으로는 정해지지 않는다(두 카메라가 같은 사람을 보면 늘 그렇다)
//    → 뼈 길이가 동작 내내 같고 왼쪽 · 오른쪽이 비슷하다는 것과, 폰 기본 화각(FOCAL_PRIOR)으로 정한다
//  · 크기는 선수 키로, 위아래는 「두 폰이 옆으로 기울지 않았다」로 정한다(앞뒤로 숙인 것은 괜찮다)
//  · 입력 view = { frames: [{ image, world }], times(프레임마다의 실제 시각 · 초), aspect(가로 ÷ 세로) }
//  · 출력 프레임은 한 대 분석과 같은 모양({ world, image })이라 analyze.js 가 그대로 잰다
import { LM } from './landmarks.js?v=11';
import { fillGaps, smooth } from './signal.js?v=7';
import { add, apply, bestRotation, cross, dot, eigenSymmetric, leastSquares, minus, multiply, norm, rotationOf, times as scaled, transpose, unit } from './linalg.js?v=1';

export const TWO_CAM_RULES = {
  minAngle: 45, maxAngle: 135,   // 두 카메라 방향 사이 각(°)이 이 밖이면 깊이를 못 잰다(나란히 · 마주 봄)
  minShared: 150,                // 두 영상에서 같이 보인 관절 수가 이보다 적으면 자리를 못 찾는다
  maxGapCm: 5,                   // 두 시선이 어긋난 거리의 가운데 값이 이보다 크면 결과를 내지 않는다
  jointGapCm: 12,                // 한 프레임의 한 관절이 이보다 어긋나면 그 관절만 뺀다
};
const FOCAL_PRIOR = 0.78, FOCAL_SPREAD = 0.12;   // 초점거리 ÷ 화면 긴 변 — 폰 기본 카메라(26mm 안팎)로 영상을 찍으면 손떨림 보정으로 조금 잘려 0.7~0.87
const MIN_SEEN = 0.5;            // 자리를 찾을 때 쓰는 관절은 두 영상 모두 이만큼 보여야 한다
const PIXEL_NOISE = 0.005;       // 관절 자리의 흔들림(화면 높이 비율) — 이보다 크게 어긋난 점일수록 덜 믿는다
const BONE_NOISE = 0.08, PAIR_NOISE = 0.05;   // 뼈 길이가 동작 중 · 좌우로 이만큼(비율)은 달라 보인다
const SAMPLE_FRAMES = 45;
const MIN_MET = 10;              // 골반이 3D 로 만난 프레임이 이보다 적으면 풀지 못한 것이다
const SEARCH_SMOOTH_S = 0.012;   // 자리를 찾을 때만 관절 길을 이만큼 다듬는다(초)
const SHIFT_SPREAD_S = 0.05;      // 사람이 표시한 「같은 순간」이 어긋나는 정도(초). 거의 안 움직이는 장면은 이것이 없으면 시각 차이가 1초씩 틀렸다
const START_SHIFTS_S = [0, -0.04, 0.04, -0.09, 0.09], START_TURNS = [0, -25, 25];   // 처음 짐작을 이만큼씩 바꿔 여러 번 시작한다
// 키에 대한 비율(Winter 인체 분절표): 정강이 0.246 + 허벅지 0.245 + 엉덩이→어깨 0.288
const BODY_SHARE = 0.246 + 0.245 + 0.288;
const JOINTS = [LM.L_SHOULDER, LM.R_SHOULDER, LM.L_ELBOW, LM.R_ELBOW, LM.L_WRIST, LM.R_WRIST, LM.L_HIP, LM.R_HIP, LM.L_KNEE, LM.R_KNEE, LM.L_ANKLE, LM.R_ANKLE];
// [팔꿈치, 이어진 관절, 길이(키에 대한 비율 · 같은 표)] — 길이가 ARM_RANGE 배 밖이면 그 팔꿈치를 믿지 않는다
//  · 한 카메라에서 몸에 가린 팔꿈치를 엔진이 짐작하면 두 시선은 잘 만나도 위팔이 절반으로 짧아지고, 팔꿈치 각이 40~70° 틀렸다
//  · 손목은 그대로 둔다: 손목까지 빼면 멀쩡한 릴리스 높이가 사라지고 온몸 분석이 실패했다
const ARM_SHARES = [
  [LM.L_ELBOW, LM.L_SHOULDER, 0.186], [LM.L_ELBOW, LM.L_WRIST, 0.146],
  [LM.R_ELBOW, LM.R_SHOULDER, 0.186], [LM.R_ELBOW, LM.R_WRIST, 0.146],
];
const ARM_RANGE = [0.7, 1.3];
// [왼쪽 뼈, 오른쪽 뼈]
const BONE_PAIRS = [
  [[LM.L_SHOULDER, LM.L_ELBOW], [LM.R_SHOULDER, LM.R_ELBOW]], [[LM.L_ELBOW, LM.L_WRIST], [LM.R_ELBOW, LM.R_WRIST]],
  [[LM.L_HIP, LM.L_KNEE], [LM.R_HIP, LM.R_KNEE]], [[LM.L_KNEE, LM.L_ANKLE], [LM.R_KNEE, LM.R_ANKLE]],
];
const DEG = 180 / Math.PI;
const median = (values) => { const s = values.slice().sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : null; };
const vec = (p) => [p.x, p.y, p.z || 0];

// ── 두 영상에서 같은 순간 · 같은 관절 짝짓기 ─────────────────────
// 시각 t 바로 앞 프레임 번호와 그다음 프레임까지의 비율 → { i, part } | null(영상 밖)
function placeAt(times, t) {
  const n = times.length;
  if (n < 2 || t < times[0] || t > times[n - 1]) return null;
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (times[m] <= t) lo = m; else hi = m; }
  return { i: lo, part: (t - times[lo]) / (times[hi] - times[lo]) };
}

// 자리 찾기용으로 관절 길을 다듬은 영상. 3D 를 만들 때는 원래 영상을 쓴다
//  · 다듬지 않으면 프레임 사이를 이을 때만 떨림이 줄어, 시작 시각 차이가 엉뚱한 프레임 칸에 갇혔다(120fps 에서 늘 한 프레임 어긋남)
function steadyView(view) {
  const fps = (view.times.length - 1) / (view.times[view.times.length - 1] - view.times[0]), sigma = Math.max(1, SEARCH_SMOOTH_S * fps);
  const frames = view.frames.map((f) => ({ world: f.world, image: f.image && f.image.map((p) => ({ ...p })) }));
  for (const j of JOINTS) for (const k of ['x', 'y']) {
    const line = fillGaps(view.frames.map((f) => (f.image ? f.image[j][k] : null)));
    if (line) smooth(line, sigma).forEach((v, i) => { if (frames[i].image) frames[i].image[j][k] = v; });
  }
  return { ...view, frames };
}

// 시각 t 의 관절 j 자리(앞뒤 프레임 사이를 잇는다) → { x, y, seen } | null
function jointAt(view, place, j) {
  const a = place && view.frames[place.i].image, b = place && view.frames[place.i + 1].image;
  if (!a || !b) return null;
  const mix = (k) => a[j][k] + (b[j][k] - a[j][k]) * place.part;
  return { x: mix('x'), y: mix('y'), seen: Math.min(a[j].visibility ?? 1, b[j].visibility ?? 1) };
}

// 화면 자리 → 카메라에서 나가는 시선(길이 1 아님 · z = 1). focal = 초점거리 ÷ 화면 긴 변
const focalInHeights = (view, focal) => focal * Math.max(view.aspect, 1);
function rayOf(view, p, focal) {
  const f = focalInHeights(view, focal);
  return [(p.x - 0.5) * view.aspect / f, (p.y - 0.5) / f, 1];
}

// 자리를 찾을 때 쓸 A 의 프레임 번호들: 두 영상이 겹치는 동안 고르게
function sampleFrames(a, b, shift) {
  const inside = a.times.map((t, i) => i).filter((i) => a.frames[i].image && placeAt(b.times, a.times[i] + shift));
  if (inside.length <= SAMPLE_FRAMES) return inside;
  return Array.from({ length: SAMPLE_FRAMES }, (_, k) => inside[Math.round(k * (inside.length - 1) / (SAMPLE_FRAMES - 1))]);
}

// ── 두 시선이 만나는 점 ───────────────────────────────────────
// pose = { R, t }: B 좌표 = R · A 좌표 + t → { point(A 좌표), gap(두 시선 사이 거리) } | null(카메라 뒤 · 나란한 시선)
function meet(rayA, rayB, pose) {
  const back = transpose(pose.R), origin = scaled(apply(back, pose.t), -1);
  const u = unit(rayA), v = unit(apply(back, rayB)), w = scaled(origin, -1);
  const c = dot(u, v), d = dot(u, w), e = dot(v, w), bottom = 1 - c * c;
  if (bottom < 1e-4) return null;
  const s = (c * e - d) / bottom, r = (e - c * d) / bottom;
  if (s <= 0 || r <= 0) return null;
  const p = scaled(u, s), q = add(origin, scaled(v, r));
  return { point: scaled(add(p, q), 0.5), gap: norm(minus(p, q)) };
}

// 시선끼리 어긋난 정도(화면 높이 비율 · Sampson 거리)
function mismatch(rayA, rayB, pose, fa, fb) {
  const ra = apply(pose.R, rayA), lineB = cross(pose.t, ra), lineA = apply(transpose(pose.R), cross(rayB, pose.t));
  const top = dot(rayB, lineB), bottom = Math.hypot(lineB[0] / fb, lineB[1] / fb, lineA[0] / fa, lineA[1] / fa);
  return bottom ? top / bottom : 0;
}

// 크게 어긋난 점 하나가 전체를 끌고 가지 않게 누른다(Cauchy)
const soften = (r) => Math.sign(r) * Math.sqrt(Math.log1p(r * r));

// ── 카메라 자리 찾기 ─────────────────────────────────────────
// 처음 짐작: 엔진이 영상마다 추정한 3D 몸을 겹쳐 방향을, 시선이 만나야 한다는 조건으로 자리를 정한다
function firstGuess(a, b, shift, turnDeg) {
  const pairs = [], rays = [];
  for (const i of sampleFrames(a, b, shift)) {
    const place = placeAt(b.times, a.times[i] + shift), wa = a.frames[i].world, wb = b.frames[place.i].world;
    for (const j of JOINTS) {
      const pa = a.frames[i].image[j], pb = jointAt(b, place, j);
      if (!pb || (pa.visibility ?? 1) < MIN_SEEN || pb.seen < MIN_SEEN) continue;
      if (wa && wb) pairs.push([vec(wa[j]), vec(wb[j])]);
      rays.push([rayOf(a, pa, FOCAL_PRIOR), rayOf(b, pb, FOCAL_PRIOR)]);
    }
  }
  if (rays.length < TWO_CAM_RULES.minShared || !pairs.length) return null;
  const R = multiply(rotationOf([0, turnDeg / DEG, 0]), bestRotation(pairs));
  const m = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (const [ra, rb] of rays) {
    const n = cross(unit(apply(R, ra)), unit(rb));
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) m[r][c] += n[r] * n[c];
  }
  const t = eigenSymmetric(m)[0].vector;
  const front = (dir) => rays.filter(([ra, rb]) => meet(ra, rb, { R, t: dir })).length;
  const other = scaled(t, -1);
  return { R, t: front(t) >= front(other) ? t : other };
}

// 다듬기: 방향 3 · 자리 2 · 화각 2 · 시작 시각 차이 1 = 값 8개를 한꺼번에 맞춘다
const STEPS = [1e-4, 1e-4, 1e-4, 1e-4, 1e-4, 1e-4, 1e-4, 2e-4];
function poseFrom(guess, x) {
  const side = unit(cross(guess.t, Math.abs(guess.t[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0])), over = cross(guess.t, side);
  return {
    R: multiply(rotationOf([x[0], x[1], x[2]]), guess.R),
    t: unit(add(guess.t, add(scaled(side, x[3]), scaled(over, x[4])))),
    focalA: FOCAL_PRIOR * Math.exp(x[5]), focalB: FOCAL_PRIOR * Math.exp(x[6]),
  };
}

// mark = 사람이 표시한 시각 차이
function refine(a, b, mark, shift, guess, iterations) {
  const picked = sampleFrames(a, b, shift);
  const residuals = (x) => [(shift + x[7] - mark) / SHIFT_SPREAD_S, ...residualsOf(a, b, picked, poseFrom(guess, x), shift + x[7], x)];
  const { x, cost } = leastSquares(residuals, new Array(8).fill(0), STEPS, iterations);
  return { pose: poseFrom(guess, x), shift: shift + x[7], cost };
}

function residualsOf(a, b, picked, pose, shift, x) {
  const fa = focalInHeights(a, pose.focalA), fb = focalInHeights(b, pose.focalB);
  const out = [x[5] / FOCAL_SPREAD, x[6] / FOCAL_SPREAD], bodies = [];
  for (const i of picked) {
    const place = placeAt(b.times, a.times[i] + shift), body = {};
    for (const j of JOINTS) {
      const pa = a.frames[i].image[j], pb = jointAt(b, place, j);
      if (!pb || (pa.visibility ?? 1) < MIN_SEEN || pb.seen < MIN_SEEN) { out.push(0); continue; }
      const ra = rayOf(a, pa, pose.focalA), rb = rayOf(b, pb, pose.focalB), hit = meet(ra, rb, pose);
      out.push(soften(mismatch(ra, rb, pose, fa, fb) / PIXEL_NOISE));
      if (hit) body[j] = hit.point;
    }
    bodies.push(body);
  }
  return [...out, ...boneResiduals(bodies)];
}

// 뼈 길이: 동작 내내 같아야 하고 좌우가 비슷해야 한다
function boneResiduals(bodies) {
  const out = [];
  for (const pair of BONE_PAIRS) {
    const lengths = pair.map(([p, q]) => bodies.map((body) => (body[p] && body[q] ? norm(minus(body[p], body[q])) : null)));
    const mids = lengths.map((list) => median(list.filter((v) => v !== null)));
    lengths.forEach((list, s) => list.forEach((v) => out.push(v === null || !mids[s] ? 0 : 0.5 * soften((v / mids[s] - 1) / BONE_NOISE))));
    out.push(mids[0] && mids[1] ? 2 * soften(Math.log(mids[0] / mids[1]) / PAIR_NOISE) : 0);
  }
  return out;
}

// 여러 짐작에서 짧게 다듬어 본 뒤 가장 나은 둘을 끝까지 다듬는다
function findCameras(a, b, mark) {
  const tries = [];
  for (const s of START_SHIFTS_S) for (const turn of START_TURNS) {
    const guess = firstGuess(a, b, mark + s, turn);
    if (guess) tries.push(refine(a, b, mark, mark + s, guess, 6));
  }
  tries.sort((p, q) => p.cost - q.cost);
  const done = tries.slice(0, 2).map((t) => refineMore(a, b, mark, t)).sort((p, q) => p.cost - q.cost);
  return done[0] || null;
}
// 화각은 처음 짐작(FOCAL_PRIOR)부터 다시 맞춘다 — 방향 · 자리 · 시각은 앞에서 찾은 값에서 이어 간다
const refineMore = (a, b, mark, t) => refine(a, b, mark, t.shift, { R: t.pose.R, t: t.pose.t }, 40);

// 두 카메라가 선수를 보는 방향 사이의 각(°)
function viewAngle(pose, center) {
  const cameraB = scaled(apply(transpose(pose.R), pose.t), -1);
  const c = dot(unit(center), unit(minus(center, cameraB)));
  return Math.acos(Math.max(-1, Math.min(1, c))) * DEG;
}

// ── 3D 관절 만들기 ───────────────────────────────────────────
// A 의 프레임마다 33개 관절의 만나는 점 → [[{ point, gap, seen } | null] | null]
function buildBodies(a, b, found) {
  const { pose, shift } = found;
  return a.frames.map((f, i) => {
    const place = f.image && placeAt(b.times, a.times[i] + shift);
    if (!place) return null;
    const body = f.image.map((pa, j) => {
      const pb = jointAt(b, place, j), hit = pb && meet(rayOf(a, pa, pose.focalA), rayOf(b, pb, pose.focalB), pose);
      return hit ? { ...hit, seen: Math.sqrt((pa.visibility ?? 1) * pb.seen) } : null;
    });
    return body.some(Boolean) ? body : null;
  });
}

// 선수 키(cm) → 한 단위가 몇 m 인지. 정강이 + 허벅지 + 몸통 길이의 가운데 값으로 정한다 | null
function metersPerUnit(bodies, heightCm) {
  const mids = [];
  for (const [p, q] of [...BONE_PAIRS[2], ...BONE_PAIRS[3]]) mids.push(median(bodies.filter((b) => b && b[p] && b[q]).map((b) => norm(minus(b[p].point, b[q].point)))));
  const middle = (b, p, q) => scaled(add(b[p].point, b[q].point), 0.5);
  const torso = median(bodies.filter((b) => b && [11, 12, 23, 24].every((j) => b[j])).map((b) => norm(minus(middle(b, 11, 12), middle(b, 23, 24)))));
  if (!torso || mids.some((v) => !v)) return null;
  const sum = (mids[0] + mids[1]) / 2 + (mids[2] + mids[3]) / 2 + torso;
  return (heightCm / 100) * BODY_SHARE / sum;
}

// 선수 기준 축: 아래(y) · 뒷발 → 앞발(x, 던지고 치는 쪽) · 둘에 직각(z)
//  · 폰이 옆으로 기울지 않았으면 각 카메라의 가로축은 땅과 나란하다 → 두 가로축에 직각인 방향이 위아래다
function playerAxes(pose, bodies, lead, rear) {
  let down = unit(cross([1, 0, 0], apply(transpose(pose.R), [1, 0, 0])));
  if (down[1] < 0) down = scaled(down, -1);
  const feet = bodies.filter((b) => b && b[lead] && b[rear]).map((b) => { const v = minus(b[lead].point, b[rear].point); return minus(v, scaled(down, dot(v, down))); });
  const widest = feet.reduce((best, v) => (norm(v) > norm(best) ? v : best), [0, 0, 0]);
  if (!norm(widest)) return null;
  const x = unit(widest);
  return [x, down, cross(x, down)];
}

// 위팔 · 아래팔 길이가 사람 몸에 맞지 않는 팔꿈치 번호들. at = 관절 자리(m)
function wrongElbows(at, heightCm) {
  return ARM_SHARES.filter(([elbow, next, share]) => {
    const ratio = norm(minus(at[elbow], at[next])) / (share * heightCm / 100);
    return ratio < ARM_RANGE[0] || ratio > ARM_RANGE[1];
  }).map(([elbow]) => elbow);
}

// 한 프레임 → { world(골반 중심 · m), image(옆에서 곧게 본 그림 0~1), root(골반 중심 자리 · m), gaps(관절마다 어긋난 cm) }
const SIDE_SPAN_M = 6;   // 옆 그림 한 변 = 6m(내딛는 거리까지 들어간다)
function toFrame(body, axes, scale, start, heightCm) {
  const empty = { world: null, image: null, root: null, gaps: null };
  if (!body || !body[LM.L_HIP] || !body[LM.R_HIP]) return empty;
  const place = (p) => scaled(apply(axes, minus(p, start)), scale);
  const hip = scaled(add(place(body[LM.L_HIP].point), place(body[LM.R_HIP].point)), 0.5);
  const gaps = body.map((k) => (k ? k.gap * scale * 100 : null));
  const at = body.map((k) => (k ? place(k.point) : hip));
  const wrong = wrongElbows(at, heightCm);
  const seen = body.map((k, j) => (k && !wrong.includes(j) && gaps[j] <= TWO_CAM_RULES.jointGapCm ? k.seen : 0));
  return {
    world: at.map((p, j) => ({ x: p[0] - hip[0], y: p[1] - hip[1], z: p[2] - hip[2], visibility: seen[j] })),
    image: at.map((p, j) => ({ x: 0.5 + p[0] / SIDE_SPAN_M, y: 0.5 + p[1] / SIDE_SPAN_M, z: 0, visibility: seen[j] })),
    root: { x: hip[0], y: hip[1], z: hip[2] }, gaps,
  };
}

// 실패 이유 → 화면 문장은 page-pc.js 가 정한다
const fail = (reason, extra = {}) => ({ ok: false, reason, ...extra });

// 두 영상 → { ok: true, frames(A 의 프레임마다), times, shift(B 시각 − A 시각), angle, gapCm, focal: [A, B] } | { ok: false, reason }
//  · eventA · eventB = 같은 순간(릴리스 · 임팩트)의 시각(초) — 조금(0.1초 안팎) 어긋나도 된다
//  · side = { lead, rear } 관절 묶음(landmarks.js sides) · heightCm = 선수 키
export function solveTwoCams({ a, b, eventA, eventB, side, heightCm }) {
  const found = findCameras(steadyView(a), steadyView(b), eventB - eventA);
  if (!found) return fail('shared');
  const bodies = buildBodies(a, b, found);
  const hips = bodies.filter((k) => k && k[LM.L_HIP] && k[LM.R_HIP]).map((k) => k[LM.L_HIP].point);
  if (hips.length < MIN_MET) return fail('angle', { angle: 0 });   // 같은 관절은 충분히 봤는데 시선이 만나지 않는다 = 두 카메라가 나란하다(같은 영상 두 개 등)
  const angle = viewAngle(found.pose, hips[Math.floor(hips.length / 2)]);
  if (angle < TWO_CAM_RULES.minAngle || angle > TWO_CAM_RULES.maxAngle) return fail('angle', { angle });
  const scale = metersPerUnit(bodies, heightCm), axes = playerAxes(found.pose, bodies, side.lead.ankle, side.rear.ankle);
  if (!scale || !axes) return fail('shared');
  const frames = bodies.map((body) => toFrame(body, axes, scale, hips[0], heightCm));
  const gapCm = median(bodies.flatMap((k) => (k ? JOINTS.filter((j) => k[j] && k[j].seen >= MIN_SEEN).map((j) => k[j].gap * scale * 100) : [])));
  if (gapCm === null || gapCm > TWO_CAM_RULES.maxGapCm) return fail('gap', { angle, gapCm });
  return { ok: true, frames, times: a.times, shift: found.shift, angle, gapCm, focal: [found.pose.focalA, found.pose.focalB] };
}
