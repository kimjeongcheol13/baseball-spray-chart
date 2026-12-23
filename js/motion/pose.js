// 동작 분석 — MediaPipe Pose 엔진 불러오기 · 영상에서 포즈 뽑기 (브라우저 전용)
//  · 엔진(Apache-2.0)은 분석을 처음 누를 때만 받는다(코드 + WASM + 모델). 영상은 기기 안에서만 처리하고 어디로도 보내지 않는다
//  · 버전은 고정한다 — 올릴 때는 여기 한 곳만 바꾼다
//  · 기본은 full · VIDEO 모드. 실제 실내 타격장 스윙 42프레임에서 잰 값(2026-11-22): full 이 heavy 보다 관절을 더 잡았고(평균 28.8 대 22.0개)
//    4배 빨랐다. VIDEO 모드의 손목은 IMAGE 모드의 한 프레임 전보다 같은 프레임에 더 가까워 지연이 없었고, 사람을 찾은 프레임도 많았다(29 대 18).
//    검출 기준을 0.3 으로 낮추면 오히려 덜 찾았다(23프레임) — 기본값(0.5)을 둔다
import { DEFAULT_FPS, fpsFromMediaTimes, snapFps } from './signal.js?v=6';
import { mapToFrame, cropBox } from './view.js?v=13';
import { BOOST, blendResults, clampTo, worthZoom, keepZoomed } from './boost.js?v=1';
import { wholeIn } from './autopick.js?v=19';
import { chooseInRegion, dropStrays, extentOf, selectTrack, frameDiff, isCut, longestShot } from './track.js?v=13';
import { decodeAt, fileFps } from './decode.js?v=11';
import { doubledParity, repeatMask } from './doubles.js?v=3';
import { diagVideo, diagNote, diagError } from './diaglog.js?v=1';
import { untilVisible, flips, watchGpu, gpuLost } from './pause.js?v=2';

// 엔진 · 모델은 저장소 vendor/ 에 넣어 같은 사이트에서 받는다(출처 · 라이선스는 vendor/README.md).
//  CDN 이 바쁘거나 막히면 분석이 시작도 못 했다 — 같은 사이트면 SW 캐시(sw.js VENDOR_CACHE)로 두 번째부터 인터넷 없이 돈다
const VISION = new URL('../../vendor/mediapipe-tasks-vision-1.2.3', import.meta.url).href;
const MODEL_BASE = new URL('../../vendor/mediapipe-pose-landmarker', import.meta.url).href;
const MODELS = {
  full: `${MODEL_BASE}/pose_landmarker_full.task`,
  heavy: `${MODEL_BASE}/pose_landmarker_heavy.task`,
  lite: `${MODEL_BASE}/pose_landmarker_lite.task`,
};
const SEEK_TIMEOUT_MS = 4000;
const PAINT_TIMEOUT_MS = SEEK_TIMEOUT_MS;   // 옮긴 뒤 화면을 다시 그렸다는 신호가 이만큼 안 오면 못 옮긴 것으로 본다(화면이 가려지면 오지 않는다)
const FPS_PROBE_FRAMES = 12;
const FPS_PROBE_TIMEOUT_MS = 1500;

const landmarkers = new Map();   // 모델 이름 → 만들어 둔 엔진(Promise)
const PROBE_GUARD_MS = 8000;   // 후보 한 구간을 읽다 이만큼 더 걸리면 그만둔다
let lastTimestamp = 0;           // 엔진에 넘기는 시각은 계속 커져야 한다(다시 분석해도)

async function build(model, gpuOnly) {
  const before = flips();
  watchGpu();
  const vision = await import(`${VISION}/vision_bundle.mjs`);
  const files = await vision.FilesetResolver.forVisionTasks(`${VISION}/wasm`);
  const options = (delegate) => ({ baseOptions: { modelAssetPath: MODELS[model], delegate }, runningMode: 'VIDEO', numPoses: 1 });
  try {
    return await vision.PoseLandmarker.createFromOptions(files, options('GPU'));
  } catch (e) {
    if (document.hidden || flips() !== before) { await untilVisible(); return build(model, gpuOnly); }   // 폰은 가려진 동안 GPU 를 못 얻을 수 있다 → 돌아와서 다시(CPU 엔진으로 굳지 않게)
    if (gpuOnly) throw e;
    console.warn('[motion] GPU 로 엔진을 만들지 못해 CPU 로 다시 만든다', e);
    return vision.PoseLandmarker.createFromOptions(files, options('CPU'));
  }
}

// model = 'full' | 'lite'. 실패하면 다음에 다시 받을 수 있게 캐시에서 지운다
//  · slot = 같은 모델의 엔진 하나 더(거울 읽기 'mirror'). 엔진은 앞 프레임의 사람 자리를 이어 받으므로 뒤집은 그림은 따로 읽어야 한다
//  · 찾다가 엔진이 한 번 오류를 내면(크기 0 인 영상 등) 그 엔진은 그 뒤로 모든 프레임에 「Graph has errors」를 낸다
//    → 캐시에서 지워 다음 찾기 · 분석은 새 엔진으로 한다. 예전엔 새로고침 전까지 찾기 · 분석이 계속 실패했다(갤럭시 S22, 2026-12-04)
export function loadLandmarker(model, slot = 'main') {
  if (!MODELS[model]) throw new Error('unknown model: ' + model);
  if (gpuLost()) landmarkers.clear();   // GPU 가 끊겼다 — 만들어 둔 엔진은 이제 답을 못 낸다
  const key = model + ':' + slot;
  if (!landmarkers.has(key)) {
    const forget = () => { if (landmarkers.get(key) === pending) landmarkers.delete(key); };
    const pending = build(model, slot === 'mirror').then((lm) => Object.assign(dropOnError(lm, forget), { model }));
    pending.catch(() => landmarkers.delete(key));
    landmarkers.set(key, pending);
  }
  return landmarkers.get(key);
}

