// 동작 분석 화면 — 저장 · 불러오기 · 기록 목록 · 비교 · 나란히 보기 · 내 기록 추이 · 이미지 저장
//  · app.js 에서 나눈 파일이다. 같은 모듈은 언제나 같은 ?v= 로 불러야 한 벌만 생긴다(상태가 둘로 갈리지 않게)
import { roundFraming } from './framing.js?v=27';
import { track } from './usage.js?v=1';
import { analyzeMotion, ANALYSIS_V, oldCalc } from './analyze.js?v=56';
import { roundSpread, estimateSpread, sightGap, sightGapQuality, spreadQuality } from './spread.js?v=53';
import { drawOverlay } from './overlay.js?v=25';
import { eventName, formatValue, entryLine, entrySequenceText, sequenceOf, summarize, QUALITY_TEXT } from './metrics.js?v=35';
import { loadLog, addEntry, removeEntry, updateEntry } from './store.js?v=4';
import { syncSaved, syncRemoved, clipFor, videoFor, syncAttached, syncUpdated } from './page-sync.js?v=62';
import { shiftRange } from './cut.js?v=2';
import { clipRange, meanRate } from './timeaxis.js?v=1';
import { dropSame, repeatBySamePose } from './doubles.js?v=3';
import { setSlow } from './slow.js?v=1';
import { packFrames, unpackFrames, orphanKeys, compareRows, COPY_MAX } from './library.js?v=34';
import { slowOf } from './scan.js?v=36';
import { putClip, deleteClip, clipIds, putVideo, deleteVideo, videoSigs, freeBytes } from './db.js?v=1';
import { createDuel } from './duel.js?v=27';
import { TREND_METRICS, trendGroups, trendPoints, trendSummary, drawTrend, filledMetric } from './trend.js?v=22';
import { SPOT, SPOT_HELP, spotPoints, spotSummary, drawSpot } from './spot.js?v=21';
import { renderGames } from './page-games.js?v=51';
import { renderGroups } from './page-group.js?v=48';
import { openFolder, reveal } from './folders.js?v=1';
import { readPlayers, rootOf } from './players.js?v=1';
import {
  EXPORT_MAX_WIDTH, ROLE_TEXT, GROUPS, sideText, $, el, mirror, state, node, options, setStatus,
  fileRef, useVideo, dropVideo, setRange,
} from './page.js?v=57';
import { fitCanvas, overlayScene, setClip, setRegion, clearStill } from './page-core.js?v=59';
import { compute, clearResult, markHandPicked, markModePicked } from './page-analyze.js?v=95';
import { capQuality } from './readlimit.js?v=1';

// ── 저장 · 이미지 ───────────────────────────────────────────
export const MB = (bytes) => Math.max(1, Math.round(bytes / 1e6));

// 지금 영상을 IndexedDB 에 둔다(같은 영상은 한 번만) → { ref(기록에 남길 { sig, name, size }) | null, why(못 넣은 이유) }
export async function saveVideo() {
  const f = state.file;
  if (!f) return { ref: null, why: '영상 파일을 찾지 못했어요.' };
  const ref = { sig: f.sig, name: f.name, size: f.size };
  try {
    if ((await videoSigs()).includes(f.sig)) return { ref };
    const free = await freeBytes();
    if (free !== null && free < f.size * 1.2) return { ref: null, why: `기기 저장 공간이 모자라 영상(${MB(f.size)}MB)은 넣지 못했어요.` };
    if (f.ready) await f.ready;   // 고른 직후 만든 메모리 사본으로 넣는다(page.js fileRef)
    await putVideo({ ...ref, blob: f.blob });
    return { ref };
  } catch (e) {
    console.warn('[motion] 영상을 저장하지 못했어요', e);
    const big = f.size > COPY_MAX ? ` 영상이 커서(${MB(f.size)}MB) 사본을 만들지 않았어요. ${MB(COPY_MAX)}MB 보다 작은 영상을 골라 주세요.` : '';
    return { ref: null, why: `영상은 저장하지 못했어요(${(e && e.name) || '알 수 없는 오류'}).${big}` };
  }
}

