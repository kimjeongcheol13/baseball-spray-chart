// 동작 분석 — 타구 자동 측정(베타): 분석한 뼈대와 맞은 뒤 프레임들에서 공을 스스로 찾아 발사각 · 속도를 낸다 (순수 함수)
//  · 크기 자: 타자 뼈대에서 잰 키(px)와 적어 넣은 키(cm) — 구부린 자세여도 다리 · 몸통 길이로 선 키를 되짚는다
//  · 공 찾기: 흔들림을 맞춘 뒤, 앞 · 뒤 프레임 둘 다와 다른 자리(움직인 것) 중 공 크기의 덩어리를 프레임마다 잇는다
//    들어오는 공 길과 나가는 공 길이 배트 닿는 곳에서 만나야 타구로 본다(그림자 · 다리 · 관중은 이 조건을 못 지킨다)
//  · 못 찾으면 숫자를 만들지 않는다(null)
//  · 앞 · 뒤에서 찍은 영상(forward = 0)은 들어오는 공 길 없이 나가는 공만 잇고, 숫자는 입체로 푼다(balldepth.js)
//  · 프레임 꺼내기 · 화면은 page-autoball.js, 손으로 찍어 재는 계산은 experiments.js
import { LM, sides, visible } from './landmarks.js?v=10';
import { frameCell } from './timeaxis.js?v=1';
import { BALL_RADIUS_M, GRAVITY, SANE, ballRadiusAt, brightBlobs, fitQuadratic, luminance, measureShake, medianAbs } from './experiments.js?v=10';
import { cameraOf, contactTime, depthNumbers, flightOf } from './balldepth.js?v=7';

const MS_TO_KMH = 3.6, DEG = 180 / Math.PI;
const NOMINAL_HEIGHT_M = 1.7;   // 키를 안 적었을 때 공 크기 · 빠르기 거르기에만 쓴다(숫자로는 보여 주지 않는다)

const median = (vals) => {
  const s = [...vals].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const mean = (vals) => vals.reduce((a, b) => a + b, 0) / vals.length;
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: ((a.z || 0) + (b.z || 0)) / 2 });

// ── 크기 자: 화면에서 타자의 선 키(px) ─────────────────────────
const TRUNK_JOINTS = [LM.L_SHOULDER, LM.R_SHOULDER, LM.L_HIP, LM.R_HIP, LM.L_KNEE, LM.R_KNEE, LM.L_ANKLE, LM.R_ANKLE];
const LEG_TRUNK_OF_HEIGHT = 0.779;   // 발목~무릎 + 무릎~엉덩이 + 엉덩이~어깨 ÷ 키 (Drillis & Contini 인체 비율)
const STATURE_WINDOW_S = 0.5;        // 임팩트 앞뒤 이만큼(실제 초)의 프레임에서 재서 가운데 값을 쓴다
const MIN_STATURE_FRAMES = 3;

// 엔진의 입체 관절(m 비슷한 단위)에서 다리 + 몸통 길이
function worldLength(world) {
  const d = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
  const leg = (hip, knee, ankle) => d(world[hip], world[knee]) + d(world[knee], world[ankle]);
  const legs = (leg(LM.L_HIP, LM.L_KNEE, LM.L_ANKLE) + leg(LM.R_HIP, LM.R_KNEE, LM.R_ANKLE)) / 2;
  return legs + d(mid(world[LM.L_HIP], world[LM.R_HIP]), mid(world[LM.L_SHOULDER], world[LM.R_SHOULDER]));
}

// 입체 관절 1 단위가 화면에서 몇 px 인가 — 화면 관절 = 배율 × 입체 관절(x, y) + 자리, 의 최소제곱 배율
function pxPerUnit(world, points) {
  const w = TRUNK_JOINTS.map((j) => world[j]), p = TRUNK_JOINTS.map((j) => points[j]);
  const center = (list) => ({ x: mean(list.map((q) => q.x)), y: mean(list.map((q) => q.y)) });
  const cw = center(w), cp = center(p);
  let up = 0, down = 0;
  w.forEach((q, i) => {
    const dx = q.x - cw.x, dy = q.y - cw.y;
    up += dx * (p[i].x - cp.x) + dy * (p[i].y - cp.y);
    down += dx * dx + dy * dy;
  });
  return down > 0 ? up / down : 0;
}

const toPx = (image, size) => image.map((q) => ({ x: q.x * size.width, y: q.y * size.height }));

// frames = 뼈대들 · at[i] = 프레임 i 의 실제 시각(초) · main = 임팩트 → 선 키(px) | null
export function staturePx({ frames, at, main, size }) {
  const near = frames.filter((f, i) => f.world && f.image && Math.abs(at[i] - at[main]) <= STATURE_WINDOW_S && visible(f.image, ...TRUNK_JOINTS));
  const tall = near.map((f) => pxPerUnit(f.world, toPx(f.image, size)) * worldLength(f.world) / LEG_TRUNK_OF_HEIGHT).filter((v) => v > 0);
  return tall.length >= MIN_STATURE_FRAMES ? median(tall) : null;
}

