// 동작 분석(컴퓨터) — 영상 하나에서 공을 놓는(맞히는) 순간과 선수를 스스로 찾아 읽는다. 화면은 모른다
//  · 고르는 규칙은 모두 scan.js(순간) · autopick.js(선수) · analyze.js(릴리스 · 임팩트)의 것이다. 여기서는 차례만 정한다
//  · 동작 분석 화면(page-analyze.js findMover · findLargest)과 같은 차례다. 그쪽은 화면 상태(page.js)에 묶여 있어 부를 수 없다
//  · source = { video, blob, url, region(사용자가 감싼 네모 | null), slow(몇 배 느린 영상) } · 시각은 모두 영상 초
//  · opt = { mode, hand } · hooks = { say(글자), onProgress(읽은 장, 전체, 프레임), shouldStop() }
//  · 그만두면 null 을 돌려준다
//  · 던지는 손을 바꿔 읽기 · 타석에 늦게 들어온 타자 · 멀리 찍힌 작은 타자(farBatter) 찾기(page-analyze.js)는 하지 않는다 → 사용자가 손을 고르고 선수를 감싼다
import { analyzeMotion, fixedReadRange, RAISE_TO_RELEASE_S } from './analyze.js?v=39';
import { autoRegion, batterRegion, lookTimes, notBatter, pickMover, readAutoBox, shotFromFar } from './autopick.js?v=12';
import { BIG_TILES, FPS_CAP, MID_TILES, SMALL_TILES, TINY_TILES, estimateFps, findPeople, loadLandmarker, probeWindows } from './pose.js?v=37';
import { checkOrder, findMoments, PROBE_STEP_S, probeWindow, scanVideo, VERIFY_RULES, verifyMoment } from './scan.js?v=15';
import { meanRate } from './timeaxis.js?v=1';
import { MAX_RANGE_S, readView } from './twocam-run.js?v=6';

const SHORT_S = 8;     // 이보다 짧은 영상(실제 초)에는 공이 하나뿐이라고 보고 통째로 읽는다
const WHOLE_S = 24;    // 긴 영상에서 움직임으로 못 찾았을 때 통째로 읽어 볼 길이(실제 초)
const NEAR_S = 0.1;    // 읽어 보니 순간이 이보다(실제 초) 멀면 그 앞뒤로 다시 읽는다

// 영상에서 공을 놓는(맞히는) 순간들 → { marks(시각 순), whole(통째로 읽은 관절 — 그대로 써도 될 때만 | null) }
export async function findMarks(source, opt, hooks) {
  const length = source.video.duration / source.slow;
  if (length <= SHORT_S) return markInWhole(source, opt, hooks);
  const marks = await scanMarks(source, hooks);
  if (!marks) return null;
  return marks.length || length > WHOLE_S ? { marks, whole: null } : markInWhole(source, opt, hooks);
}

// 정한 순간 앞뒤의 관절 → { read(twocam-run.js readView), mark }
export async function readFixed(source, opt, mark, hooks) {
  const read = await readPlayer(source, opt, rangeAt(source, mark), hooks);
  return read && { read, mark };
}

// 찾은 순간 앞뒤의 관절 → 같은 모양. 읽어 보니 순간이 다른 자리면 그 앞뒤로 한 번 더 읽는다
//  · 읽은 관절에서 릴리스 · 임팩트를 못 찾았으면 rough: true (받은 mark 를 그대로 쓴다)
//  · whole = findMarks 가 통째로 읽어 둔 것이 있으면 다시 읽지 않고 거기서 잘라 쓴다
export async function readMark(source, opt, mark, hooks, whole) {
  if (whole) return { read: cutRead(whole, rangeAt(source, mark), source.slow), mark };
  const first = await readFixed(source, opt, mark, hooks), event = first && eventIn(first.read, opt, source.slow);
  if (!event) return first && { ...first, rough: true };
  const aim = aimOf(event, source.slow);
  if (Math.abs(aim - mark) <= NEAR_S * source.slow) return { ...first, mark: aim };
  const again = await readFixed(source, opt, aim, hooks), moved = again && eventIn(again.read, opt, source.slow);
  if (!again) return null;
  return moved && !moved.raising ? { ...again, mark: moved.t } : { ...again, mark: aim };
}

// 읽어 둔 관절에서 구간(영상 초)만 남긴다. 공과 상관없는 앞뒤까지 넘기면 3D 맞추기(twocam.js)가 실패했다
function cutRead({ frames, times, ...rest }, { start, end }, slow) {
  const inside = (_, i) => times[i] * slow >= start && times[i] * slow <= end;
  return { ...rest, frames: frames.filter(inside), times: times.filter(inside) };
}

const rangeAt = ({ video, slow }, t) => fixedReadRange(t, { slow, duration: video.duration, maxLen: MAX_RANGE_S });

// ── 순간 ───────────────────────────────────────────────────
// 읽은 관절에서 릴리스 · 임팩트 → { t(영상 초), raising(손이 아직 올라가는 중) } | null
function eventIn({ frames, times, aspect }, { mode, hand }, slow) {
  const found = analyzeMotion({ frames, mode, hand, fps: meanRate(times), times, aspect });
  return found.ok ? { t: times[found.events.main] * slow, raising: found.raising } : null;
}

