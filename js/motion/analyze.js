// 동작 분석 — 포즈 프레임 → 야구 지표 (순수 함수 · 화면 · 저장 · MediaPipe 를 모른다)
//  · 입력 frames[i] = { world, image } : world = 골반 중심 3D 좌표(미터, 추정), image = 화면 좌표(0~1). 못 찾은 프레임은 둘 다 null
//  · fps = 실제 시간 기준 초당 표본 수 (슬로모션 영상이면 표본 수 × 배속)
//  · times = 프레임마다의 실제 시각(초). 주면 간격이 고르지 않아도 맞게 잰다(timeaxis.js) — 없으면 fps 로 고른 간격
//  · 한 대의 카메라로 추정한 3D 라서 모든 값은 추정치다. 같은 위치에서 찍은 내 영상끼리 비교하는 용도
import { LM, sides, visible, squatting, feetOut, upsideDown } from './landmarks.js?v=15';
import { dist, mid, wrapDeg, jointAngle, yawDeg, tiltFromVertical, slotDeg } from './geometry.js?v=3';
import { fillGaps, unwrapGaps, smooth, derivative, argMax } from './signal.js?v=7';
import { BOOST, smoothPeaks } from './boost.js?v=1';
import { MIN_FPS, RIVAL_RATIO, RIVAL_GAP_S, MAX_SEPARATION, SPIN_MAX, LEGS_SEEN, GRIP_GAP, GRIP_SHARE, BAT_SIDE_GAP, BAT_STANCE_S, BAT_SWING_S,
  BAT_HELD_SHARE, BAT_HANDS_LOW, BAT_PLATE_GAP, BAT_BEHIND, FEET_OUT_SHARE, UPSIDE_SHARE, WRIST_SEEN_MIN, SWING_HAND_MIN, IMPACT_AFTER_HAND_S } from './rules.js?v=21';
import { timeAxis, asAxis } from './timeaxis.js?v=1';
import { framingOf, FRAMING_RULES } from './framing.js?v=26';

// 지표 계산 규칙의 판. 같은 영상에서 숫자가 달라지게 고치면 올린다 — 저장한 기록의 calc(없으면 1)와 견줘 다시 계산할 기록을 고른다
//  · 9: 앞 · 뒤에서 찍은 영상(투수 뒤 중계 · 타자 정면)은 최대 분리각 · 보폭 · 앞 거리를 비움(cameraView, 2026-12-13) — 투구 · 타격 모두
//  · 8: 팔 각도 = 공 놓기 전 0.05초의 가운데 값 · 서로 맞지 않거나 50fps 미만이면 비움(armSlot, 2026-12-13). 투구만 달라진다
//  · 7: 팔 각도를 포수 쪽에서 본 각으로(armSlot, 2026-12-13) — 앞으로 뻗은 거리를 빼고 옆 · 위로만 잰다. 투구만 달라진다
//  · 6: 초당 50프레임보다 느린 영상은 골반 · 몸통 회전 속도를 비운다(hideSlowSpin, 2026-12-10) — 투구 · 타격 모두
//  · 5: 좌우를 바꿔 잡은 프레임(분리각 90° 넘음)이 찾는 구간에 있으면 최대 분리각을 비운다(MAX_SEPARATION, 2026-12-10) —
//       투구 · 타격 모두 같은 계산이라 둘 다 올린다
//  · 4: 투구 릴리스를 손이 떨어지기 시작한 순간으로(backToTop, 2026-12-09) — 뒤에서 찍은 투구의 릴리스 순간 숫자
//       (팔 각도 · 릴리스 높이 · 앞쪽 거리 · 무릎 · 몸통 기울기)와 회전 피크를 찾는 구간이 달라진다.
//       타격은 그대로라 3 이면 예전 계산이 아니다(BAT_CALC_V)
//  · 3: 프레임마다의 실제 시각으로 계산(timeaxis.js, 2026-12-07) — 같은 그림이 두 장씩 든 영상은 속도가 절반으로,
//       그 밖의 영상도 실제 간격(59.94 등)을 써서 조금 달라진다
//  · 2: 뒤집힌 프레임 빼기(flipRuns, 2026-12-01)
//    (2026-12-02 빠른 회전 중 · 처음 · 끝 · 긴 빈칸 너머 뒤집힘까지 넓힘 — 실제 영상 80개 계열에서 숫자가 하나도 안 바뀌어 판은 그대로 둠.
//     올리면 영상 없이 숫자만 남은 기록이 모두 「예전 계산」이 되어 비교에서 빠진다)
//  · 10: 사람 몸으로 안 나오는 회전 속도(rules.js SPIN_MAX)는 비우고 신뢰도는 깎지 않음 · 두 발이 덜 벌어진 옆 영상에 「비스듬」 안내
//        (2026-12-13) — 투구 · 타격 모두
//  · 11: 초당 50프레임 미만 타격은 회전 방향을 임팩트 뒤까지 보고 · 타격 임팩트 후보가 둘이면 몸통이 더 돈 쪽(swingImpact)
//        (2026-12-13) — 타격만 달라진다. 투구는 10 이면 예전 계산이 아니다(PITCH_CALC_V)
//  · 12: 타격 임팩트 — 0.6배까지 느린 손 봉우리도 몸통이 SWING_TURN_MIN 이상 돌았으면 후보(2026-12-14). 타격만 달라진다
//  · 13: 선수를 크게 보고 다시 읽고 · 회전의 꼭대기를 덜 깎게 다듬는다(boost.js, 2026-12-16) — 투구 · 타격 모두
//    (2026-12-18 손목을 놓친 스윙은 몸통이 가장 빨리 돈 순간을 임팩트로(swingByTrunk) — 타격 영상 104개 중 1개만 달라져 판은 그대로 둠)
//    (2026-12-20 손목이 거의 안 보이면(rules.js WRIST_SEEN_MIN) 손 속도 · 순간 · 손목 숫자를 비움(wristHidden) — 덤프 160개 중 타자가 아닌 읽기 1개만 달라져 판은 그대로 둠.
//     그 전에 저장한 그런 기록은 다시 저장할 때까지 예전 숫자가 남는다)
//    (2026-12-23 스윙이 없는 타격 읽기는 숫자를 비움(noSwing) — 그런 읽기만 달라져 판은 그대로 둠)
//    (2026-12-28 구간 가운데나 순간 바로 뒤부터 끝까지 선수가 안 보이면 「낮음」(spread.js sightGap) — 숫자는 그대로라 판도 그대로 둠. 전에 저장한 기록은 다시 열 때 「낮음」이 된다)
//  · 14: 옆에서 찍은 타격의 임팩트를 손이 가장 빠른 때에서 IMPACT_AFTER_HAND_S 뒤로(impactAfterHand, 2026-12-24). 타격만 달라진다.
//        투구는 13 이면 예전 계산이 아니다(PITCH_CALC_V)
export const ANALYSIS_V = 14;
const BAT_CALC_V = 14;           // 타격 숫자가 마지막으로 달라진 판
const PITCH_CALC_V = 13;         // 투구 숫자가 마지막으로 달라진 판
// entry = 저장한 기록(mode) 또는 남긴 처방(motion_type)
const isBat = (entry) => entry.mode === 'bat' || entry.motion_type === 'batting';
export const oldCalc = (entry) => (entry.calc || 1) < (isBat(entry) ? BAT_CALC_V : PITCH_CALC_V);

const WINDOW_BEFORE_S = 0.5;    // 임팩트 · 릴리스 앞 이만큼에서 회전 피크를 찾는다
const WINDOW_AFTER_S = 0.15;
const IMPACT_TURN_S = 0.1;     // 타격 임팩트 후보 둘 중 고를 때 몸통이 돈 양을 보는 앞뒤 시간(swingImpact)
const SLOW_RIVAL_RATIO = 0.6;  // 이 비율까지 느린 손 봉우리도 임팩트 후보로 본다 — 몸통이 SWING_TURN_MIN 이상 돌았을 때만
const SWING_TURN_MIN = 60;     // 스윙이라고 볼 몸통 회전(°, 앞뒤 IMPACT_TURN_S) — 옆 스윙 84 · 133°, 흔들린 앞 · 뒤 영상 27 · 32°
//  · 실제 영상 3개로만 정한 값이다. 몸통이 42~59° 만 도는 스윙이면 마무리 손을 그대로 고른다(가짜 영상으로 확인)
const STILL_TRUNK = 300;       // 고른 손 봉우리 앞뒤 IMPACT_TURN_S 동안 몸통이 이보다(°/s) 느리면 스윙이 아니다(손목을 잘못 읽어 튄 것) — swingByTrunk
const SWING_TRUNK = 900;       // 그때 이만큼(°/s) 빨리 돈 곳이 있으면 그 순간을 임팩트로 — 철망 너머 스윙 1,181. 600 이면 스윙 없는 영상 셋이 바뀌었다
const STRIDE_LOOKBACK_S = 1.0;  // 앞발 착지는 이 구간 안에서 찾는다
const SMOOTH_S = 0.02;          // 평활 폭(실제 시간 초)
const MIN_FRAMES = 8;
export const MIN_VALID_RATIO = 0.5;
const PLANT_MIN_SPEED = 0.5;    // 앞발이 이보다 느리게만 움직였으면(다리 길이/초) 내딛지 않은 것으로 본다
const PLANT_STOP_RATIO = 0.2;   // 앞발 속도가 최대의 이 비율 아래로 떨어지면 착지
const MIN_ROTATION = 150;       // 골반 · 몸통 피크가 둘 다 이보다 느리면(°/s) 스윙 · 투구가 없는 구간으로 본다
const MAX_TURN = 2500;         // 골반선 · 어깨선이 이보다 빨리(°/s) 돈 것으로 나오면 인식 오류로 본다 (사람 몸의 한계를 넉넉히 넘는 값으로 잡은 가정 — 검증 필요)
const MAX_JUMP_RUN = 5;        // 연달아 이만큼 튀면 오류가 아니라 실제로 그 자세라고 보고 받아들인다
const FLIP_MAX_S = 0.5;        // 뒤집힌 구간은 이 길이(초)까지 찾아 뺀다
const FLIP_MIN_DEG = 45;       // 빈칸을 건넌 튐은 이만큼(°) 넘게 바뀌어야 뒤집힘 후보로 본다(고속 영상의 작은 흔들림은 빼려고)
const FLIP_GAP = 3;            // 프레임 번호 차이가 이보다 크면(빈 프레임 3개 이상) 긴 빈칸으로 본다
const FLIP_FAR_DEG = 90;       // 긴 빈칸 너머는 실제로 돈 것과 구별이 어려워 이만큼(°) 넘게 바뀐 것만 뒤집힘 후보로 본다(뒤집힘은 보통 180° 가까이)
                               //  · 84° 바뀐 것까지 잡으면 deGrom 골반에서 맞는 쪽을 지웠다(빈칸 9프레임, 2026-12-02)
