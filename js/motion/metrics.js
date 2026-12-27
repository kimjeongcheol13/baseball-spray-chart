// 동작 분석 — 지표 이름 · 단위 · 설명 (화면 · 저장 · 이미지가 같은 정의를 쓴다)
import { MIN_FPS, SEQ_MIN_FRAMES, SEQ_MIN_FPS, seqFpsOk, WRIST_SEEN_MIN } from './rules.js?v=21';
const EVENT = { bat: '임팩트', pitch: '릴리스' };

const ROTATION = [
  { key: 'pelvisPeak', label: '골반 회전 피크', unit: '°/s', help: '골반이 타깃 쪽으로 가장 빠르게 돈 순간의 속도' },
  { key: 'trunkPeak', label: '몸통 회전 피크', unit: '°/s', help: '어깨선이 가장 빠르게 돈 순간의 속도' },
  { key: 'maxSeparation', label: '최대 분리각', unit: '°', help: '골반이 어깨보다 먼저 돌아 생긴 꼬임의 최대치' },
];

const BY_MODE = {
  bat: [
    { key: 'stride', label: '스트라이드 폭', unit: '%', help: '두 발 사이 거리 · 다리 길이 대비' },
    { key: 'leadKnee', label: '임팩트 앞무릎', unit: '°', help: '임팩트 때 앞다리가 펴진 정도 (180° = 완전히 폄)' },
    { key: 'trunkTilt', label: '임팩트 몸통 기울기', unit: '°', help: '골반 → 어깨 선이 수직에서 기운 각' },
    { key: 'headMove', label: '머리 이동', unit: '%', help: '착지 → 임팩트 사이 머리가 움직인 거리 · 다리 길이 대비' },
    { key: 'contactFront', label: '컨택 앞 거리', unit: '%', help: '임팩트 때 두 손(배트 끝 아님)이 앞발보다 투수 쪽으로 나간 거리 · 다리 길이 대비 (뒤면 −)' },
    { key: 'contactHeight', label: '컨택 높이', unit: '%', help: '임팩트 때 두 손이 앞 발목보다 높은 정도 · 다리 길이 대비' },
  ],
  pitch: [
    { key: 'stride', label: '스트라이드 폭', unit: '%', help: '두 발 사이 거리 · 다리 길이 대비' },
    { key: 'leadKnee', label: '릴리스 앞무릎', unit: '°', help: '릴리스 때 앞다리가 펴진 정도 (180° = 완전히 폄)' },
    { key: 'trunkTilt', label: '릴리스 몸통 기울기', unit: '°', help: '골반 → 어깨 선이 수직에서 기운 각' },
    { key: 'elbowAtPlant', label: '착지 팔꿈치', unit: '°', help: '앞발이 닿는 순간 던지는 팔 팔꿈치 각' },
    { key: 'armAngle', label: '릴리스 팔 높이', unit: '°', help: '포수 쪽에서 본 어깨 → 손목 선의 각(수평 0° · 머리 위 90°)' },
    { key: 'releaseFront', label: '릴리스 앞 거리', unit: '%', help: '공을 놓을 때 손목이 앞발보다 타자 쪽으로 나간 거리(익스텐션 추정) · 다리 길이 대비 (뒤면 −)' },
    { key: 'releaseHeight', label: '릴리스 높이', unit: '%', help: '공을 놓을 때 손목이 앞 발목보다 높은 정도 · 다리 길이 대비' },
  ],
};

const PART = { pelvis: '골반', trunk: '몸통', hand: '손(추정)' };

export const eventName = (mode) => EVENT[mode] || EVENT.bat;
// 결과에서 기준이 된 순간의 이름 — 손목이 가려 몸통이 가장 빨리 돈 때로 어림했으면(analyze.js byTrunk) 릴리스 · 임팩트라 부르지 않는다
//  · 스윙이 없어 임팩트를 고르지 않았을 때(analyze.js noSwing)도 마찬가지
export const momentName = (r) => (r.events && r.events.noSwing ? '움직임이 가장 빨랐던 때' : r.events && r.events.byTrunk ? '몸통 회전 최고' : eventName(r.mode));
// 앱이 순간을 고르지 않았거나 못 믿을 때 「한눈에」 맨 위에 쓰는 한 줄(insight.js · fieldtalk.js)
export const NO_SWING_TEXT = '빠른 스윙을 찾지 못해 임팩트를 고르지 않았어요. 스윙이 있는 영상이면 「순간 맞추기」에서 임팩트를 직접 골라 주세요.';
export const metricList = (mode) => ROTATION.concat(BY_MODE[mode] || BY_MODE.bat);
export const formatValue = (v) => (typeof v === 'number' && Number.isFinite(v) ? String(Math.round(v)) : '–');

