// 동작 분석 — AI 훈련 코치 엔진 (순수 함수 · 화면 · 저장소 · 모델을 모른다. AI 는 llm(messages) → 글자 로 넘겨받는다)
//  · 입력 = 스냅숏(export.js buildExport 와 같은 모양: { player, sessions }) — 마지막 session 이 지금 기록, 앞은 같은 선수 · 같은 동작의 지난 기록
//  · 4단계: 1) 측정 점검  2) 비교 분석 → 후보 카드  3) AI 가 후보 안에서 1~2장 고르기  4) 검사(틀리면 3단계로 최대 2번) → 실패 · 한도(COACH_RULES.timeoutMs) 초과면 규칙 결과
//  · 판단 기준(어떤 숫자면 어떤 훈련)은 코드가 아니라 assets/motion/drills_*.json 카드에 있다. 여기서는 카드의 when 을 읽기만 한다
//  · 단계마다 사람이 읽을 문장을 steps 에 남긴다(화면의 「과정 보기」)

import { MIN_FPS, MIN_CHANGE, SEQ_MIN_FRAMES, SEQ_MIN_FPS, SEQ_FPS_SLACK } from './rules.js?v=14';

export const COACH_RULES = {
  minFps: MIN_FPS,     // 이보다 적으면 회전 속도 · 피크 간격은 쓰지 않는다(rules.js)
  maxRelSpread: 0.25,  // 흔들림 폭(±)이 값의 이 비율을 넘으면 그 지표는 쓰지 않는다 (가정값 — 현장 검증 때 조정)
  minUsable: 3,        // 쓸 수 있는 지표가 이보다 적으면 멈추고 다시 찍기 안내
  minChange: MIN_CHANGE, // 지난 기록과 이 비율 이상 달라야 변화로 본다(rules.js)
  // timeoutMs: AI 답을 기다리는 한도 — 90초는 따뜻해진 폰에서 아슬아슬했다(2026-12-11 갤럭시 S22:
  //   식었을 때 45~52초 · 배터리 40.7℃ · 칩 46.9℃ 로 오르자 75~90초). 화면 문구도 이 값에서 가져온다
  maxPick: 2, maxRetries: 2, timeoutMs: 120000, reasonMin: 10, reasonMax: 60,
  seqMinFps: SEQ_MIN_FPS,   // 회전 순서는 이보다 적으면 보지 않는다 — 결과 화면과 같은 값(rules.js)
  seqMinFrames: SEQ_MIN_FRAMES,   // 뒤 부위가 이 프레임 수 이상 먼저 가장 빨라졌을 때만 「어긋남」(rules.js — 결과 화면 순서 풀이와 같은 값)
  maxSameRuns: 1,      // 0단계: 처방 카드가 「그대로」면 이 횟수까지 「한 주 더」, 그다음 「그대로」는 바꾸기
  planKeep: 20,        // 처방 기록(sl_motion_plan)은 선수당 · 동작당 최근 이 개수만 둔다
};
const RATE_KEYS = ['pelvis_peak_velocity', 'trunk_peak_velocity', 'pelvis_to_trunk_peak_gap'];
export const SEQUENCE_KEY = 'rotation_sequence';
export const RETAKE = '폰을 고정하고, 선수 전신이 처음부터 끝까지 크게 보이게, 초당 60프레임 이상(또는 슬로모션)으로 다시 찍어 주세요.';
const PHASE_TEXT = { foot_strike: '앞발 착지', contact: '임팩트', ball_release: '릴리스', pelvis_peak: '골반 피크', trunk_peak: '몸통 피크', hand_peak: '손 피크' };
const UNIT_TEXT = { 'deg/s': '°/s', deg: '°', pct_leg_length: '%', ms: 'ms' };
// 프롬프트에 쓰는 방향 낱말 — 화면 낱말(IS_TEXT)보다 짧게 쓴다(글자 수 한도) · 「지난 기록보다」는 예시 문장이 보여 준다
const CHANGE_WORD = { lower_than_last: '낮아짐', higher_than_last: '높아짐', sequence_off: '회전 순서 어긋남' };
const IS_TEXT = { lower_than_last: '지난 기록보다 낮아짐', higher_than_last: '지난 기록보다 높아짐', sequence_off: '회전 순서가 어긋남' };
// 4단계에서 막는 표현: 부상 예방 · 치료 · 의학 조언, 「정확하다」 같은 단정, 프로 · 국가대표 같은 과장,
//  연구 · 논문 · 효과 · 구속 같은 근거 주장(근거는 AI 가 아니라 카드 데이터에서만 보여 준다 — AI 가 없는 논문을 지어내지 못하게)
// 글자 수 한도에 걸려 중간에 잘린 문장 · 「~다」체를 막는다: 앱 말투대로 「~요.」로 끝나야 한다
const ENDED = /요[.!?]?$/;
// 영어 낱말(「피크 velocity」처럼 key 를 그대로 옮긴 것)을 막는다. 단위 °/s · ms 는 괜찮다
const hasEnglish = (t) => /[A-Za-z]{2,}/.test(t.replace(/°\/s|ms/g, ''));
// 쓸 수 있는 글자: 상용 한글 2,350자(KS X 1001) · 숫자 · 공백 · 아래 부호 · 단위(°/s · ms 는 영어 낱말 검사처럼 먼저 뺀다)
//  · 한자 · 가나 · 자모 낱자(ㄱ · ㅏ) · 그 밖의 음절(「곩」 같은 깨진 글자) · 이모지는 안 된다 (2026-12-06 배포본에서 「곩자처럼」이 검사를 통과했다)
//  · 2,350자 = EUC-KR 한글 자리(앞 바이트 B0~C8 × 뒤 바이트 A1~FE)를 풀어 만든다
const MARKS = new Set([...'0123456789 .,!?·()「」—→%°±~:/\'"…-−']);
let hangul = null;
export function ksHangul() {
  if (hangul) return hangul;
  const dec = new TextDecoder('euc-kr');
  hangul = new Set();
  for (let a = 0xb0; a <= 0xc8; a++) for (let b = 0xa1; b <= 0xfe; b++) hangul.add(dec.decode(new Uint8Array([a, b])));
  return hangul;
}
// 쓸 수 없는 글자들(겹침 없이) · 빈 배열이면 통과
export const badChars = (t) => [...new Set([...t.replace(/°\/s|ms/g, '')].filter((ch) => !MARKS.has(ch) && !ksHangul().has(ch)))];
// 이유의 방향: 카드를 고르게 한 숫자와 반대로 말하면 되돌린다(머리 이동이 높아졌는데 「낮아져서」). 카드 why 가 걸리지 않는 선에서 정했다(시험이 본다)
const AGAINST = {
  lower_than_last: /높아|높았|늘어|늘었|올라|올랐|커[져졌지]|길어/,
  higher_than_last: /낮아|낮았|줄어|줄었|떨어|작아|작았|짧아/,
};
// 처음 받는 훈련 방향인데 지난번 · 이전 훈련을 말하는 이유를 막는다(「지난 기록」은 괜찮다)
const PAST_TRAINING = /(지난번|지난|이전|저번) ?(훈련|연습)/;
export const FORBIDDEN = /부상|예방|치료|재활|통증|진단|처방|의학|의사|병원|정확|틀림없|확실|반드시|무조건|프로(?!그램)|국가대표|메이저|최고 수준|연구|논문|출처|효과|구속|타구 ?속도|배트 ?속도/;

const num = (v) => typeof v === 'number' && Number.isFinite(v);
export const unitText = (u) => UNIT_TEXT[u] ?? u;
const spread = (m) => (num(m.uncertainty) ? m.uncertainty : 0);