// 팔 각도(armSlot) — 투구 57개(정답 릴리스 시각이 있는 중계 · 불펜 영상)에서 같은 투수끼리 값이 모이는지로 고름(2026-12-13):
//  60fps 12개(모두 한 투수)는 한 프레임이면 -4~73° 로 흩어졌고, 0.05초(+반 프레임) 가운데 값 + 흩어짐 30° 이하면 7개가 값을 내 6개가 34~59° ·
//  1개는 앱이 릴리스를 2프레임 일찍 짚어 -28°(릴리스 찾기 한계). 30fps 45개는 어떤 방법이든 같은 투수 안에서 ±40° 넘게 흩어졌다
const ARM_WINDOW_S = 0.05;     // 공 놓기 전 이 시간 안의 프레임으로 잰다 — 0.1초면 팔이 아직 어깨 아래에서 올라오는 프레임이 절반 넘게 섞였다
const ARM_MIN_FRAMES = 3;      // 쓸 만한 프레임이 이보다 적으면 비운다
const ARM_MAX_SPREAD = 30;     // 가운데 값에서 벗어난 정도(중앙 편차 × 2, °)가 이보다 크면 비운다
const ARM_RANGE = [-65, 75];   // MLB Statcast 실제 범위: 가장 낮은 언더핸드 약 -61° · 가장 높은 오버핸드 60° 안팎
// 카메라 방향(cameraView): 공 놓기 · 맞히기 전 이 시간 동안 화면 위 두 발 가로 거리 ÷ 몸통 길이의 가운데 값이 SIDE_VIEW_MIN 이상이면 옆
//  · 투구 69개 실측(2026-12-13): 옆에서 찍은 불펜 4개 1.39~2.02 · 투수 뒤 · 비스듬한 중계와 불펜 65개 0.03~0.35 가 대부분, 가장 큰 것 1.15
//    → 1.25 로 올리면 옆에서 찍은 대회 데모 투수2(1.0~1.25 사이)가 옆이 아님이 된다(12-13 확인). 1.15 인 중계 1개는 옆으로 남는다
//    · 타격은 뒤 · 포수 쪽 데모 영상 3개(0 개 옆)만 확인 — 옆에서 찍은 타격은 아직 실측 못 함
const VIEW_WINDOW_S = 0.15, SIDE_VIEW_MIN = 1.0, SIDE_CLEAR_MIN = 1.4;
const MIN_FOOT_SPAN = 0.2;     // 두 발목이 다리 길이의 이만큼도 안 벌어졌으면 「앞쪽」 방향을 정할 수 없다고 본다
const HAND_GAP_S = 0.2;        // 손목을 이만큼(초) 이상 놓쳤다가
const HAND_SETTLE_S = 0.15;    // 다시 잡은 뒤 이만큼은 위치가 흔들려 손 속도가 튄다
const SETTLE_KEEP = 0.6;       // 그때 다른 곳에 이 비율 넘는 봉우리가 있으면 그쪽을 임팩트 · 릴리스로 고른다 (가정 — 실제 영상 1개로 정함)
const RAISE_SHARE = 0.3;       // 투구: 손 속도의 이 비율 이상이 위쪽이면 팔을 올리는 봉우리로 본다(릴리스 때 손은 앞 · 아래로 간다)
const RAISE_SURE = 0.7;        // 이만큼 위쪽이면 뒤를 더 읽어 볼 만하다(raising)
const RAISE_KEEP = 0.5;        // 팔 올리기 → 릴리스: 릴리스 봉우리는 이 비율 이상 빨라야 한다
const RAISE_MIN_S = 0.12, RAISE_MAX_S = 0.5;   // 이 시간(초) 사이의 봉우리만 — 더 가까우면 같은 릴리스의 다음 순간(팔로스루)이다
const FALL_SHARE = 0.7;        // 투구: 손 속도의 이 비율 이상이 아래쪽이면 공을 놓고 팔이 떨어지는 봉우리로 본다
const FALL_MAX_S = 0.15;       // 그때 이 시간(초)까지만 앞으로 되돌린다
export const RAISE_TO_RELEASE_S = 0.33;        // 팔을 올리는 봉우리 → 릴리스 (투구 5개에서 0.30~0.36초)
export const TORSO = [LM.L_SHOULDER, LM.R_SHOULDER, LM.L_HIP, LM.R_HIP];

// 같은 릴리스면 늘 같은 자리부터 다시 읽을 구간(영상 시각 초, 실제 시간 × slow)
//  · 엔진은 앞 프레임을 이어 받아 매끄럽게 하므로, 읽기 시작한 자리가 다르면 같은 프레임도 값이 달랐다
//    (같은 투구 · 같은 릴리스: 구간 4.70초부터 612 · 638°/s, 0초부터 654 · 578°/s, 갤럭시 S22 2026-12-04)
//  · 시작을 grid 칸(영상 0초 기준)에 맞춰, 릴리스가 한두 프레임 달라도 대개 같은 구간이 나오게 한다
//    (칸 경계 가까이면 page-analyze settle 이 이웃 칸도 읽어 같은 규칙으로 고른다). 릴리스 앞 2.0~2.25초 · 뒤 0.25~0.5초를 읽는다
//  · 앞을 1초 남짓만 읽으면 엔진이 아직 자리를 못 잡아 0.6초 뒤에 가짜 손 속도 봉우리가 섰다(릴리스 6.65초를 6.08초로).
//    2초 넘게 읽은 5개 구간은 모두 6.65초를 찾았다 (중계 투구 영상 1개, 헤드리스 Chrome 2026-12-04 — 가정)
export const FIXED_READ = { before: 2.0, after: 0.5, grid: 0.25 };
const round6 = (t) => Math.round(t * 1e6) / 1e6;
//  · maxLen: 구간 길이 상한(영상 초). 슬로가 커도 이보다 길게 읽지 않는다(page-find rangeAround 와 같은 방식)
export function fixedReadRange(t, { slow = 1, duration = Infinity, maxLen = Infinity } = {}) {
  const k = Math.min(slow, maxLen / (FIXED_READ.before + FIXED_READ.after)), grid = FIXED_READ.grid * k;
  const start = Math.max(0, Math.floor(round6((t - FIXED_READ.before * k) / grid)) * grid);
  const end = Math.min(duration, start + (FIXED_READ.before + FIXED_READ.after) * k);
  return { start: round6(start), end: round6(end) };
}

const median = (xs) => { const s = xs.slice().sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : null; };
// 골반 · 몸통 회전의 평활: ③ 살살 다듬기(boost.js)가 켜져 있으면 꼭대기를 덜 깎는 쪽
//  · 손 · 앞발은 예전 평활(smoothSeries)을 쓴다 — 릴리스 · 던지는 손을 고르는 기준값이 그 모양에 맞춰져 있다.
//    손까지 바꾸면 정답이 있는 투구 읽기 129개에서 던지는 손 109 → 100개 · 릴리스 0.035초 안 81 → 63개로 나빠졌다(2026-12-16)
const soften = (values, sigma) => (BOOST.gentle ? smoothPeaks(values, sigma) : smooth(values, sigma));
const fail = (reason, extra = {}) => ({ ok: false, reason, ...extra });

// 프레임마다 값을 뽑아(없으면 null) 빈 곳을 잇고 평활한 시계열. 값이 하나도 없으면 null
function smoothSeries(frames, pick, sigma, unwrap = false) {
  const raw = frames.map(pick), filled = fillGaps(unwrap ? unwrapGaps(raw) : raw);   // 각도는 먼저 이어 붙이고 메운다(signal.js unwrapGaps)
  if (!filled) return null;
  return smooth(filled, sigma);
}

// a · b 프레임 사이 각도가 사람 몸이 돌 수 없을 만큼(MAX_TURN) 빨리 바뀌었는지 — 튐을 가르는 규칙은 여기 하나
const turnsTooFast = (values, a, b, span) => Math.abs(wrapDeg(values[b] - values[a])) / span(a, b) > MAX_TURN;

// k 번째 있는 프레임(idx[k])에서 앞으로 갈 수 있는 길 두 개: 그 자리에 멈춘 길 · 바로 앞 칸의 속도로 이어 가는 길
//  · 빠르게 도는 중에 뒤집히면 멈춘 길로는 「돌아왔다」를 못 본다 — 도는 사이 각도가 계속 바뀌어 돌아온 값이 처음 값과 멀어진다
//    (1000°/s 로 도는 중 4프레임 뒤집힘: 돌아온 값이 처음 값과 165° 벌어졌다, 2026-12-02 인공 각도)
//  · 이어 가는 길만 쓰면 흔들리는 구간에서 속도가 틀려 멀리 갈수록 빗나갔다(Cole 몸통 8프레임 뒤 177°) → 둘 다 본다
//  · 앞 칸이 없거나 그 칸이 한계를 넘게 튀었으면 멈춘 길 하나만
function pathsFrom(values, idx, k, axis) {
  const a = idx[k], p = idx[k - 1], still = () => values[a];
  if (p === undefined || turnsTooFast(values, p, a, axis.span)) return [still];
  const speed = wrapDeg(values[a] - values[p]) / axis.span(p, a);   // °/초
  return [still, (b) => values[a] + speed * axis.span(a, b)];
}
const offPath = (values, path, b) => Math.abs(wrapDeg(values[b] - path(b)));

// 뒤집힘의 앞 · 뒤 경계가 되는 튐(a → b): 바로 옆 프레임이면 MAX_TURN 규칙 그대로
//  · 빈칸을 건넜으면(FLIP_MAX_S 안) 빈칸 길이로 나누지 않고 한 칸 기준으로 본다(단 FLIP_MIN_DEG 이상).
//    나누면 빈칸 뒤 뒤집힘이 한계 안으로 들어왔다([-152, 빈칸, -23] 은 30fps 두 칸 사이 1935°/s)
//  · 빈칸 너머 실제로 크게 돈 것도 여기 걸리지만, 돌아오지 않으면 flipRuns 가 빼지 않는다
//  · 빈칸 앞 속도로 이어 가며 견주지 않는다: 뒤집힌 구간의 속도로 이으면 우연히 맞아 튐을 놓쳤다(deGrom 몸통, 2026-12-02)
function flipStep(values, a, b, axis) {
  if (turnsTooFast(values, a, b, axis.span)) return true;
  const d = Math.abs(wrapDeg(values[b] - values[a]));
  const least = Math.max(MAX_TURN * axis.step(a), FLIP_MIN_DEG, b - a > FLIP_GAP ? FLIP_FAR_DEG : 0);
  return b - a > 1 && axis.span(a, b) <= FLIP_MAX_S && d > least;
}

