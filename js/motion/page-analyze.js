// 동작 분석 화면 — 분석 실행: 엔진으로 포즈 뽑기 · 지표 계산 · 결과 지우기
//  · page-core.js(재생 · 그리기) · page-results.js(결과 화면)를 부른다. 그 둘은 이 파일을 부르지 않는다(서로 부르면 ?v= 가 줄줄이 오른다)
//  · 같은 모듈은 언제나 같은 ?v= 로 불러야 한 벌만 생긴다(상태가 둘로 갈리지 않게)
import { track } from './usage.js?v=1';
import { analyzeMotion, fixedReadRange, RAISE_TO_RELEASE_S, NOT_BATTER, TORSO } from './analyze.js?v=55';
import { WRIST_SEEN_MIN, SWING_HAND_MIN, MOMENT_SPLIT_S, SIGHT_GAP_S, TAIL_GAP_AFTER_S } from './rules.js?v=21';
import { LM, visible } from './landmarks.js?v=15';
import { estimateSpread, longestGap, momentQuality, sightGap, sightGapQuality, spreadQuality } from './spread.js?v=52';
import { loadLandmarker, estimateFps, FpsError, FPS_CAP, samplePoses, findPeople, MID_TILES, LARGE_TILES } from './pose.js?v=62';
import { StallError } from './decode.js?v=14';
import { findBatter } from './findbatter.js?v=25';
import { findPitcher } from './findpitcher.js?v=19';
import { WARM_FRAMES, secondsLeft } from './eta.js?v=1';
import { batterRegion, farBatter, lookTimes, readAutoBox, laterBatter } from './autopick.js?v=23';
import { FAIL_TEXT } from './metrics.js?v=34';
import { dropStrays } from './track.js?v=17';
import { dropSame } from './doubles.js?v=3';
import { frameTime, risingTimes, meanRate } from './timeaxis.js?v=1';
import { NO_WRAPPED_TEXT, DOWNLOAD_MB, el, state, options, setStatus, setBusy, setLiveFrame, setRange, MAX_RANGE_S } from './page.js?v=56';
import { setClip, seekToFrame, clearLoop, draw, setRegion, AUTO_PICK_TEXT } from './page-core.js?v=58';
import { renderResult, clearViews } from './page-results.js?v=76';
import { openFolder, reveal } from './folders.js?v=1';
import { makeReadCache, readKey } from './readcache.js?v=1';
import { pitchClue, confirmsPitch } from './pitchlike.js?v=12';
import { diagNewRun, diagNote, diagError, showDiag } from './diaglog.js?v=1';
import { makeLimit, LimitError, capQuality } from './readlimit.js?v=1';
import { canRescue, markRescued, rescuedQuality, torsoSeen, withRescue } from './rescue.js?v=3';
import { untilVisible, flips, stops, stoppedMs, runningNow, gpuLost } from './pause.js?v=2';

let reads = makeReadCache(), readsSrc = '';   // 다른 영상을 열면 앞 영상의 것은 다시 못 쓰니 비운다
let seen = new Map();                        // 영상 시각마다 찾은 사람들(같은 시각 · 엔진이면 다시 찾지 않는다). reads 와 같이 비운다
let laters = new Map();                      // 타격: 뒤에 나온 타자를 찾아 읽은 구간 → 그 읽기(fromLaterBatter)
let picks = new Map();                       // 투구: 장면이 바뀌어 줄인 구간 → 그 결과에 쓴 네모(keepPick)
const REUSED_TEXT = ' · 같은 구간이라 아까 읽은 동작을 다시 썼어요';
const FIXED_TEXT = ' · 같은 영상이면 같은 숫자가 나오게 릴리스 · 임팩트 앞뒤만 다시 읽었어요(구간도 그렇게 바꿨어요)';
const PITCH_READ_TEXT = '투구 영상으로 보여 투수로 다시 읽는 중…';
const PITCH_TRY_TEXT = '투구 영상인지 보려고 투수로 한 번 더 읽는 중…';
const PITCH_TEXT = '공을 던지는 영상으로 보여 「투수 (투구)」로 바꿔 분석했어요(타격 영상이면 위에서 「타자 (타격)」를 고르고 다시 분석해 주세요) · ';
const LATER_TEXT = ' · 처음 읽은 사람이 타자가 아닌 것 같아, 뒤에 나온 타자를 찾아 그때부터 분석했어요(구간도 그렇게 바꿨어요)';
const SWING_ROOM_S = 0.7;   // 타자를 다시 찾을 때: 구간 끝까지 이만큼(실제 시간 초)은 남아야 스윙이 들어간다
const AIM_TOL_S = 0.1;   // 다시 읽은 데서 찾은 릴리스 · 임팩트가 이보다 멀면 다른 순간으로 본다 (실제 시간 초) · 칸 경계 판단 폭
const LOST_MORE = 0.2;   // 장면에서 다시 고른 사람을 이만큼(프레임 비율) 더 자주 놓쳤으면 잘못 고른 것으로 본다(readShot)
let readNow = [];        // 이번 readSettled 가 읽은 것들(clip) — 순간이 읽을 때마다 다른지 본다(noteMoments)
let rescuing = false;    // 버린 확대 읽기를 쓰는 중인가(readOrRescue)
let rescuable = false;   // 이번 분석에 살릴 수 있는 확대 읽기가 있었나
let press = 0;           // 「분석 시작」을 누른 횟수 — 읽은 것에 적어 두고, 앞서 눌렀을 때 읽은 것을 다시 썼는지 가린다
let readLabel = '동작을 읽는 중…';   // 읽는 동안 상태 글(다시 읽을 때는 그렇다고 알린다)
let limit = makeLimit(runningNow);   // 이번 분석의 다시 읽기 상한 — analyze() · measure() 가 새로 만든다
// 분석하는 동안의 상태 글 — 몇 번째 다시 읽기인지 앞에 붙인다
const say = (text) => setStatus(limit.current ? `다시 읽기 ${limit.current}번째 · ${text}` : text);
const unlessLimit = (fallback) => (e) => { if (e instanceof LimitError) return fallback; throw e; };   // 상한에 걸렸으면 fallback 을 쓴다
class CutError extends Error {}   // 다른 앱에 다녀온 뒤 새 엔진으로 다시 읽어도 안 됐다 → 처음부터 다시 할지 묻는다
const CUT_TEXT = '다른 화면에 다녀오는 동안 분석이 끊겨서 이어서 할 수 없어요. 처음부터 다시 할까요?';
const LIMIT_TEXT = ' · 다시 읽기가 길어져서 멈추고, 그때까지 읽은 동작으로 계산했어요';
const LIMIT_FAIL_TEXT = '다시 읽기가 길어져서 분석을 멈췄어요. 분석 구간을 줄이거나 「선수 고르기」로 선수를 감싼 뒤 다시 눌러 주세요.';

const ENGINE_FAIL_TEXT = '분석 엔진을 불러오거나 실행하지 못했어요. 인터넷 연결을 확인하고 다시 눌러 주세요.';
// 분석하다 난 오류 → 화면에 보여 줄 까닭(한꺼번에 분석도 쓴다)
export function whyFailed(e) {
  if (e instanceof FpsError) return e.message;
  if (e instanceof StallError) return e.message;
  return e instanceof LimitError ? LIMIT_FAIL_TEXT : ENGINE_FAIL_TEXT;
}