// 「달라졌다」의 기준(2단계 비교 · 0단계 처방 확인이 같이 쓴다): 차이가 두 값의 흔들림 폭 합보다 크고, 앞 값의 minChange(5%) 이상
//  · before · after = { value, uncertainty }
export function changedEnough(before, after, rules = COACH_RULES) {
  const diff = Math.abs(after.value - before.value);
  const overSpread = diff > spread(before) + spread(after);
  const overShare = diff >= rules.minChange * Math.max(1, Math.abs(before.value));
  return overSpread && overShare;
}
// 받침이 있으면 이 · 없으면 가
const josa = (word, a, b) => { const c = word.charCodeAt(word.length - 1); return c >= 0xac00 && c <= 0xd7a3 && (c - 0xac00) % 28 ? a : b; };
const ORDER_TEXT = { pelvis: '골반', trunk: '몸통', hand: '손' };
const orderText = (o) => o.map((k) => ORDER_TEXT[k] || k).join(' → ');

// 골반 · 몸통 · 손 피크 시각(초) — 셋 다 숫자일 때만, 아니면 null (숫자만 저장한 기록은 phases: [])
const peakTimes = (session) => {
  const t = (n) => { const p = (session.phases || []).find((x) => x.name === n); return p && num(p.time_s) ? p.time_s : null; };
  const o = { pelvis: t('pelvis_peak'), trunk: t('trunk_peak'), hand: t('hand_peak') };
  return Object.values(o).every((v) => v !== null) ? o : null;
};

// 1단계에서 쓰는 한 줄짜리 판정들 — 경우마다 if 한 줄
function fpsLine(fps, rules) {
  if (!num(fps)) return '초당 프레임 수를 몰라요.';
  const head = `영상은 초당 ${Math.round(fps)}프레임이에요`;
  if (fps < rules.minFps) return `${head} — ${rules.minFps}프레임보다 적어 회전 속도는 쓰지 않아요.`;
  return `${head}.`;
}

const VIEW_TEXT = { side: '옆', depth: '옆이 아님(앞 · 뒤 · 비스듬히 — 꼬임 · 보폭 · 앞 거리는 재지 않았어요)' };
function viewLine(view) {
  if (VIEW_TEXT[view]) return `촬영 방향: ${VIEW_TEXT[view]}.`;
  return '촬영 방향을 확인하지 못했어요(몸통이 안 보였거나 숫자만 저장한 기록). 매번 같은 자리에서 찍었다고 보고 진행해요.';
}

// 지표 하나를 쓰지 않을 이유. 쓸 수 있으면 null
function metricWhy(m, fps, missing, rules) {
  if (!num(m.value)) return '값이 없어요(재지 못했거나 이 지표가 생기기 전 기록)';
  if (RATE_KEYS.includes(m.key) && num(fps) && fps < rules.minFps) return `초당 ${Math.round(fps)}프레임이라 실제보다 낮게 나와요`;
  const rel = num(m.uncertainty) && m.value !== 0 ? m.uncertainty / Math.abs(m.value) : 0;
  if (rel > rules.maxRelSpread) return `흔들림 폭 ±${m.uncertainty}${unitText(m.unit)}이 값의 ${Math.round(rel * 100)}%라 너무 커요`;
  if (m.phase && missing.has(m.phase)) return `${PHASE_TEXT[m.phase] || m.phase} 순간을 찾지 못했어요`;
  return null;
}

// 회전 순서를 보지 않을 이유. 볼 수 있으면 null
//  · 골반 · 몸통 · 손 피크가 다 잡혔고, 그 순간들을 놓치지 않았고, 초당 seqMinFps 이상이고, 세 피크 시각이 다 있을 때만 본다
const PEAK_PHASES = ['pelvis_peak', 'trunk_peak', 'hand_peak'];
function sequenceWhy(session, fps, missing, rules) {
  const order = (session.sequence || {}).order;
  const allPeaks = Array.isArray(order) && order.length === 3 && !PEAK_PHASES.some((n) => missing.has(n));
  if (!allPeaks) return '골반 · 몸통 · 손 중 가장 빠른 순간을 못 찾은 부위가 있어요';
  if (!num(fps)) return '초당 프레임 수를 몰라 순서를 가리지 않아요';
  if (fps < rules.seqMinFps * SEQ_FPS_SLACK) return `초당 ${Math.round(fps)}프레임이라 순서를 가리기 어려워요(${rules.seqMinFps}프레임 이상 필요)`;
  if (!peakTimes(session)) return '골반 · 몸통 · 손이 가장 빨라진 시각이 없어 순서를 가리지 않아요';
  return null;
}

// ── 1단계 · 측정 점검 → { usable: [key], excluded: [{ key, label, why }], stop: null | 이유, lines }
export function checkMeasurements(session, rules = COACH_RULES) {
  const lines = [], excluded = [], usable = [];
  const fps = session.video && session.video.fps, phases = session.phases || [];
  const missing = new Set(phases.filter((p) => !num(p.time_s)).map((p) => p.name));
  lines.push(fpsLine(fps, rules));
  lines.push(viewLine(session.video && session.video.view));
  if (!phases.length) lines.push('동작 단계 시각이 없어(숫자만 저장한 기록) 단계 확인은 건너뛰었어요.');
  else if (missing.size) lines.push(`찾지 못한 순간: ${[...missing].map((n) => PHASE_TEXT[n] || n).join(', ')}.`);
  for (const m of session.metrics || []) {
    const why = metricWhy(m, fps, missing, rules);
    if (why) excluded.push({ key: m.key, label: m.label, why });
    else usable.push(m.key);
  }
  const seqWhy = sequenceWhy(session, fps, missing, rules);
  if (seqWhy) excluded.push({ key: SEQUENCE_KEY, label: '회전 순서', why: seqWhy });
  else usable.push(SEQUENCE_KEY);
  for (const x of excluded) lines.push(`제외: ${x.label} — ${x.why}.`);
  let stop = null;
  if (session.quality === 'low') stop = '앱이 이 기록의 신뢰도를 「낮음」으로 봤어요';
  else if (usable.length < rules.minUsable) stop = `쓸 수 있는 숫자가 ${usable.length}개뿐이에요(${rules.minUsable}개 이상 필요)`;
  lines.push(stop ? `여기서 멈춰요: ${stop}. ${RETAKE}` : `쓸 수 있는 숫자 ${usable.length}개로 다음 단계를 진행해요.`);
  return { usable, excluded, stop, lines };
}

// ── 2단계 · 비교 분석 → findings [{ key, label, is, size, value, unit, last? }] + 카드 후보 [{ card, findings, score }]
//  · 참고 범위(ref_range)로는 고르지 않는다 — 연구실 장비 값과 휴대폰 값은 장비가 달라 바로 견줄 수 없다(docs/EVIDENCE.md)
export function compareSession(cur, prev, usable, rules = COACH_RULES) {
  const findings = [], ok = new Set(usable), before = new Map(((prev && prev.metrics) || []).map((m) => [m.key, m]));
  for (const m of cur.metrics || []) {
    if (!ok.has(m.key)) continue;
    const base = { key: m.key, label: m.label, value: m.value, unit: m.unit };
    const p = before.get(m.key);
    if (p && num(p.value) && changedEnough(p, m, rules)) {
      const diff = m.value - p.value;
      findings.push({ ...base, is: diff < 0 ? 'lower_than_last' : 'higher_than_last', size: Math.abs(diff) / Math.max(1, Math.abs(p.value)), last: p.value });
    }
  }
  // 회전 순서: 피크 시각으로만 — 뒤 부위가 앞 부위보다 seqMinFrames 프레임 이상 먼저면 어긋남(그 안쪽은 재는 오차로 본다)
  const t = ok.has(SEQUENCE_KEY) && peakTimes(cur), fps = cur.video && cur.video.fps;
  if (t && num(fps)) {
    const lim = -rules.seqMinFrames / fps + 1e-6;
    if ([t.trunk - t.pelvis, t.hand - t.trunk, t.hand - t.pelvis].some((d) => d <= lim)) findings.push({ key: SEQUENCE_KEY, label: '회전 순서', is: 'sequence_off', size: 0.3, value: orderText(cur.sequence.order), unit: '' });
  }
  return findings;
}