// 다시 보기용 데이터(프레임 좌표 + 영상)를 IndexedDB 에 둔다 → { patch(기록에 덧붙일 값), text(알림) }
export async function saveHeavy(id, r, c) {
  try {
    // times = 프레임마다의 실제 시각. 이것을 빼면 다시 계산할 때 고른 간격으로 계산되어 숫자가 달라진다(ANALYSIS_V 3)
    await putClip({ id, hz: c.hz, start: c.start, times: c.times, aspect: c.aspect, slow: options().slow, eventIndex: r.events.auto ? null : r.events.main, ...packFrames(c.frames) });
  } catch (e) {
    console.warn('[motion] 다시 보기 데이터를 저장하지 못했어요', e);
    return { patch: {}, text: '숫자는 저장했지만 다시 보기용 데이터는 저장하지 못했어요. 브라우저 저장 공간을 확인해 주세요.' };
  }
  const video = await saveVideo();
  const text = video.ref ? `저장했어요. 영상(${MB(video.ref.size)}MB)도 이 기기에 함께 넣어 「불러오기」로 다시 볼 수 있어요.`
    : `저장했어요. ${video.why} 불러올 때 같은 영상을 다시 고르면 영상도 보여요.`;
  return { patch: { hasData: true, video: video.ref }, text };
}

// 기록 목록에 없는 분석 데이터 · 영상을 IndexedDB 에서 지운다
export async function pruneLibrary() {
  try {
    const drop = orphanKeys(loadLog(), await clipIds(), await videoSigs());
    await Promise.all([...drop.clips.map(deleteClip), ...drop.videos.map(deleteVideo)]);
  } catch (e) {
    console.warn('[motion] 저장 데이터를 정리하지 못했어요', e);
  }
}

export async function save() {
  const r = state.result, c = state.clip;
  if (!r || !c) return;
  const entry = { id: Date.now(), at: new Date().toISOString(), name: el.player.value.trim(), mode: r.mode, hand: r.hand, fps: round2(r.fps), calc: ANALYSIS_V, quality: r.quality.level, ...(c.limited && { limited: true }), ...(c.rescued && { rescued: true }), ...(r.quality.splitAt && { seen: c.seen }),   // limited = 다시 읽기 상한에 걸린 분석 — 다시 열어 계산해도 「높음」이 안 되게 · seen = 읽을 때마다 다르게 잡힌 순간들(page-analyze.js noteMoments)
    ...sequenceOf(r), metrics: summarize(r), spread: roundSpread(state.spread), framing: roundFraming(state.framing), range: clipRange(c), hasData: false, video: null };
  if (!addEntry(entry)) { el.saveMsg.textContent = '저장하지 못했어요. 브라우저 저장 공간을 확인해 주세요.'; return; }
  track('motion_save', { mode: entry.mode, quality: entry.quality });
  el.save.disabled = true;
  el.saveMsg.textContent = '다시 보기용 데이터를 저장하는 중…';
  const heavy = await saveHeavy(entry.id, r, c);
  updateEntry(entry.id, heavy.patch);
  el.saveMsg.textContent = heavy.text;
  await pruneLibrary();
  renderLog();
  syncSaved(entry.id);   // 로그인했으면 다른 기기로도(page-sync.js)
}

export async function removeLogEntry(e) {
  if (!window.confirm('이 기록을 지울까요? 함께 저장한 다시 보기 데이터도 지워져요.')) return;
  removeEntry(e.id);
  state.compare = state.compare.filter((id) => id !== e.id);
  renderLog();
  await pruneLibrary();
  syncRemoved(e.id, e.cloudVideo);
}