// 손이 올라가는 중을 잡았으면 릴리스는 그보다 조금 뒤다
const aimOf = ({ t, raising }, slow) => (raising ? t + RAISE_TO_RELEASE_S * slow : t);

// 영상을 통째로 읽어 한 곳을 찾는다(findMarks 와 같은 모양)
//  · 실제 1초에 60장까지만 읽는다 — 넓은 구간을 120 으로 읽으면 추적이 흔들려 틀린 릴리스를 골랐다(page-analyze.js readSettled)
async function markInWhole(source, opt, hooks) {
  const { video, blob, slow } = source, maxHz = FPS_CAP / slow;
  const read = await readPlayer(source, opt, { start: 0, end: video.duration, maxHz }, hooks);
  if (!read) return null;
  const event = eventIn(read, opt, slow), everyFrame = await estimateFps(video, blob) <= maxHz;
  return { marks: event ? [aimOf(event, slow)] : [], whole: event && !event.raising && everyFrame ? read : null };
}

// 긴 영상: 움직임이 솟은 곳을 훑어 찾고, 사람이 손을 빠르게 움직인 곳만 남긴다(page-find.js findMoments_ 와 같은 차례)
async function scanMarks({ video, blob, url, region, slow }, { say, shouldStop }) {
  const scanned = await scanVideo(url, { region, blob, slow, shouldStop, onProgress: (p) => say(`영상을 훑는 중… ${Math.round(p * 100)}%`) });
  if (!scanned) return null;
  const order = checkOrder(findMoments(scanned.samples, scanned.duration, slow));
  if (!order.length) return [];
  const landmarker = await loadLandmarker('full'), windows = order.map((m) => probeWindow(m, slow));
  const onProgress = (done, total) => say(`움직인 곳을 확인하는 중… ${done} / ${total}`);
  const frames = await probeWindows(video, landmarker, windows, { region, blob, step: PROBE_STEP_S * slow, shouldStop, onProgress });
  if (!frames) return null;
  const aspect = video.videoWidth / video.videoHeight;
  const checked = frames.map((list) => verifyMoment(list, aspect, VERIFY_RULES, slow));
  return checked.filter((v) => v.ok && v.at !== null).map((v) => v.at).sort((a, b) => a - b);
}

// ── 선수 ───────────────────────────────────────────────────
// 선수를 골라 구간을 읽는다. 고른 네모에서 선수를 놓쳤으면 화면 전체로 다시 읽는다(autopick.js readAutoBox)
async function readPlayer(source, opt, range, hooks) {
  const read = (region) => readView({ ...source, region }, range, hooks);
  if (source.region) return read(source.region);
  let region = null;
  const { out } = await readAutoBox({
    whole: false,
    pick: async () => { region = await findPlayer(source, opt, range, hooks); return Boolean(region); },
    read: () => read(region),
    missed: (got) => got.others > 0 && !eventIn(got, opt, source.slow),
    clear: () => { region = null; },
    stopped: hooks.shouldStop,
  });
  return out;
}

// 여러 사람 중 선수를 감싼 네모 | null(한 사람뿐 · 못 고름 → 화면 전체로 읽는다)
async function findPlayer(source, opt, range, hooks) {
  hooks.say('선수를 찾는 중…');
  try {
    return await pickPlayer(source, opt, range, hooks);
  } catch (e) {
    console.warn('[motion-pc] 자동 선수 고르기 실패 — 화면 전체로 읽는다', e);
    return null;
  }
}

async function pickPlayer(source, { mode }, range, hooks) {
  const { video } = source, landmarker = await loadLandmarker('full'), hz = await estimateFps(video, source.blob);
  const inFrame = (t) => (Math.floor(t * hz + 1e-6) + 0.4) / hz;   // 프레임 경계면 볼 때마다 앞뒤 그림이 바뀐다(page-analyze.js inFrame)
  const look = (t, tiles) => findPeople(video, landmarker, inFrame(t), tiles);
  const aspect = video.videoWidth / video.videoHeight;
  const found = mode === 'pitch' ? await findPitcher(look, lookTimes(range), aspect, hooks) : await findBatter(look, range.start, aspect);
  return found && found.region;
}

// 투수 = 크게 움직인 사람. 멀리서 찍었으면 더 작은 조각으로도 본다
async function findPitcher(look, times, aspect, { shouldStop }) {
  const lookAll = async (tiles) => {
    const looks = [];
    for (const t of times) if (!shouldStop()) looks.push(await look(t, tiles));
    return looks;
  };
  const looks = await lookAll(BIG_TILES), found = pickMover(looks, aspect);
  if (found || !shotFromFar(looks, aspect)) return found;
  const closer = await lookAll(TINY_TILES);
  return pickMover(closer.map((people, i) => [...people, ...(looks[i] || [])]), aspect);
}

// 타자 = 방망이를 쥔 사람 → 없으면 가장 크게 찍힌 사람
async function findBatter(look, t, aspect) {
  const people = await look(t, SMALL_TILES), first = notBatter(people, aspect);
  const other = first && batterRegion(await look(t, MID_TILES), aspect, first);
  return other || autoRegion(people, aspect);
}
