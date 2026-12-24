// 동작 분석 화면 — 긴 영상에서 스윙 · 투구 순간 찾기(scan.js)를 화면에 잇는다
//  · app.js 에서 나눈 파일이다. 같은 모듈은 언제나 같은 ?v= 로 불러야 한 벌만 생긴다(상태가 둘로 갈리지 않게)
import { track } from './usage.js?v=1';
import { loadLandmarker, probeWindows } from './pose.js?v=57';
import { StallError } from './decode.js?v=14';
import {
  scanVideo, findMoments, checkOrder, verifyMoment, probeWindow, rangeAround,
  PROBE_STEP_S, VERIFY_RULES,
} from './scan.js?v=31';
import { $, el, state, node, sec, options, setStatus, setBusy, setRange, MAX_RANGE_S } from './page.js?v=51';
import {
  FIND_RULES, compact, pickInBox, nearWindows, spliceDense, emptyTimes, windowsOf, fillEmpty, judge, sceneOf, sceneTrack, unreadOf,
} from './find-rules.js?v=1';
import { regionScene } from './page-core.js?v=53';

// ── 스윙 · 투구 순간 찾기 (scan.js) ─────────────────────────────
// 1) 숨긴 영상으로 빨리 훑어 움직임이 솟은 후보를 영상 길이만큼 뽑고 2) 후보마다 자세를 찾아 사람이 빠르게 움직였는지 확인해 통과한 것을 다 보여 준다
export async function findMoments_() {
  if (state.busy || !state.url) return;
  // 선수 상자를 직접 그렸다 → 새 방식(영상 길이를 아는 일반 속도 영상만)
  const boxed = state.region && !state.regionAuto && options().slow === 1 && Number.isFinite(el.video.duration);
  if (boxed) { await findInBox(); return; }
  // 자동으로 고른 네모(page-analyze.js)는 한 구간에서 고른 것이라 영상 전체를 훑을 때는 쓰지 않는다(중계는 투구마다 화면이 바뀐다)
  const url = state.url, region = state.regionAuto ? null : state.region, { model, slow } = options();
  const blob = state.file && state.file.blob;   // 있으면 차례대로 풀어 읽는다(매번 같은 결과 · 빠름)
  el.momentList.replaceChildren();
  setBusy(true);
  try {
    setStatus('스윙 · 투구 순간을 찾는 중… 영상을 빠르게 훑고 있어요');
    const scanned = await scanVideo(url, {
      region, blob, slow, shouldStop: () => state.stopping,
      onProgress: (p) => { el.progress.value = p * 0.4; },
    });
    if (!scanned || url !== state.url) return;
    const order = checkOrder(findMoments(scanned.samples, scanned.duration, slow));   // 영상 길이만큼 뽑은 후보 전부(scan.js candidateCap)
    // 후보가 없어도 「선수 고르기」 뒤 다시 찾기를 알린다 — 철망 너머 멀리서 손에 들고 찍으면 화면 전체가 늘 흔들려 스윙이 안 솟았고,
    // 타자를 감싸고 찾으니 실제 스윙(8.0초)을 찾았다(2026-12-14)
    if (!order.length) { renderMoments([], slow === 1); return; }
    setStatus(`후보 ${order.length}곳에서 사람이 움직였는지 확인하는 중… (처음이면 분석 엔진을 내려받아요)`);
    const landmarker = await loadLandmarker(model);
    const probe = await openProbe(url);
    const aspect = probe.videoWidth / probe.videoHeight;
    const frames = await probeWindows(probe, landmarker, order.map((m) => probeWindow(m, slow)), {
      region, blob, step: PROBE_STEP_S * slow, shouldStop: () => state.stopping,
      onProgress: (k, n) => { el.progress.value = 0.4 + (0.6 * k) / n; },
    });
    probe.removeAttribute('src'); probe.load();
    if (!frames || url !== state.url) return;
    const checked = order.map((m, k) => ({ m, v: verifyMoment(frames[k], aspect, VERIFY_RULES, slow) }));
    const found = checked.filter((x) => x.v.ok && x.v.at !== null)
      .map((x) => ({ at: x.v.at, range: rangeAround(x.m, x.v.at, slow, MAX_RANGE_S) })).sort((a, b) => a.at - b.at);
    renderMoments(found, slow === 1);
    track('motion_find', { found: found.length, checked: order.length, picked: Boolean(region) });
  } catch (err) {
    console.warn('[motion] 스윙 · 투구 순간을 찾지 못함', err);
    setStatus(err instanceof StallError ? err.message : FAIL_TEXT, true);
  } finally {
    endFind();
  }
}
// 찾기 끝: 버튼을 되돌리고, 사용자가 멈췄으면 그렇게 알린다
function endFind() {
  const stopped = state.stopping;   // setBusy(false) 가 stopping 을 지우므로 먼저 본다
  setBusy(false);
  if (stopped) setStatus('찾기를 멈췄어요.');
}

