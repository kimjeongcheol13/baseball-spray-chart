// 동작 분석 — 엔진(MediaPipe)에게 그림을 더 잘 보여 주는 요령 세 가지. 다른 자세 엔진(MMPose · YOLO)이 쓰는 방법을 빌렸다
//  ① 확대(zoom): 첫 읽기에서 찾은 선수만 꼭 맞게 감싼 네모로 한 번 더 읽는다 — 멀리 작게 찍힌 선수를 크게 보여 준다
//  ② 거울(mirror): 같은 그림을 좌우로 뒤집어 한 번 더 읽고 두 답을 평균한다 — 두 번 잰 평균이라 덜 흔들린다.
//     두 답이 크게 다르면(왼쪽 · 오른쪽이 바뀜 · 다른 사람) 평균하지 않는다
//  ③ 살살 다듬기(gentle): 흔들림을 고르게 펴는 방법을 꼭대기(최고 속도)를 덜 깎는 것으로 바꾼다(Savitzky-Golay)
//  · 여기는 계산만 한다(화면 · 엔진을 모른다). 엔진에 넣고 읽는 일은 pose.js, 다듬기를 쓰는 곳은 analyze.js
export const BOOST = { zoom: true, mirror: true, gentle: true };

// ── ① 확대 ─────────────────────────────────────────────
// 새 네모가 지금 읽은 넓이의 이 비율보다 작을 때만 다시 읽는다(거의 같은 크기면 다시 읽어도 얻을 게 없다)
export const ZOOM_MAX_AREA = 0.6;

// 확대해 다시 읽을 만한가: box = 선수를 꼭 맞게 감싼 네모 · now = 지금 읽은 네모(없으면 화면 전체)
export function worthZoom(box, now) {
  const area = (r) => (r ? r.w * r.h : 1);
  return Boolean(box) && area(box) < area(now) * ZOOM_MAX_AREA;
}

// 확대한 네모를 사용자가 감싼 네모(region) 밖으로 못 나가게 자른다 — 일부러 뺀 사람이 다시 들어오지 않게
export function clampTo(box, region) {
  if (!region) return box;
  const x = Math.max(box.x, region.x), y = Math.max(box.y, region.y);
  const right = Math.min(box.x + box.w, region.x + region.w), bottom = Math.min(box.y + box.h, region.y + region.h);
  return { x, y, w: right - x, h: bottom - y };
}

// 다시 읽은 쪽을 쓸까: 선수를 찾은 장 수가 줄지 않았고, 처음 읽은 그 사람을 읽었으면 확대한 쪽
//  · 네모 안의 다른 사람(타자 뒤 포수)에게 붙으면 더 많이 찾고도 틀린다 · 잘라 읽은 뼈대가 38% 작게 잡힌 적도 있다(pose.js)
const SAME_SHARE = 0.6, SIZE_GAP = 1.4;   // 둘 다 찾은 장의 이 비율 넘게 같은 사람 · 몸통 크기 차이는 이 배수 안
export function keepZoomed(zoomed, first, aspect = 1) {
  if (zoomed.missing > first.missing) return false;
  const both = first.frames.map((f, k) => [f.image, zoomed.frames[k].image]).filter(([p, q]) => p && q);
  const same = both.filter(([p, q]) => samePerson(p, q, aspect) && sizeGap(p, q, aspect) < SIZE_GAP);
  return same.length >= both.length * SAME_SHARE;
}

// ── ② 거울 ─────────────────────────────────────────────
// MediaPipe 33개 관절에서 왼쪽 · 오른쪽 짝(눈 · 귀 · 입 · 팔 · 손 · 다리 · 발)
const PAIRS = [[1, 4], [2, 5], [3, 6], [7, 8], [9, 10], [11, 12], [13, 14], [15, 16], [17, 18], [19, 20],
  [21, 22], [23, 24], [25, 26], [27, 28], [29, 30], [31, 32]];
const SWAP = (() => {
  const to = [...Array(33).keys()];
  for (const [a, b] of PAIRS) { to[a] = b; to[b] = a; }
  return to;
})();

// 뒤집은 그림에서 찾은 관절 → 원래 그림 기준. 좌우가 바뀌므로 왼쪽 · 오른쪽 번호도 맞바꾼다
//  · image 좌표는 0~1 이라 x → 1 - x, world 좌표(골반 가운데가 0, 미터)는 x → -x
export const unmirrorImage = (lm) => SWAP.map((j) => ({ ...lm[j], x: 1 - lm[j].x }));
export const unmirrorWorld = (lm) => SWAP.map((j) => ({ ...lm[j], x: -lm[j].x }));

// 화면 좌표(0~1)의 거리. 가로가 긴 화면에서는 같은 0.1 이라도 가로가 더 길다 → aspect(가로 / 세로)를 곱한다
const gap = (p, q, aspect) => Math.hypot((p.x - q.x) * aspect, p.y - q.y);
const mid = (p, q) => ({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 });
const torsoOf = (p, aspect) => gap(mid(p[11], p[12]), mid(p[23], p[24]), aspect);
const FAR = 0.5;   // 두 답이 몸통 길이의 이 배수보다 멀면 「다르다」(골반 가운데 = 다른 사람 · 관절 하나 = 한쪽이 틀림)