// 저장한 기록을 다시 연다: 프레임 좌표로 지표 · 그래프 · 3D 를 되살리고, 영상이 있으면 영상도 올린다
export async function loadEntry(e) {
  if (state.busy) return;
  track('motion_load');
  let clip, video = null;
  try {
    clip = await clipFor(e);   // 다른 기기에서 온 기록이면 서버에서 받아 온다
    if (clip) video = await videoFor(e, () => { el.logMsg.textContent = '다른 기기에서 보낸 영상을 받는 중…'; });
  } catch (err) {
    console.warn('[motion] 저장한 데이터를 읽지 못했어요', err);
    el.logMsg.textContent = '저장한 데이터를 읽지 못했어요.';
    return;
  }
  if (!clip) { el.logMsg.textContent = '이 기록은 숫자만 저장돼 있어 다시 볼 수 없어요.'; return; }
  el.logMsg.textContent = '';
  reveal(el.stageCard);   // 「기록」 칸에 있다 — 여는 동안의 알림(상태 줄)이 보이게 「분석」 칸부터 연다
  el.video.pause();
  clearResult();
  el.momentList.replaceChildren();
  setRegion(null);   // 앞 영상에서 그린 선수 네모 · 찾은 순간은 이 기록의 영상과 맞지 않는다
  el.setup.elements.mode.value = e.mode; el.setup.elements.hand.value = e.hand; markHandPicked(); markModePicked(); setSlow(el.setup.elements.slow, slowOf(clip.slow));
  const frames = unpackFrames(clip), offset = video ? video.offset : 0;   // 다른 기기에서 받은 영상은 분석 구간만 담겨 있어 시간을 그만큼 당긴다
  setClip({ frames, start: clip.start - offset, times: shiftTimes(clip.times, offset), hz: clip.hz, aspect: clip.aspect, missing: frames.filter((f) => !f.world).length, limited: Boolean(e.limited), rescued: Boolean(e.rescued),
    seen: (e.seen || []).map((s) => ({ ...s, t: s.t - offset })) });
  state.restore = { range: shiftRange(e.range, offset), eventIndex: clip.eventIndex, name: e.name };
  state.loadedId = e.id; state.attaching = null;   // 「영상 다시 고르기」로 붙인 영상을 이 기록에 저장할 때 쓴다
  el.player.value = e.name || '';
  if (video) { useVideo({ blob: video.blob, name: video.name, size: video.size, sig: video.sig }); return; }
  dropVideo();
  el.stage.style.setProperty('--ar', String(clip.aspect));
  el.stageCard.hidden = false;
  finishLoad();
}

// 영상 없이 불러온 기록(다른 기기에서 영상 없이 넘어왔거나, 이 기기에 영상을 넣지 못한 기록)일 때 화면 위에 띄우는 말
export const NO_VIDEO_TEXT = '영상 없이 넘어온 기록이라 뼈대만 보여요 · 아래 안내를 봐 주세요';
export const NO_VIDEO_HELP = '영상은 그 기록을 저장한 기기 · 브라우저 안에만 있어요(같은 컴퓨터라도 크롬 · 엣지 · 웨일은 저장소가 따로예요 · 바탕화면 바로가기는 기본 브라우저로 열려요). 그 브라우저에서 동작 분석을 열고 「이 기기 영상 … 다른 기기로 보내기」를 누른 뒤 여기서 새로고침하면 영상도 보여요. 영상 파일이 이 컴퓨터에 있으면 「영상 다시 고르기」로 붙여도 되고, 붙인 영상은 이 기록에 저장돼요.';

// 새 영상을 골라 불러오던 기록을 그만둔다
export function clearRestore() {
  state.restore = null;
}

// 불러온 기록을 화면에 올린다(영상이 준비됐거나, 영상 없이 볼 때)
export function finishLoad() {
  const { range, eventIndex, name } = state.restore, v = el.video, hasVideo = !!v.videoWidth;
  state.restore = null;
  setRange(range);
  fitCanvas();
  compute(eventIndex);
  el.attachWrap.hidden = hasVideo;
  el.noVideo.hidden = hasVideo;
  el.noVideo.textContent = hasVideo ? '' : NO_VIDEO_TEXT;
  const who = name ? `「${name}」 ` : '';
  if (!hasVideo) setStatus(`${who}기록을 불러왔어요. 영상이 없어 뼈대만 보여요. ${NO_VIDEO_HELP}`);
  else if (v.duration + 0.05 < range.end) setStatus('고른 영상이 저장할 때의 구간보다 짧아요. 다른 영상일 수 있어요.', true);
  else setStatus(`${who}기록을 불러왔어요. 영상과 분석을 함께 볼 수 있어요.`);
  reveal(el.stageCard);
  const attaching = state.attaching;
  state.attaching = null;
  if (attaching && hasVideo && v.duration + 0.05 >= range.end) keepAttached(attaching);
}

