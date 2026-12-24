// 동작 분석 — 한 장 리포트의 내용(글자 · 숫자만). 그리기는 report-draw.js, 버튼은 page-report.js
//  · 화면의 숫자 칸과 같은 규칙을 그대로 쓴다: 값 · ± · 참고 범위(insight.js) · 지난 기록 대비 · 회전 순서(metrics.js) · 경기 기록(gamelink.js)
//  · 투수판 · 타자판은 따로 짜지 않는다 — 지표 목록(metricList) · 참고 범위 · 경기 기록 칸이 mode 를 따라 바뀐다
import { metricList, eventName, momentName, formatValue, sequenceLabel, sequenceNote, deltaText, QUALITY_TEXT } from './metrics.js?v=29';
import { summaryLines, referenceLine, changeList } from './insight.js?v=27';
import { headline, talkRows } from './fieldtalk.js?v=23';
import { GAME_ROWS, gameWarnings } from './gamelink.js?v=1';
import { savedMatch } from './export.js?v=32';
import { samePerson } from './players.js?v=1';
import { oldCalc } from './analyze.js?v=50';

const ROLE = { bat: '타자', pitch: '투수' };
const AUDIENCE = { player: '선수용', analyst: '전력분석용' };
const MAX_LINES = 3;   // 「한눈에 보기」는 앞의 세 줄만(화면의 풀이 목록과 같은 순서)
export const REPORT_NOTE = '휴대폰 카메라 한 대로 찍은 영상에서 추정한 값이에요. 측정 장비 값과 다를 수 있으니, 같은 자리 · 같은 방법으로 찍은 내 기록끼리 견주는 데 써 주세요.';

const two = (n) => String(n).padStart(2, '0');
export const dateText = (d) => `${d.getFullYear()}.${two(d.getMonth() + 1)}.${two(d.getDate())}`;
const spreadText = (s) => (typeof s === 'number' && s >= 0.5 ? `± ${Math.round(s)}` : '');   // 화면 숫자 칸과 같은 기준

// 지표 하나 → { label, value, unit, spread, ref({ text, position } | null), delta }
function metricRow(m, r, spread, prev) {
  const v = r.metrics[m.key], s = spread[m.key];
  return {
    key: m.key, label: m.label, value: formatValue(v), unit: m.unit, spread: spreadText(s),
    ref: referenceLine(r.mode, m.key, v, r.quality.level, s), delta: deltaText(prev, m.key, v),
  };
}

// 기록 앱 성적(gamelink.js gameStats) → { rows: [{ label, value }], warnings } | null
function gameBlock(stats, mode) {
  if (!stats) return null;
  return { rows: GAME_ROWS[mode].map(([label, value]) => ({ label, value: value(stats) })), warnings: gameWarnings(stats, mode) };
}

// result = analyzeMotion 결과 · spread = 흔들림 폭 · prev = 같은 선수의 지난 기록 | null · caution = 믿기 어려운 부분(page-results cautionOf)
// name · side('우투') · at = 기록 시각 · stats = 기록 앱 성적 | null
// audience = 'player'(선수용: 현장 말 줄 · 숫자 없음) | 'analyst'(전력분석용: 풀이 · 숫자 · 회전 순서)  →  리포트 내용
export function reportModel({ result: r, spread, prev = null, caution = {}, name = '', side = '', at = new Date(), stats = null, audience = 'analyst' }) {
  const s = spread || {};
  if (audience === 'player') return playerModel(r, s, prev, caution, { name, side, at, stats });
  return {
    mode: r.mode,
    audience: 'analyst',
    title: `${ROLE[r.mode]} 동작 리포트 · ${AUDIENCE.analyst}`,
    who: [String(name).trim() || '이름 없음', side, QUALITY_TEXT[r.quality.level]].filter(Boolean).join(' · '),
    date: dateText(at),
    event: momentName(r),
    lines: summaryLines(r, prev, s, caution).slice(0, MAX_LINES),
    rows: metricList(r.mode).map((m) => metricRow(m, r, s, prev)),
    sequence: { text: sequenceLabel(r.metrics.sequence), note: sequenceNote(r.metrics.sequence) },
    game: gameBlock(stats, r.mode),
    note: REPORT_NOTE,
  };
}

// 선수용 리포트: 맨 위 한 줄 + 현장 말 줄(화면 선수용과 같은 글) · 경기 기록
function playerModel(r, s, prev, caution, { name, side, at, stats }) {
  const change = prev ? changeList(r.metrics, prev, s) : null;
  return {
    mode: r.mode,
    audience: 'player',
    title: `${ROLE[r.mode]} 동작 리포트 · ${AUDIENCE.player}`,
    who: [String(name).trim() || '이름 없음', side].filter(Boolean).join(' · '),
    date: dateText(at),
    event: momentName(r),
    talk: { head: headline(r), rows: talkRows(r, change, caution) },
    game: gameBlock(stats, r.mode),
    note: REPORT_NOTE,
  };
}

// 지금 분석의 저장 기록(self)과 같은 선수의 지난 기록(prev) — log 는 최신이 앞
//  · cur = { mode, hand, range, metrics(summarize 결과) }. self = 지금 분석과 똑같이 저장된 기록(export.js savedMatch — JSON 내보내기와 같은 규칙).
//    방금 저장했거나 불러온 기록이면 찾고, 아직 저장하지 않은 분석이면 null
//  · prev = self 보다 먼저 저장한 같은 동작 · 같은 방향 기록 중 가장 최근(계산 규칙이 바뀌기 전 숫자는 건너뛴다). 같은 선수 = players.js 로 묶은 이름까지, 이름이 비었으면 아무 선수
const hasNumbers = (metrics) => Object.values(metrics || {}).some((v) => typeof v === 'number');   // 스윙이 없어 숫자를 비운 기록은 견줄 것이 없다
export function pickRecords(log, cur, name, links) {
  const { self, older } = olderThan(log, cur);
  const same = (e) => e.mode === cur.mode && e.hand === cur.hand && hasNumbers(e.metrics) && !oldCalc(e);
  const prev = older.find((e) => same(e) && (!name || samePerson(links, e.name, name))) || null;
  return { self, prev };
}

// 지금 분석(cur)의 저장 기록(self)과 그보다 먼저 저장한 기록들(older, 최신이 앞) — 자기 자신 · 그 뒤에 저장한 기록과 견주지 않게
//  · 아직 저장하지 않은 분석이면 self = null, older = log 전체
//  · 계산 판이 오른 직후 아직 다시 계산하지 않은 기록을 열면 숫자가 달라 savedMatch 가 못 찾는다 → 같은 종류 · 구간의 예전 계산 기록을 자기로 본다
const sameClip = (e, cur) => !!e.range && !!cur.range && e.range.start === cur.range.start && e.range.end === cur.range.end;
const pendingSelf = (log, cur) => log.find((e) => oldCalc(e) && e.mode === cur.mode && e.hand === cur.hand && sameClip(e, cur)) || null;
export function olderThan(log, cur) {
  const self = savedMatch(log, cur) || pendingSelf(log, cur);
  return { self, older: self ? log.slice(log.indexOf(self) + 1) : log };
}

// 내려받을 파일 이름: 전력분석용 spraylab-pitch-report-2026-12-01.png · 선수용 spraylab-pitch-player-report-2026-12-01.png
export const reportFileName = (mode, at, who = 'analyst') => `spraylab-${mode === 'pitch' ? 'pitch' : 'bat'}${who === 'player' ? '-player' : ''}-report-${dateText(at).replace(/\./g, '-')}.png`;
