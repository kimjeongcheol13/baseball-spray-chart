// 동작 분석(컴퓨터 전용 · motion-pc.html) — 두 대로 찍은 영상을 골라 같은 순간에 멈추고 3D 로 합친다
//  · 폰 화면(motion.html)과 상태를 나누지 않는다. 기록에 저장한 영상을 꺼내 쓰기만 하고, 저장하지는 않는다(엑셀로만 내려받는다)
import { settleDuration } from './capture.js?v=1';
import { drawOverlay } from './overlay.js?v=14';
import { hideResult, showResult } from './pc-result.js?v=3';
import { readPlayers, samePerson } from './players.js?v=1';
import { accountVideos, localVideos, openSaved } from './saved.js?v=1';
import { setSlow } from './slow.js?v=1';
import { hasSession } from './sync.js?v=7';
import { measurePair, nearest, readView } from './twocam-run.js?v=4';

const $ = (id) => document.getElementById(id);
const STEP_S = 1 / 60;            // ◀ ▶ 한 번에 옮기는 시간(영상 초)
const MIN_BOX = 0.05;             // 이보다 작게 끈 네모는 잘못 누른 것으로 본다(화면 비율)
const HEIGHT_CM = [100, 220];
const BAD_VIDEO = '이 영상은 열 수 없어요. 다른 형식(mp4)으로 바꿔 주세요.';
const EVENT_TEXT = { pitch: '공을 놓는 순간', bat: '공이 맞는 순간' };

const cameras = [createCamera($('camA')), createCamera($('camB'))];
const form = $('pcSetup');
let running = false, stopAsked = false;

const options = () => ({ mode: form.mode.value, hand: form.hand.value, heightCm: Number(form.height.value) });

function say(text, bad = false) {
  $('pcMsg').textContent = text;
  $('pcMsg').classList.toggle('bad', bad);
}

// ── 영상 칸 하나 ─────────────────────────────────────────────
function createCamera(root) {
  const find = (selector) => root.querySelector(selector), video = find('video'), canvas = find('canvas'), seek = find('[type="range"]');
  const cam = { root, video, canvas, blob: null, url: null, region: null, read: null, drag: null, want: null, saved: '' };   // saved = 지금 연 것이 저장한 영상이면 그 기록 id
  cam.slowPick = find('[data-slow]');
  cam.savedPick = find('[data-saved]');
  cam.slow = () => Number(cam.slowPick.value);
  // 옮기는 중이면 마지막에 부른 시각만 기억했다가 끝난 뒤 간다(재생할 때 그림이 멎지 않게)
  const move = () => { if (cam.want !== null && !video.seeking) { video.currentTime = cam.want; cam.want = null; } };
  cam.seek = (t) => { cam.want = Math.max(0, Math.min(video.duration || 0, t)); move(); };
  video.addEventListener('seeked', move);
  find('[type="file"]').addEventListener('change', (e) => {
    const file = e.target.files[0];
    e.target.value = '';   // 비워 두어야 같은 파일을 다시 골라도 열린다
    if (file) openFile(cam, file);
  });
  cam.savedPick.addEventListener('change', (e) => { e.stopPropagation(); useSaved(cam); });   // 폼까지 올라가면 「불러오는 중」 글자가 지워진다
  video.addEventListener('loadedmetadata', async () => {
    const { url } = cam, found = await settleDuration(video);   // 브라우저로 녹화한 영상은 길이가 비어 있다
    if (url !== cam.url) return;
    if (!found || !video.videoWidth) { say(BAD_VIDEO, true); return; }   // 폭 0 = 소리만 풀린 영상
    seek.max = video.duration;
    root.style.setProperty('--ar', video.videoWidth / video.videoHeight);
    root.classList.add('ready');
  });
  video.addEventListener('error', () => { if (cam.blob) say(BAD_VIDEO, true); });
  video.addEventListener('timeupdate', () => { seek.value = video.currentTime; find('output').textContent = `${video.currentTime.toFixed(2)}초`; });
  seek.addEventListener('input', () => cam.seek(Number(seek.value)));
  for (const b of root.querySelectorAll('[data-step]')) b.addEventListener('click', () => cam.seek(video.currentTime + Number(b.dataset.step) * STEP_S));
  cam.slowPick.addEventListener('change', forget);
  attachBox(cam);
  return cam;
}

