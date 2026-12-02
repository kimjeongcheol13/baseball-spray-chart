// 동작 분석 화면 — 분석 실행: 엔진으로 포즈 뽑기 · 지표 계산 · 결과 지우기
//  · page-core.js(재생 · 그리기) · page-results.js(결과 화면)를 부른다. 그 둘은 이 파일을 부르지 않는다(서로 부르면 ?v= 가 줄줄이 오른다)
//  · 같은 모듈은 언제나 같은 ?v= 로 불러야 한 벌만 생긴다(상태가 둘로 갈리지 않게)
import { track } from './usage.js?v=1';
import { analyzeMotion } from './analyze.js?v=10';
import { estimateSpread } from './spread.js?v=7';
import { loadLandmarker, estimateFps, samplePoses } from './pose.js?v=11';
import { FAIL_TEXT } from './metrics.js?v=5';
import { dropStrays } from './track.js?v=3';
import { NO_WRAPPED_TEXT, DOWNLOAD_MB, el, state, options, setStatus, setBusy, setLiveFrame, setRange } from './page.js?v=8';
import { setClip, seekToFrame, clearLoop, draw } from './page-core.js?v=6';
import { renderResult, clearViews } from './page-results.js?v=10';

export async function analyze() {
  if (state.busy || !el.video.videoWidth) return;
  const opt = options(), range = { ...state.range };
  clearResult();
  setBusy(true);
  try {
    setStatus(`분석 엔진을 불러오는 중… (처음 한 번만 받아요 · 약 ${DOWNLOAD_MB[opt.model]}MB)`);
    const landmarker = await loadLandmarker(opt.model);
    const hz = await estimateFps(el.video);
    setStatus('동작을 읽는 중…');
    state.readStart = performance.now();
    const sampled = await samplePoses(el.video, landmarker, {
      start: range.start, end: range.end, hz, region: state.region, onProgress,
      onRetry: () => setStatus('네모 안의 다른 사람이 잡혔어요. 감싼 선수를 다시 찾는 중…'),
      shouldStop: () => state.stopping,
    });
    if (sampled.stopped) { setStatus('분석을 중단했어요.'); return; }
    // 구간 안에서 화면이 바뀌었으면 가장 긴 장면만 남기고, 구간 표시도 그 장면으로 줄인다
    const shot = sampled.shot || { from: 0, to: sampled.frames.length - 1 };
    const shotFrames = sampled.frames.slice(shot.from, shot.to + 1);
    if (sampled.cuts) setRange({ start: range.start + shot.from / hz, end: range.start + (shot.to + 1) / hz });
    const aspect = el.video.videoWidth / el.video.videoHeight, kept = dropStrays(shotFrames, aspect);
    setClip({
      frames: kept.frames, start: range.start + shot.from / hz, hz, aspect,
      missing: kept.frames.filter((f) => !f.world).length, strays: kept.dropped,
      others: sampled.others || 0, cuts: sampled.cuts || 0,
    });
  } catch (e) {
    console.error('[motion] 분석 실패', e);
    setStatus('분석 엔진을 불러오거나 실행하지 못했어요. 인터넷 연결을 확인하고 다시 눌러 주세요.', true);
    return;
  } finally {
    setBusy(false);
  }
  compute(null);
  const r = state.result;
  // 결과는 영상 카드 아래에 생긴다 → 폰에서는 화면 두 장 넘게 아래라 끝난 줄 모르기 쉽다. 새로 분석했을 때만 결과로 내려간다(기록 불러오기 · 좌우 바꾸기는 그대로)
  if (r) el.results.scrollIntoView({ behavior: 'smooth', block: 'start' });
  if (r) track('motion_analyze', { mode: r.mode, quality: r.quality.level, picked: Boolean(state.region), fps: Math.round(r.fps) });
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
  const strays = c.strays ? ` · 선수와 떨어진 곳에 잡힌 ${c.strays}프레임은 뺐어요` : '';
  // 선수를 고르지 않고 분석하면 화면에서 가장 크게 보이는 사람이 잡힌다 → 다른 사람이 잡혔을 때 할 일을 알려 준다
  const who = state.region ? (c.others ? ` · 네모 안의 다른 사람이 잡힌 ${c.others}프레임은 뺐어요` : '') : ' · 다른 사람이 분석됐으면 「선수 고르기」로 감싼 뒤 다시 분석해 주세요';
  // 구간 안에서 화면이 바뀌었으면(카메라 전환) 가장 긴 장면만 분석했다고 알린다
  const cut = c.cuts ? ` · 구간 안에서 화면이 ${c.cuts}번 바뀌어 가장 긴 장면만 분석했어요(구간도 그 장면으로 줄였어요)` : '';
  setStatus(`분석 끝 · ${c.frames.length} 프레임 중 ${c.frames.length - c.missing}프레임에서 선수를 찾았어요${strays}${who}${cut}`);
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