// 지금 영상을 읽을 초당 프레임 | null(기다리는 동안 「중단」을 눌렀거나 영상이 바뀌었다). 모르면 던진다(pose.js FpsError)
//  · 필요한 파일이 안 오면 1분까지 기다린다 → 그동안에도 「중단」이 듣게 한다
const WAIT_STEP_MS = 200;
export async function videoHz() {
  const file = state.file, reading = estimateFps(file && file.blob);
  const live = () => !state.stopping && state.file === file;
  const pause = () => new Promise((done) => setTimeout(done, WAIT_STEP_MS));
  let hz = await Promise.race([reading, pause()]);
  if (!hz) setStatus('영상 정보를 읽는 중…');
  while (!hz && live()) hz = await Promise.race([reading, pause()]);
  reading.catch(() => {});   // 중단한 뒤의 실패는 알리지 않는다
  return live() ? hz : null;
}

export async function analyze() {
  if (state.busy || !el.video.videoWidth) return;
  let opt = options(), retry = null;
  clearResult();
  setBusy(true);
  press++;
  limit = makeLimit(runningNow);
  const stops0 = stops(), stopped0 = stoppedMs();
  let got, step = 'start';   // step = 진단 정보에 남길 지금 단계
  try {
    diagNewRun({
      mode: opt.mode, hand: opt.hand, slow: opt.slow, model: opt.model,
      start: state.range.start, end: state.range.end, boxed: Boolean(state.region),
    });
    setStatus('준비하는 중…');
    step = 'fps';
    const hz = await videoHz();
    if (!hz) { setStatus('분석을 중단했어요.'); return; }
    diagNote('fps', { hz, slow: opt.slow, fps: hz * opt.slow });
    step = 'read';
    got = await readOrRescue(opt, { ...state.range }, hz, true);
    step = 'pitchRetry';
    retry = got && await retryAsPitch(opt, got, hz);
    if (!retry) { setStatus('분석을 중단했어요.'); return; }
    got = retry.got;
  } catch (e) {
    diagError('analyzeFail', e, { step });
    showDiag('diagCopy', true);
    if (e instanceof CutError) { askAgain(); return; }
    setStatus(whyFailed(e), true);
    return;
  } finally {
    noteRereads();
    diagNote('pause', { count: stops() - stops0, seconds: (stoppedMs() - stopped0) / 1000 });
    setBusy(false);
  }
  const { first, last, hand, later } = got, { pitched, tried } = retry;
  if (pitched) opt = { ...opt, mode: 'pitch' };
  if (pitched) setMode('pitch', true);   // 끝까지 읽었을 때만 바꾼다 — 계산하는 compute() 가 고르는 칸(options())을 본다
  if (hand) { el.setup.elements.hand.value = hand; swappedTo = hand; }   // 끝까지 읽었을 때만 바꾼다(중단하면 그대로)
  markLimited(last);
  showRead(last);
  keepPick(opt, last);
  const { picked } = last, reused = last.read.press !== press, fixed = last !== first;
  const r = state.result;
  if (pitched) setStatus(PITCH_TEXT + el.status.textContent, !r);   // 맨 앞에 — 긴 상태 글 끝에 묻히지 않게 · 투수로 계산하지 못했어도 왜 바뀌었는지 알린다
  if (r && reused) setStatus(el.status.textContent + REUSED_TEXT);
  if (r && picked) setStatus(`${el.status.textContent} · ${AUTO_PICK_TEXT}`);
  if (r && fixed) setStatus(el.status.textContent + (later ? LATER_TEXT : FIXED_TEXT));
  if (r && limit.why) setStatus(el.status.textContent + LIMIT_TEXT);
  // 결과는 영상 카드 아래에 생긴다 → 폰에서는 화면 두 장 넘게 아래라 끝난 줄 모르기 쉽다. 새로 분석했을 때만 결과로 내려간다(기록 불러오기 · 좌우 바꾸기는 그대로)
  if (r) reveal(el.results);
  if (r) track('motion_analyze', { mode: r.mode, quality: r.quality.level, picked: Boolean(state.region), auto: picked, fps: Math.round(r.fps), reused, pitched, pitchTried: tried });
}

// 다른 앱에 다녀온 뒤 이어서 하지 못했다 — 처음부터 다시 할지 묻는다
function askAgain() {
  setStatus(CUT_TEXT, true);
  el.againRow.hidden = false;
}
export function startAgain() {
  el.again.addEventListener('click', analyze);
  el.againNo.addEventListener('click', () => { el.againRow.hidden = true; setStatus('분석을 중단했어요.'); });
}
// 이번 분석이 다시 읽기 상한에 걸렸는지 쓸 포즈에 적는다(evaluate 가 본다) — 같은 구간을 다시 분석해 안 걸렸으면 지워진다
const markLimited = (got) => { got.read.clip.limited = Boolean(limit.why); };

// 다시 읽기를 몇 번 · 얼마나 했는지 진단 정보에 남긴다
const noteRereads = () => diagNote('reread', { count: limit.rereads, seconds: limit.seconds, limit: limit.why || '안 걸림' });

// 구간을 읽는다(readSettled). 그것으로 분석할 수 없으면 버린 확대 읽기를 살려 한 번 더 한다(rescue.js withRescue) → readSettled 와 같은 모양
//  · 읽어 둔 것은 다시 읽지 않는다. 투수로 다시 읽기(retryAsPitch)도 살린 채로 이어 간다
function readOrRescue(opt, range, hz, autoHand = false) {
  rescuing = false; rescuable = false;
  return withRescue({
    read: () => readSettled(opt, range, hz, autoHand),
    failed: ({ last, hand }) => !analyzeMotion(inputOf(last.read.clip, { ...opt, hand: hand || opt.hand }, null)).ok,
    able: () => rescuable,
    begin: () => { rescuing = true; },
    fatal: mustTell,
    giveUp: ({ last }, why) => { rescuing = false; setRegion(last.region, last.regionAuto); diagNote('rescue', { used: '처음', why }); },
  });
}

// 살릴 수 있는 확대 읽기면 그쪽으로 바꾼다(살리는 중일 때만)
function rescue(read) {
  if (!canRescue(read.clip, read.zoomed, state.region)) return read;
  rescuable = true;
  if (!rescuing) return read;
  diagNote('rescue', { frames: read.clip.frames.length, first: torsoSeen(read.clip.frames), zoomed: torsoSeen(read.zoomed.frames), used: '확대' });
  return { ...read, clip: read.zoomed };
}

// 구간을 읽고 릴리스 · 임팩트 앞뒤를 다시 읽는다 → { first(처음 읽은 것), last(쓸 것), hand(바꾼 손 'L' | 'R' | null), later(뒤에 나온 타자를 읽었나) } | null(중단)
//  · autoHand: 던지는 손이 반대로 보이면 반대 손으로 다시 읽는다(「분석 시작」만 — 한꺼번에 분석은 표의 손 그대로 잰다)
async function readSettled(opt, range, hz, autoHand = false) {
  const known = knownLater(opt, range, hz);
  if (known) return { first: known, last: known, hand: null, later: true };
  wholeOnly = false;
  readNow = [];
  try {
    // 처음 읽기는 릴리스 · 임팩트 자리만 찾는다 → 60 까지만. 슬로모션 빠르기(hz)는 다시 읽을 때만 쓴다
    //  · 넓은 구간을 120 으로 읽으면 추적이 흔들려 틀린 릴리스를 골랐고, 다시 읽기가 그것을 못 고쳤다(Griffin 240fps, 2026-12-10)
    const first = await readRange(opt, range, Math.min(hz, FPS_CAP));
    if (!first) return null;
    const settleWith = (o) => settle(o, first, hz).catch((e) => { throwCut(e); console.warn('[motion] 다시 읽기 실패 — 처음 읽은 것으로', e); return first; });
    let last = await settleWith(opt);
    const hand = autoHand && last ? otherHand(opt, last) : null;
    if (hand) last = await settleWith({ ...opt, hand });
    const later = last && await fromLaterBatter(opt, last, first.range, hz);   // 화면이 바뀌었으면 남긴 장면 안에서만 찾는다
    if (!last || state.stopping) return null;
    noteMoments(later || last, { ...opt, hand: hand || opt.hand });
    if (rescuing) markRescued(later || last);   // 신뢰도는 「낮음」(evaluate)
    return { first, last: later || last, hand, later: Boolean(later) };
  } finally {
    readLabel = '동작을 읽는 중…';
  }
}