// ── 움직인 덩어리 ─────────────────────────────────────────────
const MIN_DIFF = 12;         // 앞뒤 프레임과 이만큼(밝기)은 달라야 움직인 것
const NOISE_K = 5;           // 영상이 지글거리면 문턱을 그만큼 올린다
const MIN_CELLS = 4;
const WIDTH_OF_BALL = [0.55, 2.2];   // 덩어리 두께 ÷ 공 지름(흐려진 것 · 가까이 온 것 · 더 큰 소프트볼까지)

// 앞 · 뒤 프레임 둘 다와 같은 쪽(더 밝거나 더 어두운)으로 다른 만큼 — 지나간 자리 · 다가올 자리는 한쪽과만 달라 0 이 된다
function moved(prev, cur, next) {
  const out = new Float32Array(cur.length);
  for (let i = 0; i < cur.length; i++) {
    const a = cur[i] - prev[i], b = cur[i] - next[i];
    if (a > 0 && b > 0) out[i] = Math.min(a, b);
    else if (a < 0 && b < 0) out[i] = Math.min(-a, -b);
  }
  return out;
}

// 덩어리의 무게 가운데와 두께 · 길이(px)
function shapeOf(cells, v, width) {
  let sw = 0, sx = 0, sy = 0;
  for (const i of cells) { const x = i % width; sw += v[i]; sx += v[i] * x; sy += v[i] * ((i - x) / width); }
  const cx = sx / sw, cy = sy / sw;
  let xx = 0, yy = 0, xy = 0;
  for (const i of cells) {
    const x = i % width, dx = x - cx, dy = (i - x) / width - cy;
    xx += dx * dx; yy += dy * dy; xy += dx * dy;
  }
  const n = cells.length, half = Math.hypot((xx - yy) / 2, xy) / n, middle = (xx + yy) / 2 / n, cell = 1 / 12;
  return { x: cx + 0.5, y: cy + 0.5, thick: 4 * Math.sqrt(Math.max(0, middle - half) + cell), long: 4 * Math.sqrt(middle + half + cell) };
}

// 한 프레임에서 공일 수 있는 덩어리들 → [{ x, y, cells }] · ballPx = 공 지름 · reachPx = 한 프레임에 가장 멀리 갈 거리(번진 공의 길이 한도)
//  · thinOfBall = 덩어리가 얇아도 되는 한도(공 지름 비율) — 투구는 흰 줄로 번져 더 얇다(autopitch.js pitcherScene)
function ballBlobs(v, cut, { width, height }, { ballPx, reachPx, thinOfBall: thin = WIDTH_OF_BALL[0] }) {
  const fat = WIDTH_OF_BALL[1];
  const maxCells = fat * ballPx * (fat * ballPx + reachPx);
  return brightBlobs(v, width, height, cut)
    .filter((b) => b.cells.length >= MIN_CELLS && b.cells.length <= maxCells)
    .map((b) => ({ ...shapeOf(b.cells, v, width), cells: b.cells }))
    .filter((s) => s.thick >= thin * ballPx && s.thick <= fat * ballPx && s.long <= fat * ballPx + reachPx);
}

// ── 공의 길 ───────────────────────────────────────────────────
// 들어오는 공(토스 · 투구) 길과 나가는 공 길을 따로 잇고, 두 길이 배트 닿는 곳에서 같은 순간에 만나면 그것이 타구다
//  · 30fps 에서는 타구가 두 장에만 찍히기도 한다 — 그래도 들어온 길과 시각 · 자리가 함께 맞으면 우연이 아니다
//  · 들어온 길을 못 찾으면(티 배팅 · 가림) 나가는 공이 더 많이 이어져야 믿는다
const START_S = [-0.2, 0.2];       // 맞은 순간은 뼈대로 고른 임팩트에서 이만큼 안(실제 초) — 뼈대 임팩트는 몇 프레임 틀리기도 한다
const CONTACT_REACH_M = 1.4;       // 맞은 자리는 손에서 이 안(팔 + 배트)
const MIN_OUT_M = 0.8;             // 나가는 공은 적어도 이만큼은 움직여야 한다
const STEP_DRIFT = 0.25;           // 다음 공 자리가 어긋나도 되는 만큼(한 걸음 길이 비율 — 카메라에서 멀어지면 갈수록 덜 움직인다)
const MAX_MISS = 1;                // 잇달아 이만큼은 못 봐도 잇는다(나무 · 사람에 가림)
const FIT_RMS_OF_BALL = 0.6;       // 매끈한 길에서 흩어진 정도의 한도(공 지름 비율)
const MEET_OF_BALL = 1.2;          // 두 길이 가장 가까울 때 이 안이면 만난 것(공 지름 비율)
const SURE_BALLS = 6;              // 두 길의 공을 합쳐 이만큼은 있어야 믿는다(우연히 만난 얼룩)
const SEEN_SURE_BALLS = 5;         // 들어온 공이 다 AI 가 본 공이면 하나 덜 봐도 된다 — 얼룩이 아니다(30fps 실제 영상: 들어온 공 셋 · 타구 둘뿐)
const MIN_IN = 3;                  // 들어오는 공은 셋부터
const MIN_OUT = 2;                 // 나가는 공은 둘부터
const ALONE = { balls: 5, s: 0.09, rms: 0.3 };   // 들어온 길 없이 믿으려면 나가는 공이 이만큼, 이 시간(실제 초) 넘게, 더 매끈하게(공 지름 비율) 이어져야 한다
const QUIET_BLOBS = 3;             // 프레임마다 움직인 덩어리가 이만큼까지면 조용한 영상이다(옆에서 찍은 실제 영상은 3 아래였다)
const BLOBS_PER_BALL = 2;          // 이보다 이만큼 많을 때마다 공을 하나 더 봐야 믿는다(나뭇잎 · 관중이 우연히 공 길처럼 이어진다)
const [MIN_KMH, MAX_KMH] = SANE.exitKmh;
const IN_KMH = [8, 170];           // 옆 토스부터 빠른 공까지
const [MIN_DEG, MAX_DEG] = SANE.launchDeg;

