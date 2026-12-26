// 「타자」로 둔 채 분석한 영상이 투구 영상인가 — page-analyze.js 가 투수로 바꿔 다시 읽는다
//  · pitchClue: 크게 잡힌 사람은 WIDE · APART 가 다 맞으면 'yes', 하나라도 아니면 'no'(타격 영상을 투수로 바꾸는 쪽이 더 나쁘다)
//    타격으로 계산된 투구 영상(불펜 · 시연 폰 4 · 슬로 17) 21개 중 20개 투구, 타격 116개(아마추어 · 시연 · 멀리 · 옆) 0개 (2026-12-18)
//    중계 8개 중 3개도 투구 — 타격으로 읽었을 때 이미 앞의 투수를 잡은 영상이다
//  · 멀리 찍힌 투수: 작게 잡혔거나 타자를 찾다 사람을 못 읽으면 'maybe' → 투수로 한 번 더 읽어 confirmsPitch 로 본다
//    작게 잡힌 사람은 임팩트 앞에 두 손 모음이 GRIP_MIN_FRAMES 칸 이상에서 분명할 때만 'no' — 폰은 작은 사람의 손이 흔들려 WIDE 가 0% 였다(2026-12-19)
//    노트북: 멀리 찍힌 투구 12개 중 8개 투구(전 0개) · 폰 2개 중 2개(전 0개), 멀리 찍힌 타격 38개 잘못 바꿈 2 → 0(KNEE 를 넣은 뒤) (2026-12-19)
//  · MIN_HEIGHT: 가까이 찍은 한 사람 — 타격 영상에서 심판 · 포수를 잡은 장면(화면 높이 0.26~0.31)은 손이 벌어져도 바로 바꾸지 않는다. 가까이 찍은 투수는 0.40 넘는다
//  · WIDE: 두 손목이 몸통 길이의 WIDE_GAP 배 넘게 벌어진 칸이 WIDE_SHARE 넘게 — 던지는 팔을 뒤로 뺀 자세(투구 3.8~34%, 가까운 타자 1.7% 이하)
//    투수로 읽은 것에서도: 멀리 찍힌 투수 4.9~20%, 타격 영상에서 잡힌 사람 1.3% 이하
//  · APART: 타격으로 찾은 임팩트 앞 GRIP_WINDOW_S 에 두 손이 모인(GRIP_GAP) 칸이 GRIP_SHARE_MAX 미만 — 타자는 치기 직전까지 방망이를 두 손으로 쥔다
//  · KNEE: 투수로 읽어 볼 때만 — 한쪽 무릎을 골반보다 높이 든 칸(위 KNEE_TOP 몫)이 있어야 한다(키킹)
//    멀리 찍힌 투수 7개 중 6개 0.30~0.55, 타자를 못 찾은 타격 영상에서 잡힌 사람(뒤 타석의 타자 · 공 던져 주는 아빠) −0.16 이하
//  · near: 발이 화면 밖인 칸이 FEET_OUT_SHARE 넘으면 투구로 보지 않는다(둘 다) — 카메라 바로 앞 심판 · 포수다(rules.js)
//  · squat(투수로 계산한 경고): 쪼그려 앉은 사람 = 포수 — 뒤에서 찍은 타격 영상에서 공을 돌려주는 포수는 손이 크게 벌어진다(48%)
import { GRIP_GAP, FEET_OUT_SHARE } from './rules.js?v=21';
import { feetOut } from './landmarks.js?v=15';

const MIN_HEIGHT = 0.35;
const WIDE_GAP = 1.8, WIDE_SHARE = 0.03;
const GRIP_WINDOW_S = [0.3, 0.05], GRIP_SHARE_MAX = 0.5, GRIP_MIN_FRAMES = 4;
const KNEE_LIFT = 0, KNEE_TOP = 0.95;
const STEADY_TORSO = [0.7, 1.4];   // 몸통 길이가 가운데 값의 이 배 밖이면 잘못 잡힌 칸으로 보고 뺀다

const rank = (v, q) => v.slice().sort((a, b) => a - b)[Math.floor(v.length * q)];   // 작은 쪽부터 q 몫 자리 값
const mid = (v) => rank(v, 0.5);
const torsoOf = (l) => (l[23].y + l[24].y) / 2 - (l[11].y + l[12].y) / 2;
const gapOf = (l, aspect) => Math.hypot((l[15].x - l[16].x) * aspect, l[15].y - l[16].y) / torsoOf(l);
const heightOf = (l) => Math.max(...l.map((p) => p.y)) - Math.min(...l.map((p) => p.y));
const kneeOf = (l) => ((l[23].y + l[24].y) / 2 - Math.min(l[25].y, l[26].y)) / torsoOf(l);   // 높이 든 무릎이 골반 위로 몸통 몇 배 | 음수 = 아래

