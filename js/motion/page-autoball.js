// 동작 분석 화면 — 실험 측정의 「자동으로 재기」: 분석한 타자 영상에서 맞은 공을 스스로 찾아 발사각 · 타구 속도를,
//    투수 영상(옆에서 찍은 것)에서 던진 공을 찾아 구속을 낸다 · 무브먼트(포수 뒤 · 투수 뒤 영상)는 공을 찾아 찍는 칸에 채운다
//  · 찾는 규칙 · 계산은 autoball.js(타구) · autopitch.js(투구) · automove.js(무브먼트 공). 이 파일은 임팩트 · 릴리스 앞뒤 프레임을 꺼내 넘기고 칸(#autoBall)을 그린다
//  · 칸을 열면 저절로 한 번 잰다. 분석을 다시 하거나 임팩트 · 좌우 · 촬영 속도가 바뀌면 앞서 잰 것은 버린다
//  · 선수 키는 이 기기에 기억한다(sl_motion_height — 이 키는 이 파일만 쓴다)
//  · 앞 · 뒤에서 찍은 영상은 카메라 ~ 타자 거리 칸(#autoDistance)을 보인다 — 비우면 폰 1배로 어림하고 그 거리를 결과에 알린다(영상마다 달라 기억하지 않는다)
import { LOOK_STEP_DEPTH_S, ballWatch, batterScene, battedNumbers, lookFrames, staturePx } from './autoball.js?v=18';
import { findPitch, pitchFrames, pitchNumbers, pitcherScene } from './autopitch.js?v=13';
import { THROW_LOOK, findSeenThrow, findThrow, throwMarks, throwScene } from './automove.js?v=14';
import { DOWNLOAD_MB, canFind, isHandheld, isSaved, loadFinder, tilesFor } from './aiball.js?v=1';
import { spinOf } from './page-autospin.js?v=25';
import { SANE } from './experiments.js?v=11';
import { decodeAt, StallError } from './decode.js?v=14';
import { filedFps, pickedFps, needsFps } from './fpsask.js?v=14';
import { frameCell } from './timeaxis.js?v=1';
import { seekHidden, withHiddenVideo } from './page-kino.js?v=26';
import { $, el, state, options } from './page.js?v=53';

