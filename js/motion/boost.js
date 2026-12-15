// 동작 분석 — 엔진(MediaPipe)에게 그림을 더 잘 보여 주는 요령 세 가지. 다른 자세 엔진(MMPose · YOLO)이 쓰는 방법을 빌렸다
//  ① 확대(zoom): 첫 읽기에서 찾은 선수만 꼭 맞게 감싼 네모로 한 번 더 읽는다 — 멀리 작게 찍힌 선수를 크게 보여 준다
//  ② 거울(mirror): 같은 그림을 좌우로 뒤집어 한 번 더 읽고 두 답을 맞춰 본다 — 한쪽 팔다리를 헷갈린 답을 다른 답이 잡아 준다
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

// 다시 읽은 쪽을 쓸까: 선수를 찾은 장 수가 줄지 않았으면 확대한 쪽
export const keepZoomed = (zoomed, first) => !zoomed.stopped && zoomed.missing <= first.missing;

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

const mid = (p, q) => ({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 });
const SAME_REACH = 0.5;   // 두 답의 골반 가운데가 몸통 길이의 이 배수 안이면 같은 사람으로 본다

// 두 답이 같은 사람인가(화면 좌표로 견준다)
export function samePerson(a, b) {
  const hipA = mid(a[23], a[24]), hipB = mid(b[23], b[24]);
  const torso = Math.hypot(hipA.x - mid(a[11], a[12]).x, hipA.y - mid(a[11], a[12]).y);
  return Math.hypot(hipA.x - hipB.x, hipA.y - hipB.y) < torso * SAME_REACH;
}

// 관절 하나: 잘 보이는 쪽을 더 믿어 평균한다
const weight = (p) => Math.max(0.01, p.visibility ?? 1);
function blendPoint(p, q) {
  const wp = weight(p), wq = weight(q), mix = (k) => ((p[k] ?? 0) * wp + (q[k] ?? 0) * wq) / (wp + wq);
  return { ...p, x: mix('x'), y: mix('y'), z: mix('z'), visibility: ((p.visibility ?? 1) + (q.visibility ?? 1)) / 2 };
}
const blendList = (a, b) => a.map((p, j) => blendPoint(p, b[j]));

// 엔진 답 두 개(원래 그림 · 뒤집은 그림, 한 사람씩) → 맞춘 답 하나. 엔진 답과 같은 모양 { landmarks, worldLandmarks }
//  · 한쪽만 사람을 찾았으면 찾은 쪽. 둘이 다른 사람을 잡았으면 원래 그림 쪽
export function blendResults(plain, flipped) {
  const has = (r) => Boolean(r && r.landmarks && r.landmarks.length && r.worldLandmarks && r.worldLandmarks.length);
  if (!has(flipped)) return plain;
  const mirrored = { landmarks: [unmirrorImage(flipped.landmarks[0])], worldLandmarks: [unmirrorWorld(flipped.worldLandmarks[0])] };
  if (!has(plain)) return mirrored;
  if (!samePerson(plain.landmarks[0], mirrored.landmarks[0])) return plain;
  return {
    landmarks: [blendList(plain.landmarks[0], mirrored.landmarks[0])],
    worldLandmarks: [blendList(plain.worldLandmarks[0], mirrored.worldLandmarks[0])],
  };
}

// ── ③ 살살 다듬기 ───────────────────────────────────────
// 2차 Savitzky-Golay 평활: 앞뒤 r 칸에 2차 곡선을 맞춘 값. 고르게 펴는 가우시안과 달리 뾰족한 꼭대기를 덜 깎는다
//  · 잡음을 줄이는 정도가 가우시안(signal.js smooth)과 비슷해지게 반폭을 고른다: r = 3.5 × sigma
//    (가우시안 sigma 1.2 의 잡음 분산 0.24 ↔ 2차 SG 9칸 0.26)
//  · 양 끝은 끝 값으로 채운다(signal.js smooth 와 같다)
export function smoothPeaks(values, sigma) {
  if (!(sigma > 0)) return values.slice();
  const r = Math.max(2, Math.round(3.5 * sigma)), n = values.length;
  const norm = (2 * r - 1) * (2 * r + 1) * (2 * r + 3);
  const kernel = [];
  for (let k = -r; k <= r; k++) kernel.push((3 * (3 * r * r + 3 * r - 1 - 5 * k * k)) / norm);
  return values.map((_, i) => {
    let acc = 0;
    for (let k = -r; k <= r; k++) acc += values[Math.max(0, Math.min(n - 1, i + k))] * kernel[k + r];
    return acc;
  });
}