// 이번에 읽은 것마다 앱이 고른 순간을 쓸 읽기(last)에 적는다 → evaluate 가 서로 얼마나 다른지 본다
//  · 누를 때마다 새로 적는다 — 읽어 둔 것을 다시 써도 앞서 다른 구간에서 고른 순간이 남지 않게
//  · 팔을 올리는 중을 고른 읽기(raising)는 앱이 스스로 바로잡으므로 뺀다
function noteMoments(last, opt) {
  const { seen } = last.read.clip, { mode, hand } = opt, found = [...new Set(readNow)].map((clip) => eventOf({ read: { clip } }, opt));
  const times = new Set(found.filter((f) => f && !f.raising).map((f) => f.t));
  seen.splice(0, seen.length, ...seen.filter((s) => !sameSide(s, opt)), ...[...times].map((t) => ({ mode, hand, t })));
}

// 같은 동작 · 같은 손으로 고른 순간인가. 타격은 두 손목 가운데로 재서 좌우를 바꿔도 순간이 같다
const sameSide = (s, { mode, hand }) => s.mode === mode && (mode === 'bat' || s.hand === hand);

// 타격: 읽은 사람(last)이 타자가 아니면 구간(range) 뒤쪽에서 타자를 찾아 그때부터 읽는다 → 쓸 읽기 | null(타자였음 · 못 찾음 · 중단)
//  · 타자가 아닐 때만 하므로 제대로 읽은 영상은 느려지지 않는다. 사용자가 네모를 그렸거나 지웠으면 하지 않는다
//  · 앞은 타자가 나온 때부터만 읽는다(임팩트 앞 2초를 읽는 settle 은 타자가 나오기 전 장면까지 들어간다)
//  · 끝은 임팩트로 다시 정한다 — 구간 끝이 스윙 직후면 골반 최고값이 끝에 걸려, 끝이 0.003초만 달라도 787 · 827°/s 로 달랐다(2026-12-15)
async function fromLaterBatter(opt, last, range, hz) {
  if (opt.mode !== 'bat' || !autoAllowed()) return null;
  const wrong = notBatterIn(last, opt);
  if (!wrong) return null;
  readLabel = '타자를 다시 찾아 읽는 중…';
  const got = await laterBatter({
    times: lookTimes(range).filter((t) => range.end - t >= SWING_ROOM_S * opt.slow),
    find: (t) => batterAt(opt, inFrame(t, hz), wrong),
    read: (region, t) => { setRegion(region, true); return readFrom(opt, t, range.end, Math.min(hz, FPS_CAP)); },
    fine: (out) => Boolean(eventOf(out, opt)) && !notBatterIn(out, opt),
    again: (out, t) => readFrom(opt, t, fixedAround(opt, eventOf(out, opt).t).end, hz),
    same: (a, b) => Math.abs(eventOf(a, opt).t - eventOf(b, opt).t) <= AIM_TOL_S * opt.slow,
    stopped: () => state.stopping,
  }).catch((e) => { throwCut(e); console.warn('[motion] 타자 다시 찾기 실패 — 처음 읽은 것으로', e); return null; });
  if (!got) setRegion(last.region, last.regionAuto);
  else if (got.read.sure) laters.set(laterKey(opt, got.range, hz), got);
  return got;
}

// 「분석 시작」을 또 누르면 뒤에 나온 타자를 읽은 구간에서 시작한다 → 그 읽기를 그대로 쓴다(새로 읽으면 앞 장면까지 들어가 숫자가 달라진다) | undefined
//  · 촬영 속도를 바꿨으면 다시 읽는다 — 읽은 구간의 끝을 그 속도로 정했다
const laterKey = (opt, range, hz) => [pickKey(opt, range), opt.slow, hz].join('|');
function knownLater(opt, range, hz) {
  const sameVideo = (el.video.currentSrc || el.video.src) === readsSrc;
  return opt.mode === 'bat' && sameVideo && autoAllowed() ? laters.get(laterKey(opt, range, hz)) : undefined;
}

// 영상 시각 t 에서 방망이를 쥔 타자의 네모 | undefined. wrong = 앞서 잘못 읽은 사람의 관절
//  · 화면 전체([null])로도 본다 — 크게 찍힌 타자는 중간 조각에 다 안 들어간다
async function batterAt(opt, t, wrong) {
  const people = [...await peopleAt(opt, t, [null]), ...await peopleAt(opt, t, MID_TILES)];
  return (batterRegion(people, videoAspect(), wrong) || {}).region;
}

// 지금 네모로 start ~ end 를 읽는다 → 읽은 것 | null(중단 · 그 안에서 장면이 또 바뀌어 start 뒤의 다른 장면만 남았다 — 네모를 고른 장면이 아니다)
async function readFrom(opt, start, end, hz) {
  const out = await readIn(opt, { start, end }, hz, readsSrc, true);
  return out && out.range.start === start ? out : null;
}

// 읽은 사람이 타자가 아니었으면(analyze.js NOT_BATTER) 임팩트로 잡은 프레임의 관절 | null
function notBatterIn({ read: { clip } }, opt) {
  const r = analyzeMotion(inputOf(clip, opt, null));
  if (!r.ok || !r.quality.notes.some((n) => NOT_BATTER.includes(n))) return null;
  return clip.frames[r.events.unshifted].image || null;
}

// 구간 하나를 화면에 올리지 않고 잰다(한꺼번에 분석 page-batch.js) — 「분석 시작」과 같은 읽기 · 같은 계산이라 같은 구간이면 숫자가 같다
//  → { result, spread, at(릴리스 · 임팩트 시각 · 영상 초 | null), other(감싼 선수 대신 다른 사람만 있었다) } | null(중단)
//  · 부르는 쪽이 setBusy 를 켜고 끈다(한 구간마다 끄면 그 사이 다른 버튼이 눌린다)
export async function measure(opt, range, hz) {
  limit = makeLimit(runningNow);
  const got = await readOrRescue(opt, range, hz).catch(unlessLimit('limit')).finally(noteRereads);
  if (got === 'limit') return { result: { ok: false, reason: 'limit' }, spread: null, at: null, other: false };   // 이 줄만 「분석 못 함」, 나머지는 이어 간다
  if (!got) return null;
  markLimited(got.last);
  const { read: { clip }, region } = got.last, { result, spread } = evaluate(clip, opt, null);
  return { result, spread, at: result.ok ? frameTime(clip, result.events.main) : null, other: onlyOthers(result, clip, region) };
}