const HEIGHT_KEY = 'sl_motion_height';
const AI_KEY = 'sl_motion_aiball';   // '1' = AI 공 찾기 모델을 받겠다고 눌렀다(큰 파일이라 처음엔 묻는다 — 그다음엔 받아 둔 것이 남아 있을 때만 저절로 쓴다)
const AI_OFF = `off ${navigator.userAgent}`;   // AI_KEY 에 적는 다른 값 = 자가 점검에서 틀린 답이 나온 기기. 브라우저가 바뀌면(업데이트) 다시 해 볼 수 있다
const AI_FPS = 60;   // 홈까지 가는 공을 AI 로 볼 때 — 움직임으로 찾을 때(30)보다 촘촘해 놓는 · 닿는 순간이 덜 틀린다
const HEIGHT_CM = [80, 230];
const DISTANCE_M = [1, 200];   // 그물 바로 뒤 ~ 중계 카메라
const MAX_SIDE = 1280;   // 이보다 큰 영상은 줄여서 본다(폰 메모리 · 시간)
// 손으로 재는 조건은 experiments.js moveGeo 와 같게: 포수 뒤 = 홈플레이트 + 거리 · 투수 뒤 폰 = 투수판 + 거리 · 중계 = 투수판
// 무브먼트를 손으로 재는 길(그 칸은 처음부터 펼쳐져 「직접 찍어서 재기」 제목이 없다)
const THROW_HAND = '포수 뒤 영상은 홈플레이트, 투수 뒤 영상은 투수판이 보이면 아래에서 직접 찍어 재 주세요. 카메라 거리도 필요해요(투수 뒤 중계 화면은 비워도 돼요).';
const TEXT = {
  noMoment: '임팩트를 고르지 않아 맞은 공을 찾지 않았어요. 「순간 맞추기」에서 임팩트를 고르면 재요.',
  notYet: '위에서 영상을 열고 「분석 시작」을 누르면, 그다음엔 저절로 재요.',
  noPlayer: '분석은 끝났지만 선수를 찾지 못해 저절로 잴 수 없어요.',
  tooShort: '분석한 구간이 너무 짧아 저절로 잴 수 없어요. 구간을 늘리거나 더 긴 영상으로 다시 분석해 주세요.',
  tooShortSpeed: '분석한 구간이 너무 짧아 저절로 잴 수 없어요. 구간을 늘려 다시 분석하거나, 공이 보이면 아래 「확대 화면으로 고르기」로 재 주세요.',
  noPlayerSpeed: '분석했지만 선수를 찾지 못했어요. 공이 보이면 아래 「확대 화면으로 고르기」로 재 주세요.',
  ready: '버튼을 누르면 맞은 공을 찾아 재요.',
  busy: '맞은 공을 찾는 중…',
  found: '찾은 공마다 노란 동그라미를 쳤어요. 한 장씩 넘길 때 공이 동그라미를 차례로 지나가면 맞게 잰 거예요. 아니면 아래 「직접 찍어서 재기」로 재 주세요.',
  body: '선수 몸이 가려져 크기를 알 수 없어요. 머리부터 발까지 나오게 찍어 주세요.',
  none: '맞은 공을 찾지 못했어요. 타자 옆에서, 맞은 공이 잠깐이라도 날아가는 게 보이게 조금 멀리서 찍어 주세요. 공이 보이는데도 못 찾으면 아래 「직접 찍어서 재기」로 재 주세요.',
  noneDepth: '맞은 공을 찾지 못했어요. 앞 · 뒤에서 찍은 영상은 맞은 공이 몇 장 동안 날아가는 게 보여야 해요. 옆(1루나 3루 쪽)에서 찍으면 더 잘 찾아요.',
  aiPcOnly: 'AI로 공 찾기는 PC에서만 지원해요(폰 · 태블릿은 준비 중).',
  aiOff: '이 기기에서는 AI 공 찾기를 쓸 수 없어요. AI가 점검용 그림에서 틀린 답을 내서 껐어요.',
  aiFailed: 'AI 공 찾기를 이 기기에서 돌리지 못했어요. 아래 「직접 찍어서 재기」로 재 주세요.',
  failed: '영상을 읽지 못했어요. 버튼을 다시 눌러 주세요.',
  askFps: '파일에서 촬영 fps를 읽지 못해 구속 · 회전수를 비워 뒀어요. 위에서 촬영 fps를 골라 주세요 — 고르면 그 값으로 다시 재요.',
  pitchReady: '버튼을 누르면 던진 공을 찾아 재요.',
  pitchBusy: '던진 공을 찾는 중…',
  pitchFound: '찾은 공마다 노란 동그라미를 쳤어요. 한 장씩 넘길 때 던진 공이 동그라미를 차례로 지나가면 맞게 잰 거예요. 아니면 아래 「직접 찍어서 재기」로 재 주세요.',
  pitchNone: '던진 공을 찾지 못했어요. 투수 옆(1루나 3루 쪽)에서, 공을 놓은 뒤 몇 장 동안 날아가는 게 보이게 투수 앞쪽을 넉넉히 담아 찍어 주세요. 60fps 이상이면 더 잘 찾아요.',
  pitchDepth: '포수 뒤 · 투수 뒤 영상은 실밥이 작아 회전수를 자동으로 못 재요(구속은 「구속」 칸에서 재요). 실밥이 보이면 아래 「직접 찍어서 재기」로 재고, 안 보이면 투수 옆에서 공을 크게 찍어 주세요.',
  throwReady: '버튼을 누르면 던진 공을 홈까지 따라가 찾아요.',
  throwBusy: '던진 공을 따라가는 중…',
  throwFound: '놓는 순간 · 사이 공 · 마지막으로 보인 공을 노란 점으로 찍어 뒀어요. 이제 아래에서 홈플레이트(투수 뒤 화면은 투수판) 두 끝만 찍으면 휨이 나와요. 마지막 점이 홈(미트)에 닿는 프레임이 아니면 그 프레임으로 가서 공을 눌러 고쳐 주세요.',
  throwNone: `던진 공을 홈까지 따라가지 못했어요. ${THROW_HAND}`,
  throwAiFailed: `AI 공 찾기를 이 기기에서 돌리지 못했어요. ${THROW_HAND}`,
  throwSpeedNone: '던진 공을 홈까지 따라가지 못했어요. 공이 화면에 보이면 아래 「확대 화면으로 고르기」로 잴 수 있어요.',
  throwSpeedLost: '던진 공을 홈까지 따라가지 못했어요.',
  throwSpeedFound: '던진 공을 찾았어요. 아래 안내를 따라 주세요.',
  // 옆 영상으로 읽었거나 방향을 모를 때(view = null) — 잘못 읽었을 수 있어 못 잰다고 잘라 말하지 않는다
  throwSide: '무브먼트는 포수 뒤나 투수 뒤에서 찍은 영상에서만 잴 수 있어요. 그렇게 찍은 영상이면 아래에서 카메라 자리를 고르고 직접 찍어 재 주세요.',
};
// 투수 영상은 같은 자리에 투구 글을 쓴다
const PITCH_SAY = { ready: 'pitchReady', busy: 'pitchBusy', found: 'pitchFound', none: 'pitchNone' };
// 무브먼트 칸은 공 찾기 글을 쓴다
const THROW_SAY = { ready: 'throwReady', busy: 'throwBusy', found: 'throwFound', none: 'throwNone' };
const MOVE_SAY = { ...THROW_SAY, aiFailed: 'throwAiFailed' };
// 앞 · 뒤 영상의 구속 칸도 홈까지 가는 공을 찾는다 — 찾은 뒤(두 칸에 채운다) · 못 찾은 뒤 글만 다르다
const THROW_SPEED_SAY = { ...THROW_SAY, found: 'throwSpeedFound', none: 'throwSpeedNone', noPlayer: 'noPlayerSpeed', tooShort: 'tooShortSpeed' };
// 확대 화면을 아직 못 여는 구속 칸(초당 장 수를 모른다)은 안 보이는 버튼을 말하지 않는다
const NO_ZOOM_SAY = { ...THROW_SPEED_SAY, none: 'throwSpeedLost' };
// 영상 종류 때문에 못 재는 글 — 다시 눌러도 같아 버튼을 끈다(눌러도 아무 일 없어 보이지 않게)
const NO_RETRY = ['pitchDepth', 'throwSide'];

