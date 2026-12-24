// 동작 분석 화면 — 여러 파일이 같이 쓰는 것: 화면 요소(el) · 상태(state) · 상태 줄 · 바쁨 표시 · 영상 · 구간 · 글자 상수
//  · app.js 에서 나눈 파일이다. 같은 모듈은 언제나 같은 ?v= 로 불러야 한 벌만 생긴다(상태가 둘로 갈리지 않게)
import { COLOR } from './overlay.js?v=22';
import { createMirror } from './mirror.js?v=17';
import { videoSig, copyNow } from './library.js?v=30';
import { slowOf } from './scan.js?v=31';
import { makeAwake } from './awake.js?v=1';
import { diagNewVideo, diagClear } from './diaglog.js?v=1';
import { onPause } from './pause.js?v=2';
// page-*.js 는 이 파일을 부르지만, 이 파일은 page-*.js 를 부르지 않는다(서로 부르면 ?v= 를 줄줄이 올려야 한다)

export const MAX_RANGE_S = 12;
const PAUSED_TEXT = '일시정지 · 이 화면으로 돌아오면 이어서 해요.';
const RESUMED_TEXT = '이어서 하는 중…';
// 3D 보기 방향: [yaw, pitch, 설명]
export const VIEWS = {
  front: [0, 0, '카메라에서 본 모습이에요. 영상과 같은 방향이에요.'],
  side: [90, 0, '옆에서 본 모습이에요. 깊이는 추정이라 가장 부정확한 방향이에요.'],
  top: [0, 90, '위에서 내려다본 모습이에요. 파란 골반선과 빨간 어깨선이 벌어진 각이 분리각이에요.'],
};
export const MIN_RANGE_S = 0.3;
export const NO_WRAPPED_TEXT = '네모 가운데에서 감싼 선수를 찾지 못했어요(네모 안의 다른 사람은 분석하지 않았어요). 선수가 네모 가운데에 오고 머리부터 발까지 들어가게 다시 감싸 주세요. 카메라에 등을 돌린 구간은 못 찾을 수 있어요.';
export const EXPORT_MAX_WIDTH = 1280;
export const MODE_TEXT = { bat: '타격', pitch: '투구' };
export const ROLE_TEXT = { bat: '타자', pitch: '투수' };
// 저장 목록을 나누는 묶음(이 순서로 보여 준다)
export const GROUPS = [['bat', '타자 (타격)'], ['pitch', '투수 (투구)']];
export const DOWNLOAD_MB = { lite: 20, full: 24, heavy: 45 };   // 엔진(WASM 약 15MB) + 모델
export const HAND_TEXT = { R: '우', L: '좌' };
// 타자는 우타 · 좌타, 투수는 우투 · 좌투
export const sideText = (mode, hand) => HAND_TEXT[hand] + (mode === 'pitch' ? '투' : '타');
export const TILE_COLOR = { pelvisPeak: COLOR.pelvis, trunkPeak: COLOR.trunk };

