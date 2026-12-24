// 동작 분석 — 무브먼트 공 자동 찾기(베타): 투수 뒤 · 포수 뒤 영상에서 던진 공을 손을 떠날 때부터 끝까지 이어 찾는다 (순수 함수)
//  · 손으로 찍던 「놓는 순간 · 사이 공 · 홈에 닿는 순간」을 대신 채운다. 휨 계산은 그대로 experiments.js movement
//  · 공 찾기 · 흔들림 맞추기는 타구와 같다(autoball.js ballWatch · trails). 손을 떠난 순간은 투구와 같다(autopitch.js fromHand)
//  · 앞 · 뒤 영상에서 공은 멀어지거나 다가오며 크기가 바뀌고 화면에서 덜 움직인다 → 작게 찍힌 공까지 보고, 손에서 멀어지는 길만
//  · 못 찾으면 null — 손으로 찍는 칸을 쓴다
import { better, fitPath, trails } from './autoball.js?v=16';
import { wristTrack } from './autopitch.js?v=11';
import { MIN_SIZE_PX, SNAP_ERR_PX, fitQuadratic } from './experiments.js?v=11';

const THROW_KMH = [50, 175];     // 화면 위 빠르기 거르기(앞 · 뒤 영상은 화면에서 덜 움직여 윗값만 쓰인다)
const LOOK_S = [-0.15, 0.8];     // 릴리스부터 홈까지(느린 공 100km/h 도 0.65초)
const FAR_OF_BALL = 0.12;        // 멀어진 공은 작다 — 덩어리 두께가 투수 곁 공 지름의 이만큼까지 얇아도 공(18m 앞 · 카메라 2~4m 뒤면 1/6~1/8)
const MIN_BALLS = 6;             // 홈까지 날아가는 공은 적어도 이만큼 이어져야 믿는다(30fps 0.4초 = 12장)
const TAIL_TURN_DEG = 30;        // 끝 걸음이 앞 걸음보다 이만큼 넘게 꺾이면 뗀다 — 공이 가려진 뒤 다리 · 미트 얼룩으로 이어 간 것(실제 끝 걸음은 12° 안)
const TAIL_OFF_K = 2;            // 끝 공이 앞 공들로 이은 길에서 최근 걸음의 이만큼 넘게 벗어나면 뗀다 — 미트에 잡힌 뒤 포수 몸 얼룩(그려 낸 영상 3.6 · 4.7걸음, 실제 bp2 끝 공 0.4걸음)
const SIZE_JUMP = 2;             // 공 반지름이 바로 앞에 잰 공의 이만큼 넘게 커지면 공이 아니다 — 멀어지는 공은 작아지고, 다가오는 공(포수 뒤)도
                                 //  한 장(1/30초 · 1.2m)에 1.6배 안. 시험 영상(투수 뒤 30m 확대): 홈 뒤 얼룩 8 → 21px 를 이어 휨 70cm(정답 39)로 틀렸다
const SPEED_JUMP = 1.6;          // 멀어지는 공의 한 걸음(화면 px · 한 장당)이 앞 걸음들 가운데값의 이만큼 넘게 길어지면 공이 아니다 — 멀어지는 공은
                                 //  화면에서 느려지고, 커브가 떨어지며 빨라져도 한 장에 1.2배 안. 시험 영상 커브(10걸음): 다리에 가린 뒤
                                 //  다른 물체로 옮겨 가 걸음 14 → 32px, 떠오름 범위가 정답 밖으로 갔다. 미트 뒤 얼룩으로 끝이 늦게 잡히는 것도 막는다
const SPEED_TAIL_N = 4;          // 앞 걸음 몇 개와 견주나
const FIRST_SLOW = 0.5;          // 첫 걸음(첫 공 → 둘째)이 다음 걸음 빠르기의 이만큼도 안 되면 첫 공을 뗀다 — 놓은 바로 뒤가 화면에서 가장 빠르다
                                 //  (실제 bp2 첫 걸음 1.2배 · 시험 영상 4K: 손에 붙어 밀린 첫 공 0.2배)
