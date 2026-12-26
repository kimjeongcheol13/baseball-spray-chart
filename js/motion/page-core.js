// 동작 분석 화면 — 재생 · 프레임 · 그리기 · 선수 고르기 (분석 실행은 page-analyze.js)
//  · page.js 만 부른다 — 여러 page-*.js 가 이 파일을 부른다
//  · app.js 에서 나눈 파일이다. 같은 모듈은 언제나 같은 ?v= 로 불러야 한 벌만 생긴다(상태가 둘로 갈리지 않게)
import { drawOverlay, hudSideFor, COLOR } from './overlay.js?v=24';
import { formatValue, sequenceLabel } from './metrics.js?v=33';
import { loopRange, nearestPose, pickRegion } from './view.js?v=17';
import { frameCell, frameTime, frameIndexAt } from './timeaxis.js?v=1';
import { ROLE_TEXT, el, ctx, mirror, state, sec, options, setStatus } from './page.js?v=55';
import { sceneOf } from './find-rules.js?v=1';

// ── 재생 · 프레임 ───────────────────────────────────────────
// 지금 영상 위치에 해당하는 프레임 번호. 분석 구간 밖이면 null
export function currentIndex() {
  const c = state.clip;
  if (!c) return null;
  if (!el.video.videoWidth) return state.still;   // 영상 없이 불러온 기록: 고른 프레임을 그대로 보여 준다
  const t = el.video.currentTime;
  return t >= frameCell(c, 0)[0] && t <= frameCell(c, c.frames.length - 1)[1] ? frameIndexAt(c, t) : null;
}

// 뽑아 둔 포즈를 바꾼다 — 영상 없이 볼 때 고른 프레임은 처음으로
export function setClip(clip) {
  state.clip = clip;
  state.still = null;
}

export function clearClip() {
  setClip(null);
}

// 영상 없이 볼 때 고른 프레임을 잊는다(영상을 다시 붙일 때)
export function clearStill() {
  state.still = null;
}

export function seekToFrame(i) {
  const c = state.clip;
  if (c && !el.video.videoWidth) { state.still = i; tick(); return; }
  if (c && i !== null) el.video.currentTime = frameTime(c, i);
}

export function stepFrame(dir) {
  el.video.pause();
  const c = state.clip, i = currentIndex();
  // 클립 안이면 프레임 번호로 옮긴다 — 평균 간격을 더하면 간격이 넓은 자리에서 같은 프레임에 머문다
  if (c && i !== null) { seekToFrame(Math.max(0, Math.min(c.frames.length - 1, i + dir))); return; }
  const hz = c ? c.hz : 30;
  el.video.currentTime = Math.max(0, Math.min(el.video.duration, el.video.currentTime + dir / hz));
}

export function fitCanvas() {
  if (!el.stage.clientWidth) return;   // 닫힌 칸에서는 크기를 그대로 둔다 — 0 으로 만들면 저장 중인 「선 그린 영상」에서 선이 사라진다
  const dpr = window.devicePixelRatio || 1;
  el.overlay.width = Math.round(el.stage.clientWidth * dpr);
  el.overlay.height = Math.round(el.stage.clientHeight * dpr);
  draw();
}

// 요약 패널을 놓을 쪽(선수 반대편). 같은 분석에서는 한 번만 구한다
export function hudSide() {
  if (!state.clip) return 'right';
  if (!state.clip.hudSide) state.clip.hudSide = hudSideFor(state.clip.frames);
  return state.clip.hudSide;
}

export function hudOf(result) {
  const m = result.metrics;
  return {
    title: `${ROLE_TEXT[result.mode]} 분석${result.quality.level === 'low' ? ' · 신뢰도 낮음' : ''}`,
    rows: [
      { label: '골반 피크', value: formatValue(m.pelvisPeak), unit: '°/s', color: COLOR.pelvis },
      { label: '몸통 피크', value: formatValue(m.trunkPeak), unit: '°/s', color: COLOR.trunk },
      { label: '최대 분리각', value: formatValue(m.maxSeparation), unit: '°' },
    ],
    footer: `순서 ${sequenceLabel(m.sequence)}`,
    side: hudSide(),
  };
}