// 값 ys 를 시각 ts 의 곧은 줄로 → { at0, slope }
function fitLine(ts, ys) {
  const mt = mean(ts), my = mean(ys);
  const down = ts.reduce((s, t) => s + (t - mt) ** 2, 0);
  const slope = ts.reduce((s, t, i) => s + (t - mt) * (ys[i] - my), 0) / down;
  return { at0: my - slope * mt, slope };
}

const MIN_SLOWING = 4;   // 공이 이만큼은 있어야 느려짐까지 맞춘 길을 믿는다(셋이면 길이 공을 다 지나 어긋남을 못 본다)

// 공들 → 길 { t0 · t1(첫 · 끝 공 시각), dir(처음 날아가는 쪽, 길이 1), rms, at(t), speed(t)(px/초) } · drop = 중력(px/초²)
//  · 중력으로 떨어진 만큼을 먼저 되돌리고 곧은 줄을 맞춘다
//  · slowing = 길 따라 고르게 느려지는 몫까지 — 카메라에서 멀어지며 날아가는 공은 화면에서 갈수록 덜 움직인다
export function fitPath(balls, drop, slowing = balls.length >= MIN_SLOWING) {
  const t0 = balls[0].t, ts = balls.map((b) => b.t - t0);
  const fx = fitLine(ts, balls.map((b) => b.x)), fy = fitLine(ts, balls.map((b, i) => b.y - drop * ts[i] ** 2 / 2));
  const v = Math.hypot(fx.slope, fy.slope), dir = { x: fx.slope / v, y: fy.slope / v };
  const line = (u) => ({ x: fx.at0 + fx.slope * u, y: fy.at0 + fy.slope * u + drop * u * u / 2 });
  const ahead = balls.map((b, i) => (b.x - line(ts[i]).x) * dir.x + (b.y - line(ts[i]).y) * dir.y);   // 곧은 줄보다 앞선 만큼
  const c = (slowing && fitQuadratic(ts, ahead)) || [0, 0, 0];
  const at = (t) => {
    const u = t - t0, p = line(u), more = c[0] + c[1] * u + c[2] * u * u;
    return { x: p.x + dir.x * more, y: p.y + dir.y * more };
  };
  const rms = Math.sqrt(mean(balls.map((b) => dist(b, at(b.t)) ** 2)));
  return { t0, t1: balls[balls.length - 1].t, dir, rms, at, speed: (t) => v + c[1] + 2 * c[2] * (t - t0) };
}

// 지금까지의 공들로 다음 시각 t 의 자리를 내다본다(마지막 두 공 사이 빠르기 그대로 + 중력)
function predict(balls, t, drop) {
  const a = balls[balls.length - 2], b = balls[balls.length - 1], s = b.t - a.t, u = t - b.t;
  const vx = (b.x - a.x) / s, vy = (b.y - a.y) / s + drop * s / 2;
  return { x: b.x + vx * u, y: b.y + vy * u + drop * u * u / 2, step: Math.hypot(vx, vy) * u };
}

const nearest = (list, p) => list.reduce((best, q) => (!best || dist(q, p) < dist(best, p) ? q : best), null);

// 두 공(pair)에서 시작해 뒤 프레임들의 덩어리를 잇는다
function follow(pair, shots, { drop, ballPx, maxMiss = MAX_MISS }) {
  const balls = [...pair];
  let missed = 0;
  for (let k = pair[1].k + 1; k < shots.length && missed <= maxMiss; k++) {
    const want = predict(balls, shots[k].t, drop), got = nearest(shots[k].blobs, want);
    if (got && dist(got, want) <= STEP_DRIFT * want.step + ballPx / 2) { balls.push(got); missed = 0; } else missed++;
  }
  return balls;
}