export function candidatesFor(findings, cards) {
  return cards.map((card) => {
    const hit = findings.filter((f) => (card.when || []).some((w) => w.metric === f.key && w.is === f.is));
    return hit.length ? { card, findings: hit, score: Math.max(...hit.map((f) => f.size)) } : null;
  }).filter(Boolean).sort((a, b) => b.score - a.score);
}

// ── 0단계 · 지난번 훈련 확인
//  처방 = 지난번 코치가 고른 카드와, 그 카드를 고르게 만든 숫자(target). page-coach.js 가 sl_motion_plan 에 둔다:
//  { at, player_id, motion_type, session_id, session_at, cards: [{ card_id, targets: [{ key, is, value, uncertainty }], same_count }] }
export const RESULT_LABEL = { better: '나아짐', same: '그대로', worse: '나빠짐', unknown: '잴 수 없음' };
export const DECISION_LABEL = { keep: '계속', more: '한 주 더', change: '바꾸기', hold: '판단 보류' };
const RESULT_TEXT = { better: '나아졌어요', same: '그대로예요', worse: '나빠졌어요', unknown: '이번에 잴 수 없었어요' };
// 판단 보류의 다시 찍기 안내는 짧게 — 다시 찍어야 하는 기록이면 요약에 긴 안내(RETAKE)가 이미 나온다
const DECISION_TEXT = {
  keep: '계속해요.',
  more: '한 주 더 해 봐요.',
  change: '다른 훈련으로 바꿔요.',
  hold: '판단을 미루고 카드는 그대로 둬요. 이 숫자가 잡히게 다시 찍어 주세요.',
};
// 이어가는 카드의 이유 — AI 가 아니라 코드가 쓴다(작은 AI 가 「나아져서 계속」 같은 0단계 판정과 어긋나는 문장을 써도 4단계는 그 판정까지는 보지 않는다)
const PLAN_REASON = {
  keep: '지난번 훈련 뒤 숫자가 나아져서 이어서 해요.',
  more: '지난번 훈련 뒤 숫자가 그대로라 한 주 더 해요.',
  hold: '이번에 숫자를 잴 수 없어 지난번 훈련을 그대로 둬요.',
};
// 카드에 숫자가 여럿이면 이 순서로 앞에 있는 판정이 카드 판정이 된다(하나라도 나빠지면 나빠짐)
const RESULT_PRIORITY = ['worse', 'better', 'same', 'unknown'];
const newestFirst = (a, b) => (a < b ? 1 : a > b ? -1 : 0);
const shortTitle = (card) => card.title.split(' — ')[0];
const metricOf = (session, key) => (session.metrics || []).find((m) => m.key === key) || null;

// 계산 규칙이 바뀌기 전에 남긴 처방(analyze.js oldCalc)을 그대로 써도 되는지 → true | false
//  · 처방은 기준으로 삼은 숫자(targets[].value)를 그 기록에서 잰 값으로 적어 둔다. 그 값이 지금 그 기록의 값과
//    모두 같으면, 규칙이 바뀌어도 이 처방이 보던 숫자는 바뀌지 않았다는 뜻이라 그대로 쓴다
//  · 규칙을 올려도 프레임 간격이 고른 영상은 숫자가 그대로다(ANALYSIS_V 3). 처방을 전부 버리면 모든 사용자의
//    「지난 훈련 확인」이 한 번 빈칸이 되므로, 숫자가 달라진 기록의 처방만 버린다
//  · 숫자 하나라도 확인할 수 없으면(그 기록에서 못 쟀거나 사라졌으면) 쓰지 않는다 — 달라졌는지 알 수 없다
//  · 숫자가 아예 없는 처방(카드를 다 바꾸기로 한 빈 처방)은 기준값이 없으니 그대로 쓴다
export function planStillFits(plan, sessions) {
  const s = (sessions || []).find((x) => x.session_id === plan.session_id);
  if (!s) return false;
  let total = 0, same = 0;
  for (const c of plan.cards || []) {
    for (const t of c.targets || []) {
      if (!num(t.value)) continue;                 // 회전 순서처럼 글자인 기준값은 세지 않는다
      total++;
      const m = metricOf(s, t.key);
      if (m && num(m.value) && m.value === t.value) same++;
    }
  }
  return total === same;
}

// 같은 선수 · 같은 동작에서, 지금 기록보다 앞선 기록의 가장 최근 처방 | null
//  · 같은 선수의 처방 = 처방을 받은 기록(session_id)이 sessionIds(이 선수의 저장 기록들) 안에 있는 것 — 이름을 묶거나 풀어 익명 ID 가 바뀌어도 그대로 찾는다
//  · 시각은 모두 toISOString() 글자라 글자 비교가 곧 시간 비교다
export function lastPlan(plans, { sessionIds, motionType, sessionId, before }) {
  const earlier = (plans || []).filter((p) => sessionIds.includes(p.session_id)
    && p.motion_type === motionType
    && p.session_id !== sessionId
    && p.session_at < before);
  earlier.sort((a, b) => newestFirst(a.session_at, b.session_at));
  return earlier[0] || null;
}

// 처방 숫자 하나 → 'better' | 'same' | 'worse' | 'unknown'
export function judgeTarget(target, cur, usable, findings, rules = COACH_RULES) {
  if (!usable.includes(target.key)) return 'unknown';          // 1단계에서 빠진 숫자
  if (target.key === SEQUENCE_KEY) {
    const stillOff = findings.some((f) => f.key === SEQUENCE_KEY);
    return stillOff ? 'same' : 'better';
  }
  if (!num(target.value)) return 'unknown';
  const now = metricOf(cur, target.key);
  if (!changedEnough(target, now, rules)) return 'same';
  const wentUp = now.value > target.value;
  const problemWasLow = target.is === 'lower_than_last';      // 낮아진 게 문제였으면 올라가야 나아짐
  return wentUp === problemWasLow ? 'better' : 'worse';
}

// 카드 판정 + 지금까지 연속 「그대로」 횟수 → { decision, same_count(다음 처방에 적을 값) }
export function decide(result, sameCount, rules = COACH_RULES) {
  if (result === 'better') return { decision: 'keep', same_count: 0 };
  if (result === 'worse') return { decision: 'change', same_count: 0 };
  if (result === 'unknown') return { decision: 'hold', same_count: sameCount };
  if (sameCount >= rules.maxSameRuns) return { decision: 'change', same_count: 0 };
  return { decision: 'more', same_count: sameCount + 1 };
}

// 처방 숫자 하나에 이번 판정 · 이번 값을 붙인다. now = 이번에 잰 값(잴 수 없음 · 회전 순서는 null)
function readTarget(target, cur, usable, findings, rules) {
  const result = judgeTarget(target, cur, usable, findings, rules);
  const m = metricOf(cur, target.key);
  const measured = result !== 'unknown' && target.key !== SEQUENCE_KEY;
  return {
    ...target, result,
    label: target.key === SEQUENCE_KEY ? '회전 순서' : (m && m.label) || target.key,
    unit: m ? m.unit : '',
    now: measured ? m.value : null,
    now_uncertainty: measured && num(m.uncertainty) ? m.uncertainty : null,
  };
}

function targetText(t) {
  if (t.result === 'unknown') return `${t.label} 이번에 잴 수 없음`;
  if (t.key === SEQUENCE_KEY) return t.result === 'better' ? '회전 순서 이번엔 골반부터 차례대로' : '회전 순서 이번에도 어긋남';
  return `${t.label} ${t.value} → ${t.now}${unitText(t.unit)}`;
}

