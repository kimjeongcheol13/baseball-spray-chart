// 동작 분석 화면 — 실험 측정의 「자동으로 재기」: 분석한 타자 영상에서 맞은 공을 스스로 찾아 발사각 · 타구 속도를 낸다
//  · 찾는 규칙 · 계산은 autoball.js. 이 파일은 임팩트 앞뒤 프레임을 꺼내 넘기고 칸(#autoBall)을 그린다
//  · 칸을 열면 저절로 한 번 잰다. 분석을 다시 하거나 임팩트 · 좌우 · 촬영 속도가 바뀌면 앞서 잰 것은 버린다
//  · 선수 키는 이 기기에 기억한다(sl_motion_height — 이 키는 이 파일만 쓴다)
import { ballWatch, batterScene, battedNumbers, lookFrames, staturePx } from './autoball.js?v=1';
import { SANE } from './experiments.js?v=4';
import { decodeAt } from './decode.js?v=6';
import { frameCell } from './timeaxis.js?v=1';
import { seekHidden, withHiddenVideo } from './page-kino.js?v=6';
import { $, el, state, options } from './page.js?v=33';

const HEIGHT_KEY = 'sl_motion_height';
const HEIGHT_CM = [80, 230];
const MAX_SIDE = 1280;   // 이보다 큰 영상은 줄여서 본다(폰 메모리 · 시간)
const TEXT = {
  notYet: '위에서 영상을 열고 「분석 시작」을 누르면, 그다음엔 저절로 재요.',
  ready: '버튼을 누르면 맞은 공을 찾아 재요.',
  busy: '맞은 공을 찾는 중…',
  found: '찾은 공마다 노란 동그라미를 쳤어요. 한 장씩 넘길 때 공이 동그라미를 차례로 지나가면 맞게 잰 거예요. 아니면 아래 「직접 찍어서 재기」로 재 주세요.',
  depth: '앞이나 뒤에서 찍은 영상이라 잴 수 없어요. 타자 옆(1루나 3루 쪽)에서 찍은 영상으로 해 주세요.',
  body: '선수 몸이 가려져 크기를 알 수 없어요. 머리부터 발까지 나오게 찍어 주세요.',
  none: '맞은 공을 찾지 못했어요. 타자 옆에서, 맞은 공이 잠깐이라도 날아가는 게 보이게 조금 멀리서 찍어 주세요. 공이 보이는데도 못 찾으면 아래 「직접 찍어서 재기」로 재 주세요.',
  failed: '영상을 읽지 못했어요. 버튼을 다시 눌러 주세요.',
};

// 지금 재는(잰) 것 { of(무엇을 쟀나), say(TEXT 열쇠), size, found, forward, staturePx, dropped(손으로 찍어 안 씀) }
let job = null;
let hooks = { onStart() {}, onChange() {} };

// ── 무엇을 쟀나 ───────────────────────────────────────────────
const canMeasure = () => Boolean(state.clip && state.result && state.result.mode === 'bat' && el.video.videoWidth);
const target = () => ({ clip: state.clip, main: state.result.events.main, hand: state.result.hand, slow: options().slow });
const isCurrent = (j) => Boolean(j) && canMeasure() && Object.entries(target()).every(([k, v]) => j.of[k] === v);
const inUse = () => (isCurrent(job) && job.found && !job.dropped ? job : null);
// 이 재기를 이어 가도 되나 — 다시 눌렀거나 · 손으로 찍기 시작했거나 · 설정이 바뀌었거나 · 다른 분석이 돌면 멈춘다(폰이 버벅이지 않게)
const isAlive = (j) => job === j && isCurrent(j) && !j.dropped && !state.busy;

// ── 재기 ─────────────────────────────────────────────────────
// 임팩트 앞뒤 프레임을 차례로 each(그림, 실제 초) 에 넘긴다 · 차례대로 풀기(decode.js)가 안 되면 숨긴 영상을 옮겨 가며
async function readFrames({ times, at }, slow, makeEach, shouldStop) {
  const blob = state.file && state.file.blob;
  let each = makeEach(), shown = -1;
  const done = await decodeAt(blob, el.video, times, async (k, frame, shownAt) => {
    if (shownAt === shown) return;   // 두 칸이 같은 그림
    shown = shownAt;
    await each(frame, shownAt / slow);
  }, { shouldStop }).catch((e) => { console.warn('[motion] 공 찾기: 차례대로 풀기 실패 — 옮겨 읽기로', e); return false; });
  if (done) return;
  each = makeEach();
  await withHiddenVideo(async (v) => {
    for (let k = 0; k < times.length && !shouldStop(); k++) { await seekHidden(v, times[k]); await each(v, at[k]); }
  });
}

