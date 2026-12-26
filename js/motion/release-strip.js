// 동작 분석 — 릴리스 · 임팩트 확인 띠
//  · 앱이 고른 순간과 그 앞뒤 프레임을 작은 그림으로 늘어놓는다. 틀렸으면 맞는 그림을 눌러 바로 고친다(「지금 프레임을 릴리스로」와 같은 길)
//  · 규칙으로 못 고치는 투구가 남았다: 투수 바로 뒤에서 찍어 공을 놓는 순간 엔진이 투수 다리 + 포수 상체를 한 사람으로 잇거나,
//    흐려진 팔을 놓쳐 팔을 젖힌 순간을 고른다(투구 42개 중 4개, 2026-12-09). 사람이 한 번 보고 누르면 확실히 고쳐진다
//  · 그림은 따로 띄운 영상에서 뽑는다 — 보고 있는 영상 · 선 그림은 움직이지 않는다
import { el, state, node, options } from './page.js?v=55';
import { eventName, momentName } from './metrics.js?v=33';
import { frameTime } from './timeaxis.js?v=1';
import { cropBox } from './view.js?v=16';
import { SIDE, stripIndexes, offsetText, secondsText } from './strip-frames.js?v=1';

const SHIFT = 5;           // ◀ ▶ 한 번에 옮기는 프레임 수
const THUMB_RATIO = 3 / 4; // 그림 가로 / 세로 — 선 사람을 크게 담고 폰에서도 여러 장 들어가게
const WAIT_MS = 3000;      // 영상 준비 · 옮기기를 이만큼까지 기다린다(못 하면 빈 그림)
const LOOK_FOR = { pitch: '공이 손을 떠나는', bat: '배트에 공이 맞는' };
const $ = (id) => document.getElementById(id);
let stripWidth = 0;        // 지금 보이는 띠의 폭 — 「순간 맞추기」 칸이 닫혀 있으면 0

let center = 0;            // 띠 가운데 프레임
let drawing = 0;           // 그리기 차례 번호 — 새로 그리기 시작하면 앞의 그리기는 멈춘다
let onPick = () => {};
let shadow = null;         // 그림을 뽑는 숨은 영상
let shadowReady = null;    // 그 영상이 처음 열리기를 기다리는 약속(여러 번 그려도 같이 기다린다)
let bigFor = null;         // 크게 보기에 다 그린 프레임 — ◀ ▶ 로 띠만 옮길 때는 다시 그리지 않는다

// pick(i) = 그 프레임을 릴리스 · 임팩트로 정한다
export function initStrip(pick) {
  onPick = pick;
  watchStrip();
  new ResizeObserver(drawWhenOpened).observe($('mainStrip'));
  $('btnStripPrev').addEventListener('click', () => move(-SHIFT));
  $('btnStripNext').addEventListener('click', () => move(SHIFT));
}

// 폰: 화면 아래 붙은 저장 줄(motion.css #results > .mo-card.mo-actions)이 띠 · 크게 보기를 가리지 않게,
//  띠가 화면에 보이는 동안은 저장 줄을 제자리(결과 맨 아래)로 돌려보낸다. 컴퓨터에서는 저장 줄이 붙지 않아 아무 일도 없다
function watchStrip() {
  if (!window.IntersectionObserver) return;
  const results = $('results');
  // 화면 아래 140px(저장 줄 높이쯤)을 뺀 곳에 띠가 걸칠 때만 — 띠가 화면 위쪽에만 있어 가릴 일이 없으면 저장 줄은 그대로 붙어 있다
  const opts = { rootMargin: '0px 0px -140px 0px' };
  new IntersectionObserver(([e]) => results.classList.toggle('mo-strip-on', e.isIntersecting), opts).observe($('mainStrip'));
}

// 닫힌 칸에서는 크기를 몰라 흐린 그림이 나온다 → 칸이 열릴 때 그린다(renderStrip 은 이미 열려 있을 때만 바로 그린다)
function drawWhenOpened() {
  const was = stripWidth;
  stripWidth = $('mainStrip').clientWidth;
  if (!stripWidth) drawing++;   // 그리는 중에 칸을 떠났다 — 흐리게 마저 그리지 않고, 다시 열 때 새로 그린다
  if (stripWidth && !was && state.result) draw();
}