export const $ = (id) => document.getElementById(id);
// 화면 요소 — 화면 영역별로 묶었다
export const el = {
  // 동기화 · 촬영 점검
  syncMsg: $('syncMsg'), sendVideo: $('sendVideo'), sendVideoWrap: $('sendVideoWrap'), openChecks: $('openChecks'), checks: $('checks'),
  // 영상 넣기 (파일 · 끌어 놓기 · 주소 · 화면 녹화)
  setup: $('setup'), file: $('file'), dropHint: $('dropHint'), dropMsg: $('dropMsg'),
  linkBox: $('linkBox'), linkUrl: $('linkUrl'), link: $('btnLink'), capture: $('btnCapture'), captureMsg: $('captureMsg'),
  // 영상 · 재생
  stageCard: $('stageCard'), stage: $('stage'), video: $('video'), overlay: $('overlay'),
  transport: $('transport'), play: $('btnPlay'), prev: $('btnPrev'), next: $('btnNext'), seek: $('seek'), time: $('timeOut'), rate: $('rate'),
  // 구간 · 순간 찾기 · 선수 고르기
  rangeRow: $('rangeRow'), rangeText: $('rangeText'), start: $('btnStart'), end: $('btnEnd'),
  momentRow: $('momentRow'), momentText: $('momentText'), find: $('btnFind'), momentList: $('momentList'),
  pickRow: $('pickRow'), pick: $('btnPick'), pickClear: $('btnPickClear'), pickText: $('pickText'),
  // 분석 실행
  analyze: $('btnAnalyze'), stop: $('btnStop'), againRow: $('againRow'), again: $('btnAgain'), againNo: $('btnAgainNo'), progress: $('progress'), status: $('status'),
  // 결과
  results: $('results'), title: $('resultTitle'), quality: $('quality'), notes: $('notes'),
  tiles: $('tiles'), insights: $('insights'), refNote: $('refNote'), chart: $('chart'),
  view3d: $('view3d'), view3dNote: $('view3dNote'), view3dCap: $('view3dCap'), viewVideo: $('viewVideo'),
  motion: $('btnMotion'), motionRate: $('motionRate'),
  goPlant: $('btnGoPlant'), goMain: $('btnGoMain'), setMain: $('btnSetMain'), autoMain: $('btnAutoMain'),
  // 저장 · 기록 목록 · 비교
  save: $('btnSave'), image: $('btnImage'), report: $('btnReport'), saveMsg: $('saveMsg'), logList: $('logList'), logEmpty: $('logEmpty'),
  player: $('playerName'), logMsg: $('logMsg'), attachWrap: $('attachWrap'), noVideo: $('noVideo'), attach: $('fileAttach'),
  compareBox: $('compareBox'), compare: $('compare'),
  // 추이 그래프
  trendBox: $('trendBox'), trendEmpty: $('trendEmpty'), trendGroup: $('trendGroup'), trendMetric: $('trendMetric'),
  trendChart: $('trendChart'), trendText: $('trendText'),
  gameBox: $('gameBox'), gamePick: $('gamePick'), gameStats: $('gameStats'), gameWarn: $('gameWarn'),
  spotBox: $('spotBox'), spotTitle: $('spotTitle'), spotHelp: $('spotHelp'), spotChart: $('spotChart'), spotText: $('spotText'),
  // 두 기록 나란히 보기
  duelBox: $('duelBox'), duelNone: $('duelNone'), duelPlay: $('btnDuel'), duelRate: $('duelRate'), duelTime: $('duelTime'),
  duelA: $('duelA'), duelB: $('duelB'), duelVideoA: $('duelVideoA'), duelVideoB: $('duelVideoB'), duelVideos: $('duelVideos'),
  duelNameA: $('duelNameA'), duelNameB: $('duelNameB'),
};
export const ctx = el.overlay.getContext('2d');
export const mirror = createMirror($('viewVideo'));   // 동작 다시 보기의 「영상 + 선」 화면