const THROW_MISS = 3;            // 던진 공은 잇달아 이만큼 못 봐도 잇는다 — 느린 커브는 투수 다리(흰 양말)가 지나가며 몇 장 가린다
                                 //  (시험 영상 커브 106km/h 10걸음: 가려 홈까지 못 따라감). 가린 뒤 엉뚱한 물체로 옮겨 가면 cutOffPath(빨라짐 · 커짐)가 뗀다
const TAIL_FIT_N = 6;            // 그 길은 끝 공 앞 이만큼으로 잇는다(멀어지는 공의 화면 길은 시각의 이차식과 조금씩 어긋나 가까운 공만)
const STRAIGHT = 0.85;           // 첫 공 ~ 끝 공 곧은 거리 ÷ 걸어온 거리 — 던진 공은 거의 곧게 가고, 무릎 · 팔꿈치는 오락가락한다(실제 0.66)
const AWAY_STEPS = 0.8;          // 손에서 멀어지는 걸음이 이만큼(비율)은 되어야 한다(흔들림 · 가림 몫)
const MIN_STEP_PX = 2;           // 멀어지는 공은 화면에서 한 걸음에 몇 px 만 간다(투수 뒤 60fps 실제 영상 2~3px)
const MAX_FPS = 30;              // 이보다 촘촘하면 건너뛴다 — 한 장 사이로는 겹쳐 움직인 것으로 안 보인다
const FIRST_S = [-0.05, 0.12];   // 첫 공은 뼈대로 고른 릴리스에서 이만큼 안(실제 초 — 몸에 가린 몇 장)
const SIZEABLE_K = 2.5;          // 손을 떠날 때 공 반지름(투수 키로 어림)이 잴 수 있는 가장 작은 공(MIN_SIZE_PX)의 이만큼 넘으면 공다운지 본다
                                 //  (멀어지며 작아져도 여러 장은 재진다 — 실제 폰 투수 뒤 영상 반지름 9.5px, Wittman 6.7px · 작은 폰 영상 4.5px 는 안 본다)
const ROUND_SHARE = 0.25;        // 그때 찾은 공 중 이만큼은 둥근 흰 공으로 재져야 공 길 — 실제 폰 영상 0.5~1, Wittman 팔 길 0 · 미트 길 1/13
const NEAR_HAND_S = 0.05;        // 첫 공과 견줄 손목은 이 시각 차 안의 뼈대 프레임
const REACH_M = 0.35;            // 첫 공은 그 손목에서 이 안(공은 손가락 끝 · 손목보다 앞뒤로도 비켜 있다 — 실제 0.15m)
const BACK_STEPS = 0.5;          // 놓은 순간은 첫 공보다 찾는 간격(stepS)의 이만큼까지 앞 — 놓은 뒤 처음 본 장이라 평균 반 칸(뼈대 릴리스는 투수 뒤에서 2~4장 이르게 나온다:
                                 //  실제 bp2 손끝을 떠난 때보다 0.07초 · 그려 낸 영상 0.07초 — 0.05초로 자르면 0.04초 일러 비행 시간이 8% 길어진다)
const MAX_BUSY = 3;              // 멀어지는 공은 화면에서 조금씩만 가 이웃 장의 공과 겹친다 — 같은 자리가 이만큼 움직여도 공(타구는 1.6)
const DROPS = [0, 1];            // 화면에서 떨어지는 양(투수 크기 자로 잰 중력의 비율): 멀어지는 공(투수 뒤)은 작아져 거의 안 떨어지고,
                                 //  다가오는 공(포수 뒤)은 커지며 그만큼은 떨어진다 → 둘 다로 잇고 공이 많이 이어진 길을 고른다

