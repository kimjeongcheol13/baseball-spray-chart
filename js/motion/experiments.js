// 동작 분석 — 실험 측정(베타): 구속 · 공 회전수(투수) · 타구 발사각 · 속도(타자). 계산만 하는 순수 함수
//  · 사람이 영상을 한 프레임씩 넘기며 찍은 시각 · 자리로 계산한다(공을 자동으로 찾지 않는다)
//  · 시각은 영상 시각(초). 슬로모션이면 slow 배 느리게 찍힌 영상이라 실제 시간 = 영상 시간 / slow
//  · fps = 영상 파일의 초당 프레임. 실제 한 프레임 = 1 / (fps × slow) 초
//  · 화면은 page-experiments.js

// 투구 거리(투수판 앞 끝 → 홈플레이트 뒤 끝). 공은 투수판보다 앞에서 놓으니 날아간 거리는 이보다 짧다
export const PITCH_DISTANCE = { pro: 18.44, little: 14.02 };
export const RELEASE_AHEAD_M = 1.5;   // 공을 놓는 곳이 투수판보다 앞선 거리(보통 1.5m 안팎) — 기본 날아간 거리 = 투구 거리 − 이것
// 리그의 기본 날아간 거리(투구 거리 − 놓는 곳이 앞선 거리)
export const flightFor = (league) => Math.round((PITCH_DISTANCE[league] - RELEASE_AHEAD_M) * 100) / 100;
export const DEFAULT_FLIGHT_M = flightFor('pro');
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
  const frames = Math.round((t2 - t1) * fps + 1e-6);   // 저절로 채운 끝은 반 프레임에 걸린다 — 셈 오차로 오르내리지 않게 올린다
  if (frames < MIN_FRAMES) return null;
  return { frames, dt: frames / (fps * slow) };
}

// 사건(공을 놓음 · 미트에 닿음)은 두 프레임 사이 어딘가에서 일어난다 → 양 끝 ±1 프레임의 실제 시간 범위
const dtRange = (s, fps, slow) => [(s.frames - 1) / (fps * slow), (s.frames + 1) / (fps * slow)];

// 구속 두 칸 사이의 실제 시간 { dt, lo, hi }(초)
//  · 두 칸 다 손으로 찍음: 프레임 수로 센다(±1 프레임)
//  · 하나라도 저절로 채움: 끝 시각이 프레임 가운데가 아니라 시각 그대로 쓰고, 칸마다 제 틀림을 더한다
const tappedTimes = (s, fps, slow) => {
  const [lo, hi] = dtRange(s, fps, slow);
  return { dt: s.dt, lo, hi };
};
function autoTimes(a, b, slow) {
  const videoS = b.t - a.t, err = a.err + b.err;
  return { dt: videoS / slow, lo: (videoS - err) / slow, hi: (videoS + err) / slow };
}

// 자동 칸과 손 칸이 섞였으면 시각 기준을 맞춘다. 칸 = { t, err(손으로 찍은 칸은 null) }
//  · 자동 칸은 사건이 일어난 시각, 손 칸은 사건 뒤 「첫 프레임」의 가운데라 평균 한 프레임 늦다 → 손 칸을 한 프레임 앞당긴다
//  · 둘 다 손이면 늦은 만큼이 서로 지워진다 → 그대로 둔다
//  · 안 맞추면 끝만 손으로 찍었을 때 30fps 구속이 평균 5.5 km/h 낮다(docs/SPEED_BENCH.md 「사람이 끝 프레임을 직접 고른 경우」)
const TAP_LATE_FRAMES = 1, TAP_ERR_FRAMES = 0.5;   // 손 칸이 사건보다 늦은 만큼 · 그 앞뒤 틀림
const isTapped = (mark) => mark.err === null;
const eventOf = (tap, fps) => ({ t: tap.t - TAP_LATE_FRAMES / fps, err: TAP_ERR_FRAMES / fps });
function sameClock(a, b, fps) {
  if (isTapped(a) === isTapped(b)) return [a, b];
  return [a, b].map((m) => (isTapped(m) ? eventOf(m, fps) : m));
}

// 저절로 찾은 놓는 순간 · 끝 공(automove.js throwMarks) → 구속 두 칸 { a, b } = { t, auto, err(pitchSpeed err1 · err2) } — t · err 는 영상 시각이라 나중에 「촬영 속도」를 바꿔도 맞다
//  · stepS = 공을 본 간격(실제 초). 240fps 파일도 1/30초마다만 본다(automove.js MAX_FPS) → 두 칸의 틀림은 파일 프레임이 아니라 이 간격의 반
//  · 끝: 미트에 닿은 순간은 마지막으로 본 공과 그다음 볼 차례 사이라 평균 반 칸 뒤다. 프레임 가운데로 맞추면 이미 반 프레임이 들어가니 모자란 만큼만 더한다(30fps 는 0)
//    (합성 영상 · 가림 없음: 프레임 가운데로 맞추면 60fps 이상은 끝이 7~14ms 일러 구속이 4~5 km/h 빨랐다 — docs/SPEED_BENCH.md)
//  · 놓는 순간은 찾을 때 이미 반 칸을 되돌렸다(automove.js BACK_STEPS) → 더 옮기지 않고 프레임 가운데에 맞추기만 한다
export function autoSpeedMarks({ start, end }, { fps, slow, stepS }) {
  const err = stepS * slow / 2, center = (t) => (Math.floor(t * fps + 1e-6) + 0.5) / fps;
  return { a: { t: center(start.t), auto: true, err }, b: { t: center(end.t) + err - 0.5 / fps, auto: true, err } };
}

// 구속: 공을 놓은 시각 t1 → 미트에 닿은 시각 t2, 날아간 거리 distance(m) → km/h
//  · 날아간 동안의 평균 속도라 구속계(놓는 순간의 최고 속도)보다 약 5% 낮다 → 화면에는 releaseSpeed 로 바꿔 보여 준다
//  · err1 · err2 = 저절로 채운 칸의 틀림(영상 시각 초 — autoSpeedMarks). 손으로 찍은 칸은 넣지 않는다(null)
export function pitchSpeed({ t1, t2, fps, slow, distance, err1 = null, err2 = null }) {
  const [a, b] = sameClock({ t: t1, err: err1 }, { t: t2, err: err2 }, fps), s = span(a.t, b.t, fps, slow);
  if (!s || !(distance > 0)) return null;
  const { dt, lo, hi } = isTapped(a) ? tappedTimes(s, fps, slow) : autoTimes(a, b, slow);   // 맞춘 뒤엔 둘 다 손이거나 둘 다 아니다
  if (!(lo > 0)) return null;   // 틀림이 비행 시간보다 크다 — 두 순간이 너무 가깝다
  const kmh = (sec) => distance / sec * MS_TO_KMH, value = kmh(dt);
  return { kmh: round(value), low: round(kmh(hi)), high: round(kmh(lo)), frames: s.frames, sane: inRange(value, SANE.pitchKmh) };
}

// 놓는 순간부터 미트까지 잰 구속(AI 가 본 공 · 사람이 고른 두 프레임): 날아간 평균 → 놓는 순간 속도(구속계 값)
//  · avgKmh · avgLow · avgHigh = 바꾸기 전 평균과 범위(너무 빠른지 볼 때 · 무브먼트에 빌려줄 때 쓴다)
//  · 미트가 홈플레이트 뒤 얼마나 떨어져 있나 · 투수가 얼마나 앞에서 놓나는 사람마다 달라(±0.7m = 4%) · 놓는 순간을 한 프레임 틀리기도 한다 → 범위에 그만큼 더 넣는다
const REACH_ERR = 0.06;
export function releaseSpeed(r) {
  if (!r) return null;
  const at = (kmh, k = 1) => Math.round(kmh * k / AVG_OF_RELEASE), kmh = at(r.kmh);
  return { ...r, kmh, low: at(r.low, 1 - REACH_ERR), high: at(r.high, 1 + REACH_ERR), avgKmh: r.kmh, avgLow: r.low, avgHigh: r.high, sane: r.sane && inRange(kmh, SANE.pitchKmh) };
}

