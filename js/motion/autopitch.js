// 동작 분석 — 투구 자동 측정(베타): 분석한 투수 뼈대와 공을 놓은 뒤 프레임들에서 던진 공을 스스로 찾아 구속을 낸다 (순수 함수)
//  · 공 찾기 · 흔들림 맞추기 · 크기 자(선 키)는 타구와 같다(autoball.js ballWatch · trails · staturePx). 이 파일은 「던진 공 길」 고르기와 숫자만
//  · 던진 공 = 투수 앞(디딤발 쪽)으로 곧게 날아가는 길 + 거꾸로 이으면 뼈대로 고른 릴리스 무렵 던지는 손을 지난다
//  · 구속 = 그 길의 놓는 순간 빠르기(구속계와 같은 뜻). 옆에서 찍은 영상만 — 앞 · 뒤 영상은 공이 화면에서 거의 안 움직인다
//  · 못 찾으면 숫자를 만들지 않는다(null)
import { LM } from './landmarks.js?v=13';
import { GRAVITY } from './experiments.js?v=11';
import { better, degOf, extraBalls, fitPath, trails } from './autoball.js?v=18';

const MS_TO_KMH = 3.6;
const NOMINAL_HEIGHT_M = 1.8;   // 키를 안 적었을 때 공 크기 · 빠르기 거르기에만 쓴다(숫자로는 보여 주지 않는다)

const PITCH_KMH = [50, 175];   // 던진 공 빠르기(어림 키로 본 것 — 넉넉히)
const PITCH_DEG = [-20, 15];   // 놓는 순간 위아래 각(아래로 던진다 · 커브는 조금 위로)
const RELEASE_S = [-0.15, 0.12];   // 공이 손을 떠난 때는 뼈대로 고른 릴리스에서 이만큼 안(실제 초)
const RELEASE_REACH_M = 0.25;  // 거꾸로 이은 길이 같은 순간의 손목에서 이 안을 지나야 한다(손목 ~ 공 · 뼈대 흔들림 — 실제 옆 영상 0.04~0.08m)
const MAX_BACK_S = 0.06;       // 손을 떠나 이만큼 안에 첫 공이 보여야 한다(30fps 두 장 — 팔 · 몸에 가린 것)
                               //  · 뒤에서 다른 선수가 던진 공이 우연히 투수 손 옆을 지난 길은 0.08초 · 0.38m 였다
const MIN_BALLS = 3;           // 공이 셋은 이어져야 믿는다(둘은 팔 · 글러브 얼룩도 우연히 맞는다)
const MIN_TRAVEL_M = 0.3;      // 첫 공 ~ 끝 공이 적어도 이만큼은 날아가야 한다(투수를 크게 찍으면 공이 0.5m 만에 화면을 벗어난다)

const LOOK_S = [-0.15, 0.35];  // 릴리스 앞뒤로 공을 찾을 구간(실제 초) — 손을 떠난 때(RELEASE_S)부터 화면을 빠져나갈 때까지
const MAX_LOOK_FPS = 240;      // 이보다 촘촘한 영상은 건너뛴다(한 걸음에 공이 제 크기만큼은 가야 움직인 것으로 보인다)
const IN_CELL = 0.4;           // 프레임 칸의 어디를 읽나(autoball.js lookFrames 와 같다)
const STREAK_OF_BALL = 0.3;    // 던진 공은 흰 줄로 번져 찍힌다 — 줄 두께가 공 지름의 이만큼까지 얇아도 공으로 본다(240fps 실제 영상 0.35)

// 영상 파일에서 from ~ to(실제 초)의 프레임들 → { times(영상 시각), at(실제 초) } · every = 몇 장에 하나
export function fileFrames(from, to, { fps, slow, every = 1 }) {
  const times = [], at = [];
  for (let i = Math.max(0, Math.ceil(from * slow * fps - 1e-6)); i <= Math.floor(to * slow * fps + 1e-6); i += every) {
    times.push((i + IN_CELL) / fps);
    at.push(i / fps / slow);
  }
  return { times, at };
}

// 던진 공은 빨라 화면에 몇 장만 남는다 → 뼈대 프레임 간격이 아니라 파일 프레임을 빠짐없이 본다
//  · tMain = 뼈대로 고른 릴리스(실제 초) · fps = 파일 초당 장 수 · look = 볼 구간(실제 초, 무브먼트는 홈까지) → autoball.js lookFrames 와 같은 꼴
export function pitchFrames(tMain, { fps, slow, duration, look = LOOK_S, maxFps = MAX_LOOK_FPS }) {
  const every = Math.max(1, Math.round(fps * slow / maxFps));
  const { times, at } = fileFrames(tMain + look[0], tMain + look[1], { fps, slow, every });
  const keep = times.map((t) => t < duration);
  return { times: times.filter((_, i) => keep[i]), at: at.filter((_, i) => keep[i]), stepS: every / (fps * slow), tMain };
}

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const toPx = (q, size) => ({ x: q.x * size.width, y: q.y * size.height });

// 릴리스 무렵 뼈대 프레임마다 두 손목 자리 → hands = [{ t(실제 초), x, y }] · at = 뼈대 프레임의 실제 초
//  · 던지는 손은 0.05초에 1m 넘게 움직인다 → 한 장면이 아니라 공이 손을 떠난 그 순간의 손목과 견준다(fromHand)
//  · 옆 영상에서는 뼈대가 왼 · 오른을 바꿔 붙이기도 하고 좌 · 우투를 잘못 고르기도 해서 던지는 손 · 앞 방향을 미리 정하지 않는다.
//    공 길이 어느 손목에서 나왔는지 · 어느 쪽으로 갔는지로 고른다
//  · depth = 앞 · 뒤에서 찍었다 → 옆으로 날아가는 공이 아니라 잴 수 없다(null)
export function pitcherScene({ frames, at, main, size, depth = false }) {
  const hands = depth ? [] : wristTrack({ frames, at, main, size });
  return hands.length ? { hands, forward: 0, thinOfBall: STREAK_OF_BALL } : null;
}