// ['pelvis','trunk','hand'] → '골반 › 몸통 › 손(추정)'
//  · gapMs = 골반 → 몸통 간격(ms). 0 이면 같은 프레임이라 「골반 = 몸통」으로 묶는다
//    묶지 않으면 정렬 순서대로 「골반 › 몸통」이 나와, 「누가 먼저인지 가리기 어려워요」 풀이와 어긋났다(폰 확인 2026-12-03)
export function sequenceText(order, gapMs = null) {
  if (!order || !order.length) return '–';
  const i = order.indexOf('pelvis'), j = order.indexOf('trunk');
  if (gapMs !== 0 || i < 0 || j < 0) return order.map((k) => PART[k]).join(' › ');
  // 손이 골반 · 몸통 사이에 있어도 둘을 빼고 앞선 자리에 「골반 = 몸통」 하나 — 붙어 있다고 보고 둘을 잘라 「골반 = 몸통 › 골반」이 나왔다(2026-12-13)
  const rest = order.filter((k) => k !== 'pelvis' && k !== 'trunk').map((k) => PART[k]);
  rest.splice(Math.min(i, j), 0, `${PART.pelvis} = ${PART.trunk}`);
  return rest.join(' › ');
}

// 골반 → 몸통 순서를 말할 수 있나 → null(말해도 됨) | 'none'(골반 · 몸통 피크를 못 찾음) | 'slow'(초당 SEQ_MIN_FPS 프레임 미만, rules.js) | 'close'(SEQ_MIN_FRAMES 프레임 안쪽 차이)
//  · seq = { pelvisToTrunkMs, resolutionMs(한 프레임 ms) } — 저장한 기록은 { pelvisToTrunkMs: gapMs, resolutionMs: 1000 / fps }
//  · 결과 화면 · 목록 · 코치가 같은 규칙을 쓴다 — 타격 순서 간격(8~12ms)은 120fps 한 프레임 남짓이다
export function orderDoubt(seq) {
  const ms = seq ? seq.pelvisToTrunkMs : null, step = seq ? seq.resolutionMs : null;
  if (typeof ms !== 'number' || !Number.isFinite(ms)) return 'none';
  if (typeof step === 'number' && !seqFpsOk(1000 / step)) return 'slow';
  // 프레임 수로 반올림해 가른다 — 저장한 기록은 간격 · fps 를 반올림해 두어(33ms · 60fps) 2프레임이 1.98프레임으로 보였다
  return typeof step === 'number' && Math.round(Math.abs(ms) / step) < SEQ_MIN_FRAMES ? 'close' : null;
}

// 회전 순서 칸 글: 골반 · 몸통 중 누가 먼저인지 가릴 수 없으면(느린 영상 · 프레임 차이가 작음) 「골반 = 몸통」으로 묶는다
const tied = (seq) => ['slow', 'close'].includes(orderDoubt(seq));
export const sequenceLabel = (seq) => sequenceText(seq.order, tied(seq) ? 0 : seq.pelvisToTrunkMs);

// 저장한 기록의 회전 순서 칸 글(목록 · 비교 표) — fps 가 없는 예전 기록은 저장한 간격 그대로
export function entrySequenceText(e) {
  const seq = typeof e.fps === 'number' && e.fps > 0 ? { pelvisToTrunkMs: e.gapMs, resolutionMs: 1000 / e.fps } : null;
  return sequenceText(e.order, seq && tied(seq) ? 0 : e.gapMs);
}

// 기록 목록 한 줄: 값이 있는 숫자만 앞에서부터 LIST_MAX 개 · 회전 순서 · 느린 영상이면 회전 속도를 재지 않은 까닭
//  · 「골반 –°/s · 몸통 –°/s」처럼 빈칸만 늘어놓지 않는다(30fps 기록 16개 중 14개가 그렇게 보였다, 2026-12-13)
const LIST_MAX = 3;
const SPIN_KEYS = ['pelvisPeak', 'trunkPeak'];
export function entryLine(e) {
  const m = e.metrics || {}, slow = typeof e.fps === 'number' && e.fps < MIN_FPS;
  // 느린 영상은 회전 속도를 재지 않는다(analyze.js hideSpin) — 그 전에 저장한 숫자만 남은 기록에 값이 있어도 보이지 않는다
  const kept = (d) => typeof m[d.key] === 'number' && !(slow && SPIN_KEYS.includes(d.key));
  const shown = metricList(e.mode).filter(kept).slice(0, LIST_MAX).map((d) => `${d.label} ${m[d.key]}${d.unit}`);
  const note = slow ? `초당 ${Math.round(e.fps)}프레임이라 회전 속도는 재지 않았어요` : '';
  return [...shown, entrySequenceText(e), note].filter((t) => t && t !== '–').join(' · ') || '잰 숫자가 없어요';
}