// 지금 재는(잰) 것 { of(무엇을 쟀나), say(TEXT 열쇠), size, found, forward, staturePx, feet(앞 · 뒤 영상), dropped(손으로 찍거나 처음부터 다시 해서 안 씀) }
let job = null;
let hooks = { onStart() {}, onChange() {} };
let wantThrow = false;   // 홈까지 가는 공을 찾는 칸: 'move'(무브먼트) · 'speed'(앞 · 뒤 영상의 구속) | false
let canZoom = false;   // 구속 칸에서 확대 화면을 권해도 되나(page-experiments.js offersZoom)

// ── 무엇을 쟀나 ───────────────────────────────────────────────
const MODES = ['bat', 'pitch'];
const noMoment = () => Boolean(state.result && state.result.events.noSwing);   // 스윙이 없어 임팩트를 고르지 않았다(analyze.js) — 맞은 공도 찾지 않는다
const canMeasure = () => Boolean(state.clip && state.result && !noMoment() && MODES.includes(state.result.mode) && el.video.videoWidth);
const isPitch = () => state.result.mode === 'pitch';
// 분석은 끝났는데 계산하지 못했나(page-analyze.js compute) — 아직 안 눌렀거나 · 읽는 중이거나 · 중단한 것은 아니다
const failedBy = (reason) => Boolean(state.clip) && state.clip.failed === reason && !state.result && !state.busy;
export const autoNoPlayer = () => failedBy('noPose');
export const autoTooShort = () => failedBy('short');   // 읽은 프레임이 너무 적다
const target = () => ({
  clip: state.clip, mode: state.result.mode, main: state.result.events.unshifted, hand: state.result.hand, slow: options().slow, throwing: Boolean(wantThrow),
});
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
  }, { shouldStop }).catch((e) => {
    if (e instanceof StallError) throw e;   // 옮겨 읽으면 다른 숫자가 나온다 → 숫자 없이 알린다
    console.warn('[motion] 공 찾기: 차례대로 풀기 실패 — 옮겨 읽기로', e);
    return false;
  });
  if (done) return;
  each = makeEach();
  await withHiddenVideo(async (v) => {
    for (let k = 0; k < times.length && !shouldStop(); k++) { await seekHidden(v, times[k]); await each(v, at[k]); }
  });
}

