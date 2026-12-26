// 동작 분석 화면 — 「선 그린 영상 저장」: 영상 + 뼈대 선 + 손으로 그은 표시를 한 영상으로 녹화한다(카톡으로 보낼 수 있게)
//  · 보이는 영상을 지금 재생 속도로 한 번 틀면서, 장면마다 새 캔버스에 영상 · 선 · 표시를 겹쳐 그리고 그 캔버스를 녹화한다
//    → 0.25× 로 두고 저장하면 슬로 영상이 된다. 녹화는 (구간 길이 ÷ 재생 속도)만큼 걸린다
//  · 브라우저가 가려진 탭의 재생을 멈추므로, 녹화 중 탭을 가리면 멈추고 다시 하라고 알린다
//  · 녹화 중에는 재생 막대 · 「동작 재생」을 잠그고, 그래도 영상이 멈추면 녹화를 그만둔다
import { canCut, outputSize, bitrateFor, MIN_VIDEO_BYTES } from './cut.js?v=2';
import { chooseMime } from './capture.js?v=1';
import { drawMarks } from './marks-draw.js?v=13';
import { download, canSend, send, stampName, extOf, shareMime } from './fileout.js?v=1';
import { marksScene, focusSpan } from './page-marks.js?v=28';
import { $, el, EXPORT_MAX_WIDTH } from './page.js?v=55';
import { track } from './usage.js?v=1';

const ui = { save: $('btnClipSave'), send: $('btnClipSend'), msg: $('markMsg') };
let made = null, busy = false;

const once = (target, name) => new Promise((resolve) => target.addEventListener(name, resolve, { once: true }));

// 한 장면: 영상 → 뼈대 선(화면의 겹 캔버스) → 손 표시(새로 그려 또렷하게)
function paint(octx, w, h) {
  octx.drawImage(el.video, 0, 0, w, h);
  if (el.overlay.width) octx.drawImage(el.overlay, 0, 0, w, h);
  drawMarks(octx, w, h, marksScene(el.video.currentTime));
}

// 구간을 한 번 틀며 녹화한다 → Blob. 끝까지 못 갔으면 'hidden' · 'stopped' 오류
async function record(span, seconds) {
  const v = el.video, k = Math.min(1, EXPORT_MAX_WIDTH / v.videoWidth);
  const { width: w, height: h } = outputSize(v.videoWidth * k, v.videoHeight * k, Infinity);
  const out = Object.assign(document.createElement('canvas'), { width: w, height: h }), octx = out.getContext('2d');
  v.pause();
  v.currentTime = span.from;
  await once(v, 'seeked');
  const mime = shareMime((m) => MediaRecorder.isTypeSupported(m), chooseMime);
  const stream = out.captureStream(60), bits = { videoBitsPerSecond: bitrateFor(seconds) };   // 길어도 파일이 커지지 않게
  const recorder = new MediaRecorder(stream, mime ? { mimeType: mime, ...bits } : bits);
  const chunks = [];
  recorder.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
  const stopped = once(recorder, 'stop');
  paint(octx, w, h);
  recorder.start();
  let how = 'stopped';
  try {
    how = await playThrough(span, () => paint(octx, w, h));
  } finally {
    recorder.stop();
    await stopped;
    for (const t of stream.getTracks()) t.stop();
  }
  if (how !== 'done') throw new Error(how);
  return new Blob(chunks, { type: recorder.mimeType || mime || 'video/webm' });
}

// 구간 끝까지 틀며 장면마다 draw() → 'done' | 'hidden'(탭이 가려짐) | 'stopped'(누가 멈춤)
//  · 「동작 재생」 되풀이가 처음으로 되돌리면 끝까지 간 것으로 본다
function playThrough(span, draw) {
  const v = el.video;
  return new Promise((resolve) => {
    let over = false, last = v.currentTime;
    const finish = (how) => {
      if (over) return;
      over = true; v.pause();
      document.removeEventListener('visibilitychange', onHide);
      v.removeEventListener('ended', onEnd);
      resolve(how);
    };
    const onHide = () => { if (document.hidden) finish('hidden'); };
    const onEnd = () => finish('done');
    const frame = () => {
      if (over) return;
      draw();
      const t = v.currentTime;
      if (t >= span.to || t < last - 0.05) { finish('done'); return; }
      if (v.paused) { finish('stopped'); return; }
      last = t;
      requestAnimationFrame(frame);
    };
    document.addEventListener('visibilitychange', onHide);
    v.addEventListener('ended', onEnd);
    v.play().then(() => requestAnimationFrame(frame), () => finish('stopped'));
  });
}

const FAIL_TEXT = {
  hidden: '녹화 중에 화면이 가려져 멈췄어요. 이 화면을 띄운 채로 다시 눌러 주세요.',
  stopped: '녹화 중에 영상이 멈춰서 그만뒀어요. 다시 눌러 주세요.',
};

// 녹화하는 동안 영상을 움직이는 단추를 잠근다(끝나면 원래대로 — 분석 중이면 분석이 잠근 그대로)
let before = null;
function lockPlayer(on) {
  const motion = $('btnMotion');
  if (on) { before = { transport: el.transport.inert, motion: motion.disabled }; el.transport.inert = true; motion.disabled = true; return; }
  if (before) { el.transport.inert = before.transport; motion.disabled = before.motion; before = null; }
}

async function saveClip() {
  if (busy) return;
  if (!el.video.videoWidth) { ui.msg.textContent = '먼저 위에서 영상을 열어 주세요.'; return; }
  if (!canCut()) { ui.msg.textContent = '이 브라우저는 영상을 만들지 못해요. 크롬 · 사파리 최신판에서 해 주세요.'; return; }
  const span = focusSpan(), rate = el.video.playbackRate || 1;
  const seconds = (span.to - span.from) / rate;
  busy = true; ui.save.disabled = true; ui.send.hidden = true;
  lockPlayer(true);
  ui.msg.textContent = `영상을 만드는 중이에요… 약 ${Math.ceil(seconds)}초 걸려요. 이 화면을 그대로 두세요.`;
  track('motion_clip_save', { rate });
  try {
    const blob = await record(span, seconds);
    if (blob.size < MIN_VIDEO_BYTES) throw new Error('empty');
    made = { blob, name: stampName('motion', extOf(blob.type)) };
    download(made.blob, made.name);
    ui.send.hidden = !canSend(made.blob, made.name);
    ui.msg.textContent = `영상을 저장했어요(${made.name}).${ui.send.hidden ? '' : ' 「보내기」로 카톡 등에 바로 보낼 수 있어요.'}`;
  } catch (e) {
    console.warn('[motion] 선 그린 영상 저장 실패', e);
    ui.msg.textContent = FAIL_TEXT[e.message] || '영상을 만들지 못했어요. 다시 해 주세요.';
  } finally {
    busy = false; ui.save.disabled = false;
    lockPlayer(false);
  }
}

async function sendClip() {
  if (!made) return;
  try { await send(made.blob, made.name); } catch (e) { console.warn('[motion] 보내기 실패', e); ui.msg.textContent = '보내지 못했어요. 내려받은 파일을 직접 보내 주세요.'; }
}

export function startClipSave() {
  ui.save.addEventListener('click', saveClip);
  ui.send.addEventListener('click', sendClip);
}