// 잇달은 두 프레임의 덩어리 짝 중 dir 쪽(+1 투수 쪽 | -1 포수 쪽)으로 kmh 빠르기인 것들
//  · 앞 · 뒤 영상(forward = 0)은 쪽을 안 따지고, 공이 카메라 쪽으로 가며 화면에서 덜 움직이니 느린 쪽 끝은 공 반 개만큼만 본다
function pairs(shots, { pxPerM, forward, ballPx, minStepPx = ballPx / 2 }, dir, [minKmh, maxKmh]) {
  const way = (a, b) => !forward || (b.x - a.x) * forward * dir > 0;
  return shots.slice(1).flatMap((shot, k) => {
    const perKmh = pxPerM * (shot.t - shots[k].t) / MS_TO_KMH, near = forward ? Math.max(minKmh * perKmh, ballPx / 2) : minStepPx;
    return shots[k].blobs.flatMap((a) => shot.blobs
      .filter((b) => way(a, b) && dist(a, b) >= near && dist(a, b) <= maxKmh * perKmh)
      .map((b) => [a, b]));
  });
}

// dir 쪽으로 가는 매끈한 길들 → [{ balls, path }]. 긴 길의 앞토막도 남긴다(맞은 뒤까지 잘못 이어진 들어오는 공)
export function trails(shots, scene, dir, kmh, least) {
  const out = [];
  for (const pair of pairs(shots, scene, dir, kmh)) {
    const balls = follow(pair, shots, scene);
    for (let n = balls.length; n >= least; n--) {
      const path = fitPath(balls.slice(0, n), scene.drop);
      if (path.rms <= FIT_RMS_OF_BALL * scene.ballPx) out.push({ balls: balls.slice(0, n), path });
    }
  }
  return out;
}

// 뜬 각(도, 위 +). forward = 투수 쪽
export const degOf = ({ dir }, forward) => Math.atan2(-dir.y, dir.x * forward) * DEG;

// 나가는 길이 타구다운가: 빠르기 · 각 · 움직인 거리
function likeBatted({ balls, path }, { pxPerM, forward }) {
  const kmh = path.speed(path.t0) / pxPerM * MS_TO_KMH, deg = degOf(path, forward);
  if (kmh < MIN_KMH || kmh > MAX_KMH || deg < MIN_DEG || deg > MAX_DEG) return false;
  return dist(balls[0], balls[balls.length - 1]) >= MIN_OUT_M * pxPerM;
}

// 시각 t 에 자리 p 에서 맞을 수 있나(뼈대 임팩트 무렵 · 배트 닿는 곳)
const canHit = (t, p, { hands, tMain, pxPerM }) =>
  t >= tMain + START_S[0] && t <= tMain + START_S[1] && dist(p, hands) <= CONTACT_REACH_M * pxPerM;

const MEET_STEPS = 20;
// from ~ to 사이에서 두 길이 가장 가까운 순간 → { t, gap, p }
function closest(a, b, from, to) {
  let best = null;
  for (let i = 0; i <= MEET_STEPS; i++) {
    const t = from + (to - from) * i / MEET_STEPS, p = a.at(t), q = b.at(t), gap = dist(p, q);
    if (!best || gap < best.gap) best = { t, gap, p: mid(p, q) };
  }
  return best;
}

// 나가는 길 하나에 가장 잘 만나는 들어온 길 → { balls(들어온 공 수), gap, t, p } | null
function metBy(out, ins, scene) {
  let best = null;
  for (const inn of ins) {
    const sure = inn.balls.every((b) => b.conf) ? SEEN_SURE_BALLS : SURE_BALLS;
    if (out.balls.length + inn.balls.length < sure + scene.extra) continue;
    if (inn.path.t1 >= out.path.t0 || out.path.t0 - inn.path.t1 > (MAX_MISS + 2) * scene.stepS) continue;
    const meet = closest(inn.path, out.path, inn.path.t1, out.path.t0);
    if (meet.gap > MEET_OF_BALL * scene.ballPx || !canHit(meet.t, meet.p, scene)) continue;
    if (!best || inn.balls.length > best.balls || (inn.balls.length === best.balls && meet.gap < best.gap)) best = { ...meet, balls: inn.balls.length };
  }
  return best;
}

// 들어온 길 없이 믿을 만큼 나가는 공이 길고 매끈한가
const longAlone = ({ balls, path }, scene) =>
  balls.length >= ALONE.balls + scene.extra && path.t1 - path.t0 >= ALONE.s && path.rms <= ALONE.rms * scene.ballPx;

// 들어온 공 없이(티 배팅): 거꾸로 이은 길이 배트 닿는 곳을 지나나 → { balls: 0, gap: 0, t, p } | null
function fromBat(out, scene) {
  const { path } = out, p0 = path.at(path.t0), { hands } = scene;
  if (!longAlone(out, scene)) return null;
  const back = ((p0.x - hands.x) * path.dir.x + (p0.y - hands.y) * path.dir.y) / path.speed(path.t0);
  const t = path.t0 - Math.min((MAX_MISS + 2) * scene.stepS, Math.max(0, back)), p = path.at(t);
  return canHit(t, p, scene) ? { balls: 0, gap: 0, t, p } : null;
}