// 좌우 · 앞뒤가 몇 프레임 뒤집혔다 돌아온 구간 → 그 프레임 번호들
//  · 앞 값과만 견주면 안 된다: 뒤집힌 첫 프레임만 빠지고, 다음 프레임은 두 칸 사이로 나눠 재서 한계 안으로 들어와 남았다
//    (k1.mp4 골반 -152 → -23 · -12 · -11 · -10 → -104°: 남은 세 프레임이 앞쪽 피크를 978°/s 로 만들었다, 2026-12-01)
//  · 튀어 나갔다가 FLIP_MAX_S 안에 뒤집히기 전 길 쪽으로 다시 튀어 돌아와야 뺀다 — 빠르게 돌고 돌아오지 않는 실제 회전은 그대로 둔다
//  · 뒤집힌 쪽이 양옆(앞 · 뒤 구간)을 합친 것보다 길면 어느 쪽이 맞는지 모르므로 빼지 않는다(dropJumps 의 원래 규칙에 맡긴다)
//  · 영상 처음 · 끝에 붙은 뒤집힘은 돌아올 곳이 없다 → 경계가 빈칸으로 나눠도 한계를 넘는 튐(hard)이고 MAX_JUMP_RUN 프레임 이하면 뺀다
//    (빈칸을 건넌 flipStep 은 실제 회전에도 걸려, 돌아옴을 따지지 않는 끝에서는 실제 회전을 지웠다 — 리뷰, 2026-12-02)
//    (더 길게 잡으면 구간 처음 · 끝 바로 옆의 실제 스윙을 뒤집힘으로 보고 지웠다 — k2 몸통 처음 12프레임, Cole 몸통 끝 25프레임, 2026-12-02)
//  · ponytail: FLIP_MAX_S 보다 긴 뒤집힘은 실제 자세로 남긴다 — 그런 영상이 나오면 그 길이를 늘린다
function flipRuns(values, axis) {
  const idx = values.flatMap((v, i) => (v === null ? [] : [i]));
  const step = (k) => flipStep(values, idx[k - 1], idx[k], axis);
  const hard = (k) => turnsTooFast(values, idx[k - 1], idx[k], axis.span);
  const runEnd = (k) => { while (k + 1 < idx.length && !step(k + 1)) k++; return idx[k]; };
  const span = axis.steps(FLIP_MAX_S), out = [];
  const head = edgeStart(idx, step, hard, runEnd, out);
  let from = idx[head];   // 지금 구간(마지막 튐 뒤)의 첫 프레임
  for (let n = head + 1; n < idx.length; n++) {
    if (!step(n)) continue;
    const before = idx[n - 1], paths = pathsFrom(values, idx, n - 1, axis);
    const nearer = (j) => paths.some((path) => offPath(values, path, idx[j]) < offPath(values, path, idx[n]));
    let m = n + 1;   // 뒤집히기 전 길 쪽으로 다시 튀어 돌아온 자리
    while (m < idx.length && idx[m] - idx[n] <= span && !(step(m) && nearer(m))) m++;
    const back = m < idx.length && idx[m] - idx[n] <= span;
    const sides = (before - from + 1) + (back ? runEnd(m) - idx[m] + 1 : 0);
    if (back && idx[m] - idx[n] < sides) { out.push(...idx.slice(n, m)); n = m; continue; }
    const tail = idx.at(-1) - idx[n] + 1;   // 끝까지 뒤집힌 채: 짧으면 뺀다(edgeStart 와 같은 기준)
    if (m >= idx.length && hard(n) && tail <= MAX_JUMP_RUN && tail < before - from + 1) { out.push(...idx.slice(n)); break; }
    from = idx[n];
  }
  return out;
}

// 영상 처음에 붙은 뒤집힘: 첫 튐이 hard 이고, 그 앞(처음 구간)이 MAX_JUMP_RUN 프레임 이하이며 뒤 구간보다 짧으면 처음 구간을 out 에 넣는다
//  → 처음 구간을 뺐으면 그 뒤 첫 칸 번호(idx 안), 아니면 0
function edgeStart(idx, step, hard, runEnd, out) {
  let n = 1;
  while (n < idx.length && !step(n)) n++;
  const head = n < idx.length ? idx[n - 1] - idx[0] + 1 : Infinity;
  if (head > MAX_JUMP_RUN || !hard(n) || head >= runEnd(n) - idx[n] + 1) return 0;
  out.push(...idx.slice(0, n));
  return n;
}

// 앞 프레임에서 사람 몸이 돌 수 없는 만큼 튄 각도는 인식 오류(카메라 한 대라 좌우 · 앞뒤가 순간 뒤집힌다)로 보고 뺀다
//  → { values(뺀 자리는 null), jump(프레임별 뺐는지) }. 빼지 않으면 한 프레임 튄 것이 수천 °/s 피크로 잡힌다
//  · 먼저 튀었다 돌아온 구간을 통째로 빼고, 남은 것은 앞 값과 견줘 뺀다(돌아오지 않고 이어지면 실제 자세로 받아들인다)
// axisOrFps = 시간 축(timeaxis.js) 또는 초당 프레임 하나. 이 파일에서 숫자를 받는 곳은 모두 「초당 프레임」이다
export function dropJumps(values, axisOrFps) {
  const axis = asAxis(axisOrFps, values.length);
  const out = values.slice(), jump = values.map(() => false);
  for (const i of flipRuns(values, axis)) { out[i] = null; jump[i] = true; }
  let prevI = -1, run = 0;
  for (let i = 0; i < out.length; i++) {
    if (out[i] === null) continue;
    const tooFast = prevI >= 0 && turnsTooFast(out, prevI, i, axis.span);
    if (tooFast && run < MAX_JUMP_RUN) { out[i] = null; jump[i] = true; run++; continue; }
    prevI = i; run = 0;
  }
  return { values: out, jump };
}

// 골반선 · 어깨선의 수평 방향(도)과 각속도(도/초). jump = 튀어서 뺀 프레임 · jumps = 선마다 뺀 프레임
//  · keep = 앞선 계산의 jumps: 주면 튐을 다시 가리지 않고 그 프레임들만 뺀다 — 프레임을 바꾸지 않았으면 앞선 계산과 같은 값이 나온다
function rotationSeries(frames, sigma, axis, keep = null) {
  const raw = (a, b) => frames.map((f) => (visible(f.world, a, b) ? yawDeg(f.world[a], f.world[b]) : null));
  const yaw = (a, b, mask) => (mask ? keepOut(raw(a, b), mask) : dropJumps(raw(a, b), axis));
  const tidy = (values) => { const filled = fillGaps(unwrapGaps(values)); return filled && soften(filled, sigma); };
  const pelvis = yaw(LM.L_HIP, LM.R_HIP, keep && keep.pelvis), trunk = yaw(LM.L_SHOULDER, LM.R_SHOULDER, keep && keep.trunk);
  const pelvisYaw = tidy(pelvis.values), trunkYaw = tidy(trunk.values);
  if (!pelvisYaw || !trunkYaw) return null;
  return { pelvisYaw, trunkYaw, pelvisVel: derivative(pelvisYaw, axis.span), trunkVel: derivative(trunkYaw, axis.span),
    jump: pelvis.jump.map((j, i) => j || trunk.jump[i]), jumps: { pelvis: pelvis.jump, trunk: trunk.jump } };
}
const keepOut = (values, mask) => ({ values: values.map((v, i) => (mask[i] ? null : v)), jump: mask });

// 손 속도(m/초, 골반 기준) — 투구는 던지는 손목, 타격은 두 손목의 가운데
// 손 속도를 잴 점: 투구는 던지는 손목, 타격은 두 손목 가운데(하나만 보이면 그것). 안 보이면 null
function handPoint(f, mode, side) {
  const rear = visible(f.world, side.rear.wrist) ? f.world[side.rear.wrist] : null;
  if (mode === 'pitch') return rear;
  const lead = visible(f.world, side.lead.wrist) ? f.world[side.lead.wrist] : null;
  return rear && lead ? mid(rear, lead) : rear || lead;
}

function handSpeedSeries(frames, mode, side, sigma, axis) {
  const coord = (k) => smoothSeries(frames, (f) => { const p = handPoint(f, mode, side); return p ? p[k] : null; }, sigma);
  const x = coord('x'), y = coord('y'), z = coord('z');
  if (!x || !y || !z) return null;
  const vx = derivative(x, axis.span), vy = derivative(y, axis.span), vz = derivative(z, axis.span);
  return vx.map((_, i) => Math.hypot(vx[i], vy[i], vz[i]));
}

// 손 속도 가운데 위쪽으로 움직이는 몫(−1 = 똑바로 아래 ~ 1 = 똑바로 위). world 좌표의 y 는 아래로 갈수록 크다
function handRiseSeries(frames, mode, side, sigma, axis, handSpeed) {
  const y = smoothSeries(frames, (f) => { const p = handPoint(f, mode, side); return p ? p.y : null; }, sigma);
  return derivative(y, axis.span).map((v, i) => (handSpeed[i] > 0 ? -v / handSpeed[i] : 0));
}

// 손목을 HAND_GAP_S 이상 놓친 칸(메운 값이라 속도가 지어낸 것) + 다시 잡은 직후(HAND_SETTLE_S) 칸 → true
function shakyHandMask(frames, mode, side, axis) {
  const gap = axis.steps(HAND_GAP_S);
  const settle = axis.steps(HAND_SETTLE_S);
  const out = frames.map(() => false);
  let missing = 0;
  frames.forEach((f, i) => {
    if (!handPoint(f, mode, side)) { missing++; return; }
    if (missing >= gap) out.fill(true, i - missing, i + settle);
    missing = 0;
  });
  return out;
}

// 자동 임팩트 · 릴리스: 몸통을 찾은 프레임에서 손이 가장 빠른 순간 — 빈 프레임을 이어 붙인 자리는 속도가 튀기 쉽다
//  · 손목을 오래 놓쳤다 다시 잡은 직후의 봉우리는 다른 곳에 SETTLE_KEEP 배 넘는 봉우리가 있으면 버린다
//    (옆에서 찍은 투구 8초: 팔로스루에서 손목을 0.75초 놓친 뒤 다시 잡은 자리가 7.1 > 실제 릴리스 6.5 → 골반 184 · 몸통 306°/s 로 엉뚱, 2026-12-04)
//  · 다른 봉우리가 작으면 그대로 고른다 — 팔이 몸에 가려졌다 릴리스 직전에 나타나는 투구도 있다
function autoMain(handSpeed, valid, shaky, n) {
  const pick = (ok) => argMax(handSpeed.map((v, i) => (ok(i) ? v : null)), 2, n - 3);
  const best = pick((i) => valid[i]);
  if (best < 0 || !shaky[best]) return best;
  // 흔들린 칸 바로 뒤는 같은 릴리스 봉우리의 내리막일 수 있다 → 앞뒤보다 빠른 진짜 봉우리만 본다
  const peak = (i) => handSpeed[i] >= handSpeed[i - 1] && handSpeed[i] >= handSpeed[i + 1];
  const calm = pick((i) => valid[i] && !shaky[i] && peak(i));
  return calm >= 0 && handSpeed[calm] >= SETTLE_KEEP * handSpeed[best] ? calm : best;
}

// 타격 임팩트: 손이 가장 빠른 봉우리(main)와 겨루는 봉우리(rivalOf)가 있으면, 앞뒤 IMPACT_TURN_S 동안 몸통이 더 많이 돈 쪽
//  · 스윙을 마치고 배트를 내리는 손이 스윙만큼 빨랐다(둘 다 5.64, 옆 30fps 스윙 2026-12-13) — 그때 몸통은 거의 돌지 않는다
//  · 후보 기준은 rules.js RIVAL_RATIO · RIVAL_GAP_S(투구 릴리스 · 「후보가 둘」 알림과 같은 값)
//  · 그보다 느린 후보(SLOW_RIVAL_RATIO 이상)는 몸통이 SWING_TURN_MIN 이상 돌았을 때만 — 스윙 뒤 마무리 손이 스윙보다
//    빨랐다(스윙이 0.76배, 몸통 84° vs 29°). 그물 너머 앞 · 뒤 영상의 느린 후보는 27 · 32° 라 그대로 둔다(2026-12-14)
//  → { peak(고른 칸), byHand(손 봉우리로 골랐다 — 몸통으로 옮기지 않았다) }
function swingImpact(h, rot, main, axis, ok, valid) {
  const hand = swingByRival(h, rot, main, axis, ok), peak = swingByTrunk(rot, hand, axis, ok, valid);
  return { peak, byHand: peak === hand };
}

