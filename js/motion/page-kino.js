// 동작 분석 화면 — 「연속 사진 한 장」(키노그램): 준비 동작부터 마무리까지 8장면을 한 장 PNG 에 늘어놓는다
//  · 분석한 영상이면 선수 주변만 잘라 크게, 사진 밑에 임팩트 · 릴리스 기준 시간을 적는다. 분석 안 한 영상은 분석 구간을 화면 전체로
//  · 장면은 따로 띄운 영상에서 뽑는다 — 보고 있는 영상은 움직이지 않는다
import { KINO, spreadIndexes, withMoment, spreadTimes, gridOf, cellAt, kinoLabel } from './kinogram.js?v=1';
import { cropBox } from './view.js?v=12';
import { frameTime } from './timeaxis.js?v=1';
import { download, canSend, send, stampName } from './fileout.js?v=1';
import { focusSpan } from './page-marks.js?v=15';
import { $, el, state, MODE_TEXT } from './page.js?v=42';
import { track } from './usage.js?v=1';

const ui = { make: $('btnKino'), send: $('btnKinoSend'), msg: $('markMsg') };
const FONT = "-apple-system, BlinkMacSystemFont, 'Apple SD Gothic Neo', 'Noto Sans KR', 'Malgun Gothic', sans-serif";
const EVENT = { bat: '임팩트', pitch: '릴리스' };
let made = null;

// 뽑을 장면들 → [{ time(영상 초), label }]
function shots() {
  const span = focusSpan(), r = state.result, c = state.clip;
  if (!span.frames) return spreadTimes(span.from, span.to).map((time) => ({ time, label: `${time.toFixed(2)}초` }));
  return withMoment(spreadIndexes(span.frames.from, span.frames.to), r.events.main).map((i) => ({ time: frameTime(c, i), label: kinoLabel((i - r.events.main) / r.fps, r.events.byTrunk ? '몸통 회전 최고' : EVENT[r.mode]) }));   // 손목이 가려 몸통으로 어림한 순간(analyze.js byTrunk)
}

// 잘라 낼 네모(영상 비율 0~1) — 분석한 영상이면 선수 주변, 아니면 화면 전체
function cropOf() {
  const span = focusSpan(), v = el.video;
  if (!span.frames) return { x: 0, y: 0, w: 1, h: 1 };
  const tall = 0.62 / (v.videoWidth / v.videoHeight);   // 선 사람이 잘 들어가는 세로 긴 칸(px 가로/세로 0.62)
  return cropBox(state.clip.frames, span.frames.from, span.frames.to, tall);
}

const WAIT_MS = 10_000;   // 장면 하나를 이만큼 기다려도 안 오면 그만둔다(영상이 바뀌었거나 못 읽는 영상)

// 숨긴 영상이 name 이벤트를 낼 때까지 — 오류가 나거나 너무 오래 걸리면 실패
function once(v, name) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => done(reject, new Error('timeout')), WAIT_MS);
    const ok = () => done(resolve), bad = () => done(reject, new Error('video'));
    function done(fn, arg) { clearTimeout(timer); v.removeEventListener(name, ok); v.removeEventListener('error', bad); fn(arg); }
    v.addEventListener(name, ok, { once: true });
    v.addEventListener('error', bad, { once: true });
  });
}

// 같은 영상을 숨겨서 열고 use(v) 가 끝나면 치운다 → use 의 값(보고 있는 영상은 움직이지 않는다)
export async function withHiddenVideo(use) {
  const v = Object.assign(document.createElement('video'), { muted: true, playsInline: true, preload: 'auto', src: state.url });
  v.style.cssText = 'position:fixed;left:0;top:0;width:2px;height:2px;opacity:0;pointer-events:none';
  document.body.append(v);
  try {
    await once(v, 'loadeddata');
    return await use(v);
  } finally {
    v.removeAttribute('src'); v.load(); v.remove();
  }
}

// 숨긴 영상을 그 시각으로 옮긴다
export function seekHidden(v, time) {
  v.currentTime = time;
  return once(v, 'seeked');
}