// 앞 · 뒤 영상: 입체로 거꾸로 이어 손을 지나는 때가 맞은 순간 → { balls: 0, gap: 0, t, p: 손 } | null
const CONTACT_BACK_S = 0.15;   // 첫 공보다 이만큼 앞까지 거슬러 본다
function fromBatDepth(out, shots, scene) {
  if (!longAlone(out, scene)) return null;
  const cam = cameraOf({ ...scene.camera, pxPerM: scene.pxPerM });
  const earliest = Math.max(scene.tMain + START_S[0], out.path.t0 - CONTACT_BACK_S);
  const hit = contactTime(out.balls, scene.hands, cam, earliest);
  if (!hit || hit.gap > CONTACT_REACH_M || !canHit(hit.t, scene.hands, scene) || passedThrough(hit, shots, scene)) return null;
  return { balls: 0, gap: 0, t: hit.t, p: scene.hands };
}

// 맞기 전에도 같은 길 위에 공이 보였나 — 그러면 맞은 공이 아니라 손 곁을 지나간 투구(헛스윙 · 지켜본 공)다
//  · 진짜 타구는 맞기 전 공(투구)이 다른 쪽에서 왔다. 맞기 바로 앞 몇 장은 어느 길이든 맞은 자리 곁이라 뺀다
const THROUGH_SKIP = 2;          // 맞기 바로 앞 이만큼의 프레임은 안 본다
const THROUGH_OF_BALL = 0.75;    // 길 위 자리에서 이 안(공 지름 비율)에 덩어리가 있으면 그 길 위의 공
const THROUGH_BALLS = 2;         // 이만큼 보이면 지나간 투구
function passedThrough(hit, shots, { stepS, ballPx }) {
  const before = shots.filter((s) => s.t >= hit.t - CONTACT_BACK_S && s.t < hit.t - THROUGH_SKIP * stepS);
  const onPath = (s) => s.blobs.some((b) => dist(b, hit.at(s.t)) <= THROUGH_OF_BALL * ballPx);
  return before.filter(onPath).length >= THROUGH_BALLS;
}

// 두 길의 공을 합쳐 많은 것, 같으면 어긋남이 작은 것
export const better = (a, b) => {
  const count = (x) => x.balls.length + x.meet.balls, off = (x) => x.path.rms + x.meet.gap;
  return !b || count(a) > count(b) || (count(a) === count(b) && off(a) < off(b));
};

const SCALE_ERR = 0.07;   // 뼈대로 잰 키(크기 자)가 틀렸을 수 있는 정도
const TWO_BALL_ERR = 0.2; // 공이 둘뿐이면 느려짐을 못 본다 — 맞은 순간은 이만큼까지 더 빠를 수 있다

// 찾은 타구 → { deg, kmh · low · high(키를 모르면 null) } · heightM = 타자 키(m)
//  · 속도는 맞은 순간 값. 범위 = 크기 자 흔들림 + 공이 셋 이하면 느려짐을 덜 · 더 본 몫
//  · 앞 · 뒤 영상(forward = 0)은 depthNumbers — 발사각 범위(degLow · degHigh)와 계산에 쓴 카메라 거리까지 낸다. camera = { size, feet, distanceM(적었으면) }
export function battedNumbers({ balls, path, meet }, { staturePx: tall, heightM, forward, camera }) {
  if (!forward) return depthOf({ balls, meet }, tall, heightM, camera);
  const deg = degOf(path, forward), drop = GRAVITY * tall / NOMINAL_HEIGHT_M;
  if (!(heightM > 0)) return { deg, kmh: null, low: null, high: null };
  const kmhAt = (slowing) => fitPath(balls, drop, slowing).speed(meet.t) * heightM / tall * MS_TO_KMH;
  const kmh = kmhAt(balls.length > 2), flat = balls.length < MIN_SLOWING ? kmhAt(false) : kmh;
  const top = balls.length > 2 ? kmh : kmh * (1 + TWO_BALL_ERR);
  return { deg, kmh, low: Math.min(flat, kmh) * (1 - SCALE_ERR), high: Math.max(flat, top) * (1 + SCALE_ERR) };
}

// 앞 · 뒤 영상 → battedNumbers 와 같은 모양 + { degLow, degHigh, distanceM, guessed } | null. 키를 모르면 보통 키로 발사각만 낸다
function depthOf(found, tall, heightM, camera) {
  const known = heightM > 0, n = depthNumbers(found, { ...camera, pxPerM: tall / (known ? heightM : NOMINAL_HEIGHT_M) });
  if (!n || !known) return n && { ...n, kmh: null, low: null, high: null };
  return { ...n, low: n.low * (1 - SCALE_ERR), high: n.high * (1 + SCALE_ERR) };
}

// 앞 · 뒤 영상의 나가는 길이 타구다운가: 보통 키 · 폰 1배로 풀어 빠르기 · 각이 말이 되고 적어도 MIN_OUT_M 은 갔나
function likeFlight({ balls, meet }, { pxPerM, camera }) {
  const n = flightOf(balls, meet, cameraOf({ ...camera, pxPerM }));
  if (!n || n.kmh < MIN_KMH || n.kmh > MAX_KMH || n.deg < MIN_DEG || n.deg > MAX_DEG) return false;
  return n.kmh / MS_TO_KMH * (balls[balls.length - 1].t - meet.t) >= MIN_OUT_M;
}

