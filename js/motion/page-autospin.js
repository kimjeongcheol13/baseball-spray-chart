// 동작 분석 화면 — 회전수 자동 재기: 저절로 찾은 던진 공(page-autoball.js)이 날아간 동안의 프레임을 빠짐없이 꺼내
//    원본 크기로 공을 잘라 autospin.js 에 넘긴다
//  · 찾은 공은 두 장에 하나쯤이라 그 사이는 이어서 자리를 어림하고, 잘라 온 둘레에서 공 덩어리를 다시 찾아 가운데로 맞춘다
//  · 120fps 이상 · 공이 크게 찍힌 영상만 — 아니면 까닭만 돌려준다(autospin.js why)
import { BALL_RADIUS_M, findBall, luminance } from './experiments.js?v=10';
import { MIN_BALL_PX, MIN_FPS, cropBall, spinFromPatches } from './autospin.js?v=6';
import { fastFileFps } from './pose.js?v=57';
import { pickedFps } from './fpsask.js?v=12';
import { fileFrames } from './autopitch.js?v=12';

const NOMINAL_HEIGHT_M = 1.8;    // 키를 모를 때 공 크기 어림에만 쓴다
const AROUND = 3;                // 공 지름의 이만큼 둘레를 잘라 온다(어림한 자리가 빗나간 만큼 다시 찾는다)
const RADIUS_FIT = [0.6, 1.6];   // 다시 찾는 공 반지름 범위(어림한 반지름 배수 — 번지면 커 보인다)
const MAX_FRAMES = 120;          // 이보다 길게는 안 읽는다(폰 시간)

const lerp = (a, b, u) => ({ x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u });

// 찾은 공들(on = 그 프레임 화면 그대로의 자리)을 시각 t 로 잇는다
function placeAt(balls, t) {
  const i = Math.max(1, balls.findIndex((b) => b.t >= t));
  const a = balls[i - 1], b = balls[Math.min(i, balls.length - 1)];
  return b.t > a.t ? lerp(a.on, b.on, Math.min(1, Math.max(0, (t - a.t) / (b.t - a.t)))) : a.on;
}

// 원본 영상에서 (cx, cy) 둘레를 잘라 공 조각을 만든다
function patchAt(image, g, cx, cy, d) {
  const side = Math.ceil(d * AROUND);
  Object.assign(g.canvas, { width: side, height: side });
  g.drawImage(image, cx - side / 2, cy - side / 2, side, side, 0, 0, side, side);
  const img = g.getImageData(0, 0, side, side), r = d / 2;
  const hit = findBall(img, side / 2, side / 2, [r * RADIUS_FIT[0], r * RADIUS_FIT[1]]);
  const c = hit || { x: side / 2, y: side / 2 };
  return cropBall(luminance(img), side, side, c.x, c.y, d);
}

// found = 찾은 던진 공 · k = 본 그림 ÷ 원본 크기 · clipHz = 분석한 초당 장 수 · read = page-autoball readFrames
//  → autospin.js spinFromPatches 결과 | null(도중에 멈췄다)
export async function spinOf({ balls }, { k, slow, clipHz, staturePx, heightM, blob, read }, shouldStop) {
  const fps = (await fastFileFps(blob).catch(() => null)) || pickedFps(blob) || clipHz, rate = fps * slow;   // 파일 fps 를 못 읽었으면 사람이 고른 값(fpsask.js)
  const ballPx = 2 * BALL_RADIUS_M * staturePx / (heightM || NOMINAL_HEIGHT_M) / k;
  if (rate < MIN_FPS || ballPx < MIN_BALL_PX) return spinFromPatches([], { rate, ballPx });
  const all = fileFrames(balls[0].t, balls[balls.length - 1].t, { fps, slow });
  const times = all.times.slice(0, MAX_FRAMES + 1), at = all.at.slice(0, MAX_FRAMES + 1);
  const g = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  let patches = [];
  await read({ times, at }, slow, () => {
    patches = [];
    return async (image, t) => {
      const p = placeAt(balls, t);
      patches.push(patchAt(image, g, p.x / k, p.y / k, ballPx));
    };
  }, shouldStop);
  return shouldStop() ? null : spinFromPatches(patches, { rate, ballPx });
}