// 거울 읽기에 쓸 두 번째 엔진 → 엔진 | null(꺼졌거나 못 만들면 거울 없이 읽는다)
//  · GPU 로만 만든다 — CPU 면 장마다 그쪽을 기다려 몇 배 느려진다
//  · 한 번 못 만들었으면 이 페이지에서는 다시 해 보지 않는다(누를 때마다 거울이 있다 없다 하면 같은 영상의 숫자가 달라진다)
let noTwin = false;
async function twinOf(landmarker) {
  if (!BOOST.mirror || !landmarker.model || noTwin) return null;
  try {
    return await loadLandmarker(landmarker.model, 'mirror');
  } catch (e) {
    noTwin = true;
    console.warn('[motion] 거울 읽기용 엔진을 만들지 못해 거울 없이 읽는다', e);
    return null;
  }
}

// 엔진에 넣을 그림을 좌우로 뒤집어 그리는 도구(다시 쓰는 캔버스 하나) → flip(그림) = 뒤집은 캔버스
function mirrorMaker() {
  const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d');
  return (img) => {
    const w = img.videoWidth || img.width, h = img.videoHeight || img.height;
    if (canvas.width !== w || canvas.height !== h) Object.assign(canvas, { width: w, height: h });
    ctx.setTransform(-1, 0, 0, 1, w, 0);
    ctx.drawImage(img, 0, 0, w, h);
    return canvas;
  };
}

function dropOnError(lm, drop) {
  for (const name of ['detectForVideo', 'detect']) {   // 읽기 · 선수 찾기
    const detect = lm[name].bind(lm);
    lm[name] = (...args) => {
      try {
        return detect(...args);
      } catch (e) {
        drop();
        try { lm.close(); } catch (_) { /* 이미 깨진 엔진 */ }   // GPU 자원을 놓는다(폰에서 쌓이지 않게)
        throw e;
      }
    };
  }
  return lm;
}

// 영상(주소)마다 잰 fps — 한 번 60 으로 재면 그 뒤로는 다시 재지 않고 같은 값을 쓴다
//  · 분석마다 다시 재면, 바쁠 때 잰 값이 달라져(60 · 30) 같은 영상 · 같은 구간인데 숫자가 달라졌다(2026-12-02)
//  · 바쁘면 작게만 나오므로 지금까지 잰 값 중 큰 쪽을 기억하고, 60(최대)이 아니면 다음에 또 잰다
//  · 재는 중이면 그 결과를 함께 기다린다(같은 영상을 두 곳에서 동시에 재지 않게)
const fpsOf = new Map();
export const FPS_CAP = 60;

// 슬로모션 원본은 이 빠르기로 읽는다 — 240 으로 읽은 정답을 솎으면 120 은 대부분 2~5%(deGrom 골반만 19%), 60 은 4~12% 낮았다(투구 5개, 2026-12-10).
//  · 앱 전체 흐름으로 잰 평균 오차: 60fps 파일 골반 39% · 몸통 40% → 240fps 파일을 120 으로 읽으면 15% · 13%. 240 그대로는 폰에서 읽기 시간이 두 배라 120 까지만
const READ_CAP = 120;
const fileFpsOf = new WeakMap();

// 읽을 초당 프레임: 파일(blob)에 적힌 값(readFps), 파일을 못 읽으면 재생으로 잰 값
//  · 재생으로 재는 값은 기기가 바쁘면 작게 나온다(240fps 파일이 50 으로 잡혔다, 2026-12-10) → 파일 값을 먼저 본다
//  · 60 이하도 파일 값을 쓴다. 재생으로 재면 폰이 바쁠 때(엔진을 받는 중) 60fps 영상을 30 으로 재서
//    회전 속도가 통째로 비었다(갤럭시 S22 · 투구 영상 6곳 모두, 2026-12-12). 파일을 못 읽으면(webm 등) 재생으로 잰다
export async function estimateFps(video, blob = null) {
  const filed = await fileFpsOnce(blob);
  const fps = filed ? readFps(filed) : await playedFps(video);
  if (blob) diagVideo('fps', { file: filed || '(못 읽음)', read: fps, from: filed ? '파일' : '재생' });
  return fps;
}
// 파일에 적힌 fps → 읽을 빠르기: 슬로모션(60 의 1.1배 초과)은 반올림해 READ_CAP 까지, 그 밖은 흔한 값(59.94 → 60 · 29.97 → 30)
export const readFps = (filed) => (filed > FPS_CAP * 1.1 ? Math.min(READ_CAP, Math.round(filed)) : snapFps(filed));
// 같은 파일은 한 번만 읽는다(동시에 불러도 하나). 못 읽은 것(null)은 기억하지 않고 다음에 다시 읽는다
//  · 바쁠 때 mp4box 받기가 시간을 넘겨 한 번 실패하면, 그 null 이 남아 240fps 파일을 끝까지 30 으로 읽었다(2026-12-19)
export const fileFpsOnce = (blob) => {
  if (!blob) return Promise.resolve(null);
  if (!fileFpsOf.has(blob)) {
    const read = fileFps(blob).catch(() => null);
    fileFpsOf.set(blob, read);
    read.then((fps) => { if (!fps) fileFpsOf.delete(blob); });
  }
  return fileFpsOf.get(blob);
};

// 파일에 60 보다 빠르다고 적혀 있으면 그 값(반올림 · 상한 없음), 아니면 null — 실험 측정은 이 값 그대로 쓴다(프레임 간격이 범위를 정한다)
export async function fastFileFps(blob) {
  const filed = await fileFpsOnce(blob);
  return filed && filed > FPS_CAP * 1.1 ? Math.round(filed) : null;
}