// 「지난번 훈련 「하체부터 돌리기」: 골반 회전 피크 520 → 575°/s, 나아졌어요 → 계속해요.」 — AI 가 아니라 코드가 쓴다
function verdictText(card, targets, result, decision, sameCount) {
  const repeated = decision === 'change' && result === 'same';
  const then = repeated ? `${sameCount + 1}번 연속 그대로라 ${DECISION_TEXT.change}` : DECISION_TEXT[decision];
  // 잴 수 없음이면 숫자마다 이미 「이번에 잴 수 없음」이라 판정 말을 또 붙이지 않는다
  const said = result === 'unknown' && targets.length ? '' : `, ${RESULT_TEXT[result]}`;
  return `지난번 훈련 「${shortTitle(card)}」: ${targets.map(targetText).join(' · ')}${said} → ${then}`;
}

// 지난번 훈련 → { plan, cards: [{ card_id, card, targets, result, decision, same_count, text }], lines(「과정 보기」 0단계) }
//  · cards = 지금 쓸 수 있는 카드 목록(카드 파일에서 빠졌거나 공개 범위 밖인 처방 카드는 건너뛴다)
export function judgePlan(plan, cur, usable, findings, cards, rules = COACH_RULES) {
  if (!plan) return { plan: null, cards: [], lines: ['처음 받는 훈련 방향이에요.'] };
  const byId = new Map(cards.map((c) => [c.id, c]));
  const judged = [];
  for (const entry of plan.cards || []) {
    const card = byId.get(entry.card_id);
    if (!card) continue;
    const targets = (entry.targets || []).map((t) => readTarget(t, cur, usable, findings, rules));
    const result = RESULT_PRIORITY.find((r) => targets.some((t) => t.result === r)) || 'unknown';
    const sameCount = entry.same_count || 0;
    const { decision, same_count } = decide(result, sameCount, rules);
    judged.push({ card_id: card.id, card, targets, result, decision, same_count, text: verdictText(card, targets, result, decision, sameCount) });
  }
  const head = `지난번 훈련(${String(plan.session_at).slice(0, 10)} 기록)을 이번 숫자로 확인했어요.`;
  const body = judged.length ? judged.map((c) => c.text) : ['지난번 훈련에서 이어갈 카드가 없어요.'];
  return { plan, cards: judged, lines: [head, ...body] };
}

// 결과 카드 · 그림 · 검증 기록에 남길 0단계 판정(카드 객체는 빼고 id 만)
export const planCheckSummary = (verdict) => verdict.cards.map((v) => ({
  card_id: v.card_id, result: v.result, decision: v.decision, same_count: v.same_count, text: v.text,
  targets: v.targets.map((t) => ({ key: t.key, is: t.is, before: t.value, now: t.now, result: t.result })),
}));

export const keptCards = (verdict) => verdict.cards.filter((v) => v.decision !== 'change');
export const changedCards = (verdict) => verdict.cards.filter((v) => v.decision === 'change');

// 2단계 후보에 0단계를 반영: 이어가는 카드(계속 · 한 주 더 · 판단 보류)는 이번 finding 이 없어도 맨 앞에(plan 칸을 붙여서), 바꾸기 카드는 뺀다
export function planCandidates(findings, cards, verdict) {
  const fresh = candidatesFor(findings, cards);
  const kept = keptCards(verdict).map((v) => {
    const match = fresh.find((c) => c.card.id === v.card_id);
    return { card: v.card, findings: match ? match.findings : [], score: match ? match.score : 0, plan: v };
  });
  const skip = new Set(verdict.cards.map((v) => v.card_id));   // 이어가는 카드는 이미 넣었고, 바꾸기 카드는 뺀다
  return [...kept, ...fresh.filter((c) => !skip.has(c.card.id))];
}

// 카드의 근거 숫자 key: 이번 finding + (이어가는 카드면) 이번에 잰 처방 숫자
const candidateKeys = (c) => {
  const planKeys = c.plan ? c.plan.targets.filter((t) => t.result !== 'unknown').map((t) => t.key) : [];
  return [...new Set([...c.findings.map((f) => f.key), ...planKeys])];
};

// ── 처방 기록 만들기 · 쌓기 (저장은 page-coach.js)
const targetOf = (t) => ({ key: t.key, is: t.is, value: t.value, uncertainty: t.uncertainty });
// 이어가는 처방 숫자: 이번에 잰 값을 다음 확인의 기준으로 삼는다. 잴 수 없었거나 회전 순서면 그때 값 그대로
const carriedTarget = (t) => (t.now === null ? targetOf(t) : { key: t.key, is: t.is, value: t.now, uncertainty: t.now_uncertainty });

function planCard(candidate, cur) {
  const fromFindings = candidate.findings.map((f) => {
    const m = metricOf(cur, f.key);
    return { key: f.key, is: f.is, value: f.value, uncertainty: m && num(m.uncertainty) ? m.uncertainty : null };
  });
  const carried = candidate.plan ? candidate.plan.targets.filter((t) => !fromFindings.some((x) => x.key === t.key)).map(carriedTarget) : [];
  return { card_id: candidate.card.id, targets: [...fromFindings, ...carried], same_count: candidate.plan ? candidate.plan.same_count : 0 };
}

// runCoach 결과 → 다음 확인에 쓸 처방 기록 | null
//  · ok = 고른 카드를 남긴다
//  · none 인데 지난번 훈련이 있었으면(카드를 다 바꾸기로 했으면) 빈 처방을 남긴다 — 안 남기면 다음 기록이 옛 처방과 다시 견줘져 그만둔 카드가 되살아난다
//  · retake 는 남기지 않는다 — 다시 찍은 기록이 지난번 훈련을 확인해야 한다
export function planRecord({ res, snapshot, at = new Date().toISOString() }) {
  const endsChain = res.status === 'none' && Boolean(res.plan_check && res.plan_check.plan);
  if (res.status !== 'ok' && !endsChain) return null;
  const cur = snapshot.sessions[snapshot.sessions.length - 1];
  const byId = new Map(res.candidates.map((c) => [c.card.id, c]));
  return {
    at, player_id: snapshot.player.id, motion_type: cur.motion_type, session_id: cur.session_id, session_at: cur.recorded_at,
    cards: res.picked.map((p) => planCard(byId.get(p.card.id), cur)),
  };
}

// 처방 목록에 하나 더한다: 같은 동작 · session_id(= 기록 번호) 는 덮어쓰고, 선수당 · 동작당 최근 planKeep 개만 남긴다
//  · 덮어쓰기에 선수 ID 는 보지 않는다 — 같은 기록을 묶은 뒤 다시 받으면 익명 ID 가 바뀌어, 옛 처방이 따로 남으면 그것이 다시 뽑힌다
export function mergePlans(plans, rec, keep = COACH_RULES.planKeep) {
  const samePlayer = (p) => p.player_id === rec.player_id && p.motion_type === rec.motion_type;
  const sameRecord = (p) => p.motion_type === rec.motion_type && p.session_id === rec.session_id;
  const others = (plans || []).filter((p) => !sameRecord(p));
  const mine = [...others.filter(samePlayer), rec].sort((a, b) => newestFirst(a.session_at, b.session_at)).slice(0, keep);
  return [...others.filter((p) => !samePlayer(p)), ...mine];
}

// 2단계 후보 한 줄: 「하체부터 돌리기 — 골반 회전」(지난 기록보다 낮아짐, 지난번 훈련 계속)
function candidateText(c) {
  const why = [...c.findings.map((f) => IS_TEXT[f.is]), ...(c.plan ? [`지난번 훈련 ${DECISION_LABEL[c.plan.decision]}`] : [])];
  return `「${c.card.title}」(${why.join(', ')})`;
}

// 사람이 읽을 한 줄: 「골반 회전 피크가 지난 기록 640°/s → 이번 580°/s로 낮아졌어요.」
export function findingText(f) {
  const u = unitText(f.unit), subj = f.label + josa(f.label, '이', '가');
  if (f.is === 'sequence_off') return `회전 순서가 ${f.value} 차례로 나와, 골반부터 차례로 돌지 않았어요.`;
  return `${subj} 지난 기록 ${f.last}${u} → 이번 ${f.value}${u}로 ${f.is === 'lower_than_last' ? '낮아졌어요' : '높아졌어요'}.`;
}

