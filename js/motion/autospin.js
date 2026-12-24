// 동작 분석 — 회전수 자동 측정(베타): 저절로 찾은 던진 공(autopitch.js)을 프레임마다 잘라, 같은 모양이 다시 보이는 간격으로 회전수를 낸다 (순수 함수)
//  · 공 조각을 같은 크기로 맞춰 견준다: 간격 L 장마다 얼마나 닮았나(정규화 상관)를 평균 내고, 가장 닮은 L 이 한 바퀴
//  · 공 가운데가 1~2px 어긋나도 되게, 견줄 때 조금씩 밀어 가장 닮은 자리로 본다
//  · 실밥이 보여야 잰다: 공 지름 MIN_BALL_PX 이상 · 초당 MIN_FPS 장 이상. 아니면 숫자를 만들지 않고 까닭만 돌려준다
//  · 야구공 실밥은 반 바퀴마다 거의 같아 보이는 방향이 있다 — 그러면 반 바퀴를 한 바퀴로 봐 두 배로 나온다. 영상만으로는 못 가른다(화면 글로 알린다)
import { SANE } from './experiments.js?v=12';

export const PATCH = 24;          // 공 조각을 이 칸 수(가로 · 세로)로 맞춘다
const CROP_OF_BALL = 1.5;         // 잘라 올 네모 = 공 지름 × 이만큼(밀어 볼 여유)
const DISC = 0.42;                // 견주는 둥근 안쪽(조각 폭 비율 반지름) — 공 가장자리 · 배경은 뺀다
const SHIFT = 2;                  // 견줄 때 밀어 보는 칸(±)
export const MIN_BALL_PX = 14;    // 이보다 작으면 실밥이 안 보인다
export const MIN_FPS = 120;       // 이보다 느리면 한 바퀴가 몇 장 안 돼 놓친다
const RPM = [600, 3600];          // 찾는 회전수(커브 · 직구 — SANE.rpm 안)
const MIN_PAIRS = 4;              // 간격 L 로 견준 짝이 이만큼은 있어야 그 L 을 믿는다
const MIN_LIKE = 0.35;            // 한 바퀴 뒤 조각끼리 이만큼은 닮아야 한다
const MIN_PEAK = 0.12;            // 둘레 간격들보다 이만큼은 더 닮아야 한 바퀴다

// 밝기 그림(lum, width)에서 (cx, cy) 둘레 공 조각 → Float32Array(PATCH²) · 지름 d px 를 PATCH × (1/CROP) 칸에 맞춘다(겹선형)
export function cropBall(lum, width, height, cx, cy, d) {
  const out = new Float32Array(PATCH * PATCH), side = d * CROP_OF_BALL, step = side / PATCH;
  for (let j = 0; j < PATCH; j++) {
    for (let i = 0; i < PATCH; i++) {
      const x = Math.min(width - 1.001, Math.max(0, cx - side / 2 + (i + 0.5) * step));
      const y = Math.min(height - 1.001, Math.max(0, cy - side / 2 + (j + 0.5) * step));
      const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0, k = y0 * width + x0;
      out[j * PATCH + i] = (lum[k] * (1 - fx) + lum[k + 1] * fx) * (1 - fy) + (lum[k + width] * (1 - fx) + lum[k + width + 1] * fx) * fy;
    }
  }
  return out;
}

// 둥근 안쪽 칸들(밀어도 조각 밖으로 안 나가게 SHIFT 만큼 안쪽)
const INNER = (() => {
  const list = [], c = (PATCH - 1) / 2, r = DISC * PATCH;
  for (let j = SHIFT; j < PATCH - SHIFT; j++) for (let i = SHIFT; i < PATCH - SHIFT; i++) if (Math.hypot(i - c, j - c) <= r) list.push(j * PATCH + i);
  return list;
})();

// a 의 안쪽과 b 를 (dx, dy) 민 자리의 정규화 상관(-1~1)
function ncc(a, b, dx, dy) {
  let sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0;
  const off = dy * PATCH + dx, n = INNER.length;
  for (const k of INNER) { const x = a[k], y = b[k + off]; sa += x; sb += y; saa += x * x; sbb += y * y; sab += x * y; }
  const va = saa - sa * sa / n, vb = sbb - sb * sb / n;
  return va > 0 && vb > 0 ? (sab - sa * sb / n) / Math.sqrt(va * vb) : 0;
}

// 조금씩 밀어 본 가장 닮은 값
function like(a, b) {
  let best = -1;
  for (let dy = -SHIFT; dy <= SHIFT; dy++) for (let dx = -SHIFT; dx <= SHIFT; dx++) best = Math.max(best, ncc(a, b, dx, dy));
  return best;
}

// 간격 L 장마다 닮은 정도의 평균 | null(짝이 모자람)
function likeAt(patches, L) {
  const vals = [];
  for (let i = 0; i + L < patches.length; i++) vals.push(like(patches[i], patches[i + L]));
  return vals.length >= MIN_PAIRS ? vals.reduce((s, v) => s + v, 0) / vals.length : null;
}

// patches = 잇달은 프레임(빠짐없이)의 공 조각 · rate = 실제 초당 장 수(fps × 촬영 배수) · ballPx = 공 지름(영상 px)
//  → { rpm, low, high, frames(한 바퀴 장 수), sane } | { why: 'small' | 'slow' | 'short' | 'unclear' }
export function spinFromPatches(patches, { rate, ballPx }) {
  if (ballPx < MIN_BALL_PX) return { why: 'small' };
  if (rate < MIN_FPS) return { why: 'slow' };
  const lo = Math.max(2, Math.floor(rate * 60 / RPM[1])), hi = Math.ceil(rate * 60 / RPM[0]);
  const curve = [];
  for (let L = lo; L <= hi; L++) { const v = likeAt(patches, L); if (v !== null) curve.push({ L, v }); }
  if (curve.length < 3) return { why: 'short' };
  const top = curve.reduce((a, b) => (b.v > a.v ? b : a)), at = curve.indexOf(top);
  const around = curve.filter((c) => Math.abs(c.L - top.L) >= 2).map((c) => c.v).sort((a, b) => a - b);
  const base = around.length ? around[around.length >> 1] : -1;
  if (top.v < MIN_LIKE || top.v - base < MIN_PEAK || at === 0 || at === curve.length - 1) return { why: 'unclear' };
  const [a, b, c] = [curve[at - 1].v, top.v, curve[at + 1].v], bend = a - 2 * b + c;
  const L = top.L + (bend < 0 ? Math.max(-0.5, Math.min(0.5, (a - c) / (2 * bend))) : 0);   // 장 사이까지(포물선 꼭대기)
  const rpm = (frames) => rate * 60 / frames;
  const r10 = (v) => Math.round(v / 10) * 10, value = rpm(L);
  return {
    rpm: r10(value), low: r10(rpm(L + 0.5)), high: r10(rpm(L - 0.5)), frames: Math.round(L * 10) / 10,
    sane: value >= SANE.rpm[0] && value <= SANE.rpm[1],
  };
}
