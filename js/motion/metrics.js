// 동작 분석 — 지표 이름 · 단위 · 설명 (화면 · 저장 · 이미지가 같은 정의를 쓴다)
import { MIN_FPS } from './rules.js?v=5';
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
export const metricList = (mode) => ROTATION.concat(BY_MODE[mode] || BY_MODE.bat);
export const formatValue = (v) => (typeof v === 'number' && Number.isFinite(v) ? String(Math.round(v)) : '–');

// ['pelvis','trunk','hand'] → '골반 › 몸통 › 손(추정)'
//  · gapMs = 골반 → 몸통 간격(ms). 0 이면 같은 프레임이라 「골반 = 몸통」으로 묶는다
//    묶지 않으면 정렬 순서대로 「골반 › 몸통」이 나와, 「누가 먼저인지 가리기 어려워요」 풀이와 어긋났다(폰 확인 2026-12-03)
export function sequenceText(order, gapMs = null) {
  if (!order || !order.length) return '–';
  const parts = order.map((k) => PART[k]);
  const i = order.indexOf('pelvis'), j = order.indexOf('trunk');
  if (gapMs === 0 && i >= 0 && j >= 0) parts.splice(Math.min(i, j), 2, `${PART.pelvis} = ${PART.trunk}`);
  return parts.join(' › ');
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
  const gap = seq.pelvisToTrunkMs === null ? '' : `골반 → 몸통 ${Math.round(seq.pelvisToTrunkMs)}ms · `;
  const verdict = seq.proximalToDistal === null ? '피크를 찾지 못한 부위가 있어요'
    : seq.pelvisToTrunkMs === 0 ? '골반과 몸통이 같은 프레임이라 누가 먼저인지 가릴 수 없어요'
    : seq.proximalToDistal ? '골반부터 차례로 나왔어요' : '골반 → 몸통 → 손 순서가 아니에요';
  return `${gap}${verdict} · 이 영상은 ${Math.round(seq.resolutionMs)}ms 간격까지만 구분돼요`;
}

export const QUALITY_TEXT = { high: '신뢰도 높음', mid: '신뢰도 보통', low: '신뢰도 낮음' };
export const NOTE_TEXT = {
  noRotation: '빠른 회전 동작을 찾지 못했어요. 스윙 · 투구가 들어간 구간인지 확인해 주세요. 이 경우 회전 순서는 의미가 없어요.',
  jumpy: '관절 위치가 순간적으로 튄 프레임이 있어 계산에서 뺐어요. 회전 속도는 참고만 해 주세요.',
  tooFast: '회전 속도가 사람 몸으로 나오기 어려울 만큼 크게 나왔어요. 인식이 흔들린 결과일 가능성이 커서 신뢰도를 「낮음」으로 뒀어요.',
  lowFps: `초당 ${MIN_FPS}프레임보다 느린 영상이라 골반 · 몸통 회전 속도는 재지 않았어요(실제보다 20~45% 낮게 나와요). 순서는 한 프레임 차이까지만 구분돼요. 슬로모션(120 · 240fps)으로 찍으면 회전 속도까지 재요. 갤럭시 슬로모션 영상이면 위 「촬영 속도」에서 「8배 느림」을 고르세요(갤럭시는 240fps 로 찍어 30fps 로 느리게 저장해요).`,
  lowVisibility: '몸이 가려지거나 화면 밖으로 나간 프레임이 있어요. 전신이 계속 보이게 찍으면 더 정확해요.',
  otherHand: '던지는 손보다 반대 손이 더 빠르게 잡혔어요. 좌투 · 우투를 잘못 골랐거나, 투수 등 쪽(중견수 카메라)에서 찍혀 엔진이 왼쪽 · 오른쪽을 바꿔 잡은 거예요. 팔 · 무릎 숫자가 반대쪽 것일 수 있어 신뢰도를 「낮음」으로 뒀어요. 옆이나 앞에서 찍은 영상으로 분석해 주세요.',
  wobbly: '회전 속도의 흔들림 폭(±)이 값의 절반을 넘어요. 계산을 조금만 바꿔도 크게 달라지는 숫자라 신뢰도를 「낮음」으로 뒀어요. 투수 등 쪽(중견수 카메라)처럼 몸이 겹쳐 보이는 영상에서 자주 생겨요. 옆이나 앞에서 찍은 영상으로 분석해 주세요.',
};
// 신뢰도 안내 문구. 사람을 놓친 비율처럼 숫자가 있는 것은 실제 값을 넣어 준다
export function noteText(key, quality) {
  if (key !== 'lowVisibility' && key !== 'jumpy') return NOTE_TEXT[key];
  if (key === 'jumpy') return `임팩트 · 릴리스 앞뒤 프레임의 ${Math.round(quality.jumpRatio * 100)}%에서 골반 · 어깨 위치가 순간적으로 튀어 계산에서 뺐어요(30%를 넘으면 신뢰도가 「낮음」이에요). 회전 속도는 참고만 해 주세요.`;
  const pct = Math.round((1 - quality.windowValid) * 100);
  return `임팩트 · 릴리스 앞뒤 프레임의 ${pct}%에서 사람을 찾지 못했어요(30%를 넘으면 신뢰도가 「낮음」이에요). 선수가 작게 찍혔거나 앞에 가리는 것이 있으면 생겨요.`;
}

export const FAIL_TEXT = {
  short: '분석 구간이 너무 짧아요. 준비 자세부터 마무리까지 들어가게 구간을 잡아 주세요.',
  noPose: '영상에서 사람을 찾지 못했어요. 한 사람의 전신이 보이는 영상인지 확인해 주세요.',
};
