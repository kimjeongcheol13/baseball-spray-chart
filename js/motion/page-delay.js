// 동작 분석 화면 — 지연 거울(레슨용 카메라): 폰 카메라 장면을 몇 초 늦춰 보여 준다
//  · 스윙 · 투구하고 돌아보면 방금 동작이 화면에 나온다. 「멈추고 돌려 보기」로 쌓인 몇 초를 앞뒤로 넘겨 본다
//  · 「방금 5초 분석하기」는 쌓인 장면으로 짧은 영상을 만들어 위의 분석 화면에 연다(만드는 데 5초쯤 걸린다)
//  · 장면은 이 기기 메모리에만 쌓이고, 카메라를 끄면 지운다. 아무 데도 보내지 않는다
//  · 카메라 한 장마다 한 번 쌓는다(requestVideoFrameCallback). 없는 브라우저만 화면 새로 그릴 때마다 쌓는다
import { DELAY, keepSeconds, trimBuffer, frameAt, grabSpan, fpsOf, shrinkSize, waitText } from './delaycam.js?v=1';
import { chooseMime } from './capture.js?v=1';
import { canCut, MIN_VIDEO_BYTES } from './cut.js?v=2';
import { stampName, extOf } from './fileout.js?v=1';
import { reveal } from './folders.js?v=1';
import { openVideo } from './page-input.js?v=88';
import { $, el } from './page.js?v=43';
import { track } from './usage.js?v=1';

const ui = {
  card: $('delayCard'), on: $('delayOn'), sec: $('delaySec'), facing: $('delayFacing'), freeze: $('delayFreeze'), grab: $('delayGrab'),
  view: $('delayView'), scrub: $('delayScrub'), msg: $('delayMsg'),
};
const live = Object.assign(document.createElement('video'), { muted: true, playsInline: true });
const shot = document.createElement('canvas');
const perCameraFrame = 'requestVideoFrameCallback' in HTMLVideoElement.prototype;

// session: 켤 때마다 1씩 오른다 — 기다리는 사이 껐다 켰으면 옛 작업은 결과를 버린다
let stream = null, starting = false, session = 0, buffer = [], frozen = null, raf = 0, shownFrame = null, taking = 0;

const nowS = () => performance.now() / 1000;
const delayS = () => Number(ui.sec.value);
const selfie = () => ui.facing.value === 'user';

// 안내 글은 바뀔 때만 쓴다(화면 읽기 프로그램이 매 장면 읽지 않게)
function say(text) {
  if (ui.msg.textContent !== text) ui.msg.textContent = text;
}

// ── 쌓기 ────────────────────────────────────────────────────
// 카메라 장면 하나를 작은 JPEG 로 쌓는다(이전 장면을 아직 굽는 중이면 건너뛴다)
function take() {
  if (!stream || frozen !== null || taking > 1 || !live.videoWidth) return;
  const t = nowS(), mine = session;
  shot.getContext('2d').drawImage(live, 0, 0, shot.width, shot.height);
  taking++;
  shot.toBlob((blob) => {
    taking--;
    if (!blob || mine !== session) return;
    buffer.push({ t, blob });
    buffer = trimBuffer(buffer, nowS(), keepSeconds(delayS()));
  }, 'image/jpeg', DELAY.quality);
}

function onCameraFrame() {
  if (!stream) return;
  take();
  live.requestVideoFrameCallback(onCameraFrame);
}

// ── 보여 주기 ───────────────────────────────────────────────
// 같은 장면이면 다시 그리지 않는다(번호가 아니라 장면으로 견준다 — 오래된 장면이 빠지면 번호가 밀린다)
async function show(frame) {
  if (!frame || frame === shownFrame) return;
  shownFrame = frame;
  const bmp = await createImageBitmap(frame.blob);
  const c = ui.view, g = c.getContext('2d');
  if (c.width !== bmp.width || c.height !== bmp.height) { c.width = bmp.width; c.height = bmp.height; }
  g.save();
  if (selfie()) { g.translate(c.width, 0); g.scale(-1, 1); }   // 셀카는 거울처럼
  g.drawImage(bmp, 0, 0);
  g.restore();
  bmp.close();
}

function loop() {
  if (!perCameraFrame) take();
  if (frozen === null) {
    const now = nowS(), wait = waitText(buffer, now, delayS());
    say(wait || `${delayS()}초 늦게 보여요 · 초당 ${Math.round(fpsOf(buffer))}장`);
    if (!wait) show(buffer[frameAt(buffer, now - delayS())]);
  }
  raf = requestAnimationFrame(loop);
}

// ── 켜기 · 끄기 ─────────────────────────────────────────────
const unwanted = () => !ui.card.open || document.hidden;

async function openCamera() {
  return navigator.mediaDevices.getUserMedia({
    video: { facingMode: ui.facing.value, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 60 } }, audio: false,
  });
}

async function turnOn() {
  if (starting || stream) return;
  starting = true; ui.on.disabled = true;
  say('카메라를 켜는 중…');
  let got = null;
  try {
    got = await openCamera();
    if (unwanted()) throw new Error('closed');   // 허락을 기다리는 사이 카드를 닫았거나 화면을 떠났다
    live.srcObject = got;
    await live.play();
  } catch (e) {
    if (got) for (const t of got.getTracks()) t.stop();
    live.srcObject = null;
    console.warn('[motion] 카메라를 켜지 못했어요', e);
    say(e.message === 'closed' ? '' : e.name === 'NotAllowedError' ? '카메라를 쓰도록 허락해 주세요(주소창 옆 자물쇠 → 카메라).' : '카메라를 켜지 못했어요.');
    return;
  } finally {
    starting = false; ui.on.disabled = false;
  }
  start(got);
}

