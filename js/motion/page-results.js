// 동작 분석 화면 — 결과 화면: 숫자 칸 · 한눈에 보기 · 참고 범위 · 3D 방향
//  · app.js 에서 나눈 파일이다. 같은 모듈은 언제나 같은 ?v= 로 불러야 한 벌만 생긴다(상태가 둘로 갈리지 않게)
import { framingOf, framingChecks } from './framing.js?v=26';
import { separationStill, rivalEvents } from './spread.js?v=51';
import { createChart } from './chart.js?v=28';
import { createSkeleton3D } from './skeleton3d.js?v=23';
import { metricList, eventName, momentName, formatValue, sequenceLabel, sequenceNote, deltaText, QUALITY_TEXT, noteText, summarize } from './metrics.js?v=33';
import { loadLog } from './store.js?v=4';
import { readPlayers, samePerson } from './players.js?v=1';
import { loopRange } from './view.js?v=17';
import { summaryLines, readText, referenceLine, changeList } from './insight.js?v=31';
import { headline, talkRows } from './fieldtalk.js?v=27';
import { pickRecords, olderThan } from './report.js?v=53';
import { REFERENCE_NOTE, REFERENCE_SOURCES } from './reference.js?v=2';
import { clipRange, frameTime } from './timeaxis.js?v=1';
import { VIEWS, ROLE_TEXT, sideText, TILE_COLOR, $, el, mirror, state, node, renderLines } from './page.js?v=55';
import { seekToFrame, sync3d, drawMirror, pickName } from './page-core.js?v=57';
import { renderStrip } from './release-strip.js?v=41';

// ── 결과 화면 ───────────────────────────────────────────────
// 그래프 · 3D 를 치운다(결과를 지울 때)
export function clearViews() {
  if (state.chart) { state.chart.destroy(); state.chart = null; }
  if (state.view3d) { state.view3d.destroy(); state.view3d = null; }
}

export function renderResult() {
  const r = state.result, ev = eventName(r.mode), how = r.events.noSwing ? `${ev} 고르지 않음` : r.events.byTrunk ? `${ev} 측정 불가` : r.events.auto ? '추정' : '직접 지정';
  el.title.textContent = `3. ${ROLE_TEXT[r.mode]} 분석 결과 (${sideText(r.mode, r.hand)})`;
  el.quality.textContent = QUALITY_TEXT[r.quality.level];
  el.quality.dataset.level = r.quality.level;
  renderNotes(r);
  renderTiles(r);
  el.goMain.textContent = `${momentName(r)} 프레임 보기`;
  el.setMain.textContent = `지금 프레임을 ${ev}로`;
  el.goPlant.disabled = r.events.plant === null;
  el.autoMain.hidden = r.events.auto;
  el.save.disabled = false;
  el.saveMsg.textContent = '';
  el.results.hidden = false;
  if (state.chart) state.chart.destroy();
  state.chart = createChart(el.chart, { result: r, eventLabel: `${momentName(r)}(${how})`, onSeek: seekToFrame });
  if (state.view3d) state.view3d.destroy();
  state.view3d = createSkeleton3D(el.view3d);
  setView3d('front');
  const loop = loopRange(r, state.clip.frames.length);
  mirror.setScope(state.clip.frames, loop.from, loop.to);
  sync3d();
  drawMirror();
  renderStrip();
}

export function renderNotes(r) {
  const notes = r.quality.notes.map((k) => noteText(k, r.quality, pickName()));
  if (r.events.plant === null && !r.events.noSwing) notes.push('앞발 착지 순간을 찾지 못했어요. 착지 기준 값은 비워 뒀어요.');
  el.notes.replaceChildren(...notes.map((t) => node('li', '', t)));
}

// 선수를 고르는 버튼의 이름이 바뀌었다 → 그 이름이 든 안내 글만 다시 적는다(app.js)
export function renamePick(r) {
  renderNotes(r);
  renderTalk(r, cautionOf(r));
}