// 앞 · 뒤 영상의 나가는 길이 맞은 공다운가
//  · 손에서 멀어져야 한다 — 손으로 다가오는 길은 투구다(투수 쪽에서 찍으면 투구가 카메라에서 멀어져 맞은 공처럼 보인다)
//  · 첫 공이 맞기 전 날아오던 공(화면에서 거의 제자리)이 아니어야 한다 — 붙이면 맞은 시각이 일러져 속도가 낮게 나온다
//    날아가는 공의 화면 빠르기는 고르게 줄거나(멀어짐) 는다(다가옴) → 둘째 · 셋째 걸음으로 첫 걸음을 어림해 훨씬 짧으면 날아오던 공
const ARRIVING_STEP = 0.75;
const PACE_TREND = [0.5, 2];   // 걸음마다 빠르기가 바뀌는 정도로 믿을 만큼(그 밖은 흔들림)
function flowsFromHit({ balls }, { hands }) {
  if (dist(balls[balls.length - 1], hands) <= dist(balls[0], hands)) return false;
  if (balls.length < 4) return true;
  const pace = (i) => dist(balls[i], balls[i + 1]) / (balls[i + 1].t - balls[i].t);
  const trend = Math.min(PACE_TREND[1], Math.max(PACE_TREND[0], pace(1) / pace(2)));
  return pace(0) >= ARRIVING_STEP * pace(1) * trend;
}

// 어지러운 영상일수록 더 봐야 하는 공 수
export const extraBalls = (shots) => Math.max(0, Math.ceil((mean(shots.map((s) => s.blobs.length)) - QUIET_BLOBS) / BLOBS_PER_BALL));

// shots = 프레임마다 { t(실제 초), blobs: [{ t, k, x, y }] } → 타구 { balls, path, meet(맞은 순간 { t, p, balls: 들어온 공 수 }) } | null
//  · 앞 · 뒤 영상(where.forward = 0)은 들어오는 공이 화면에서 거의 안 움직여 못 잇는다 → 나가는 공만(fromBat), 입체로 풀어 거른다(likeFlight)
export function findPath(shots, where) {
  const scene = { ...where, extra: extraBalls(shots) }, side = Boolean(scene.forward);
  const ins = side ? trails(shots, scene, -1, IN_KMH, MIN_IN) : [];
  let best = null;
  for (const out of trails(shots, scene, 1, SANE.exitKmh, MIN_OUT)) {
    if (side ? !likeBatted(out, scene) : !flowsFromHit(out, scene)) continue;
    const meet = side ? metBy(out, ins, scene) || fromBat(out, scene) : fromBatDepth(out, shots, scene);
    const found = meet && { ...out, meet };
    if (found && (side || likeFlight(found, scene)) && better(found, best)) best = found;
  }
  return best;
}

// ── 한 번에 ──────────────────────────────────────────────────
export const LOOK_S = [-0.4, 0.35];   // 임팩트 앞뒤로 공을 찾을 구간(실제 초)
export const LOOK_STEP_S = 1 / 70;     // 프레임 사이는 적어도 이만큼(120 · 240fps 는 건너뛴다 — 공이 제 크기만큼은 움직여야 보인다)
export const LOOK_STEP_DEPTH_S = 1 / 35;   // 앞 · 뒤 영상은 멀어지는 공이 화면에서 덜 움직여 더 벌려 본다(60fps 는 두 장에 하나) — 한 장 사이로는 0.1초 뒤 공이 제 크기만큼도 안 움직였다

const IN_CELL = 0.4;   // 칸의 어디를 볼까 — 한가운데는 같은 그림이 두 장씩 든 영상에서 두 장의 경계라 앞 · 뒤 장이 오락가락한다

// 클립에서 공을 찾을 프레임들 → { times(그 그림이 보이는 영상 시각), at(실제 초 · 그 그림이 나오기 시작하는 때), stepS(프레임 사이 · 실제 초), tMain(임팩트 · 실제 초) }
//  · 분석 구간이 임팩트 바로 뒤에서 끝났으면 같은 간격으로 영상 끝(duration)까지 이어 간다 · slow = 촬영 속도 배수
export function lookFrames(clip, main, { slow, duration, step = LOOK_STEP_S }) {
  const last = clip.frames.length - 1, skip = Math.max(1, Math.ceil(step * clip.hz * slow - 1e-6));
  const cell = (i) => {   // [나오는 시각, 넘어가는 시각] — 클립 밖은 고른 간격으로 잇는다
    const inside = Math.max(0, Math.min(last, i)), [from, to] = frameCell(clip, inside), off = (i - inside) / clip.hz;
    return [from + off, to + off];
  };
  const t0 = cell(main)[0], times = [], at = [], before = Math.ceil(-LOOK_S[0] * slow * clip.hz / skip) + 1;
  for (let i = main - skip * before; cell(i)[0] - t0 <= LOOK_S[1] * slow; i += skip) {
    const [from, to] = cell(i), inside = from + (to - from) * IN_CELL;
    if (from < 0 || from - t0 < LOOK_S[0] * slow || inside >= duration) continue;
    times.push(inside);
    at.push(from / slow);
  }
  return { times, at, stepS: skip / (clip.hz * slow), tMain: t0 / slow };
}