// 화면 상태 — 모든 page-*.js 가 읽지만, 칸마다 바꾸는 파일은 하나다(아래 묶음 이름의 파일)
//  · 다른 파일은 그 파일의 함수를 불러 바꾼다. tests/motion-state-owner.test.js 가 지킨다
export const state = {
  // page.js — 영상 원본 · 구간
  file: null,          // 지금 영상 { blob, name, size, sig }
  url: null,           // 영상 blob 주소
  range: { start: 0, end: 0 },   // 분석 구간(초)
  // page-input.js — 화면 녹화 · 끌어 놓은 영상 바로 분석
  capture: null,       // 화면 녹화 중일 때 녹화기
  autoRun: false,
  // page-core.js — 선수 고르기 · 뽑아 둔 포즈 · 재생
  region: null,        // 분석할 선수 영역(화면 비율 네모 · 없으면 화면 전체)
  regionAuto: null,    // 네모를 분석 시작 때 자동으로 골랐으면 true (autopick.js) · 사용자가 지웠으면 false(자동으로도 안 고름) · 그 밖 null
  picking: false,      // 선수를 고르는 중
  drag: null,          // 끌고 있는 네모의 두 점
  clip: null,          // 뽑아 둔 포즈 { frames, times(칸마다의 영상 시각 · 초 | null), start, hz, aspect(영상 가로/세로),
                       //            doubled(같은 그림 두 장씩 든 영상), missing(못 찾은 장 수), limited(다시 읽기 상한에 걸렸나), rescued(버린 확대 읽기를 살렸나), seen(읽을 때마다 고른 순간 { mode, hand, t(영상 초) }), strays(엉뚱한 곳이라 뺀 장 수) }
  still: null,         // 영상 없이 볼 때 고른 프레임
  loop: null,          // 동작 반복 재생 구간
  // page-analyze.js — 분석 결과
  result: null,        // analyzeMotion 결과
  spread: null,        // 흔들림 폭(±)
  readStart: 0,
  modePicked: false,
  modeAuto: false,     // 투구 영상으로 보여 저절로 「투수」로 바꿨다 → 새 영상을 열면 「타자」로 되돌린다(page-analyze.js resetHandPicked)   // 사용자가 투수 · 타자를 직접 골랐거나 기록 · 표에서 왔다 → 투구 영상으로 보여도 투수로 바꾸지 않는다(page-analyze.js pitchInstead · 새 영상이면 다시 false)
  handPicked: false,   // 사용자가 우 · 좌를 직접 골랐거나 기록을 불러왔다 → 이 영상에서는 자동으로 바꾸지 않는다(page-analyze.js otherHand · 새 영상이면 다시 false)
  // page.js — 바쁨 표시
  busy: false, stopping: false,
  liveFrame: null,     // 분석 도중 방금 읽은 프레임
  // page-results.js — 결과 그림 · 촬영 점검
  chart: null, view3d: null,
  framing: null,       // 촬영 점검 값(저장할 때 같이 넣는다)
  // page-records.js — 저장한 기록
  restore: null,       // 불러오는 중인 기록 { range, eventIndex, name }
  loadedId: null,      // 지금 불러온 기록 id
  attaching: null,     // 「영상 다시 고르기」로 붙인 영상을 저장할 기록 id
  compare: [],         // 비교할 기록 id 들
  duel: null, duelToken: 0,
  trendMetric: null,   // 사용자가 「내 기록 추이」에서 고른 숫자 — 그 숫자가 없는 선수를 보다 돌아와도 다시 그 숫자로(page-records.js)
};

export function node(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}
export const sec = (t) => `${t.toFixed(2)}초`;

// 촬영 속도 칸이 비면 1(scan.js slowOf)
export function options() {
  const f = new FormData(el.setup);
  return { mode: f.get('mode'), hand: f.get('hand'), slow: slowOf(f.get('slow')), model: f.get('model') };
}

export function setStatus(text, bad = false) {
  el.status.textContent = text;
  el.status.classList.toggle('bad', bad);
}

// 분석 · 찾기 동안 화면이 저절로 꺼지지 않게 한다(awake.js) — awake.set 은 setBusy 에서만 부른다
const awake = makeAwake();
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) awake.resume();
});
onPause((paused) => { if (state.busy) setStatus(paused ? PAUSED_TEXT : RESUMED_TEXT); });   // 가려져도 계속 읽는 중이면 부르지 않는다(pause.js)

// 폰이 다른 앱을 쓰는 동안 이 페이지를 통째로 닫았다 다시 열면 영상도 사라져 이을 수 없다 → 표시를 남겨 다시 열렸을 때 까닭을 알린다
const BUSY_KEY = 'sl_motion_busy';
function markBusy(busy) {
  try { if (busy) sessionStorage.setItem(BUSY_KEY, '1'); else sessionStorage.removeItem(BUSY_KEY); } catch { /* 저장을 막은 브라우저 */ }
}
export function tellReopened() {
  try { if (!sessionStorage.getItem(BUSY_KEY)) return; } catch { return; }
  markBusy(false);
  el.dropMsg.textContent = '분석하던 중에 화면이 새로 고쳐져서 이어서 할 수 없어요. 영상을 다시 골라 처음부터 분석해 주세요.';
}

// 「처음부터 다시 할까요?」 단추를 거둔다(다른 일을 시작했거나 다른 영상을 열었다)
const hideAgain = () => { el.againRow.hidden = true; };