// 컴퓨터에 있는 파일. 저장한 영상을 보던 중이면 그 영상의 촬영 속도가 남지 않게 되돌린다
function openFile(cam, file) {
  if (cam.saved) setSlow(cam.slowPick, 1);
  openVideo(cam, file, '');
}

// saved = 저장한 영상이면 그 기록 id, 컴퓨터 파일이면 ''
function openVideo(cam, blob, saved) {
  if (cam.url) URL.revokeObjectURL(cam.url);
  Object.assign(cam, { blob, url: URL.createObjectURL(blob), region: null, want: null, saved });
  cam.savedPick.value = saved;
  cam.root.classList.remove('ready');   // 새 영상의 길이를 알 때까지
  cam.video.src = cam.url;
  forget();
  showPair();
}

// ── 저장한 영상 ──────────────────────────────────────────────
const SAVED_NOTE = {
  out: '동작 분석에서 저장한 영상을 바로 고를 수 있어요. 폰에서 저장한 영상도 보려면 폰과 이 컴퓨터 모두 SprayLab 앱에서 로그인해 주세요.',
  busy: '폰에서 보낸 영상을 찾는 중…',
  in: '동작 분석에서 저장한 영상을 바로 고를 수 있어요. 폰 영상은 저장할 때 「영상도 다른 기기로 보내기」를 켠 것만 나와요.',
  fail: '저장한 영상을 모두 불러오지 못했어요. 인터넷 연결을 확인하고 새로고침해 주세요.',
};
let saved = [];

const savedLabel = (e) => [e.name || '이름 없음', new Date(e.at).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' }),
  e.local ? e.video.name : '내 계정에서 받기'].join(' · ');

function savedGroup(mode, label) {
  const group = document.createElement('optgroup');
  group.label = label;
  group.append(...saved.filter((e) => e.mode === mode).map((e) => new Option(savedLabel(e), e.id)));
  return group;
}

// 두 칸의 목록을 다시 채운다(이미 고른 것은 그대로 둔다)
function showSaved(list) {
  $('pcStuck')?.remove();   // 새로고침 안내(motion-pc.html)는 목록이 안 뜰 때만 쓴다
  saved = list;
  for (const { savedPick } of cameras) {
    const picked = savedPick.value;
    const groups = [savedGroup('pitch', '투수'), savedGroup('bat', '타자')].filter((g) => g.children.length);
    savedPick.replaceChildren(new Option(list.length ? `${list.length}개 중에서 고르기` : '저장한 영상이 없어요', ''), ...groups);
    savedPick.value = list.some((e) => String(e.id) === picked) ? picked : '';
    savedPick.disabled = !list.length;
  }
  showPair();
}

async function loadSaved() {
  const note = (key) => { $('pcSavedNote').textContent = SAVED_NOTE[key]; };
  try {
    showSaved(await localVideos());
    note(hasSession() ? 'busy' : 'out');
    const all = hasSession() ? await accountVideos() : null;
    if (all) showSaved(all);
    note(all ? 'in' : 'out');
  } catch (e) {
    console.warn('[motion-pc] 저장한 영상 목록을 읽지 못함', e);
    if (!saved.length) showSaved([]);
    note('fail');
  }
}

// 고른 기록의 영상을 열고, 저장할 때의 동작 · 방향 · 촬영 속도를 맞춘다
async function useSaved(cam) {
  const entry = saved.find((e) => String(e.id) === cam.savedPick.value);
  if (!entry) { cam.savedPick.value = cam.saved; return; }
  lockInputs(true);
  $('pcRun').disabled = true;
  say('저장한 영상을 불러오는 중…');
  try {
    const { blob, slow } = await openSaved(entry);
    setSlow(cam.slowPick, slow);
    form.mode.value = entry.mode;
    form.hand.value = entry.hand;
    showEventText();
    openVideo(cam, blob, String(entry.id));
  } catch (e) {
    console.warn('[motion-pc] 저장한 영상을 열지 못함', e);
    cam.savedPick.value = cam.saved;   // 화면에는 앞 영상이 그대로 있다
    say('저장한 영상을 불러오지 못했어요. 인터넷 연결을 확인하고 다시 골라 주세요.', true);
  } finally {
    lockInputs(false);
    $('pcRun').disabled = false;
  }
}