export function overlayScene() {
  const i = currentIndex();
  const frame = state.busy ? state.liveFrame : i === null ? null : state.clip.frames[i];
  return { frame, missing: !!frame && !frame.world, hand: state.result ? state.result.hand : options().hand, hud: state.result && !state.busy ? hudOf(state.result) : null };
}

export function draw() {
  if (!el.overlay.width) return;
  const pxPerCss = el.overlay.clientWidth ? el.overlay.width / el.overlay.clientWidth : window.devicePixelRatio || 1;
  const scene = overlayScene();
  if (!document.getElementById('foldExp').hidden) scene.hud = null;   // 「실험 측정」에서는 찍을 공 · 찾은 공을 카드가 가리지 않게
  drawOverlay(ctx, el.overlay.width, el.overlay.height, { ...scene, pxPerCss });
  drawPick();
}

// 분석할 선수 영역(또는 끌고 있는 네모)을 점선으로 보여 준다
export function drawPick() {
  const w = el.overlay.width, h = el.overlay.height, box = state.drag ? pickRegion(state.drag.a, state.drag.b, w / h, 0) : state.region;
  // 분석이 끝난 뒤에는 고른 자리의 네모를 그리지 않는다(선수와 선을 가린다). 다시 고르는 중에는 보여 준다
  if (!box || (state.result && !state.picking && !state.drag)) return;
  const u = Math.max(1, Math.min(w, h) / 360);
  ctx.save();
  ctx.setLineDash([7 * u, 5 * u]);
  for (const [color, width] of [[COLOR.casing, 4 * u], [COLOR.ink, 2 * u]]) { ctx.strokeStyle = color; ctx.lineWidth = width; ctx.strokeRect(box.x * w, box.y * h, box.w * w, box.h * h); }
  ctx.restore();
}

// ── 분석할 선수 고르기 ───────────────────────────────────────
// auto = 분석 시작 때 자동으로 고른 네모면 true — 다음 분석 때 다시 고른다(구간이 바뀌었을 수 있다)
//        false = 사용자가 네모를 지웠다 — 자동으로도 고르지 않고 화면 전체를 본다. null = 직접 골랐거나 아직 안 고름
export const AUTO_PICK_TEXT = '여러 사람 중 선수를 자동으로 골라 그 사람만 따라갔어요';
const PICK_TEXT = {
  none: '여러 사람이 나오는 영상이면 분석할 선수를 골라 주세요. 고르지 않으면 앱이 골라요(투구는 크게 움직인 사람 · 타격은 가장 크게 찍힌 사람).',
  hand: '네모 안의 선수만 분석해요.',
  off: '화면 전체에서 가장 크게 찍힌 사람을 분석해요. 여러 사람이 나오면 「선수 고르기」로 감싸 주세요.',
  auto: `${AUTO_PICK_TEXT}. 다른 사람이면 「선수 다시 고르기」로 감싸 주세요.`,
};
const pickTextOf = (region, auto) => {
  if (region) return auto ? PICK_TEXT.auto : PICK_TEXT.hand;
  return auto === false ? PICK_TEXT.off : PICK_TEXT.none;
};
export function setRegion(region, auto = null) {
  state.region = region; state.regionAuto = auto; state.drag = null;
  setPicking(false);
  el.pickClear.hidden = !region;
  el.pickText.textContent = pickTextOf(region, auto);
  draw();
}

// 선수를 고르는 버튼의 이름 — 안내 글이 버튼과 같은 이름을 쓰게 한 곳에(page-results.js renderNotes)
export const pickName = () => (state.region ? '선수 다시 고르기' : '선수 고르기');

export function setPicking(on) {
  state.picking = on;
  el.stage.classList.toggle('picking', on);
  el.pick.textContent = on ? '고르기 취소' : pickName();
}

export function startPicking() {
  if (state.picking) { state.drag = null; setPicking(false); draw(); return; }
  el.video.pause();
  setPicking(true);
  setStatus('영상에서 분석할 선수를 눌러 주세요. 끌어서 네모로 감싸면 더 정확해요.');
}

// 누른 자리를 영상 기준 비율(0~1)로
export function stagePoint(e) {
  const r = el.overlay.getBoundingClientRect();
  return { x: Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), y: Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)) };
}

export function onPickDown(e) {
  if (!state.picking) return;
  el.overlay.setPointerCapture(e.pointerId);
  state.drag = { a: stagePoint(e), b: stagePoint(e) };
  draw();
}

