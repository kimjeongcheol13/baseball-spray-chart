// 동작 분석 화면 — 영상 위에 손으로 긋기(선 · 각도 · 점 자취 · 초시계 · 메모)와 자동 손 자취
//  · 분석하지 않은 영상(자동 분석이 거절한 30fps 폰 영상 등)에도 쓴다 — 영상만 열면 된다
//  · 표시는 영상마다 이 기기에 기억한다(localStorage sl_motion_marks · 영상 열쇠 = 파일 이름 · 크기 · 수정 시각)
//  · 그리기는 marks-draw.js, 계산은 marks.js. 「선 그린 영상 저장」 · 「연속 사진 한 장」은 marksScene 으로 같은 그림을 얻는다
import { TOOL_POINTS, addPathPoint, handTrail, keyMoments, momentText, putSite, cleanMarks } from './marks.js?v=12';
import { drawMarks } from './marks-draw.js?v=12';
import { loopRange } from './view.js?v=16';
import { frameCell } from './timeaxis.js?v=1';
import { currentIndex, stagePoint } from './page-core.js?v=57';
import { $, el, state, options, node } from './page.js?v=55';
import { track } from './usage.js?v=1';

const STORE_KEY = 'sl_motion_marks';
const HINT = {
  off: '영상을 멈추고 도구를 고른 뒤 영상 위를 눌러 그려요. 분석하지 않은 영상에도 쓸 수 있어요.',
  line: '선의 두 끝을 차례로 눌러 주세요. 수평에서 기운 각도를 보여 줘요. 길이를 아는 것(배트 84cm 등)에 긋고 cm 를 적으면 그 뒤 선들도 cm 로 보여요(같은 거리에 있는 것끼리만 맞아요).',
  angle: '세 점을 차례로 눌러 주세요: 한쪽 끝 → 꼭짓점(팔꿈치 · 무릎) → 다른 쪽 끝.',
  path: '◀ ▶ 로 프레임을 넘기며 따라갈 곳(배트 끝 · 공)을 프레임마다 눌러 주세요. 같은 프레임을 다시 누르면 고쳐져요.',
  chrono: '재기 시작할 장면에서 한 번, 끝 장면에서 한 번 영상을 눌러 주세요. 슬로 영상은 「촬영 속도」에 맞춰 실제 시간으로 바꿔요.',
  memo: '메모를 적고 「이 장면에 붙이기」를 눌러 주세요. 그 장면 앞뒤에서 보여요.',
};

const ui = {
  canvas: $('marks'), bar: $('markBar'), hint: $('markHint'), cm: $('markCm'), cmWrap: $('markCmWrap'),
  memoRow: $('memoRow'), memoText: $('memoText'), memoAdd: $('memoAdd'), undo: $('markUndo'), clear: $('markClear'),
  always: $('markAlways'), trail: $('trailOn'), trailWrap: $('trailWrap'), moments: $('markMoments'),
};
const ctx = ui.canvas.getContext('2d');

let marks = [], tool = null, draft = null, siteKey = null, raf = 0;
let trailMemo = { result: null, trail: null };   // 손 자취는 분석 결과가 바뀔 때만 다시 계산한다

// ── 기억 ────────────────────────────────────────────────────
function readStore() {
  try { return JSON.parse(localStorage.getItem(STORE_KEY) || '{}') || {}; } catch { return {}; }
}
function saveMarks() {
  if (!siteKey) return;
  try { localStorage.setItem(STORE_KEY, JSON.stringify(putSite(readStore(), siteKey, marks, Date.now()))); }
  catch (e) { console.warn('[motion] 표시를 기억하지 못했어요', e); }
}
// 영상이 바뀌면 그 영상의 표시를 불러온다(영상 없이 불러온 기록이면 그리기를 끈다)
function loadFor(key) {
  siteKey = key;
  const site = key && readStore()[key];
  marks = site ? cleanMarks(site.marks) : [];
  setTool(null);
  ui.bar.inert = !key;
  renderMoments();
  render();
}

