// 동작 분석 — 릴리스 · 임팩트 확인 띠
//  · 앱이 고른 순간과 그 앞뒤 프레임을 작은 그림으로 늘어놓는다. 틀렸으면 맞는 그림을 눌러 바로 고친다(「지금 프레임을 릴리스로」와 같은 길)
//  · 규칙으로 못 고치는 투구가 남았다: 투수 바로 뒤에서 찍어 공을 놓는 순간 엔진이 투수 다리 + 포수 상체를 한 사람으로 잇거나,
//    흐려진 팔을 놓쳐 팔을 젖힌 순간을 고른다(투구 42개 중 4개, 2026-12-09). 사람이 한 번 보고 누르면 확실히 고쳐진다
//  · 그림은 따로 띄운 영상에서 뽑는다 — 보고 있는 영상 · 선 그림은 움직이지 않는다
import { el, state, node } from './page.js?v=17';
import { eventName } from './metrics.js?v=9';
import { frameTime } from './timeaxis.js?v=1';
import { cropBox } from './view.js?v=3';
import { SIDE, stripIndexes, offsetText } from './strip-frames.js?v=1';

const SHIFT = 5;           // ◀ ▶ 한 번에 옮기는 프레임 수
const THUMB_H = 160;       // 그림을 그리는 높이(px) — 화면 크기는 CSS 가 정한다
const THUMB_RATIO = 3 / 4; // 그림 가로 / 세로 — 선 사람을 크게 담고 폰에서도 여러 장 들어가게
const WAIT_MS = 3000;      // 영상 준비 · 옮기기를 이만큼까지 기다린다(못 하면 빈 그림)
const LOOK_FOR = { pitch: '공이 손을 떠나는', bat: '배트에 공이 맞는' };
const $ = (id) => document.getElementById(id);

let center = 0;            // 띠 가운데 프레임
let drawing = 0;           // 그리기 차례 번호 — 새로 그리기 시작하면 앞의 그리기는 멈춘다
let onPick = () => {};
let shadow = null;         // 그림을 뽑는 숨은 영상
let shadowReady = null;    // 그 영상이 처음 열리기를 기다리는 약속(여러 번 그려도 같이 기다린다)

// pick(i) = 그 프레임을 릴리스 · 임팩트로 정한다
export function initStrip(pick) {
  onPick = pick;
  $('btnStripPrev').addEventListener('click', () => move(-SHIFT));
  $('btnStripNext').addEventListener('click', () => move(SHIFT));
}

// 결과를 새로 그릴 때마다 부른다 — 영상이 없으면(영상 없이 불러온 기록) 띠를 숨긴다
export function renderStrip() {
  const r = state.result, box = $('mainStrip');
  const usable = Boolean(r && state.clip && el.video.videoWidth);
  box.hidden = !usable;
  if (!usable) { dropShadow(); return; }
  $('mainStripHint').textContent = hintText(r.mode);
  center = r.events.main;
  draw();
}

const hintText = (mode) => `가운데가 앱이 고른 ${eventName(mode)} 순간이에요. ${LOOK_FOR[mode]} 그림이 아니면 맞는 그림을 눌러 주세요.`;

function move(by) {
  const last = state.clip.frames.length - 1;
  center = Math.max(SIDE, Math.min(last - SIDE, center + by));
  draw();
}

function draw() {
  const r = state.result, c = state.clip, main = r.events.main, turn = ++drawing;
  const idx = stripIndexes(center, c.frames.length);
  const cells = idx.map((i) => cell(i, main, r.mode));
  const row = $('mainStripRow');
  row.replaceChildren(...cells.map((x) => x.button));
  centerPicked(row);
  $('btnStripPrev').disabled = idx[0] === 0;
  $('btnStripNext').disabled = idx[idx.length - 1] === c.frames.length - 1;
  // 띠의 모든 프레임에서 선수를 감싸는 같은 네모로 자른다(그림끼리 위치가 같아야 손 · 공 움직임이 보인다)
  const box = cropBox(c.frames, idx[0], idx[idx.length - 1], THUMB_RATIO / (el.video.videoWidth / el.video.videoHeight));
  fill(cells, c, box, turn);
}