// AI 가 본 공(aiball.js)을 이을 때 — 공인지는 모델이 이미 봤으니, 길이 끊기는 것(가림)과 손에서 먼 첫 공을 더 봐준다
const SEEN_MISS = 7;             // 흰 바지 · 유니폼 앞을 지나는 공은 잇달아 여러 장 안 보인다(MLB 중계 60fps 실제 6장)
const COPY_PX = 0.4;             // 앞 장과 모든 공이 이 안이면 같은 그림(AI 는 같은 그림에 같은 답을 낸다 · 나는 공은 한 장에 2px 넘게 간다)
const SEEN_REACH_M = 0.7;        // 놓는 순간 공은 뻗은 손끝 앞이고 번진 팔의 손목은 뒤처져 잡힌다(실제 0.53m)

export const THROW_LOOK = { look: LOOK_S, maxFps: MAX_FPS };   // autopitch.js pitchFrames 에 넘긴다

// 앞 · 뒤 영상의 투수 장면: 두 손목 자리 · 작은 공까지 보기 | null
export function throwScene({ frames, at, main, size }) {
  const hands = wristTrack({ frames, at, main, size });
  if (!hands.length) return null;
  const look = { forward: 0, thinOfBall: FAR_OF_BALL, minStepPx: MIN_STEP_PX, maxBusy: MAX_BUSY, maxMiss: THROW_MISS };
  return { hands, ...look, sizeBalls: true };   // sizeBalls: 공 크기도 잰다(카메라 거리)
}

// 첫 공이 릴리스 무렵 손목 곁에서 나왔나 → 놓은 순간 { t, p(첫 두 공 빠르기로 거꾸로 이은 자리), balls: 0, gap } | null
//  · 앞 · 뒤 영상은 공이 손목보다 카메라 쪽 · 먼 쪽으로 비켜 있어 「거꾸로 이으면 손목을 지난다」(옆 영상 fromHand)가 안 맞는다
//  · 놓은 순간 = 뼈대 릴리스(첫 공보다 BACK_STEPS 칸 안으로 자른다). 첫 공이 이미 그 뒤라면 첫 공 시각 그대로
function fromHandDepth({ balls }, { hands, tMain, pxPerM, stepS, reachM = REACH_M }) {
  const [a, b] = balls;
  if (a.t < tMain + FIRST_S[0] || a.t > tMain + FIRST_S[1]) return null;
  const gap = Math.min(...hands.filter((w) => Math.abs(w.t - a.t) <= NEAR_HAND_S).map((w) => Math.hypot(a.x - w.x, a.y - w.y)));
  if (!(gap <= reachM * pxPerM)) return null;
  const t = Math.min(a.t, Math.max(tMain, a.t - BACK_STEPS * stepS)), u = (a.t - t) / (b.t - a.t);
  return { t, p: { x: a.x - (b.x - a.x) * u, y: a.y - (b.y - a.y) * u }, balls: 0, gap };
}

// 공다운가: 공이 크게 찍힐 영상인데 둥근 흰 공(r)이 몇 장 안 되면(ROUND_SHARE) 팔 · 미트 · 몸이 움직인 길이다
//  · 슬로모션에서는 공이 한 장에 몇 px 만 가 팔 · 미트가 오히려 공 길처럼 이어진다(Wittman 투수 뒤 영상)
//  · ballPx = 투수 곁 공 지름(투수 키로 어림) — 작게 찍힌 영상(먼 카메라)은 크기를 못 재는 게 보통이라 따지지 않는다
function roundBalls({ balls }, { ballPx }) {
  if (!(ballPx / 2 >= SIZEABLE_K * MIN_SIZE_PX)) return true;
  return balls.filter((b) => b.r > 0 || b.conf > 0).length >= ROUND_SHARE * balls.length;   // conf = AI 가 공이라고 본 것(aiball.js)
}