// ── 0 · 1 · 2단계를 한 번에 → { cur, prev, check, findings, verdict, candidates }
//  · runCoach 와 page-coach.js(AI 파일이 필요한지 먼저 볼 때)가 같은 계산을 쓴다
//  · 다시 찍어야 하는 기록이면 비교하지 않고, 지난번 훈련 숫자도 전부 「잴 수 없음」(판단 보류)으로 본다
export function prepareCoach({ snapshot, cards, plan = null, rules = COACH_RULES }) {
  const sessions = snapshot.sessions || [];
  const cur = sessions[sessions.length - 1];
  const prev = sessions.length > 1 ? sessions[sessions.length - 2] : null;
  const check = checkMeasurements(cur, rules);
  const usable = check.stop ? [] : check.usable;
  const findings = check.stop ? [] : compareSession(cur, prev, usable, rules);
  const verdict = judgePlan(plan, cur, usable, findings, cards, rules);
  const candidates = check.stop ? [] : planCandidates(findings, cards, verdict);
  return { cur, prev, check, findings, verdict, candidates };
}

// 후보 카드의 근거 숫자: key(numbers_used 에 쓸 이름) · 한국어 이름표 · 방향 낱말 — AI 에게는 이것만 준다
function candidateNumbers(c) {
  return candidateKeys(c).map((key) => {
    const from = c.findings.find((f) => f.key === key) || c.plan.targets.find((t) => t.key === key);
    return { key, name: from.label, change: CHANGE_WORD[from.is] };
  });
}

// ── 3단계 · AI 에게 줄 메시지. feedback = 4단계가 되돌린 이유(있으면), verdict = 0단계 판정
//  · AI 에게는 「처방」 대신 「지난번 훈련」이라고 쓴다 — 「처방」은 금지 표현이라 AI 가 따라 쓰면 4단계에서 되돌려진다
//  · 쓸 수 있는 숫자 key 전체 목록은 주지 않는다 — 주면 AI 가 영어 key 를 멋대로 옮겨 없는 지표 이름(「땅바닥 이동량」)을 지어냈다(2026-12-06)
//  · 요약은 AI 에게 쓰게 하지 않는다 — 앱이 가장 크게 달라진 숫자로 쓴다(AI 요약이 숫자와 반대 방향 · 없는 지난번 훈련을 말했다)
//  · 예시 문장을 「~ 골랐어요.」로 끝내지 않는다 — 1.5B 모델이 「골」 옆 음절로 미끄러져 「곩니다」 같은 깨진 글자를 되풀이했다(2026-12-06 · 07 실측)
// AI 에게 보여 줄 이유 예시 — 후보 카드 앞에서 maxPick 장까지, 카드마다 그 카드의 첫 숫자 · 방향으로 만든다
//  · 고정 예시(「골반 회전이 … 낮아져서」)는 1.5B 모델이 방향까지 베꼈다: 머리 이동 7% → 45% 에 4번 중 4번 「낮아져서」
//  · 첫 후보 하나만 예시로 주면 다른 카드를 고르며 예시의 숫자를 갖다 썼다(가상 기록 4번 중 3번)
//  · 후보를 앞 maxPick 장까지 넣으면(가상 기록은 후보 3장 중 2장) 3가지 경우 12번 모두 통과(2026-12-10 데스크톱 Chrome · Qwen2.5-1.5B)
const REASON_WORD = { lower_than_last: '지난 기록보다 낮아져서', higher_than_last: '지난 기록보다 높아져서', sequence_off: '어긋나서' };
const FIXED_EXAMPLE = { card_id: 'bat_hip_turn', reason: '골반 회전이 지난 기록보다 낮아져서 이 연습을 추천해요.', numbers_used: ['pelvis_peak_velocity'] };
function exampleOf(c) {
  const key = candidateKeys(c)[0];
  const from = key && (c.findings.find((f) => f.key === key) || (c.plan && c.plan.targets.find((t) => t.key === key)));
  if (!from || !from.label || !REASON_WORD[from.is]) return null;
  return { card_id: c.card.id, reason: `${from.label}${josa(from.label, '이', '가')} ${REASON_WORD[from.is]} 이 연습을 추천해요.`, numbers_used: [key] };
}
function examplePicks(candidates, count = COACH_RULES.maxPick) {
  const picks = candidates.slice(0, count).map(exampleOf).filter(Boolean);
  return picks.length ? picks : [FIXED_EXAMPLE];
}

// 프롬프트 글자 수 한도 — 폰 GPU 실측(2026-12-11 갤럭시 S22 · Adreno 7xx · web-llm 0.2.79):
//  490자 통과(20.9초) · 980자 통과(54.8초) · 1,470자에서 GPU 장치 손실(NDArray has already been disposed).
//  프리필(프롬프트 읽기)이 길면 폰 GPU 가 죽는다 — prefill_chunk_size 를 줄여도 모델 파일에 박혀 있어 듣지 않는다.
//  그래서 지시 · 입력을 모두 합쳐 이 한도 아래로 짓는다(테스트가 지킨다 — 넘으면 실패한다)
export const PROMPT_MAX = 1000;
export const promptChars = (messages) => messages.reduce((n, m) => n + m.content.length, 0);

// AI 에게 줄 지시 — 한 줄 한 규칙. 줄마다 실측으로 얻은 것이라 뜻은 그대로 두고 글자만 줄였다(2026-12-11 · PROMPT_MAX)
//  · must 줄은 넣을 카드 · 뺄 카드가 있을 때만 — 없는 칸을 설명하면 글자만 먹는다
// 장수는 글로만 막는다 — web-llm 0.2.79 의 문법 엔진은 출력 모양의 maxItems 를 강제하지 않아
// 후보를 통째로 고르는 일이 있었다(2026-12-11 폰 ④ 투구). 범위("1~2장")보다 그 자리의 숫자가 잘 통한다.
function systemPrompt(candidates, firstTime, examples, hasMust, rules) {
  const most = Math.min(rules.maxPick, candidates.length);
  return [
    `야구 훈련 카드 도우미. 후보 ${candidates.length}장 중 ${most}장만 고른다 — 더 고르면 버려진다. 지어내지 않는다.`,
    'reason = 그 카드 numbers 의 name 과 change 로 쓴 한국어 한 문장(10~60자, 「~요.」로 끝). 방향을 뒤집거나, 없는 이름을 쓰거나, 카드 제목을 되풀이하지 않는다.',
    'numbers_used = 그 카드 numbers 의 key.',
    '의학 표현(부상 · 치료 · 통증) · 단정 · 프로 비교 · 연구 · 논문 · 근거 · 구속 · 영어 낱말 · 한자 · 일본어 글자 · 이모지를 쓰지 않는다.',
    ...(firstTime ? ['처음 받는 훈련 방향이다 — 지난번 훈련을 말하지 않는다.'] : []),
    ...(hasMust ? ['must_include 는 꼭 넣고 must_not 는 넣지 않는다.'] : []),
    'JSON 하나만: {"picked":[{"card_id":"","reason":"","numbers_used":[""]}]}',
    `예시(모양만): ${JSON.stringify({ picked: examplePicks(candidates, examples) })}`,
  ].join('\n');
}

// AI 에게 보여 줄 후보 — 앞 maxPick + 1 장까지만(AI 는 1~2장만 고르고 후보는 차이가 큰 순서라, 뒤쪽 카드는 글자만 먹는다).
//  · 꼭 넣을 카드(이어가는 훈련)는 빼지 않는다
//  · 자른 목록을 프롬프트 · 출력 모양 · 4단계가 함께 쓴다 — 보여 주지 않은 카드를 고를 수 있게 두면 그 카드의 숫자를 지어내 되돌려진다
export const promptCandidates = (candidates, rules = COACH_RULES) => candidates.filter((c, i) => c.plan || i < rules.maxPick + 1);

