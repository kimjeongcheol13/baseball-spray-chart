// 동작 분석 화면 — 분석 실행: 엔진으로 포즈 뽑기 · 지표 계산 · 결과 지우기
//  · page-core.js(재생 · 그리기) · page-results.js(결과 화면)를 부른다. 그 둘은 이 파일을 부르지 않는다(서로 부르면 ?v= 가 줄줄이 오른다)
//  · 같은 모듈은 언제나 같은 ?v= 로 불러야 한 벌만 생긴다(상태가 둘로 갈리지 않게)
import { track } from './usage.js?v=1';
import { analyzeMotion } from './analyze.js?v=12';
import { estimateSpread, spreadQuality } from './spread.js?v=9';
import { loadLandmarker, estimateFps, samplePoses, findPeople } from './pose.js?v=18';
import { autoRegion } from './autopick.js?v=1';
import { FAIL_TEXT } from './metrics.js?v=7';
import { dropStrays } from './track.js?v=3';
import { dropDoubles } from './doubles.js?v=1';
import { NO_WRAPPED_TEXT, DOWNLOAD_MB, el, state, options, setStatus, setBusy, setLiveFrame, setRange } from './page.js?v=12';
import { setClip, seekToFrame, clearLoop, draw, setRegion, AUTO_PICK_TEXT } from './page-core.js?v=12';
import { renderResult, clearViews } from './page-results.js?v=17';
import { makeReadCache, readKey } from './readcache.js?v=1';

let reads = makeReadCache(), readsSrc = '';   // 다른 영상을 열면 앞 영상의 것은 다시 못 쓰니 비운다
let picks = new Map();                       // 자동 선수 고르기 결과(같은 영상 · 구간 시작 · 엔진이면 다시 찾지 않는다). reads 와 같이 비운다
const REUSED_TEXT = ' · 같은 구간이라 아까 읽은 동작을 다시 썼어요';

export async function analyze() {
  if (state.busy || !el.video.videoWidth) return;
  const opt = options(), range = { ...state.range };
  clearResult();
  setBusy(true);
  let read, reused = false, picked = false;
  try {
    setStatus('준비하는 중…');
    const hz = await estimateFps(el.video), src = el.video.currentSrc || el.video.src;
    picked = await pickAuto(opt, range, src);
    const region = state.region;
    if (src !== readsSrc) { reads = makeReadCache(); picks = new Map(); readsSrc = src; }
    const keyOf = (r) => readKey({ src, start: r.start, end: r.end, region, model: opt.model, hz });
    read = reads.get(keyOf(range));
    reused = Boolean(read);
    if (!read) read = await readPoses(opt, range, hz);
    if (!read) { setStatus('분석을 중단했어요.'); return; }
    if (read.sure) remember(keyOf, range, read);
    if (read.range) setRange(read.range);
    setClip({ ...read.clip });
  } catch (e) {
    console.error('[motion] 분석 실패', e);
    setStatus('분석 엔진을 불러오거나 실행하지 못했어요. 인터넷 연결을 확인하고 다시 눌러 주세요.', true);
    return;
  } finally {
    setBusy(false);
  }
  compute(null);
  const r = state.result;
  if (r && reused) setStatus(el.status.textContent + REUSED_TEXT);
  if (r && picked) setStatus(`${el.status.textContent} · ${AUTO_PICK_TEXT}`);
  // 결과는 영상 카드 아래에 생긴다 → 폰에서는 화면 두 장 넘게 아래라 끝난 줄 모르기 쉽다. 새로 분석했을 때만 결과로 내려간다(기록 불러오기 · 좌우 바꾸기는 그대로)
  if (r) el.results.scrollIntoView({ behavior: 'smooth', block: 'start' });
  if (r) track('motion_analyze', { mode: r.mode, quality: r.quality.level, picked: Boolean(state.region), auto: picked, fps: Math.round(r.fps), reused });
}