// 던진 공 길인가 → 놓은 순간(fromHandDepth) | null — 곧게 · 공답게 · 손목 곁에서 나와 · 손에서 멀어진다
function throwMeet(out, scene) {
  if (!straight(out) || !roundBalls(out, scene)) return null;
  const meet = fromHandDepth(out, scene);
  return meet && leavesHand(out, meet.p) ? meet : null;
}

// 공이 손을 떠난 자리에서 갈수록 멀어지나(화면 거리)
function leavesHand({ balls }, from) {
  const d = balls.map((b) => Math.hypot(b.x - from.x, b.y - from.y));
  const away = d.slice(1).filter((x, i) => x > d[i]).length;
  return away >= AWAY_STEPS * (d.length - 1);
}

// 세 공의 두 걸음이 꺾인 각(도)
function turnDeg([a, b, c]) {
  const d = Math.abs(Math.atan2(b.y - a.y, b.x - a.x) - Math.atan2(c.y - b.y, c.x - b.x)) * 180 / Math.PI;
  return Math.min(d, 360 - d);
}

const median = (xs) => [...xs].sort((p, q) => p - q)[xs.length >> 1];

// 끝 공이 앞 공들(TAIL_FIT_N 개)을 시각의 이차식으로 이은 길에서 최근 걸음의 TAIL_OFF_K 배 넘게 벗어났나
//  · 한 장 놓치고 이어진 공(trails 는 몇 장까지 건너뛴다(던진 공 THROW_MISS))은 더 멀리 내다본 만큼 어긋나도 된다 → 건너뛴 걸음 수만큼 늘린다
function offTail(balls) {
  const head = balls.slice(-1 - TAIL_FIT_N, -1), last = balls[balls.length - 1], t0 = head[0].t;
  const ts = head.map((b) => b.t - t0);
  const fit = (key) => fitQuadratic(ts, head.map((b) => b[key]));
  const fx = fit('x'), fy = fit('y');
  if (!fx || !fy) return false;
  const u = last.t - t0, at = (c) => c[0] + c[1] * u + c[2] * u * u;
  const gaps = head.slice(1).map((b, i) => ({ px: Math.hypot(b.x - head[i].x, b.y - head[i].y), s: b.t - head[i].t }));
  const ahead = Math.max(1, (last.t - head[head.length - 1].t) / median(gaps.map((g) => g.s)));
  return Math.hypot(last.x - at(fx), last.y - at(fy)) > TAIL_OFF_K * median(gaps.map((g) => g.px)) * ahead;
}

// 끝 공이 마지막으로 잰 공보다 SIZE_JUMP 배 넘게 큰가 — 반지름을 못 잰 공은 따지지 않는다
//  · 멀어지는 공(잰 반지름이 줄어 왔다 · 투수 뒤)은 커질 수 없어 몇 장 앞 공과도 견준다
//  · 다가오는 공(포수 뒤)은 여러 장에 걸치면 2배 넘게 커질 수 있어 바로 앞 장 공과만 견준다
export function grewTooBig(balls) {
  const last = balls[balls.length - 1];
  const sized = balls.slice(0, -1).filter((b) => b.r > 0);
  if (!(last.r > 0) || !sized.length) return false;
  const before = sized[sized.length - 1];
  const step = median(balls.slice(1).map((b, k) => b.t - balls[k].t));
  const nextShot = last.t - before.t <= 1.5 * step;
  return (recedes(sized) || nextShot) && last.r > SIZE_JUMP * before.r;
}

// 잰 반지름이 줄어 왔나(공이 카메라에서 멀어진다 · 투수 뒤 영상)
function recedes(balls) {
  const sized = balls.filter((b) => b.r > 0);
  return sized.length >= 2 && sized[0].r > sized[sized.length - 1].r;
}