export function buildMessages(findings, candidates, feedback = null, verdict = null, rules = COACH_RULES) {
  const firstTime = !(verdict && verdict.plan);
  const must_not = verdict ? changedCards(verdict).map((v) => v.card_id) : [];
  const must_include = candidates.filter((c) => c.plan).map((c) => c.card.id);
  const user = JSON.stringify({
    // 카드를 고르게 한 숫자만 준다 — 다른 숫자(무릎 각도 등)를 주면 그 숫자로 이유를 쓰고 값까지 지어냈다(2026-12-10)
    //  · 카드 제목 · findings 글 · last_plan 은 주지 않는다: 폰 글자 한도에 맞춰 뺐고, 뺀 채로 4단계를 통과했다(2026-12-11)
    //    이어가는 카드의 이유는 AI 가 아니라 앱이 쓰므로(PLAN_REASON) last_plan 은 must_include · must_not 로 충분하다
    cards: candidates.map((c) => ({ id: c.card.id, numbers: candidateNumbers(c) })),
    ...(must_include.length ? { must_include } : {}),
    ...(must_not.length ? { must_not } : {}),
  });
  const tail = feedback ? [{ role: 'user', content: `앞의 답을 고쳐 다시 JSON 으로만 답해 주세요. 문제: ${feedback}` }] : [];
  const hasMust = !!(must_include.length || must_not.length);
  // 예시는 후보 maxPick 장까지 주는 게 가장 잘 통했지만(2026-12-10) 글자를 가장 많이 먹는다 —
  // 한도를 넘으면 예시를 한 장으로 줄인다(그래도 넘으면 그대로 간다: 4단계가 받아서 고쳐 묻는다)
  const ladder = [...new Set([rules.maxPick, 1])];
  for (const examples of ladder) {
    const messages = [{ role: 'system', content: systemPrompt(candidates, firstTime, examples, hasMust, rules) }, { role: 'user', content: user }, ...tail];
    if (promptChars(messages) <= PROMPT_MAX || examples === ladder[ladder.length - 1]) return messages;
  }
}

// AI 출력 모양(web-llm 이 이 모양으로만 내게 강제한다) — card_id 는 후보로, numbers_used 는 후보 카드의 근거 숫자로 좁힌다
//  · reason 에는 글자 수(minLength · maxLength)를 걸지 않는다 — 걸면 출력 틀을 만드는 데만 252초가 걸렸다(빼면 1.2초, 2026-12-07 데스크톱 Chrome 실측).
//    폰에서는 그 사이에 기다리는 한도가 지나 AI 답을 아예 못 쓴다. 글자 수는 4단계가 보고(reasonMin · reasonMax) 틀리면 다시 묻는다
//  · 글자 종류도 걸지 않는다 — web-llm 0.2.88 의 문법 엔진(xgrammar 0.1.27)은 pattern 의 한글 묶음([가-힣])을 잘못 읽어 바른 문장도 막는다(2026-12-07 확인)
//  · card_id 는 후보만(바꾸기 카드는 후보에 없다). 이어가는 카드 수보다 적게 고를 수 없다
//  · 후보 카드에 근거 숫자가 하나도 없으면(이어가는 카드의 숫자를 이번에 다 못 잼) 쓸 수 있는 숫자로 — 그 카드의 숫자는 앱이 바꿔 쓴다
export function outputSchema(candidates, usable) {
  const mustPick = candidates.filter((c) => c.plan).length;
  const keys = [...new Set(candidates.flatMap(candidateKeys))];
  return {
    type: 'object', required: ['picked'],
    properties: {
      picked: { type: 'array', minItems: Math.max(1, mustPick), maxItems: COACH_RULES.maxPick, items: { type: 'object', required: ['card_id', 'reason', 'numbers_used'],
        properties: { card_id: { type: 'string', enum: candidates.map((c) => c.card.id) }, reason: { type: 'string' }, numbers_used: { type: 'array', minItems: 1, items: { type: 'string', enum: keys.length ? keys : usable } } } } },
    },
  };
}

// AI 가 쓴 문장 하나의 첫 문제. 없으면 null · name = 「bat_hip_turn 이유」처럼 문장 이름
//  · 글자 수는 출력 모양이 아니라 여기서 본다(outputSchema 설명) — 그래서 min · max 를 둘 다 받는다
function textError(text, name, min, max) {
  const t = typeof text === 'string' ? text.trim() : '';
  const len = [...t].length;
  if (!t) return `${name}${josa(name, '이', '가')} 비었어요`;
  if (len < min) return `${name}${josa(name, '이', '가')} ${len}자예요(${min}자 이상)`;
  if (len > max) return `${name}${josa(name, '이', '가')} ${len}자예요(${max}자 이내)`;
  if (FORBIDDEN.test(t)) return `${name}에 쓰면 안 되는 표현이 있어요: 「${t.match(FORBIDDEN)[0]}」`;
  if (!ENDED.test(t)) return `${name} 문장이 끝나지 않았어요(「~요.」로 끝내 주세요)`;
  if (hasEnglish(t)) return `${name}에 영어 낱말이 있어요(한국어로만 써 주세요)`;
  const bad = badChars(t);
  if (bad.length) return `${name}에 쓸 수 없는 글자가 있어요: 「${bad.join('')}」(상용 한글 · 숫자로만 써 주세요)`;
  return null;
}

// 새로 고른 카드의 이유 검사 → 첫 문제 | null
//  · ctx.labels = 이번 기록의 { key: 지표 이름표 }, ctx.firstTime = 0단계가 「처음 받는 훈련 방향」
function reasonError(p, c, ctx, rules) {
  const name = `${p.card_id} 이유`;
  const plain = textError(p.reason, name, rules.reasonMin, rules.reasonMax);
  if (plain) return plain;
  const t = p.reason.trim(), keys = candidateKeys(c);
  const against = c.findings.map((f) => AGAINST[f.is]).find((re) => re && re.test(t));
  if (against) return `${name}의 방향이 숫자와 반대예요: 「${t.match(against)[0]}」(${c.findings.map((f) => `${f.label} ${IS_TEXT[f.is]}`).join(', ')})`;
  const other = Object.entries(ctx.labels || {}).find(([k, label]) => label && !keys.includes(k) && t.includes(label));
  if (other) return `${name}에 이 카드를 고르게 한 숫자가 아닌 「${other[1]}」 이름이 있어요`;
  if (ctx.firstTime && PAST_TRAINING.test(t)) return `${name}에서 없는 지난번 훈련을 말했어요(처음 받는 훈련 방향이에요)`;
  return null;
}

// 이번 기록의 지표 이름표 { key: label } — 4단계 「다른 숫자 이름」 검사가 쓴다
export const labelsOf = (session) => ({ ...Object.fromEntries((session.metrics || []).map((m) => [m.key, m.label])), [SEQUENCE_KEY]: '회전 순서' });