// 결과를 새로 그릴 때마다 부른다 — 영상이 없으면(영상 없이 불러온 기록) 띠를 숨긴다
export function renderStrip() {
  const r = state.result, box = $('mainStrip');
  const usable = Boolean(r && state.clip && el.video.videoWidth);
  box.hidden = !usable;
  if (!usable) { dropShadow(); return; }
  $('mainStripHint').textContent = hintText(r);
  showPlantWarn(r);
  center = r.events.main;
  bigFor = null;   // 결과가 새로 나왔다 — 크게 보기를 지우고 다시 그린다
  if (stripWidth) draw();
}

const NO_SWING_HINT = '스윙을 찾지 못해 임팩트를 고르지 않았어요. 가운데는 움직임이 가장 빨랐던 때예요. 스윙이 있으면 배트에 공이 맞는 그림을 눌러 주세요. 그림에 없으면 영상을 그 순간으로 옮기고 「지금 프레임을 임팩트로」를 눌러 주세요.';
// 그림 밑 글자. 임팩트를 고르지 않았으면 가운데를 「고른 순간」이라고 하지 않는다
const labelText = (i, main) => (i === main && state.result.events.noSwing ? '빨랐던 때' : offsetText(i, main));
const hintText = (r) => (r.events.noSwing ? NO_SWING_HINT : `가운데가 앱이 고른 ${momentName(r)} 순간이에요. ${LOOK_FOR[r.mode]} 그림이 아니면 맞는 그림을 눌러 주세요.`);

// 손으로 고른 순간이 앞발 착지와 맞지 않으면 알린다 — 공을 놓는 것 · 배트에 맞는 것은 앞발이 땅에 닿은 뒤다
//  · 착지가 고른 순간 뒤에 있으면(analyze.js plantFor 가 앱이 고른 순간 기준으로 찾은 착지) 몇 초 뒤인지
//  · 투구에서 착지를 아예 못 찾으면(고른 순간 · 앱이 고른 순간 둘 다) 발이 가려졌을 수도 있다고
//  · 타격은 착지를 못 찾아도 알리지 않는다 — 제자리에서 치는(노스텝) 타자는 원래 착지가 없다
const AFTER_PLANT = { pitch: '공은 보통 앞발이 땅에 닿은 뒤에 놓아요', bat: '배트에 공이 맞는 건 보통 앞발이 땅에 닿은 뒤예요' };
function plantWarnText(r) {
  const ev = r.events;
  if (ev.auto) return '';
  if (ev.plant !== null && ev.plant > ev.main) {
    const gap = (frameTime(state.clip, ev.plant) - frameTime(state.clip, ev.main)) / options().slow;
    return `앞발이 고른 순간보다 ${gap.toFixed(3)}초 뒤에 땅에 닿아요. ${AFTER_PLANT[r.mode]} — 더 뒤 그림인지 확인해 주세요.`;
  }
  if (ev.plant === null && r.mode === 'pitch') return `앞발 착지를 찾지 못했어요(발이 가려졌을 수 있어요). ${AFTER_PLANT.pitch} — 착지 뒤 그림인지 확인해 주세요.`;
  return '';
}

function showPlantWarn(r) {
  const warn = $('mainStripWarn'), text = plantWarnText(r);
  warn.hidden = !text;
  warn.textContent = text;
}

function move(by) {
  const last = state.clip.frames.length - 1;
  center = Math.max(SIDE, Math.min(last - SIDE, center + by));
  draw();
}

