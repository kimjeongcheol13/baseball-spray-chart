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

// 화면 비율 점 → 홈 기준 실제 자리(m): 가로 x(화면 오른쪽 +) · 세로 y(위 +). 크기(m/px) = 홈에서의 m/px × (카메라 거리 + 앞쪽 거리) / 카메라 거리
const pxScale = (ahead, { mPerPx, cameraM }) => mPerPx * (cameraM + ahead) / cameraM;

function toWorld(ball, ahead, geo) {
  const s = pxScale(ahead, geo);
  return { x: (ball.x - 0.5) * geo.size.width * s, y: -(ball.y - 0.5) * geo.size.height * s };
}

// 맞춘 이차식에서 공마다 몇 px(그 공 자리의 영상 px) 벗어났나. 공이 셋이면 길이 공을 다 지나 늘 0
function offsPx(ts, pts, aheads, fx, fy, geo) {
  const at = (c, t) => c[0] + c[1] * t + c[2] * t * t;
  return pts.map((p, i) => {
    const offM = Math.hypot(p.x - at(fx, ts[i]), p.y - at(fy, ts[i]));
    return offM / pxScale(aheads[i], geo);
  });
}

// 공들이 길에서 흩어진 정도(px) — 이차식 세 칸을 맞추고 남은 자유도로 나눈다. 공이 셋이면 잴 수 없어 0
const scatterPx = (offs) => (offs.length > 3 ? Math.sqrt(offs.reduce((s, d) => s + d * d, 0) / (offs.length - 3)) : 0);

// list = 시각 순서 공(첫 = 놓는 순간 · 끝 = 홈 도착) → 반올림 전 { hb, ivb, drop(cm), flightS } | null
function fitMovement(list, { geo, flightM, slow }) {
  const ts = list.map((b) => (b.t - list[0].t) / slow), flightS = ts[ts.length - 1];
  if (!ts.every((t, i) => i === 0 || t > ts[i - 1])) return null;   // 같은 프레임 둘 · 순서가 바뀐 공
  const aheads = ts.map((t) => flightM * (1 - t / flightS)), pts = list.map((b, i) => toWorld(b, aheads[i], geo));
  const fx = fitQuadratic(ts, pts.map((p) => p.x)), fy = fitQuadratic(ts, pts.map((p) => p.y));
  if (!fx || !fy) return null;
  const bend = (c2) => c2 * flightS * flightS * 100;   // ½·가속도·T² = c2·T² (m → cm)
  const offs = offsPx(ts, pts, aheads, fx, fy, geo);
  return { hb: bend(fx[2]), ivb: bend(fy[2] + GRAVITY / 2), drop: -bend(fy[2]), flightS, offs };
}

// 놓는 순간 공 자리가 얼마나 틀렸을 수 있나(화면 비율 ex, ey): 그 공의 err(px)와 공들이 길에서 흩어진 정도 × SCATTER_K 중 큰 것
//  · 놓는 순간 공은 맞춘 길이 끌려가 따라가므로(가장 멀리 혼자 있다) 자기 벗어남이 작게 보인다 → 다른 공들의 흩어짐으로 잰다
function startErr(list, offs, size) {
  const own = list[0].err ?? TAP_ERR * size.width;
  const px = Math.max(own, SCATTER_K * scatterPx(offs));
  return { ex: px / size.width, ey: px / size.height };
}

// 찍은 것이 조금 틀렸을 때를 다시 계산해 볼 목록: 놓는 · 도착 프레임 ±1, 놓는 순간 공 자리 ±(ex, ey)
//  · 놓는 순간의 공이 가장 멀어(카메라 거리의 4~5배) 같은 흔들림도 가장 크게 커진다 — 사이 공은 흔들어 보지 않는다
function wobbles(list, fps, { ex, ey }) {
  const last = list.length - 1, frame = 1 / fps;
  const nudge = (i, key, d) => list.map((b, k) => (k === i ? { ...b, [key]: b[key] + d } : b));
  return [
    nudge(0, 't', -frame), nudge(0, 't', frame), nudge(last, 't', -frame), nudge(last, 't', frame),
    nudge(0, 'x', -ex), nudge(0, 'x', ex), nudge(0, 'y', -ey), nudge(0, 'y', ey),
  ];
}

// 값과 흔든 값들 → { cm, low, high }
function spread(base, tries, key) {
  const vals = [base, ...tries].map((r) => r[key]);
  return { cm: round(base[key]), low: round(Math.min(...vals)), high: round(Math.max(...vals)) };
}