// 옆에서 찍은 타격의 임팩트: 손이 가장 빠른 칸(hand)에서 IMPACT_AFTER_HAND_S 뒤에 가장 가까운 칸
//  · 두 칸의 한가운데(예: 1.5칸 뒤)면 덜 옮기는 앞 칸
//  · 그 시각이 마지막 칸을 넘거나(반 칸까지는 마지막 칸으로 본다) 옮길 칸에 몸통이 안 보이면 옮기지 않는다
function impactAfterHand(hand, axis, valid) {
  const last = valid.length - 1, off = (k) => Math.abs(axis.span(hand, k) - IMPACT_AFTER_HAND_S);
  if (IMPACT_AFTER_HAND_S - axis.span(hand, last) > axis.step(last) / 2) return hand;
  let k = hand;
  while (k < last && off(k + 1) < off(k) - 1e-6) k++;
  return valid[k] ? k : hand;
}

function swingByRival(h, rot, main, axis, ok) {
  const rival = rivalOf(h, main, axis, ok, SLOW_RIVAL_RATIO);
  if (rival < 0) return main;
  const turn = trunkTurn(rot, axis, h.length);
  const rivalTurn = turn(rival);
  const strong = h[rival] >= RIVAL_RATIO * h[main] || rivalTurn >= SWING_TURN_MIN;
  return strong && rivalTurn > turn(main) ? rival : main;
}

// 고른 손 봉우리에서 몸통이 거의 안 돌았으면(STILL_TRUNK) 몸통이 가장 빨리 돈 곳(SWING_TRUNK 이상)으로 옮긴다
//  · 철망 너머 30fps 스윙: 스윙 0.3초 전 한쪽 손목이 허리로 튀어 손 5.7, 진짜 스윙은 손목을 놓쳐 2.0 → 0.4초 일찍 골랐다.
//    그때 몸통은 54°/s, 진짜 임팩트(2.77초)에서 1,181°/s(2026-12-18). 손목을 놓친 칸도 보아야 해서 몸통이 보인 칸(valid)만 거른다
//  · 그 앞뒤에서 손목을 놓쳤을(ok 가 아닌 칸) 때만 옮긴다 — 손목이 다 보였으면 손 봉우리를 믿는다
//  · 타격 영상 104개(확대 사본 포함) 중 바뀐 것은 이 영상과 스윙 없는 영상 하나뿐 → 계산 판(ANALYSIS_V)은 올리지 않았다(위 판 2 와 같은 까닭)
// ponytail: 30fps 는 몸통 꼭대기가 깎여(같은 스윙 120fps 1,027 → 30fps 730) 빠른 타자만 건진다. 느린 타자도 건지려면 fps 별 문턱으로
function swingByTrunk(rot, pick, axis, ok, valid) {
  const turn = rot.trunkVel.map(Math.abs), near = (k) => [axis.before(k, IMPACT_TURN_S), axis.after(k, IMPACT_TURN_S)];
  const still = argMax(turn, ...near(pick));
  if (still >= 0 && turn[still] >= STILL_TRUNK) return pick;
  const fastest = argMax(turn.map((v, i) => (valid[i] ? v : null)), 2, turn.length - 3);
  if (fastest < 0 || turn[fastest] < SWING_TRUNK) return pick;
  const [from, to] = near(fastest);
  const handsLost = turn.some((_, i) => i >= from && i <= to && !ok(i));
  return handsLost ? fastest : pick;
}

// k 앞뒤 IMPACT_TURN_S 동안 몸통이 돈 각도(°)를 재는 함수
function trunkTurn(rot, axis, n) {
  const yawAt = (i) => rot.trunkYaw[Math.max(0, Math.min(n - 1, i))];
  return (k) => Math.abs(yawAt(axis.after(k, IMPACT_TURN_S)) - yawAt(axis.before(k, IMPACT_TURN_S)));
}

// 앞뒤 2칸보다 빠른 손 속도 봉우리들 → 빠른 순
export function handPeaks(h) {
  const num = (v) => typeof v === 'number' && Number.isFinite(v), peaks = [];
  for (let k = 2; k < h.length - 2; k++) {
    if (num(h[k]) && [-2, -1, 1, 2].every((d) => !(h[k + d] > h[k]))) peaks.push(k);
  }
  return peaks.sort((a, b) => h[b] - h[a]);
}

// main 과 겨루는 봉우리(RIVAL_GAP_S 넘게 떨어진 가장 빠른 봉우리가 main 의 ratio(기본 RIVAL_RATIO) 이상) | -1. ok(k) 로 쓸 칸만 본다
export function rivalOf(h, main, axisOrFps, ok = () => true, ratio = RIVAL_RATIO) {
  const axis = asAxis(axisOrFps, h.length);
  const after = axis.after(main, RIVAL_GAP_S), before = axis.before(main, RIVAL_GAP_S);
  const far = (i) => i >= after || i <= before;
  const k = handPeaks(h).find((i) => ok(i) && far(i));
  return k !== undefined && h[k] >= ratio * h[main] ? k : -1;
}

// 투구 릴리스: main 보다 RIVAL_GAP_S 넘게 뒤에서 가장 빠른 봉우리가 main 의 RIVAL_RATIO 이상이면 그리로 옮기고, 거기서 다시 뒤를 본다
//  · 기준은 끝까지 main 의 RIVAL_RATIO — 옮긴 봉우리로 기준을 바꾸면 8 → 6.5 → 5.2 처럼 점점 느린 봉우리(팔로스루)까지 간다
//  · 와인드업 · 다리 들 때 손이 튄 봉우리는 실제 릴리스보다 먼저 온다. 봉우리 셋(와인드업 → 다리 들기 → 릴리스)이어도 릴리스까지 간다
//  · 「가장 늦은 봉우리」로 하면 릴리스 봉우리가 두 프레임 같은 값일 때 뒤 프레임으로 밀린다
//  · 중계 투구 8초 전체: 6.08초 손 7.9(다리 든 자세) vs 실제 릴리스 6.65초 손 7.7 — 영상 프레임으로 확인(헤드리스 Chrome 2026-12-05)
//  · 몸통 회전 빠르기로 가리려 했으나, 다리 들 때 몸이 옆으로 돌며 가짜 회전(−522°/s)이 잡혀 못 썼다. 찾기(scan.js)도 뒤 장면을 고른다
//  · 타격은 뒤 봉우리가 팔로스루일 수 있어 쓰지 않는다(analyzeMotion 이 투구만 부른다)
export function laterPeak(h, main, axisOrFps, ok = () => true) {
  const axis = asAxis(axisOrFps, h.length);
  const peaks = handPeaks(h);                                   // 빠른 순
  const fastestAfter = (at) => { const from = axis.after(at, RIVAL_GAP_S); return peaks.find((k) => ok(k) && k >= from); };
  let cur = main, k = main < 0 ? undefined : fastestAfter(main);
  while (k !== undefined && h[k] >= RIVAL_RATIO * h[main]) {
    cur = k;
    k = fastestAfter(cur);
  }
  return cur;
}

// 팔을 올리는 봉우리(main)면 바로 뒤 내려오는 봉우리 중 가장 빠른 곳으로 옮긴다. 아니거나 없으면 그대로
//  · 공을 놓기 0.3초쯤 앞에서 팔을 머리 쪽으로 올릴 때가 릴리스보다 빠르게 잡히는 영상이 있었다
//    (뒤에서 찍은 좌투수: 2.27초 손 9.1 위로 · 실제 릴리스 2.60초 근처 손 6.7 아래로, 헤드리스 Chrome 2026-12-08)
export function afterRaise(h, rise, main, axisOrFps, ok = () => true) {
  if (main < 0 || rise[main] < RAISE_SHARE) return main;
  const axis = asAxis(axisOrFps, h.length), from = axis.after(main, RAISE_MIN_S), to = axis.after(main, RAISE_MAX_S);
  const k = handPeaks(h).find((i) => i >= from && i <= to && ok(i) && rise[i] <= 0 && h[i] >= RAISE_KEEP * h[main]);
  return k === undefined ? main : k;
}

// 공을 놓은 뒤 팔이 다시 올라오는 봉우리(main)면 바로 앞(RAISE_MAX_S 안) 올라가지 않는 봉우리 중 가장 빠른 곳으로 되돌린다. 아니거나 없으면 그대로
//  · 같은 투수: 실제 릴리스 2.80초 손 7.6 아래로 · 3.17초 손 6.6 위로 → 3.17초를 골랐다(2026-12-08)
export function beforeRaise(h, rise, main, axisOrFps, ok = () => true) {
  if (main < 0 || rise[main] < RAISE_SHARE) return main;
  const from = asAxis(axisOrFps, h.length).before(main, RAISE_MAX_S);
  const k = handPeaks(h).find((i) => i >= from && i < main && ok(i) && rise[i] < RAISE_SHARE && h[i] >= RIVAL_RATIO * h[main]);
  return k === undefined ? main : k;
}

// 투구 릴리스: 가장 빠른 곳(first)에서 시작해 팔 올리기 · 와인드업 봉우리를 지나 실제 릴리스로
//  · 팔 올리기 뒤의 릴리스(direct)를 찾았으면 그 바로 뒤(RAISE_MAX_S 안)의 빠른 봉우리는 팔로스루로 본다.
//    그보다 뒤에 빠른 봉우리가 있으면 direct 는 와인드업(두 손을 머리 위로 올렸다 내림)이었다
//  · 끝까지 올라가는 봉우리뿐이면 그대로 둔다 — 손이 올라가며 놓는 투수(언더핸드)도 있다
function pitchRelease(h, rise, first, axis, ok) {
  const direct = afterRaise(h, rise, first, axis, ok), later = laterPeak(h, first, axis, ok);
  if (direct !== first && later <= axis.after(direct, RAISE_MAX_S)) return direct;
  return beforeRaise(h, rise, afterRaise(h, rise, later, axis, ok), axis, ok);
}

// 손이 크게 떨어지는 봉우리(peak)면 떨어지기 시작한 순간(손이 가장 높은 때)으로 되돌린다. 아니면 그대로
//  · 투수 뒤에서 찍으면 앞으로 뻗는 움직임은 작게 잡히고 공을 놓은 뒤 팔이 떨어질 때가 가장 빠르다 → 릴리스가 0.04~0.07초 늦게 잡혔다
//  · 투구 읽기 137개: 실제 릴리스와 한 프레임(0.035초) 안인 것 30 → 83개 · 0.1초 안이던 것이 벗어난 것은 없다(2026-12-09)
export function backToTop(rise, peak, axisOrFps) {
  if (peak < 0 || rise[peak] > -FALL_SHARE) return peak;
  const from = asAxis(axisOrFps, rise.length).before(peak, FALL_MAX_S);
  let k = peak;
  while (k > from && rise[k - 1] < 0) k--;
  return k;
}

