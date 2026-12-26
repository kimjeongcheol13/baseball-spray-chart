// 동작 분석 — 결과를 말로 풀어 주는 곳: 한눈에 보기 문장 · 숫자마다 읽는 법 · 참고 범위(연구에서 잰 값)
//  · 문장은 「무슨 일이 있었는지」만 말한다. 잘했다 · 못했다는 판정은 하지 않는다(카메라 한 대로 잰 값의 정확도를 검증하지 못했다)
//  · 문장을 가르는 경계값(분리각 15° · 35°, 속도비 0.95 · 1.05, 변화 % (rules.js) · 3°)은 말을 고르기 위한 가정값이다. 평가 기준이 아니다
import { REFERENCE } from './reference.js?v=2';
import { MIN_CHANGE_PCT, MIN_FPS, SEQ_MIN_FRAMES, SEQ_MIN_FPS } from './rules.js?v=19';
import { orderDoubt, NO_SWING_TEXT } from './metrics.js?v=32';

// 선수용 현장 말(fieldtalk.js)도 이 값을 그대로 쓴다 — 두 화면이 같은 결과를 다르게 말하지 않게
export const SEP_SMALL = 15, SEP_LARGE = 35;  // 분리각(반올림한 값): 이보다 작으면 「거의 한 덩어리」 · 크면 「크게 먼저」
export const RATIO_SAME = 0.05;               // 몸통/골반 속도비가 1 ± 이 안이면 「비슷」
const CHANGE_MIN_PCT = MIN_CHANGE_PCT, CHANGE_MIN_DEG = 3; // 지난 기록과 이만큼은 달라야 변화로 말한다(% 는 rules.js)
//  · 거기에 더해, 차이가 두 기록의 흔들림 폭(±)을 더한 것보다 커야 「달라졌다」고 말한다(spread.js). 폭을 모르는 예전 기록은 이번 기록의 폭만 쓴다
const num = (v) => typeof v === 'number' && Number.isFinite(v);

// 숫자마다 붙는 한 줄: 크면 · 작으면 무슨 뜻인지
const READ = {
  pelvisPeak: `클수록 하체가 빠르게 돈 거예요. 초당 ${MIN_FPS}프레임보다 느린 영상이나, 사람 몸으로 나오기 어려울 만큼 큰 값(엔진이 몸 방향을 바꿔 잡음)이면 비워 둬요.`,
  trunkPeak: '보통 골반보다 커요. 골반보다 작으면 하체 회전이 상체로 덜 넘어간 거예요.',
  maxSeparation: '클수록 골반이 먼저 열리고 어깨가 늦게 따라온 거예요. 작으면 몸이 한 덩어리로 돈 거예요.',
  stride: '클수록 보폭이 넓은 거예요. 내 기록끼리 비슷하게 나오는지 보는 값이에요.',
  leadKnee: '180°에 가까울수록 앞다리를 펴고 버틴 거예요. 작을수록 무릎이 굽은 채예요.',
  trunkTilt: '0°면 꼿꼿이 선 것이고, 클수록 몸이 많이 기운 거예요.',
  headMove: '작을수록 머리가 제자리에 있었던 거예요. 크면 몸이 앞으로 많이 나간 거예요.',
  elbowAtPlant: '작을수록 팔꿈치를 많이 굽힌 채 발이 닿은 거예요. 180°면 팔을 편 채예요.',
  armAngle: '클수록 위에서 던지는 폼, 0°에 가까울수록 옆에서 던지는 폼이에요.',
  releaseFront: '클수록 타자 쪽 더 앞에서 공을 놓은 거예요. 크기보다 기록마다 비슷한지가 더 중요해요. 손목 위치라 추정이에요.',
  releaseHeight: '클수록 높은 곳에서 공을 놓은 거예요. 기록마다 비슷하면 릴리스 지점이 일정한 거예요.',
  contactFront: '+면 앞발보다 앞에서, −면 앞발보다 뒤에서 맞힌 거예요. 배트가 아니라 손 위치라 실제 맞은 점과는 달라요.',
  contactHeight: '공 높이(코스)에 따라 달라져요. 같은 코스를 친 기록끼리 견줘 보세요.',
};
export const readText = (key) => READ[key] || '';