// 영상 fps 를 추정한다(못 재면 30 — 이때는 기억하지 않고 다음에 다시 잰다)
function playedFps(video) {
  const key = video.currentSrc || video.src;
  const known = fpsOf.get(key);
  if (known instanceof Promise || known === FPS_CAP) return Promise.resolve(known);
  const job = measureSeen(video).then((fps) => {
    const best = Math.max(fps || 0, known || 0);
    if (best && key) fpsOf.set(key, best); else fpsOf.delete(key);
    return best || DEFAULT_FPS;
  }).catch((e) => { console.warn('[motion] fps 를 못 쟀다', e); fpsOf.delete(key); return DEFAULT_FPS; });
  if (key) fpsOf.set(key, job);
  return job;
}

// 재는 동안 화면이 가려졌으면 프레임이 안 나와 못 잰다 → 돌아온 뒤 한 번 더 잰다
async function measureSeen(video) {
  await untilVisible();
  const before = flips(), fps = await measureFps(video);
  if (fps || flips() === before) return fps;
  await untilVisible();
  return measureFps(video);
}

// 잠깐 재생해 프레임 간격을 잰다(못 재면 null). 끝나면 멈춰 둔다
function measureFps(video) {
  if (typeof video.requestVideoFrameCallback !== 'function') return Promise.resolve(null);
  return new Promise((resolve) => {
    const times = [];
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      video.pause();
      resolve(fpsFromMediaTimes(times));
    };
    const onFrame = (now, meta) => {
      if (done) return;
      times.push(meta.mediaTime);
      if (times.length >= FPS_PROBE_FRAMES) finish(); else video.requestVideoFrameCallback(onFrame);
    };
    const timer = setTimeout(finish, FPS_PROBE_TIMEOUT_MS);
    video.requestVideoFrameCallback(onFrame);
    video.play().catch((e) => { console.warn('[motion] fps 추정용 재생이 막혔다', e); finish(); });
  });
}

// 영상을 t 초로 옮기고 그 프레임이 그려질 때까지 기다린다. 제때 못 옮기면 false
//  · 앞에서 던져 둔 옮기기(decodeAndDetect)의 「다 옮겼다」가 늦게 오면 이번 것으로 알고, 옛 그림에서 선수를 골라 같은 영상의 숫자가 가끔 달라졌다
//    (fence_20 13번 중 3번, 2026-12-22) → 아직 옮기는 중(video.seeking)에 온 신호는 앞 것이니 무시하고 진짜 신호를 기다린다
async function seekTo(video, t) {
  await untilVisible();
  let old = 0;   // 무시한 앞 신호 수
  const ok = await new Promise((resolve) => {
    const painted = (ok) => { requestAnimationFrame(() => resolve(ok)); setTimeout(() => resolve(false), PAINT_TIMEOUT_MS); };
    const end = (ok) => { clearTimeout(timer); video.removeEventListener('seeked', onSeeked); painted(ok); };
    const onSeeked = () => { if (video.seeking) old++; else end(true); };
    const timer = setTimeout(() => end(false), SEEK_TIMEOUT_MS);
    video.addEventListener('seeked', onSeeked);
    video.currentTime = t;
  });
  if (old || !ok) diagNote('seek', { t, old, ok });   // ok=false 는 시간이 다 돼 끝났다
  return ok;
}

const RETRY_BELOW = 0.6;   // 한 사람만 찾게 읽었을 때 감싼 선수를 찾은 프레임이 이 비율보다 적고, 다른 사람이 잡힌 프레임이 있으면 여러 사람으로 다시 읽는다
//  · 처음부터 여러 사람을 찾게 하면 한 사람만 있어도 1.7배(31초 → 53초), 세 사람이면 2.4배(30초 → 71초) 느렸다(2026-11-22 측정)
const needsRetry = (pass) => pass.others > 0 && pass.coverage < RETRY_BELOW;
const REGION_POSES = 3;   // 선수를 고른 네모 안에서는 이만큼까지 사람을 찾게 하고, 그중 감싼 사람을 고른다(track.js selectTrack)

// 엔진 결과에서 한 사람을 골라 프레임 하나로 만든다. pick(landmarks 목록) → 고를 번호
const toFrame = (res, region, pick = () => 0) => {
  const i = res.worldLandmarks && res.worldLandmarks.length ? pick(res.landmarks) : -1;
  return i >= 0 ? { world: res.worldLandmarks[i], image: mapToFrame(res.landmarks[i], region) } : { world: null, image: null };
};

// 프레임마다 모아 둔 사람들 중 감싼 선수를 골라 프레임 목록으로 만든다(좌표는 화면 전체 기준으로 되돌린다). shot 밖의 프레임은 보지 않는다
function pickWrapped(found, region, aspect, shot) {
  const picks = selectTrack(found.map((f, k) => (f && k >= shot.from && k <= shot.to ? f.image : [])), aspect);
  return found.map((f, k) => (picks[k] >= 0 ? { world: f.world[picks[k]], image: mapToFrame(f.image[picks[k]], region) } : { world: null, image: null }));
}

// 화면 전환을 알아채는 도구: 프레임을 아주 작게 줄여 직전 프레임과 견준다 → check(그림, k) 이 true 면 화면이 바뀐 것
//  · diffs 를 주면 diffs[k] 에 그 차이를 적는다(같은 그림 두 장 알아채기, doubles.js)
const TINY_W = 32, TINY_H = 18;
function cutWatcher(diffs = null) {
  const canvas = Object.assign(document.createElement('canvas'), { width: TINY_W, height: TINY_H }), ctx = canvas.getContext('2d', { willReadFrequently: true });
  let prev = null;
  return (image, k) => {
    ctx.drawImage(image, 0, 0, TINY_W, TINY_H);
    const now = ctx.getImageData(0, 0, TINY_W, TINY_H).data, diff = prev ? frameDiff(prev, now) : null;
    if (diffs) diffs[k] = diff;
    prev = now;
    return isCut(diff || 0);
  };
}
// 엔진의 추적을 끊는 빈 화면. 화면이 바뀐 뒤에도 엔진은 앞 장면의 사람 자리를 붙잡고 있는다 — 빈 화면을 한 장 넣으면 놓고 새로 찾는다
//  · 중계 영상에서 클로즈업 → 넓은 화면으로 바뀐 뒤 5프레임 동안 화면만 한 가짜 뼈대가 나왔고, 흐린 옛 영상에서는 끝까지 남았다(2026-11-22)
const BLANK = Object.assign(document.createElement('canvas'), { width: 64, height: 36 });
BLANK.getContext('2d').fillRect(0, 0, 64, 36);