// ── 4단계 · 검사 → [실패 이유] (빈 배열 = 통과)
//  · banned = 0단계에서 바꾸기로 한 카드 id. 후보 중 plan 칸이 있는 카드(이어가는 카드)는 꼭 들어가야 한다
//  · ctx = { labels, firstTime } (reasonError). 요약은 AI 가 쓰지 않는다(앱 문장)
//  · 이어가는 카드의 이유 · 근거 숫자는 앱이 바꿔 쓰므로 글 · 카드 숫자는 검사하지 않는다 — 버릴 글 때문에 AI 에게 다시 묻지 않게
export function validatePick(out, candidates, usable, rules = COACH_RULES, banned = [], ctx = {}) {
  const errs = [], byId = new Map(candidates.map((c) => [c.card.id, c])), ok = new Set(usable);
  if (!out || typeof out !== 'object' || !Array.isArray(out.picked)) return ['JSON 모양이 아니에요(picked 목록이 없어요)'];
  if (!out.picked.length || out.picked.length > rules.maxPick) errs.push(`카드는 1~${rules.maxPick}장이어야 해요(${out.picked.length}장)`);
  const seen = new Set();
  for (const p of out.picked) {
    if (p && banned.includes(p.card_id)) { errs.push(`지난번에 바꾸기로 한 카드예요: ${p.card_id}`); continue; }
    if (!p || !byId.has(p.card_id)) { errs.push(`후보에 없는 카드예요: ${p && p.card_id}`); continue; }
    if (seen.has(p.card_id)) errs.push(`같은 카드를 두 번 골랐어요: ${p.card_id}`);
    seen.add(p.card_id);
    const c = byId.get(p.card_id), keys = candidateKeys(c);
    const reasonErr = c.plan ? null : reasonError(p, c, ctx, rules);
    if (reasonErr) errs.push(reasonErr);
    const used = Array.isArray(p.numbers_used) ? p.numbers_used : [];
    if (!used.length) errs.push(`${p.card_id} 근거 숫자가 비었어요`);
    for (const k of used) {
      if (!ok.has(k)) errs.push(`${p.card_id} 근거 숫자 ${k} 는 1단계에서 뺐거나 없는 숫자예요`);
      else if (!c.plan && !keys.includes(k)) errs.push(`${p.card_id} 근거 숫자 ${k} 는 이 카드를 고르게 한 숫자가 아니에요(${keys.join(', ')} 중에서)`);
    }
  }
  for (const c of candidates) {
    if (c.plan && !seen.has(c.card.id)) errs.push(`지난번에 이어가기로 한 카드가 빠졌어요: ${c.card.id}`);
  }
  return errs;
}

// AI 없이: 1~2장, 설명은 카드의 why
//  · 후보 순서 = 이어가는 카드 먼저(planCandidates), 남는 칸은 findings 가 큰 순서 — 그래서 앞에서부터 자르면 규칙이 지켜진다
export function rulePick(candidates, rules = COACH_RULES) {
  const top = candidates.slice(0, rules.maxPick);
  return {
    picked: top.map((c) => ({ card_id: c.card.id, reason: reasonOf(c, c.card.why, rules), numbers_used: candidateKeys(c) })),
    summary: summaryOf(top, findingSummary(top)),
  };
}

// 규칙 요약: 고른 카드 중 이번에 가장 크게 달라진 숫자
function findingSummary(top) {
  const withFinding = top.find((c) => c.findings.length);
  return withFinding ? findingText(withFinding.findings.slice().sort((a, b) => b.size - a.size)[0]) : '';
}

// 이어가는 카드의 이유와 전체 요약은 코드가 쓴다 — 규칙 결과는 rulePick, AI 결과는 runCoach 의 withCodeText 가 이 두 함수를 쓴다
//  · written = AI 가 쓴 이유(또는 카드 설명) · 가장 크게 달라진 숫자 문장. 이어가는 카드가 없으면 그대로 쓴다
// AI 가 이유 앞에 카드 제목을 되풀이할 때가 있다(2026-12-08 기기 점검: 「하체부터 돌리기 — 골반 회전이 지난 기록보다 …」)
//  · 제목은 화면 바로 위에 있으니 앞머리만 뗀다. 긴 제목부터 보고(shortTitle 은 title 의 앞토막이다),
//    구분 기호(4단계가 허용하는 — − - : , ·)가 뒤따를 때만 떼서 조사를 먹지 않게 하고,
//    남는 글이 reasonMin 보다 짧으면 그대로 둔다 — 4단계를 통과한 글을 짧게 만들지 않게
function dropTitleHead(card, text, rules = COACH_RULES) {
  const t = String(text).trim();
  for (const head of [card.title, shortTitle(card)]) {
    if (!t.startsWith(head)) continue;
    const rest = (t.slice(head.length).match(/^\s*[—−:,·-]\s*(.+)$/) || [])[1];
    if (rest && [...rest.trim()].length >= rules.reasonMin) return rest.trim();
  }
  return t;
}

const reasonOf = (c, written, rules = COACH_RULES) => (c.plan ? PLAN_REASON[c.plan.decision] : dropTitleHead(c.card, written, rules));
function summaryOf(top, written) {
  const kept = top.filter((c) => c.plan), added = top.filter((c) => !c.plan);
  if (!kept.length) return written;
  const titles = (list) => list.map((c) => `「${shortTitle(c.card)}」`).join(' · ');
  return `지난번 ${titles(kept)} 훈련을 이어서 해요.${added.length ? ` ${titles(added)} 훈련도 더해요.` : ''}`;
}

const parseJson = (text) => { try { return JSON.parse(String(text).trim().replace(/^```(?:json)?\s*|\s*```$/g, '')); } catch (e) { return null; } };