function start(got) {
  stream = got; session++;
  Object.assign(shot, shrinkSize(live.videoWidth, live.videoHeight));
  buffer = []; shownFrame = null; frozen = null;
  setRunning(true);
  track('motion_delay_on', { delay: delayS(), facing: ui.facing.value });
  if (perCameraFrame) live.requestVideoFrameCallback(onCameraFrame);
  raf = requestAnimationFrame(loop);
}

function turnOff() {
  cancelAnimationFrame(raf); raf = 0;
  if (stream) for (const t of stream.getTracks()) t.stop();
  stream = null; session++;
  live.srcObject = null; buffer = []; frozen = null; shownFrame = null;
  setRunning(false);
  say('');
}

function setRunning(on) {
  ui.on.textContent = on ? '카메라 끄기' : '카메라 켜기';
  ui.freeze.disabled = ui.grab.disabled = !on;
  ui.facing.disabled = on;
  ui.view.hidden = !on;
  setFrozen(null);
}

// ── 멈추고 돌려 보기 ────────────────────────────────────────
function setFrozen(at) {
  frozen = at;
  ui.scrub.hidden = at === null;
  ui.freeze.textContent = at === null ? '멈추고 돌려 보기' : '다시 늦춰 보기';
  if (at === null) return;
  ui.scrub.max = String(buffer.length - 1);
  ui.scrub.value = String(Math.max(0, frameAt(buffer, at - delayS())));
  say('막대를 끌어 앞뒤 장면을 봐요.');
}

const toggleFreeze = () => setFrozen(frozen === null ? nowS() : null);

// ── 방금 장면 분석하기 ──────────────────────────────────────
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// 쌓인 장면을 원래 간격대로 캔버스에 다시 그리며 녹화한다 → File
//  · 화면이 가려지면 타이머가 1초에 한 번으로 느려져 간격이 틀어진다 → 그만두고 'hidden' 오류
async function framesToFile(frames) {
  const first = await createImageBitmap(frames[0].blob);
  const c = Object.assign(document.createElement('canvas'), { width: first.width, height: first.height }), g = c.getContext('2d');
  g.drawImage(first, 0, 0);   // 녹화 시작 때 이미 그림이 있게
  first.close();
  const mime = chooseMime((m) => MediaRecorder.isTypeSupported(m)), out = c.captureStream(60);
  const rec = new MediaRecorder(out, mime ? { mimeType: mime } : {}), chunks = [];
  rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
  const stopped = new Promise((r) => rec.addEventListener('stop', r, { once: true }));
  rec.start();
  let hidden = false;
  try {
    hidden = await replay(frames, g);
    await sleep(100);
  } finally {
    rec.stop();
    await stopped;
    for (const t of out.getTracks()) t.stop();
  }
  if (hidden) throw new Error('hidden');
  const type = rec.mimeType || mime || 'video/webm';
  return new File(chunks, stampName('camera', extOf(type)), { type });
}

// 장면들을 찍힌 간격대로 그린다 → 중간에 화면이 가려졌으면 true
async function replay(frames, g) {
  const t0 = performance.now();
  for (const f of frames) {
    if (document.hidden) return true;
    const bmp = await createImageBitmap(f.blob);
    const wait = (f.t - frames[0].t) * 1000 - (performance.now() - t0);
    if (wait > 0) await sleep(wait);
    g.drawImage(bmp, 0, 0);
    bmp.close();
  }
  return document.hidden;
}

function grabFailed(e) {
  console.warn('[motion] 지연 거울 영상 만들기 실패', e);
  say(e.message === 'hidden' ? '만드는 중에 화면이 가려져 멈췄어요. 이 화면을 띄운 채로 다시 눌러 주세요.' : '영상을 만들지 못했어요. 다시 해 주세요.');
  ui.grab.disabled = !stream;
}

async function grab() {
  if (!canCut()) { say('이 브라우저는 영상을 만들지 못해요.'); return; }
  const end = frozen === null ? nowS() : frozen, frames = grabSpan(buffer, end, DELAY.grabS);
  if (frames.length < 10) { say('아직 장면이 모자라요. 몇 초 뒤에 다시 눌러 주세요.'); return; }
  const mine = session;
  setFrozen(end);
  ui.grab.disabled = true;
  say(`방금 ${DELAY.grabS}초를 영상으로 만드는 중이에요… 이 화면을 그대로 두세요.`);
  track('motion_delay_grab');
  let file;
  try {
    file = await framesToFile(frames);
    if (file.size < MIN_VIDEO_BYTES) throw new Error('empty');
  } catch (e) { grabFailed(e); return; }
  if (mine !== session) return;   // 만드는 사이 카메라를 껐다 켰다 — 새로 켠 카메라를 끄지 않는다
  turnOff();
  ui.card.open = false;
  openVideo(file);
  reveal(el.stageCard);
}

export function startDelay() {
  const supported = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
  ui.on.disabled = !supported;
  if (!supported) say('이 브라우저에서는 카메라를 쓸 수 없어요. 주소가 https 인지 확인해 주세요.');
  ui.grab.textContent = `방금 ${DELAY.grabS}초 분석하기`;
  ui.sec.replaceChildren(...DELAY.choices.map((s) => Object.assign(document.createElement('option'), { value: String(s), textContent: `${s}초`, selected: s === 3 })));
  ui.on.addEventListener('click', () => (stream ? turnOff() : turnOn()));
  ui.freeze.addEventListener('click', toggleFreeze);
  ui.scrub.addEventListener('input', () => show(buffer[Number(ui.scrub.value)]));
  ui.grab.addEventListener('click', grab);
  ui.card.addEventListener('toggle', () => { if (!ui.card.open && stream) turnOff(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden && stream) turnOff(); });
  setRunning(false);
}