// 표시가 바뀌었다: 기억하고, 장면 목록과 그림을 다시
function changed() {
  saveMarks();
  renderMoments();
  render();
}

// ── 지금 장면 ───────────────────────────────────────────────
const aspectNow = () => (el.video.videoWidth ? el.video.videoWidth / el.video.videoHeight : 16 / 9);

// 자동 손 자취(분석한 영상 · 켜 두었을 때만) → { trail, trailNow }
function trailScene() {
  const r = state.result, c = state.clip;
  if (!r || !c || !ui.trail.checked) return { trail: null, trailNow: null };
  if (trailMemo.result !== r) {
    const f = focusSpan().frames;
    trailMemo = { result: r, trail: handTrail(c.frames, r.hand, r.mode, f.from, f.to) };
  }
  return { trail: trailMemo.trail, trailNow: currentIndex() };
}

// t 장면의 그림 재료(화면 · 영상 저장 · 연속 사진이 같이 쓴다). withTrail = 자동 손 자취도 넣을지
export function marksScene(t, withTrail = true) {
  const base = { marks, t, always: ui.always.checked, aspect: aspectNow(), slow: options().slow, draft: null };
  return withTrail ? { ...base, ...trailScene() } : { ...base, trail: null, trailNow: null };
}

// 영상 저장 · 연속 사진이 다룰 구간(영상 초) { from, to, frames: { from, to } | null }
//  · 분석한 영상이면 「동작 재생」과 같은 준비 동작 ~ 마무리, 아니면 분석 구간(영상을 열면 처음 12초로 잡힌다)
export function focusSpan() {
  const r = state.result, c = state.clip;
  if (!r || !c) return { from: state.range.start, to: state.range.end, frames: null };
  const f = loopRange(r, c.frames.length);
  return { from: frameCell(c, f.from)[0], to: frameCell(c, f.to)[1], frames: f };
}

// ── 그리기 ──────────────────────────────────────────────────
function fit() {
  const dpr = window.devicePixelRatio || 1, w = Math.round(el.stage.clientWidth * dpr), h = Math.round(el.stage.clientHeight * dpr);
  if (ui.canvas.width !== w || ui.canvas.height !== h) { ui.canvas.width = w; ui.canvas.height = h; }
}

export function render() {
  fit();
  ui.trailWrap.hidden = !state.result;   // 손 자취는 분석한 영상에만
  const { width: w, height: h } = ui.canvas;
  ctx.clearRect(0, 0, w, h);
  if (w && h) drawMarks(ctx, w, h, { ...marksScene(el.video.currentTime), draft });
}

// 재생 중에는 화면마다 다시 그린다(그리다 오류가 나도 다음 재생 때 다시 돌게 raf 를 먼저 비운다)
function playing() {
  raf = 0;
  render();
  if (!el.video.paused) raf = requestAnimationFrame(playing);
}

// 표시한 장면 목록: 누르면 그 장면으로 간다 — 표시가 바뀔 때만 다시 만든다(재생 중 누름이 사라지지 않게)
function renderMoments() {
  const list = keyMoments(marks);
  ui.moments.replaceChildren(...list.map((k) => {
    const b = node('button', 'mo-btn', momentText(k));
    b.type = 'button';
    b.addEventListener('click', () => { el.video.pause(); el.video.currentTime = k.t; });
    return b;
  }));
}

// ── 도구 ────────────────────────────────────────────────────
function setTool(next) {
  tool = tool === next ? null : next;
  draft = null;
  for (const b of ui.bar.querySelectorAll('[data-tool]')) b.setAttribute('aria-pressed', String(b.dataset.tool === tool));
  ui.canvas.classList.toggle('on', !!tool && tool !== 'memo');
  ui.memoRow.hidden = tool !== 'memo';
  ui.cmWrap.hidden = tool !== 'line';
  ui.hint.textContent = HINT[tool || 'off'];
  if (tool) { el.video.pause(); track('motion_mark_tool', { tool }); }
  render();
}

function add(mark) {
  marks = [...marks, { id: `${Date.now().toString(36)}${marks.length}`, ...mark }];
  changed();
}