const regionAspect = (video, region) => (region.w * video.videoWidth) / (region.h * video.videoHeight);

// (분석 중 미리 보기용) 네모 안의 사람을 프레임마다 이어서 고르는 함수. 네모가 없으면 엔진이 준 첫 사람
//  · 최종 선택은 모든 프레임을 본 뒤 selectTrack 이 다시 한다
function regionPicker(video, region) {
  if (!region) return () => 0;
  const aspect = regionAspect(video, region);
  let prev = null;
  return (people) => {
    const i = chooseInRegion(people, aspect, prev);
    if (i >= 0) prev = extentOf(people[i], aspect);
    return i;
  };
}

const CROP_MAX_SIDE = 1024, CROP_MAX_SCALE = 3;

// 엔진에 넣을 그림: 영역이 없으면 영상 그대로, 있으면 그 부분만 잘라 키운 캔버스(다시 쓰는 캔버스 하나)
//  · 엔진은 화면에서 가장 크게 잡히는 한 사람만 본다. 여러 사람이 나오는 영상(중계 화면의 투수 · 타자 · 포수)에서는 고른 선수 주변만 넣는다
//  · 화면 높이의 14% 로 찍힌 뒤쪽 타자를 이렇게 지정해 33프레임 중 32프레임에서 찾았다(2026-11-22 측정)
//  · img = 차례대로 풀어 읽을 때 넘어오는 프레임(VideoFrame). 없으면 영상 요소. 풀린 프레임은 엔진이 크기를 못 읽어 캔버스로 옮겨 넣는다
function makeSource(video, region) {
  const r = region || { x: 0, y: 0, w: 1, h: 1 };
  const sw = r.w * video.videoWidth, sh = r.h * video.videoHeight;
  const scale = region ? Math.min(CROP_MAX_SCALE, CROP_MAX_SIDE / Math.max(sw, sh)) : 1;
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(sw * scale), height: Math.round(sh * scale) });
  const ctx = canvas.getContext('2d');
  return (img = video) => {
    // 크기 0 인 그림을 넣으면 엔진이 깨져 그 뒤 모든 프레임이 실패한다 → 엔진에 넣기 전에 멈춘다
    if (!video.videoWidth) throw new Error('영상 크기를 아직 모른다');
    if (!region && img === video) return video;
    if (!canvas.width) throw new Error('영상 크기를 아직 모른다');
    ctx.drawImage(img, r.x * video.videoWidth, r.y * video.videoHeight, sw, sh, 0, 0, canvas.width, canvas.height);
    return canvas;
  };
}

// 위치를 옮겨 가며 keys 의 칸을 차례대로 한 장씩 읽는다 → 중단했으면 true. 두 번 옮겨도 제때 안 옮겨진 칸 수는 ctx.late 에 센다
//  · 재생하며 읽지 않는 까닭: 재생 중 멈추고 읽으면 엔진이 가끔 옆 프레임 그림을 받는다(같은 그림이 두 칸에 들어가고, 어느 칸인지는 그때그때 다르다).
//    엔진은 앞 프레임의 추적을 이어 받으므로 한 칸만 어긋나도 뒤가 다 바뀌어, 같은 영상 · 같은 구간을 분석할 때마다 숫자가 달랐다
//    (k1.mp4 0~1.6초 한 페이지 4번: 골반 피크 926 · 61 · 184 · 947°/s → 위치 옮기기만 쓰면 매번 978°/s, 48프레임 5.7초 → 8.7초, 2026-12-01)
// 칸 k 를 읽을 영상 시각: 칸 한가운데(옮겨 읽기 · 차례대로 풀기 모두 이 규칙으로 같은 프레임을 고른다)
const timeOf = (ctx, k) => ctx.start + (k + 0.5) / ctx.hz;

async function seekAndDetect(video, ctx, keys, handle) {
  for (const k of keys) {
    if (ctx.shouldStop && ctx.shouldStop()) return true;
    const t = timeOf(ctx, k);
    if (!(await seekTo(video, t)) && !(await seekTo(video, t))) ctx.late++;   // 제때 안 옮겨졌으면 한 번 더(옆 프레임 그림이 들어가지 않게)
    handle(k);
  }
  return false;
}

// 영상을 차례대로 풀어 keys 의 칸을 읽는다(decode.js)
//  → 중단했으면 true, 이 영상 · 브라우저에서 못 쓰면 null(옮겨 읽기로 읽는다)
//  · 칸마다 실제로 쓰인 프레임의 시각을 handle 에 함께 넘긴다 — 같은 그림을 두 칸이 쓰면 값이 같다(page-analyze.js 가 그 칸을 뺀다)
//  · 화면의 영상은 읽는 동안 가끔(SHOW_EVERY_MS)만 그 자리로 옮겨 둔다
//    — 미리 보기 뼈대가 멈춘 그림 위에 그려지지 않게. 결과에는 쓰지 않는다
const SHOW_EVERY_MS = 250;
async function decodeAndDetect(video, ctx, keys, handle, blob) {
  const times = keys.map((k) => timeOf(ctx, k));
  let shown = 0;
  const each = (k, frame, shownAt) => {
    handle(k, frame, shownAt);
    if (performance.now() - shown < SHOW_EVERY_MS) return;
    shown = performance.now();
    video.currentTime = times[k];
  };
  const result = await decodeAt(blob, video, times, each, { shouldStop: ctx.shouldStop });
  if (result === false) return null;
  if (result === true && times.length) video.currentTime = times[times.length - 1];   // 옮겨 읽기처럼 마지막 칸에 둔다
  return result === 'stopped';
}