// 타깃 쪽으로 도는 방향(+1 | -1): 구간 동안 골반이 실제로 돈 쪽
//  · late = 임팩트 뒤 구간 끝까지 본다(초당 MIN_FPS 미만 타격). 30fps 는 스윙이 4~5칸이라 임팩트가 한두 칸 이르면
//    구간 시작 ~ 임팩트가 거의 다 뒤로 감는 준비 동작이었고, 방향이 거꾸로 잡혀 최대 분리각이 0 이 됐다(옆 30fps 스윙, 2026-12-13).
//    투구 · 60fps 타격은 그대로 — 임팩트 · 릴리스 뒤까지 보면 투구 8개 · 60fps 타격 중계의 방향이 바뀌었다.
//    60fps 타격도 임팩트를 손으로 한두 칸 이르게 고르면 같은 0 이 나온다(알고 둔 빈틈 — 넓히려면 투구 · 타격 영상을 다시 재 볼 것)
function rotationDirection(rot, win, main, late) {
  const net = rot.pelvisYaw[late ? win.to : main] - rot.pelvisYaw[win.from];
  if (Math.abs(net) > 1) return Math.sign(net);
  const abs = rot.pelvisVel.map(Math.abs);
  return Math.sign(rot.pelvisVel[argMax(abs, win.from, win.to)]) || 1;
}

// 구간 안에서 가장 빠른 순간. 타깃 쪽 회전이 없었으면 null
function peakIn(values, win) {
  const i = argMax(values, win.from, win.to);
  return i >= 0 && values[i] > 0 ? i : null;
}

// i 번째 근처(±2 프레임)에서 필요한 관절이 다 보이는 프레임
function poseNear(frames, i, space, indexes) {
  for (const d of [0, -1, 1, -2, 2]) {
    const f = frames[i + d];
    if (f && visible(f[space], ...indexes)) return f[space];
  }
  return null;
}

// 화면 좌표의 점 — 가로세로 비율을 곱해 x · y 가 같은 단위가 되게 한다
const imagePoint = (lm, aspect) => ({ x: lm.x * aspect, y: lm.y, z: 0 });

function legLength(frames, space, leg, aspect) {
  const pt = space === 'image' ? (lm) => imagePoint(lm, aspect) : (lm) => lm;
  return median(frames.filter((f) => visible(f[space], leg.hip, leg.knee, leg.ankle))
    .map((f) => dist(pt(f[space][leg.hip]), pt(f[space][leg.knee])) + dist(pt(f[space][leg.knee]), pt(f[space][leg.ankle]))));
}

// 앞발 착지 프레임: 화면에서 앞 발목이 가장 빨리 움직인 뒤 멈춘 순간. 내딛지 않았거나 못 찾으면 null
function findPlant(frames, side, main, axis, aspect, sigma) {
  const leg = legLength(frames, 'image', side.lead, aspect);
  const pick = (k) => (f) => (visible(f.image, side.lead.ankle) ? imagePoint(f.image[side.lead.ankle], aspect)[k] : null);
  const x = smoothSeries(frames, pick('x'), sigma), y = smoothSeries(frames, pick('y'), sigma);
  if (!leg || !x || !y) return null;
  const vx = derivative(x, axis.span), vy = derivative(y, axis.span);
  const speed = vx.map((_, i) => Math.hypot(vx[i], vy[i]) / leg);
  const from = Math.max(0, main - axis.steps(STRIDE_LOOKBACK_S));
  const fastest = argMax(speed, from, main);
  if (fastest < 0 || speed[fastest] < PLANT_MIN_SPEED) return null;
  for (let i = fastest + 1; i <= main; i++) if (speed[i] < speed[fastest] * PLANT_STOP_RATIO) return i;
  return null;
}

// 앞발 착지 → { at: 프레임 | null, byAuto: 앱이 고른 릴리스 기준으로 찾았으면 true }
//  · 착지는 릴리스 · 임팩트와 따로 일어난다. 손으로 고른 순간 앞 1초에서 못 찾으면(고른 순간이 아직 내딛는 중 · 착지보다 앞 ·
//    그 1초에 발목이 가려짐 · 착지보다 1초 넘게 뒤)
//    앱이 고른 순간(auto) 기준으로 다시 찾는다 — 「착지 프레임 보기」가 꺼지지 않고, 착지가 고른 순간 뒤인지 화면에서 알릴 수 있다
//  · 이렇게 찾은 착지는 고른 순간보다 뒤일 수 있다. 착지 → 임팩트 사이를 재는 값(타격 머리 이동)에는 쓰지 않는다
function plantFor(frames, side, main, auto, axis, aspect, sigma) {
  const own = findPlant(frames, side, main, axis, aspect, sigma);
  if (own !== null || main === auto) return { at: own, byAuto: false };
  const other = findPlant(frames, side, auto, axis, aspect, sigma);
  return { at: other, byAuto: other !== null };
}

// 두 발목 사이 수평 거리의 최대(다리 길이 대비 %)
function strideRatio(frames, side, from, to) {
  const leg = legLength(frames, 'world', side.lead);
  let best = null;
  for (let i = from; i <= to; i++) {
    const w = frames[i].world;
    if (!visible(w, side.lead.ankle, side.rear.ankle)) continue;
    const a = w[side.lead.ankle], b = w[side.rear.ankle], d = Math.hypot(a.x - b.x, a.z - b.z);
    if (best === null || d > best) best = d;
  }
  return leg && best !== null ? (best / leg) * 100 : null;
}

// 착지(없으면 구간 시작) → 임팩트 사이 머리가 움직인 거리(다리 길이 대비 %)
function headMove(frames, side, from, main, aspect) {
  const a = poseNear(frames, from, 'image', [LM.NOSE]), b = poseNear(frames, main, 'image', [LM.NOSE]);
  const leg = legLength(frames, 'image', side.lead, aspect);
  if (!a || !b || !leg) return null;
  return (dist(imagePoint(a[LM.NOSE], aspect), imagePoint(b[LM.NOSE], aspect)) / leg) * 100;
}

// 임팩트 · 릴리스 순간의 손 위치 → { front, height } (다리 길이 대비 %, 못 재면 null)
//  · 손 = 투구는 던지는 손목, 타격은 두 손목의 가운데(배트 끝이 아니다). 기준점 = 앞 발목
//  · front = 손이 앞발보다 투수(타깃) 쪽으로 나간 거리(뒤 발목 → 앞 발목 수평 방향, 뒤쪽이면 −), height = 앞 발목보다 높은 정도
//  · 한 프레임 안의 좌표끼리만 잰다(world 좌표는 프레임마다 골반이 원점이라 다른 프레임끼리 견주면 안 된다)
//  · 높이는 앞 발목 · 손만 보이면 잰다. 앞 거리는 뒤 발목까지 보여야 잰다
function handSpot(frames, mode, side, main) {
  const { lead, rear } = side, hands = mode === 'pitch' ? [rear.wrist] : [rear.wrist, lead.wrist];
  const leg = legLength(frames, 'world', lead), w = poseNear(frames, main, 'world', [lead.ankle, ...hands]);
  if (!w || !leg) return { front: null, height: null };
  const foot = w[lead.ankle], hand = hands.length > 1 ? mid(w[hands[0]], w[hands[1]]) : w[hands[0]];
  const pct = (v) => (v / leg) * 100;
  return { front: handFront(w, foot, hand, rear.ankle, leg), height: pct(foot.y - hand.y) };
}

// 손이 앞 발목보다 앞(뒤 발목 → 앞 발목 수평 방향)으로 나간 거리(다리 길이 대비 %) · 뒤 발목이 안 보이거나 두 발이 붙었으면 null
function handFront(w, foot, hand, rearAnkle, leg) {
  if (!visible(w, rearAnkle)) return null;
  const fx = foot.x - w[rearAnkle].x, fz = foot.z - w[rearAnkle].z, span = Math.hypot(fx, fz);
  if (span < MIN_FOOT_SPAN * leg) return null;
  return (((hand.x - foot.x) * fx + (hand.z - foot.z) * fz) / span / leg) * 100;
}

// 던지는 쪽(수평 방향) = 두 발이 가장 넓게 벌어진 프레임의 뒤 발목 → 앞 발목 (from ~ main 사이, strideRatio 와 같은 잣대)
//  · 공 놓는 순간의 발목으로 정하지 않는다 — 뒤에서 찍으면 던지는 쪽이 깊이(z)라 그 순간 두 발 사이가 실제의 1/10 까지 줄어 잡혔다
//  · 가장 넓게 벌어져도 다리 길이의 MIN_FOOT_SPAN 이 안 되면 null
function throwHeading(frames, side, from, main, leg) {
  let best = null;
  for (let i = Math.max(0, from); i <= main; i++) {
    const w = frames[i].world;
    if (!visible(w, side.lead.ankle, side.rear.ankle)) continue;
    const h = { x: w[side.lead.ankle].x - w[side.rear.ankle].x, z: w[side.lead.ankle].z - w[side.rear.ankle].z };
    if (!best || Math.hypot(h.x, h.z) > Math.hypot(best.x, best.z)) best = h;
  }
  return best && Math.hypot(best.x, best.z) >= MIN_FOOT_SPAN * leg ? best : null;
}

// 회전 속도가 사람 몸으로 나오기 어려운 값인가(rules.js SPIN_MAX)
const spinTooFast = (m) => (m.pelvisPeak || 0) > SPIN_MAX.pelvis || (m.trunkPeak || 0) > SPIN_MAX.trunk;

// 화면 위 두 발목의 가로 거리 ÷ 화면 위 몸통 길이 · 몸통이 안 보이면 null
//  · 발목은 보임 정도를 따지지 않는다 — 투수 뒤 불펜 카메라는 발목 보임 정도가 0.1~0.3 이었지만 자리는 맞게 잡혔다

function stanceWidth(m, aspect) {
  if (!m || !visible(m, ...TORSO)) return null;
  const p = (k) => imagePoint(m[k], aspect);
  const torso = dist(mid(p(LM.L_SHOULDER), p(LM.R_SHOULDER)), mid(p(LM.L_HIP), p(LM.R_HIP)));
  return torso > 0 ? Math.abs(p(LM.L_ANKLE).x - p(LM.R_ANKLE).x) / torso : null;
}