// 숨긴 영상에서 장면마다 그린다
async function paintShots(v, octx, list, crop, grid) {
  const sw = crop.w * v.videoWidth, sh = crop.h * v.videoHeight;
  for (let k = 0; k < list.length; k++) {
    await seekHidden(v, list[k].time);
    const { x, y } = cellAt(k, grid);
    drawCover(octx, v, crop.x * v.videoWidth, crop.y * v.videoHeight, sw, sh, x, y, grid.cellW, grid.cellH);
    caption(octx, list[k].label, x, y, grid);
  }
}

// 칸을 가득 채우게(넘치는 쪽은 가운데를 남기고 자른다)
function drawCover(octx, v, sx, sy, sw, sh, dx, dy, dw, dh) {
  const k = Math.max(dw / sw, dh / sh), cw = dw / k, ch = dh / k;
  octx.drawImage(v, sx + (sw - cw) / 2, sy + (sh - ch) / 2, cw, ch, dx, dy, dw, dh);
}

function caption(octx, text, x, y, grid) {
  if (!text) return;
  octx.font = `700 22px ${FONT}`;
  const tw = octx.measureText(text).width;
  octx.fillStyle = 'rgba(11,13,18,.8)';
  octx.beginPath(); octx.roundRect(x + 8, y + grid.cellH - 40, tw + 20, 32, 16); octx.fill();
  octx.fillStyle = '#ffffff'; octx.textBaseline = 'middle'; octx.textAlign = 'left';
  octx.fillText(text, x + 18, y + grid.cellH - 23);
}

function header(octx, grid) {
  const r = state.result, title = r ? `${MODE_TEXT[r.mode]} 연속 사진` : '연속 사진';
  octx.fillStyle = '#0A0C11'; octx.fillRect(0, 0, grid.width, grid.height);
  octx.fillStyle = '#FF5A36'; octx.beginPath(); octx.arc(24, KINO.head / 2, 6, 0, Math.PI * 2); octx.fill();
  octx.fillStyle = '#F4F6FA'; octx.font = `800 26px ${FONT}`; octx.textBaseline = 'middle'; octx.textAlign = 'left';
  octx.fillText(`SprayLab · ${title}`, 40, KINO.head / 2);
}

async function makeKino() {
  if (!el.video.videoWidth || !state.url) { ui.msg.textContent = '먼저 위에서 영상을 열어 주세요.'; return; }
  ui.make.disabled = true; ui.send.hidden = true;
  ui.msg.textContent = '연속 사진을 만드는 중이에요…';
  track('motion_kinogram', { analyzed: !!state.result });
  try {
    const list = shots(), crop = cropOf(), v = el.video;
    const grid = gridOf(list.length, (crop.w * v.videoWidth) / (crop.h * v.videoHeight));
    const out = Object.assign(document.createElement('canvas'), { width: grid.width, height: grid.height }), octx = out.getContext('2d');
    header(octx, grid);
    await withHiddenVideo((hidden) => paintShots(hidden, octx, list, crop, grid));
    const blob = await new Promise((done) => out.toBlob(done, 'image/png'));
    if (!blob) throw new Error('toBlob');
    made = { blob, name: stampName('sequence', 'png') };
    download(made.blob, made.name);
    ui.send.hidden = !canSend(made.blob, made.name);
    ui.msg.textContent = `연속 사진을 저장했어요(${made.name}).`;
  } catch (e) {
    console.warn('[motion] 연속 사진 실패', e);
    ui.msg.textContent = '연속 사진을 만들지 못했어요. 다시 해 주세요.';
  } finally {
    ui.make.disabled = false;
  }
}

async function sendKino() {
  if (!made) return;
  try { await send(made.blob, made.name); } catch (e) { console.warn('[motion] 보내기 실패', e); ui.msg.textContent = '보내지 못했어요. 내려받은 파일을 직접 보내 주세요.'; }
}

export function startKino() {
  ui.make.addEventListener('click', makeKino);
  ui.send.addEventListener('click', sendKino);
}
