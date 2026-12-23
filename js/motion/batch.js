// 동작 분석 — 여러 투구 · 스윙을 표로 묶어 보는 계산 (순수 함수): 줄 만들기 · 평균과 편차 · 구종 · 선수끼리 묶기 · 엑셀 칸
//  · 화면: page-batch.js(한 영상의 표) · page-group.js(여러 선수 비교), 저장: setbook.js, 파일: xlsx.js
import { PT_TYPES } from '../constants.js';   // 기록 앱과 같은 구종 이름
import { metricList, summarize, sequenceOf, entrySequenceText, QUALITY_TEXT } from './metrics.js?v=29';
import { roundSpread } from './spread.js?v=45';
import { oldCalc } from './analyze.js?v=48';

export const TYPES = [...PT_TYPES, '투심', '싱커', '스플리터', '스위퍼', '너클커브', '너클볼'];
export const NO_TYPE = '구종 안 적음';

const num = (v) => typeof v === 'number' && Number.isFinite(v);

// ── 줄 ─────────────────────────────────────────────────────
export const ROW_FAIL = { short: '분석 못 함 · 구간이 너무 짧음', noPose: '분석 못 함 · 선수를 못 찾음', other: '분석 못 함 · 감싼 선수가 아닌 사람만 보임', twin: '옆 줄과 같은 순간이라 세지 않음' };
export const failText = (r) => ROW_FAIL[r.fail] || '분석 못 함';

// 찾은 순간 m(page-find.js foundMoments) + 잰 것 got(page-analyze.js measure) → 표의 줄
//  · sure = 찾기가 확실(true) · 후보(false)로 나눴나. 나누지 않는 찾기(선수를 감싸지 않음)면 null
//  · foundAt = 찾기가 알려 준 시각, at = 분석이 고른 릴리스 · 임팩트 시각. range = 잰 구간(다시 열면 같은 숫자가 나온다)
//  · leaveCands = 확실한 순간이 하나라도 있으면 후보는 처음부터 「빼기」(긴 중계 영상에서 후보 대부분이 다시 보기 화면이었다)
export function rowOf(m, got, leaveCands = false) {
  const row = { foundAt: m.at, at: got.at, range: m.range, sure: m.sure ?? null, type: '', skip: leaveCands && m.sure === false };
  if (!got.result.ok) return { ...row, fail: got.other ? 'other' : got.result.reason };
  return { ...row, fail: null, quality: got.result.quality.level, ...sequenceOf(got.result), metrics: summarize(got.result), spread: roundSpread(got.spread) };
}

// 찾은 순간 둘이 같은 릴리스 · 임팩트로 모였으면 더 가까운 쪽만 남긴다(한 번 던진 것을 두 번 세지 않게)
//  · slow = 촬영 속도. 시각은 영상 초라 슬로모션이면 그만큼 벌어진다
export const TWIN_S = 0.3;
export function markTwins(rows, slow = 1) {
  const gap = (r) => Math.abs(r.at - r.foundAt);
  const beats = (a, b) => gap(a) < gap(b) || (gap(a) === gap(b) && rows.indexOf(a) < rows.indexOf(b));
  const isTwin = (r) => !r.fail && rows.some((o) => o !== r && !o.fail && Math.abs(o.at - r.at) < TWIN_S * slow && beats(o, r));
  return rows.map((r) => (isTwin(r) ? { ...r, fail: 'twin' } : r));
}

// 분석이 됐고 사용자가 빼지 않은 줄인가
export const counts = (r) => !r.fail && !r.skip;

// 평균을 내는 줄들: 신뢰도 낮은 줄은 뺀다. 믿을 줄이 하나도 없으면 낮은 줄이라도 쓴다
function usedRows(rows) {
  const live = rows.filter(counts), good = live.filter((r) => r.quality !== 'low');
  return good.length ? good : live;
}