// 폰처럼 좁아 다 안 보이면 고른 그림이 가운데 오게 옆으로 민다(scrollIntoView 는 페이지까지 움직여 쓰지 않는다)
function centerPicked(row) {
  const picked = row.querySelector('[aria-current="true"]');
  row.scrollLeft = picked ? picked.offsetLeft - row.offsetLeft - (row.clientWidth - picked.offsetWidth) / 2 : 0;
}

function cell(i, main, mode) {
  const button = node('button', 'mo-strip-cell'), canvas = node('canvas');
  button.type = 'button';
  if (i === main) button.setAttribute('aria-current', 'true');
  button.setAttribute('aria-label', i === main ? `지금 고른 ${eventName(mode)} 순간` : `${Math.abs(i - main)}프레임 ${i < main ? '앞' : '뒤'}을 ${eventName(mode)}로`);
  button.append(canvas, node('span', '', offsetText(i, main)));
  button.addEventListener('click', () => { if (i !== main) onPick(i); });
  return { i, button, canvas };
}

// 숨은 영상을 프레임마다 옮겨 가며 그림을 채운다(차례대로 — 한 영상은 한 번에 한 곳만 갈 수 있다)
async function fill(cells, clip, box, turn) {
  const video = await shadowVideo();
  for (const { i, canvas } of cells) {
    if (turn !== drawing || !video) return;
    const reached = await seekTo(video, frameTime(clip, i));
    if (turn !== drawing) return;
    if (reached) paint(canvas, video, box);   // 못 옮겼으면 빈 그림 — 다른 프레임을 그 이름 밑에 그리면 오히려 틀리게 고른다
  }
}

// 보고 있는 영상과 같은 파일을 숨은 영상으로 연다(파일이 바뀌면 새로) → 못 쓰면 null
async function shadowVideo() {
  const src = el.video.currentSrc || el.video.src;
  if (!src) return null;
  if (!shadow || shadow.dataset.src !== src) {
    dropShadow();
    shadow = Object.assign(document.createElement('video'), { muted: true, playsInline: true, preload: 'auto', src });
    shadow.dataset.src = src;
    shadow.className = 'mo-strip-shadow';
    shadow.setAttribute('aria-hidden', 'true');
    document.body.append(shadow);   // 화면 밖에 붙여 둔다 — 붙이지 않으면 그림을 안 푸는 폰 브라우저가 있다
    shadowReady = waitFor(shadow, 'loadeddata');   // 처음 한 번만 — 옮기는 중에는 readyState 가 잠깐 1 로 내려가니 그걸로 판단하지 않는다
  }
  const video = shadow;
  await shadowReady;
  return video === shadow && video.readyState >= 1 ? video : null;
}

// 숨은 영상을 치운다 — remove 만으로는 영상 풀기 자원이 남는다
function dropShadow() {
  if (!shadow) return;
  shadow.removeAttribute('src');
  shadow.load();
  shadow.remove();
  shadow = null;
  shadowReady = null;
}

// t 로 옮긴다 → 그 프레임이 준비됐으면 true
async function seekTo(video, t) {
  if (Math.abs(video.currentTime - t) < 1e-3 && !video.seeking && video.readyState >= 2) return true;
  const done = waitFor(video, 'seeked');
  video.currentTime = t;
  return done;
}

// 이벤트 한 번을 기다린다 → 왔으면 true, WAIT_MS 가 지나면 false
function waitFor(target, type) {
  return new Promise((resolve) => {
    const finish = (came) => { clearTimeout(timer); target.removeEventListener(type, onEvent); resolve(came); };
    const onEvent = () => finish(true);
    const timer = setTimeout(() => finish(false), WAIT_MS);
    target.addEventListener(type, onEvent);
  });
}

// box(화면 비율 네모) 부분만 그린다
function paint(canvas, video, r) {
  const sx = r.x * video.videoWidth, sy = r.y * video.videoHeight, sw = r.w * video.videoWidth, sh = r.h * video.videoHeight;
  canvas.height = THUMB_H;
  canvas.width = Math.round(THUMB_H * THUMB_RATIO);
  canvas.getContext('2d').drawImage(video, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
}
