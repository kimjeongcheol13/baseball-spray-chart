// 「타자」로 둔 채 분석한 영상이 투구 영상인가 — page-analyze.js 가 투수로 바꿔 다시 읽는다
//  · 셋 다일 때만 투구로 본다. 하나라도 아니면 그대로 둔다(타격 영상을 투수로 바꾸는 쪽이 더 나쁘다)
//    타격으로 계산된 투구 영상(불펜 · 시연 폰 4 · 슬로 17) 21개 중 20개 투구, 타격 116개(아마추어 · 시연 · 멀리 · 옆) 0개 (2026-12-18)
//    중계 8개 중 3개도 투구 — 타격으로 읽었을 때 이미 앞의 투수를 잡은 영상이다
//  · MIN_HEIGHT: 가까이 찍은 한 사람 — 타격 영상에서 심판 · 포수를 잡은 장면(화면 높이 0.26~0.31)은 손이 벌어져도 뺀다. 가까이 찍은 투수는 0.40 넘는다
//  · WIDE: 두 손목이 몸통 길이의 WIDE_GAP 배 넘게 벌어진 칸이 WIDE_SHARE 넘게 — 던지는 팔을 뒤로 뺀 자세(투구 3.8~34%, 가까운 타자 1.7% 이하)
//  · APART: 타격으로 찾은 임팩트 앞 GRIP_WINDOW_S 에 두 손이 모인(GRIP_GAP) 칸이 GRIP_SHARE_MAX 미만 — 타자는 치기 직전까지 방망이를 두 손으로 쥔다
import { GRIP_GAP } from './rules.js?v=13';

const MIN_HEIGHT = 0.35;
const WIDE_GAP = 1.8, WIDE_SHARE = 0.03;
const GRIP_WINDOW_S = [0.3, 0.05], GRIP_SHARE_MAX = 0.5;
const STEADY_TORSO = [0.7, 1.4];   // 몸통 길이가 가운데 값의 이 배 밖이면 잘못 잡힌 칸으로 보고 뺀다

const mid = (v) => v.slice().sort((a, b) => a - b)[Math.floor(v.length / 2)];
const torsoOf = (l) => (l[23].y + l[24].y) / 2 - (l[11].y + l[12].y) / 2;
const gapOf = (l, aspect) => Math.hypot((l[15].x - l[16].x) * aspect, l[15].y - l[16].y) / torsoOf(l);
const heightOf = (l) => Math.max(...l.map((p) => p.y)) - Math.min(...l.map((p) => p.y));

// 몸통 길이(어깨 → 골반 높이 차 · 앞으로 숙이면 짧아진다)가 고른 칸인가 — 관절이 튄 칸을 뺀다 | null(잡힌 칸이 없음)
function steadyTest(frames) {
  const all = frames.map((f) => f && f.image).filter((l) => l && torsoOf(l) > 0);
  if (!all.length) return null;
  const t = mid(all.map(torsoOf));
  return (l) => Boolean(l) && torsoOf(l) > STEADY_TORSO[0] * t && torsoOf(l) < STEADY_TORSO[1] * t;
}

// 임팩트(at 초) 앞 창에서 두 손이 모인 칸의 몫 | null(볼 칸이 없음)
function gripShare(clip, at, steady) {
  const [from, to] = GRIP_WINDOW_S;
  const gaps = clip.frames
    .map((f, i) => ({ l: f && f.image, t: clip.times[i] }))
    .filter(({ l, t }) => steady(l) && t >= at - from && t <= at - to)
    .map(({ l }) => gapOf(l, clip.aspect));
  return gaps.length ? gaps.filter((g) => g < GRIP_GAP).length / gaps.length : null;
}

// clip = 읽은 포즈 { frames, times(초), aspect } · bat = 같은 포즈를 타격으로 계산한 analyzeMotion 결과
export function looksLikePitch(clip, bat) {
  if (!bat || !bat.ok || !clip.times) return false;
  const steady = steadyTest(clip.frames);
  if (!steady) return false;
  const poses = clip.frames.map((f) => f && f.image).filter(steady);
  if (mid(poses.map(heightOf)) < MIN_HEIGHT) return false;
  const wide = poses.filter((l) => gapOf(l, clip.aspect) > WIDE_GAP).length / poses.length;
  const grip = gripShare(clip, clip.times[bat.events.main], steady);
  return wide > WIDE_SHARE && grip !== null && grip < GRIP_SHARE_MAX;
}