// 저장 · 비교에 쓰는 숫자만 뽑는다 { key: 반올림한 값 | null }
export function summarize(result) {
  const out = {};
  for (const m of metricList(result.mode)) {
    const v = result.metrics[m.key];
    out[m.key] = typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : null;
  }
  return out;
}

// 저장하는 회전 순서: 차례 + 골반 → 몸통 간격(ms). 간격이 0(같은 프레임)이면 목록 · 비교에서도 「골반 = 몸통」으로 보이게
//  · gapMs 가 없는 예전 기록은 차례만으로 보인다
export function sequenceOf(result) {
  const { order, pelvisToTrunkMs: ms } = result.metrics.sequence;
  return { order, gapMs: typeof ms === 'number' ? Math.round(ms) : null };
}

// 지난 기록 대비 문구(숫자 칸 · 한 장 리포트). 비교할 기록이나 값이 없으면 ''
export function deltaText(prev, key, value) {
  const before = prev && prev.metrics[key];
  if (typeof before !== 'number' || typeof value !== 'number') return '';
  const d = Math.round(value) - before;
  return `지난 기록 ${before} · ${d > 0 ? '+' : ''}${d}`;
}

// 회전 순서 풀이 한 줄(숫자 칸 · 한 장 리포트): 골반 → 몸통 간격 · 순서 판정 · 영상이 구분하는 간격
export function sequenceNote(seq) {
  const doubt = orderDoubt(seq);
  const gap = doubt === 'none' || doubt === 'slow' ? '' : `골반 → 몸통 ${Math.round(seq.pelvisToTrunkMs)}ms · `;
  const verdict = doubt === 'slow' ? `초당 ${SEQ_MIN_FPS}프레임보다 느린 영상이라 누가 먼저인지 가리지 않아요`
    : doubt === 'close' ? `골반과 몸통 차이가 ${SEQ_MIN_FRAMES}프레임보다 작아 누가 먼저인지 가릴 수 없어요`
    : seq.proximalToDistal === null ? '피크를 찾지 못한 부위가 있어요'
    : seq.proximalToDistal ? '골반부터 차례로 나왔어요' : '골반 → 몸통 → 손 순서가 아니에요';
  return `${gap}${verdict} · 이 영상은 ${Math.round(seq.resolutionMs)}ms 간격까지만 구분돼요`;
}