export function setView3d(name) {
  const [yaw, pitch, text] = VIEWS[name];
  if (state.view3d) state.view3d.setView(yaw, pitch);
  el.view3dCap.textContent = text;
}


export function tile(m, value, prev, r) {
  // 손목이 가려 비운 숫자(rules.js WRIST_SEEN_MIN) · 순간을 고르지 않아 비운 숫자(noSwing)는 「–」 대신 「측정 불가」
  const none = value === null && Boolean(r) && ['wristHidden', 'noSwing'].some((k) => r.quality.notes.includes(k));
  const box = node('div', 'mo-tile'), label = node('div', 'mo-tile-label'), val = node('div', none ? 'mo-tile-value none' : 'mo-tile-value', none ? '측정 불가' : formatValue(value));
  if (TILE_COLOR[m.key]) { const dot = node('i'); dot.style.background = TILE_COLOR[m.key]; label.append(dot); }
  label.append(node('span', '', m.label));
  const spread = state.spread && state.spread[m.key];
  // 흔들림 폭이 1 이상이면 「± 폭」을 단위 앞에 붙인다
  if (!none) val.append(node('small', '', (typeof spread === 'number' && spread >= 0.5 ? ` ± ${Math.round(spread)} ` : '') + m.unit));
  box.append(label, val);
  const delta = deltaText(prev, m.key, value);
  if (delta) box.append(node('div', 'mo-tile-delta', delta));
  box.append(node('div', 'mo-tile-help', m.help));
  if (readText(m.key)) box.append(node('div', 'mo-tile-read', readText(m.key)));
  const ref = referenceLine(r.mode, m.key, value, r.quality.level, spread);
  if (ref) { const tag = node('div', 'mo-tile-ref', ref.text); if (ref.position) tag.dataset.position = ref.position; box.append(tag); }
  return box;
}

export function sequenceTile(seq) {
  const box = node('div', 'mo-tile wide'), label = node('div', 'mo-tile-label');
  label.append(node('span', '', '회전 순서 (최고 속도에 닿은 차례)'));
  box.append(label, node('div', 'mo-tile-value', sequenceLabel(seq)));
  box.append(node('div', 'mo-tile-help', sequenceNote(seq)));
  return box;
}

// 믿기 어려운 부분(spread.js) → insight.js 가 쓰는 모양. 프레임 번호는 영상 시각(초)으로 바꾼다
export function cautionOf(r) {
  const rivals = rivalEvents(r), c = state.clip;
  return { rivals: rivals && c ? rivals.map((k) => frameTime(c, k)) : null, still: separationStill(r), pickName: pickName() };
}

// 촬영 점검(framing.js): 선수 크기 · 화면 밖으로 나간 부위 · 지난 기록과 같은 자리였는지. 저장할 때 쓰려고 state.framing 에 둔다
//  · 지난 기록 = 같은 선수(이름 칸이 비었으면 아무 선수)의 가장 최근 기록. 같은 선수는 players.js 로 묶은 다른 이름도 포함
export function renderFramingChecks(r) {
  state.framing = framingOf(state.clip.frames, state.clip.aspect);
  const name = el.player.value.trim(), links = readPlayers();
  const prev = olderLog(r).find((e) => e.mode === r.mode && e.hand === r.hand && e.framing && (!name || samePerson(links, e.name, name)));
  renderLines(el.checks, framingChecks(state.framing, prev ? prev.framing : null));
}

export function renderTiles(r) {
  // 지난 기록 = 선수용 화면 · 한 장 리포트와 같은 규칙(report.js pickRecords: 같은 선수 · 종류, 예전 계산은 건너뜀)
  const prev = recordsOf(r, el.player.value.trim()).prev, caution = cautionOf(r);
  renderTalk(r, caution);
  el.insights.replaceChildren(...summaryLines(r, prev, state.spread || {}, caution).map((l) => { const li = node('li', '', l.text); li.dataset.tone = l.tone; return li; }));
  renderFramingChecks(r);
  el.tiles.replaceChildren(...metricList(r.mode).map((m) => tile(m, r.metrics[m.key], prev, r)), sequenceTile(r.metrics.sequence));
  renderReferenceNote(r.mode);
}