// 타구 · 투구가 다른 것: 장면(손 · 앞 방향) · 프레임 간격 · 공 길 고르기
//  · 투구는 옆 영상만 잰다 — 앞 · 뒤 영상이면 장면이 없다(pitchDepth). 무브먼트 공은 거꾸로 앞 · 뒤 영상만 찾는다(throwSide)
const noScene = () => null;
function recipe(pitch, depth, throwing) {
  if (throwing) return { sceneOf: depth ? throwScene : noScene, finder: findThrow, seenFinder: findSeenThrow, look: THROW_LOOK, noScene: depth ? 'body' : 'throwSide', none: 'none' };
  if (pitch) return { sceneOf: pitcherScene, finder: findPitch, spin: true, noScene: depth ? 'pitchDepth' : 'body', none: 'none' };
  return { sceneOf: batterScene, step: depth ? LOOK_STEP_DEPTH_S : undefined, finder: undefined, noScene: 'body', none: depth ? 'noneDepth' : 'none' };
}

// 한 번 잰다 → { say, size, found, forward, staturePx, pitch } (못 재면 say 만) | null(도중에 멈췄다)
async function measure({ clip, main, hand, slow, throwing }, shouldStop, asked) {
  const depth = isDepth(), pitch = isPitch(), how = recipe(pitch, depth, throwing);
  const { videoWidth, videoHeight, duration } = el.video, k = Math.min(1, MAX_SIDE / Math.max(videoWidth, videoHeight));
  const size = { width: Math.round(videoWidth * k), height: Math.round(videoHeight * k) };
  const at = clip.frames.map((_, i) => frameCell(clip, i)[0] / slow);
  const tall = staturePx({ frames: clip.frames, at, main, size }), scene = how.sceneOf({ frames: clip.frames, at, main, hand, size, depth });
  if (!scene) return { say: how.noScene };
  if (!tall) return { say: 'body' };
  if (pitch && !throwing && await needsFps(state.file && state.file.blob)) return { say: 'askFps' };   // 재생 속도로 어림하지 않는다(fpsask.js)
  const look = pitch ? await pitchLook(clip, main, slow, duration, how.look) : lookFrames(clip, main, { slow, duration, ...(how.step && { step: how.step }) });
  const g = canvasOf(size);
  let watch = null, ai = null;
  const search = async (frames) => {
    await readFrames(frames, slow, () => {
      let k = 0;
      watch = ballWatch(size, frames.stepS, { ...scene, staturePx: tall, tMain: frames.tMain }, (ai && how.seenFinder) || how.finder);
      return async (image, t) => {
        g.drawImage(image, 0, 0, size.width, size.height);
        const shot = g.getImageData(0, 0, size.width, size.height);
        if (ai) $('autoMsg').textContent = `AI가 공을 찾는 중… ${++k}/${frames.times.length}장`;
        watch.add(t, shot, ai && await ai(shot, tilesFor(handAt(scene.hands, frames.tMain), size, !depth)));
        await new Promise((r) => setTimeout(r));   // 화면이 굳지 않게 한 장마다 쉰다
      };
    }, shouldStop);
    return shouldStop() ? null : watch.find();
  };
  const saved = (asked || aiAllowed()) && await isSaved();
  const useAi = (asked || saved) && await canFind();   // asked = 방금 「AI로 공 찾기」를 눌렀다
  let found = null, seenAt = look, broken = false, wrong = false;
  if (useAi) {   // 켜 두었으면 AI 가 먼저 — 움직임으로 찾은 공은 잡힌 뒤 미트 · 몸 얼룩까지 이어 가 끝이 늦을 때가 있다
    $('autoMsg').textContent = `AI를 준비하는 중…${saved ? '' : ` 처음에는 약 ${DOWNLOAD_MB}MB를 받아요.`}`;
    if (throwing) seenAt = await pitchLook(clip, main, slow, duration, { ...how.look, maxFps: AI_FPS });
    try {
      ai = await loadFinder();
      found = shouldStop() ? null : await search(seenAt);
    } catch (e) {
      if (e instanceof StallError) throw e;
      console.warn('[motion] AI 공 찾기 실패 — 움직임으로 찾는다', e);
      broken = true;
      wrong = Boolean(e.wrongAnswer);
    }
    if (wrong) turnOffAi();
    if (shouldStop()) return null;
  }
  const byAi = Boolean(found);
  if (!found) {
    ai = null;
    seenAt = look;
    found = await search(look);
    if (shouldStop()) return null;
  }
  if (!found) return broken && !wrong ? { say: 'aiFailed', offerAi: true } : { say: how.none, offerAi: !useAi || wrong };
  const spin = how.spin ? await spinOf(found, spinInput(clip, slow, k, tall), shouldStop)
    .catch((e) => {   // 회전수를 못 재도 구속은 보인다
      console.warn('[motion] 회전수 재기 실패', e);
      return { why: e instanceof StallError ? 'stalled' : 'unclear' };
    }) : null;
  if (shouldStop()) return null;
  return { say: 'found', size, stepS: seenAt.stepS, found, byAi, offerAi: wrong || (throwing && (!useAi || broken)), forward: scene.forward, staturePx: tall, feet: found.feet, pitch, spin };   // 찾았어도 AI 가 더 끝까지 따라간다
}