export const QUALITY_TEXT = { high: '신뢰도 높음', mid: '신뢰도 보통', low: '신뢰도 낮음' };
export const NOTE_TEXT = {
  rescued: '선수를 거의 찾지 못해서, 확대해서 다시 분석했어요. 숫자가 덜 정확할 수 있으니 분석한 사람이 맞는지 확인해 주세요. 다른 사람이면 「선수 고르기」로 선수를 감싸 주세요.',
  noSwing: '손이 스윙만큼 빠르게 움직인 곳이 없어서 임팩트를 고르지 않았고, 숫자는 「측정 불가」로 비웠어요. 스윙이 있는 영상이면 「순간 맞추기」에서 배트에 공이 맞는 순간을 직접 골라 주세요. 고르면 바로 계산해요. 슬로모션 영상이면 「촬영 속도」가 맞는지도 확인해 주세요.',
  momentSplit: '순간이 한 곳으로 정해지지 않아서 신뢰도를 「낮음」으로 뒀어요. 「순간 맞추기」에서 맞는 순간을 직접 골라 주세요.',
  sightGap: '중간에 선수가 안 보였어요. 「순간 맞추기」에서 확인해 주세요. 지금 순간이 맞으면 가운데 그림을 눌러 주세요.',
  noRotation: '빠른 회전 동작을 찾지 못했어요. 스윙 · 투구가 들어간 구간인지 확인해 주세요. 이 경우 회전 순서는 의미가 없어요.',
  jumpy: '관절 위치가 순간적으로 튄 프레임이 있어 계산에서 뺐어요. 회전 속도는 참고만 해 주세요.',
  tooFast: '회전 속도가 사람 몸으로 나오기 어려울 만큼 크게 나왔어요. 엔진이 몸 방향을 한 번에 바꿔 잡은 순간이라 골반 · 몸통 회전 속도와 그래프는 비웠어요. 다른 숫자는 그대로예요. 슬로모션(120 · 240fps)으로 찍으면 회전을 더 잘 따라가요.',
  oblique: '두 발이 옆으로 덜 벌어져 보여요. 정확히 옆(1루 · 3루 쪽)이 아니라 비스듬히 찍었다면 꼬임 · 보폭 · 공 놓는/맞히는 곳 숫자가 실제보다 작게 나와요.',
  lowFps: `초당 ${MIN_FPS}프레임보다 느린 영상이라 골반 · 몸통 회전 속도는 재지 않았어요(실제보다 20~45% 낮게 나와요). 같은 까닭으로 골반 · 몸통 중 누가 먼저 돌았는지도 가리지 않았어요. 슬로모션(120 · 240fps)으로 찍으면 회전 속도까지 재요. 갤럭시 슬로모션 영상이면 위 「촬영 속도」에서 「8배 느림」을 고르세요(갤럭시는 240fps 로 찍어 30fps 로 느리게 저장해요).`,
  squat: '쪼그려 앉은 사람(포수)을 분석한 것 같아요. 선수 숫자가 아니니 「선수 고르기」로 타자 · 투수를 감싼 뒤 다시 분석해 주세요.',
  blocked: '카메라 바로 앞 사람(심판 · 포수)을 분석한 것 같아요. 타자가 다 보이면 「선수 고르기」로 타자를 감싼 뒤 다시 분석해 주세요. 타자가 그 사람 뒤에 가려 있으면 감싸도 가려진 몸은 읽을 수 없어요 — 옆이나 1루 · 3루 쪽에서 비스듬히 찍어 주세요.',
  noGrip: '방망이를 쥔 모습이 거의 안 보였어요. 타자가 아닌 사람(심판 · 포수)을 분석한 것 같아요. 「선수 고르기」로 타자를 감싼 뒤 다시 분석해 주세요.',
  legsHidden: '스윙 전에 다리가 잘 안 보였어요(가려졌거나 화면 밖). 하체 숫자는 엔진이 짐작한 것이에요. 포수 · 심판을 분석했다면 「선수 고르기」로 타자를 감싼 뒤 다시 분석해 주세요.',
  tiny: '선수가 너무 작게 찍혔어요. 공을 놓는 · 맞히는 순간을 잘못 짚었을 수 있어 신뢰도를 「낮음」으로 뒀어요. 영상에서 그 순간이 맞는지 확인하고, 다르면 직접 골라 주세요.',
  lowVisibility: '몸이 가려지거나 화면 밖으로 나간 프레임이 있어요. 전신이 계속 보이게 찍으면 더 정확해요.',
  otherHand: '고른 손이 아니라 반대 손이 공을 던진 것처럼 잡혔어요. 좌투 · 우투를 잘못 골랐거나, 투수 등 쪽(중견수 카메라)에서 찍혀 엔진이 왼쪽 · 오른쪽을 바꿔 잡은 거예요. 팔 · 무릎 숫자가 반대쪽 것일 수 있어 신뢰도를 「낮음」으로 뒀어요. 옆이나 앞에서 찍은 영상으로 분석해 주세요.',
  otherSide: '준비 자세(방망이를 쥔 손의 위치)가 고른 것과 반대 타석으로 보였어요. 좌타 · 우타를 잘못 고른 것 같아요. 앞다리 숫자(앞 무릎 · 보폭 · 맞히는 곳)가 반대 다리 것일 수 있어 신뢰도를 「낮음」으로 뒀어요. 위에서 방향을 바꿔 주세요.',
  wristHidden: '손목이 거의 안 보여 손 속도와 공을 놓는 · 맞히는 순간은 재지 못했어요. 손목에 기대는 숫자는 「측정 불가」로 비웠어요. 던지는 팔 · 두 손이 보이게 찍어 주세요.',
  wobbly: '회전 속도의 흔들림 폭(±)이 값의 절반을 넘어요. 계산을 조금만 바꿔도 크게 달라지는 숫자라 신뢰도를 「낮음」으로 뒀어요. 투수 등 쪽(중견수 카메라)처럼 몸이 겹쳐 보이는 영상에서 자주 생겨요. 옆이나 앞에서 찍은 영상으로 분석해 주세요.',
};
// 신뢰도 안내 문구. 사람을 놓친 비율처럼 숫자가 있는 것은 실제 값을 넣어 준다
//  · pickName = 선수를 고르는 버튼에 지금 적힌 이름(page-core.js pickName)
export function noteText(key, quality, pickName = '선수 고르기') {
  if (key === 'rescued') return NOTE_TEXT.rescued.replace('선수 고르기', pickName);
  if (key === 'wristHidden' && typeof quality.wristSeen === 'number') return wristText(quality.wristSeen, quality.momentLost);
  if (key === 'momentSplit' && quality.splitAt) return NOTE_TEXT[key].replace('않아서', `않아서(${quality.splitAt.map((t) => `${t.toFixed(2)}초`).join(' · ')})`);
  if (key === 'sightGap' && quality.gap) return gapText(quality.gap);
  if (key !== 'lowVisibility' && key !== 'jumpy') return NOTE_TEXT[key];
  if (key === 'jumpy') return `임팩트 · 릴리스 앞뒤 프레임의 ${Math.round(quality.jumpRatio * 100)}%에서 골반 · 어깨 위치가 순간적으로 튀어 계산에서 뺐어요(30%를 넘으면 신뢰도가 「낮음」이에요). 회전 속도는 참고만 해 주세요.`;
  const pct = Math.round((1 - quality.windowValid) * 100);
  return `임팩트 · 릴리스 앞뒤 프레임의 ${pct}%에서 사람을 찾지 못했어요(30%를 넘으면 신뢰도가 「낮음」이에요). 선수가 작게 찍혔거나 앞에 가리는 것이 있으면 생겨요.`;
}