// 「영상 다시 고르기」로 붙인 영상을 그 기록에 저장한다 — 전에는 그때만 보이고 다음에 불러오면 다시 사라졌다
//  · 로그인했고 「영상도 다른 기기로 보내기」가 켜져 있으면 다른 기기로도 보낸다(page-sync.js)
async function keepAttached(id) {
  setStatus('붙인 영상을 이 기록에 저장하는 중…');
  const saved = await saveVideo();
  if (!saved.ref) { setStatus(`${saved.why} 지금만 영상과 함께 보여요.`, true); return; }
  updateEntry(id, { video: saved.ref });
  renderLog();
  setStatus('영상을 이 기록에 저장했어요. 다음에 불러올 때도 영상이 함께 나와요.');
  const sent = await syncAttached(id);
  if (sent) setStatus(`영상을 이 기록에 저장했어요. 다음에 불러올 때도 영상이 함께 나와요. ${sent}`);
}

// 영상 없이 불러온 기록에 영상을 다시 붙인다
export function attachVideo(file) {
  const r = state.result;
  if (!file || !r || !state.clip) return;
  state.restore = { range: { ...state.range }, eventIndex: r.events.auto ? null : r.events.main, name: el.player.value.trim() };
  state.attaching = state.loadedId || null;
  clearStill();
  useVideo(fileRef(file));
}

export const whenText = (e) => new Date(e.at).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' });
export const titleOf = (e) => `[${ROLE_TEXT[e.mode]}] ${e.name ? e.name + ' · ' : ''}${sideText(e.mode, e.hand)} · ${whenText(e)}`;

// 비교할 기록을 고르거나 뺀다(두 개까지 — 세 번째를 고르면 가장 먼저 고른 것이 빠진다)
export function toggleCompare(id, on) {
  const list = loadLog(), mode = (list.find((e) => e.id === id) || {}).mode;
  const same = state.compare.filter((x) => x !== id && (list.find((e) => e.id === x) || {}).mode === mode);
  const mixed = on && same.length < state.compare.filter((x) => x !== id).length;
  state.compare = on ? same.concat(id).slice(-2) : state.compare.filter((x) => x !== id);
  const both = on && state.compare.length === 2;
  if (both) track('motion_compare');
  el.logMsg.textContent = mixed ? '타자는 타자끼리, 투수는 투수끼리 비교해요. 앞서 고른 다른 종류의 기록은 해제했어요.' : on && !both ? '하나 더 고르면 「비교」 칸에서 나란히 보여 드려요.' : '';
  renderLog();
  if (both) { openFolder('foldDuel'); reveal($('compareCard')); }
}

export function logItem(e) {
  const li = node('li'), main = node('div', 'mo-log-main'), acts = node('div', 'mo-log-acts');
  main.append(node('b', '', titleOf(e)),
    node('span', '', entryLine(e)),
    node('span', '', e.hasData ? (e.video ? `다시 보기 가능 · 영상 포함(${MB(e.video.size)}MB)` : e.cloudVideo ? '다시 보기 가능 · 영상은 불러올 때 받아요' : '다시 보기 가능 · 영상 없음') : '숫자만 저장됨'));
  const pick = node('label', 'mo-check'), box = node('input');
  box.type = 'checkbox'; box.checked = state.compare.includes(e.id);
  box.addEventListener('change', () => toggleCompare(e.id, box.checked));
  pick.append(box, node('span', '', '비교'));
  acts.append(pick);
  if (e.hasData) { const load = node('button', 'mo-btn', '불러오기'); load.type = 'button'; load.addEventListener('click', () => loadEntry(e)); acts.append(load); }
  const del = node('button', 'mo-btn', '지우기');
  del.type = 'button';
  del.setAttribute('aria-label', `${titleOf(e)} 기록 지우기`);
  del.addEventListener('click', () => removeLogEntry(e));
  acts.append(del);
  li.append(main, acts);
  return li;
}

export function compareCell(text, cls) { return node('td', cls || '', text); }