// 구간을 읽는다(같은 구간 · 같은 네모면 아까 읽은 것을 다시 쓴다) → { read, asked, range, region, regionAuto, picked }, 중단했으면 null
//  · asked = 읽으라고 한 구간, range = 실제로 남긴 구간(화면이 바뀌었으면 가장 긴 장면으로 줄어든다)
async function readRange(opt, range, hz) {
  const src = el.video.currentSrc || el.video.src;
  if (src !== readsSrc) { reads = makeReadCache(); seen = new Map(); picks = new Map(); laters = new Map(); readsSrc = src; }
  // whole 이면 readShot 이 자동 네모를 되돌려 놓았어도 화면 전체로 읽는다(사용자는 분석 중 네모를 못 그린다)
  const got = await readAutoBox({
    whole: wholeOnly, pick: () => pickAuto(opt, range, hz), read: (p) => readIn(opt, range, hz, src, p),
    repick: opt.mode === 'bat' ? () => repickBatter(opt, range) : null,
    missed: (out) => missedInBox(out, opt), clear: () => setRegion(null, null), stopped: () => state.stopping,
  });
  wholeOnly = got.whole;
  const { out, picked } = got;
  return out && picked && out.read.range && opt.mode === 'pitch' ? readShot(opt, out, hz) : out;
}

// 타격: 자동 네모로 타자를 놓쳤을 때(readAutoBox) 중간 · 큰 조각으로 다시 보고 서서 방망이를 쥔 사람에게 네모를 다시 정한다 → 정했나
//  · 크게 찍힌 포수 뒤 타자(화면 높이 0.67)는 작은 조각에서 허리 위만 반쪽 뼈대로 잡혀, 그 작은 네모로 읽다 놓치고 화면 전체로 읽어 심판을 분석했다(back_55, 2026-12-19)
//  · 처음 고르기(findBatter)를 바꾸면 중계 화면 89장면이 다시 보게 돼 → 놓쳤을 때만 한다
async function repickBatter(opt, range) {
  const found = farBatter(await peopleAt(opt, range.start, [...MID_TILES, ...LARGE_TILES]), videoAspect());
  if (!found || state.stopping) return false;
  setRegion(found.region, true);
  return true;
}

// 지금 네모(state.region)로 구간을 읽는다(같은 구간 · 같은 네모면 아까 읽은 것을 다시 쓴다) → readRange 와 같은 모양 | null(중단)
async function readIn(opt, range, hz, src, picked) {
  const keyOf = (r) => readKey({ src, start: r.start, end: r.end, region: state.region, model: opt.model, hz });
  const got = reads.get(keyOf(range)) || await readPoses(opt, range, hz);
  if (!got) return null;
  if (got.sure) remember(keyOf, range, got);
  const read = rescue(got);
  readNow.push(read.clip);
  return { read, asked: range, range: read.range || range, region: state.region, regionAuto: state.regionAuto, picked, hz };
}

// 자동으로 고른 네모 안에 사람은 있었지만 네모 가운데의 선수는 없었다 → 화면 전체로 다시 읽는다(autopick.js readAutoBox)
//  · 타격은 네모 안에 아무도 없었어도: 첫 프레임에서 손을 모은 먼 투수에게 네모를 정해 놓칠 수 있다(farBatter)
//  · wholeOnly: 한 번 놓치면 그 분석(readSettled)의 다시 읽기도 화면 전체로
let wholeOnly = false;
const missedInBox = ({ read: { clip }, region }, opt) => {
  const result = analyzeMotion(inputOf(clip, opt, null));
  return onlyOthers(result, clip, region) || (opt.mode === 'bat' && result.reason === 'noPose');
};

// 화면이 바뀌어 한 장면만 남긴 읽기(whole): 그 장면만 보고 투수를 다시 골라 읽는다 → readRange 와 같은 모양 | null(중단)
//  · 바뀌기 전 장면(1루 수비)의 사람까지 섞어 골라, 남은 장면에서 투수 대신 타자를 읽었다(2026-12-09)
//  · 그 장면에서 못 고르거나, 다시 고른 사람을 훨씬 자주 놓치면 whole 그대로(네모도 되돌린다)
//    짧은 장면만 보면 잘못 고를 때도 있다: 놓친 프레임 2% → 46% 가 된 투구가 있었다. 제대로 고쳐진 투구는 7% 로 같았다(2026-12-09)
async function readShot(opt, whole, hz) {
  const picked = await pickAuto(opt, whole.range, hz);
  if (state.stopping) return null;
  const shot = picked ? await readRange(opt, whole.range, hz).catch(unlessLimit(whole)) : whole;
  if (!shot) return null;
  if (!picked || lostShare(shot) > lostShare(whole) + LOST_MORE) { setRegion(whole.region, whole.regionAuto); return whole; }
  const clip = { ...shot.read.clip, cuts: whole.read.clip.cuts };   // 화면이 바뀌었다는 안내는 남긴다
  return { ...shot, asked: whole.asked, read: { ...shot.read, clip, range: shot.range } };
}

// 선수를 놓친 프레임의 비율
const lostShare = ({ read: { clip } }) => clip.missing / clip.frames.length;

// 처음 읽은 것에서 릴리스 · 임팩트를 찾아, 그 앞뒤(analyze.js fixedReadRange)를 다시 읽는다 → 쓸 것 | null(중단)
//  · 엔진은 앞 프레임을 이어 받으므로, 같은 영상 · 같은 릴리스라도 처음 구간이 다르면 숫자가 7~10% 달랐다
//  · 릴리스가 칸 경계 가까이(AIM_TOL_S 안)면 이웃 두 칸을 다 읽고, 처음 구간과 상관없는 규칙으로 고른다:
//    제 릴리스로 구간을 다시 정해도 그 구간인 칸 중 앞 칸 → 없으면 릴리스를 제대로 찾은 앞 칸 → 없으면 처음 읽은 것
//  · 투구는 다시 읽은 두 칸이 서로 같은 다른 릴리스를 찾았으면 처음 것이 틀린 것이다(앞 장면 때문에 타자를 읽은 투구 등, 2026-12-09)
//    → 그 릴리스 앞뒤로 한 번 더 읽는다(두 칸을 그대로 쓰면 구간이 틀린 릴리스에 맞춰져 있어, 다시 누르면 숫자가 달라진다)
//  · 네모는 처음 읽기와 같은 규칙(pickAuto)이라 다시 읽는 구간만으로 정해진다
async function settle(opt, first, hz) {
  const found = eventOf(first, opt);
  if (!found) return first;
  const at = (t) => fixedAround(opt, t);
  readLabel = '같은 숫자가 나오게 릴리스 · 임팩트 앞뒤를 다시 읽는 중…';
  const aim = found.raising ? await aimPastRaise(opt, found.t, at, hz) : found.t;
  if (aim === null) return null;
  let around = await readAround(opt, aim, first, at, hz);
  if (around && around.agreed !== null && opt.mode === 'pitch') around = await readAround(opt, around.agreed, first, at, hz);
  return around && (around.best || first);
}

// 릴리스 · 임팩트 시각 t 로 정해지는 읽기 구간(analyze.js fixedReadRange)
const fixedAround = (opt, t) => fixedReadRange(t, { slow: opt.slow, duration: el.video.duration, maxLen: MAX_RANGE_S });