export function onPickCancel() {
  state.drag = null;
  draw();
}

export function onPickMove(e) {
  if (!state.drag) return;
  state.drag.b = stagePoint(e);
  draw();
}

// 선수 상자를 그린 장면의 색 분포 — 스윙 · 투구 찾기가 이 장면과 같은 화면(리플레이 · 클로즈업 아님)인지 가른다(page-find.js)
let pickScene = null;
export const regionScene = () => pickScene;

export function onPickUp(e) {
  if (!state.drag) return;
  const { a } = state.drag, b = stagePoint(e), v = el.video;
  pickScene = v.readyState >= 2 ? sceneOf(v) : null;   // 아직 지금 장면을 못 받았으면 잴 수 없다
  setRegion(pickRegion(a, b, v.videoWidth / v.videoHeight));
  setStatus(state.clip ? '선수를 골랐어요. 「분석 시작」을 다시 눌러 주세요.' : '선수를 골랐어요. 구간을 확인하고 「분석 시작」을 눌러 주세요.');
}

// 영상 위치가 바뀔 때마다: 그림 · 위치 막대 · 시각 · 그래프의 재생선
export function tick() {
  const v = el.video;
  draw();
  if (Number.isFinite(v.duration) && v.duration > 0) el.seek.value = String(v.currentTime / v.duration);
  el.time.textContent = sec(v.currentTime);
  if (state.chart) state.chart.setCursor(currentIndex());
  if (state.loop && v.currentTime >= state.loop.to) v.currentTime = state.loop.from;   // 동작 재생: 구간 끝에서 처음으로
  sync3d();
  drawMirror();
}

// 3D 뷰어에 지금 영상 위치의 프레임을 넘긴다. 분석 구간 밖이면 마지막 프레임을 그대로 둔다
export function sync3d() {
  const i = currentIndex();
  if (!state.view3d || !state.result || i === null) return;
  const k = nearestPose(state.clip.frames, i);
  state.view3d.setFrame(state.clip.frames[k === null ? i : k], state.result.hand);
  el.view3dNote.textContent = k === null || k === i ? '' : `이 프레임은 사람을 못 찾아 가장 가까운 프레임(${k > i ? '+' : ''}${k - i})을 보여 줘요`;
}

// 「영상 + 선」 화면: 지금 영상 프레임에서 선수 주변만 잘라 크게 그리고, 그 위에 같은 프레임의 선을 겹친다(mirror.js)
export function drawMirror() {
  const clip = state.clip, i = currentIndex();
  if (state.result && clip) mirror.draw(el.video, i === null ? null : clip.frames[i], state.result.hand);
}

// 동작 재생: 준비 동작부터 마무리까지를 고른 속도로 되풀이한다. 다시 누르면 멈춘다
export function toggleMotion() {
  const c = state.clip, v = el.video;
  if (!state.result || !c) return;
  if (state.loop && !v.paused) { v.pause(); return; }
  const r = loopRange(state.result, c.frames.length);
  state.loop = { from: frameCell(c, r.from)[0], to: frameCell(c, r.to)[1] };
  v.currentTime = state.loop.from;
  v.playbackRate = Number(el.motionRate.value);
  el.rate.value = el.motionRate.value;
  v.play().catch((e) => { console.warn('[motion] 동작 재생 실패', e); state.loop = null; setStatus('영상을 재생하지 못했어요.', true); });
}

// 영상이 멈췄다 — 동작 반복도 끝
export function onPause() {
  el.play.textContent = '재생';
  state.loop = null;
  renderMotionButton();
  tick();
}

// 동작 반복을 끝낸다(결과를 지울 때)
export function clearLoop() {
  state.loop = null;
}

export const renderMotionButton = () => { el.motion.textContent = state.loop && !el.video.paused ? '■ 멈춤' : '▶ 동작 재생'; };

export function playLoop() {
  if (el.video.paused || el.video.ended) return;
  tick();
  requestAnimationFrame(playLoop);
}

export function togglePlay() {
  if (!el.video.paused) { el.video.pause(); return; }
  el.video.play().catch((e) => { console.warn('[motion] 재생 실패', e); setStatus('영상을 재생하지 못했어요.', true); });
}