// balls = [{ t, x, y }](영상 시각 순서와 상관없이) · plate = { p, q } 홈플레이트 양 끝 · cameraM = 카메라 ~ 홈 거리 · flightM = 놓는 곳 ~ 홈 거리
//  → { hb(화면 오른쪽 +), ivb(떠오름, 위 +): 각 { cm, low, high } · dropCm(실제로 떨어진 양, 아래 +) · avgKmh · flightS · balls
//      · offPath(한 공이 다른 공들의 길에서 벗어남 — 잘못 찍은 공) · sane } | null
export function movement({ balls, plate, cameraM, flightM, size, fps, slow }) {
  const list = [...balls].sort((a, b) => a.t - b.t);
  const px = platePixels(plate, size);
  if (list.length < MIN_BALLS || !px || !(cameraM > 0) || !(flightM > 0) || !(fps > 0) || !(slow > 0)) return null;
  const opts = { geo: { mPerPx: PLATE_WIDTH_M / px, cameraM, size }, flightM, slow };
  const base = fitMovement(list, opts);
  if (!base) return null;
  const tries = wobbles(list, fps, startErr(list, base.offs, size)).map((l) => fitMovement(l, opts)).filter(Boolean);
  const hb = spread(base, tries, 'hb'), ivb = spread(base, tries, 'ivb'), avgKmh = flightM / base.flightS * MS_TO_KMH;
  const sane = inRange(hb.cm, SANE.breakCm) && inRange(ivb.cm, SANE.breakCm) && inRange(avgKmh, SANE.pitchKmh);
  const offPath = scatterPx(base.offs) > OFF_PATH_PX;
  return { hb, ivb, dropCm: round(base.drop), avgKmh: round(avgKmh), flightS: base.flightS, balls: list.length, offPath, sane };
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
//  · 후보 가운데 누른 곳에 가장 가까운 것을 쓴다(더 밝은 등번호 · 단추가 옆에 있어도 사람이 누른 쪽)
export const BALL_RADIUS_M = 0.0365;
const MIN_CONTRAST = 25;   // 둘레 평균보다 이만큼(밝기 0~255) 이상 밝아야 공 후보
const SPREAD_K = 4;        // 둘레와의 차이가 흔들리는 정도(가운데값)의 몇 배를 넘어야 하나
const MAX_LONG = 3;        // 긴 쪽 / 짧은 쪽 폭이 이보다 크면 공이 아니다(많이 번진 공은 못 찾고 빨간 점이 된다)
const MIN_CELLS = 3;       // 한두 칸짜리 반짝임은 공이 아니다
const SIZE_RANGE = [0.4, 2];   // 계산한 공 반지름의 이 배수 안만 공(문턱 밑 가장자리가 빠져 작게 · 번져 크게 보인다)

// 홈플레이트 두 끝 사이 화면 길이(영상 px)
export const platePixels = (plate, size) => (plate ? length(delta(plate.p, plate.q, size)) : 0);

// 공이 홈 앞 aheadM = [가장 먼, 가장 가까운](m) 사이에 있을 때 보일 반지름 범위(영상 px) → [lo, hi] | null(홈플레이트 · 거리를 아직 모름)
//  · 공은 홈에서 멀수록 작다. 놓는 순간 = [flightM, flightM], 홈 도착 = [0, 0] — page 의 aheadOf
export function ballSizeRange({ platePx, cameraM, aheadM }) {
  if (!platePx || !(cameraM > 0) || !aheadM.every((a) => a >= 0)) return null;
  const geo = { mPerPx: PLATE_WIDTH_M / platePx, cameraM }, radius = (a) => BALL_RADIUS_M / pxScale(a, geo);
  return [radius(aheadM[0]) * SIZE_RANGE[0], radius(aheadM[1]) * SIZE_RANGE[1]];
}

// 사이 공이 홈 앞 몇 m 인가: 놓는 · 도착 시각 사이를 고른 빠르기로 나눈다(movement 와 같은 가정) — 두 순간을 아직 안 찍었으면 null
export function aheadAt(t, start, end, flightM) {
  if (!start || !end || !(end.t > start.t)) return null;
  const f = Math.min(1, Math.max(0, (t - start.t) / (end.t - start.t)));
  return flightM * (1 - f);
}

function luminance({ data, width, height }) {
  const lum = new Float32Array(width * height);
  for (let i = 0; i < lum.length; i++) lum[i] = (data[4 * i] + data[4 * i + 1] + data[4 * i + 2]) / 3;
  return lum;
}

// |값| 의 가운데값 — 밝기 차이는 0~255 라 칸 수 세기로 한 번에(정렬보다 빠르다)
function medianAbs(v) {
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
function brightBlobs(v, width, height, cut) {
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
  const half = Math.max(...cells.map((i) => v[i])) / 2;
  let sw = 0, sx = 0, sy = 0;
  for (const i of cells.filter((c) => v[c] >= half)) {
    const x = i % width, y = (i - x) / width;
    sw += v[i];
    sx += v[i] * (x + 0.5);
    sy += v[i] * (y + 0.5);
  }
  return { x: sx / sw, y: sy / sw, r: Math.sqrt(cells.length / Math.PI) };
}

const isBallShaped = (b, width, [minR, maxR]) => {
  const r = Math.sqrt(b.cells.length / Math.PI);
  return !b.edge && b.cells.length >= MIN_CELLS && r >= minR && r <= maxR && elongation(b.cells, width) <= MAX_LONG;
};

// img = ImageData(누른 곳 둘레를 잘라 온 것) · (tx, ty) = 그 안에서 누른 자리(px) · size = [lo, hi] 공 반지름 범위(px, ballSizeRange)
//  → { x, y, r }(px, 잘라 온 그림 기준) | null
export function findBall(img, tx, ty, size) {
  const { width, height } = img;
  const v = aboveSurround(luminance(img), width, height, Math.max(4, Math.round(2 * size[1])));
  const cut = Math.max(MIN_CONTRAST, SPREAD_K * medianAbs(v));
  const dist = (c) => Math.hypot(c.x - tx, c.y - ty);
  const balls = brightBlobs(v, width, height, cut)
    .filter((b) => isBallShaped(b, width, size))
    .map((b) => blobCenter(b.cells, v, width));
  return balls.sort((a, b) => dist(a) - dist(b))[0] || null;
}