// slowTip = 「촬영 속도」를 일반으로 두고 찾았다 → 못 찾았으면 슬로모션일 수 있다고 덧붙인다
//  · 슬로 영상은 손이 느려 보여 탈락한다(deGrom 2.5배 · Bauer 약 8배 슬로 투구, 2026-12-02)
export function renderMoments(found, slowTip = false) {
  if (!found.length) { setStatus(NOT_FOUND + (slowTip ? SLOW_TIP : '')); return; }
  el.momentText.textContent = '찾은 순간을 누르면 그 앞뒤로 구간을 잡아요. 다른 선수를 보려면 「선수 고르기」 뒤 다시 찾아 주세요.';
  el.momentList.replaceChildren(...found.map((f, k) => momentButton(f, `${k + 1}. ${sec(f.at)}`)));
  // 여러 사람이 나오는 영상(중계 등)은 엔진이 그때그때 다른 사람을 잡아 순간을 놓치기 쉽다 → 선수를 고르고 다시 찾게 안내한다
  const tip = state.region ? '' : ' 여러 사람이 나오는 영상이면 「선수 고르기」로 선수를 감싼 뒤 다시 찾으면 더 정확해요.';
  setStatus(`스윙 · 투구로 보이는 순간 ${found.length}곳을 찾았어요. ${NEXT_TEXT}${tip}`);
  useMoment(found[0], el.momentList.firstChild);
}

const NEXT_TEXT = '하나만 보려면 눌러서 「분석 시작」을, 모두 보려면 「한꺼번에 분석」을 눌러 주세요.';
const NOT_FOUND = '사람이 빠르게 움직인 순간을 찾지 못했어요. 선수가 작거나 가려졌으면 「선수 고르기」로 감싼 뒤 다시 찾거나, 직접 구간을 잡아 주세요.';
const BOX_NOT_FOUND = '네모 안에서 스윙 · 투구를 찾지 못했어요. 「선수 다시 고르기」로 선수가 서는 자리를 넉넉히 감싼 뒤 다시 찾거나, 직접 구간을 잡아 주세요.';
const SLOW_TIP = ' 슬로모션 영상이면 「촬영 속도」에서 몇 배 느린지 고른 뒤 「스윙 · 투구 찾기」를 다시 눌러 주세요.';

// 찾은 순간 하나를 분석 구간으로 쓴다
export function useMoment(f, button) {
  if (button !== el.momentList.querySelector('.mo-pick') || state.range.start !== f.range.start) track('motion_moment_pick');
  for (const b of el.momentList.querySelectorAll('.mo-pick')) b.setAttribute('aria-pressed', String(b === button));
  setRange(f.range);
  el.video.currentTime = f.at;
}

// ── 선수 상자를 그렸을 때: 영상 전체를 0.1초마다 자세로 읽어 판정 ──
//  · 규칙과 채점 결과는 find-rules.js
//  · 움직임 후보 방식보다 놓침 · 가짜가 훨씬 적다(영상 11개 · 정답 181: 놓침 0, 2026-12-05)
//    대신 영상 전체의 자세를 읽어 느리다. 촬영 속도가 일반일 때만(연구는 실제 속도 영상으로만 했다)
const R = FIND_RULES;
const SWEEP_TO = 0.85, NEAR_TO = 0.95, FILL_TO = 0.99;   // 진행 막대: 훑기 · 다시 읽기 · 빈 곳 채우기
const FAIL_TEXT = '스윙 · 투구 순간을 찾지 못했어요. 「여기부터」 · 「여기까지」로 직접 구간을 잡아 주세요.';

async function findInBox() {
  const url = state.url, region = state.region, { model } = options();
  const duration = el.video.duration;   // 화면 녹화(webm)는 숨긴 영상의 길이가 Infinity 다 — 화면 영상은 page-input.js 가 고쳐 둔다
  el.momentList.replaceChildren();
  setBusy(true);
  let video = null;
  try {
    setStatus('고른 선수를 0.1초마다 보며 스윙 · 투구를 찾는 중… (처음이면 분석 엔진을 내려받아요)');
    const landmarker = await loadLandmarker(model);
    video = await openProbe(url);
    const blob = state.file && state.file.blob;
    const found = await scanBox(video, landmarker, { url, region, blob, duration });
    if (!found || url !== state.url) return;
    renderBoxMoments(found, duration);
    track('motion_find', { found: found.sure.length, cand: found.cand.length, picked: true, box: true });
  } catch (err) {
    console.warn('[motion] 상자 안 선수로 스윙 · 투구 순간을 찾지 못함', err);
    setStatus(err instanceof StallError ? err.message : FAIL_TEXT, true);
  } finally {
    if (video) { video.removeAttribute('src'); video.load(); }
    endFind();
  }
}