const MAX_BLOBS = 30;                  // 프레임마다 공다운 것부터 이만큼만 잇는다(흔들린 영상 · 관중석에서 오래 걸리지 않게)
const SIZE_REACH = 1.5, MIN_SIZE_REACH = 4;   // 공 크기를 잴 때 덩어리 가운데서 볼 만큼(덩어리 두께 · 길이 중 큰 쪽의 배 · 가장 작게 px)
const MAX_BUSY = 1.6;                  // 같은 자리가 이보다 여러 프레임에서 움직였으면 공이 아니다(몸 · 그림자 · 나뭇잎 · 관중) — 공은 한 번 스쳐 간다

// 뼈대에서 임팩트 때 두 손 자리(px) · 투수 쪽 방향(+1 오른쪽 | -1 왼쪽)
//  · depth = 앞 · 뒤에서 찍었다 → 투수 쪽이 화면 앞뒤라 forward = 0, 카메라 기울기를 볼 두 발목 가운데(feet)까지
export function batterScene({ frames, main, hand, size, depth = false }) {
  const image = frames[main] && frames[main].image;
  if (!image) return null;
  const p = toPx(image, size), { lead, rear } = sides(hand), hands = mid(p[LM.L_WRIST], p[LM.R_WRIST]);
  if (depth) return { hands, forward: 0, feet: mid(p[LM.L_ANKLE], p[LM.R_ANKLE]) };
  const dx = p[lead.ankle].x - p[rear.ankle].x;
  return dx ? { hands, forward: Math.sign(dx) } : null;
}

// 밝기 그림을 (dx, dy)px 만큼 되밀어 기준 화면에 맞춘다(소수점까지). 화면 밖에서 들어온 칸은 NaN — 움직임으로 세지 않는다
function shifted(lum, { width, height }, { dx, dy }) {
  if (!dx && !dy) return lum;
  const out = new Float32Array(lum.length).fill(NaN), ix = Math.floor(dx), iy = Math.floor(dy), fx = dx - ix, fy = dy - iy;
  for (let y = Math.max(0, -iy); y < Math.min(height, height - 1 - iy); y++) {
    for (let x = Math.max(0, -ix); x < Math.min(width, width - 1 - ix); x++) {
      const i = (y + iy) * width + x + ix;
      const top = lum[i] * (1 - fx) + lum[i + 1] * fx, bottom = lum[i + width] * (1 - fx) + lum[i + width + 1] * fx;
      out[y * width + x] = top * (1 - fy) + bottom * fy;
    }
  }
  return out;
}

// 가로세로 반으로 줄인 그림(2×2 평균, ImageData 모양) — 흔들림은 작은 그림에서 재도 넉넉히 맞고 훨씬 빠르다
function halved({ data, width, height }) {
  const w = width >> 1, h = height >> 1, out = new Uint8ClampedArray(w * h * 4), row = width * 4;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const from = 2 * y * row + 8 * x, to = 4 * (y * w + x);
      for (let c = 0; c < 3; c++) out[to + c] = (data[from + c] + data[from + 4 + c] + data[from + row + c] + data[from + row + 4 + c]) / 4;
    }
  }
  return { data: out, width: w, height: h };
}

const STILL_PX = 0.3;   // 앞 프레임에서 이보다 덜 밀렸으면 삼각대다(재는 흔들림일 뿐)

// 첫 프레임에서 지금까지 화면이 밀린 양을 이어 잰다 — 앞 프레임과 견줘 더해 간다. 못 재면(무늬 없음) 안 밀렸다고 본다
function shakeMeter() {
  let prev = null, total = { dx: 0, dy: 0 };
  return (image) => {
    const small = halved(image), s = prev && measureShake(prev, small);
    if (s && 2 * Math.hypot(s.dx, s.dy) >= STILL_PX) total = { dx: total.dx + 2 * s.dx, dy: total.dy + 2 * s.dy };
    prev = small;
    return total;
  };
}