// 고른 두 기록의 지표를 나란히 보여 준다. A = 먼저 고른 기록, B = 나중에 고른 기록, 차이 = B − A
export function renderCompare(list) {
  const picked = state.compare.map((id) => list.find((e) => e.id === id)).filter(Boolean);
  el.compareBox.hidden = picked.length < 2;
  if (picked.length < 2) { state.duelToken++; stopDuel(); return; }
  const [a, b] = picked, table = node('table'), head = node('tr'), body = node('tbody');
  for (const [text, cls] of [['지표', ''], [`A · ${titleOf(a)}`, 'mo-cmp-a'], [`B · ${titleOf(b)}`, 'mo-cmp-b'], ['차이 (B − A)', '']]) { const th = node('th', cls, text); th.scope = 'col'; head.append(th); }
  for (const row of compareRows(a, b)) {
    const tr = node('tr'), th = node('th', '', `${row.label} (${row.unit})`);
    th.scope = 'row';
    tr.append(th, compareCell(formatValue(row.a)), compareCell(formatValue(row.b)), compareCell(row.diff === null ? '–' : `${row.diff > 0 ? '+' : ''}${Math.round(row.diff)}`));
    body.append(tr);
  }
  const extra = [['회전 순서', entrySequenceText(a), entrySequenceText(b)], ['신뢰도', QUALITY_TEXT[a.quality] || '–', QUALITY_TEXT[b.quality] || '–']];
  for (const [label, va, vb] of extra) { const tr = node('tr'), th = node('th', '', label); th.scope = 'row'; tr.append(th, compareCell(va), compareCell(vb), compareCell('')); body.append(tr); }
  const thead = node('thead'); thead.append(head); table.append(thead, body);
  const old = [a, b].some(oldCalc) ? ' 계산 방식이 바뀌기 전 숫자인 기록이 있어, 차이를 그대로 믿기 어려워요.' : '';
  el.compare.replaceChildren(table, node('p', 'mo-hint', `신뢰도가 낮은 기록의 값은 참고만 해 주세요. 촬영 위치가 다르면 값도 달라져요.${old}`));
  renderDuel(a, b);
}

export function stopDuel() {
  if (state.duel) { state.duel.destroy(); state.duel = null; }
  for (const v of el.duelVideos.querySelectorAll('video')) { URL.revokeObjectURL(v.src); v.remove(); }
  el.duelPlay.textContent = '▶ 나란히 재생';
}

// 저장한 영상을 비교용 영상 요소로 올린다(화면에는 보이지 않는다 — 「영상 + 선」 캔버스가 이 영상을 그린다). 영상이 없거나 못 열면 null
export function duelVideo(blob) {
  if (!blob) return Promise.resolve(null);
  return new Promise((resolve) => {
    const v = Object.assign(document.createElement('video'), { muted: true, playsInline: true, preload: 'auto' });
    v.addEventListener('loadeddata', () => resolve(v), { once: true });
    v.addEventListener('error', () => { console.warn('[motion] 비교할 영상을 열지 못했어요'); URL.revokeObjectURL(v.src); v.remove(); resolve(null); }, { once: true });
    el.duelVideos.append(v);
    v.src = URL.createObjectURL(blob);
  });
}

// 저장한 다시 보기 데이터 → 분석에 넣을 값(저장할 때와 같은 조건)
// 저장한 클립 → analyzeMotion 입력. 슬로모션 영상은 실제 시간이 배속만큼 짧다 — fps 는 곱하고 시각은 나눈다(page-analyze.js inputOf 와 같은 규칙)
const clipInput = (e, clip) => ({ frames: unpackFrames(clip), mode: e.mode, hand: e.hand, fps: clip.hz * clip.slow,
  times: clip.times ? clip.times.map((t) => t / clip.slow) : null, aspect: clip.aspect, eventIndex: clip.eventIndex });

const round2 = (v) => (typeof v === 'number' ? Math.round(v * 100) / 100 : v);

// 다시 계산할 때 쓸 입력: 프레임마다의 시각이 없는(이 기능 전에 저장한) 기록은 좌표로 같은 그림을 가려 뺀다
//  · 안 빼면 「60fps」로 늘린 30fps 영상에서 저장된 숫자(골반 1621°/s 등)가 그대로 다시 나오고,
//    calc 만 지금 규칙으로 올라 바르게 읽은 기록(540°/s)과 나란히 견줘진다
//  · 좌표가 한 자리도 다르지 않은 칸 = 같은 그림을 두 번 읽은 칸(doubles.js repeatBySamePose)
//  · 사용자가 직접 정한 임팩트 · 릴리스 칸 번호(eventIndex)도 남긴 칸 쪽으로 옮긴다 — 뺀 칸은 앞 칸과 같은 그림이다
const keptAt = (keep, i) => { let j = 0; while (j + 1 < keep.length && keep[j + 1] <= i) j++; return j; };