// 전체 실행 → { status: 'ok' | 'retake' | 'none', source: 'ai' | 'rules' | null, picked: [{ card, reason, numbers_used }], summary, findings, check, steps }
//  · llm = async (messages, schema) → 글자 | null(AI 없이). timeout = (ms) → 그만큼 뒤에 끝나는 Promise (시험에서 바꿔 끼운다)
//  · plan = 0단계에서 확인할 지난번 훈련(lastPlan) | null. 결과의 plan_check = 0단계 판정(judgePlan)
// 첫 기록: 훈련은 이 선수의 지난 기록과 견줘서만 고른다 — 연구실 평균과 견주지 않는다
//  · 휴대폰 영상으로 잰 숫자는 연구실 장비와 재는 방법이 달라, 60fps 투구 회전 속도가 논문 평균의 2~3배로 나오기도 했다(rules.js SPIN_MAX)
const FIRST_RECORD = '첫 기록이라 오늘 숫자를 기준으로 저장해 둬요. 연구실 평균과는 재는 방법이 달라 견주지 않아요. 같은 자리 · 같은 조건으로 다음에 한 번 더 찍으면, 달라진 숫자를 보고 훈련을 골라 드려요.';
export async function runCoach({ snapshot, cards, llm = null, plan = null, rules = COACH_RULES, timeout = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  const { cur, prev, check, findings, verdict, candidates } = prepareCoach({ snapshot, cards, plan, rules });
  const changed = changedCards(verdict), banned = changed.map((v) => v.card_id);
  const firstTime = !verdict.plan, ctx = { labels: labelsOf(cur), firstTime };
  const steps = [], step = (n, title, lines) => steps.push({ n, title, lines });
  step(0, '지난번 훈련 확인', verdict.lines);
  step(1, '측정 점검', check.lines);
  const done = (o) => ({ findings: [], candidates: [], picked: [], summary: '', source: null, check, steps, plan_check: verdict, ...o });
  if (check.stop) return done({ status: 'retake', summary: `${check.stop}. ${RETAKE}` });

  // 아래 % 는 MIN_CHANGE_PCT 가 아니라 rules.minChange 로 쓴다 — 시험이 rules 를 바꿔 넘길 수 있어서
  step(2, '비교 분석', [
    prev ? `지난 기록(${String(prev.recorded_at).slice(0, 10)})과 견줬어요. 연구실 참고 범위로는 고르지 않아요.` : '지난 기록이 없어 회전 순서만 봤어요.',
    ...(findings.length ? findings.map(findingText) : [`지난 기록과 흔들림 폭(±)보다 크게, ${Math.round(rules.minChange * 100)}% 넘게 달라진 숫자가 없어요.`]),
    candidates.length ? `조건이 맞는 훈련 카드 ${candidates.length}장: ${candidates.map(candidateText).join(' · ')}` : '조건이 맞는 훈련 카드가 없어요.',
    ...(changed.length ? [`지난번 훈련에서 바꾸기로 한 카드는 뺐어요: ${changed.map((v) => `「${v.card.title}」`).join(' · ')}.`] : []),
  ]);
  if (!candidates.length) return done({ status: 'none', findings, summary: prev ? '지금 숫자로는 따로 권할 훈련이 없어요. 같은 조건으로 꾸준히 찍어 지난 기록과 견줘 보세요.'
    : FIRST_RECORD });

  // AI 에게 보여 줄 후보(프롬프트 글자 한도). 출력 모양 · 4단계도 이 목록으로 — 규칙 결과(rulePick)는 후보 전체를 그대로 쓴다
  const shown = promptCandidates(candidates, rules);
  const byId = new Map(candidates.map((c) => [c.card.id, c]));
  // 이어가는 카드의 근거 숫자는 AI 가 고른 것 말고 그 카드의 숫자(이번 finding + 이번에 잰 처방 숫자)로 — AI 는 출력 모양 때문에
  //  숫자를 하나는 꼭 내야 해서, 처방 숫자를 다 못 잰(판단 보류) 카드에 상관없는 숫자를 붙일 수 있다
  const numbersFor = (p) => { const c = byId.get(p.card_id); return c.plan ? candidateKeys(c) : p.numbers_used; };
  const finish = (out, source, lines) => {
    step(4, '검사', lines);
    return { status: 'ok', source, findings, candidates, check, steps, plan_check: verdict, summary: out.summary,
      picked: out.picked.map((p) => ({ card: byId.get(p.card_id).card, reason: p.reason, numbers_used: numbersFor(p) })) };
  };
  // AI 결과의 요약 · 이어가는 카드 이유를 코드 문장으로 쓴다(규칙 결과와 같은 문장 — rulePick). AI 가 요약을 내도 쓰지 않는다
  const withCodeText = (out) => {
    const top = out.picked.map((p) => byId.get(p.card_id));
    return { summary: summaryOf(top, findingSummary(top)), picked: out.picked.map((p, i) => ({ ...p, reason: reasonOf(top[i], p.reason, rules) })) };
  };
  const hasPlan = candidates.some((c) => c.plan);
  const order = hasPlan ? '지난번 훈련에서 이어가는 카드를 먼저 넣고, 남는 칸은 차이가 큰 순서로' : '차이가 큰 순서로';
  const howWritten = hasPlan ? '설명은 카드에 적힌 문장(이어가는 카드는 앱이 정한 문장)' : '설명은 카드에 적힌 문장';
  const rules_ = () => rulePick(candidates, rules);
  if (!llm) {
    step(3, '훈련 방향', [`AI 없이 받기라 규칙으로 골랐어요: ${order} 카드를 고르고, ${howWritten}을 써요.`]);
    return finish(rules_(), 'rules', ['규칙 결과라 AI 검사는 하지 않았어요.']);
  }
  const lines3 = [], lines4 = [], started = Date.now();
  let feedback = null;
  for (let attempt = 0; attempt <= rules.maxRetries; attempt++) {
    const left = rules.timeoutMs - (Date.now() - started);
    if (left <= 0) break;
    let text;
    try {
      const messages = buildMessages(findings, shown, feedback, verdict, rules);
      text = await Promise.race([llm(messages, outputSchema(shown, check.usable)), timeout(left).then(() => { throw new Error('timeout'); })]);
    } catch (e) {
      lines3.push(e.message === 'timeout' ? `${Math.round(rules.timeoutMs / 1000)}초 안에 AI 답이 오지 않았어요.` : `AI 실행이 멈췄어요(${e.message}).`);
      break;
    }
    const out = parseJson(text), errs = validatePick(out, shown, check.usable, rules, banned, ctx);
    lines3.push(`${attempt ? `다시 ${attempt}번째: ` : ''}AI 가 후보 ${shown.length}장 중 ${out && Array.isArray(out.picked) ? out.picked.map((p) => p && p.card_id).join(', ') : '(읽을 수 없는 답)'} 을 골랐어요.`);
    if (!errs.length) {
      const pastCheck = firstTime ? ', 없는 지난번 훈련 언급' : '';
      const planCheck = verdict.plan ? ', 지난번 훈련(이어갈 카드 · 바꿀 카드)' : '';
      const byCode = out.picked.some((p) => byId.get(p.card_id).plan) ? ' 이어가는 카드의 이유는 AI 글 대신 앱이 정한 문장으로 바꿨어요(그 글은 검사하지 않았어요).' : '';
      const checked = `후보 안의 카드인지, 근거 숫자(그 카드를 고르게 한 숫자만), 글자 수, 글자(상용 한글 · 숫자 · 정한 부호만), 방향(숫자가 달라진 쪽과 같은지), 다른 숫자 이름, 쓰면 안 되는 표현${pastCheck}${planCheck}`;
      step(3, '훈련 방향 (AI)', lines3);
      return finish(withCodeText(out), 'ai', [...lines4, `${checked}을 확인했어요 — 통과. 요약은 AI 가 아니라 앱이 정한 문장이에요.${byCode}`]);
    }
    lines4.push(`되돌림 ${attempt + 1}: ${errs.join(' / ')}`);
    feedback = errs.join(' / ');
  }
  step(3, '훈련 방향 (AI)', lines3);
  return finish(rules_(), 'rules', [...lines4, `AI 결과를 쓰지 못해 규칙 결과로 바꿨어요(${order} · ${howWritten}).`]);
}

// 지난 기록을 못 찾은 이유(결과 카드 · 「과정 보기」에 보인다) — 앱은 선수를 영상으로 알아보지 않는다. 이름 글자가 같거나 사용자가 묶은 이름만 같은 선수(players.js)
//  · name = 지금 이름 칸, later = 같은 이름 · 같은 동작에서 지금 기록보다 나중에 저장한 기록 수, others = 같은 동작의 다른 저장 이름들, motion = '타격' | '투구'
export function noPrevReason({ name, later = 0, others = [], motion = '' }) {
  if (!name) return '선수 이름 칸이 비어 있어 지난 기록을 찾지 못했어요. 저장할 때 쓴 이름을 똑같이 넣고 다시 눌러 주세요.';
  if (later > 0) return `지금 연 기록이 「${name}」의 첫 ${motion} 기록이라 견줄 지난 기록이 없어요. 나중에 저장한 기록을 열고 눌러 주세요.`;
  const list = others.slice(0, 5).map((n) => `「${n}」`).join(', ');
  return `「${name}」 이름으로 저장한 다른 ${motion} 기록이 없어요. 이름이 한 글자라도(띄어쓰기 포함) 다르면 다른 선수로 봐요.${list ? ` 저장된 다른 이름: ${list}. 같은 선수면 아래에서 묶어 주세요.` : ''}`;
}

// 공개 범위: 카드는 모드와 상관없이 다 쓰고, 승인 전 카드를 쓴 결과에 「초안」을 붙인다(카드마다의 근거 수준은 evidenceText)
//  · 전에는 일반 모드에서 승인(coach_approved) 카드만 썼는데, 10장이 다 draft 라 평범한 주소에서는
//    AI 코치 칸이 끝까지 열리지 않았다(2026-12-08 확인). 승인 절차는 docs/COACH.md 그대로 남는다
export const draftCard = (card) => !(card && card.evidence && card.evidence.status === 'coach_approved');
// 지금은 10장이 다 draft 다 — 「확인 전」이 아니라 「아직 아무 지도자도 확인하지 않았다」가 사실이다(docs/COACH.md 승인 절차)
export const DRAFT_NOTE = '베타 · 아직 지도자 확인을 받지 않은 초안이에요';
// 근거 수준 글자 — assets/motion/evidence.json 의 levels 와 같다(시험이 본다)
export const EVIDENCE_LEVEL = { supported: '뒷받침하는 연구 있음', mixed: '연구 결과 엇갈림', weak: '관련 연구 약함', context: '직접 근거 없음 · 확인용' };
export const evidenceText = (card) => {
  const e = card.evidence || {}, level = EVIDENCE_LEVEL[e.level];
  if (e.status === 'coach_approved') return level ? `코치 확인 · ${level}` : '코치 확인';
  return Array.isArray(e.refs) && e.refs.length && level ? `논문 검토 초안 · ${level}` : '초안 · 근거 확인 필요';
};