// 네모를 직접 고르지 않았으면(또는 앞서 자동으로 골랐으면) 구간 첫 프레임에서 가장 크게 찍힌 사람을 골라 네모로 둔다 → 골랐으면 true
//  · 한 사람뿐이거나 못 고르면 네모 없이(화면 전체) 읽는다 — 지금까지와 같다. 사용자가 네모를 지웠으면 하지 않는다
//  · 자동 고르기가 실패해도 분석은 화면 전체로 이어 간다
//  · 첫 프레임만 본다: 구간이 다른 장면(클로즈업 · 다시 보기)으로 시작하면 그 장면에서 고른다. 그럴 땐 「선수 고르기」로 직접 감싼다
async function pickAuto(opt, range, src) {
  const allowed = state.region ? Boolean(state.regionAuto) : state.regionAuto !== false;
  if (!allowed) return false;
  const key = [src, range.start, opt.model].join('|');
  try {
    if (!picks.has(key)) picks.set(key, await findAuto(opt, range.start));
  } catch (e) {
    console.warn('[motion] 자동 선수 고르기 실패 — 화면 전체로 읽는다', e);
    picks.set(key, null);
  }
  const found = picks.get(key);
  setRegion(found ? found.region : null, Boolean(found));
  return Boolean(found);
}

// 영상 시각 t 의 사람들 중 가장 크게 찍힌 사람 → autopick.js autoRegion 결과 | null
async function findAuto(opt, t) {
  setStatus(`분석 엔진을 불러오는 중… (처음 한 번만 받아요 · 약 ${DOWNLOAD_MB[opt.model]}MB)`);
  const landmarker = await loadLandmarker(opt.model), v = el.video;
  setStatus('분석할 선수를 찾는 중…');
  return autoRegion(await findPeople(v, landmarker, t), v.videoWidth / v.videoHeight);
}

// 읽은 것을 기억한다. 장면이 바뀌어 구간을 줄였으면 다음에 누를 땐 줄인 구간이 열쇠가 된다 → 그 구간으로 읽은 것과 같은 것(장면 바뀜 없음)도
function remember(keyOf, range, read) {
  reads.put(keyOf(range), read);
  if (read.range) reads.put(keyOf(read.range), { ...read, clip: { ...read.clip, cuts: 0 }, range: null });
}

// 엔진으로 구간의 포즈를 읽는다 → { clip(setClip 에 넣을 것), range(장면이 바뀌어 줄인 구간 · 아니면 null), sure }, 중단했으면 null
//  · sure = 모든 칸을 제때 옮겨 읽었는지. 느린 기기에서 옮기기가 늦어 엉뚱한 그림을 읽었으면 기억하지 않는다(다시 누르면 새로 읽게)
async function readPoses(opt, range, hz) {
  setStatus(`분석 엔진을 불러오는 중… (처음 한 번만 받아요 · 약 ${DOWNLOAD_MB[opt.model]}MB)`);
  const landmarker = await loadLandmarker(opt.model);
  setStatus('동작을 읽는 중…');
  state.readStart = performance.now();
  const sampled = await samplePoses(el.video, landmarker, {
    start: range.start, end: range.end, hz, region: state.region, blob: state.file && state.file.blob, onProgress,
    onRetry: () => setStatus('네모 안의 다른 사람이 잡혔어요. 감싼 선수를 다시 찾는 중…'),
    shouldStop: () => state.stopping,
  });
  if (sampled.stopped) return null;
  // 구간 안에서 화면이 바뀌었으면 가장 긴 장면만 남기고, 구간 표시도 그 장면으로 줄인다
  const shot = sampled.shot || { from: 0, to: sampled.frames.length - 1 };
  const one = shotFrames(sampled, shot, hz);
  const shotRange = sampled.cuts ? { start: range.start + shot.from / hz, end: range.start + (shot.to + 1) / hz } : null;
  const aspect = el.video.videoWidth / el.video.videoHeight, kept = dropStrays(one.frames, aspect);
  const clip = {
    frames: kept.frames, start: range.start + (shot.from + one.skip) / hz, hz: one.hz, aspect, doubled: one.hz !== hz,
    missing: kept.frames.filter((f) => !f.world).length, strays: kept.dropped,
    others: sampled.others || 0, cuts: sampled.cuts || 0,
  };
  return { clip, range: shotRange, sure: !sampled.late };
}