export function setBusy(busy) {
  state.busy = busy;
  markBusy(busy);
  awake.set(busy);
  if (busy) hideAgain();
  state.stopping = false;
  for (const part of [el.setup, el.transport, el.rangeRow, el.pickRow, el.momentRow, el.momentList]) part.inert = busy;
  el.analyze.disabled = busy;
  el.stop.hidden = el.progress.hidden = !busy;
  if (!busy) state.liveFrame = null;
}

// 「중단」 버튼 — 도는 분석 · 찾기가 다음 프레임에서 멈춘다
export function requestStop() {
  state.stopping = true;
}

// 분석 · 찾기 도중 방금 읽은 프레임(화면에 겹쳐 그린다)
export function setLiveFrame(frame) {
  state.liveFrame = frame;
}

// ── 영상 · 구간 ─────────────────────────────────────────────
// ready = 사본 만들기가 끝나면 풀린다(그 뒤 blob 은 메모리 사본) · library.js copyNow
export const fileRef = (file) => {
  const ref = { blob: file, name: file.name, size: file.size, sig: videoSig(file) };
  ref.ready = copyNow(ref, file);
  return ref;
};

// 영상 요소에 파일을 올린다(분석 상태는 건드리지 않는다)
export function showVideo(blob) {
  if (state.url) URL.revokeObjectURL(state.url);
  state.url = URL.createObjectURL(blob);
  el.video.src = state.url;
  el.stageCard.hidden = false;
  el.attachWrap.hidden = true;
  el.noVideo.hidden = true;
}

// 이 영상을 지금 영상으로 쓴다 · ref = fileRef(file) 모양 { blob, name, size, sig }
//  · 고른 파일이면 메모리 사본(ref.ready)이 생긴 뒤 연다. 찾기 · 분석은 state.url 로 숨은 영상을 새로 여는데,
//    안드로이드 사진 선택기의 원본 파일은 10~25초 뒤 못 읽어 그때부터 「영상을 읽지 못함」이 났다(갤럭시 S22, 2026-12-04)
//  · 기다리는 동안 앞 영상은 바로 내린다 — 남겨 두면 「분석 시작」 · 찾기가 앞 영상의 시각과 새 파일을 섞어 읽는다
export function useVideo(ref) {
  hideAgain();
  if (!ref.ready) { state.file = ref; diagNewVideo(ref); showVideo(ref.blob); return; }
  dropVideo();
  state.file = ref;
  diagNewVideo(ref);
  const show = () => { if (state.file === ref) showVideo(ref.blob); };
  ref.ready.then(show, show);   // 사본을 못 만들었으면 원본 그대로 연다
}

// 영상을 내린다(영상 없이 불러온 기록을 볼 때)
export function dropVideo() {
  state.file = null;
  diagClear();
  if (state.url) { URL.revokeObjectURL(state.url); state.url = null; }
  el.video.removeAttribute('src');
  el.video.load();
}

// 분석 구간을 바꾸고 화면 글자도 고친다
export function setRange(range) {
  state.range = { ...range };
  renderRange();
}

export function renderRange() {
  el.rangeText.textContent = `분석 구간 ${sec(state.range.start)} ~ ${sec(state.range.end)}`;
}

// edge = 'start' | 'end' 를 지금 위치로 옮긴다. 구간은 MIN~MAX 길이를 지킨다
export function setRangeEdge(edge) {
  const t = el.video.currentTime, d = el.video.duration, { start, end } = state.range;
  if (edge === 'start') {
    const s = Math.min(t, d - MIN_RANGE_S);
    setRange({ start: s, end: Math.min(Math.max(end, s + MIN_RANGE_S), s + MAX_RANGE_S, d) });
  } else {
    const e = Math.max(t, MIN_RANGE_S);
    setRange({ start: Math.max(Math.min(start, e - MIN_RANGE_S), e - MAX_RANGE_S, 0), end: e });
  }
}

// 점검 · 풀이 문장 목록을 그린다 · lines = [{ tone: 'good' | 'warn' | 'info', text }]
export function renderLines(list, lines) {
  list.replaceChildren(...lines.map((l) => { const li = node('li', '', l.text); li.dataset.tone = l.tone; return li; }));
}