// aim 앞뒤의 칸(경계 가까이면 두 칸)을 읽는다 → { best, agreed } | null(중단)
//  · best = aim 을 다시 찾은 읽기(settle 의 규칙으로 고른 것) | null · agreed = best 가 없고 두 칸이 서로 같은 다른 순간을 찾았으면 그 시각 | null
async function readAround(opt, aim, first, at, hz) {
  const tol = AIM_TOL_S * opt.slow;
  const wins = [at(aim - tol), at(aim + tol)].filter((w, i, all) => i === 0 || !sameRange(w, all[0]));
  const others = [];   // aim 과 다른 릴리스를 찾은 시각들(팔을 올리는 순간은 뺀다)
  let best = null;
  for (const w of wins) {
    const read = sameRange(w, first.asked) && first.hz === hz ? first : await readRange(opt, w, hz).catch(unlessLimit('limit'));
    if (read === 'limit') break;   // 앞 칸을 제대로 읽었으면 그것을 쓴다
    if (!read) return null;
    const again = eventOf(read, opt);
    if (!again) continue;
    if (Math.abs(again.t - aim) > tol) { if (!again.raising) others.push(again.t); continue; }
    if (sameRange(at(again.t), w)) return { best: read, agreed: null };
    best = best || read;
  }
  const agree = !best && others.length === 2 && Math.abs(others[0] - others[1]) <= tol;
  return { best, agreed: agree ? others[0] : null };
}

// 처음 읽은 것에서 팔을 크게 올리는 순간(t)이 릴리스로 잡혔을 때: 조금 뒤까지 한 번 읽어 진짜 릴리스를 찾는다 → 시각(영상 초) | null(중단)
//  · t 앞뒤만 다시 읽으면 구간이 진짜 릴리스 앞에서 끝나 끝까지 못 찾았다(뒤에서 찍은 좌투수 2개, 2026-12-08). 뒤에 없으면 t 그대로
async function aimPastRaise(opt, t, at, hz) {
  const read = await readRange(opt, at(t + RAISE_TO_RELEASE_S * opt.slow), hz);
  if (!read) return null;
  const later = eventOf(read, opt);
  return later && !later.raising && later.t > t ? later.t : t;
}

// 읽은 것의 릴리스 · 임팩트 → { t(영상 초), raising(analyze.js: 손이 크게 올라가는 중) } | null
//  · 임팩트를 뒤로 옮기기 전 칸으로 본다 — 다시 읽을 구간과 읽기끼리 견주는 기준(MOMENT_SPLIT_S)이 옮긴 만큼 어긋나지 않게
function eventOf({ read }, opt) {
  const c = read.clip, found = analyzeMotion(inputOf(c, opt, null));
  return found.ok ? { t: frameTime(c, found.events.unshifted), raising: found.raising } : null;
}

function sameRange(a, b) {
  return Math.abs(a.start - b.start) < 1e-6 && Math.abs(a.end - b.end) < 1e-6;
}

// 읽은 것을 화면에 올리고 지표를 계산한다
function showRead({ read, range, region, regionAuto }) {
  setRange(range);
  setRegion(region, regionAuto);   // 읽은 것의 네모로(다시 읽다 그만둔 네모가 남지 않게)
  setClip({ ...read.clip });
  compute(null);
}

// 네모를 직접 고르지 않았으면(또는 앞서 자동으로 골랐으면) 구간에서 선수를 골라 네모로 둔다 → 골랐으면 true
//  · 한 사람뿐이거나(멀리서 찍은 타격은 빼고) 못 고르면 네모 없이(화면 전체) 읽는다. 사용자가 네모를 지웠으면 하지 않는다
//  · 자동 고르기가 실패해도 분석은 화면 전체로 이어 간다
//  · 구간만으로 정해진다 — 같은 구간을 다시 읽으면 같은 사람이다(장면이 바뀌어 줄인 구간은 결과에 쓴 네모 그대로 — keepPick)
async function pickAuto(opt, range, hz) {
  if (!autoAllowed()) return false;
  const key = pickKey(opt, range);
  const region = opt.mode === 'pitch' && picks.has(key) ? picks.get(key) : await findRegion(opt, range, hz);
  if (state.stopping) return false;   // 다 못 보고 고른 것은 쓰지 않는다
  diagNote('pick', { mode: opt.mode, found: Boolean(region), start: range.start, end: range.end });
  setRegion(region, region ? true : null);   // 못 골랐다고 false(사용자가 지움)로 두면 다음 분석부터 안 고른다
  return Boolean(region);
}

const autoAllowed = () => (state.region ? Boolean(state.regionAuto) : state.regionAuto !== false);
const pickKey = (opt, { start, end }) => [start, end, opt.model].join('|');

// 투구: 장면이 바뀌어 구간을 줄였으면 다음에 누를 땐 줄인 구간에서 시작한다 → 화면에 올린 네모를 그대로 쓰게 기억한다(다시 고르면 네모 · 숫자가 바뀌었다)
//  · 결과가 안 나왔으면 기억하지 않는다 — 다시 누를 때 새로 고르게
function keepPick(opt, { read, range, region }) {
  if (opt.mode === 'pitch' && state.result && read.sure && read.range && autoAllowed()) picks.set(pickKey(opt, range), region);
}

async function findRegion(opt, range, hz) {
  try {
    const look = (tiles) => peopleAt(opt, range.start, tiles);
    const found = opt.mode === 'pitch' ? await findPitcher((tiles) => lookAround(opt, range, hz, tiles), videoAspect()) : await findBatter(look, videoAspect(), () => state.stopping);
    return found && found.region;
  } catch (e) {
    throwCut(e);
    console.warn('[motion] 자동 선수 고르기 실패 — 화면 전체로 읽는다', e);
    return null;
  }
}

const videoAspect = () => el.video.videoWidth / el.video.videoHeight;

// 구간의 여러 시각에서 찾은 사람들. 중단하면 거기까지만(읽기도 바로 멈춘다)
async function lookAround(opt, range, hz, tiles) {
  const times = lookTimes(range), looks = [];
  for (const t of times) {
    if (state.stopping) break;
    looks.push(await peopleAt(opt, inFrame(t, hz), tiles, ` ${looks.length + 1} / ${times.length}`));
  }
  return looks;
}

// 보는 시각이 프레임 경계면 옮길 때마다 앞뒤 프레임 중 어느 것이 나올지 달랐다(60fps 영상 1개, 2026-12-06) → 프레임 안쪽(시작에서 0.4 칸)으로 옮긴다
//  · 0.5 · 0.25 가 아닌 까닭: 실제 촬영 속도가 hz 의 2 · 4배면 그 자리도 경계가 된다 · 59.94 · 29.97fps 는 hz 를 60 · 30 으로 봐서 영상 6~13초쯤에서는 다시 경계에 가까워진다
const inFrame = (t, hz) => (Math.floor(t * hz + 1e-6) + 0.4) / hz;

// 영상 시각 t 의 사람들. tiles = 화면을 나눌 조각들(pose.js findPeople) · step = 상태 글에 붙일 「 2 / 7」
async function peopleAt(opt, t, tiles, step = '') {
  const key = [t, opt.model, tiles.length].join('|');
  if (seen.has(key)) return seen.get(key);
  limit.check();
  const people = await afterCut(async () => {
    say(`분석 엔진을 불러오는 중… (처음 한 번만 받아요 · 약 ${DOWNLOAD_MB[opt.model]}MB)`);
    const landmarker = await loadLandmarker(opt.model);
    say(`분석할 선수를 찾는 중…${step}`);
    return findPeople(el.video, landmarker, t, tiles, state.file && state.file.blob);
  });
  seen.set(key, people);
  return people;
}