function recalcInput(e, clip) {
  const input = clipInput(e, clip);
  if (input.times) return input;
  const repeat = repeatBySamePose(input.frames);
  if (!repeat) return input;
  const grid = input.frames.map((_, i) => i / input.fps);
  const one = dropSame(input.frames, grid, repeat);
  return { ...input, frames: one.frames, times: one.times, fps: meanRate(one.times, input.fps),
    eventIndex: input.eventIndex === null || input.eventIndex === undefined ? null : keptAt(one.keep, input.eventIndex) };
}
// 저장한 클립의 시각을 영상 시작 기준으로 옮긴다(잘라 저장한 영상은 앞이 offset 만큼 잘려 있다)
const shiftTimes = (times, offset) => (Array.isArray(times) ? times.map((t) => t - offset) : null);

// 계산 규칙이 바뀌기 전에 저장한 기록 → 지금 규칙으로 다시 계산한 칸들 | null(이 기기에 다시 보기 데이터가 없거나 분석이 안 됨)
//  · 다른 기기에서 온 기록은 서버에서 데이터를 받아 이 기기에 둔다(clipFor). 다시 계산하면 calc 가 올라 다시 받지 않는다
//    (분석이 안 되는 기록은 열 때마다 이 기기 데이터로 다시 해 본다 — 계산만, 받지는 않는다)
//  · ponytail: 예전 기록이 많으면 처음 한 번 그만큼 받는다(기록당 수백 KB) — 문제가 되면 서버에 이미 다시 계산한 숫자를 먼저 받아 쓴다
async function recalcPatch(e) {
  const clip = e.hasData ? await clipFor(e) : null;
  if (!clip) return null;
  const input = recalcInput(e, clip), r = analyzeMotion(input);
  if (!r.ok) return null;
  const raw = estimateSpread(input, r), spread = roundSpread(raw);
  // 읽을 때마다 순간이 달랐던 기록(seen) · 버린 확대 읽기를 살린 기록(rescued)은 다시 계산해도 「낮음」이다
  // 순간을 앱이 골랐으면 선수가 안 보인 빈칸도 본다(page-analyze.js evaluate 와 같게 — input 의 시각은 이미 실제 시간이다)
  // fps 도 고친다 — 겹친 칸을 빼면 실제 초당 장 수가 달라지고(60 → 30), 목록 · 비교 표의 순서 판정이 이 값을 쓴다(metrics.js entrySequenceText)
  const quality = capQuality(spreadQuality(r, raw), e.limited), gap = sightGap({ frames: input.frames, times: input.times, start: 0, hz: input.fps }, r.events.main);
  const { level } = r.events.auto ? sightGapQuality(quality, gap, e.mode) : quality;
  return { calc: ANALYSIS_V, fps: round2(r.fps), quality: e.seen || e.rescued ? 'low' : level, ...sequenceOf(r), metrics: summarize(r), spread };
}

// 페이지를 열 때: 예전 규칙으로 계산한 기록을 다시 계산해 고쳐 두고, 로그인했으면 서버에도 고친다
//  · 다시 보기 데이터가 없는 기록(숫자만 저장)은 그대로 두고, 추이 그래프에서 옅게 · 요약에서 빼서 보인다(trend.js)
export async function refreshOldEntries() {
  let changed = false;
  for (const e of loadLog().filter(oldCalc)) {
    const patch = await recalcPatch(e).catch((err) => { console.warn('[motion] 예전 기록을 다시 계산하지 못했어요', err); return null; });
    if (!patch || !updateEntry(e.id, patch)) continue;
    changed = true;
    await syncUpdated(e.id, patch);
    await new Promise((r) => setTimeout(r));   // 기록 하나마다 화면이 멈추지 않게 한 번 쉰다
  }
  if (changed) renderLog();
}

// 기록 하나를 나란히 보기용으로 되살린다 → duel.js 의 side · 다시 보기 데이터가 없으면 null
export async function duelSide(e) {
  const clip = e.hasData ? await clipFor(e) : null;
  if (!clip) return null;
  const input = clipInput(e, clip), frames = input.frames;
  const r = analyzeMotion(input);
  if (!r.ok) return null;
  const stored = await videoFor(e);
  const offset = stored ? stored.offset : 0;
  return { frames, main: r.events.main, fps: r.fps, hz: clip.hz, start: clip.start - offset, times: shiftTimes(clip.times, offset), slow: clip.slow, hand: e.hand, video: await duelVideo(stored && stored.blob) };
}