// ── 선수용 · 전력분석용 ─────────────────────────────────────
//  · 선수용 = 현장 말(fieldtalk.js)만, 전력분석용 = 숫자 칸 · 풀이 · 참고 범위. 같은 결과를 보는 사람에 맞게 다르게 보여 준다
//  · 고른 쪽은 이 기기에 기억한다(sl_motion_audience — 이 키는 이 파일만 쓴다). 처음에는 선수용
const AUDIENCE_KEY = 'sl_motion_audience';
const REPORT_LABEL = { player: '선수용 리포트 저장', analyst: '전력분석용 리포트 저장' };
let shown = 'player';   // 지금 보이는 쪽 — 리포트도 이것을 따른다(저장소를 못 써도 화면과 어긋나지 않게)

export const audience = () => shown;

function storedAudience() {
  try { return localStorage.getItem(AUDIENCE_KEY) === 'analyst' ? 'analyst' : 'player'; } catch { return 'player'; }
}

function showAudience(who) {
  shown = who;
  $('forPlayer').hidden = who !== 'player';
  $('forAnalyst').hidden = who !== 'analyst';
  el.report.textContent = REPORT_LABEL[who];
  for (const input of document.querySelectorAll('input[name="audience"]')) input.checked = input.value === who;
}

export function startAudience() {
  showAudience(storedAudience());
  for (const input of document.querySelectorAll('input[name="audience"]')) {
    input.addEventListener('change', () => {
      try { localStorage.setItem(AUDIENCE_KEY, input.value); } catch { /* 기억 못 하면 다음에 다시 선수용 */ }
      showAudience(input.value);
    });
  }
  // 선수 이름을 바꾸면 「지난번과」도 그 선수 기록으로 다시 견준다
  el.player.addEventListener('change', () => { if (state.result && state.clip) renderTalk(state.result, cautionOf(state.result)); });
}

// 지금 분석의 저장 기록(self) · 같은 선수의 지난 기록(prev) — 선수용 화면과 한 장 리포트가 같은 지난 기록을 쓴다(규칙은 report.js pickRecords)
const currentOf = (r) => ({ mode: r.mode, hand: r.hand, metrics: summarize(r), range: clipRange(state.clip) });
export function recordsOf(r, name) {
  const links = readPlayers();
  return { ...pickRecords(loadLog(), currentOf(r), name, links), links };
}

// 지금 분석보다 먼저 저장한 기록들(최신이 앞) — 불러온 · 방금 저장한 기록을 자기 자신과 견주지 않게(report.js olderThan)
const olderLog = (r) => olderThan(loadLog(), currentOf(r)).older;

// 선수용 화면(fieldtalk.js): 맨 위 한 줄 + 이름 · 문장 줄. 지난번과 = 이름 칸의 선수(비었으면 아무 선수)
function renderTalk(r, caution) {
  const { prev } = recordsOf(r, el.player.value.trim()), head = headline(r);
  const change = prev ? changeList(r.metrics, prev, state.spread || {}) : null;
  $('talkHead').textContent = head.text;
  $('talkHead').dataset.tone = head.tone;
  $('talk').replaceChildren(...talkRows(r, change, caution).flatMap((row) => {
    const dd = node('dd', '', row.text);
    dd.dataset.tone = row.tone;
    return [node('dt', '', row.label), dd];
  }));
}

// 참고 범위가 누구를 어떻게 잰 값이고 왜 그대로 견주면 안 되는지 + 출처 링크
export function renderReferenceNote(mode) {
  const sources = REFERENCE_SOURCES[mode] || [];
  el.refNote.replaceChildren(REFERENCE_NOTE[mode] || '', ...sources.flatMap((s, i) => {
    const a = node('a', '', s.label);
    a.href = s.url; a.target = '_blank'; a.rel = 'noopener';
    return [i ? ', ' : ' 출처: ', a];
  }));
}