// [start, end] 구간을 초당 hz 장씩 읽어 포즈를 뽑는다 → { frames, missing(사람을 못 찾은 장 수), stopped, late(제때 못 옮긴 장 수) }
//  · frames[k] 는 영상 시각 start + k / hz 부근의 포즈. onProgress(읽은 장 수, 전체, frame) · shouldStop() 이 true 면 중단
//  · region = 분석할 선수 영역({ x, y, w, h } 화면 비율). 주면 그 부분만 엔진에 넣고, 좌표는 화면 전체 기준으로 되돌린다
//  · 놓친 프레임만 골라 선수 주변을 잘라 다시 찾지는 않는다 — 찾은 수는 늘지만(28 → 34/42) 뼈대가 38% 작게 잡히는 등
//    위치가 틀려 값이 더 흔들렸다(2026-11-22 측정). 못 찾은 프레임은 못 찾은 채로 두고 신뢰도에 반영한다
//  · blob = 영상 파일. 주면 먼저 차례대로 풀어 읽고(decode.js), 못 쓰거나 도중에 실패하면 옮겨 읽기로 처음부터 다시 읽는다
//  · ① 확대(boost.js): 다 읽은 뒤 찾은 선수만 꼭 맞게 감싼 네모가 지금보다 훨씬 작으면 그 네모로 처음부터 한 번 더 읽는다.
//    같은 사람을 덜 놓치지 않고 읽었을 때만 쓴다(keepZoomed). 두 번째 읽기를 시작하기 전에 onZoom() 을 부른다
//  · degraded = 거울 엔진이나 확대 읽기가 도중에 깨져 요령 없이 읽은 것 — 다시 누르면 숫자가 달라질 수 있어 기억하면 안 된다
export async function samplePoses(video, landmarker, opts) {
  const first = await sampleIn(video, landmarker, opts);
  if (!BOOST.zoom || first.stopped) return first;
  const aspect = video.videoWidth / video.videoHeight;
  const player = dropStrays(first.frames, aspect).frames;   // 한 장만 관중에 붙어도 네모가 커진다
  const box = clampTo(cropBox(player, first.shot.from, first.shot.to, 1 / aspect), opts.region);   // 1 / aspect = 화소가 정사각형인 네모
  if (!worthZoom(box, opts.region)) return first;
  if (opts.onZoom) opts.onZoom();
  const before = flips();
  try {
    const zoomed = await sampleIn(video, landmarker, { ...opts, region: box, cutAt: first.cutAt });
    const read = zoomed.stopped || keepZoomed(zoomed, first, aspect) ? zoomed : first;
    diagNote('zoom', { used: read === zoomed ? '예' : '아니오' });
    return { ...read, degraded: Boolean(first.degraded || zoomed.degraded) };
  } catch (e) {
    if (cutOff(before)) throw e;
    diagError('zoomFail', e, { then: '처음 읽은 것을 씀' });
    return { ...first, degraded: true };
  }
}

const throwIfLost = () => { if (gpuLost()) throw new Error('GPU 가 끊겼다'); };
// 읽는 동안(before = 시작할 때의 flips()) 화면이 가려졌거나 GPU 가 끊겼나 — 그래서 실패했으면 느린 길로 가지 않고 던진다(page-analyze.js 가 새 엔진으로 다시 읽는다)
const cutOff = (before) => flips() !== before || gpuLost();