// 멀어지는 공의 끝 걸음이 앞 걸음들보다 SPEED_JUMP 배 넘게 길어졌나 — 건너뛴 장이 있으면 한 장당으로 나눈다
export function spedUp(balls) {
  if (balls.length < SPEED_TAIL_N + 2 || !recedes(balls.slice(0, -1))) return false;
  const step = median(balls.slice(1).map((b, k) => b.t - balls[k].t));
  const perShot = balls.slice(1).map((b, k) => {
    const a = balls[k];
    return Math.hypot(b.x - a.x, b.y - a.y) / Math.max(1, Math.round((b.t - a.t) / step));
  });
  const last = perShot[perShot.length - 1];
  return last > SPEED_JUMP * median(perShot.slice(-1 - SPEED_TAIL_N, -1));
}

// 길에서 처음 벗어난 공부터 뗀다 — 잡힌 뒤 얼룩은 둘 셋이 서로 한 줄로 이어져 끝 공 하나씩 보면 안 걸린다
function cutOffPath(balls) {
  const bad = (head) => offTail(head) || grewTooBig(head) || spedUp(head);
  const k = balls.findIndex((b, i) => i >= MIN_BALLS && bad(balls.slice(0, i + 1)));
  return k > 0 ? balls.slice(0, k) : balls;
}

const speedPx = (a, b) => Math.hypot(b.x - a.x, b.y - a.y) / (b.t - a.t);

// 첫 공이 다음 두 걸음 중 느린 쪽보다 FIRST_SLOW 배도 안 빠르게 움직였으면 뗀다 — 손에 붙은 공은 손가락 · 손목까지
//  한 덩어리로 잡혀 가운데가 밀린다. 첫 공은 놓는 순간을 거꾸로 잇는 데 쓰여 한 점이 휨 범위를 크게 벌린다
//  (시험 영상 4K: 떠오름 범위 −33~71). 뗀 뒤 첫 공이 릴리스 창(FIRST_S) 밖이면 떼지 않는다 — 던진 공을 아예 놓친다
export function dropOffFirst(balls, tMain) {
  const outside = Number.isFinite(tMain) && balls[1].t > tMain + FIRST_S[1];
  if (balls.length <= MIN_BALLS || outside) return balls;
  const next = Math.min(speedPx(balls[1], balls[2]), speedPx(balls[2], balls[3]));
  return speedPx(balls[0], balls[1]) < FIRST_SLOW * next ? balls.slice(1) : balls;
}

// 공이 가려진 뒤 엉뚱한 얼룩으로 이어 간 끝을 뗀다 · 손에 붙어 밀린 첫 공을 뗀다 → { balls, path }(MIN_BALLS 보다 줄이지는 않는다)
//  · tailCut = 끝에서 엉뚱한 얼룩을 뗐다(공을 놓치고 다른 것으로 옮겨 갔다 — 끝 공이 홈 전일 수 있다)
function trimTail(out, { drop, tMain }) {
  const head = dropOffFirst(out.balls, tMain);
  let balls = cutOffPath(head);
  while (balls.length > MIN_BALLS && turnDeg(balls.slice(-3)) > TAIL_TURN_DEG) balls = balls.slice(0, -1);
  return balls === out.balls ? out : { balls, path: fitPath(balls, drop), tailCut: balls.length < head.length };
}

// 거의 곧게 갔나(화면 거리)
function straight({ balls }) {
  const step = (b, i) => (i ? Math.hypot(b.x - balls[i - 1].x, b.y - balls[i - 1].y) : 0);
  const walked = balls.reduce((sum, b, i) => sum + step(b, i), 0), last = balls[balls.length - 1];
  return Math.hypot(last.x - balls[0].x, last.y - balls[0].y) >= STRAIGHT * walked;
}

