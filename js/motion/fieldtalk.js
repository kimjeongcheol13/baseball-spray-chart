// 동작 분석 — 선수용 현장 말: 숫자 대신 코치가 선수에게 그대로 옮길 수 있는 문장 (결과 화면 「선수용」 · 선수용 한 장 리포트)
//  · 단위(°/s · ms · ±)는 쓰지 않는다. 숫자는 「전력분석용」에 그대로 있다
//  · 좋다 · 나쁘다 판정은 하지 않는다(insight.js 와 같은 까닭: 휴대폰 한 대로 잰 값의 정확도를 검증하지 못했다)
//  · 순서 · 꼬임 · 빠르기는 전력분석용 풀이(insight.js)와 같은 경계값 · 같은 비교를 쓴다 — 두 화면이 같은 결과를 다르게 말하지 않게
//  · 몸 모양을 말로 나누는 경계값은 여기에만 둔다. 말을 고르기 위한 가정값이다(평가 기준이 아니다)
import { SEP_SMALL, SEP_LARGE, RATIO_SAME, depthText } from './insight.js?v=31';
import { orderDoubt, noteText, NO_SWING_TEXT } from './metrics.js?v=33';
import { MIN_FPS, SEQ_MIN_FPS } from './rules.js?v=21';

// 팔 각도(포수 쪽에서 본 어깨 → 손목 선의 각, analyze.js armSlot) → 현장 이름. 위에서부터 처음 맞는 줄을 쓴다
//  · MLB Statcast arm angle 과 같은 잣대: 리그 평균 약 45° · 「가장 위에서 던지는」 축이 55~65° · -13 · -22° 도 사이드암으로 부르고
//    가장 낮은 언더핸드가 약 -61°. 경계는 그 잣대로 잡은 가정값
const ARM_SLOT = [[55, '오버핸드'], [25, '스리쿼터'], [-30, '사이드암'], [-Infinity, '언더핸드']];
// 앞다리 펴진 정도(180° = 완전히 폄)
const KNEE = [[165, '거의 펴고 버텼어요'], [145, '조금 굽힌 채 버텼어요'], [-Infinity, '많이 굽힌 채였어요']];
// 상체 기울기(수직에서 기운 각)
const TILT = [[25, '많이 기울었어요'], [10, '조금 기울었어요'], [-Infinity, '거의 꼿꼿했어요']];
// 머리 이동(다리 길이 대비 %)
const HEAD = [[12, '앞으로 많이 나갔어요'], [5, '조금 움직였어요'], [-Infinity, '거의 제자리였어요']];
const NEAR_FOOT = 5;   // 손이 앞발에서 이 안(다리 길이 대비 %)이면 「앞발 근처」

const num = (v) => typeof v === 'number' && Number.isFinite(v);
const pick = (bands, v) => bands.find(([min]) => v >= min)[1];
const handWord = (mode) => (mode === 'pitch' ? '팔' : '손');
const momentWord = (mode) => (mode === 'pitch' ? '공 놓는 순간' : '맞히는 순간');

function frontText(v, verb) {
  if (v > NEAR_FOOT) return `앞발보다 앞에서 ${verb}`;
  if (v < -NEAR_FOOT) return `앞발보다 뒤에서 ${verb}`;
  return `앞발 근처에서 ${verb}`;
}

// 힘 전달 순서 — insight.js sequenceLine 과 같은 갈래
function orderText(seq, mode) {
  const ms = seq ? seq.pelvisToTrunkMs : null, hand = handWord(mode), doubt = orderDoubt(seq);
  if (doubt === 'slow') return { tone: 'info', text: `이 영상(초당 ${SEQ_MIN_FPS}프레임 미만)으로는 하체와 상체 중 누가 먼저인지 가리기 어려워요.` };
  if (doubt) return { tone: 'info', text: '이 영상으로는 하체와 상체 중 누가 먼저인지 가리기 어려워요.' };
  if (ms < 0) return { tone: 'warn', text: '상체가 하체보다 먼저 돌았어요.' };
  if (seq.proximalToDistal === false) return { tone: 'info', text: `하체 → 상체까지는 순서대로, ${hand}이 조금 일찍 나왔어요.` };
  if (seq.proximalToDistal === null) return { tone: 'info', text: `하체 → 상체 순서였어요. ${hand}은 언제 가장 빨랐는지 잡지 못했어요.` };
  return { tone: 'good', text: `하체 → 상체 → ${hand}, 순서대로 나왔어요.` };
}