// 슬로 배속 거꾸로 재기: 구속을 이미 알 때(중계 자막 · 구속계) → 이 영상이 실제로 몇 배 느린지 { slow, low, high } (소수 첫째 자리)
//  · speed = 지금 「촬영 속도」(slow)로 잰 releaseSpeed 결과(아는 구속과 같은 놓는 순간 값). 배속이 맞으면 잰 구속 = 아는 구속 → 실제 배속 = slow × 아는 구속 / 잰 구속
//  · 범위는 speed 의 low · high 에서 온다. 리플레이 도중 배속이 바뀌면(빨라졌다 느려짐) 맞지 않는다
export function slowFromKnown(speed, slow, knownKmh) {
  if (!speed || !(slow > 0) || !(knownKmh > 0)) return null;
  const at = (kmh) => Math.round(slow * knownKmh / kmh * 10) / 10;
  return { slow: at(speed.kmh), low: at(speed.high), high: at(speed.low) };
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
//  · 공은 공기 저항으로 고르게 느려지며 온다고 본다(평균 속도 = 놓는 순간의 AVG_OF_RELEASE 배) — 시각 → 홈 앞 거리
//  · 첫 공 = 공을 놓은 순간(홈에서 flightM 앞), 마지막 공 = 홈에 닿은 순간. 그 사이 공은 시각으로 거리를 나눈다
//    구속을 넣으면 홈 도착부터 거꾸로 세어 첫 공이 놓는 순간이 아니어도 된다(흰 공이 흰 유니폼에 가려 안 보일 때)
//  · 시각이 틀어진 영상(카톡 · SNS · 화면 녹화)은 고치지 않는다: 시각 없이 공 모양으로 맞춰 보면(합성 시험) 놓는 순간 공을 3px 잘못 찍은 것과
//    구별이 안 되고, 틀린 휨을 좁은 범위로 내놓았다. 시각대로 맞춘 길에서 공이 흩어지면 offPath 로 알린다
//  · 휨 = 회전으로 휜 양: 놓는 순간의 방향 · 빠르기로 곧게 날아갔을 때보다 홈에서 얼마나 비켜 갔는지에서 공기 저항 몫을 뺀 것
//    (놓는 순간부터 홈까지 — Statcast · Savant · TrackMan 방식). 떠오름 = 세로 휨에서 중력을 뺀 것
export const PLATE_WIDTH_M = 0.432;
export const GRAVITY = 9.81;
const MAX_ROLL_DEG = 30;   // 폰이 이보다 기울었다면 홈플레이트 끝을 잘못 찍은 것
const MIN_BALLS = 3;   // 휜 정도(가속도)를 알려면 공이 셋 이상 있어야 한다
const AVG_OF_RELEASE = 0.95;  // 날아간 동안 평균 속도 ÷ 놓는 순간 속도(구속계 값) — 공기 저항으로 홈까지 8% 안팎 느려진다(Statcast 95.4mph → 평균 0.946)
const DRAG_R = 1 - AVG_OF_RELEASE;   // 고르게 느려지는 공: 날아간 거리 = 놓는 속도 × T × (τ − DRAG_R·τ²), τ = 지난 시간 ÷ 비행 시간
const KMH_ERR = 3;            // 넣은 구속이 틀렸을 수 있는 정도(km/h) — 범위에 넣는다
const START_SLACK = 0.1;      // 구속으로 센 첫 공 자리가 놓는 곳보다 날아간 거리의 이만큼 넘게 멀면 구속 · 거리가 틀렸다
const quadAt = (c, u) => c[0] + c[1] * u + c[2] * u * u;
const TAP_ERR = 0.003; // 공 자리 흔들림(영상 폭 비율) — 공에 err(px) 가 없을 때(테스트 · 직접 부를 때)
export const SNAP_ERR_PX = 1;   // 공 덩어리 가운데로 맞춘 자리의 흔들림(영상 px)
const OFF_PATH_PX = 1;          // 공(넷 이상)이 맞춘 길에서 흩어진 정도가 이만큼(영상 px)을 넘으면 잘못 찍은 공이 있다고 본다
const SCATTER_K = 3;            // 공들이 길에서 흩어진 정도(px)의 몇 배를 놓는 순간 공 자리 흔들림으로 보나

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

// 화면 비율 점 → 홈 기준 실제 자리(m): 가로 x(화면 오른쪽 +) · 세로 y(위 +). 크기(m/px)는 카메라 ~ 그 자리 거리에 비례한다
//  · 기준(geo.mPerPx)은 폭을 아는 것이 있는 자리(홈 앞 refAhead m)의 m/px. 포수 뒤(dir +1)는 홈플레이트(0 m),
//    투수 뒤(dir −1, 중계 중견수 화면)는 투수판 — 카메라 ~ 홈 앞 a m 거리 = 카메라 거리 + dir × a
const camTo = (a, { cameraM, dir = 1 }) => cameraM + dir * a;
const pxScale = (ahead, geo) => geo.mPerPx * camTo(ahead, geo) / camTo(geo.refAhead || 0, geo);

function toWorld(ball, ahead, geo) {
  const s = pxScale(ahead, geo);
  return { x: (ball.x - 0.5) * geo.size.width * s, y: -(ball.y - 0.5) * geo.size.height * s };
}

// 홈플레이트 앞 모서리는 땅과 나란하다 → 화면에서 기운 만큼 폰이 기울었다. 공 자리를 화면 가운데를 축으로 그만큼 되돌린다
//  · 기울기가 MAX_ROLL_DEG 를 넘으면 홈플레이트 끝을 잘못 찍었다고 본다(sane = false)
function rollOf({ p, q }, { width, height }) {
  const a = Math.atan2((q.y - p.y) * height, (q.x - p.x) * width);
  if (a > Math.PI / 2) return a - Math.PI;   // 어느 끝을 먼저 찍어도 같은 기울기
  return a <= -Math.PI / 2 ? a + Math.PI : a;
}

function leveler(roll, { width, height }) {
  const c = Math.cos(roll), s = Math.sin(roll);
  return (b) => {
    const dx = (b.x - 0.5) * width, dy = (b.y - 0.5) * height;
    return { ...b, x: 0.5 + (c * dx + s * dy) / width, y: 0.5 + (c * dy - s * dx) / height };
  };
}

// 맞춘 이차식에서 공마다 몇 px(그 공 자리의 영상 px) 벗어났나. 공이 셋이면 길이 공을 다 지나 늘 0
function offsPx(us, pts, aheads, fx, fy, geo) {
  return pts.map((p, i) => {
    const offM = Math.hypot(p.x - quadAt(fx, us[i]), p.y - quadAt(fy, us[i]));
    return offM / pxScale(aheads[i], geo);
  });
}

// 공들이 길에서 흩어진 정도(px) — 이차식 세 칸을 맞추고 남은 자유도로 나눈다. 공이 셋이면 잴 수 없어 0
const scatterPx = (offs) => (offs.length > 3 ? Math.sqrt(offs.reduce((s, d) => s + d * d, 0) / (offs.length - 3)) : 0);

// 비행 시간의 u(0 = 놓는 순간 ~ 1 = 홈 도착)만큼 지났을 때 홈 앞 거리(m) — 끝으로 갈수록 느려져 시간보다 덜 온다
const aheadOf = (u, flightM) => flightM * (1 - (u - DRAG_R * u * u) / AVG_OF_RELEASE);

// u = 지난 시간 ÷ 비행 시간. 그 시각의 홈 앞 거리로 실제 자리를 구해 가로 · 세로를 u 의 이차식으로 맞춘다
//  · 이차 항 = ½ · 가속도 · 비행 시간² = 그 방향 휨(m, 공기 저항 몫 포함). 떠오름만 중력 처짐(½ g T²)을 더하느라 비행 시간이 든다
function fitAlong(list, us, { geo, flightM }) {
  const aheads = us.map((u) => aheadOf(u, flightM)), pts = list.map((b, i) => toWorld(b, aheads[i], geo));
  const fx = fitQuadratic(us, pts.map((p) => p.x)), fy = fitQuadratic(us, pts.map((p) => p.y));
  if (!fx || !fy) return null;
  return { fx, fy, us, offs: offsPx(us, pts, aheads, fx, fy, geo) };
}

// 구속(구속계 값)으로 센 비행 시간(초)
const kmhFlightS = (flightM, kmh) => flightM / (kmh / MS_TO_KMH * AVG_OF_RELEASE);

// 비행 시간(초): 구속을 넣었으면 그걸로, 아니면 놓는 순간 ~ 홈 도착 시각으로
function flightTime(list, { flightM, slow, kmh }) {
  if (kmh > 0) return kmhFlightS(flightM, kmh);
  return (list[list.length - 1].t - list[0].t) / slow;
}

// 시각으로 u: 홈 도착에서 거꾸로 센다 — 구속을 넣었으면 첫 공이 놓는 순간이 아니어도 된다(공이 투수 몸에 가려 안 보일 때)
function timedAlong(list, flightS, slow) {
  const end = list[list.length - 1].t;
  return list.map((b) => 1 - (end - b.t) / slow / flightS);
}

// 회전으로 휜 양(m) = 맞춘 이차 항 − 공기 저항 몫. 공기 저항(½·감속·T² = 날아간 거리 × DRAG_R ÷ AVG)은 놓는 순간 날아가는 방향으로
// 민다고 본다(Savant 휨과 같은 정의 — MLB 투구 5개에서 0.7cm 안) → 그 방향의 가로 · 세로 몫 = DRAG_R × 일차 항(놓는 순간 속도 × T)
//  · 카메라가 투구 길을 비스듬히 봐도(폰을 숙이거나 옆으로 돌림) 새어 든 깊이 몫이 이차 · 일차 항에 같은 비율로 들어가 함께 지워진다
//    (먼 카메라 — 중계 중견수 화면 — 에서도: 고른 빠르기로 계산하던 때는 여기서 기운 만큼 새어 들었다)
const spinOnly = (c) => c[2] + DRAG_R * c[1];

// list = 시각 순서 공(끝 = 홈 도착) → 반올림 전 { hb, ivb(회전만), drop(중력 처짐 − 회전 떠오름, cm), flightS, offs, startAlong } | null
//  · drop 도 회전만 휨으로 센다 — 맞춘 이차 항 그대로면 카메라 기울기 · 공기 저항 몫이 섞인다
function fitPitch(list, opts) {
  if (!list.every((b, i) => i === 0 || b.t > list[i - 1].t)) return null;   // 같은 프레임 둘 · 순서가 바뀐 공
  const flightS = flightTime(list, opts);
  if (!(flightS > 0)) return null;
  const fit = fitAlong(list, timedAlong(list, flightS, opts.slow), opts);
  if (!fit) return null;
  const cm = (m) => m * 100;
  const ivb = cm(spinOnly(fit.fy) + GRAVITY / 2 * flightS * flightS);
  return { hb: cm(spinOnly(fit.fx)), ivb, drop: -cm(spinOnly(fit.fy)), flightS, offs: fit.offs, startAlong: fit.us[0] };
}

// 놓는 순간 공 자리가 얼마나 틀렸을 수 있나(화면 비율 ex, ey): 그 공의 err(px)와 공들이 길에서 흩어진 정도 × SCATTER_K 중 큰 것
//  · 놓는 순간 공은 맞춘 길이 끌려가 따라가므로(가장 멀리 혼자 있다) 자기 벗어남이 작게 보인다 → 다른 공들의 흩어짐으로 잰다
function startErr(list, offs, size, far = 0) {
  const own = list[far].err ?? TAP_ERR * size.width;
  const px = Math.max(own, SCATTER_K * scatterPx(offs));
  return { ex: px / size.width, ey: px / size.height };
}

// 찍은 것이 조금 틀렸을 때를 다시 계산해 볼 목록: 놓는 · 도착 프레임 ±1, 놓는 순간 공 자리 ±(ex, ey)
//  · 놓는 순간의 공이 가장 멀어(카메라 거리의 4~5배) 같은 흔들림도 가장 크게 커진다 — 사이 공은 흔들어 보지 않는다
//  · far = 카메라에서 가장 먼 공의 자리(포수 뒤 = 0 놓는 순간 · 투수 뒤 = 마지막 홈 도착) — 그 공의 흔들림을 넣는다
function wobbles(list, fps, { ex, ey }, far = 0) {
  const last = list.length - 1, frame = 1 / fps;
  const nudge = (i, key, d) => list.map((b, k) => (k === i ? { ...b, [key]: b[key] + d } : b));
  return [
    nudge(0, 't', -frame), nudge(0, 't', frame), nudge(last, 't', -frame), nudge(last, 't', frame),
    nudge(far, 'x', -ex), nudge(far, 'x', ex), nudge(far, 'y', -ey), nudge(far, 'y', ey),
  ];
}

// 비행 시간을 셀 구속(구속계 값) { kmh, tries(틀렸을 때 다시 계산해 볼 값들) }
//  · 넣은 구속이 먼저다(±KMH_ERR). 없으면 구속 칸에서 잰 평균 구속 measured { kmh, low, high } 를 구속계 값으로 바꾼다(범위의 두 끝)
function speedFor(kmh, measured) {
  if (kmh > 0) return { kmh, tries: [kmh - KMH_ERR, kmh + KMH_ERR] };
  if (!measured) return { kmh: 0, tries: [] };
  const [mid, ...ends] = [measured.kmh, measured.low, measured.high].map((avg) => avg / AVG_OF_RELEASE);
  return { kmh: mid, tries: ends };
}

// 넣은 숫자가 틀렸을 때: 구속(speedFor 의 tries) · 카메라 거리 ±cameraErrM(투수판으로 쟀으면 찍은 자리 흔들림만큼)
function inputWobbles(opts, kmhTries, cameraErrM) {
  const kmh = kmhTries.map((v) => ({ ...opts, kmh: v }));
  const camera = (d) => ({ ...opts, geo: { ...opts.geo, cameraM: opts.geo.cameraM + d } });
  return cameraErrM > 0 ? [...kmh, camera(-cameraErrM), camera(cameraErrM)] : kmh;
}

// 값과 흔든 값들 → { cm, low, high }
function spread(base, tries, key) {
  const vals = [base, ...tries].map((r) => r[key]);
  return { cm: round(base[key]), low: round(Math.min(...vals)), high: round(Math.max(...vals)) };
}

// 보여 줘도 되는 값인가: 폰 기울기 · 휨 · 평균 구속이 실제로 날 수 있는 범위, 구속을 넣었으면 첫 공이 놓는 곳보다 멀지 않다
function saneMove({ roll, hb, ivb, avgKmh, startAlong }) {
  if (Math.abs(roll * DEG) > MAX_ROLL_DEG || startAlong < -START_SLACK) return false;
  return inRange(hb.cm, SANE.breakCm) && inRange(ivb.cm, SANE.breakCm) && inRange(avgKmh, SANE.pitchKmh);
}

// ── 카메라 자리: 포수 뒤 · 투수 뒤(중계 중견수 화면) ──
// 중계 중견수 화면은 홈플레이트가 포수 · 타자에 가려 안 보인다(정우주 중계 3개, 2026-12-03). 투수판은 투수 바로 아래 크게 보인다
//  · 투수 뒤: 투수판 폭으로 투수판 자리의 크기를 알고, 화면 기울기도 투수판(땅과 나란함)으로 맞춘다
//  · 카메라가 포수 쪽을 보므로 좌우를 뒤집어 포수 뒤 화면과 같은 방향(화면 오른쪽 +)으로 맞춘다 — 팔 쪽 · 글러브 쪽 글(armSide)이 그대로 맞는다
//  · 카메라 ~ 홈 거리는 구장마다 달라 모른다 → 비워 두면 BROADCAST_CAMERA_M ± BROADCAST_CAMERA_ERR_M 로 보고 범위에 넣는다
//    카메라가 멀어 이 거리는 휨을 조금만 바꾼다(100 ~ 170m 사이면 홈 쪽 크기가 ±5% 안)
export const BROADCAST_CAMERA_M = 135, BROADCAST_CAMERA_ERR_M = 35;

// 투수 뒤에서 폰으로 찍을 때: 폰이 투수판 뒤 몇 걸음에 있었나 → 카메라 ~ 홈 거리 { m, errM } | null(안 적음)
//  · 투수판이 가까우면(2~5m) 1m 틀려도 휨이 1m 넘게 바뀐다 → 10걸음(7m 남짓) 넘게 떨어져 찍으라고 안내한다(page-experiments.js)
const STEP_M = 0.75, STEP_ERR_M = 0.1;   // 어른 한 걸음과 그 틀림(걸음마다 쌓인다)
export function cameraFromSteps(steps, league) {
  if (!(steps > 0) || !PITCH_DISTANCE[league]) return null;
  return { m: PITCH_DISTANCE[league] - PLATE_DEPTH_M + steps * STEP_M, errM: steps * STEP_ERR_M };
}

// 투수 뒤 중계 화면인데 카메라 거리가 비었으면 중계 기본값과 그 흔들림
//  · broadcast = false(투수 뒤에 둔 폰 — 사람이 고른다)면 기본값이 없다: 거리를 모르면 못 잰다(투수판 2~10m 뒤라 135m 로 보면 휨이 엉뚱하다)
function cameraFor(view, cameraM, cameraErrM, broadcast) {
  if (view === 'center' && broadcast && !(cameraM > 0)) return { cameraM: BROADCAST_CAMERA_M, cameraErrM: BROADCAST_CAMERA_ERR_M };
  return { cameraM, cameraErrM };
}

// 크기 · 기울기 기준 → { ref(두 끝), geo, cameraErrM } | null(기준을 안 찍음 · 거리가 말이 안 됨)
//  · view = 'catcher'(포수 뒤, 홈플레이트) | 'center'(투수 뒤, 투수판) · league = 'pro' | 'little'(투수판 폭 · 거리)
export function moveGeo({ view = 'catcher', plate = null, rubber = null, league = 'pro', cameraM, cameraErrM = 0, size, broadcast = true }) {
  const cam = cameraFor(view, cameraM, cameraErrM, broadcast);
  if (view !== 'center') {
    const px = platePixels(plate, size);
    if (!px || !(cam.cameraM > 0)) return null;
    return { ref: plate, cameraErrM: cam.cameraErrM, geo: { mPerPx: PLATE_WIDTH_M / px, cameraM: cam.cameraM, size, dir: 1, refAhead: 0 } };
  }
  const px = platePixels(rubber, size), refAhead = PITCH_DISTANCE[league] - PLATE_DEPTH_M;
  if (!px || !RUBBER_WIDTH_M[league] || !(cam.cameraM - cam.cameraErrM > refAhead)) return null;   // 카메라는 투수판보다 뒤에 있다
  return { ref: rubber, cameraErrM: cam.cameraErrM, geo: { mPerPx: RUBBER_WIDTH_M[league] / px, cameraM: cam.cameraM, size, dir: -1, refAhead } };
}

const mirrorX = (b) => ({ ...b, x: 1 - b.x });

// balls = [{ t, x, y }](영상 시각 순서와 상관없이) · plate = { p, q } 홈플레이트 양 끝 · cameraM = 카메라 ~ 홈 거리 · flightM = 놓는 곳 ~ 홈 거리
//  · view = 'center'(중계 중견수 화면)면 plate 대신 rubber = { p, q } 투수판 양 끝 · league 로 크기를 잡는다(moveGeo) — 카메라 거리는 비워도 된다
//  · kmh = 구속(구속계, 없으면 0) — 넣으면 첫 공이 놓는 순간이 아니어도 된다(처음 보인 공부터 찍는다)
//  · measured = 같은 공을 구속 칸에서 잰 평균 구속 { kmh, low, high } | null — kmh 가 없을 때 비행 시간 = flightM ÷ 평균 구속(docs/MOVE_BENCH.md 「가」)
//  · cameraErrM = 카메라 거리가 틀렸을 수 있는 정도(m, 투수판으로 쟀을 때 — cameraFromRubber 의 범위) — 범위에 넣는다
//  → { hb(화면 오른쪽 +), ivb(떠오름, 위 +): 각 { cm, low, high } · dropCm(떨어진 양 = 중력 처짐 − 회전 떠오름, 아래 +) · avgKmh · flightS · balls
//      · ballsKmh(구속과 상관없이 첫 공 ~ 끝 공 시각으로 센 평균 — 끝 공이 일찍 끊겼는지 본다) · offPath(한 공이 다른 공들의 길에서 벗어남 — 잘못 찍은 공 · 시각이 틀어진 영상) · sane } | null
export function movement({ balls, plate, rubber = null, view = 'catcher', league = 'pro', cameraM, flightM, size, fps, slow, kmh = 0, measured = null, cameraErrM = 0, broadcast = true }) {
  const g = moveGeo({ view, plate, rubber, league, cameraM, cameraErrM, size, broadcast });
  if (balls.length < MIN_BALLS || !g || !(flightM > 0) || !(fps > 0) || !(slow > 0)) return null;
  const roll = rollOf(g.ref, size), level = balls.map(leveler(roll, size));
  const list = (view === 'center' ? level.map(mirrorX) : level).sort((a, b) => a.t - b.t);
  const speed = speedFor(kmh, measured), opts = { geo: g.geo, flightM, slow, kmh: speed.kmh };
  const base = fitPitch(list, opts);
  if (!base) return null;
  const far = view === 'center' ? list.length - 1 : 0;
  const moved = wobbles(list, fps, startErr(list, base.offs, size, far), far).map((l) => fitPitch(l, opts));
  const tries = moved.concat(inputWobbles(opts, speed.tries, g.cameraErrM).map((o) => fitPitch(list, o))).filter(Boolean);
  const hb = spread(base, tries, 'hb'), ivb = spread(base, tries, 'ivb');
  const avgOver = (sec) => round(flightM / sec * MS_TO_KMH), avgKmh = avgOver(base.flightS);
  const ballsKmh = avgOver(flightTime(list, { flightM, slow, kmh: 0 }));
  const sane = saneMove({ roll, hb, ivb, avgKmh, startAlong: base.startAlong });
  const offPath = scatterPx(base.offs) > OFF_PATH_PX;
  return { hb, ivb, dropCm: round(base.drop), avgKmh, ballsKmh, flightS: base.flightS, balls: list.length, offPath, sane };
}

// 가로 휨(화면 오른쪽 +) → 투수 팔 쪽 + 로 바꾼다. 포수 뒤에서 보면 우투수의 팔 쪽은 화면 왼쪽
//  → { side: 'arm' | 'glove' | null(범위가 0을 넘나들어 방향을 못 정함), cm, low, high }(팔 쪽 +)
export function armSide(hb, hand) {
  const flip = hand === 'R' ? -1 : 1;
  const [low, high] = [hb.low * flip, hb.high * flip].sort((a, b) => a - b), cm = hb.cm * flip;
  const side = low > 0 ? 'arm' : high < 0 ? 'glove' : null;
  return { side, cm, low, high };
}

// ── 공 자리 맞추기 ─────────────────────────────────────────────
// 손가락으로 누른 자리는 영상 px 로 몇 px 씩 틀린다(놓는 순간 공은 지름 5px 안팎) → 누른 곳 둘레에서 공 덩어리를 찾아 가운데로 옮긴다
//  · 공 후보 = 바로 둘레(가로세로 4×maxR 칸 평균)보다 확 밝고, 이 차례에 공이 보일 크기이고, 둥근 덩어리
//    (투수 몸 · 유니폼 앞이어도 둘레와 견주니 찾는다. 선 · 홈플레이트 가장자리는 길쭉해서, 큰 판은 크기로 빠진다)
//  · 후보 점수 = 둘레보다 밝은 정도 ÷ (1 + (누른 곳에서 거리 / 잘라 온 폭의 1/6)²)
//    누른 쪽을 믿되(멀리 있는 더 밝은 단추는 안 고른다), 손가락이 빗나가 누른 곳 바로 옆 희미한 얼룩(몸 모서리)보다 또렷한 공을 고른다
export const BALL_RADIUS_M = 0.0365;
const MIN_CONTRAST = 25;   // 둘레 평균보다 이만큼(밝기 0~255) 이상 밝아야 공 후보
const SPREAD_K = 4;        // 둘레와의 차이가 흔들리는 정도(가운데값)의 몇 배를 넘어야 하나
const MAX_LONG = 3;        // 긴 쪽 / 짧은 쪽 폭이 이보다 크면 공이 아니다(많이 번진 공은 못 찾고 빨간 점이 된다)
const TAP_REACH_DIV = 6;   // 누른 곳 믿음이 반이 되는 거리 = 잘라 온 폭 ÷ 이것
const MIN_CELLS = 3;       // 한두 칸짜리 반짝임은 공이 아니다
const SIZE_RANGE = [0.4, 2];   // 계산한 공 반지름의 이 배수 안만 공(문턱 밑 가장자리가 빠져 작게 · 번져 크게 보인다)

// 홈플레이트 두 끝 사이 화면 길이(영상 px)
export const platePixels = (plate, size) => (plate ? length(delta(plate.p, plate.q, size)) : 0);

// ── 투수판으로 카메라 거리(줄자 대신) ──
// 폭을 아는 둘이 멀수록 작게 보인다: (투수판 px ÷ 폭) ÷ (홈 px ÷ 폭) = 카메라 거리 ÷ (카메라 거리 + 홈 앞 모서리 ~ 투수판)
export const RUBBER_WIDTH_M = { pro: 0.61, little: 0.457 };   // 투수판 앞 모서리 폭(정식 24인치 · 리틀 18인치)
const PLATE_DEPTH_M = 0.432;   // 홈플레이트 뒤 꼭짓점 ~ 앞 모서리(17인치) — 투구 거리는 뒤 꼭짓점까지 잰다
const MIN_RUBBER_PX = 8;       // 먼 쪽(포수 뒤 = 투수판 · 투수 뒤 = 홈플레이트)이 이보다 작게 보이면 한 px 틀림이 거리를 12% 넘게 바꾼다 — 계산하지 않는다
const MAX_CAMERA_ERR = 0.3;    // 찍은 자리 흔들림으로 거리가 이 비율 넘게 흔들리면(투수판이 화면에서 너무 작다) 계산하지 않는다

// 투수판이 rubberPx 로 보일 때 카메라 ~ 홈 거리(m) | null(먼 쪽이 가까운 쪽보다 크게 보임 — 잘못 찍음)
//  · 크기 비율 k = 가까운 것까지 거리 ÷ 먼 것까지 거리. 포수 뒤: 홈이 가깝다 → 홈까지 = k·gap/(1−k)
//  · 투수 뒤(center): 투수판이 가깝다 → 투수판까지 k·gap/(1−k), 홈까지는 거기에 gap 을 더한 gap/(1−k)
function cameraAt(rubberPx, platePx, league, view = 'catcher') {
  const rubber = rubberPx / RUBBER_WIDTH_M[league], plate = platePx / PLATE_WIDTH_M, gap = PITCH_DISTANCE[league] - PLATE_DEPTH_M;
  const k = view === 'center' ? plate / rubber : rubber / plate;
  if (!(k > 0 && k < 1)) return null;
  return view === 'center' ? gap / (1 - k) : k * gap / (1 - k);
}

// plate · rubber = { p, q } 두 끝(화면 비율) · league = 'pro' | 'little' · tapPx = 먼 쪽 끝을 찍은 자리가 틀렸을 수 있는 정도(영상 px)
//  · view = 'catcher'(포수 뒤, 먼 쪽 = 투수판) | 'center'(투수 뒤, 먼 쪽 = 홈플레이트 — 포수에 안 가렸을 때만 찍을 수 있다)
//  → { m, low, high }(카메라 ~ 홈플레이트 거리 m, 0.1 단위 — 투수판 길이 ±tapPx 일 때) | null
//  · 투수판은 화면에서 작아(폰 화면 8px 안팎) 한 끝이 틀리면 거리가 그대로 따라 틀린다 → 범위를 함께 넘겨 무브먼트 범위에 넣는다
export function cameraFromRubber({ plate, rubber, league, size, tapPx = 1, view = 'catcher' }) {
  const platePx = platePixels(plate, size), rubberPx = platePixels(rubber, size), center = view === 'center';
  if (!platePx || !rubberPx || !RUBBER_WIDTH_M[league] || (center ? platePx : rubberPx) < MIN_RUBBER_PX) return null;
  const at = (d) => (center ? cameraAt(rubberPx, platePx + d, league, view) : cameraAt(rubberPx + d, platePx, league));
  const [m, low, high] = [0, -tapPx, tapPx].map(at);
  if (m === null || low === null || high === null || (high - low) / 2 > MAX_CAMERA_ERR * m) return null;
  return { m: tenth(m), low: tenth(low), high: tenth(high) };
}

// ── 공 크기로 카메라 거리(줄자 · 걸음 수 · 홈플레이트 없이) ──
// 공은 크기를 안다: 카메라에서 z 만큼 떨어진 공의 반지름은 1/z 에 비례한다
//  · 투수 뒤: z = 카메라 ~ 홈 − 홈 앞 거리 → 1/r 은 홈 앞 거리의 곧은 줄이고, 그 줄이 0 이 되는 홈 앞 거리가 카메라 ~ 홈 거리
//  · 포수 뒤: z = 거리 + 홈 앞 → 0 이 되는 곳이 홈 뒤로 그 거리
//  · 실제 영상(Wittman 투수 뒤 · 랩소도): 이 함수로 잰 공 반지름이 따로 잰 값과 2% 안 → 거리 23.3~24.1m,
//    그 거리로 본 홈플레이트 폭이 실제와 5% 안
const MIN_SIZED = 5;          // 크기를 잰 공이 이만큼은 있어야 한다
const MIN_SIZE_SPAN = 0.4;    // 크기를 잰 공들이 날아간 거리의 이만큼은 걸쳐 있어야 한다(몰려 있으면 기울기를 못 믿는다)
export const MIN_SIZE_PX = 2;        // 반지름이 이보다 작으면(영상 px) 번짐 · 압축으로 10% 넘게 커 보여 쓰지 않는다
const FLIGHT_ERR = 0.02;      // 날아간 거리(놓는 곳 ~ 홈)가 틀렸을 수 있는 비율(익스텐션 ±0.3m) — 거리도 같은 비율로 틀린다
const SIZE_SIGMAS = 2;        // 범위 = 곧은 줄 맞춤 흔들림의 이 배 …
const FEW_SIZED_K = 3.5;      //  … 에 공이 적을수록 더 넓힌다(+ 이 값 ÷ (공 수 − 2) — 공 5개면 3.2배, 스튜던트 t 95% 와 비슷)
const MAX_STRETCH = 1.3;      // 절반 밝기 무리의 길이 ÷ 두께가 이보다 크면 공 지름보다 길게 번진 공 — 크기를 재지 않는다

const tenth = (v) => Math.round(v * 10) / 10;
const weightedMean = (vs, ws, sw) => vs.reduce((acc, v, i) => acc + ws[i] * v, 0) / sw;

// 가중 곧은 줄 y = a + s·x → { s, x0(y = 0 이 되는 x), varX0(x0 의 분산) } | null
function interceptFit(xs, ys, ws) {
  const sw = ws.reduce((acc, w) => acc + w, 0), mx = weightedMean(xs, ws, sw), my = weightedMean(ys, ws, sw);
  const sxx = xs.reduce((acc, x, i) => acc + ws[i] * (x - mx) ** 2, 0);
  if (!(sxx > 0)) return null;
  const s = xs.reduce((acc, x, i) => acc + ws[i] * (x - mx) * (ys[i] - my), 0) / sxx, a = my - s * mx;
  const res = ys.reduce((acc, y, i) => acc + ws[i] * (y - a - s * xs[i]) ** 2, 0) / (xs.length - 2);
  const x0 = -a / s;
  return { s, x0, varX0: res / (s * s) * (1 / sw + (x0 - mx) ** 2 / sxx) };
}

// 크기를 잰 공 → [{ rw, ahead }] (홈 앞 거리를 아는 것만)
function sizedBalls({ balls, start, end, flightM, kmh, slow }) {
  return balls
    .map((b) => ({ rw: b.rw, ahead: aheadAt(b.t, start, end, flightM, { kmh, slow }) }))
    .filter((b) => b.rw > 0 && b.ahead !== null);
}

// 1/r 을 홈 앞 거리의 곧은 줄로 — 1/r 흔들림 ∝ 1/r² 라 무게 r⁴(가장 작은 공을 1 로)
function sizeLine(sized) {
  const small = Math.min(...sized.map((b) => b.rw));
  const ys = sized.map((b) => small / b.rw), ws = sized.map((b) => (b.rw / small) ** 4);
  return interceptFit(sized.map((b) => b.ahead), ys, ws);
}

// 카메라가 그 자리일 수 있나: 투수 뒤는 공이 작아지고(기울기 −) 카메라가 놓는 곳보다 뒤, 포수 뒤는 커지고(+) 홈 뒤
const plausible = (fit, m, center, flightM) => (center ? fit.s < 0 && m > flightM : fit.s > 0 && m > 0);

// 투수 뒤 영상: 공 크기가 줄어드는 빠르기로 공이 홈 거리에 닿는 시각 { t, sd(흔들림, 초) } | null(크기를 잰 공이 적음 · 몰림 · 작아지지 않음)
//  · 카메라에서 공까지 거리 ∝ 1/r 이 시각에 곧게 늘어난다 → 놓는 곳(카메라 − 날아간 거리) : 홈(카메라 거리) 비율이 되는 시각
//  · 카메라 거리는 걸음 수 · 적은 값처럼 공 크기와 따로 잰 것이어야 한다(자동으로 찾은 끝 공이 홈 전인지 가리는 데 쓴다)
export function arrivalFromSizes({ balls, tRelease, cameraM, flightM }) {
  const sized = balls.filter((b) => b.rw > 0);
  if (sized.length < MIN_SIZED || !(cameraM > flightM) || !(flightM > 0)) return null;
  const ts = sized.map((b) => b.t);
  if (Math.max(...ts) - Math.min(...ts) < MIN_SIZE_SPAN * (Math.max(...ts) - tRelease)) return null;
  const fit = sizeLine(sized.map((b) => ({ rw: b.rw, ahead: b.t })));   // 1/r 을 시각의 곧은 줄로(무게는 홈 앞 거리 때와 같다)
  if (!fit || !(fit.s > 0) || !(fit.x0 < tRelease)) return null;
  const k = cameraM / (cameraM - flightM);
  return { t: fit.x0 + k * (tRelease - fit.x0), sd: (k - 1) * Math.sqrt(fit.varX0) };
}

// 공 크기로 잰 홈 도착(그 흔들림을 뺀 이른 쪽)이 자동 끝 공보다 이만큼(실제 초 — 30fps 2장) 넘게 뒤면 끝 공이 홈 전이다
//  · 시험 영상 커브(6걸음): 끝 0.15초를 못 찾아 평균 143 km/h(실제 106) — 구속 거르기(150)로는 못 걸렀다.
//    크기로 잰 도착은 제대로 된 끝과 0.04초 안(빠른 공 4K 1.935 vs 1.93초)
export const EARLY_END_S = 0.07;

// 투수 뒤 영상에서 자동으로 찾은 끝 공(end)이 홈 전인가 — 공 크기가 아직 홈 크기까지 안 줄었다
//  · balls = 사이 공 + 끝 공 [{ t, rw }] · cameraM = 카메라 ~ 홈 거리(걸음 수 등 공 크기와 따로 잰 값)
//  · 끝에서 엉뚱한 얼룩을 뗀 길(tailCut — 공을 놓쳤다)은 흔들림을 빼지 않고 본다. 크기로 잰 도착은 공이 느려지는 만큼
//    이르게 나와(시험 영상 커브 6걸음: 1.95 vs 실제 2.02초) 흔들림까지 빼면 놓친 끝도 못 가린다
//  · 깨끗한 길은 흔들림(sd)을 뺀 이른 쪽으로 본다 — 맞는 끝을 괜히 숨기지 않게
//  · 시각은 영상 초(슬로모션은 늘어난 시각)라 기준도 slow 배
export function endBeforePlate({ balls, tRelease, end, cameraM, flightM, slow = 1 }) {
  const arrive = arrivalFromSizes({ balls, tRelease, cameraM, flightM });
  if (!arrive) return false;
  const slack = end.tailCut ? 0 : arrive.sd;
  return arrive.t - slack - end.t > EARLY_END_S * slow;
}

// balls = [{ t, rw(반지름 ÷ 영상 폭) }] · start · end = 놓는 순간 · 홈 도착 { t } · 나머지는 aheadAt 와 같다
//  → { m, low, high }(카메라 ~ 홈플레이트 m, 0.1 단위) | null(공이 적음 · 몰림 · 크기가 거리와 안 맞음 · 범위가 너무 넓음)
export function cameraFromBalls({ balls, start, end, flightM, kmh = 0, slow = 1, view = 'center' }) {
  if (!(flightM > 0)) return null;
  const sized = sizedBalls({ balls, start, end, flightM, kmh, slow }), aheads = sized.map((b) => b.ahead);
  if (sized.length < MIN_SIZED || Math.max(...aheads) - Math.min(...aheads) < MIN_SIZE_SPAN * flightM) return null;
  const fit = sizeLine(sized), center = view === 'center', m = fit && (center ? fit.x0 : -fit.x0);
  if (!fit || !plausible(fit, m, center, flightM)) return null;
  const sigmas = SIZE_SIGMAS + FEW_SIZED_K / (sized.length - 2);
  const half = sigmas * Math.sqrt(fit.varX0 + (FLIGHT_ERR * m) ** 2);
  if (half > MAX_CAMERA_ERR * m) return null;
  return { m: tenth(m), low: tenth(m - half), high: tenth(m + half) };
}

// 따로 잰 카메라 거리들 [{ m, errM(반폭) } | null] → 틀림이 작은 쪽을 더 믿어 섞은 { m, errM } | null
//  · errM 은 반폭 그대로 섞는다: 공 크기는 위 범위(95% 쯤), 걸음 수는 걸음마다 ±0.1m 쌓인 한도 — 둘 다 「이 안에 든다」는 폭
//  · 폰 광각 1080p 는 홈 쪽 공이 반지름 2px 안팎이라 공 크기 거리가 ±2~3m — 걸음 수와 섞으면 둘 다보다 좁다
export function blendCameras(list) {
  const got = list.filter((c) => c && c.m > 0 && c.errM > 0);
  if (!got.length) return null;
  const w = got.map((c) => 1 / (c.errM * c.errM)), sw = w.reduce((acc, x) => acc + x, 0);
  return { m: weightedMean(got.map((c) => c.m), w, sw), errM: 1 / Math.sqrt(sw) };
}

// 투수 뒤 폰의 카메라 거리 { m, errM } → 투수판 앞쪽 몫을 잘라 낸 { m, errM } | null(범위가 모두 투수판 앞)
//  · 폰은 투수판 뒤에 있다 — 공 크기 범위(±4m 쯤)의 아래쪽이 투수판 앞까지 내려오면 moveGeo 가 「말이 안 됨」으로 버린다
const MIN_BEHIND_M = 0.5;   // 투수판에서 적어도 이만큼 뒤(투수 바로 뒤에 붙어 서도 반 걸음 넘게 떨어진다)
export function behindRubber(cam, league) {
  if (!cam || !PITCH_DISTANCE[league]) return cam;
  const low = Math.max(cam.m - cam.errM, PITCH_DISTANCE[league] - PLATE_DEPTH_M + MIN_BEHIND_M), high = cam.m + cam.errM;
  return high > low ? { m: (low + high) / 2, errM: (high - low) / 2 } : null;
}

// 볼 네모 { x0, y0, x1, y1 } — (x, y) 둘레 reach 만큼, 그림 안으로 자른다
function sizeBox(x, y, reach, width, height) {
  const clip = (v, hi) => Math.max(0, Math.min(hi, v));
  return {
    x0: clip(Math.floor(x - reach), width - 1), x1: clip(Math.ceil(x + reach), width - 1),
    y0: clip(Math.floor(y - reach), height - 1), y1: clip(Math.ceil(y + reach), height - 1),
  };
}

const onBoxEdge = (xx, yy, box) => xx === box.x0 || xx === box.x1 || yy === box.y0 || yy === box.y1;

// 네모 가장자리 칸 밝기의 가운데값 | NaN(흔들림을 맞춘 그림은 화면 밖 칸이 NaN — 다 밖이면 못 잰다)
function ringMedian(lum, width, box) {
  const ring = [];
  for (let yy = box.y0; yy <= box.y1; yy++) {
    for (let xx = box.x0; xx <= box.x1; xx++) {
      const v = lum[yy * width + xx];
      if (onBoxEdge(xx, yy, box) && Number.isFinite(v)) ring.push(v);
    }
  }
  ring.sort((p, q) => p - q);
  return ring.length ? ring[Math.floor(ring.length / 2)] : NaN;
}

// (x, y) 에서 near 안의 가장 밝은 칸 { at, peak(둘레보다 밝은 만큼) }
function peakNear(lum, width, box, { x, y, near, bg }) {
  let at = -1, peak = 0;
  for (let yy = box.y0; yy <= box.y1; yy++) {
    for (let xx = box.x0; xx <= box.x1; xx++) {
      const d = lum[yy * width + xx] - bg;
      if (d > peak && Math.hypot(xx + 0.5 - x, yy + 0.5 - y) <= near) { peak = d; at = yy * width + xx; }
    }
  }
  return { at, peak };
}

// 가장 밝은 칸에서 절반 밝기 넘는 칸을 잇는다 → 칸 번호들 | null(네모 가장자리까지 번졌다 = 다른 밝은 것과 붙었다)
function halfPeakCells(lum, width, height, box, { at, peak, bg }) {
  const seen = new Set([at]), stack = [at];
  while (stack.length) {
    const i = stack.pop(), xx = i % width;
    if (onBoxEdge(xx, (i - xx) / width, box)) return null;
    for (const j of neighbors(i, width, height)) {
      if (!seen.has(j) && lum[j] - bg >= peak / 2) { seen.add(j); stack.push(j); }
    }
  }
  return [...seen];
}

// lum = 밝기(그림 전체) · (x, y) = 공 덩어리 가운데(px) · reach = 볼 만큼(px, 공 지름쯤 넘게)
//  → 반지름(px) | null(둘레보다 밝은 공이 아님 · 다른 밝은 것과 붙음 · 너무 작음 · 길게 번짐)
//  · 둘레 가운데값보다 밝은 만큼에서 가장 밝은 칸의 절반 넘는 칸을 이어 센다 — 흐림은 가장자리 앞뒤로 같게 퍼져
//    절반 자리가 공 가장자리다(문턱으로 세면 작은 · 먼 공일수록 작게 나와 거리가 틀어진다)
export function ballRadiusAt(lum, width, height, x, y, reach) {
  const box = sizeBox(x, y, reach, width, height), bg = ringMedian(lum, width, box);
  if (!Number.isFinite(bg)) return null;
  const top = peakNear(lum, width, box, { x, y, near: reach / 2, bg });
  if (top.peak < MIN_CONTRAST) return null;
  const cells = halfPeakCells(lum, width, height, box, { ...top, bg });
  if (!cells) return null;
  const r = Math.sqrt(cells.length / Math.PI);
  return r >= MIN_SIZE_PX && stretchOf(cells, width) <= MAX_STRETCH ? r : null;
}

// 칸 무리의 길이 ÷ 두께(둥글면 1)
function stretchOf(cells, width) {
  const n = cells.length, xs = cells.map((i) => i % width), ys = cells.map((i, k) => (i - xs[k]) / width);
  const mx = xs.reduce((acc, v) => acc + v, 0) / n, my = ys.reduce((acc, v) => acc + v, 0) / n;
  let xx = 1 / 12, yy = 1 / 12, xy = 0;   // 칸 넓이만큼 더해 작은 무리도 둥글게 본다
  for (let k = 0; k < n; k++) {
    const dx = xs[k] - mx, dy = ys[k] - my;
    xx += dx * dx / n; yy += dy * dy / n; xy += dx * dy / n;
  }
  const mid = (xx + yy) / 2, half = Math.hypot((xx - yy) / 2, xy);
  return Math.sqrt((mid + half) / Math.max(mid - half, 1e-9));
}

// 공이 홈 앞 aheadM = [가장 먼, 가장 가까운](m) 사이에 있을 때 보일 반지름 범위(영상 px) → [lo, hi] | null(홈플레이트 · 거리를 아직 모름)
//  · 포수 뒤 화면은 공이 홈에서 멀수록 작다. 놓는 순간 = [flightM, flightM], 홈 도착 = [0, 0] — page-experiments.js 의 aheadOf
//  · geo(moveGeo 의 geo)를 주면 그 카메라 자리로 — 투수 뒤 화면은 공이 홈에 가까울수록 작다
export function ballSizeRange({ platePx, cameraM, aheadM, geo = platePx ? { mPerPx: PLATE_WIDTH_M / platePx, cameraM } : null }) {
  if (!geo || !(geo.cameraM > 0) || !aheadM.every((a) => a >= 0)) return null;
  const radius = (a) => BALL_RADIUS_M / pxScale(a, geo), sizes = aheadM.map(radius);
  return [Math.min(...sizes) * SIZE_RANGE[0], Math.max(...sizes) * SIZE_RANGE[1]];
}

// 공이 홈 앞 몇 m 인가(movement 와 같은 가정 — 고르게 느려짐) | null(아직 모름)
//  · 구속을 넣었으면 홈 도착에서 거꾸로 센다(첫 공이 놓는 순간이 아닐 수 있다) — 도착만 찍으면 된다
//  · 아니면 놓는 · 도착 시각 사이를 나눈다 — 두 순간을 다 찍어야 한다
export function aheadAt(t, start, end, flightM, { kmh = 0, slow = 1 } = {}) {
  let u = null;
  if (kmh > 0 && end) u = 1 - (end.t - t) / slow / kmhFlightS(flightM, kmh);
  else if (start && end && end.t > start.t) u = (t - start.t) / (end.t - start.t);
  if (u === null) return null;
  return Math.min(flightM, aheadOf(Math.min(1, u), flightM));   // u = 1 이면 0 — 홈보다 가까울 일은 없다
}

export function luminance({ data, width, height }) {
  const lum = new Float32Array(width * height);
  for (let i = 0; i < lum.length; i++) lum[i] = (data[4 * i] + data[4 * i + 1] + data[4 * i + 2]) / 3;
  return lum;
}

// |값| 의 가운데값 — 밝기 차이는 0~255 라 칸 수 세기로 한 번에(정렬보다 빠르다)
export function medianAbs(v) {
  const bins = new Uint32Array(256);
  for (const x of v) bins[Math.min(255, Math.floor(Math.abs(x)))]++;
  for (let b = 0, seen = 0; b < 256; b++) {
    seen += bins[b];
    if (seen > v.length / 2) return b;
  }
  return 255;
}

// 합 그림(integral image): sum[(y)(width+1)+x] = (0,0)~(x-1,y-1) 네모 안 밝기 합
function integral(lum, width, height) {
  const w1 = width + 1, sum = new Float64Array(w1 * (height + 1));
  for (let y = 0; y < height; y++) {
    let row = 0;
    for (let x = 0; x < width; x++) {
      row += lum[y * width + x];
      sum[(y + 1) * w1 + x + 1] = sum[y * w1 + x + 1] + row;
    }
  }
  return sum;
}

// 칸마다 「밝기 − 둘레(반지름 box 네모, 그림 밖은 자른다) 평균」
function aboveSurround(lum, width, height, box) {
  const sum = integral(lum, width, height), w1 = width + 1, out = new Float32Array(lum.length);
  const boxSum = (x0, y0, x1, y1) => sum[y1 * w1 + x1] - sum[y1 * w1 + x0] - sum[y0 * w1 + x1] + sum[y0 * w1 + x0];
  for (let y = 0; y < height; y++) {
    const y0 = Math.max(0, y - box), y1 = Math.min(height, y + box + 1);
    for (let x = 0; x < width; x++) {
      const x0 = Math.max(0, x - box), x1 = Math.min(width, x + box + 1);
      out[y * width + x] = lum[y * width + x] - boxSum(x0, y0, x1, y1) / ((x1 - x0) * (y1 - y0));
    }
  }
  return out;
}

// 칸 i 의 4방향 이웃(그림 안만)
function neighbors(i, width, height) {
  const x = i % width, out = [];
  if (x > 0) out.push(i - 1);
  if (x < width - 1) out.push(i + 1);
  if (i >= width) out.push(i - width);
  if (i < width * (height - 1)) out.push(i + width);
  return out;
}

function onEdge(i, width, height) {
  const x = i % width, y = (i - x) / width;
  return x === 0 || y === 0 || x === width - 1 || y === height - 1;
}

// 문턱보다 큰 칸을 이웃끼리 묶는다 → [{ cells: [i…], edge: 가장자리에 닿음 }]
export function brightBlobs(v, width, height, cut) {
  const seen = new Uint8Array(v.length), blobs = [];
  for (let s = 0; s < v.length; s++) {
    if (seen[s] || v[s] <= cut) continue;
    const cells = [], stack = [s];
    seen[s] = 1;
    while (stack.length) {
      const i = stack.pop();
      cells.push(i);
      for (const j of neighbors(i, width, height)) {
        if (!seen[j] && v[j] > cut) { seen[j] = 1; stack.push(j); }
      }
    }
    blobs.push({ cells, edge: cells.some((i) => onEdge(i, width, height)) });
  }
  return blobs;
}

// 덩어리가 얼마나 길쭉한가: 칸 자리 퍼짐(공분산)의 두 축 길이 비. 한 칸의 퍼짐 1/12 을 더해 작은 덩어리도 셀 수 있게
function elongation(cells, width) {
  const xs = cells.map((i) => i % width), ys = cells.map((i) => Math.floor(i / width)), n = cells.length;
  const mean = (a) => a.reduce((s, v) => s + v, 0) / n, mx = mean(xs), my = mean(ys);
  const cov = (a, ma, b, mb) => a.reduce((s, v, k) => s + (v - ma) * (b[k] - mb), 0) / n;
  const sxx = cov(xs, mx, xs, mx) + 1 / 12, syy = cov(ys, my, ys, my) + 1 / 12, sxy = cov(xs, mx, ys, my);
  const half = Math.sqrt(((sxx - syy) / 2) ** 2 + sxy * sxy), mid = (sxx + syy) / 2;
  return Math.sqrt((mid + half) / (mid - half));
}

// 덩어리 가운데: 가장 밝은 칸의 절반 이상인 칸만, 둘레보다 밝은 만큼으로 무게를 줘서 px 보다 잘게(칸 가운데 = +0.5)
//  · 절반 밑을 빼야 공에 붙은 흐린 띠(몸 · 판 가장자리)가 가운데를 끌지 않는다
function blobCenter(cells, v, width) {
  const peak = Math.max(...cells.map((i) => v[i])), half = peak / 2;
  let sw = 0, sx = 0, sy = 0;
  for (const i of cells.filter((c) => v[c] >= half)) {
    const x = i % width, y = (i - x) / width;
    sw += v[i];
    sx += v[i] * (x + 0.5);
    sy += v[i] * (y + 0.5);
  }
  return { x: sx / sw, y: sy / sw, r: Math.sqrt(cells.length / Math.PI), peak };
}

const isBallShaped = (b, width, [minR, maxR]) => {
  const r = Math.sqrt(b.cells.length / Math.PI);
  return !b.edge && b.cells.length >= MIN_CELLS && r >= minR && r <= maxR && elongation(b.cells, width) <= MAX_LONG;
};

// 3칸 넓이 최대 · 최소(가로 다음 세로) — 가장자리 칸은 안쪽 칸만 본다
function slide3(v, width, height, pick) {
  const rows = new Float32Array(v.length), out = new Float32Array(v.length);
  for (let i = 0; i < v.length; i++) {
    const x = i % width;
    rows[i] = pick(v[i], x > 0 ? v[i - 1] : v[i], x < width - 1 ? v[i + 1] : v[i]);
  }
  for (let i = 0; i < v.length; i++) {
    const y = Math.floor(i / width);
    out[i] = pick(rows[i], y > 0 ? rows[i - width] : rows[i], y < height - 1 ? rows[i + width] : rows[i]);
  }
  return out;
}

// 백네트 그물처럼 2px 이하 어두운 줄을 메운다(밝은 쪽으로 넓혔다 다시 좁힌다) — 밝은 공 모양은 그대로 둔다
//  · 공과 흰 유니폼 · 판 사이가 1px 뿐이면 둘이 붙어 공을 못 찾는다(빨간 점) — 그물 뒤 공을 맞추는 값으로 받아들인다
const fillThinDark = (lum, width, height) => slide3(slide3(lum, width, height, Math.max), width, height, Math.min);

// img = ImageData(누른 곳 둘레를 잘라 온 것) · (tx, ty) = 그 안에서 누른 자리(px) · size = [lo, hi] 공 반지름 범위(px, ballSizeRange)
//  → { x, y, r, peak }(px, 잘라 온 그림 기준 · peak = 둘레보다 밝은 정도) | null
export function findBall(img, tx, ty, size) {
  const { width, height } = img;
  const v = aboveSurround(fillThinDark(luminance(img), width, height), width, height, Math.max(4, Math.round(2 * size[1])));
  const cut = Math.max(MIN_CONTRAST, SPREAD_K * medianAbs(v));
  const reach = Math.max(width, height) / TAP_REACH_DIV;
  const score = (c) => c.peak / (1 + (Math.hypot(c.x - tx, c.y - ty) / reach) ** 2);
  const balls = brightBlobs(v, width, height, cut)
    .filter((b) => isBallShaped(b, width, size))
    .map((b) => blobCenter(b.cells, v, width));
  return balls.sort((a, b) => score(b) - score(a))[0] || null;
}

// ── 투수판 끝 맞추기 ──────────────────────────────────────────
// 투수판은 폰 화면에서 8px 안팎이라 손가락으로는 끝을 못 맞춘다 → 누른 두 끝 둘레에서 흰 띠를 찾아 두 끝을 px 보다 잘게 맞춘다
//  · 띠 방향: 띠 왼쪽 · 오른쪽 구간에서 옆으로 가장 밝은 자리를 재 이은 줄(손가락이 위아래로 엇갈려도 띠를 따른다)
//  · 끝: 그 줄을 따라 1px 칸마다 둘레보다 밝은 만큼을 모아, 띠 가운데 밝기와 띠 밖 밝기의 한가운데가 되는 곳
//    (번짐은 끝 앞뒤로 같게 퍼져 한가운데 자리는 그대로다). 끝마다 안쪽에서 바깥으로 훑어 가운데가 발에 가려도 끝은 잰다
const RUBBER_REACH = 0.35;       // 누른 끝 바깥 · 띠 위아래로 더 볼 만큼(누른 길이 비율, 손가락 틀림의 2배보다는 넓게)
const RUBBER_FIT = [0.7, 1.4];   // 찾은 길이 ÷ 누른 길이가 이 밖이면(손가락 틀림만큼 더 봐준다) 다른 것(발 · 선)을 잡았다
const RUBBER_INNER = [0.2, 0.8]; // 띠 가운데 밝기 · 위아래 자리를 볼 구간(누른 길이 비율)
const RUBBER_START = 0.1;        // 끝을 찾기 시작할 곳(누른 끝에서 안쪽으로, 누른 길이 비율)
const RUBBER_SIDES = [[0.15, 0.4], [0.6, 0.85]];   // 띠 방향을 잴 왼쪽 · 오른쪽 구간
const RUBBER_ALIGN_ROUNDS = 2;   // 띠 방향 바로잡기 되풀이(두 번이면 모인다)
const RUBBER_CENTER_ROUNDS = 3;  // 띠 옆 가운데 다시 재기(세 번이면 0.05px 안으로 모인다)
const RUBBER_GAP = 2;            // 띠 밖 밝기는 찾은 끝에서 이만큼(px) 떨어진 칸부터 잰다(번짐 빼기)
const RUBBER_MIN_CONTRAST = 30;  // 띠가 둘레보다 이만큼(칸 평균 밝기) 밝지 않으면 흙 얼룩이다
const RUBBER_MAX_THICK = 0.15;   // 띠 두께 ÷ 길이가 이보다 크면 띠가 아니다(투수판은 얇게 보인다)
const RUBBER_FILLED = 0.6;       // 두 끝 사이 칸의 이만큼은 밝아야 한 띠다(나머지는 발에 가려도 된다)
const RUBBER_EVEN = 0.35;        // 밝은 칸은 띠 가운데 밝기에서 이 비율 안이어야 한다(흰 띠는 고르다 · 흙 얼룩은 들쭉날쭉)

// 누른 끝 바깥 · 위아래로 볼 만큼(px)
const rubberReach = (tapLen, slackPx) => Math.max(RUBBER_REACH * tapLen, 2 * slackPx);

// 화면이 잘라 올 둘레(누른 두 끝을 감싼 네모 밖으로, px): 볼 만큼에 띠 방향 바로잡기로 줄이 옮겨 갈 몫까지 두 배
export function rubberPad(a, b, slackPx) {
  return 2 * rubberReach(Math.hypot(b.x - a.x, b.y - a.y), slackPx) + 2;
}

// 줄 a→b 의 방향 · 길이와, 칸마다 그 줄 방향 자리 s · 옆 자리 d(px) — 볼 범위(reach) 안만
function lineCells({ width, height }, { a, b }, reach) {
  const len = Math.hypot(b.x - a.x, b.y - a.y), u = { x: (b.x - a.x) / len, y: (b.y - a.y) / len }, cells = [];
  for (let i = 0; i < width * height; i++) {
    const px = (i % width) + 0.5 - a.x, py = Math.floor(i / width) + 0.5 - a.y;
    const s = px * u.x + py * u.y, d = py * u.x - px * u.y;
    if (Math.abs(d) <= reach && s >= -reach && s <= len + reach) cells.push({ i, s, d });
  }
  const at = (s, d) => ({ x: a.x + u.x * s - u.y * d, y: a.y + u.y * s + u.x * d });
  return { len, cells, at };
}

// 1px 칸 모음: key(칸) → 그 칸들의 밝기 평균 — [{ k(칸 번호), at(든 칸들 key 평균), val }] (k 순서)
//  · at 을 칸 가운데(k + 0.5)로 두면 줄이 화소 격자와 어긋난 만큼(최대 반 px) 끝이 밀린다
//  · 합 대신 평균: 줄이 기울면 칸마다 든 화소 수가 들쭉날쭉하다
function profile(cells, v, key) {
  const bins = new Map();
  for (const c of cells) {
    const at = key(c), k = Math.floor(at), bin = bins.get(k) || { k, keys: 0, n: 0, sum: 0 };
    bin.keys += at; bin.n += 1; bin.sum += v[c.i];
    bins.set(k, bin);
  }
  const sorted = [...bins.values()].sort((x, y) => x.k - y.k);
  return sorted.map((x) => ({ k: x.k, at: x.keys / x.n, val: x.sum / x.n }));
}

// mid 둘레 half 안 칸들의 옆 자리 밝기 무게중심. 창 가장자리 1px 은 걸친 만큼만 센다
//  (딱 잘라 세면 화소 줄이 창에 들고 나는 데 따라 반 px 가까이 튄다)
function centerNear(cells, v, mid, half) {
  let w = 0, sum = 0;
  for (const c of cells) {
    const k = v[c.i] * Math.min(1, Math.max(0, half + 0.5 - Math.abs(c.d - mid)));
    w += k; sum += k * c.d;
  }
  return w > 0 ? sum / w : mid;
}

// 가장 밝은 줄에서 양옆으로 그 절반 넘게 이어진 줄 수(떨어진 다른 흰 줄 · 분필 선은 안 센다)
function rowsAround(side, top) {
  let lo = top, hi = top;
  while (lo > 0 && side[lo - 1].val >= side[top].val / 2) lo--;
  while (hi < side.length - 1 && side[hi + 1].val >= side[top].val / 2) hi++;
  return hi - lo + 1;
}

// s 가 lo~hi(px) 인 칸의 옆 방향 모음 → 띠 가운데 옆 자리 mid · 반 두께 half | null(볼 칸이 없음)
//  · 두께 = 가장 밝은 줄 둘레 줄 수(+ 번짐 1px). mid = 그 두께 창을 가운데로 옮겨 가며 잰 무게중심
//    (창이 한쪽으로 치우치면 무게중심도 따라 치우친다 → 창을 늘 mid 둘레에 같게 둔다)
function sideOf(cells, v, [lo, hi]) {
  const inWin = cells.filter((c) => c.s >= lo && c.s <= hi), side = profile(inWin, v, (c) => c.d);
  if (!side.length) return null;
  const top = side.reduce((m, x, k) => (x.val > side[m].val ? k : m), 0);
  const half = (rowsAround(side, top) + 1) / 2;
  let mid = side[top].at;
  for (let k = 0; k < RUBBER_CENTER_ROUNDS; k++) mid = centerNear(inWin, v, mid, half);
  return { mid, half };
}

// 줄을 띠 가운데로 옮긴다: 왼쪽 · 오른쪽 구간의 옆 자리 둘을 이은 줄 위의 같은 s 두 점 | null
function alignToStrip(img, v, line, reach) {
  const { len, cells, at } = lineCells(img, line, reach);
  const sides = RUBBER_SIDES.map(([lo, hi]) => ({ s: (lo + hi) / 2 * len, side: sideOf(cells, v, [lo * len, hi * len]) }));
  if (sides.some((x) => !x.side)) return null;
  const [l, r] = sides.map((x) => ({ s: x.s, d: x.side.mid }));
  const dAt = (s) => l.d + (r.d - l.d) * (s - l.s) / (r.s - l.s);
  return { a: at(0, dAt(0)), b: at(len, dAt(len)) };
}

// 끝 하나: start 칸에서 dir(−1 왼 · +1 오른) 쪽으로 밝기가 cut 밑으로 떨어지는 자리(칸 사이를 곧게 이어 px 보다 잘게) | null
function edgeAt(bins, start, dir, cut) {
  let k = bins.findIndex((x) => x.at >= start);
  if (k < 0) return null;
  while (k >= 0 && k < bins.length && bins[k].val < cut) k -= dir;   // 시작 칸이 띠 밖이면 안으로 들어간다
  while (k + dir >= 0 && k + dir < bins.length && bins[k + dir].val >= cut) k += dir;
  const inside = bins[k], out = bins[k + dir];
  if (!inside || !out) return null;
  return inside.at + (out.at - inside.at) * (inside.val - cut) / (inside.val - out.val);
}

// 띠 가운데 밝기: 가장 밝은 칸의 절반 넘는 칸들의 가운데값(발 · 공에 가린 칸은 빼고, 번쩍인 칸에 끌리지 않게)
function plateauOf(vals) {
  const top = Math.max(...vals);
  return median(vals.filter((x) => x >= top / 2));
}

// 두 끝 [s0, s1] 과 끝을 가른 밝기 cut: 먼저 띠 밝기 절반으로 재고, 띠 밖 칸의 밝기(둘레 잡음)를 빼 한가운데로 다시 잰다 | null
function edgesOf(bins, len, level) {
  const from = [RUBBER_START * len, (1 - RUBBER_START) * len];
  const find = (cut) => ({ cut, ends: [edgeAt(bins, from[0], -1, cut), edgeAt(bins, from[1], 1, cut)] });
  const first = find(level / 2), [s0, s1] = first.ends;
  if (s0 === null || s1 === null) return null;
  const outside = bins.filter((x) => x.at < s0 - RUBBER_GAP || x.at > s1 + RUBBER_GAP).map((x) => x.val);
  const again = outside.length ? find((level + median(outside)) / 2) : first;
  return again.ends.includes(null) ? null : again;
}

// 찾은 것이 투수판 같은가: 누른 길이와 비슷하고(손가락 틀림만큼 더 봐준다) · 두 끝 사이가 고른 밝기로 거의 다 찼다
function stripLike(bins, { cut, ends: [s0, s1] }, level, tapLen, slackPx) {
  const found = s1 - s0, inner = bins.filter((x) => x.at > s0 && x.at < s1);
  const lengthOk = found >= tapLen * RUBBER_FIT[0] - 2 * slackPx && found <= tapLen * RUBBER_FIT[1] + 2 * slackPx;
  const even = inner.filter((x) => x.val >= cut && Math.abs(x.val - level) <= RUBBER_EVEN * level).length;
  return lengthOk && even >= RUBBER_FILLED * inner.length;
}

// 띠 가운데 줄 → 두 끝 { a, b }(px) | null. tapLen · slackPx = 처음 누른 길이 · 손가락 틀림(찾은 것이 맞는지 견준다)
function stripEnds(img, v, line, reach, tapLen, slackPx) {
  const { len, cells, at } = lineCells(img, line, reach);
  const band = sideOf(cells, v, [RUBBER_INNER[0] * len, RUBBER_INNER[1] * len]);
  if (!band || 2 * band.half > RUBBER_MAX_THICK * len + 2) return null;
  const bins = profile(cells.filter((c) => Math.abs(c.d - band.mid) <= band.half), v, (c) => c.s);
  const inner = bins.filter((x) => x.at >= RUBBER_INNER[0] * len && x.at <= RUBBER_INNER[1] * len);
  const level = inner.length ? plateauOf(inner.map((x) => x.val)) : 0;
  const edges = level > RUBBER_MIN_CONTRAST && edgesOf(bins, len, level);
  if (!edges || !stripLike(bins, edges, level, tapLen, slackPx)) return null;
  return { a: at(edges.ends[0], band.mid), b: at(edges.ends[1], band.mid) };
}

// img = ImageData(누른 두 끝 둘레를 잘라 온 것 — rubberPad 만큼) · a, b = 그 안에서 누른 두 끝(px) · slackPx = 손가락 틀림(px)
//  → { a, b }(맞춘 두 끝, px, a 는 a 쪽) | null(흰 띠를 못 찾음)
export function findRubber(img, a, b, slackPx = 0) {
  const tapLen = Math.hypot(b.x - a.x, b.y - a.y);
  if (tapLen < MIN_RUBBER_PX) return null;
  const { width, height } = img, lum = fillThinDark(luminance(img), width, height);
  const v = aboveSurround(lum, width, height, Math.max(4, Math.round(tapLen / 2)));
  const reach = rubberReach(tapLen, slackPx);
  let line = { a, b };
  for (let k = 0; k < RUBBER_ALIGN_ROUNDS && line; k++) line = alignToStrip(img, v, line, reach);
  return line && stripEnds(img, v, line, reach, tapLen, slackPx);
}

// ── 흔들림 맞추기 ─────────────────────────────────────────────
// 손에 든 폰 · 심판 카메라는 공이 나는 동안 화면이 몇~수십 px 밀린다 → 공 자리를 기준 프레임 화면으로 옮긴다
//  · 화면 16곳(4×4)의 무늬 네모를 기준 프레임에서 떠 두고, 지금 프레임에서 어디로 밀렸나 찾는다
//  · 움직이는 투수 · 타자 · 무늬 없는 잔디는 덜 닮아 빠지고, 남은 곳의 가운데값을 쓴다
//  · 폰이 도는 흔들림은 화면 어디서나 같은 px 만큼 밀어 맞춘다(폰이 옆으로 옮겨 간 것은 못 맞춘다 → 길 벗어남 경고)
export const SHAKE_WIDTH = 720;   // 흔들림은 이 폭으로 줄인 화면에서 잰다(빠르게 · 소수점 px 로 잰다)
const SHAKE_GRID = [0.15, 0.38, 0.62, 0.85];
const SHAKE_BOX = 0.06;       // 무늬 네모 반 폭(영상 폭 비율)
const SHAKE_MAX = 0.06;       // 찾을 밀림 한도(영상 폭 비율)
const SHAKE_MIN_NCC = 0.9;    // 이보다 덜 닮으면 그곳은 뺀다(움직이는 사람 · 가림)
const SHAKE_MIN_STD = 4;      // 무늬 네모 밝기가 이보다 고르면(하늘 · 맨땅) 맞출 무늬가 없다
const MIN_STEADY = 3;         // 밀림을 잰 곳이 이보다 적으면 못 쟀다
const COARSE_CELLS = 16;      // 거칠게 찾을 때 밀림 한도가 이 칸 수쯤 되게 줄인다
const AMBIG_GAP = 2;          // 이 칸(줄인 그림) 넘게 떨어진 곳의 산꼭대기는 「다른 자리」
const AMBIG_MARGIN = 0.1;     // 다른 자리가 가장 닮은 곳보다 이만큼도 안 낮으면 되풀이 무늬(백네트 그물)라 그곳은 뺀다

const SHAKE_ANCHORS = SHAKE_GRID.flatMap((y) => SHAKE_GRID.map((x) => ({ x, y })));

// 기준점(0~1) 둘레 무늬 네모와 그것을 찾을 넓은 네모(영상 px, 둘 다 영상 안) | null(영상이 너무 작음)
function shakeRects(at, { width, height }) {
  const half = Math.round(SHAKE_BOX * width), pad = Math.round(SHAKE_MAX * width);
  const side = 2 * half, need = side + 2 * pad;
  if (need > width || need > height) return null;
  const clamp = (v, max) => Math.max(pad, Math.min(max - pad - side, v));
  const x0 = clamp(Math.round(at.x * width) - half, width), y0 = clamp(Math.round(at.y * height) - half, height);
  return { tpl: { x0, y0, w: side, h: side }, area: { x0: x0 - pad, y0: y0 - pad, w: need, h: need } };
}

// 밝기 칸을 k×k 평균으로 줄인다
function shrink(v, w, h, k) {
  const sw = Math.floor(w / k), sh = Math.floor(h / k), out = new Float32Array(sw * sh);
  for (let y = 0; y < sh * k; y++) {
    for (let x = 0; x < sw * k; x++) out[Math.floor(y / k) * sw + Math.floor(x / k)] += v[y * w + x] / (k * k);
  }
  return { v: out, w: sw, h: sh };
}

// 무늬에 평균 · 흩어짐(평균 뺀 제곱합)을 붙인다
function withStats(t) {
  let mean = 0;
  for (const a of t.v) mean += a;
  mean /= t.v.length;
  let ss = 0;
  for (const a of t.v) ss += (a - mean) * (a - mean);
  return { ...t, mean, ss };
}

// 무늬(tpl)를 그림(img)의 (ox, oy) 에 놓았을 때 닮은 정도(-1~1, 평균 · 세기를 뺀 상관)
function similarity(tpl, img, ox, oy) {
  let s = 0, s2 = 0, st = 0;
  for (let y = 0; y < tpl.h; y++) {
    const row = (oy + y) * img.w + ox;
    for (let x = 0; x < tpl.w; x++) {
      const a = img.v[row + x], b = tpl.v[y * tpl.w + x] - tpl.mean;
      s += a; s2 += a * a; st += a * b;
    }
  }
  const n = tpl.w * tpl.h, varI = s2 - (s * s) / n;
  return varI > 0 ? st / Math.sqrt(varI * tpl.ss) : -1;
}

// (cx, cy) ± r 자리마다 닮은 정도 → { w, h, x0, y0, score: Float32Array }
function scoreMap(tpl, img, cx, cy, r) {
  const x0 = Math.max(0, cx - r), y0 = Math.max(0, cy - r);
  const w = Math.min(img.w - tpl.w, cx + r) - x0 + 1, h = Math.min(img.h - tpl.h, cy + r) - y0 + 1;
  const score = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) score[y * w + x] = similarity(tpl, img, x0 + x, y0 + y);
  }
  return { w, h, x0, y0, score };
}