// 카메라가 옆에서 찍었나 → 'side' | 'depth'(던지는 · 치는 방향의 앞 · 뒤 · 비스듬히, 중계 화면 등) | null(몸통이 안 보임)
//  · 임팩트 · 릴리스 전 VIEW_WINDOW_S 동안 stanceWidth 의 가운데 값으로 본다 — 엔진이 추정한 깊이(z)는 쓰지 않는다
//  · 옆이 아니면 내딛는 방향에 깊이가 섞여, 깊이에 기대는 숫자(최대 분리각 · 보폭 · 앞 거리)가 줄거나 뒤집혀 나왔다
//    (오승환 60fps 중계 10개: 분리각 5~9° · 앞 거리 -17~29% / 비스듬한 국제대회 중계: 앞 거리 -32~-84% — 공은 앞발보다 앞에서 놓는다)
//  · 옆으로 판정해도 SIDE_CLEAR_MIN 보다 좁으면 「비스듬」 안내(oblique)만 붙인다 — 숫자는 그대로 둔다
//    (2026-12-13: 옆에서 찍은 데모 투수2 1.18 · 뒤 비스듬한 중계 1.19 · 앞 비스듬한 연습 영상 1.15 — 두 발 간격 · 가장 벌어진 값 ·
//     두 발 높이 차로는 셋을 가를 수 없었다. 옆 불펜 4개는 1.39~2.02)
function cameraView(frames, main, axis, aspect) {
  const ws = [];
  for (let i = main; i >= 0 && axis.span(i, main) <= VIEW_WINDOW_S; i--) {
    const w = stanceWidth(frames[i].image, aspect);
    if (w !== null) ws.push(w);
  }
  if (!ws.length) return { view: null, oblique: false };
  const w = median(ws);
  return { view: w >= SIDE_VIEW_MIN ? 'side' : 'depth', oblique: w >= SIDE_VIEW_MIN && w < SIDE_CLEAR_MIN };
}

const blank = (m, keys) => ({ ...m, ...Object.fromEntries(keys.filter((k) => k in m).map((k) => [k, null])) });
// 앞 · 뒤에서 찍은 영상이면 깊이에 기대는 숫자를 비운다(cameraView)
const DEPTH_KEYS = ['maxSeparation', 'stride', 'releaseFront', 'contactFront', 'headMove'];   // 머리 이동도 앞으로 나간 만큼이 깊이 쪽이라 작게 나온다
const hideDepth = (m, view) => (view === 'depth' ? blank(m, DEPTH_KEYS) : m);

// 손목이 거의 안 보였으면(WRIST_SEEN_MIN) 비우는 숫자: 손목 위치로 재는 것 · 앱이 고른 순간에서 재는 자세(순간을 손 속도로 골랐다)
//  · 골반 · 몸통 회전, 꼬임, 보폭은 그대로 — 그 구간은 몸통이 가장 빨리 돈 때를 기준으로 잡는다(trunkAnchor)
const WRIST_KEYS = ['releaseFront', 'releaseHeight', 'contactFront', 'contactHeight', 'armAngle', 'elbowAtPlant'];
const MOMENT_KEYS = ['leadKnee', 'trunkTilt', 'headMove'];
//  · lost = 순간을 앱이 골랐다(사람이 정하지 않았다) — 그 순간의 자세도 비운다
const hideWrist = (m, blind, lost) => (blind ? blank(m, lost ? [...WRIST_KEYS, ...MOMENT_KEYS] : WRIST_KEYS) : m);

// 몸통이 보인 프레임 가운데 손목이 실제로(메우지 않고) 보인 몫 0~1
function wristSeenShare(frames, mode, side, valid) {
  const torso = frames.filter((_, i) => valid[i]);
  return torso.length ? torso.filter((f) => handPoint(f, mode, side)).length / torso.length : 0;
}

// 손목이 안 보여 손 속도로 순간을 못 고를 때 쓰는 기준 프레임: 몸통이 보인 칸에서 몸통이 가장 빨리 돈 때 · 없으면 -1
const trunkAnchor = (rot, valid, n) => argMax(rot.trunkVel.map((v, i) => (valid[i] ? Math.abs(v) : null)), 2, n - 3);

// 한 프레임의 팔 각도(포수 쪽에서 본 각, geometry.js slotDeg) · 어깨 · 손목이 안 보이면 null
function slotAt(f, side, ahead) {
  const w = f && f.world;
  return visible(w, side.rear.shoulder, side.rear.wrist) ? slotDeg(w[side.rear.shoulder], w[side.rear.wrist], ahead) : null;
}

// 릴리스 팔 각도 = 공 놓기 전 ARM_WINDOW_S 안 프레임들의 가운데 값. 못 믿으면 null(「잴 수 없음」)
//  · 던지는 팔은 공 놓는 순간 번져 잡혀, 바로 옆 프레임끼리도 각이 50~100° 뒤집힌다 — 한 프레임으로는 못 잰다
//  · 사람 팔로 나올 수 없는 각(ARM_RANGE 밖)은 인식 오류로 빼고, 남은 값이 ARM_MIN_FRAMES 개 미만이거나 서로 ARM_MAX_SPREAD 넘게 흩어지면 비운다
//  · 50fps 미만 영상은 비운다 — 공 놓는 순간을 한 프레임만 잘못 짚어도 30~60° 바뀌었다(회전 속도와 같은 MIN_FPS)
function armSlot(frames, side, from, main, axis) {
  const leg = legLength(frames, 'world', side.lead);
  if (!leg || axis.fps < MIN_FPS) return null;
  const ahead = throwHeading(frames, side, from, main, leg);
  if (!ahead) return null;
  const vals = [];
  // 반 프레임 여유 — 없으면 60fps 는 4프레임, 59.94fps · 실제 시각 영상은 소수점 반올림에 따라 3프레임이 된다
  for (let i = main; i >= 0 && axis.span(i, main) <= ARM_WINDOW_S + 0.5 / axis.fps; i--) {
    const v = slotAt(frames[i], side, ahead);
    if (v !== null && v >= ARM_RANGE[0] && v <= ARM_RANGE[1]) vals.push(v);
  }
  if (vals.length < ARM_MIN_FRAMES) return null;
  const mid = median(vals), spread = 2 * median(vals.map((v) => Math.abs(v - mid)));
  return spread <= ARM_MAX_SPREAD ? mid : null;
}

function postureMetrics(frames, mode, side, ev, win, aspect, axis) {
  const { lead, rear } = side;
  const at = (i, idx) => (i === null ? null : poseNear(frames, i, 'world', idx));
  const knee = at(ev.main, [lead.hip, lead.knee, lead.ankle]);
  const torso = at(ev.main, TORSO);
  const out = {
    stride: strideRatio(frames, side, win.from, win.to),
    leadKnee: knee ? jointAngle(knee[lead.hip], knee[lead.knee], knee[lead.ankle]) : null,
    trunkTilt: torso ? tiltFromVertical(mid(torso[LM.L_HIP], torso[LM.R_HIP]), mid(torso[LM.L_SHOULDER], torso[LM.R_SHOULDER])) : null,
  };
  const spot = handSpot(frames, mode, side, ev.main);
  if (mode === 'pitch') {
    const arm = at(ev.plant, [rear.shoulder, rear.elbow, rear.wrist]);
    out.elbowAtPlant = arm ? jointAngle(arm[rear.shoulder], arm[rear.elbow], arm[rear.wrist]) : null;
    out.armAngle = armSlot(frames, side, win.from, ev.main, axis);
    out.releaseFront = spot.front;
    out.releaseHeight = spot.height;
  } else {
    // 머리 이동 = 착지 → 임팩트. 고른 순간 기준으로 찾은 착지만 쓴다(앱 릴리스 기준 착지는 임팩트 뒤일 수 있다 — plantFor)
    out.headMove = headMove(frames, side, ev.plant !== null && !ev.plantByAuto ? ev.plant : win.from, ev.main, aspect);
    out.contactFront = spot.front;
    out.contactHeight = spot.height;
  }
  return out;
}

// 피크 순서. 이상적인 순서는 골반 → 몸통 → 손(몸 중심에서 바깥으로)
function sequenceOf(ev, axis) {
  const parts = [['pelvis', ev.pelvisPeak], ['trunk', ev.trunkPeak], ['hand', ev.handPeak]].filter(([, i]) => i !== null);
  const order = parts.slice().sort((a, b) => a[1] - b[1]).map(([k]) => k);
  const complete = parts.length === 3;
  return {
    order,
    proximalToDistal: complete ? ev.pelvisPeak <= ev.trunkPeak && ev.trunkPeak <= ev.handPeak : null,
    pelvisToTrunkMs: ev.pelvisPeak !== null && ev.trunkPeak !== null ? axis.span(ev.pelvisPeak, ev.trunkPeak) * 1000 : null,
    resolutionMs: 1000 / axis.fps,
  };
}

// 투구에서 고른 손(hand)이 글러브 손인가 — 그러면 엔진이 왼쪽 · 오른쪽을 바꿔 잡았거나 좌투 · 우투를 잘못 고른 것이다
//  · 투수는 글러브 팔을 먼저 당기고 던지는 팔이 뒤따른다 → 두 손을 각각 던지는 손으로 보고 릴리스를 찾아, 더 늦은 쪽이 던지는 손이다
//  · 순서로 모를 때는 글러브 손이 훨씬 빠른지 본다: 두 릴리스 사이가 HANDS_ORDER_S 안(같은 때로 본다 — 칸 수로 재면 60 · 120fps 판단이 갈린다) ·
//    HANDS_APART_S 넘게 떨어짐(한 손을 놓쳤거나 다른 동작) · 느린 손이 빠른 손의 HANDS_ALIKE 배도 안 됨(거의 가만히 있는 손의 떨림) ·
//    늦은 손이 이른 손보다 LATE_RISE 넘게 위로 움직임(공을 놓은 뒤 글러브를 드는 투수 — 던진 팔은 떨어진다)
//  · 투구 읽기 102개(우투 74 · 좌투 28)로 정했다: 우투는 옛 규칙 71 → 72개, 좌투(대부분 한 투수)는 3 → 19개를 맞힌다. 0.05초 · 0.7배 · 0.5~0.7 에서 결과가 같다(2026-12-16)
//  · 사용자가 릴리스를 직접 정해도 앱이 찾은 순간(auto)끼리 견준다 — 두 손을 같은 방법으로 찾은 값이라야 순서가 뜻이 있다
//  · 빠르기만 보면 안 되는 까닭: 같은 왼손 투수 영상에서 두 손 차이가 노트북 1.28배 · 폰 1.14배라 폰만 우투로 봤고(갤럭시 S22),
//    글러브 손이 더 빠르게 잡힌 우투를 좌투로 바꾼 영상도 있었다(2026-12-16)
//  · 타격은 두 손이 함께 움직여 보지 않는다
const HANDS_ORDER_S = 0.04, HANDS_APART_S = 0.5, HANDS_ALIKE = 0.7, LATE_RISE = 0.6, OTHER_HAND_MARGIN = 1.2;
function isGloveHand(hand, other, valid, axis) {
  // 몸통을 찾은 프레임 · 양 끝 2칸을 뺀 곳만 본다 — 손목이 가려 이어 붙인 자리는 속도가 튄다
  const usable = (v, i) => valid[i] && i >= 2 && i <= valid.length - 3 && Number.isFinite(v);
  const peak = (h) => Math.max(0, ...h.speed.filter(usable));
  const mine = peak(hand), theirs = peak(other);
  const [early, late] = hand.auto < other.auto ? [hand, other] : [other, hand];
  const apart = early.auto >= 0 ? axis.span(early.auto, late.auto) : 0;
  const ordered = apart >= HANDS_ORDER_S && apart <= HANDS_APART_S && late.rise[late.peak] - early.rise[early.peak] <= LATE_RISE;
  if (ordered && Math.min(mine, theirs) >= HANDS_ALIKE * Math.max(mine, theirs)) return late === other;
  return theirs > OTHER_HAND_MARGIN * mine;
}