// 읽은 것을 기억한다. 장면이 바뀌어 구간을 줄였으면 다음에 누를 땐 줄인 구간이 열쇠가 된다 → 그 구간으로 읽은 것과 같은 것(장면 바뀜 없음)도
function remember(keyOf, range, read) {
  reads.put(keyOf(range), read);
  const whole = (clip) => clip && { ...clip, cuts: 0 };
  if (read.range) reads.put(keyOf(read.range), { ...read, clip: whole(read.clip), zoomed: whole(read.zoomed), range: null });
}

// 엔진을 쓰는 일(run) 하나를 한다. 하는 동안 화면이 가려졌거나 GPU 가 끊겨 실패했으면 돌아온 뒤 새 엔진으로 그 일만 한 번 더 한다
//  · 앞서 읽은 구간은 그대로 쓴다. 두 번째도 안 되면 CutError
async function afterCut(run) {
  const before = flips();
  try {
    return await run();
  } catch (e) {
    if (flips() === before && !gpuLost()) throw e;
    diagError('cutRetry', e, { then: '새 엔진으로 하던 것만 다시' });
    await untilVisible();
    return run().catch((again) => { throw new CutError(String((again && again.message) || again)); });
  }
}
// 더 읽어도 소용없는 실패 — 앞서 읽은 것으로 숫자를 내지 않고 던진다(평소와 다른 숫자가 된다)
const mustTell = (e) => e instanceof CutError || e instanceof StallError;
const throwCut = (e) => { if (mustTell(e)) throw e; };

// 엔진을 준비해 지금 네모로 구간을 읽는다(pose.js samplePoses 의 결과 그대로)
async function sampleRange(opt, range, hz) {
  say(`분석 엔진을 불러오는 중… (처음 한 번만 받아요 · 약 ${DOWNLOAD_MB[opt.model]}MB)`);
  const landmarker = await loadLandmarker(opt.model);
  say('동작을 읽는 중…');
  return samplePoses(el.video, landmarker, {
    start: range.start, end: range.end, hz, region: state.region, blob: state.file && state.file.blob, onProgress,
    onZoom: () => { readLabel = '선수를 크게 보고 한 번 더 읽는 중…'; },
    onRetry: () => say('네모 안의 다른 사람이 잡혔어요. 감싼 선수를 다시 찾는 중…'),
    shouldStop: () => state.stopping || limit.timeUp(),
  });
}

// 엔진으로 구간의 포즈를 읽는다 → { clip(setClip 에 넣을 것), zoomed(버린 확대 읽기 | null), range(장면이 바뀌어 줄인 구간 · 아니면 null), sure, press }, 중단했으면 null
//  · sure = 모든 칸을 제때 옮겨 읽었고 도중에 깨진 것도 없는지. 느린 기기에서 옮기기가 늦어 엉뚱한 그림을 읽었으면 기억하지 않는다(다시 누르면 새로 읽게)
async function readPoses(opt, range, hz) {
  limit.begin();
  const label = readLabel;
  const sampled = await afterCut(() => { readLabel = label; return sampleRange(opt, range, hz); });
  readLabel = label;
  diagNote('read', { why: label, start: range.start, end: range.end, hz, frames: sampled.frames.length, missing: sampled.missing,
    late: sampled.late, cuts: sampled.cuts, degraded: Boolean(sampled.degraded), stopped: Boolean(sampled.stopped) });
  if (sampled.stopped && !state.stopping) limit.check();   // 「중단」이 아니라 시간 상한으로 멈췄다 → 던진다
  if (sampled.stopped) return null;
  limit.end();
  // 구간 안에서 화면이 바뀌었으면 가장 긴 장면만 남기고, 구간 표시도 그 장면으로 줄인다
  const shot = sampled.shot || { from: 0, to: sampled.frames.length - 1 };
  const shotRange = sampled.cuts ? { start: range.start + shot.from / hz, end: range.start + (shot.to + 1) / hz } : null;
  const clipOf = (s) => (s ? clipFrom(s, shot, hz, range.start) : null);
  return { clip: clipOf(sampled), zoomed: clipOf(sampled.zoomed), range: shotRange, sure: !sampled.late && !sampled.degraded, press };
}

// 읽은 것(sampled)에서 고른 장면(shot)만 setClip 에 넣을 모양으로
function clipFrom(sampled, shot, hz, base) {
  const one = shotFrames(sampled, shot, hz, base), aspect = videoAspect(), kept = dropStrays(one.frames, aspect);
  return {
    frames: kept.frames, times: one.times, hz: one.hz, aspect, doubled: one.repeats > one.frames.length / 2,   // 절반쯤 빠졌을 때만 — 59.94fps 를 60 칸으로 읽으면 1000칸에 한 번쯤 같은 프레임을 두 번 읽는다
    start: one.times[0],
    missing: kept.frames.filter((f) => !f.world).length, strays: kept.dropped,
    others: sampled.others || 0, cuts: sampled.cuts || 0, seen: [],
  };
}

// 고른 장면의 프레임 → { frames, times(칸마다의 시각 · 초), hz(실제 초당 장 수), repeats(뺀 칸 수) }
//  · 같은 그림을 쓴 칸을 뺀다 — 한 프레임을 두 칸이 읽은 경우(시각이 같다)와
//    그림만 두 장씩 든 「60fps」로 늘린 30fps 영상(시각은 다르다 → 화면 차이로 가린다, doubles.js)
//  · times = 차례대로 풀어 읽었으면 프레임의 실제 시각, 옮겨 읽었으면 칸 번호로 센 시각
function shotFrames(sampled, shot, hz, base) {
  const cut = (a) => (Array.isArray(a) ? a.slice(shot.from, shot.to + 1) : null);
  const frames = sampled.frames.slice(shot.from, shot.to + 1);
  const shown = cut(sampled.shownAt);
  const times = risingTimes(shown, frames.length) || frames.map((_, i) => base + (shot.from + i) / hz);
  const one = dropSame(frames, times, cut(sampled.repeat));
  return { frames: one.frames, times: one.times, hz: meanRate(one.times, hz), repeats: frames.length - one.frames.length };
}

// 남은 프레임들의 대표 초당 장 수(화면 재생 · 저장에 쓴다). 한 장뿐이면 읽을 때 쓰던 값

// 남은 시간: 읽기마다 WARM_FRAMES 장째에 시계를 맞춘다(eta.js — 다시 읽기 · 시작 부풀림)
//  · 화면이 가려지거나 돌아오면 빠르기가 달라진다(멈춰 있었을 수도 있다) → 그때 읽은 장(etaFrom)부터 새로 잰다
let etaFrom = 0, etaFlips = 0;
export function onProgress(done, total, frame) {
  setLiveFrame(frame);
  el.progress.value = done / total;
  if (done <= etaFrom || flips() !== etaFlips) { etaFrom = done === 1 ? 0 : done; etaFlips = flips(); }
  const read = done - etaFrom, now = performance.now();
  if (read === WARM_FRAMES) state.readStart = now;
  const left = secondsLeft(read, total - etaFrom, state.readStart, now);
  say(`${readLabel} ${done} / ${total} 프레임${left === null ? '' : ` · 약 ${left}초 남음`}`);
  draw();
}

// 읽은 포즈 → analyzeMotion 입력(compute · eventOf 가 같은 입력을 쓰게 한 곳에)
function inputOf(c, opt, eventIndex) {
  // 슬로모션으로 찍은 영상은 실제 시간이 배속만큼 짧다 — fps 는 곱하고 시각은 나눈다
  const times = c.times ? c.times.map((t) => t / opt.slow) : null;
  return { frames: c.frames, mode: opt.mode, hand: opt.hand, fps: c.hz * opt.slow, times, aspect: c.aspect, eventIndex };
}