function sequenceLine(seq) {
  const ms = seq.pelvisToTrunkMs, step = Math.round(seq.resolutionMs), doubt = orderDoubt(seq);
  if (doubt === 'none') return { tone: 'info', text: '골반이나 몸통이 가장 빨랐던 순간을 찾지 못해 순서를 말하기 어려워요.' };
  if (doubt === 'slow') return { tone: 'info', text: `초당 ${SEQ_MIN_FPS}프레임보다 느린 영상이라 골반과 몸통 중 누가 먼저 가장 빨라졌는지 가리지 않았어요(${step}ms 간격이라 가장 빠른 순간이 프레임 사이로 빠져요).` };
  if (doubt === 'close') return { tone: 'info', text: `골반과 몸통이 가장 빨라진 순간이 ${SEQ_MIN_FRAMES}프레임(${SEQ_MIN_FRAMES * step}ms)보다 덜 떨어져 있어, 누가 먼저인지 가릴 수 없어요.` };
  // 골반 → 몸통은 맞지만 손이 몸통보다 먼저면, 아래 「회전 순서」 칸과 말이 어긋나지 않게 그 사실도 같이 말한다
  if (ms > 0 && seq.proximalToDistal === false) return { tone: 'info', text: `골반이 먼저, 몸통이 ${Math.round(ms)}ms 뒤에 가장 빨라졌어요. 다만 손(추정)이 몸통보다 먼저 가장 빨라져서 골반 → 몸통 → 손 순서는 아니었어요.` };
  if (ms > 0) return { tone: 'good', text: `골반이 먼저, 몸통이 ${Math.round(ms)}ms 뒤에 가장 빨라졌어요. 힘이 아래에서 위로 넘어가는 순서예요.` };
  return { tone: 'warn', text: `몸통이 골반보다 ${Math.round(-ms)}ms 먼저 가장 빨라졌어요. 보통은 골반이 먼저예요. 상체가 먼저 돌았을 수 있어요.` };
}

function speedLine(m) {
  if (!num(m.pelvisPeak) || !num(m.trunkPeak) || m.pelvisPeak <= 0) return null;
  const ratio = m.trunkPeak / m.pelvisPeak;
  if (ratio >= 1 + RATIO_SAME) return { tone: 'good', text: `몸통이 골반보다 ${ratio.toFixed(1)}배 빠르게 돌았어요. 아래에서 만든 회전이 위로 가면서 빨라진 거예요.` };
  if (ratio <= 1 - RATIO_SAME) return { tone: 'warn', text: `몸통 회전(${Math.round(m.trunkPeak)}°/s)이 골반(${Math.round(m.pelvisPeak)}°/s)보다 느렸어요. 하체 회전이 상체로 덜 넘어갔을 수 있어요.` };
  return { tone: 'info', text: '골반과 몸통의 최고 회전 속도가 비슷했어요. 위로 가면서 빨라지는 폭이 작았어요.' };
}

function separationLine(m) {
  if (!num(m.maxSeparation)) return null;
  const v = Math.round(m.maxSeparation);
  // 0° = 구간 안에서 골반이 어깨보다 앞선 순간이 한 번도 잡히지 않은 것. 실제로 그렇게 돌았다기보다 인식이 흔들린 경우가 많았다
  //  · 같은 영상을 세 번 분석해 28° · 0° · 27° 가 나온 일이 있다(2026-11-23 측정) → 확정해서 말하지 않는다
  if (v === 0) return { tone: 'warn', text: '골반이 어깨보다 먼저 열린 순간이 잡히지 않았어요(분리각 0°). 인식이 흔들렸을 수 있어 다시 분석하면 다르게 나올 수 있어요. 분리각은 참고만 해 주세요.' };
  if (v < SEP_SMALL) return { tone: 'info', text: `골반과 어깨가 거의 한 덩어리로 돌았어요(분리각 ${v}°).` };
  if (v > SEP_LARGE) return { tone: 'info', text: `골반이 어깨보다 크게 먼저 열렸어요(분리각 ${v}°).` };
  return { tone: 'info', text: `골반이 먼저 열리고 어깨가 뒤따라 돌았어요(분리각 ${v}°).` };
}

// 두 값의 차이가 흔들림 폭(±)을 넘는가. 폭을 모르면 0 으로 본다
const beyond = (diff, a, b) => Math.abs(diff) > (num(a) ? a : 0) + (num(b) ? b : 0);