// 한 네모(region)로 구간을 읽는다 — samplePoses 의 설명 참고
//  · cutAt = 앞선 읽기에서 화면이 바뀐 칸들. 주면 그대로 쓴다 — 잘라 낸 그림만 보면 바뀐 것을 놓치거나 잘못 안다
//  · loadTwin(엔진) → 거울 엔진 | null (테스트는 가짜를 넣는다)
async function sampleIn(video, landmarker, { start, end, hz, region = null, blob = null, cutAt = null, onProgress, onRetry, shouldStop, loadTwin = twinOf }) {
  let twin = await loadTwin(landmarker), twinBroke = false;
  const total = Math.max(0, Math.floor((end - start) * hz));
  const ctx = { start, end, hz, total, shouldStop: () => twinBroke || Boolean(shouldStop && shouldStop()) };
  const aspect = region ? regionAspect(video, region) : 1;
  const shape = region ? aspect : video.videoWidth / video.videoHeight, flip = twin && mirrorMaker();
  // 한 번 읽기: 구간의 프레임을 차례대로 엔진에 넣는다. poses = 한 프레임에서 찾을 사람 수
  //  · ② 거울(boost.js): 한 사람만 찾을 때는 뒤집은 그림도 두 번째 엔진으로 읽어 두 답을 맞춘다
  const readOnce = async (poses, how) => {
    const frames = new Array(total).fill(null), found = region ? new Array(total).fill(null) : null, pick = regionPicker(video, region), source = makeSource(video, region);
    const diffs = new Array(total).fill(null), changed = cutWatcher(diffs), cuts = [];
    const shownAt = new Array(total).fill(null);   // 칸마다 실제로 쓰인 프레임의 시각(차례대로 풀어 읽을 때만)
    const mirror = poses === 1 ? twin : null;
    let done = 0;
    await landmarker.setOptions({ runningMode: 'VIDEO', numPoses: poses });   // 선수 찾기(findPeople)가 IMAGE 로 바꿔 두었을 수 있다
    if (mirror) await mirror.setOptions({ runningMode: 'VIDEO', numPoses: 1 });
    // 거울 엔진에게 묻는다. 깨지면 본 엔진까지 멈추지 않고 이번 읽기만 그만둔다(ctx.shouldStop → readBest 가 거울 없이 다시 읽는다)
    const askTwin = (image) => {
      if (!mirror || twinBroke) return null;
      try {
        return mirror.detectForVideo(image, lastTimestamp);
      } catch (e) {
        twinBroke = true;
        console.warn('[motion] 거울 읽기용 엔진이 깨져 거울 없이 다시 읽는다', e);
        return null;
      }
    };
    // 빈 화면을 넣어 엔진(들)이 붙잡고 있던 사람을 놓게 한다
    const forget = () => { landmarker.detectForVideo(BLANK, lastTimestamp); askTwin(BLANK); };
    const detect = (image) => {
      const res = landmarker.detectForVideo(image, lastTimestamp);
      return mirror && !twinBroke ? blendResults(res, askTwin(flip(image)), shape) : res;
    };
    // 엔진에 넘기는 시각 간격은 언제나 한 칸(1 / hz). 실제로 화면에 나온 간격을 쓰면 기기 속도에 따라 값이 달라진다
    const step = Math.max(1, Math.round(1000 / hz));
    const handle = (k, img, at) => {
      throwIfLost();
      if (typeof at === 'number') shownAt[k] = at;
      lastTimestamp += step;
      const image = source(img);
      const jumped = changed(image, k);   // 네모를 좁혀도 칸마다 불러 둔다(diffs 를 채운다)
      if (cutAt ? cutAt.includes(k) : jumped) {
        forget();   // 추적을 끊는다
        lastTimestamp += 1;
        cuts.push(k);
      }
      const res = detect(image);
      if (found) found[k] = { image: res.landmarks || [], world: res.worldLandmarks || [] };
      frames[k] = toFrame(res, region, pick);
      if (onProgress) onProgress(++done, total, frames[k]);
    };
    video.pause();
    // 앞 분석 · 후보 찾기에서 엔진이 붙잡고 있던 사람을 놓게 하고 시작한다(같은 구간은 몇 번을 읽어도 같은 값이 나오게)
    lastTimestamp += 1;
    forget();
    ctx.late = 0;
    const keys = [...frames.keys()];
    const stopped = how === 'decode'
      ? await decodeAndDetect(video, ctx, keys, handle, blob)
      : await seekAndDetect(video, ctx, keys, handle);
    if (stopped === null) return null;
    throwIfLost();   // 마지막 칸을 읽다 끊겼으면 빈 답이 섞였을 수 있다
    // 화면이 바뀌었으면 가장 긴 장면만 남긴다. 네모가 있으면 모아 둔 사람들 중 감싼 선수만 남긴다
    const shot = longestShot(total, cuts), inShot = (k) => k >= shot.from && k <= shot.to, empty = toFrame({}, null);
    const filled = found ? pickWrapped(found, region, aspect, shot) : frames.map((f, k) => (f && inShot(k) ? f : empty));
    // others = 사람은 찾았지만 감싼 선수가 아니라서 비운 프레임 수(같은 장면 안에서만 센다)
    const others = found ? found.filter((f, k) => f && inShot(k) && f.image.length && !filled[k].world).length : 0;
    const got = filled.filter((f) => f.world).length, length = total ? shot.to - shot.from + 1 : 0;
    diagNote('pass', { how, poses, boxed: Boolean(region), frames: total, found: got, late: ctx.late, cuts: cuts.length });
    // repeat = 「앞 장과 같은 그림」인 칸의 목록(doubles.js) · 두 장씩 든 영상이 아니면 null
    return { frames: filled, missing: filled.length - got, stopped, late: ctx.late, others, cuts: cuts.length, cutAt: cuts, shot,
      coverage: length ? got / length : 0, repeat: repeatMask(diffs), shownAt };
  };

  // 차례대로 풀어 읽기를 먼저 해 보고, 못 쓰거나 도중에 실패하면 옮겨 읽기로 처음부터 읽는다
  const readPass = async (poses) => {
    if (blob) {
      const before = flips();
      try {
        const decoded = await readOnce(poses, 'decode');
        if (decoded) return decoded;
      } catch (e) {
        if (cutOff(before)) throw e;
        diagError('decodeFail', e, { then: '옮겨 읽기로 처음부터 다시 읽음' });
      }
    }
    return readOnce(poses, 'seek');
  };
  // 읽다가 거울 엔진이 깨졌으면 처음부터 거울 없이 다시 읽는다(한 구간에 거울로 읽은 장과 아닌 장을 섞지 않는다)
  const readBest = async (poses) => {
    const read = await readPass(poses);
    if (!twinBroke) return read;
    twin = null; twinBroke = false;
    return { ...await readPass(poses), degraded: true };
  };
  // 먼저 한 사람만 찾게 해서 빠르게 읽는다(대부분은 이것으로 끝난다)
  const first = await readBest(1);
  if (!region || first.stopped || !needsRetry(first)) return first;
  // 엔진이 네모 안의 다른 사람(정면을 본 포수 등)에게 붙은 경우: 여러 사람을 찾게 해서 다시 읽고, 감싼 선수를 더 많이 찾은 쪽을 쓴다
  if (onRetry) onRetry();
  const second = await readBest(REGION_POSES);
  return second.stopped || second.missing <= first.missing ? second : first;
}