// 꼬임 — insight.js separationLine 과 같은 반올림 · 같은 경계
function twistText(sep, still, deep) {
  if (deep) return { tone: 'info', text: '옆에서 찍지 않은 영상이라 꼬임은 재지 않았어요.' };
  if (still) return { tone: 'warn', text: '카메라 각도 때문에 이번 영상의 꼬임은 믿기 어려워요.' };
  if (!num(sep)) return { tone: 'info', text: '꼬임을 재지 못했어요.' };
  const v = Math.round(sep);
  if (v === 0) return { tone: 'warn', text: '꼬임을 잡지 못했어요. 다시 분석하면 달라질 수 있어요.' };
  if (v < SEP_SMALL) return { tone: 'info', text: '하체와 상체가 거의 같이 돌았어요.' };
  if (v > SEP_LARGE) return { tone: 'info', text: '하체가 크게 먼저 열렸어요.' };
  return { tone: 'info', text: '하체가 먼저 열리고 상체가 늦게 따라왔어요.' };
}

// 힘 전달 빠르기 — insight.js speedLine 과 같은 비교
function speedText(m) {
  if (!num(m.pelvisPeak) || !num(m.trunkPeak) || m.pelvisPeak <= 0) return { tone: 'info', text: '회전 빠르기를 견주지 못했어요.' };
  const ratio = m.trunkPeak / m.pelvisPeak;
  if (ratio >= 1 + RATIO_SAME) return { tone: 'good', text: '상체가 하체보다 빠르게 돌았어요. 힘이 위로 넘어간 거예요.' };
  if (ratio <= 1 - RATIO_SAME) return { tone: 'warn', text: '상체가 하체보다 느리게 돌았어요. 힘이 위로 덜 넘어갔을 수 있어요.' };
  return { tone: 'info', text: '상체와 하체가 비슷한 빠르기로 돌았어요.' };
}

// 팔 각도를 못 쟀을 때(analyze.js armSlot 이 null) — 틀린 이름을 대지 않고 왜 못 쟀는지 말한다
function armText(angle, fps) {
  if (num(angle)) return pick(ARM_SLOT, angle);
  // 느린 영상은 「이번 영상」 줄이 이미 60프레임으로 찍어 달라고 해서 여기선 까닭만 말한다
  if (num(fps) && fps < MIN_FPS) return `이 영상(초당 ${MIN_FPS}프레임 미만)으로는 잴 수 없어요.`;
  return '공 놓는 순간 팔 모양을 믿을 만큼 잡지 못했어요.';
}

// 몸 모양 줄(투수 · 타자 따로) → [{ label, tone, text }]
function shapeRows(r, m) {
  const mode = r.mode;
  const rows = [];
  if (num(m.stride)) rows.push(['보폭', `다리 길이의 ${(m.stride / 100).toFixed(1)}배만큼 내디뎠어요.`]);
  if (num(m.leadKnee)) rows.push(['앞다리', pick(KNEE, m.leadKnee) + '.']);
  if (num(m.trunkTilt)) rows.push(['상체', pick(TILT, m.trunkTilt) + '.']);
  if (mode === 'pitch') {
    rows.push(['팔 각도', armText(m.armAngle, r.fps)]);
    if (num(m.releaseFront)) rows.push(['공 놓는 곳', frontText(m.releaseFront, '놓았어요.')]);
  } else {
    if (num(m.headMove)) rows.push(['머리', pick(HEAD, m.headMove) + '.']);
    if (num(m.contactFront)) rows.push(['맞히는 포인트', frontText(m.contactFront, '맞혔어요.')]);
  }
  return rows.map(([label, text]) => ({ label, tone: 'info', text }));
}