// 지도에서 가장 닮은 자리 → { ox, oy, score }
function peakOf(map) {
  let i = 0;
  for (let j = 1; j < map.score.length; j++) if (map.score[j] > map.score[i]) i = j;
  return { ox: map.x0 + (i % map.w), oy: map.y0 + Math.floor(i / map.w), score: map.score[i] };
}

// 둘레 8칸보다 높은 칸인가(지도 가장자리 칸은 산꼭대기로 보지 않는다)
function isLocalPeak(map, x, y) {
  if (x < 1 || y < 1 || x >= map.w - 1 || y >= map.h - 1) return false;
  const v = map.score[y * map.w + x];
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && map.score[(y + dy) * map.w + x + dx] >= v) return false;
  }
  return true;
}

// 가장 닮은 자리에서 AMBIG_GAP 칸 넘게 떨어진 곳에 거의 같은 산꼭대기가 또 있나 — 그물처럼 되풀이되는 무늬는 어느 칸이 맞는지 모른다
function isAmbiguous(map, best) {
  const bx = best.ox - map.x0, by = best.oy - map.y0;
  for (let y = 0; y < map.h; y++) {
    for (let x = 0; x < map.w; x++) {
      const far = Math.max(Math.abs(x - bx), Math.abs(y - by)) > AMBIG_GAP;
      if (far && map.score[y * map.w + x] >= best.score - AMBIG_MARGIN && isLocalPeak(map, x, y)) return true;
    }
  }
  return false;
}