// 지난 기록과 달라진 것들(큰 차례) → { found: [{ size, up, name(현장 말), text }], hidden: 흔들림 폭 안이라 말하지 않은 수, compared: 두 기록 다 값이 있어 견준 수 }
//  · 견주는 것은 골반 · 몸통 회전과 분리각뿐이다 · spread: 이번 흔들림 폭 · prev.spread: 지난 기록의 폭(없을 수 있다)
export function changeList(m, prev, spread = {}) {
  const found = [];
  let hidden = 0, compared = 0;
  if (!prev) return { found, hidden, compared };
  const before = prev.metrics || {}, prevSpread = prev.spread || {};
  for (const [key, name, field] of [['pelvisPeak', '골반 회전', '하체 회전'], ['trunkPeak', '몸통 회전', '상체 회전']]) {
    if (!num(before[key]) || before[key] <= 0 || !num(m[key])) continue;
    compared += 1;
    const diff = m[key] - before[key], pct = Math.round((diff / before[key]) * 100);
    if (Math.abs(pct) < CHANGE_MIN_PCT) continue;
    if (!beyond(diff, spread[key], prevSpread[key])) { hidden += 1; continue; }
    found.push({ size: Math.abs(pct), up: pct > 0, name: field, text: `지난 기록보다 ${name}이 ${Math.abs(pct)}% ${pct > 0 ? '빨라졌어요' : '느려졌어요'}(${before[key]} → ${Math.round(m[key])}°/s).` });
  }
  if (num(before.maxSeparation) && num(m.maxSeparation)) {
    compared += 1;
    const d = Math.round(m.maxSeparation) - before.maxSeparation;
    if (Math.abs(d) >= CHANGE_MIN_DEG) {
      if (beyond(d, spread.maxSeparation, prevSpread.maxSeparation)) found.push({ size: Math.abs(d), up: d > 0, name: '꼬임', text: `지난 기록보다 분리각이 ${Math.abs(d)}° ${d > 0 ? '커졌어요' : '작아졌어요'}(${before.maxSeparation}° → ${Math.round(m.maxSeparation)}°).` });
      else hidden += 1;
    }
  }
  found.sort((a, b) => b.size - a.size);
  return { found, hidden, compared };
}

// 지난 기록과 가장 크게 달라진 것 하나
function changeLine(m, prev, spread = {}) {
  if (!prev) return { tone: 'info', text: '견줄 같은 종류의 지난 기록이 없어요. 기록이 쌓이면 지난 기록과 비교해 드려요.' };
  const { found, hidden } = changeList(m, prev, spread);
  if (found.length) return { tone: 'info', text: found[0].text };
  if (hidden) return { tone: 'info', text: '지난 기록과 숫자가 조금 다르지만 흔들림 폭(±) 안이라, 달라졌다고 보기 어려워요.' };
  return { tone: 'info', text: '지난 기록과 회전 속도 · 분리각이 거의 같아요.' };
}

// 순간 후보가 두 곳일 때 어느 장면을 고르나 — 손이 가장 빨랐던 순간을 그대로 고르면 타격은 임팩트가 이르다(rules.js IMPACT_AFTER_HAND_S)
const PICK_TEXT = {
  bat: '영상을 그 근처로 옮기고, 배트에 공이 맞는 장면에서 「지금 프레임을 임팩트로」를 눌러 직접 정해 주세요.',
  pitch: '영상을 그 근처로 옮기고, 공이 손에서 떠나는 장면에서 「지금 프레임을 릴리스로」를 눌러 직접 정해 주세요.',
};

// 믿기 어려운 부분을 먼저 알린다 · caution = { rivals: [초, 초] | null, still: { from, to } | null } (spread.js 결과를 화면 시각으로 바꾼 것)
function cautionLines(caution, mode) {
  const out = [];
  if (caution.rivals) out.push({ tone: 'warn', text: `손이 가장 빨랐던 순간 후보가 두 곳(${caution.rivals.map((t) => t.toFixed(2) + '초').join(' · ')})이라, 다시 분석하면 다른 순간이 임팩트 · 릴리스로 골라질 수 있어요. ${PICK_TEXT[mode]}` });
  if (caution.still) out.push({ tone: 'warn', text: `분리각이 동작 내내 거의 그대로(${Math.round(caution.still.from)}°~${Math.round(caution.still.to)}°)였어요. 몸이 꼬였다 풀린 것보다, 카메라 각도 때문에 골반선과 어깨선이 처음부터 어긋나게 잡힌 값일 가능성이 커서 분리각은 믿기 어려워요.` });
  return out;
}