// shots = 프레임마다 { t(실제 초), blobs } (autoball.js ballWatch 가 넘긴다) → { balls, path, meet(손을 떠난 때 { t, p }) } | null
//  · 어지러운 영상이라고 공을 더 요구하지 않는다(타구의 extraBalls) — 멀어지는 공은 작아 덩어리가 많이 잡히지만, 첫 공이 손목 곁이어야 해서 엉뚱한 길은 빠진다
export function findThrow(shots, where) {
  const scene = { ...where, extra: 0 };
  let best = null;
  const outs = DROPS.flatMap((k) => {
    const fall = { ...scene, drop: scene.drop * k };
    return trails(shots, fall, 1, THROW_KMH, MIN_BALLS).map((out) => trimTail(out, fall));
  });
  for (const out of outs) {
    const meet = throwMeet(out, scene), found = meet && { ...out, meet };
    if (found && better(found, best)) best = found;
  }
  return best;
}

// 같은 그림이 두 장씩 든 영상(30fps 를 60fps 로 늘린 것)은 뒤의 것을 뺀다 — 공이 한 장 걸러 멈춰 보여 길이 안 이어진다
function dropCopies(shots) {
  const near = (b) => (a) => Math.hypot(a.x - b.x, a.y - b.y) < COPY_PX;
  const copied = (now, before) => now.length > 0 && now.length === before.length && now.every((b) => before.some(near(b)));
  return shots.filter((s, i) => !i || !copied(s.blobs, shots[i - 1].blobs)).map((s, k) => ({ ...s, blobs: s.blobs.map((b) => ({ ...b, k })) }));
}

// AI 가 본 공들로 던진 공 찾기 — 규칙 · 결과 모양은 findThrow 와 같다
export const findSeenThrow = (shots, where) => findThrow(dropCopies(shots), { ...where, maxMiss: SEEN_MISS, reachM: SEEN_REACH_M });

// 공 크기를 잰 공이면 rw(반지름 ÷ 영상 폭)를 붙인다 — 영상 크기가 달라도 같은 값(page-experiments.js 가 카메라 거리를 잰다)
const withSize = (mark, r, size) => (r > 0 ? { ...mark, rw: r / size.width } : mark);

// 찾은 공 → 손으로 찍던 칸 모양 { start, mid: [], end } (page-experiments.js marks) — t = 영상 시각(초) · x, y = 그 프레임에 보인 자리(0~1)
//  · sx, sy = 그 프레임이 흔들려 밀린 양(찾을 때 맞춘 것) — 계산은 뺀 자리로 한다(손으로 찍은 공과 같다)
//  · start = 손을 떠난 순간(거꾸로 이은 자리) · end = 마지막으로 보인 공(홈 · 미트에 닿는 무렵 — 아니면 코치가 고친다) · 사이 공은 그 사이 모두
//  · err = 공 덩어리 가운데라 손가락보다 작다 · auto = 저절로 찾은 공(다시 누르면 없어진다) · slow = 슬로모션 배수(실제 초 → 영상 시각)
//  · ref = 흔들림 기준 프레임 { t(영상 시각), image } — page-experiments.js 가 손으로 찍는 기준에 맞춘다
//  · rw = 공 크기(사이 공 · 끝 공, 잰 것만) — 카메라 거리를 잰다
export function throwMarks({ balls, meet, ref, tailCut = false }, { size, slow }) {
  const shift = (b) => ({ x: b.on.x - b.x, y: b.on.y - b.y });
  const mark = (t, p, s) => ({
    t: t * slow, x: (p.x + s.x) / size.width, y: (p.y + s.y) / size.height,
    sx: s.x / size.width, sy: s.y / size.height, snapped: true, err: SNAP_ERR_PX, auto: true,
  });
  const ball = (b) => withSize(mark(b.t, b, shift(b)), b.r, size), last = balls[balls.length - 1];
  const mid = balls.slice(0, -1).filter((b) => b.t > meet.t).map(ball);
  const end = { ...ball(last), tailCut };
  return { start: mark(meet.t, meet.p, shift(balls[0])), mid, end, ref: ref && { t: ref.t * slow, image: ref.image } };
}