// 놓는 · 맞는 순간의 손 자리(px) — AI 는 이 둘레만 본다. 손목 여럿(투구)이면 그 순간에 가까운 것들의 가운데
function handAt(hands, tMain) {
  if (!Array.isArray(hands)) return hands;
  const gap = Math.min(...hands.map((h) => Math.abs(h.t - tMain))), near = hands.filter((h) => Math.abs(h.t - tMain) <= gap + 1e-6);
  const mean = (key) => near.reduce((sum, h) => sum + h[key], 0) / near.length;
  return { x: mean('x'), y: mean('y') };
}

function aiAllowed() {
  try { return localStorage.getItem(AI_KEY) === '1'; } catch { return false; }
}

let aiOff = false;   // 자가 점검에서 틀린 답이 나왔다 — 버튼 대신 안내를 보인다
try { aiOff = localStorage.getItem(AI_KEY) === AI_OFF; } catch { /* 못 읽으면 다시 점검한다 */ }
function turnOffAi() {
  aiOff = true;
  try { localStorage.setItem(AI_KEY, AI_OFF); } catch { /* 기억 못 하면 다음에 또 점검한다 */ }
}

// 회전수 재기(page-autospin.js)에 넘길 것 — 프레임 읽기는 이 파일의 readFrames 를 같이 쓴다
// 투구는 파일 프레임을 빠짐없이 본다(파일 초당 장 수를 못 읽으면 분석한 간격으로)
//  · look = 무브먼트는 홈까지 더 길게 · 덜 촘촘히(automove.js THROW_LOOK)
async function pitchLook(clip, main, slow, duration, look) {
  const blob = state.file && state.file.blob;
  const fps = (await filedFps(blob)) || pickedFps(blob) || clip.hz;
  return pitchFrames(frameCell(clip, main)[0] / slow, { fps, slow, duration, ...look });
}

const spinInput = (clip, slow, k, staturePx) => ({
  k, slow, clipHz: clip.hz, staturePx, heightM: heightCm() ? heightCm() / 100 : null, blob: state.file && state.file.blob, read: readFrames,
});

const isDepth = () => state.result.view === 'depth';

const canvasOf = (size) => Object.assign(document.createElement('canvas'), size).getContext('2d', { willReadFrequently: true });