// 지난 기록과 — change = insight.js changeList 결과(회전 · 꼬임만 견준다) | null(지난 기록 없음)
function compareRow(change) {
  const row = (text) => ({ label: '지난번과', tone: 'info', text });
  if (!change) return row('견줄 지난 기록이 없어요. 같은 선수 · 같은 동작 기록이 쌓이면 지난번과 견줘 드려요.');
  if (!change.compared) return row('지난 기록에 견줄 숫자가 없어요.');
  if (change.found.length) return row(change.found.map((c) => `${c.name} ${c.up ? '↑' : '↓'}`).join(' · ') + '. 회전 · 꼬임의 나머지는 비슷해요.');
  if (change.hidden) return row('회전 · 꼬임이 조금 다르지만 같다고 봐도 되는 만큼이에요.');
  return row('회전 · 꼬임이 거의 같아요.');
}

// 영상 상태(사람을 얼마나 잘 잡았나) — 숫자가 맞는지는 말하지 않는다
const VIDEO = {
  high: { tone: 'good', text: '영상 상태가 좋아요.' },
  mid: { tone: 'info', text: '영상 상태가 보통이에요.' },
  low: { tone: 'warn', text: '영상 상태가 좋지 않아 참고만 해 주세요.' },
};
// 다시 찍을 때 하나만 고치라면(앞에 있는 것부터)
const RETAKE = [['tiny', '더 가까이에서 선수가 크게 나오게'], ['lowVisibility', '선수 전신이 계속 보이게'], ['lowFps', '초당 60프레임 이상으로'], ['jumpy', '흔들리지 않게 세워 두고']];

function videoRow(r, caution) {
  const base = VIDEO[r.quality.level] || VIDEO.mid, tip = RETAKE.find(([k]) => r.quality.notes.includes(k));
  const parts = [base.text];
  if (r.quality.notes.includes('rescued')) parts.push(noteText('rescued', r.quality, caution.pickName));
  if (r.quality.notes.includes('sightGap')) parts.push(noteText('sightGap', r.quality));
  if (r.quality.notes.includes('momentSplit')) parts.push(`${momentWord(r.mode)}이 한 곳으로 정해지지 않았어요. 「순간 맞추기」에서 직접 골라 주세요.`);
  else if (caution.rivals) parts.push(`${momentWord(r.mode)}이 두 곳으로 보여서 몸 모양은 다를 수 있어요.`);
  if (tip) parts.push(`다음엔 ${tip[1]} 찍어 주세요.`);
  if (depthText(r)) parts.push(depthText(r));
  return { label: '이번 영상', tone: caution.rivals ? 'warn' : base.tone, text: parts.join(' ') };
}

const noRotation = (r) => r.quality.notes.includes('noRotation');
const noSwing = (r) => r.quality.notes.includes('noSwing');

// 맨 위 한 줄 — 힘 전달 순서가 곧 결론이다. 회전을 못 찾았으면 순서를 말하지 않는다
export function headline(r) {
  if (noSwing(r)) return { tone: 'warn', text: NO_SWING_TEXT };
  if (noRotation(r)) return { tone: 'warn', text: '빠른 회전 동작을 찾지 못했어요. 스윙 · 투구가 들어간 구간인지 확인해 주세요.' };
  return orderText(r.metrics.sequence, r.mode);
}

// 현장 말 줄 → [{ label, tone, text }]
//  · change: insight.js changeList(지난 기록이 없으면 null) · caution: { rivals, still } (page-results cautionOf)
export function talkRows(r, change, caution = {}) {
  if (noRotation(r) || noSwing(r)) return [videoRow(r, caution)];
  const m = r.metrics;
  return [
    { label: '꼬임', ...twistText(m.maxSeparation, caution.still, r.view === 'depth') },
    { label: '힘 전달', ...speedText(m) },
    ...shapeRows(r, m),
    compareRow(change),
    videoRow(r, caution),
  ];
}