// 옆에서 찍지 않은 영상(analyze.js cameraView 'depth')이라 비운 숫자 — 선수용 문장(fieldtalk.js)도 같은 글을 쓴다
export const DEPTH_TEXT = {
  pitch: '투수 뒤(중견수 중계) · 포수 쪽에서 찍은 영상이라 꼬임 · 보폭 · 공 놓는 곳은 재지 않았어요. 1루 · 3루 쪽에서 찍으면 재요.',
  bat: '포수 뒤 · 투수 쪽(중견수 중계)에서 찍은 영상이라 꼬임 · 보폭 · 맞히는 포인트 · 머리 이동은 재지 않았어요. 1루 · 3루 쪽에서 찍으면 재요.',
};
export const depthText = (r) => (r.view === 'depth' ? DEPTH_TEXT[r.mode] || DEPTH_TEXT.bat : '');

// 한눈에 보기 문장 → [{ tone: 'good' | 'warn' | 'info', text }]
//  · prev: 같은 종류(타격/투구 · 좌우)의 지난 기록 또는 null
//  · spread: 이번 결과의 흔들림 폭 { pelvisPeak, trunkPeak, maxSeparation } (spread.js) · 없으면 폭을 0 으로 본다
export function summaryLines(result, prev, spread = {}, caution = {}) {
  const m = result.metrics, lines = [];
  if (result.quality.notes.includes('noSwing')) return [{ tone: 'warn', text: NO_SWING_TEXT }];
  if (result.quality.notes.includes('noRotation')) return [{ tone: 'warn', text: '빠른 회전 동작을 찾지 못해서 순서와 속도는 풀이하지 않았어요. 스윙 · 투구가 들어간 구간인지 확인해 주세요.' }];
  if (result.quality.level === 'low') lines.push({ tone: 'warn', text: '신뢰도가 낮아요. 아래 숫자는 참고만 하고, 영상과 순서 위주로 봐 주세요.' });
  lines.push(...cautionLines(caution, result.mode));
  if (depthText(result)) lines.push({ tone: 'info', text: depthText(result) });
  lines.push(sequenceLine(m.sequence));
  // 분리각이 그대로였으면 분리각 풀이는 하지 않는다(위 주의 문장과 어긋나지 않게)
  for (const line of [speedLine(m), caution.still ? null : separationLine(m), changeLine(m, prev, spread)]) if (line) lines.push(line);
  return lines;
}

// ── 참고 범위 (reference.js) ──────────────────────────────────────────
export const referenceOf = (mode, key) => (REFERENCE[mode] && REFERENCE[mode][key]) || null;

// 값이 참고 범위의 어디인지 → 'below' | 'within' | 'above' | 'overlap' | null(값이나 범위가 없음)
//  · spread(±)를 주면 값 ± 폭 전체로 따진다: 폭까지 범위 밖이어야 낮음 · 높음, 폭까지 범위 안이어야 「범위 안」, 걸치면 「겹침」
export function positionIn(ref, value, spread = 0) {
  if (!ref || !num(value)) return null;
  const s = num(spread) ? spread : 0, lo = value - s, hi = value + s;
  if (hi < ref.low) return 'below';
  if (lo > ref.high) return 'above';
  return lo >= ref.low && hi <= ref.high ? 'within' : 'overlap';
}

const POSITION_TEXT = { below: '범위보다 낮음', within: '범위 안', above: '범위보다 높음', overlap: '흔들림 폭이 범위에 걸침' };

// 숫자 옆에 붙는 참고 범위 한 줄 → { text, position } | null
//  · 신뢰도가 낮으면 범위만 보여 주고 위치는 말하지 않는다
export function referenceLine(mode, key, value, quality, spread = 0) {
  const ref = referenceOf(mode, key);
  if (!ref) return null;
  const range = `참고 범위 ${ref.low}~${ref.high}${ref.unit}`, position = quality === 'low' ? null : positionIn(ref, value, spread);
  return { text: position ? `${range} · ${POSITION_TEXT[position]}` : range, position };
}