// 분석 구간 가운데나 순간 바로 뒤부터 끝까지(toEnd) 선수가 안 보인 때(spread.js sightGap)
const gapText = ({ from, to, seconds, toEnd, mode }) => (toEnd ? `${from.toFixed(2)}초부터 끝까지 선수가 안 보였어요. ` : `중간에 선수가 ${seconds.toFixed(2)}초 동안 안 보였어요(${from.toFixed(2)}~${to.toFixed(2)}초). `)
  + `그 사이에 ${mode === 'pitch' ? '공을 놓았을' : '공이 맞았을'} 수 있으니 「순간 맞추기」에서 확인해 주세요. 지금 순간이 맞으면 가운데 그림을 눌러 주세요.`;

// 손목이 가려 손 속도를 못 쟀다(rules.js WRIST_SEEN_MIN) — 실제로 보인 비율을 넣는다(내림: 14.6% 가 「15% 미만」인데 15% 로 보이지 않게)
//  · lost = 순간을 앱이 골랐다 → 순간도 못 쟀다. 사람이 정했으면 그 순간의 자세는 쟀다
const wristText = (seen, lost) => `손목이 몸이 보인 프레임의 ${Math.floor(seen * 100)}%에서만 보였어요(${Math.round(WRIST_SEEN_MIN * 100)}% 미만). 가려진 손목을 이어 붙인 값이라 손 속도를 재지 못했어요. `
  + (lost ? '공을 놓는 · 맞히는 순간도 못 짚어서, 손 위치 · 팔 각도와 그 순간의 자세 숫자(앞 무릎 · 몸통 기울기 · 머리 이동)는 「측정 불가」로 비웠어요. 골반 · 몸통 회전 · 꼬임 · 보폭은 몸통이 가장 빨리 돈 때를 기준으로 쟀어요. '
    : '손 위치 · 팔 각도는 「측정 불가」로 비웠어요. 나머지는 직접 고른 순간에서 쟀어요. ')
  + '던지는 팔 · 두 손이 보이게 찍어 주세요.';

export const FAIL_TEXT = {
  short: '분석 구간이 너무 짧아요. 준비 자세부터 마무리까지 들어가게 구간을 잡아 주세요.',
  // 선수가 작거나 그물에 가리면 네모로 감싸도 못 찾았다(352p · 그물 너머 투수 키 약 50픽셀, 2026-12-14) → 다시 찍는 법을 알린다
  noPose: '영상에서 사람을 찾지 못했어요. 선수가 너무 작게(멀리 · 낮은 화질) 찍혔거나 그물 · 물건에 가렸을 수 있어요. 선수가 화면 높이의 절반 이상을 차지하고 전신이 보이게 찍어 주세요.',
};