// 릴리스 무렵 두 손목 자리들 [{ t, w(손목 번호), x, y }] — 앞 · 뒤 영상의 무브먼트(automove.js)도 쓴다
export function wristTrack({ frames, at, main, size }) {
  if (!frames[main] || !at) return [];
  const near = (i) => Math.abs(at[i] - at[main]) <= Math.max(-RELEASE_S[0], RELEASE_S[1]) + MAX_BACK_S;
  return frames.flatMap(({ image }, i) => (image && near(i) ? [LM.L_WRIST, LM.R_WRIST] : [])
    .filter((w) => image[w]).map((w) => ({ t: at[i], w, ...toPx(image[w], size) })));
}

const ahead = (path) => Math.sign(path.dir.x) || 1;   // 공이 간 쪽 = 투수 앞

// 길을 거꾸로 이어 같은 순간의 손목을 지나는 때 → { t, p, balls: 0, gap(손목에서 비켜 간 px) } | null
//  · 손목 자리마다(뼈대 프레임 × 두 손) 길이 그 손목 옆을 지나는 때를 구해, 그때가 그 뼈대 프레임 시각과 맞는 것 가운데 가장 가까운 것
export function fromHand(out, scene) {
  const gapOf = (w) => fromWrist(out, w, scene);
  return scene.hands.map(gapOf).filter(Boolean).sort((a, b) => a.gap - b.gap)[0] || null;
}

function fromWrist({ path }, wrist, { hands, tMain, pxPerM }) {
  const p0 = path.at(path.t0), v = path.speed(path.t0);
  const back = ((p0.x - wrist.x) * path.dir.x + (p0.y - wrist.y) * path.dir.y) / v;   // 손에서 첫 공까지 걸린 시간
  if (back < 0 || back > MAX_BACK_S) return null;
  const t = path.t0 - back, p = path.at(t), gap = dist(p, wrist);
  if (Math.abs(t - wrist.t) > frameGap(hands, wrist.t) || t < tMain + RELEASE_S[0] || t > tMain + RELEASE_S[1]) return null;
  return gap > RELEASE_REACH_M * pxPerM ? null : { t, p, balls: 0, gap };
}

// 이 손목 자리가 맡는 시간 폭의 반(앞뒤 뼈대 프레임 가운데까지)
function frameGap(hands, t) {
  const times = [...new Set(hands.map((h) => h.t))].sort((a, b) => a - b), i = times.indexOf(t);
  const before = i > 0 ? t - times[i - 1] : Infinity, after = i < times.length - 1 ? times[i + 1] - t : Infinity;
  return Math.min(before, after) / 2 + 1e-6;
}

// 던진 공다운가: 빠르기 · 각 · 날아간 거리
function likePitch({ balls, path }, { pxPerM }) {
  const kmh = path.speed(path.t0) / pxPerM * MS_TO_KMH, deg = degOf(path, ahead(path));
  if (kmh < PITCH_KMH[0] || kmh > PITCH_KMH[1] || deg < PITCH_DEG[0] || deg > PITCH_DEG[1]) return false;
  return dist(balls[0], balls[balls.length - 1]) >= MIN_TRAVEL_M * pxPerM;
}

// shots = 프레임마다 { t(실제 초), blobs } (autoball.js ballWatch 가 넘긴다) → { balls, path, meet(손을 떠난 때 { t, p }) } | null
export function findPitch(shots, where) {
  const scene = { ...where, extra: extraBalls(shots) };
  let best = null;
  for (const out of trails(shots, scene, 1, PITCH_KMH, MIN_BALLS + scene.extra)) {
    if (!likePitch(out, scene)) continue;
    const meet = fromHand(out, scene), found = meet && { ...out, meet };
    if (found && better(found, best)) best = found;
  }
  return best;
}

// 크기 자가 틀렸을 수 있는 정도: 뼈대로 잰 키 + 공이 투수 몸보다 카메라 쪽 · 먼 쪽으로 비켜 날아간 몫(팔 쪽으로 30~50cm)
const SCALE_ERR = 0.07, DEPTH_ERR = 0.05;
const FEW_BALLS = 4, FEW_ERR = 0.04;   // 공이 셋뿐이면 빠르기 흔들림을 못 본다

// 찾은 공 → { kmh, low, high, deg, balls } (키를 모르면 kmh · low · high 는 null) · heightM = 투수 키(m)
//  · 놓는 순간 빠르기 — 중력으로 떨어진 만큼을 되돌린 곧은 줄의 빠르기(몇 장 사이 공기로 느려지는 것은 1% 안)
export function pitchNumbers({ balls, meet }, { staturePx: tall, heightM }) {
  const known = heightM > 0, path = fitPath(balls, GRAVITY * tall / (known ? heightM : NOMINAL_HEIGHT_M), false);
  const deg = degOf(path, ahead(path));
  if (!known) return { kmh: null, low: null, high: null, deg, balls: balls.length };
  const kmh = path.speed(meet.t) * heightM / tall * MS_TO_KMH;
  const err = SCALE_ERR + DEPTH_ERR + (balls.length < FEW_BALLS ? FEW_ERR : 0);
  return { kmh, low: kmh * (1 - err), high: kmh * (1 + err), deg, balls: balls.length };
}