// ── 자동 선수 고르기(autopick.js) ─────────────────────────────────
// 영상 시각 t 의 한 프레임에서 사람을 여럿 찾는다 → 조각마다 찾은 관절 목록들(화면 전체 비율 좌표 · 같은 사람이 여러 번 나올 수 있다)
//  · 화면 전체만 보면 작게 찍힌 사람(중계 화면의 타자 · 포수)은 못 찾는다 → 화면을 조각으로도 나눠 키워서 찾는다
//    (Ryu 투구 영상: 화면 전체로는 투수 한 명 → 조각으로 뒤쪽 야수 · 심판까지, 2026-12-03)
//  · 타격 = 3 × 3 조각(SMALL_TILES). 투구 = 2 × 2 조각(BIG_TILES · 멀리서 찍은 영상이면 아주 작은 조각도): 중계 투수는 키가 화면의 0.4 쯤이라 작은 조각(0.4)에선 잘려 빠졌다
//    개발용 투구 27개에서 투수를 고른 수: 작은 조각 24~25 · 큰 조각 27, 엔진을 부르는 수는 절반(20 → 10번). 2026-12-07
//  · 조각에 걸친 사람은 뺀다(autopick.js wholeIn) — 크게 찍힌 사람은 화면 전체로 찾은 쪽이 있다
//  · 조각마다 따로 찾는 IMAGE 모드로 본다(앞 조각의 추적이 안 섞인다) — 같은 프레임은 언제 찾아도 같은 사람들이 나온다.
//    예전엔 VIDEO 모드로 조각마다 빈 화면을 먼저 넣어 추적을 끊었다. 찾은 사람은 같고 시간은 40% 짧다(2026-12-16)
const SCENE_POSES = 4;   // 중계 화면의 투수 · 타자 · 포수 · 심판
// 화면 전체(null) + size 크기 조각들. at = 조각이 놓이는 자리 · 모두 화면 비율 · 서로 겹친다
const tilesOf = (size, at) => [null, ...at.flatMap((y) => at.map((x) => ({ x, y, w: size, h: size })))];
export const SMALL_TILES = tilesOf(0.4, [0, 0.3, 0.6]), BIG_TILES = tilesOf(0.6, [0, 0.4]);
// 멀리서 찍은 영상(투구 · 타격) = 아주 작은 조각(0.3, 5 × 5, 화면 전체 없이). 키가 화면의 0.15 쯤인 투수는 작은 조각(0.4)에서도 작아
//  대부분 못 찾았다(2026-12-16)
export const TINY_TILES = tilesOf(0.3, [0, 0.175, 0.35, 0.525, 0.7]).slice(1);
// 타격 다시 보기 = 중간 조각(0.6, 3 × 3, 화면 전체 없이). 옆에서 찍은 폰 영상의 타자는 키가 화면의 0.45 쯤이라 작은 조각엔 다 안 들어가고,
//  화면 전체로는 앞의 심판만 잡혀 심판을 분석했다(소프트볼 영상 12.33초, 신뢰도 「높음」) → 중간 조각에서 방망이를 쥔 타자가 잡혔다(2026-12-15)
export const MID_TILES = tilesOf(0.6, [0, 0.2, 0.4]).slice(1);
// 타격 다시 보기에 더하는 큰 조각(0.8, 2 × 2, 화면 전체 없이). 포수 뒤 영상의 타자는 키가 화면의 0.67 이라 중간 조각에 다 안 들어가고,
//  화면 전체로는 엔진이 아예 못 잡아 앞의 심판을 분석했다(back_55) → 큰 조각에서 방망이를 쥔 타자가 잡혔다(2026-12-19)
export const LARGE_TILES = tilesOf(0.8, [0, 0.2]).slice(1);
//  · blob(영상 파일)을 주면 화면이 가려져 영상을 옮길 수 없을 때는 그 프레임만 파일에서 풀어 본다(그것도 안 되면 seekTo 가 돌아올 때까지 쉰다)
export async function findPeople(video, landmarker, t, tiles, blob = null) {
  await landmarker.setOptions({ runningMode: 'IMAGE', numPoses: SCENE_POSES });
  video.pause();
  const look = (img) => tiles.flatMap((tile) => {
    throwIfLost();   // 끊긴 엔진은 「아무도 없음」이라고 답할 수 있다
    lastTimestamp += 1;   // IMAGE 모드도 엔진 안의 시각을 한 칸씩 쓴다 — 뒤의 VIDEO 읽기가 그보다 앞선 시각을 넘기면 엔진이 깨진다
    const found = landmarker.detect(makeSource(video, tile)(img)).landmarks || [];
    return found.filter((lm) => !tile || wholeIn(lm)).map((lm) => mapToFrame(lm, tile));
  });
  for (let tries = 0; tries < 2; tries++) {
    const people = blob && document.hidden ? await lookHidden(video, t, blob, look) : null;
    if (people) return people;
    if (await seekTo(video, t)) break;   // 제때 안 옮겨졌으면 한 번 더
  }
  return look();
}

// 가려진 동안: 시각 t 의 프레임을 파일에서 풀어 look 에 준다 → look 의 답 | null(못 풀었다)
async function lookHidden(video, t, blob, look) {
  let people = null;
  try {
    await decodeAt(blob, video, [t], (k, frame) => { people = look(frame); });
    return people;
  } catch (e) {
    diagError('hiddenPick', e, { then: '돌아오면 옮겨서 다시 봄' });
    return null;
  }
}

// ── 같은 그림 두 장 확인(실험 측정 · page-experiments.js) ─────────────
// 영상 시각 t 부터 1/fps 간격으로 몇 장을 풀어 같은 그림이 두 장씩 들었는지 본다 → true | false | null(차례대로 풀 수 없는 영상)
//  · 분석할 때는 읽으면서 같이 잰다(samplePoses 의 repeat · shownAt). 분석하지 않고 실험 측정만 할 때 쓴다
const DOUBLE_PROBE = 30;
export async function looksDoubled(blob, video, fps, t) {
  const diffs = new Array(DOUBLE_PROBE).fill(null), watch = cutWatcher(diffs);
  const times = diffs.map((_, k) => t + (k + 0.5) / fps);
  const done = await decodeAt(blob, video, times, (k, frame) => { watch(frame, k); });
  return done === true ? doubledParity(diffs) !== null : null;
}