// 화면의 영상은 건드리지 않게 숨긴 영상 요소를 따로 연다
async function openProbe(url) {
  const v = Object.assign(document.createElement('video'), { muted: true, playsInline: true, preload: 'auto', src: url });
  await new Promise((resolve, reject) => {
    v.addEventListener('loadeddata', resolve, { once: true });
    v.addEventListener('error', reject, { once: true });
  });
  return v;
}

// 1) 상자만 0.1초마다 2) 아깝게 못 넘은 곳만 0.04초로 다시 3) 상자가 빈 같은 장면만 화면 전체로
//  → { sure, cand, unread(못 읽은 초) } · 멈추면 null
async function scanBox(video, landmarker, { url, region, blob, duration }) {
  const A = video.videoWidth / video.videoHeight, ref = regionScene(), scenes = [];
  const reader = { video, landmarker, blob, shouldStop: () => state.stopping || url !== state.url };
  const tapScene = (t, img) => { if (ref && onSceneTick(t)) scenes.push({ t, hist: sceneOf(img) }); };
  const swept = await readPoses(reader, chunksOf(duration), { step: R.step, box: region, bar: [0, SWEEP_TO], tap: tapScene });
  if (!swept) return null;
  let picked = pickInBox(swept, region);
  const near = nearWindows(picked, A);
  if (near.length) {
    setStatus('아슬아슬한 곳을 더 촘촘히 보는 중…');
    const opts = { step: R.near.step, box: region, bar: [SWEEP_TO, NEAR_TO], warm: R.warm };
    const dense = await readPoses(reader, near.map(onGrid), opts);
    if (!dense) return null;
    picked = spliceDense(picked, pickInBox(dense, region), near);
  }
  const sceneAt = sceneTrack(scenes, ref);
  const empty = ref ? windowsOf(emptyTimes(picked, sceneAt)) : [];
  if (empty.length) {
    setStatus('선수가 상자 밖에 선 장면을 화면 전체에서 찾는 중…');
    const full = await readPoses(reader, empty, { step: R.step, box: null, bar: [NEAR_TO, FILL_TO], warm: R.warm });
    if (!full) return null;
    picked = fillEmpty(picked, full);
  }
  el.progress.value = 1;
  return { ...judge(picked, A, sceneAt), unread: unreadOf(swept, duration) };
}

// windows 를 step 초마다 사람 R.poses 명까지 읽는다 → [{ t, people: [13관절] }] · 멈추면 null
//  · 진행 막대는 bar[0] → bar[1] 을 장면마다 채운다
//  · t 는 1ms 로 맞춘다(연구 도구가 그렇게 저장했다 — 0.5초 · 2초 같은 경계에서 판정이 갈리지 않게)
//  · warm 초 앞에서부터 읽고 그 장면은 버린다(R.warm)
//  · 장면마다 쓸 관절만 남긴다(33개 관절을 다 들고 있으면 한 시간 영상에서 수백 MB)
async function readPoses({ video, landmarker, blob, shouldStop }, wanted, { step, box, bar, tap = null, warm = 0 }) {
  const windows = wanted.map((w) => ({ from: Math.max(0, +(w.from - warm).toFixed(3)), to: w.to }));
  const total = windows.reduce((n, w) => n + Math.floor((w.to - w.from) / step + 1e-6) + 1, 0);
  let done = 0;
  const onFrame = () => { done++; el.progress.value = bar[0] + (bar[1] - bar[0]) * Math.min(1, done / total); };
  const keep = (f) => ({ t: f.t, people: f.people.map(compact) });
  const opts = { region: box, blob, step, poses: R.poses, tap, keep, onFrame, shouldStop };
  const read = await probeWindows(video, landmarker, windows, opts);
  if (!read) return null;
  const kept = read.flatMap((frames, k) => frames.filter((f) => f.t >= wanted[k].from - 1e-6));
  return kept.map((f) => ({ ...f, t: +f.t.toFixed(3) }));
}