// 이 숫자를 믿기 어려운가(흐리게 보인다): 줄의 신뢰도가 낮거나, 흔들림 폭(±)이 값의 절반 이상
const SHAKY = 0.5;
export const shaky = (r, key) => r.quality === 'low' || (num(r.spread && r.spread[key]) && num(r.metrics[key]) && r.spread[key] >= SHAKY * Math.abs(r.metrics[key]));

// ── 평균 · 편차 ────────────────────────────────────────────
export const SD_MIN = 3;   // 편차는 줄이 이만큼은 있어야 낸다

// 값들 → { n, mean, sd(공마다 달라지는 정도 · 표본 표준편차 | null) } · 값이 없으면 mean 도 null
export function meanSd(values) {
  const v = values.filter(num), n = v.length;
  if (!n) return { n, mean: null, sd: null };
  const mean = v.reduce((a, x) => a + x, 0) / n;
  const sd = n < SD_MIN ? null : Math.sqrt(v.reduce((a, x) => a + (x - mean) ** 2, 0) / (n - 1));
  return { n, mean, sd };
}

// 줄들 → { n(쓴 줄), low(신뢰도가 낮아 뺀 줄), weak(믿을 줄이 하나도 없어 낮은 줄로 냈다), cells: { key: meanSd + shaky } }
//  · shaky = 이 지표는 쓴 값이 모두 믿기 어렵다(줄에서 다 흐리면 평균도 흐리게)
export function averageOf(rows, mode) {
  const used = usedRows(rows);
  const cellOf = (key) => {
    const has = used.filter((r) => num(r.metrics[key]));
    return { ...meanSd(has.map((r) => r.metrics[key])), shaky: has.length > 0 && has.every((r) => shaky(r, key)) };
  };
  const cells = Object.fromEntries(metricList(mode).map((m) => [m.key, cellOf(m.key)]));
  return { n: used.length, low: rows.filter(counts).length - used.length, weak: used.every((r) => r.quality === 'low'), cells };
}

// 줄에 적힌 구종들(목록 차례 · 안 적은 것은 맨 뒤 '')
export function typesIn(rows) {
  const used = new Set(rows.map((r) => r.type || ''));
  return [...TYPES, ''].filter((t) => used.has(t));
}

// ── 여러 선수 비교 ─────────────────────────────────────────
// 표들 + 저장한 기록 → 견줄 줄 [{ name, mode, hand, fps, type, quality, metrics }]
//  · player = 저장 이름 → 같은 선수의 대표 이름(players.js). 이름 없는 것은 누구인지 몰라 뺀다 · 예전 계산 숫자도 뺀다
//  · 같은 공이 여러 번 있으면 하나만: 가장 최근 표 → 예전 표 → 저장한 기록 차례로 먼저 나온 것(sets 는 최신이 앞)
//    그 줄을 「빼기」 했으면 예전 표 · 기록에 남은 같은 공도 넣지 않는다
export function poolRows(sets, log, player) {
  const ownerOf = (o) => ({ name: player(o.name), mode: o.mode, hand: o.hand, fps: o.fps });
  const fromSets = sets.filter((s) => !oldCalc(s)).flatMap((s) => s.rows.filter((r) => !r.fail).map((r) => ({ ...r, ...ownerOf(s), sig: s.video && s.video.sig, slow: s.slow || 1 })));
  const fromLog = log.filter((e) => !oldCalc(e)).map((e) => ({ type: '', quality: e.quality, metrics: e.metrics, spread: e.spread, ...ownerOf(e) }));
  const kept = new Map();   // 선수 · 동작 · 손 → 남긴 줄들(같은 공은 그 안에서만 찾는다 — 표 50개면 줄이 천 개 넘는다)
  for (const r of [...fromSets, ...fromLog].filter((x) => x.name)) {
    const key = JSON.stringify([r.name, r.mode, r.hand]), row = { ...r, numbers: JSON.stringify(r.metrics) };
    const own = kept.get(key) || [];
    if (!own.some((o) => sameBall(o, row))) own.push(row);
    kept.set(key, own);
  }
  return [...kept.values()].flat().filter(counts);
}