// 두 답이 같은 사람인가(골반 가운데로 견준다)
export const samePerson = (a, b, aspect = 1) => gap(mid(a[23], a[24]), mid(b[23], b[24]), aspect) < torsoOf(a, aspect) * FAR;

// 두 답의 몸통 크기가 몇 배 다른가(1 = 같다)
function sizeGap(a, b, aspect) {
  const p = torsoOf(a, aspect), q = torsoOf(b, aspect);
  return Math.max(p, q) / Math.max(1e-6, Math.min(p, q));
}

// 한쪽 답이 몸통의 왼쪽 · 오른쪽을 바꿔 봤는가: 어깨 · 골반이 제 짝보다 반대쪽과 더 가깝다
//  · 이때 평균하면 어깨 · 골반이 한 점으로 쪼그라들어 회전이 엉뚱해진다
export function sidesSwapped(a, b, aspect = 1) {
  const far = (pairs) => pairs.reduce((sum, [i, j]) => sum + gap(a[i], b[j], aspect), 0);
  return [[11, 12], [23, 24]].some(([l, r]) => far([[l, r], [r, l]]) < far([[l, l], [r, r]]));
}

// 관절 하나: 잘 보이는 쪽을 더 믿어 평균한다(보임 값도 같은 무게 — 한쪽만 잘 본 관절이 「안 보임」이 되지 않게)
const weight = (p) => Math.max(0.01, p.visibility ?? 1);
function blendPoint(p, q) {
  const wp = weight(p), wq = weight(q), mix = (u, v) => (u * wp + v * wq) / (wp + wq), both = (k) => mix(p[k] ?? 0, q[k] ?? 0);
  return { ...p, x: both('x'), y: both('y'), z: both('z'), visibility: mix(p.visibility ?? 1, q.visibility ?? 1) };
}

// 엔진 답 두 개(원래 그림 · 뒤집은 그림, 한 사람씩) → 맞춘 답 하나. 엔진 답과 같은 모양 { landmarks, worldLandmarks }
//  · 한쪽만 사람을 찾았으면 찾은 쪽. 다른 사람을 잡았거나 왼쪽 · 오른쪽이 바뀌었으면 원래 그림 쪽
//  · 관절 하나만 멀리 다르면 그 관절은 잘 보이는 쪽(가운데는 둘 다 아닌 자리다). 화면 좌표로 정해 world 좌표에도 똑같이 쓴다
export function blendResults(plain, flipped, aspect = 1) {
  const has = (r) => Boolean(r && r.landmarks && r.landmarks.length && r.worldLandmarks && r.worldLandmarks.length);
  if (!has(flipped)) return plain;
  const image = unmirrorImage(flipped.landmarks[0]), world = unmirrorWorld(flipped.worldLandmarks[0]);
  if (!has(plain)) return { landmarks: [image], worldLandmarks: [world] };
  const seen = plain.landmarks[0];
  if (!samePerson(seen, image, aspect) || sidesSwapped(seen, image, aspect)) return plain;
  const reach = torsoOf(seen, aspect) * FAR;
  const choose = seen.map((p, j) => (gap(p, image[j], aspect) < reach ? blendPoint : weight(p) >= weight(image[j]) ? (u) => u : (_, v) => v));
  return {
    landmarks: [seen.map((p, j) => choose[j](p, image[j]))],
    worldLandmarks: [plain.worldLandmarks[0].map((p, j) => choose[j](p, world[j]))],
  };
}

// ── ③ 살살 다듬기 ───────────────────────────────────────
// 2차 Savitzky-Golay 평활: 앞뒤 r 칸에 2차 곡선을 맞춘 값. 고르게 펴는 가우시안과 달리 뾰족한 꼭대기를 덜 깎는다
//  · 잡음을 줄이는 정도가 가우시안(signal.js smooth)과 비슷해지게 반폭을 고른다: r = 3.5 × sigma 를 버림
//    (잡음 분산: sigma 1.2 는 가우시안 0.24 ↔ 9칸 0.26 · sigma 1 은 0.28 ↔ 7칸 0.33). 30fps 에서 9칸을 쓰면 짧은 봉우리를 오히려 더 깎았다
//  · 양 끝은 끝 값으로 채운다(signal.js smooth 와 같다)
export function smoothPeaks(values, sigma) {
  if (!(sigma > 0)) return values.slice();
  const r = Math.max(2, Math.floor(3.5 * sigma)), n = values.length;
  const norm = (2 * r - 1) * (2 * r + 1) * (2 * r + 3);
  const kernel = [];
  for (let k = -r; k <= r; k++) kernel.push((3 * (3 * r * r + 3 * r - 1 - 5 * k * k)) / norm);
  return values.map((_, i) => {
    let acc = 0;
    for (let k = -r; k <= r; k++) acc += values[Math.max(0, Math.min(n - 1, i + k))] * kernel[k + r];
    return acc;
  });
}