// 꼭짓점 둘레 세 값으로 소수점 자리(-0.5~0.5). 가운데가 꼭대기가 아니면 0
function vertex(a, b, c) {
  const d = a - 2 * b + c;
  if (d >= 0) return 0;
  return Math.max(-0.5, Math.min(0.5, (a - c) / (2 * d)));
}

// 줄인 그림에서 넓게 찾고 → 제 크기에서 ±k 다시 찾는다 → { ox, oy, score } | null(되풀이 무늬)
function coarseFine(tpl, big, pad) {
  const k = Math.max(1, Math.round(pad / COARSE_CELLS)), c = Math.round(pad / k);
  const small = withStats(shrink(tpl.v, tpl.w, tpl.h, k));
  const map = scoreMap(small, shrink(big.v, big.w, big.h, k), c, c, Math.ceil(pad / k));
  const coarse = peakOf(map);
  if (isAmbiguous(map, coarse)) return null;
  return peakOf(scoreMap(tpl, big, coarse.ox * k, coarse.oy * k, k));
}

// 정수 자리 둘레로 소수점까지 → { fx, fy }
function subpixel(tpl, big, best) {
  const inside = best.ox > 0 && best.oy > 0 && best.ox < big.w - tpl.w && best.oy < big.h - tpl.h;
  if (!inside) return { fx: 0, fy: 0 };
  const at = (dx, dy) => similarity(tpl, big, best.ox + dx, best.oy + dy);
  return { fx: vertex(at(-1, 0), best.score, at(1, 0)), fy: vertex(at(0, -1), best.score, at(0, 1)) };
}