// 다시 보기 데이터가 없는 기록이 있으면 무엇이 없고 어떻게 하면 되는지 알린다
export function duelWarning(entries, sides) {
  const missing = entries.map((e, k) => (sides[k] ? null : `${'AB'[k]} 기록(${titleOf(e)})`)).filter(Boolean);
  if (!missing.length) return '';
  const what = missing.length === 2 ? '두 기록 모두' : `${missing[0]}은`;
  return `${what} 숫자만 저장돼 있어 영상과 뼈대를 보여 줄 수 없어요. 다시 보기 기능이 생기기 전에 저장한 기록이에요. 그 선수의 영상을 다시 분석해서 저장하면 여기서 영상으로 비교할 수 있어요.`;
}

// 두 기록을 나란히 올린다: 기록마다 「영상 + 선」과 3D 뼈대. 임팩트 · 릴리스 순간에 맞춰 함께 움직인다
//  · 한쪽에만 다시 보기 데이터가 있어도 그쪽은 보여 주고, 없는 쪽 자리에는 안내를 쓴다
export async function renderDuel(a, b) {
  const token = ++state.duelToken;
  stopDuel();
  let sides = [null, null];
  try { sides = await Promise.all([duelSide(a), duelSide(b)]); } catch (e) { console.warn('[motion] 나란히 보기 데이터를 읽지 못했어요', e); }
  if (token !== state.duelToken) { stopDuel(); return; }   // 읽는 사이 다른 기록을 골랐다
  const any = !!(sides[0] || sides[1]);
  el.duelNone.textContent = duelWarning([a, b], sides);
  el.duelNone.hidden = !el.duelNone.textContent;
  el.duelBox.hidden = !any;
  if (!any) { stopDuel(); return; }
  el.duelNameA.textContent = `A · ${titleOf(a)}`;
  el.duelNameB.textContent = `B · ${titleOf(b)}`;
  const event = eventName(a.mode);
  state.duel = createDuel(sides, [{ mirror: el.duelVideoA, view: el.duelA }, { mirror: el.duelVideoB, view: el.duelB }],
    (t) => { el.duelTime.textContent = `${event} 기준 ${t > 0 ? '+' : ''}${Math.round(t * 1000)}ms`; }, '숫자만 저장된 기록이에요');
  state.duel.setRate(Number(el.duelRate.value));
}

export function toggleDuel() {
  if (state.duel) el.duelPlay.textContent = state.duel.toggle() ? '■ 멈춤' : '▶ 나란히 재생';
}

export function renderLog() {
  const list = loadLog();
  state.compare = state.compare.filter((id) => list.some((e) => e.id === id));
  el.logEmpty.hidden = list.length > 0;
  $('logCount').textContent = list.length || '';   // 「기록 N」 탭
  // 타자 · 투수를 따로 묶어 보여 준다
  const groups = [];
  for (const [mode, label] of GROUPS) {
    const items = list.filter((e) => e.mode === mode);
    if (!items.length) continue;
    const ul = node('ul', 'mo-log');
    ul.append(...items.map(logItem));
    groups.push(node('h3', 'mo-log-group', `${label} · ${items.length}개`), ul);
  }
  el.logList.replaceChildren(...groups);
  renderCompare(list);
  renderTrend(list);
  renderGames(list);
  renderGroups(list);
}

// ── 내 기록 추이 (trend.js) ─────────────────────────────────────
// 저장 이름 → 같은 선수 묶음의 대표 이름(players.js). 다른 이름을 묶은 선수는 한 줄로 그린다
const playerName = () => { const links = readPlayers(); return (name) => rootOf(links, name); };
const groupLabel = (g) => `${g.name}${g.names > 1 ? ` (이름 ${g.names}개 묶음)` : ''} · ${ROLE_TEXT[g.mode]} · ${sideText(g.mode, g.hand)} (${g.count}개)`;