// 고른 장면의 프레임 → { frames, skip(앞에서 건너뛴 장 수), hz(실제 초당 장 수) }
//  · 같은 그림이 두 장씩 든 영상(「60fps」로 늘린 30fps)이면 두 번째 장을 빼고 실제 간격으로 본다(doubles.js)
function shotFrames(sampled, shot, hz) {
  const frames = sampled.frames.slice(shot.from, shot.to + 1);
  if (sampled.doubled === null || sampled.doubled === undefined) return { frames, skip: 0, hz };
  return { ...dropDoubles(frames, shot.from, sampled.doubled), hz: hz / 2 };
}

export function onProgress(done, total, frame) {
  setLiveFrame(frame);
  el.progress.value = done / total;
  const left = Math.round(((performance.now() - state.readStart) / done) * (total - done) / 1000);
  setStatus(`동작을 읽는 중… ${done} / ${total} 프레임${done >= 5 ? ` · 약 ${left}초 남음` : ''}`);
  draw();
}

// 뽑아 둔 포즈로 지표를 계산해 화면에 올린다. eventIndex = 임팩트 · 릴리스를 직접 정한 프레임(null 이면 자동)
export function compute(eventIndex) {
  const c = state.clip, opt = options();
  if (!c) return;
  const input = { frames: c.frames, mode: opt.mode, hand: opt.hand, fps: c.hz * opt.slow, aspect: c.aspect, eventIndex };
  const result = analyzeMotion(input);
  if (!result.ok) {
    clearResult();
    // 네모 안에 사람은 있었지만 감싼 선수는 아니었던 경우: 다른 사람을 대신 분석하지 않고 그렇게 알린다
    const wrongPerson = result.reason === 'noPose' && state.region && state.clip.others > 0;
    setStatus(wrongPerson ? NO_WRAPPED_TEXT : FAIL_TEXT[result.reason] || '분석하지 못했어요.', true);
    return;
  }
  state.result = result;
  state.spread = estimateSpread(input, result);   // 숫자마다 흔들림 폭(±) — 화면 · 문장 · 저장에 함께 쓴다
  result.quality = spreadQuality(result, state.spread);   // 흔들림이 값만큼 크면 신뢰도 「낮음」(저장 · 코치도 이 값을 쓴다)
  const strays = c.strays ? ` · 선수와 떨어진 곳에 잡힌 ${c.strays}프레임은 뺐어요` : '';
  // 선수를 고르지 않고 분석하면 화면에서 가장 크게 보이는 사람이 잡힌다 → 다른 사람이 잡혔을 때 할 일을 알려 준다
  const who = state.region ? (c.others ? ` · 네모 안의 다른 사람이 잡힌 ${c.others}프레임은 뺐어요` : '') : ' · 다른 사람이 분석됐으면 「선수 고르기」로 감싼 뒤 다시 분석해 주세요';
  // 구간 안에서 화면이 바뀌었으면(카메라 전환) 가장 긴 장면만 분석했다고 알린다
  const cut = c.cuts ? ` · 구간 안에서 화면이 ${c.cuts}번 바뀌어 가장 긴 장면만 분석했어요(구간도 그 장면으로 줄였어요)` : '';
  const two = c.doubled ? ` · 같은 그림이 두 장씩 든 영상이라 한 장씩만 읽어 초당 ${Math.round(c.hz)}프레임으로 계산했어요` : '';
  setStatus(`분석 끝 · ${c.frames.length} 프레임 중 ${c.frames.length - c.missing}프레임에서 선수를 찾았어요${strays}${who}${cut}${two}`);
  renderResult();
  seekToFrame(result.events.main);
}

export function clearResult() {
  state.result = null; state.spread = null;
  clearViews();
  clearLoop();
  el.view3dNote.textContent = '';
  el.results.hidden = true;
  el.saveMsg.textContent = '';
  draw();
}