// 프레임(ImageData)을 차례로 넣으면(add) 움직인 덩어리만 남기고, 다 넣은 뒤 find 로 타구를 찾는다 — 그림은 세 장만 들고 있는다(폰 메모리)
//  · size = 그림 크기 · stepS = 프레임 사이(실제 초) · scene = { hands, forward(size 기준 px), staturePx, tMain }
//  · 찾은 공의 x, y 는 흔들림을 맞춘 화면(첫 프레임) 자리, on 은 그 프레임 화면 그대로의 자리. feet(주었으면)도 같은 화면 자리로 돌려준다
//  · finder = 공 길 고르기(타구 findPath · 투구 autopitch.js findPitch) — 덩어리 찾기 · 흔들림 맞추기는 같다
export function ballWatch(size, stepS, { staturePx: tall, hands, feet, ...where }, finder = findPath) {
  const pxPerM = tall / NOMINAL_HEIGHT_M, ballPx = 2 * BALL_RADIUS_M * pxPerM, reachPx = MAX_KMH / MS_TO_KMH * stepS * pxPerM;
  const scene = { ...where, stepS, pxPerM, ballPx, reachPx, drop: GRAVITY * pxPerM, camera: feet && { size, feet } };
  const busy = new Uint8Array(size.width * size.height), last = [], shots = [], shake = shakeMeter();
  let ref = null;   // 흔들림 기준(첫 프레임, 반으로 줄인 그림) — 찾은 공의 sx · sy 를 손으로 찍는 기준에 옮길 때 쓴다
  const look = ([prev, cur, next]) => {
    const v = moved(prev.lum, cur.lum, next.lum), cut = Math.max(MIN_DIFF, NOISE_K * medianAbs(v));
    v.forEach((x, i) => { if (x > cut) busy[i]++; });
    const seen = steadySeen(cur), blobs = [...seen, ...ballBlobs(v, cut, size, scene).filter((b) => seen.every((s) => dist(s, b) > ballPx))];
    shots.push({ t: cur.t, off: cur.off, blobs: scene.sizeBalls ? blobs.map(sized(cur.lum)) : blobs });
  };
  // 덩어리 자리에서 이 프레임 그림으로 잰 공 반지름(px, r) — 투구 찾기(scene.sizeBalls)만, 타구는 안 쓴다
  //  · 움직인 덩어리는 앞 · 뒤 공과 겹치면(느린 영상 · 멀어지는 공) 공 가장자리 한 조각뿐이라 두께 · 길이 중 큰 쪽으로 볼 만큼을 잡는다
  //  · 투수 뒤 · 포수 뒤 폰은 이 크기로 카메라 거리를 잰다(experiments.js cameraFromBalls) — 못 재면 r 이 없다
  const sized = (lum) => (blob) => {
    const reach = Math.max(MIN_SIZE_REACH, SIZE_REACH * Math.max(blob.thick, blob.long));
    const r = ballRadiusAt(lum, size.width, size.height, blob.x, blob.y, reach);
    return r ? { ...blob, r } : blob;
  };
  const once = (blob) => !blob.cells || mean(blob.cells.map((i) => busy[i])) <= (scene.maxBusy ?? MAX_BUSY);   // 앞 · 뒤 영상의 던진 공은 제자리 곁을 여러 장 지난다(automove.js)
  const place = ({ t, off }, k) => ({ x, y, r, conf }) => ({ t, k, x, y, r, conf, on: { x: x + off.dx, y: y + off.dy } });   // conf = AI 가 본 공만
  // AI 가 본 공(aiball.js, 그림 px)은 움직인 덩어리 대신 그대로 쓴다 — 앞 · 뒤 프레임이 없어도 되고, 제자리 공은 길 잇기가 거른다
  //  · 옆 영상(타구 · 옆 투구)은 움직인 덩어리와 합친다 — AI 는 번진 타구를 놓치고, 움직임은 배트와 겹친 공을 못 가린다
  const steadySeen = ({ off, seen }) => (seen || []).map((b) => ({ ...b, x: b.x - off.dx, y: b.y - off.dy }));
  const lookSeen = (shot) => {
    const { t, off, lum } = shot, blobs = steadySeen(shot);
    shots.push({ t, off, blobs: scene.sizeBalls ? blobs.map(sized(lum)) : blobs });
  };
  return {
    // seen = AI 가 이 그림에서 본 공들 | 없으면 움직임으로 찾는다
    add(t, image, seen = null) {
      const off = shake(image);
      if (!ref) ref = { t, image: halved(image) };
      last.push({ t, off, lum: shifted(luminance(image), size, off), seen });
      if (seen && !scene.forward) { lookSeen(last.pop()); return; }
      if (last.length > 3) last.shift();
      if (last.length === 3) look(last);
    },
    find() {
      if (!shots.length) return null;
      const { off } = shots.reduce((a, b) => (Math.abs(b.t - scene.tMain) < Math.abs(a.t - scene.tMain) ? b : a));
      const likeBall = (blob) => Math.abs(Math.log(blob.thick / ballPx));
      const pick = (blobs) => blobs.filter(once).sort((a, b) => likeBall(a) - likeBall(b)).slice(0, MAX_BLOBS);
      const clean = shots.map((shot, k) => ({ t: shot.t, blobs: pick(shot.blobs).map(place(shot, k)) }));
      const steady = (p) => ({ ...p, x: p.x - off.dx, y: p.y - off.dy });
      const camera = feet && { size, feet: steady(feet) }, found = finder(clean, { ...scene, camera, hands: Array.isArray(hands) ? hands.map(steady) : steady(hands) });
      return found && { ...found, feet: camera && camera.feet, ref };
    },
  };
}