// 포즈 → 지표 · 흔들림 폭(±) · 신뢰도 { result, spread } (분석이 안 됐으면 spread 는 null)
//  · 다시 읽기 상한에 걸린 것(c.limited)은 「높음」이 되지 않는다
//  · 버린 확대 읽기를 살린 것(c.rescued)은 다른 사람일 수 있어 「낮음」이다
//  · 구간 가운데나 순간 바로 뒤부터 끝까지 선수가 안 보였거나 읽을 때마다 순간이 달랐으면 「낮음」 — 사용자가 순간을 직접 정했으면(eventIndex) 보지 않는다
//  · 흔들림이 값만큼 크면 신뢰도가 「낮음」이 된다 — 화면 · 저장 · 코치 · 한꺼번에 분석이 모두 이 값을 쓴다
function evaluate(c, opt, eventIndex) {
  const input = inputOf(c, opt, eventIndex), result = analyzeMotion(input);
  if (!result.ok) return { result, spread: null };
  const spread = estimateSpread(input, result);
  const at = frameTime(c, result.events.unshifted), others = (c.seen || []).filter((s) => sameSide(s, opt)).map((s) => s.t);
  const auto = eventIndex === null && !result.quality.momentLost;
  result.quality = rescuedQuality(capQuality(spreadQuality(result, spread), c.limited), c.rescued);
  const gap = sightGap(c, result.events.main, opt.slow);
  if (result.events.auto) result.quality = sightGapQuality(result.quality, gap, opt.mode);
  if (auto) result.quality = momentQuality(result.quality, at, others, opt.slow);
  diagMoment(result, c, others, opt);
  const shown = gap || longestGap(c, opt.slow);   // 기준에 못 미쳐도 가운데 가장 긴 빈칸은 남긴다
  diagNote('gap', { hit: Boolean(gap), from: shown && shown.from, to: shown && shown.to, 'real(s)': shown && shown.seconds, toEnd: Boolean(gap && gap.toEnd), 'gapMax(s)': SIGHT_GAP_S, 'tailAfter(s)': TAIL_GAP_AFTER_S });
  return { result, spread };
}

// 고른 순간과 그것을 믿을 근거를 진단 정보에 남긴다: at = 고른 순간 · handAt = 임팩트를 뒤로 옮기기 전 칸(타격은 손이 가장 빠른 때) · shifted = 옮겼나 ·
//  그 칸의 손 속도(m/초, 기준 SWING_HAND_MIN) · 읽을 때마다 고른 순간(영상 초, 기준 MOMENT_SPLIT_S)
function diagMoment({ events, series }, c, others, { slow }) {
  const hand = frameTime(c, events.unshifted);
  const picked = !events.auto ? '직접' : events.noSwing ? '안 고름' : events.byTrunk ? '몸통으로 어림' : '자동';
  diagNote('moment', {
    at: frameTime(c, events.main), handAt: hand, shifted: events.main !== events.unshifted, picked, 'hand(m/s)': series.handSpeed[events.unshifted], 'handMin(m/s)': SWING_HAND_MIN,
    reads: others.map((t) => t.toFixed(2)).join('/') || '(없음)',
    'gap(s)': Math.max(0, ...others.map((t) => Math.abs(t - hand) / slow)), 'gapMax(s)': MOMENT_SPLIT_S,
  });
}

// 네모 안에 사람은 있었지만 감싼 선수는 아니었다 — 다른 사람을 대신 분석하지 않고 그렇게 알린다
const onlyOthers = (result, clip, region) => result.reason === 'noPose' && Boolean(region) && clip.others > 0;

// 우 · 좌는 사용자가 고른 것으로 둔다(이 함수 뒤로는 자동으로 바꾸지 않는다)
export function markHandPicked() { state.handPicked = true; }
export function markModePicked() { state.modePicked = true; state.modeAuto = false; }
// 새 영상 = 새 선수일 수 있다(page-input.js openVideo) — 앞 영상에서 저절로 투수로 바꿨으면 「타자」로 되돌린다(그대로 두면 다음 타격 영상을 투수로 읽는다)
export function resetHandPicked() {
  state.handPicked = false; state.modePicked = false;
  if (state.modeAuto) setMode('bat', false);
}

// 투수 · 타자 고르는 칸을 코드로 바꾼다 · auto = 저절로 바꿨다(새 영상에서 되돌린다)
//  · 폼에서 change 를 보내 실험 측정 · 구위 칸이 따라 바뀐다(계산은 다시 하지 않는다 — app.js changesResult)
function setMode(mode, auto) {
  el.setup.elements.mode.value = mode;
  state.modeAuto = auto;
  el.setup.dispatchEvent(new Event('change'));
}

// 「타자」로 읽은 것(read)이 공을 던지는 사람인가 → 'yes' | 'maybe'(투수로 읽어 pitchConfirmed 로 본다) | 'no'
//  · 사용자가 이 영상에서 투수 · 타자를 고른 적이 있으면 'no'
//  · 타자를 다시 찾아 본 뒤(fromLaterBatter)의 것으로 판단한다 — 타자에게 공을 던져 주는 사람을 먼저 잡은 타격 영상도 타자를 찾으면 그대로 둔다
//  · 기본이 「타자」라 투구 영상만 잘못 들어온다 → 반대(타격 영상을 투수로 둔 채)는 보지 않는다
function pitchClueOf(opt, read) {
  if (state.modePicked || opt.mode !== 'bat') return 'no';
  const input = inputOf(read.read.clip, opt, null);
  return pitchClue(input, analyzeMotion(input));
}

// 'maybe' 영상을 투수로 읽은 것(read)이 투구인가
function pitchConfirmed(opt, read) {
  const input = inputOf(read.read.clip, opt, null);
  return confirmsPitch(input, analyzeMotion(input));
}

// 「타자」로 읽은 것(got)이 투구 영상으로 보이면 투수로 다시 읽는다
//  → { got(쓸 읽기), pitched(투수로 바꿨나), tried(투구인지 보려고 투수로 읽어 봤나) } | null(중단)
//  · 'maybe' 는 투수로 읽은 것이 pitchConfirmed 일 때만 바꾼다 — 그 읽기가 반대 손으로 바꿨으면(otherHand) 그 손으로 본다
//  · 바꾸지 않으면 투수로 읽을 때 고른 네모를 타격 것으로 되돌린다(중단하면 showRead 가 불리지 않아 그대로 남는다)
async function retryAsPitch(opt, got, hz) {
  const clue = pitchClueOf(opt, got.last);
  if (clue === 'no') return { got, pitched: false, tried: false };
  const asPitch = { ...opt, mode: 'pitch' };
  diagNote('pitchTry', { clue });   // 타자로 읽은 것이 투구처럼 보여 투수로 다시 읽는다
  readLabel = clue === 'yes' ? PITCH_READ_TEXT : PITCH_TRY_TEXT;
  const read = await readSettled(asPitch, { ...state.range }, hz, true).catch(unlessLimit('limit'));   // 상한이면 타자로 읽은 것을 그대로 쓴다
  const sure = Boolean(read) && read !== 'limit' && (clue === 'yes' || pitchConfirmed({ ...asPitch, hand: read.hand || asPitch.hand }, read.last));
  if (sure) return { got: read, pitched: true, tried: clue === 'maybe' };
  setRegion(got.last.region, got.last.regionAuto);
  return read ? { got, pitched: false, tried: true } : null;
}