async function run(askedAi = false) {
  if (!canMeasure() || state.busy) { render(); return; }
  const mine = { of: target(), say: 'busy' };
  job = mine;
  hooks.onStart();
  const got = await measure(mine.of, () => !isAlive(mine), askedAi).catch((e) => { console.warn('[motion] 공 찾기 실패', e); return { say: 'failed' }; });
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
  if (!j || j.pitch) return null;
  const cm = heightCm(), camera = j.feet && { size: j.size, feet: j.feet, distanceM: distanceM() };
  const n = battedNumbers(j.found, { staturePx: j.staturePx, heightM: cm ? cm / 100 : null, forward: j.forward, camera });
  if (!n) return null;
  const sane = n.kmh === null || (n.kmh >= SANE.exitKmh[0] && n.kmh <= SANE.exitKmh[1]);
  const whole = (v) => (v === null || v === undefined ? null : Math.round(v));
  const depth = camera ? { degLow: whole(n.degLow), degHigh: whole(n.degHigh), distanceM: round(n.distanceM), guessed: n.guessed } : {};
  return { auto: true, deg: round(n.deg), saneDeg: true, sane, frames: j.found.balls.length, kmh: whole(n.kmh), low: whole(n.low), high: whole(n.high), cm, ...depth };
}

// 저절로 잰 구속 → experiments.js pitchSpeed 와 같은 모양 + { auto: true, deg, balls, cm(계산에 쓴 키) } | null
//  · 키를 모르면 kmh · low · high 가 null 이고 sane = false(저장하지 않는다)
export function autoSpeed() {
  const j = inUse();
  if (!j || !j.pitch || j.of.throwing) return null;   // 홈까지 따라간 공은 구속 칸 두 프레임에 채운다(page-experiments.js)
  const cm = heightCm(), n = pitchNumbers(j.found, { staturePx: j.staturePx, heightM: cm ? cm / 100 : null, forward: j.forward });
  const whole = (v) => (v === null ? null : Math.round(v));
  const sane = n.kmh !== null && n.kmh >= SANE.pitchKmh[0] && n.kmh <= SANE.pitchKmh[1];
  return { auto: true, kmh: whole(n.kmh), low: whole(n.low), high: whole(n.high), deg: round(n.deg), balls: n.balls, cm, sane };
}

// 저절로 잰 회전수 → experiments.js spinRate 와 같은 모양 + { auto: true } | { auto: true, why(못 잰 까닭 — autospin.js) } | null
export function autoSpin() {
  const j = inUse();
  if (!j || !j.pitch || !j.spin) return null;
  return { auto: true, tooFast: false, ...j.spin };
}

// 저절로 찾은 무브먼트 공 → 손으로 찍던 칸 { start, mid, end } + stepS(공을 본 간격 · 실제 초) · from(같은 재기면 같은 것 — 한 번만 채운다) | null
export function autoThrow() {
  const j = inUse();
  return j && j.of.throwing ? { ...throwMarks(j.found, { size: j.size, slow: j.of.slow }), stepS: j.stepS, byAi: j.byAi, from: j } : null;
}

// 재 봤지만 공을 못 찾았나 · 선수가 없거나 구간이 짧아 재지도 못하나(영상을 못 읽은 것 · fps 를 물어보는 것은 아니다 — 다시 누르거나 고르면 된다)
const MISSED = ['none', 'body'];
export const autoMissed = () => autoNoPlayer() || autoTooShort() || (isCurrent(job) && !job.dropped && MISSED.includes(job.say));

// 찾은 공 자리(화면 비율 0~1)
export function autoPoints() {
  const j = inUse();
  return j ? j.found.balls.map(({ on }) => ({ x: on.x / j.size.width, y: on.y / j.size.height })) : [];
}

// 촬영 fps 를 골랐다(고친 것 포함) — 투구 재기를 잊어, 다음에 그릴 때 그 값으로 다시 잰다(타구 재기는 파일 fps 를 안 쓴다)
export function retryAfterFps() {
  if (job && job.of.mode === 'pitch') job = null;
}

// 저절로 잰 것을 쓰지 않는다(손으로 찍기 시작 · 확대 화면을 손으로 열기) — 다시 쓰려면 버튼을 누른다
export function dropAuto() {
  if (job) job.dropped = true;
}