// 몸통 길이(어깨 → 골반 높이 차 · 앞으로 숙이면 짧아진다)가 고른 칸인가 — 관절이 튄 칸을 뺀다 | null(잡힌 칸이 없음)
function steadyTest(frames) {
  const all = frames.map((f) => f && f.image).filter((l) => l && torsoOf(l) > 0);
  if (!all.length) return null;
  const t = mid(all.map(torsoOf));
  return (l) => Boolean(l) && torsoOf(l) > STEADY_TORSO[0] * t && torsoOf(l) < STEADY_TORSO[1] * t;
}

// 임팩트(at 초) 앞 창에서 두 손이 모인 칸의 몫 { share(| null — 볼 칸이 없음), n(본 칸 수) }
function gripShare(clip, at, steady) {
  const [from, to] = GRIP_WINDOW_S;
  const gaps = clip.frames
    .map((f, i) => ({ l: f && f.image, t: clip.times[i] }))
    .filter(({ l, t }) => steady(l) && t >= at - from && t <= at - to)
    .map(({ l }) => gapOf(l, clip.aspect));
  return { share: gaps.length ? gaps.filter((g) => g < GRIP_GAP).length / gaps.length : null, n: gaps.length };
}

// 사람 크기 · 손 벌림 · 무릎 들기 · 발이 화면 밖인 칸 · 임팩트 앞 손 모음 | null(볼 칸이 없음)
function featuresOf(clip, bat) {
  const steady = steadyTest(clip.frames);
  if (!steady) return null;
  const poses = clip.frames.map((f) => f && f.image).filter(steady);
  return {
    height: mid(poses.map(heightOf)),
    wide: poses.filter((l) => gapOf(l, clip.aspect) > WIDE_GAP).length / poses.length,
    knee: rank(poses.map(kneeOf), KNEE_TOP),
    near: poses.filter(feetOut).length / poses.length > FEET_OUT_SHARE,
    grip: bat ? gripShare(clip, clip.times[bat.events.unshifted], steady) : { share: null, n: 0 },
  };
}

// 작게 잡힌 사람이 임팩트 앞에 방망이를 두 손으로 쥐었다(충분한 칸에서) — 타자 그대로
//  · 작게 잡히면 손이 흔들려 WIDE 가 안 잡힌다(폰: 멀리 찍힌 투수 0%) → 손 모음이 분명할 때만 투수로 읽어 보지 않는다
const batterGrip = (grip) => grip.n >= GRIP_MIN_FRAMES && grip.share >= GRIP_SHARE_MAX;
// 크게 잡힌 사람: 팔을 뒤로 뺀 칸이 있고(WIDE) 임팩트 앞에 두 손이 떨어져 있다(APART)
const throwsApart = (f) => f.wide > WIDE_SHARE && f.grip.share !== null && f.grip.share < GRIP_SHARE_MAX;

// clip = 읽은 포즈 { frames, times(초), aspect } · bat = 같은 포즈를 타격으로 계산한 analyzeMotion 결과
//  → 'yes'(투구) · 'maybe'(작게 찍혔거나 사람을 못 읽음 — 투수로 읽어 confirmsPitch 로 본다) · 'no'
export function pitchClue(clip, bat) {
  if (!clip.times) return 'no';
  if (!bat || !bat.ok) return bat && bat.reason === 'short' ? 'no' : 'maybe';   // 읽은 칸이 너무 적으면 투수로 읽어도 같다
  const f = featuresOf(clip, bat);
  if (!f) return 'maybe';
  if (f.near) return 'no';
  if (f.height < MIN_HEIGHT) return batterGrip(f.grip) ? 'no' : 'maybe';
  return throwsApart(f) ? 'yes' : 'no';
}

// 'maybe' 영상을 투수로 읽은 것(clip)과 그 계산(pitch)이 투구인가 — 계산이 되고, 팔을 뒤로 뺐고, 무릎을 골반 위로 들었고, 카메라 앞 심판 · 포수가 아니다
export function confirmsPitch(clip, pitch) {
  const f = pitch && pitch.ok ? featuresOf(clip, null) : null;
  return Boolean(f) && f.wide > WIDE_SHARE && f.knee > KNEE_LIFT && !f.near && !pitch.quality.notes.includes('squat');
}