// ── 후보 확인(scan.js) ─────────────────────────────────────────
// 영상의 몇 구간에서만 step 초 간격으로 사람을 찾는다 → 구간마다 [{ t, world, image, people }]
//  · poses = 한 장면에서 찾을 사람 수. people = 찾은 사람 모두의 관절(화면 비율 좌표) — image 는 그 첫 사람
//  · tap(t, img) = 엔진에 넣기 전 그 장면의 그림을 받는다(화면 전체 — 장면 같음을 잰다, find-rules.js sceneOf)
//  · 구간마다 빈 화면을 먼저 넣어 앞 구간의 추적을 끊는다. 재생하며 읽는다(멈춘 채 옮기면 화면이 안 바뀌는 브라우저가 있다)
//  · 장면마다 따로 찾는 IMAGE 방식도 시험했지만, 중계처럼 선수가 작은 화면에서 손목을 자주 놓쳐 투구 장면 3곳이 탈락했다(2026-11-23)
//  · video 는 화면의 영상과 다른 숨긴 영상 요소를 넘긴다
//  · blob(영상 파일)을 주면 구간마다 먼저 차례대로 풀어 from + k × step 초를 읽는다(decode.js). 못 쓰면 재생하며 읽는다
//    재생하며 읽으면 그때 넘어오는 프레임이 달라 찾을 때마다 결과가 달랐다(scan.js scanVideo 참고)
//  · keep(장면) = 장면마다 남길 것만 추린다(t 는 꼭 남긴다). 없으면 통째로
//  · onProgress(끝낸 구간 수, 전체) · onFrame() = 장면 하나를 읽을 때마다(긴 구간도 진행 막대가 움직이게)
//  · shouldStop() 이 true 면 장면 사이에서도 멈추고 null
export async function probeWindows(video, landmarker, windows, opts = {}) {
  const { region = null, step = 0.1, poses = 1, tap = null, blob = null, keep = (f) => f, onProgress, onFrame, shouldStop } = opts;
  await landmarker.setOptions({ runningMode: 'VIDEO', numPoses: poses });
  const source = makeSource(video, region), out = [];
  const stopped = () => Boolean(shouldStop && shouldStop());
  const cut = () => { lastTimestamp += 1; landmarker.detectForVideo(BLANK, lastTimestamp); };   // 앞 구간의 추적을 끊는다
  const detect = (t, img) => {
    throwIfLost();
    lastTimestamp += Math.max(1, Math.round(step * 1000));
    if (tap) tap(t, img || video);
    if (onFrame) onFrame();
    const res = landmarker.detectForVideo(source(img), lastTimestamp);
    return keep({ t, ...toFrame(res, region), people: (res.landmarks || []).map((lm) => mapToFrame(lm, region)) });
  };
  for (const [n, w] of windows.entries()) {
    if (stopped()) return null;
    throwIfLost();   // 재생하며 읽다 끊긴 것은 여기서 던진다
    const decoded = blob ? await probeDecoded(video, w, step, blob, { cut, detect, stopped }) : null;
    if (stopped()) return null;
    out.push(decoded || await probePlayed(video, w, step, { cut, detect, stopped }));
    if (stopped()) return null;
    if (onProgress) onProgress(n + 1, windows.length);
  }
  return out;
}

// 후보 구간 하나를 차례대로 풀어 읽는다 → [{ t, … }] 또는 null(못 씀 · 두 번 다 도중 실패 → 재생하며 다시 읽는다)
//  · t 는 고른 시각(재생하며 읽을 때는 실제로 나온 프레임 시각) — 두 길의 t 는 한 프레임까지 다를 수 있다
async function probeDecoded(video, w, step, blob, { cut, detect, stopped }) {
  const times = [];
  for (let k = 0; w.from + k * step <= w.to + 1e-6; k++) times.push(w.from + k * step);
  for (let tries = 0; tries < 2; tries++) {
    const frames = [];
    cut();
    try {
      const each = (k, frame) => { frames.push(detect(times[k], frame)); };
      const result = await decodeAt(blob, video, times, each, { shouldStop: stopped });
      return result === true ? frames : null;
    } catch (e) {
      if (gpuLost()) throw e;
      console.warn('[motion] 차례대로 풀어 후보를 확인하다 실패', e);
    }
  }
  return null;
}

// 후보 구간 하나를 재생하며 읽는다. 기기가 바빠 도중에 끊기면 끊긴 자리부터 이어 읽는다
//  · 그래도 못 읽은 곳은 빈 채로 돌려준다(부른 쪽이 시각을 보고 안다 — find-rules.js unreadOf)
//  · 두 번 잇달아 한 장면도 못 읽으면 그만둔다(멈춘 기기에서 구간마다 몇십 초씩 기다리지 않게)
const RESUME_MAX = 3, EMPTY_MAX = 2;
async function probePlayed(video, w, step, tools) {
  const frames = [];
  let from = w.from, empty = 0;
  for (let k = 0; k <= RESUME_MAX && from <= w.to + 1e-6 && !tools.stopped(); k++) {
    const got = await playAndRead(video, { from, to: w.to }, step, tools);
    frames.push(...got);
    empty = got.length ? 0 : empty + 1;
    if (video.ended || empty >= EMPTY_MAX) break;
    from = (got.length ? got[got.length - 1].t : from) + step;
  }
  return frames;
}

// 구간을 재생하며 step 초마다 멈춰 읽는다 → [{ t, … }] (기다리다 끊기면 거기까지)
//  · 장면을 읽을 때마다 기다리는 시간을 새로 잰다(20초 구간을 폰에서 읽으면 한 번에 정한 시간을 넘겨 뒤가 잘렸다)
async function playAndRead(video, w, step, { cut, detect, stopped }) {
  await seekTo(video, w.from);
  cut();
  const frames = [];
  await new Promise((resolve) => {
    let done = false, next = w.from;
    const finish = () => { if (!done) { done = true; clearTimeout(guard); video.pause(); resolve(); } };
    const wait = () => setTimeout(finish, step * 1000 + PROBE_GUARD_MS);
    let guard = wait();
    const onFrame = (_, meta) => {
      if (done) return;
      if (stopped()) { finish(); return; }
      clearTimeout(guard); guard = wait();
      const t = meta.mediaTime;
      if (t >= next - 1e-3) {
        video.pause();
        frames.push(detect(t));
        next = t + step;
      }
      if (t >= w.to || video.ended) { finish(); return; }
      video.requestVideoFrameCallback(onFrame);
      video.play().catch(finish);
    };
    video.requestVideoFrameCallback(onFrame);
    video.play().catch(finish);
  });
  return frames;
}