// 장면 같음은 R.sceneEvery 초마다만 잰다(연구 도구 scentrack.py 와 같은 간격)
const onSceneTick = (t) => Math.abs(t - Math.round(t / R.sceneEvery) * R.sceneEvery) < R.step / 2 - 1e-6;
// 영상 전체를 R.chunk 초 조각으로(조각마다 끝 장면은 다음 조각 첫 장면)
function chunksOf(duration) {
  const out = [];
  for (let from = 0; from < duration - 1e-6; from += R.chunk) {
    out.push({ from, to: Math.min(duration, from + R.chunk) - R.step / 2 });
  }
  return out;
}
// 0.04초 칸에 맞춰 읽는다(연구 도구는 영상 처음부터 0.04초마다 읽은 판에서 잘라 왔다)
const onGrid = (w) => ({ from: Math.ceil(w.from / R.near.step - 1e-6) * R.near.step, to: w.to });

// ── 확실 · 후보 두 줄. 후보는 ✕ 로 지울 수 있다 ──
const momentOf = new WeakMap();   // 버튼 → 찾은 순간

// 지금 목록에 남은 순간들(한꺼번에 분석 page-batch.js) [{ at, range, sure(확실 · 후보로 나눈 찾기에서만) }] — 시간 차례
export function foundMoments() {
  return [...el.momentList.querySelectorAll('.mo-pick')].map((b) => momentOf.get(b)).sort((a, b) => a.at - b.at);
}

function renderBoxMoments({ sure, cand, unread }, duration) {
  const hole = unread ? ` 기기가 바빠 영상 ${Math.round(unread)}초를 못 읽었어요. 다른 앱을 닫고 다시 찾아 주세요.` : '';
  if (!sure.length && !cand.length) { setStatus(unread ? hole.trim() : BOX_NOT_FOUND + SLOW_TIP, Boolean(unread)); return; }
  const shot = { shotFrom: 0, shotTo: duration };
  const asFound = (m, isSure) => ({ at: m.at, range: rangeAround(shot, m.at, 1, MAX_RANGE_S), sure: isSure });
  const sureRow = sure.map((m, k) => momentButton(asFound(m, true), `${k + 1}. ${sec(m.at)}`));
  const candLabel = node('span', 'mo-tier', '');
  const candCount = () => {
    const n = el.momentList.querySelectorAll('.mo-cand').length;
    candLabel.textContent = n ? `후보 ${n}곳 — 스윙 · 투구가 아니면 ✕ 로 지우세요` : '';
  };
  const candRow = cand.map((m) => candChip(asFound(m, false), candCount));
  el.momentList.replaceChildren(node('span', 'mo-tier', `확실 ${sure.length}곳`), ...sureRow, candLabel, ...candRow);
  candCount();
  el.momentText.textContent = '찾은 순간을 누르면 그 앞뒤로 구간을 잡아요. 「후보」는 맞는지 한 번 보고 아니면 지워 주세요.';
  setStatus(`스윙 · 투구 확실 ${sure.length}곳 · 후보 ${cand.length}곳을 찾았어요. `
    + NEXT_TEXT + hole);
  const first = el.momentList.querySelector('.mo-pick');
  useMoment(momentOf.get(first), first);
}

function momentButton(f, text) {
  const b = node('button', 'mo-btn mo-pick', text);
  b.type = 'button'; b.setAttribute('aria-pressed', 'false');
  b.setAttribute('aria-label', `${sec(f.at)} 순간을 분석 구간으로`);
  b.addEventListener('click', () => useMoment(f, b));
  momentOf.set(b, f);
  return b;
}

// 지우면 다음 순간으로 손을 옮기고, 고른 순간을 지웠으면 다음 순간을 고른다
function candChip(f, onRemove) {
  const chip = node('span', 'mo-cand', ''), pick = momentButton(f, `후보 ${sec(f.at)}`);
  const x = node('button', 'mo-btn mo-x', '✕');
  x.type = 'button'; x.setAttribute('aria-label', `${sec(f.at)} 후보 지우기`);
  x.addEventListener('click', () => {
    const picked = pick.getAttribute('aria-pressed') === 'true';
    const after = chip.nextElementSibling && chip.nextElementSibling.querySelector('.mo-pick');
    chip.remove(); onRemove();
    const next = after || el.momentList.querySelector('.mo-pick');
    if (!next) { noneLeft(); return; }
    if (picked) useMoment(momentOf.get(next), next);
    next.focus();
  });
  chip.append(pick, x);
  return chip;
}
// 마지막 후보까지 지웠다(확실도 없음)
function noneLeft() {
  el.momentList.replaceChildren();
  el.momentText.textContent = '남은 순간이 없어요.';
  setStatus('후보를 모두 지웠어요. 「여기부터」 · 「여기까지」로 직접 구간을 잡아 주세요.');
  el.find.focus();
}