// 「처음부터 다시」: 찾은 것 · 찾던 것은 버리고, 못 찾은 영상(autoMissed)은 못 찾은 바로 뒤로 되돌린다(다시 재도 또 못 찾는다)
export function restartAuto() {
  if (job) job.dropped = !MISSED.includes(job.say);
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

// 적은 카메라 ~ 타자 거리(m) | null(비었거나 말이 안 됨 → 폰 1배로 어림)
function distanceM() {
  const m = Number($('autoDistance').value);
  return m >= DISTANCE_M[0] && m <= DISTANCE_M[1] ? m : null;
}

let aiPossible = false;   // 이 기기에서 AI 가 도나 — 처음에 물어 두고 답이 늦어도 재기는 기다리지 않는다
let distanceClip = null;   // 거리를 적은 영상 — 다른 영상이면 칸을 비운다(영상마다 찍은 자리가 다르다)

function render() {
  const j = isCurrent(job) && !job.dropped ? job : null;
  if (distanceClip && distanceClip !== state.clip) { $('autoDistance').value = ''; distanceClip = null; }
  const say = noMoment() ? 'noMoment' : autoNoPlayer() ? 'noPlayer' : autoTooShort() ? 'tooShort' : !canMeasure() ? 'notYet' : j ? j.say : 'ready';
  const words = { move: MOVE_SAY, speed: canZoom ? THROW_SPEED_SAY : NO_ZOOM_SAY }[wantThrow] || (canMeasure() && isPitch() ? PITCH_SAY : {});
  $('autoMsg').textContent = TEXT[words[say] || say];
  $('autoDistanceBox').hidden = !canMeasure() || !isDepth() || isPitch();
  $('autoHeight').closest('label').hidden = wantThrow;   // 무브먼트는 키 대신 홈플레이트 · 투수판으로 크기를 안다
  const offer = Boolean(j && j.offerAi);
  $('btnAiBall').hidden = !(offer && aiPossible) || aiOff;
  $('aiNote').hidden = !(offer && (aiOff || isHandheld()));
  $('aiNote').textContent = aiOff ? TEXT.aiOff : TEXT.aiPcOnly;
  $('btnAutoBall').disabled = !canMeasure() || (j !== null && (j.say === 'busy' || NO_RETRY.includes(j.say)));
}

// 실험 측정이 그릴 때마다 부른다. on = 저절로 잴 차례인가 · mayStart = 버튼 없이 저절로 재도 되나 · throwing = 홈까지 가는 공을 찾는 칸('move' · 'speed') | false
//  · zoomable = 구속 칸에서 확대 화면을 권해도 되나
export function showAutoBall(on, mayStart, throwing = false, zoomable = false) {
  $('autoBall').hidden = !on;
  wantThrow = throwing;
  canZoom = zoomable;
  if (!on) return;
  render();
  if (mayStart && !state.busy && canMeasure() && !isCurrent(job)) run();   // 이 분석으로는 아직 안 쟀다
}

// onStart = 재기 시작(손으로 찍은 것을 지운다) · onChange = 결과 · 키가 바뀌었다
export function startAutoBall(given) {
  hooks = given;
  try { $('autoHeight').value = localStorage.getItem(HEIGHT_KEY) || ''; } catch { /* 빈 칸으로 */ }
  $('autoHeight').addEventListener('input', onHeight);
  $('autoDistance').addEventListener('input', () => { distanceClip = state.clip; hooks.onChange(); });
  $('btnAutoBall').addEventListener('click', () => {   // 손 칸을 접어야 찾은 공으로 영상을 옮겨 보여 준다 — 무브먼트는 찾은 공을 손 칸에 채우니 열어 둔다
    if (!wantThrow) $('expHand').open = false;
    run();
  });
  canFind().then((ok) => { aiPossible = ok; if (!$('autoBall').hidden) render(); });
  $('btnAiBall').textContent = `AI로 공 찾기 (처음 한 번 약 ${DOWNLOAD_MB}MB · Wi-Fi 권장)`;
  $('btnAiBall').addEventListener('click', () => {
    try { localStorage.setItem(AI_KEY, '1'); } catch { /* 기억 못 하면 다음에 또 묻는다 */ }
    run(true);
  });
}
