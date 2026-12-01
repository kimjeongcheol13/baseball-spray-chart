// 동작 분석 — 한 장 리포트의 내용(글자 · 숫자만). 그리기는 report-draw.js, 버튼은 page-report.js
//  · 화면의 숫자 칸과 같은 규칙을 그대로 쓴다: 값 · ± · 참고 범위(insight.js) · 지난 기록 대비 · 회전 순서(metrics.js) · 경기 기록(gamelink.js)
//  · 투수판 · 타자판은 따로 짜지 않는다 — 지표 목록(metricList) · 참고 범위 · 경기 기록 칸이 mode 를 따라 바뀐다
import { metricList, eventName, formatValue, sequenceText, sequenceNote, deltaText, QUALITY_TEXT } from './metrics.js?v=5';
import { summaryLines, referenceLine } from './insight.js?v=6';
import { GAME_ROWS, gameWarnings } from './gamelink.js?v=1';

const ROLE = { bat: '타자', pitch: '투수' };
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
// name · side('우투') · at = 기록 시각 · stats = 기록 앱 성적 | null  →  리포트 내용
export function reportModel({ result: r, spread, prev = null, caution = {}, name = '', side = '', at = new Date(), stats = null }) {
  const s = spread || {};
  return {
    mode: r.mode,
    title: `${ROLE[r.mode]} 동작 리포트`,
    who: [String(name).trim() || '이름 없음', side, QUALITY_TEXT[r.quality.level]].filter(Boolean).join(' · '),
    date: dateText(at),
    event: eventName(r.mode),
    lines: summaryLines(r, prev, s, caution).slice(0, MAX_LINES),
    rows: metricList(r.mode).map((m) => metricRow(m, r, s, prev)),
    sequence: { text: sequenceText(r.metrics.sequence.order), note: sequenceNote(r.metrics.sequence) },
    game: gameBlock(stats, r.mode),
    note: REPORT_NOTE,
  };
}

// 내려받을 파일 이름: spraylab-pitch-report-2026-12-01.png
export const reportFileName = (mode, at) => `spraylab-${mode === 'pitch' ? 'pitch' : 'bat'}-report-${dateText(at).replace(/\./g, '-')}.png`;