// 두 칸에 연 것이 모두 저장한 영상이면 그 기록 둘, 아니면 null
function savedPair() {
  const pair = cameras.map((cam) => saved.find((e) => String(e.id) === cam.saved));
  return pair.every(Boolean) && pair[0] !== pair[1] ? pair : null;
}

// 두 기록을 나란히 놓는 화면(motion.html 「비교」)으로 가는 버튼. 비교는 투수끼리 · 타자끼리만 된다 → 못 하면 ''
function compareLink() {
  const pair = savedPair();
  if (!pair || pair[0].mode !== pair[1].mode) return '';
  const href = `motion.html#compare=${pair[0].id},${pair[1].id}`;
  return Object.assign(document.createElement('a'), { className: 'mo-btn', href, target: '_blank', textContent: '두 영상 비교하러 가기' });
}

// 이름이 다른 두 선수를 골랐으면 알린다. 같은 선수를 다른 이름으로 저장했을 수 있어 분석을 막지는 않는다
function showPair() {
  const pair = savedPair(), box = $('pcPair');
  box.hidden = !pair || !pair[0].name || !pair[1].name || samePerson(readPlayers(), pair[0].name, pair[1].name);
  if (box.hidden) return;
  box.replaceChildren(`「${pair[0].name}」 · 「${pair[1].name}」 서로 다른 선수의 영상은 3D 로 합칠 수 없어요. 같은 선수면 그대로 분석해도 돼요. `, compareLink());
}

const lockInputs = (on) => { $('pcInputs').inert = on; };

// 조건이 바뀌면 앞 결과를 치운다
function forget() {
  for (const cam of cameras) { cam.read = null; paint(cam, null); }
  hideResult();
  say('');
}

// 영상 위: 잡은 뼈대 또는 선수를 감싼 네모
function paint(cam, frame) {
  const { canvas, video } = cam, w = canvas.width = video.videoWidth || 16, h = canvas.height = video.videoHeight || 9, ctx = canvas.getContext('2d');
  drawOverlay(ctx, w, h, { frame, hand: form.hand.value, labels: false });
  const box = cam.drag || (frame ? null : cam.region);
  if (!box) return;
  ctx.strokeStyle = '#FF5A36';
  ctx.lineWidth = Math.max(2, w / 300);
  ctx.strokeRect(box.x * w, box.y * h, box.w * w, box.h * h);
}

// 끌어서 선수를 감싼다(그냥 누르면 지운다)
function attachBox(cam) {
  const { canvas } = cam;
  const at = (e) => {
    const r = canvas.getBoundingClientRect(), part = (v) => Math.max(0, Math.min(1, v));
    return { x: part((e.clientX - r.left) / r.width), y: part((e.clientY - r.top) / r.height) };
  };
  let start = null;
  canvas.addEventListener('pointerdown', (e) => { if (running || !cam.blob) return; start = at(e); canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', (e) => {
    if (!start) return;
    const p = at(e);
    cam.drag = { x: Math.min(p.x, start.x), y: Math.min(p.y, start.y), w: Math.abs(p.x - start.x), h: Math.abs(p.y - start.y) };
    paint(cam, null);
  });
  canvas.addEventListener('pointerup', () => {
    if (!start) return;
    const box = cam.drag;
    cam.region = box && box.w >= MIN_BOX && box.h >= MIN_BOX ? box : null;
    start = null; cam.drag = null;
    forget();
    paint(cam, null);
  });
  canvas.addEventListener('pointercancel', () => { start = null; cam.drag = null; paint(cam, null); });
}