// ref = 기준 프레임의 무늬 네모(ImageData) · img = 지금 프레임의 넓은 네모(ImageData, shakeRects 의 area)
//  → 화면이 밀린 양 { dx, dy }(영상 px, 지금 화면 = 기준 화면 + 밀림) | null(무늬 없음 · 덜 닮음 · 되풀이 무늬)
function frameShift(ref, img) {
  const tpl = withStats({ v: luminance(ref), w: ref.width, h: ref.height });
  if (Math.sqrt(tpl.ss / tpl.v.length) < SHAKE_MIN_STD) return null;
  const big = { v: luminance(img), w: img.width, h: img.height }, pad = (big.w - tpl.w) / 2;
  const best = coarseFine(tpl, big, pad);
  if (!best || best.score < SHAKE_MIN_NCC) return null;
  const { fx, fy } = subpixel(tpl, big, best);
  return { dx: best.ox + fx - pad, dy: best.oy + fy - pad };
}

const median = (vals) => {
  const s = [...vals].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

// 곳마다 잰 밀림(frameShift, null 섞임) → 가운데값 { dx, dy } | null(잰 곳이 MIN_STEADY 보다 적음)
function steadyShift(shifts) {
  const ok = shifts.filter(Boolean);
  if (ok.length < MIN_STEADY) return null;
  return { dx: median(ok.map((s) => s.dx)), dy: median(ok.map((s) => s.dy)) };
}

// 영상 그림에서 네모를 잘라 온다(ImageData 모양)
function crop({ data, width }, r) {
  const out = new Uint8ClampedArray(r.w * r.h * 4);
  for (let y = 0; y < r.h; y++) {
    const from = ((r.y0 + y) * width + r.x0) * 4;
    out.set(data.subarray(from, from + r.w * 4), y * r.w * 4);
  }
  return { data: out, width: r.w, height: r.h };
}

// ref · cur = 기준 프레임 · 지금 프레임 화면 전체(ImageData, 같은 크기 — SHAKE_WIDTH 로 줄인 것)
//  → 지금 화면이 밀린 양 { dx, dy }(그 그림의 px) | null(16곳 가운데 잰 곳이 너무 적음 — 많이 흔들림 · 가림)
export function measureShake(ref, cur) {
  const size = { width: ref.width, height: ref.height };
  return steadyShift(SHAKE_ANCHORS.map((at) => {
    const rects = shakeRects(at, size);
    return rects && frameShift(crop(ref, rects.tpl), crop(cur, rects.area));
  }));
}