// 타격 좌 · 우 → 'R' | 'L' | null(모름) — 준비 자세(읽기 시작 → 임팩트 BAT_SWING_S 전)만 본다
function batSide(frames, main, axis, view, aspect) {
  const to = axis.before(main, BAT_SWING_S);
  if (to < 0 || axis.span(0, to) < BAT_STANCE_S) return null;
  if (view === 'side') return sideBatSide(frames, to);
  return view === 'depth' ? depthBatSide(frames, to, aspect) : null;
}

// 옆에서 찍은 영상: 두 손이 가까운 어깨 = 뒤 어깨(rules.js BAT_SIDE_GAP)
function sideBatSide(frames, to) {
  const gaps = [];
  for (let i = 0; i <= to; i++) {
    const w = frames[i].world;
    if (!visible(w, LM.L_SHOULDER, LM.R_SHOULDER, LM.L_WRIST, LM.R_WRIST)) continue;
    const grip = mid(w[LM.L_WRIST], w[LM.R_WRIST]), width = dist(w[LM.L_SHOULDER], w[LM.R_SHOULDER]);
    if (width > 0) gaps.push((dist(grip, w[LM.L_SHOULDER]) - dist(grip, w[LM.R_SHOULDER])) / width);
  }
  const gap = median(gaps);
  return gap === null || Math.abs(gap) < BAT_SIDE_GAP ? null : gap > 0 ? 'R' : 'L';
}

// 앞 · 뒤에서 찍은 영상: 엔진이 왼쪽 · 오른쪽 이름을 뒤바꿔 잡아 이름을 안 쓴다(rules.js BAT_PLATE_GAP · BAT_BEHIND)
//  · 포수 뒤에서 찍은 게 분명할 때만 본다: 쥔 두 손이 골반보다 화면 오른쪽 = 홈플레이트가 오른쪽 = 우타
//  · 투수 쪽(앞)에서 찍은 영상은 사용자가 고른 대로 둔다 — 얼굴로 앞을 가리면 작게 찍힌 포수 뒤 타자를 앞으로 잘못 봤다
//  · 두 손을 모아 쥔 프레임만 본다. 손이 어깨보다 한참 낮으면(세트 자세 투수 · 심판) 타자가 아니라 보지 않는다
function depthBatSide(frames, to, aspect) {
  const poses = frames.slice(0, to + 1).map((f) => f.image).filter(Boolean);
  const held = poses.filter((p) => gripping(p, aspect));
  if (!held.length || held.length < BAT_HELD_SHARE * poses.length) return null;
  const s = stanceShape(held, aspect);
  if (s.handsLow > BAT_HANDS_LOW || Math.abs(s.plate) < BAT_PLATE_GAP) return null;
  return behindCatcher(s) ? (s.plate > 0 ? 'R' : 'L') : null;
}

// 쥔 준비 자세들의 가운데 값(모두 몸통 길이로 나눈다) — plate: 손의 가로 자리(골반 기준) · handsLow: 손이 어깨보다 낮은 정도
//  · faceZ: 코 − 두 귀 가운데의 깊이(음수 = 코가 카메라 쪽) · ears: 두 귀 사이 거리
function stanceShape(poses, aspect) {
  const rows = poses.map((p) => {
    const at = (i) => imagePoint(p[i], aspect);
    const shoulder = mid(at(LM.L_SHOULDER), at(LM.R_SHOULDER)), hip = mid(at(LM.L_HIP), at(LM.R_HIP));
    const grip = mid(at(LM.L_WRIST), at(LM.R_WRIST)), torso = dist(shoulder, hip);
    const earZ = ((p[LM.L_EAR].z || 0) + (p[LM.R_EAR].z || 0)) / 2;
    return {
      plate: (grip.x - hip.x) / torso, handsLow: (grip.y - shoulder.y) / torso,
      faceZ: (((p[LM.NOSE].z || 0) - earZ) * aspect) / torso, ears: dist(at(LM.L_EAR), at(LM.R_EAR)) / torso,
    };
  });
  return Object.fromEntries(['plate', 'handsLow', 'faceZ', 'ears'].map((k) => [k, median(rows.map((r) => r[k]))]));
}

// 포수 뒤에서 찍었나 — 타자는 투수를 봐 얼굴이 카메라 반대쪽이다(코가 귀보다 멀고 두 귀가 겹쳐 보인다)
const behindCatcher = ({ faceZ, ears }) => faceZ >= BAT_BEHIND.sureFace || (faceZ >= BAT_BEHIND.face && ears <= BAT_BEHIND.ears);

// 구간 [from, to] 에서 쪼그려 앉은 프레임의 비율(사람을 찾은 프레임만 센다) — 이게 절반을 넘으면 타자 · 투수 대신 포수를 읽은 것이다
//  · 포수 뒤 폰 영상: 엔진이 카메라 앞 포수를 잡아 몸통 1,566°/s · 신뢰도 「높음」이 나왔다(2026-12-14)
function squatShare(frames, from, to) {
  const seen = frames.slice(from, to + 1).filter((f) => f.image);
  return seen.length ? seen.filter((f) => squatting(f.image)).length / seen.length : 0;
}

// 구간 [from, to] 에서 발목이 보이는 정도(두 발목 중 잘 보이는 쪽)의 가운데 값 — 사람을 못 찾은 프레임은 뺀다. 아무도 없으면 1(판단 안 함)
function ankleSeen(frames, from, to) {
  const vis = (p, i) => (p[i] ? p[i].visibility ?? 1 : 0);
  const better = (p) => Math.max(vis(p, LM.L_ANKLE), vis(p, LM.R_ANKLE));
  const seen = frames.slice(from, to + 1).filter((f) => f.image).map((f) => better(f.image));
  return seen.length ? seen.sort((a, b) => a - b)[seen.length >> 1] : 1;
}

// 읽기 시작 → to 프레임 중 두 손목이 모인(방망이를 쥔) 프레임의 비율 — 사람을 못 찾은 프레임은 뺀다. 아무도 없으면 1(판단 안 함)
function gripShare(frames, to, aspect) {
  const seen = frames.slice(0, to + 1).filter((f) => f.image);
  return seen.length ? seen.filter((f) => gripping(f.image, aspect)).length / seen.length : 1;
}

// 읽은 프레임 중 test(뼈대) 가 맞는 프레임의 비율 — 사람을 못 찾은 프레임은 뺀다
function shareOf(frames, test) {
  const seen = frames.filter((f) => f.image);
  return seen.length ? seen.filter((f) => test(f.image)).length / seen.length : 0;
}

// 카메라 바로 앞 사람(심판 · 포수)을 읽었거나 그 사람과 엉켰다: 발이 화면 밖 · 거꾸로 선 칸이 많다(rules.js FEET_OUT_SHARE · UPSIDE_SHARE)
//  · 읽은 내내를 본다(pitchlike.js 와 같게) — 스윙 앞만 보면 심판 다리 · 타자 팔이 엉켜 잡힌 칸이 많아 back_20 을 놓쳤다
const nearCamera = (frames) => shareOf(frames, feetOut) > FEET_OUT_SHARE || shareOf(frames, upsideDown) > UPSIDE_SHARE;

// 두 손목 사이가 몸통(어깨 가운데 → 골반 가운데) 길이의 GRIP_GAP 배 안
function gripping(p, aspect) {
  const at = (i) => imagePoint(p[i], aspect);
  const torso = dist(mid(at(LM.L_SHOULDER), at(LM.R_SHOULDER)), mid(at(LM.L_HIP), at(LM.R_HIP)));
  return torso > 0 && dist(at(LM.L_WRIST), at(LM.R_WRIST)) < GRIP_GAP * torso;
}

// 타자가 아닌 사람을 읽었다고 보는 안내 — page-analyze 가 이때 구간 뒤쪽에서 타자를 다시 찾는다(legsHidden 은 다리가 가린 진짜 타자일 수도 있어 뺀다)
export const NOT_BATTER = ['squat', 'noGrip', 'blocked'];

// 고른 선수가 아닌 사람을 읽은 것 같으면 안내를 붙이고 신뢰도를 「낮음」으로(숫자는 그대로)
//  · squat: 쪼그려 앉은 사람(포수) — 타격 · 투구 모두
//  · noGrip: 타격인데 읽기 시작 → 스윙 직후(win.to)까지 방망이를 거의 안 쥐었다(옆 심판)
//    임팩트 앞 0.5초만 보면 한 손 팔로스루를 임팩트로 고른 타자가 걸리고, 끝까지 보면 스윙이 영상 맨 앞인 타자(친 뒤 방망이를 놓고 뛴다)가 걸린다
//  · blocked: noGrip 인데 카메라 바로 앞 심판 · 포수를 읽었거나 엉켰다(nearCamera) — 타자가 그 뒤에 가렸으면 감싸도 못 읽는다
//  · legsHidden: 타격에서 스윙 전 다리가 가렸거나 화면 밖(일어선 포수 · 카메라 앞 심판) — 투구 중계는 다리가 늘 잘려 쓰지 않는다
function playerDoubt(frames, mode, win, main, aspect) {
  if (squatShare(frames, win.from, main) > 0.5) return 'squat';
  if (mode === 'bat' && gripShare(frames, win.to, aspect) < GRIP_SHARE) return nearCamera(frames) ? 'blocked' : 'noGrip';
  return mode === 'bat' && ankleSeen(frames, win.from, main) < LEGS_SEEN ? 'legsHidden' : null;
}

// 선수가 작아 순간을 잘못 짚기 쉬운가. 세로로 찍은 영상은 높이가 길어 작아 보인다 → 짧은 변과 견준다
const tooTiny = (frames, aspect) => framingOf(frames, aspect)?.size / Math.min(1, aspect) < FRAMING_RULES.tiny;

function assessQuality(valid, jump, win, fps, metrics, otherHand = false) {
  const inWin = valid.slice(win.from, win.to + 1);
  const windowValid = inWin.filter(Boolean).length / inWin.length;
  const jumpRatio = jump.slice(win.from, win.to + 1).filter(Boolean).length / inWin.length;
  const noRotation = Math.max(metrics.pelvisPeak || 0, metrics.trunkPeak || 0) < MIN_ROTATION;
  const notes = [];
  if (noRotation) notes.push('noRotation');
  if (fps < MIN_FPS) notes.push('lowFps');
  if (windowValid < 0.9) notes.push('lowVisibility');
  if (jumpRatio > 0.1) notes.push('jumpy');
  if (spinTooFast(metrics)) notes.push('tooFast');   // 회전 속도는 비우므로(hideSpin) 신뢰도는 깎지 않는다
  if (otherHand) notes.push('otherHand');
  const level = noRotation || otherHand || windowValid < 0.7 || jumpRatio > 0.3 ? 'low' : notes.length ? 'mid' : 'high';
  return { level, notes, windowValid, jumpRatio, validRatio: valid.filter(Boolean).length / valid.length };
}

// 구간 [from, to] 에 사람 몸으로 안 되는 분리각(좌우를 바꿔 잡은 프레임)이 있는지 → true | false
function swappedIn(separation, from, to) {
  return separation.slice(from, to + 1).some((v) => Math.abs(v) > MAX_SEPARATION);
}