// 한 번 잰다 → { say, size, found, forward, staturePx } (못 재면 say 만) | null(도중에 멈췄다)
async function measure({ clip, main, hand, slow }, shouldStop) {
  if (state.result.view === 'depth') return { say: 'depth' };
  const { videoWidth, videoHeight, duration } = el.video, k = Math.min(1, MAX_SIDE / Math.max(videoWidth, videoHeight));
  const size = { width: Math.round(videoWidth * k), height: Math.round(videoHeight * k) };
  const at = clip.frames.map((_, i) => frameCell(clip, i)[0] / slow);
  const tall = staturePx({ frames: clip.frames, at, main, size }), scene = batterScene({ frames: clip.frames, main, hand, size });
  if (!tall || !scene) return { say: 'body' };
  const look = lookFrames(clip, main, { slow, duration }), g = canvasOf(size);
  let watch = null;
  await readFrames(look, slow, () => {
    watch = ballWatch(size, look.stepS, { ...scene, staturePx: tall, tMain: look.tMain });
    return async (image, t) => {
      g.drawImage(image, 0, 0, size.width, size.height);
      watch.add(t, g.getImageData(0, 0, size.width, size.height));
      await new Promise((r) => setTimeout(r));   // 화면이 굳지 않게 한 장마다 쉰다
    };
  }, shouldStop);
  if (shouldStop()) return null;
  const found = watch.find();
  return found ? { say: 'found', size, found, forward: scene.forward, staturePx: tall } : { say: 'none' };
}

const canvasOf = (size) => Object.assign(document.createElement('canvas'), size).getContext('2d', { willReadFrequently: true });

async function run() {
  if (!canMeasure() || state.busy) { render(); return; }
  const mine = { of: target(), say: 'busy' };
  job = mine;
  hooks.onStart();
  const got = await measure(mine.of, () => !isAlive(mine)).catch((e) => { console.warn('[motion] 공 찾기 실패', e); return { say: 'failed' }; });
  if (job !== mine || mine.dropped) return;   // 그사이 다시 눌렀거나 손으로 찍기 시작했다
  if (got && isAlive(mine)) Object.assign(mine, got); else job = null;   // 멈춘 것은 잊는다 — 다음에 칸을 그릴 때 다시 잰다
  if (inUse()) showFirstBall(mine);
  hooks.onChange();
}

// 맞은 뒤 첫 공이 보이는 프레임으로 — 동그라미 안에 정말 공이 있는지 바로 보이게
//  · 그사이 다른 칸으로 갔거나 · 영상을 틀었거나(저장 녹화 포함) · 손으로 찍는 칸을 열었으면 영상을 옮기지 않는다
function showFirstBall({ found: { balls }, of }) {
  if (!$('expBox').open || !el.video.paused || $('expHand').open) return;
  const frame = 1 / of.clip.hz;
  el.video.currentTime = Math.min(el.video.duration, balls[0].t * of.slow + frame / 2);
}

// ── 다른 파일이 읽는 것 ────────────────────────────────────────
const round = (v) => Math.round(v * 10) / 10;

// 저절로 잰 타구 → experiments.js launch 와 같은 모양 + { auto: true, low, high, cm(계산에 쓴 키) } | null
export function autoLaunch() {
  const j = inUse();
  if (!j) return null;
  const cm = heightCm(), n = battedNumbers(j.found, { staturePx: j.staturePx, heightM: cm ? cm / 100 : null, forward: j.forward });
  const sane = n.kmh === null || (n.kmh >= SANE.exitKmh[0] && n.kmh <= SANE.exitKmh[1]);
  const whole = (v) => (v === null ? null : Math.round(v));
  return { auto: true, deg: round(n.deg), saneDeg: true, sane, frames: j.found.balls.length, kmh: whole(n.kmh), low: whole(n.low), high: whole(n.high), cm };
}

// 찾은 공 자리(화면 비율 0~1)
export function autoPoints() {
  const j = inUse();
  return j ? j.found.balls.map(({ on }) => ({ x: on.x / j.size.width, y: on.y / j.size.height })) : [];
}

// 저절로 잰 것을 쓰지 않는다(손으로 찍기 시작 · 처음부터 다시) — 다시 쓰려면 버튼을 누른다
export function dropAuto() {
  if (job) job.dropped = true;
}

// ── 칸 ───────────────────────────────────────────────────────
// 적은 키(cm) | null(비었거나 사람 키가 아님)
function heightCm() {
  const cm = Number($('autoHeight').value);
  return cm >= HEIGHT_CM[0] && cm <= HEIGHT_CM[1] ? cm : null;
}

function onHeight() {
  try { localStorage.setItem(HEIGHT_KEY, $('autoHeight').value); } catch { /* 기억 못 해도 잰다 */ }
  hooks.onChange();
}

function render() {
  const j = isCurrent(job) && !job.dropped ? job : null;
  $('autoMsg').textContent = TEXT[!canMeasure() ? 'notYet' : j ? j.say : 'ready'];
  $('btnAutoBall').disabled = !canMeasure() || (j !== null && j.say === 'busy');
}

// 실험 측정이 그릴 때마다 부른다. on = 타구를 잴 차례인가 · mayStart = 버튼 없이 저절로 재도 되나
export function showAutoBall(on, mayStart) {
  $('autoBall').hidden = !on;
  if (!on) return;
  render();
  if (mayStart && !state.busy && canMeasure() && !isCurrent(job)) run();   // 이 분석으로는 아직 안 쟀다
}

// onStart = 재기 시작(손으로 찍은 것을 지운다) · onChange = 결과 · 키가 바뀌었다
export function startAutoBall(given) {
  hooks = given;
  try { $('autoHeight').value = localStorage.getItem(HEIGHT_KEY) || ''; } catch { /* 빈 칸으로 */ }
  $('autoHeight').addEventListener('input', onHeight);
  $('btnAutoBall').addEventListener('click', () => { $('expHand').open = false; run(); });   // 손 칸을 접어야 찾은 공으로 영상을 옮겨 보여 준다
}