// ── 분석 ────────────────────────────────────────────────────
function problem({ mode, heightCm }) {
  if (cameras.some((cam) => !cam.root.classList.contains('ready'))) return '영상 두 개를 모두 골라 주세요.';
  if (!(heightCm >= HEIGHT_CM[0] && heightCm <= HEIGHT_CM[1])) return `선수 키를 ${HEIGHT_CM[0]}~${HEIGHT_CM[1]}cm 로 적어 주세요.`;
  if (cameras.some((cam) => cam.video.currentTime === 0)) return `두 영상을 모두 ${EVENT_TEXT[mode]}에 멈춰 주세요.`;
  return null;
}

const FAIL = {
  shared: () => '두 영상에서 같은 선수의 움직임을 충분히 찾지 못했어요. 온몸이 보이는지, 두 영상이 같은 순간에 멈춰 있는지 확인해 주세요.',
  angle: ({ angle }) => `두 폰이 선수를 보는 방향이 ${Math.round(angle)}° 차이로 나와 깊이를 잴 수 없어요. 한 대는 옆, 한 대는 뒤에서(90° 가까이) 찍어 주세요.`,
  gap: () => '두 영상의 관절이 서로 맞지 않아요. 같은 공을 찍은 영상인지, 다른 사람이 잡히지 않았는지 확인해 주세요.',
};

async function analyze() {
  const opt = options(), wrong = problem(opt);
  if (wrong) { say(wrong, true); return; }
  forget();
  const marks = cameras.map((cam) => cam.video.currentTime);
  for (const [i, cam] of cameras.entries()) {
    say(`영상 ${i + 1} 준비 중… 처음에는 분석 엔진을 받느라 조금 걸려요.`);
    const source = { video: cam.video, blob: cam.blob, region: cam.region, mark: marks[i], slow: cam.slow() };
    cam.read = await readView(source, { shouldStop: () => stopAsked, onProgress: (done, total, frame) => { say(`영상 ${i + 1} 읽는 중 ${done} / ${total}`); paint(cam, frame); } });
    if (!cam.read) { cam.seek(marks[i]); paint(cam, null); say('그만두었어요.'); return; }
    showAt(cam, marks[i] / cam.slow());
  }
  say('두 영상을 3D 로 합치는 중…');
  await new Promise((done) => setTimeout(done, 50));   // 글자가 먼저 보이게 한 박자 쉰다
  const [a, b] = cameras, out = measurePair({ a: a.read, b: b.read, markA: marks[0] / a.slow(), markB: marks[1] / b.slow(), ...opt });
  if (!out.ok) {
    say(FAIL[out.reason](out), true);
    if (savedPair()) $('pcMsg').append(' 따로 찍은 두 영상은 3D 로 합칠 수 없어요. ', compareLink());
    return;
  }
  say('다 됐어요. 아래에서 확인하세요.');
  showResult(out, opt, (i) => followFrame(out.solved, i));
  $('pcResult').scrollIntoView({ behavior: 'smooth' });
}

// 실제 시각 t(초)의 그림과 그때 읽은 뼈대를 보여 준다
function showAt(cam, t) {
  const { frames, times } = cam.read, i = nearest(times, t);
  cam.seek(times[i] * cam.slow() + 0.001);   // 프레임 경계에 걸리지 않게 조금 뒤
  paint(cam, frames[i]);
}

// 3D 프레임 i 에 맞춰 두 영상을 옮긴다
function followFrame(solved, i) {
  showAt(cameras[0], solved.times[i]);
  showAt(cameras[1], solved.times[i] + solved.shift);
}

async function run() {
  if (running) { stopAsked = true; return; }
  running = true; stopAsked = false;
  $('pcRun').textContent = '그만두기';
  lockInputs(true);
  try {
    await analyze();
  } catch (e) {
    console.error('[motion-pc]', e);
    say('분석하다 멈췄어요. 인터넷 연결을 확인하고 다시 눌러 주세요.', true);
  } finally {
    running = false;
    $('pcRun').textContent = '3D 로 분석';
    lockInputs(false);
  }
}

function showEventText() {
  for (const e of document.querySelectorAll('[data-event]')) e.textContent = EVENT_TEXT[form.mode.value];
}

form.addEventListener('submit', (e) => { e.preventDefault(); run(); });
form.addEventListener('change', () => { showEventText(); forget(); });
showEventText();
loadSaved();