// 한 손(side)으로 찾은 임팩트 · 릴리스 → { speed(손 속도), rise(투구: 위쪽 몫 · 타격 null), first(가장 빠른 칸), peak(고른 봉우리), auto(고른 순간), byHand(타격: 손 봉우리로 골랐다) } | null(손목을 못 찾음)
function handEvent(frames, mode, side, sigma, axis, valid, rot) {
  const speed = handSpeedSeries(frames, mode, side, sigma, axis);
  if (!speed) return null;
  const shaky = shakyHandMask(frames, mode, side, axis), calm = (k) => valid[k] && !shaky[k];
  const first = autoMain(speed, valid, shaky, speed.length);
  const rise = mode === 'pitch' ? handRiseSeries(frames, mode, side, sigma, axis, speed) : null;
  if (!rise) {
    const { peak, byHand } = swingImpact(speed, rot, first, axis, calm, valid);
    return { speed, rise, first, peak, auto: peak, byHand };
  }
  const peak = pitchRelease(speed, rise, first, axis, calm);
  return { speed, rise, first, peak, auto: backToTop(rise, peak, axis), byHand: false };
}

// 타격인데 손이 스윙만큼 빠르지 않았다(rules.js SWING_HAND_MIN) → 앱은 임팩트를 고르지 않는다: 그 순간에 기댄 숫자를 모두 비우고 noSwing 을 단다
//  · events.main(움직임이 가장 빨랐던 칸)은 남긴다 — 화면이 처음 보여 줄 자리다. 사용자가 순간을 직접 정하면(eventIndex) 평소처럼 잰다
function unpicked(result) {
  const { quality, metrics } = result;
  const events = { ...result.events, noSwing: true, plant: null, plantByAuto: false, pelvisPeak: null, trunkPeak: null, handPeak: null };
  const sequence = { order: [], proximalToDistal: null, pelvisToTrunkMs: null, resolutionMs: metrics.sequence.resolutionMs };
  return { ...result, events, metrics: { ...blank(metrics, Object.keys(metrics)), sequence },
    quality: { ...quality, level: 'low', momentLost: true, notes: ['noSwing', ...quality.notes] } };
}

// mode = 'bat' | 'pitch' · hand = 'R' | 'L' · aspect = 영상 가로/세로 · eventIndex = 임팩트 · 릴리스 프레임을 직접 정할 때
//  · smoothScale: 평활 폭에 곱하는 배수(기본 1) · jumps: 앞선 계산 결과의 jumps(튀어서 뺀 프레임) · handIndex: 앞선 결과의 events.unshifted.
//    셋 다 흔들림 폭을 잴 때(spread.js)만 준다
export function analyzeMotion({ frames, mode, hand, fps, times = null, aspect = 1, eventIndex = null, smoothScale = 1, jumps = null, handIndex = null }) {
  const n = frames.length, side = sides(hand);
  if (n < MIN_FRAMES) return fail('short');
  const valid = frames.map((f) => visible(f.world, ...TORSO));
  if (valid.filter(Boolean).length / n < MIN_VALID_RATIO) return fail('noPose');

  const axis = timeAxis({ times, fps, n });
  // ponytail: 평활 폭은 표본 수 단위다(대표 초당 프레임 기준) — 간격이 크게 들쭉날쭉한 영상에서는 폭이 조금씩 달라진다.
  //   잡음을 거르는 폭이라 속도 · 시간 계산에는 영향이 없다. 문제되면 시간 단위 커널로 바꿀 것
  const sigma = Math.max(1, SMOOTH_S * axis.fps) * smoothScale;
  const rot = rotationSeries(frames, sigma, axis, jumps);
  const handOf = (s) => rot && handEvent(frames, mode, s, sigma, axis, valid, rot);
  const thrower = handOf(side);
  if (!thrower) return fail('noPose');

  const { speed: handSpeed, rise, first, peak: handPeak, auto, byHand } = thrower;
  const wristSeen = wristSeenShare(frames, mode, side, valid), blind = wristSeen < WRIST_SEEN_MIN;
  const lost = blind && eventIndex === null;   // 릴리스 · 임팩트를 손 속도로 못 고른다
  const anchor = lost ? trunkAnchor(rot, valid, n) : -1, guessed = anchor >= 0;   // guessed = 순간을 몸통으로 어림했다
  // 앱이 고르는 순간 = 손이 가장 빠른 칸(auto) · 옆에서 찍은 스윙이면 그 뒤로 옮긴 칸
  const swings = byHand && !blind && handSpeed[auto] >= SWING_HAND_MIN;
  const own = swings && cameraView(frames, auto, axis, aspect).view === 'side' ? impactAfterHand(auto, axis, valid) : auto;
  const main = eventIndex !== null ? Math.max(0, Math.min(n - 1, eventIndex)) : guessed ? anchor : own;
  // unshifted = 옮기기 전 칸(옮기지 않았으면 main 과 같다). 옮긴 칸(main)에서는 그 순간의 자세만 잰다(postureMetrics) —
  //  방향 · 좌우 · 신뢰도 · 회전 피크 · 분리각 · 착지처럼 앞뒤 구간에서 찾는 것은 모두 옮기기 전 칸이 기준이다
  //  · 앱이 고른 임팩트를 사용자가 그대로 확인해도(eventIndex = own) 같은 칸이 기준이라 숫자가 바뀌지 않는다
  const unshifted = handIndex ?? (main === own ? auto : main), { view, oblique } = cameraView(frames, unshifted, axis, aspect);
  const noSwing = mode === 'bat' && eventIndex === null && !lost && handSpeed[auto] < SWING_HAND_MIN;
  const win = { from: Math.max(0, unshifted - axis.steps(WINDOW_BEFORE_S)), to: Math.min(n - 1, unshifted + axis.steps(WINDOW_AFTER_S)) };
  const dir = rotationDirection(rot, win, unshifted, mode === 'bat' && axis.fps < MIN_FPS);
  // 타깃 쪽 회전을 + 로 맞춘 시계열
  const pelvisVel = rot.pelvisVel.map((v) => v * dir), trunkVel = rot.trunkVel.map((v) => v * dir);
  const separation = rot.pelvisYaw.map((p, i) => wrapDeg(p - rot.trunkYaw[i]) * dir);

  const plant = plantFor(frames, side, unshifted, guessed ? unshifted : auto, axis, aspect, sigma);
  const events = {
    main, unshifted, auto: eventIndex === null,
    plant: plant.at, plantByAuto: plant.byAuto,
    byTrunk: guessed,   // 손목이 안 보여 순간을 몸통이 가장 빨리 돈 때로 어림했다 — 릴리스 · 임팩트는 「측정 불가」
    pelvisPeak: peakIn(pelvisVel, win), trunkPeak: peakIn(trunkVel, win),
    // 투구 자동 릴리스는 손 봉우리 가운데서 골랐다 → 그대로 쓴다(창 안의 가장 빠른 곳을 다시 찾으면 버린 팔 올리기 봉우리가 잡힌다)
    // 타격에서 swingImpact 가 다른 봉우리로 옮겼으면 그 봉우리가 손 피크다 — 구간 최댓값을 쓰면 앞의 손목 튐이 잡혀 「손이 먼저」가 됐다
    //  · 몸통으로 옮겼으면(swingByTrunk) 손목을 놓친 자리라 손 피크도 그 순간으로 둔다(회전 순서는 120fps 미만이면 어차피 안 보인다)
    handPeak: blind ? null : (rise || handPeak !== first) && unshifted === auto ? handPeak : argMax(handSpeed, win.from, win.to),
  };
  const sepPeak = swappedIn(separation, win.from, unshifted) ? -1 : argMax(separation, win.from, unshifted);
  const metrics = {
    pelvisPeak: events.pelvisPeak === null ? null : pelvisVel[events.pelvisPeak],
    trunkPeak: events.trunkPeak === null ? null : trunkVel[events.trunkPeak],
    maxSeparation: sepPeak >= 0 ? Math.max(0, separation[sepPeak]) : null,
    sequence: sequenceOf(events, axis),
    ...postureMetrics(frames, mode, side, events, win, aspect, axis),
  };
  const glove = mode === 'pitch' ? handOf({ rear: side.lead, lead: side.rear }) : null;
  const gloveFaster = Boolean(glove) && isGloveHand(thrower, glove, valid, axis);
  // 손목이 가려 손 속도를 메웠으면(blind) 「반대 손이 던진 것처럼」 안내는 붙이지 않는다 — 메운 손이 0 에 가까워 늘 그렇게 보였다(2026-12-20)
  //  · 좌우를 잘못 고른 영상(덤프 h_h_v3 · 좌투를 우투로 읽으면 글러브 손목이 1% 만 보임)은 이 값으로 자동으로 바꾸므로
  //    판별은 그대로 하고 quality.gloveFaster 로 넘긴다(page-analyze.js otherHand)
  const otherHand = !blind && gloveFaster;
  const raising = !blind && Boolean(rise) && rise[main] >= RAISE_SURE;   // 투구: 릴리스로 고른 곳에서 손이 크게 올라가는 중
  const quality = assessQuality(valid, rot.jump, win, axis.fps, metrics, otherHand);   // 회전이 있었는지는 비우기 전 값으로 본다
  quality.wristSeen = wristSeen;
  quality.momentLost = lost;
  quality.gloveFaster = gloveFaster;
  if (blind) { quality.notes.push('wristHidden'); quality.level = 'low'; }
  if (oblique) quality.notes.push('oblique');   // 안내만 — 신뢰도는 그대로
  const doubt = playerDoubt(frames, mode, win, unshifted, aspect);
  const batHand = mode === 'bat' && !doubt ? batSide(frames, unshifted, axis, view, aspect) : null;   // 포수 · 심판을 읽었으면 좌우를 보지 않는다
  if (batHand && batHand !== hand) { quality.notes.push('otherSide'); quality.level = 'low'; }   // 앞다리 숫자가 반대 다리 것이다
  if (doubt) { quality.notes.push(doubt); quality.level = 'low'; }
  if (eventIndex === null && tooTiny(frames, aspect)) { quality.notes.push('tiny'); quality.level = 'low'; }   // 순간을 직접 정했으면 붙이지 않는다
  const result = { ok: true, raising, mode, hand, fps: axis.fps, view, window: win, series: { pelvisVel, trunkVel, separation, handSpeed }, jumps: rot.jumps, events, metrics: hideWrist(hideDepth(hideSpin(metrics, axis.fps), view), blind, lost), quality };
  return noSwing ? unpicked(result) : result;
}

// 골반 · 몸통 회전 속도를 비운다
//  · 초당 MIN_FPS 보다 느린 영상(rules.js) — 가장 빠른 순간이 프레임 사이로 빠져 실제보다 20~45% 낮게 나왔다
//  · 사람 몸으로 안 나오는 값(spinTooFast) — 엔진이 몸 방향을 바꿔 잡은 순간이라, 하나가 튀면 둘 다 비운다
const hideSpin = (m, fps) => (fps < MIN_FPS || spinTooFast(m) ? { ...m, pelvisPeak: null, trunkPeak: null } : m);