function draw() {
  const r = state.result, c = state.clip, main = r.events.main, turn = ++drawing;
  const idx = stripIndexes(center, c.frames.length);
  const slow = options().slow;   // 슬로모션이면 영상 시간 ÷ 배속 = 실제 시간(compute 와 같은 칸을 읽는다)
  const cells = idx.map((i) => cell(i, r, (frameTime(c, i) - frameTime(c, main)) / slow));
  const row = $('mainStripRow');
  row.replaceChildren(...cells.map((x) => x.button));
  centerPicked(row);
  $('btnStripPrev').disabled = idx[0] === 0;
  $('btnStripNext').disabled = idx[idx.length - 1] === c.frames.length - 1;
  // 띠의 모든 프레임 + 크게 보는 고른 순간에서 선수를 감싸는 같은 네모로 자른다(그림끼리 위치가 같아야 손 · 공 움직임이 보인다)
  const from = Math.min(idx[0], main), to = Math.max(idx[idx.length - 1], main);
  const box = cropBox(c.frames, from, to, THUMB_RATIO / (el.video.videoWidth / el.video.videoHeight));
  fill([...bigJob(r, c), ...cells], c, box, turn);
}

// 크게 보기: 고른 순간이 바뀌었을 때만 지우고 다시 그린다(지우지 않으면 새 글자 밑에 예전 그림이 남는다) → fill 에 넣을 일 0 · 1개
function bigJob(r, c) {
  const main = r.events.main, big = $('mainStripBig');
  if (bigFor === main) return [];
  big.getContext('2d').clearRect(0, 0, big.width, big.height);
  $('mainStripBigCap').textContent = `지금 ${momentName(r)} · 영상 ${frameTime(c, main).toFixed(3)}초`;
  return [{ i: main, canvas: big, done: () => { bigFor = main; } }];   // 다 그린 뒤에만 표시 — 중간에 끊기면 다음에 다시 그린다
}

// 폰처럼 좁아 다 안 보이면 고른 그림이 가운데 오게 옆으로 민다(scrollIntoView 는 페이지까지 움직여 쓰지 않는다)
function centerPicked(row) {
  const picked = row.querySelector('[aria-current="true"]');
  row.scrollLeft = picked ? picked.offsetLeft - row.offsetLeft - (row.clientWidth - picked.offsetWidth) / 2 : 0;
}

// 가운데 그림(앱이 고른 순간)도 누를 수 있나 — 앱이 못 믿겠다고 한 순간이면 「이 그림이 맞다」고 직접 정할 수 있게
const canConfirm = (r) => r.events.auto && ['noSwing', 'momentSplit', 'sightGap'].some((k) => r.quality.notes.includes(k));

function cell(i, r, dt) {
  const { main } = r.events, ev = eventName(r.mode), confirm = canConfirm(r);
  const button = node('button', 'mo-strip-cell'), canvas = node('canvas');
  button.type = 'button';
  if (i === main) button.setAttribute('aria-current', 'true');
  button.setAttribute('aria-label', i !== main ? `${Math.abs(i - main)}프레임 ${i < main ? '앞' : '뒤'}을 ${ev}로` : confirm ? `이 그림을 ${ev}로` : `지금 고른 ${ev} 순간`);
  button.append(canvas, node('span', '', labelText(i, main)), node('small', '', secondsText(dt)));
  button.addEventListener('click', () => { if (i !== main || confirm) onPick(i); });
  return { i, button, canvas };
}

// 숨은 영상을 프레임마다 옮겨 가며 그림을 채운다(차례대로 — 한 영상은 한 번에 한 곳만 갈 수 있다)
async function fill(cells, clip, box, turn) {
  const video = await shadowVideo();
  for (const { i, canvas, done } of cells) {
    if (turn !== drawing || !video) return;
    const reached = await seekTo(video, frameTime(clip, i));
    if (turn !== drawing) return;
    if (!reached) continue;   // 못 옮겼으면 빈 그림 — 다른 프레임을 그 이름 밑에 그리면 오히려 틀리게 고른다
    paint(canvas, video, box);
    if (done) done();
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

// box(화면 비율 네모) 부분만 화면에 보이는 크기 × 기기 화소 배율로 그린다(폰에서 흐리지 않게)
export function paint(canvas, video, r) {
  const sx = r.x * video.videoWidth, sy = r.y * video.videoHeight, sw = r.w * video.videoWidth, sh = r.h * video.videoHeight;
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round((canvas.clientWidth || 90) * dpr);
  canvas.height = Math.round((canvas.clientHeight || 120) * dpr);
  canvas.getContext('2d').drawImage(video, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
}