// 다시 읽은 것(read)에서 반대 손이 던진 것으로 보이고(otherHand) 사용자가 이 영상에서 우 · 좌를 고른 적이 없으면 → 반대 손('L' | 'R') | null
//  · 반대 손으로 계산해 그 경고가 없을 때만 바꾼다. 고르는 칸은 analyze() 가 끝까지 읽은 뒤 바꾼다(저장 · 다시 계산이 그 값을 쓴다)
//  · 바꾸면 처음 읽은 것에서 다시 읽기(settle)를 한 번 더 한다 — 다시 읽을 구간이 릴리스로 정해져,
//    읽은 것만 반대 손으로 계산하면 처음부터 좌투로 고른 것과 숫자가 달랐다(2026-12-13). 처음 읽은 것에서는 이 경고가 안 뜨기도 했다
//  · 투수 등 쪽(중계) 영상은 엔진이 좌우를 바꿔 잡아도 이 경고가 난다 — 그래서 상태 글로 알리고 고르는 칸으로 되돌릴 수 있게 한다
//  · 손목이 가려 「반대 손」 안내를 숨긴 읽기도 반대 손이 더 빨랐으면(quality.gloveFaster) 바꾼다
//  · 타격은 준비 자세의 손 위치로 본다(analyze.js batSide · 안내 otherSide) — 옆 · 포수 뒤 영상만. 투수 쪽(앞) 영상의 좌타는 사용자가 골라야 한다
function otherHand(opt, read) {
  if (state.handPicked) return null;
  const warned = (hand) => { const r = analyzeMotion(inputOf(read.read.clip, { ...opt, hand }, null)); return !r.ok || r.quality.gloveFaster || r.quality.notes.some((k) => SWAP_NOTES.includes(k)); };
  const other = opt.hand === 'L' ? 'R' : 'L';
  return warned(opt.hand) && !warned(other) ? other : null;
}
let swappedTo = null;   // analyze() 가 바꾼 손 — 바로 다음 compute()(showRead) 상태 글에 한 번 적고 지운다
const SWAP_NOTES = ['otherHand', 'otherSide'];
const HAND_SWAP_TEXT = {
  pitch: { L: '던지는 손이 반대쪽으로 보여 좌투로', R: '던지는 손이 반대쪽으로 보여 우투로' },
  bat: { L: '준비 자세가 좌타로 보여 좌타로', R: '준비 자세가 우타로 보여 우타로' },
};

// 뽑아 둔 포즈로 지표를 계산해 화면에 올린다. eventIndex = 임팩트 · 릴리스를 직접 정한 프레임(null 이면 자동)
export function compute(eventIndex) {
  const c = state.clip, opt = options(), flipTo = swappedTo;
  swappedTo = null;   // 실패해도 다음 계산에 남지 않게 먼저 지운다
  if (!c) return;
  const { result, spread } = evaluate(c, opt, eventIndex);
  if (!result.ok) {
    clearResult();
    markFailed(c, result.reason);
    noteFail(result, c);
    setStatus(onlyOthers(result, c, state.region) ? NO_WRAPPED_TEXT : FAIL_TEXT[result.reason] || '분석하지 못했어요.', true);
    return;
  }
  state.result = result;
  state.spread = spread;
  // 손목이 실제로 보인 비율 — 기준(WRIST_SEEN_MIN) 미만이면 손 속도 · 릴리스 · 임팩트를 비웠다
  diagNote('wrist', { seen: `${Math.round(result.quality.wristSeen * 100)}%`, min: `${Math.round(WRIST_SEEN_MIN * 100)}%`, hidden: result.quality.notes.includes('wristHidden'), byTrunk: result.events.byTrunk });
  showDiag('diagCopy', false);
  const strays = c.strays ? ` · 선수와 떨어진 곳에 잡힌 ${c.strays}프레임은 뺐어요` : '';
  // 선수를 고르지 않고 분석하면 화면에서 가장 크게 보이는 사람이 잡힌다 → 다른 사람이 잡혔을 때 할 일을 알려 준다
  const blocked = result.quality.notes.includes('blocked');   // 감싸도 못 읽는다 — 찍는 법은 안내 칸에
  const who = blocked ? '' : state.region ? (c.others ? ` · 네모 안의 다른 사람이 잡힌 ${c.others}프레임은 뺐어요` : '') : ' · 다른 사람이 분석됐으면 「선수 고르기」로 감싼 뒤 다시 분석해 주세요';
  // 구간 안에서 화면이 바뀌었으면(카메라 전환) 가장 긴 장면만 분석했다고 알린다
  const cut = c.cuts ? ` · 구간 안에서 화면이 ${c.cuts}번 바뀌어 가장 긴 장면만 분석했어요(구간도 그 장면으로 줄였어요)` : '';
  const two = c.doubled ? ` · 같은 그림을 쓴 칸은 빼고 초당 ${Math.round(c.hz)}프레임으로 계산했어요(「60fps」로 늘린 30fps 영상 등)` : '';
  const flip = flipTo ? ` · ${HAND_SWAP_TEXT[opt.mode][flipTo]} 바꿔 계산했어요(틀렸으면 위에서 다시 골라 주세요)` : '';
  setStatus(`분석 끝 · ${c.frames.length} 프레임 중 ${c.frames.length - c.missing}프레임에서 선수를 찾았어요${flip}${strays}${who}${cut}${two}`);
  renderResult();
  seekToFrame(result.events.main);
}

// 끝까지 읽고도 계산하지 못한 까닭을 읽은 영상에 적는다(null = 지운다) — 중단했거나 아직 안 누른 것과 가린다(page-autoball.js autoNoPlayer)
//  · 실험 측정 칸은 열린 채일 수 있어 폼의 change 로 다시 그리게 한다(setMode 와 같다)
function markFailed(clip, reason) {
  clip.failed = reason;
  el.setup.dispatchEvent(new Event('change'));
}

// 계산하지 못했다 — 까닭과 몸통 · 손목이 보인 비율을 진단 정보에 남기고 복사 버튼을 띄운다
function noteFail(result, c) {
  diagNote('fail', {
    reason: result.reason, frames: c.frames.length, missing: c.missing, others: c.others, cuts: c.cuts,
    ...seenShare(c.frames),
  });
  showDiag('diagCopy', true);
}

// 몸통 4점(analyze.js TORSO — 절반 넘게 보여야 분석한다) · 손목이 보인 프레임 비율. 「사람을 찾지 못했어요」가 몸통 때문인지 손목 때문인지 가린다
function seenShare(frames) {
  const n = frames.length || 1;
  const share = (...joints) => frames.filter((f) => f && visible(f.world, ...joints)).length / n;
  return { torso: share(...TORSO), wristL: share(LM.L_WRIST), wristR: share(LM.R_WRIST) };
}

export function clearResult() {
  showDiag('diagCopy', false);
  openFolder('foldSummary');   // 다음 결과는 「한눈에」부터 보인다
  state.result = null; state.spread = null;
  if (state.clip && state.clip.failed) markFailed(state.clip, null);   // 다시 누른 뒤 중단해도 앞의 까닭이 남지 않게
  clearViews();
  clearLoop();
  el.view3dNote.textContent = '';
  el.results.hidden = true;
  el.saveMsg.textContent = '';
  draw();
}