// 고를 수 있는 선수 · 종류 묶음과 지표를 채우고 그래프를 그린다. 고른 것은 다시 그려도 유지한다
export function renderTrend(list) {
  const groups = trendGroups(list, playerName());
  el.trendBox.hidden = !groups.length;
  el.trendEmpty.hidden = !list.length || groups.length > 0;
  if (!groups.length) return;
  // 처음엔 그릴 숫자가 있는 묶음부터(기록이 많은 차례)
  const drawable = groups.find((g) => filledMetric(list, g.key, null, playerName())) || groups[0];
  const keepGroup = groups.some((g) => g.key === el.trendGroup.value) ? el.trendGroup.value : drawable.key;
  const keepMetric = state.trendMetric || el.trendMetric.value || TREND_METRICS[0].key;
  el.trendGroup.replaceChildren(...groups.map((g) => { const o = node('option', '', groupLabel(g)); o.value = g.key; return o; }));
  el.trendMetric.replaceChildren(...TREND_METRICS.map((m) => { const o = node('option', '', m.name); o.value = m.key; return o; }));
  el.trendGroup.value = keepGroup; el.trendMetric.value = keepMetric;
  drawTrendNow(list);
}

// 고른 지표가 이 묶음에 없으면(30fps 기록의 회전 속도 등) 값이 있는 지표로 바꿔 그린다 — 빈 그래프를 기본으로 보이지 않게
//  · 고른 숫자는 state.trendMetric 에 따로 둔다 — 고르는 칸만 바꾸면, 그 숫자가 없는 선수를 보다 돌아왔을 때 처음 고른 숫자를 잃는다
export function pickTrendMetric(key) {
  state.trendMetric = key;
  drawTrendNow();
}
export function drawTrendNow(list = loadLog()) {
  const asked = state.trendMetric || el.trendMetric.value;
  const metric = filledMetric(list, el.trendGroup.value, asked, playerName());
  if (!metric) { el.trendChart.replaceChildren(); el.trendText.textContent = '이 선수 기록에는 추이로 그릴 숫자가 없어요.'; drawSpotNow(list); return; }
  const points = trendPoints(list, el.trendGroup.value, metric.key, playerName(), oldCalc);
  el.trendMetric.value = metric.key;
  el.trendChart.replaceChildren(drawTrend(points, metric, el.trendChart.clientWidth));
  const moved = asked && asked !== metric.key ? `골라 둔 숫자는 이 선수 기록에 없어 「${metric.name}」 숫자를 보여 드려요. ` : '';
  el.trendText.textContent = moved + trendSummary(points, metric.unit);
  drawSpotNow(list);
}

// 고른 묶음의 릴리스 지점(투수) · 컨택 포인트(타자) 흩어짐 (spot.js). 손 위치가 있는 기록이 없으면 칸을 숨긴다
function drawSpotNow(list) {
  const key = el.trendGroup.value, mode = key.split('|')[0], points = spotPoints(list, key, mode, playerName());
  el.spotBox.hidden = !SPOT[mode] || !points.length;
  if (el.spotBox.hidden) return;
  el.spotTitle.textContent = `${SPOT[mode].name} 흩어짐`;
  el.spotHelp.textContent = SPOT_HELP[mode];
  el.spotChart.replaceChildren(drawSpot(points, mode, el.spotChart.clientWidth));
  el.spotText.textContent = spotSummary(points, mode);
}

// 지금 프레임 + 뼈대 + 요약 패널을 한 장의 PNG 로 내려받는다
export function saveImage() {
  track('motion_image');
  const v = el.video, scale = Math.min(1, EXPORT_MAX_WIDTH / v.videoWidth);
  const w = Math.round(v.videoWidth * scale), h = Math.round(v.videoHeight * scale);
  const out = Object.assign(document.createElement('canvas'), { width: w, height: h });
  const layer = Object.assign(document.createElement('canvas'), { width: w, height: h });
  drawOverlay(layer.getContext('2d'), w, h, { ...overlayScene(), mark: true });
  const octx = out.getContext('2d');
  octx.drawImage(v, 0, 0, w, h);
  octx.drawImage(layer, 0, 0);
  out.toBlob((blob) => {
    if (!blob) { el.saveMsg.textContent = '이미지를 만들지 못했어요.'; return; }
    const a = document.createElement('a'), url = URL.createObjectURL(blob);
    a.href = url;
    a.download = `spraylab-motion-${new Date().toISOString().slice(0, 10)}.png`;
    a.click();
    URL.revokeObjectURL(url);
  }, 'image/png');
}