// 같은 선수의 두 줄이 같은 공인가: 숫자가 모두 같거나(표의 줄을 기록으로도 저장) 같은 영상의 같은 순간이다(네모 · 엔진을 바꿔 다시 분석하면 숫자는 다르다)
function sameBall(a, b) {
  return a.numbers === b.numbers || (Boolean(a.sig) && a.sig === b.sig && Math.abs(a.at - b.at) < TWIN_S * a.slow);
}

// 견줄 줄 → 선수마다(split 이면 선수 · 구종마다) [{ key, name, hand, type(split 일 때만), fps: [최소, 최대], ...averageOf }]
//  · 좌우를 다 쓰는 선수는 따로(좌타 · 우타 숫자를 섞으면 뜻이 없다)
export function groupRows(rows, mode, split) {
  const map = new Map();
  for (const r of rows.filter((x) => x.mode === mode)) {
    const type = split ? r.type || '' : null, key = JSON.stringify([r.name, r.hand, type]);
    const g = map.get(key) || { key, name: r.name, hand: r.hand, type, rows: [] };
    g.rows.push(r);
    map.set(key, g);
  }
  const order = [...TYPES, ''];
  return [...map.values()]
    .sort((a, b) => a.name.localeCompare(b.name, 'ko') || a.hand.localeCompare(b.hand) || order.indexOf(a.type) - order.indexOf(b.type))
    .map(({ rows: own, ...g }) => ({ ...g, fps: fpsSpan(own), ...averageOf(own, mode) }));
}

function fpsSpan(rows) {
  const f = rows.map((r) => r.fps).filter(num);
  return f.length ? [Math.min(...f), Math.max(...f)] : null;
}

// ── 엑셀 칸 (첫 줄 = 머리글) ────────────────────────────────
const head = (m) => `${m.label}(${m.unit})`;
const round1 = (v) => (num(v) ? Math.round(v * 10) / 10 : null);
const round2 = (v) => (num(v) ? Math.round(v * 100) / 100 : null);

// 표 하나 → 줄 그대로
export function listCells(set) {
  const used = usedRows(set.rows), metrics = metricList(set.mode), shakes = metrics.filter((m) => set.rows.some((r) => r.spread && num(r.spread[m.key])));
  const header = ['번호', '영상 시각(초)', '찾기', '구종', '신뢰도', '전체 평균에 씀', ...metrics.map(head), ...shakes.map((m) => `${m.label} 흔들림 폭(±)`), '회전 순서'];
  return [header, ...set.rows.map((r, i) => {
    const start = [i + 1, round2(r.at ?? r.foundAt), r.sure === null ? null : r.sure ? '확실' : '후보', r.type || null];
    if (r.fail) return [...start, failText(r), '아니요'];
    const values = [...metrics.map((m) => r.metrics[m.key]), ...shakes.map((m) => r.spread[m.key])];
    return [...start, QUALITY_TEXT[r.quality], used.includes(r) ? '예' : '아니요', ...values, entrySequenceText({ ...r, fps: set.fps })];
  })];
}

// 평균 줄들 [{ label, ...averageOf }] → 이름 · 쓴 개수 · 지표마다 평균과 편차
//  · first = 첫 칸 머리글(선수 비교는 이름, 표 하나의 평균은 구분)
export function averageCells(groups, mode, extra = [], first = '이름') {
  const metrics = metricList(mode);
  const header = [first, ...extra.map((x) => x.label), '쓴 개수', '신뢰도가 낮아 뺀 개수', '신뢰도', ...metrics.flatMap((m) => [`${head(m)} 평균`, `${m.label} 편차`])];
  return [header, ...groups.map((g) => [g.label, ...extra.map((x) => x.of(g)), g.n, g.low, g.weak ? '낮은 것뿐' : '보통 이상',
    ...metrics.flatMap((m) => [round1(g.cells[m.key].mean), round1(g.cells[m.key].sd)])])];
}