// 선 · 각도: 정해진 수만큼 점을 찍으면 완성
function tapShape(p, t) {
  draft = draft ? { ...draft, pts: [...draft.pts, p] } : { kind: tool, pts: [p] };
  if (draft.pts.length < TOOL_POINTS[tool]) { render(); return; }
  const [a, b, c] = draft.pts;
  draft = null;
  if (tool === 'angle') { add({ kind: 'angle', t, a, o: b, b: c }); return; }
  const cm = Number(ui.cm.value);
  ui.cm.value = '';
  add({ kind: 'line', t, a, b, ...(cm > 0 ? { cm } : {}) });
}

// 점 자취: 도구를 켠 동안 한 자취에 점을 더한다
function tapPath(p, t) {
  const last = marks[marks.length - 1];
  if (last && last.kind === 'path' && last.open) {
    marks = [...marks.slice(0, -1), addPathPoint(last, { t, ...p })];
    changed();
    return;
  }
  add({ kind: 'path', open: true, pts: [{ t, ...p }] });
}

// 초시계: 첫 번째 누름 = 시작, 두 번째 = 끝
function tapChrono(t) {
  const last = marks[marks.length - 1];
  if (last && last.kind === 'chrono' && last.t1 === null) {
    const [t0, t1] = [last.t0, t].sort((a, b) => a - b);
    marks = [...marks.slice(0, -1), { ...last, t0, t1 }];
    changed();
    return;
  }
  add({ kind: 'chrono', t0: t, t1: null });
}

function onTap(e) {
  if (!tool || e.button !== 0 || !e.isPrimary) return;   // 오른쪽 누름 · 두 손가락은 점이 아니다
  e.preventDefault();
  const p = stagePoint(e), t = el.video.currentTime;
  if (tool === 'path') tapPath(p, t);
  else if (tool === 'chrono') tapChrono(t);
  else tapShape(p, t);
}

// 점 자취를 끝낸다(다음 점 자취는 새로 시작)
function closePaths() {
  marks = marks.map((m) => (m.kind === 'path' && m.open ? { ...m, open: false } : m));
}

function addMemo() {
  const text = ui.memoText.value.trim();
  if (!text) { ui.memoText.focus(); return; }
  ui.memoText.value = '';
  add({ kind: 'memo', t: el.video.currentTime, text });
}

function undo() {
  if (draft) { draft = null; render(); return; }
  marks = marks.slice(0, -1);
  changed();
}

function clearAll() {
  if (!marks.length || !window.confirm('이 영상에 그린 표시를 모두 지울까요?')) return;
  marks = [];
  changed();
}

export function startMarks() {
  ui.hint.textContent = HINT.off;
  for (const b of ui.bar.querySelectorAll('[data-tool]')) b.addEventListener('click', () => { closePaths(); setTool(b.dataset.tool); });
  ui.canvas.addEventListener('pointerdown', onTap);
  ui.memoAdd.addEventListener('click', addMemo);
  ui.memoText.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addMemo(); } });
  ui.undo.addEventListener('click', undo);
  ui.clear.addEventListener('click', clearAll);
  for (const box of [ui.always, ui.trail]) box.addEventListener('change', render);
  el.video.addEventListener('loadedmetadata', () => loadFor(state.file ? state.file.sig : null));
  el.video.addEventListener('emptied', () => { if (!state.file) loadFor(null); });
  for (const name of ['seeked', 'timeupdate', 'pause']) el.video.addEventListener(name, () => { if (!raf) render(); });
  el.video.addEventListener('play', () => { if (!raf) raf = requestAnimationFrame(playing); });
  new ResizeObserver(render).observe(el.stage);
  new MutationObserver(render).observe($('results'), { attributes: true, attributeFilter: ['hidden'] });
  // 실험의 「영상 위 표시」 층이 켜지면 그리기 도구를 끈다(두 층이 같은 누름을 다투지 않게)
  new MutationObserver(() => { if (tool && $('expMarks').classList.contains('on')) setTool(null); })
    .observe($('expMarks'), { attributes: true, attributeFilter: ['class'] });
  ui.bar.inert = true;
}
