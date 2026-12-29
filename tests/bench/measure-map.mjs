#!/usr/bin/env node
// 실험 측정 지도 — 갖고 있는 투구 영상마다 구속 · 회전수 · 무브먼트 칸이 어디까지 가는지 실제 화면(motion.html)에서 본다. CI 테스트가 아니다
//  자동:   node tests/bench/measure-map.mjs auto [--chromes 2]   영상을 넣고 분석한 뒤 세 칸을 차례로 눌러, 나온 글 · 누를 수 있는 것 · 저장되나를 적는다
//  손으로: node tests/bench/measure-map.mjs hand [--chromes 2]   사람이 눈으로 본 프레임(clips.json 의 look)을 구속 · 회전수 손 칸에 그대로 눌러 숫자가 나와 저장되나를 적는다
//          node tests/bench/measure-map.mjs move [--chromes 2]   무브먼트 칸도 같은 식으로(눈으로 본 투수판 끝 · 공 자리를 누른다)
//  저절로: node tests/bench/measure-map.mjs speed [--chromes 2]  중계 구속을 아는 공(broadcast.json)만 — 사람이 프레임을 고르지 않고 구속 칸이 내는 것(표는 speed-broadcast.mjs)
//          node tests/bench/measure-map.mjs end [--chromes 2]    앞 · 뒤에서 찍은 투구로 읽힌 영상(auto 를 먼저 돌린다)마다 AI 가 장마다 본 공과 앱이 이어 쓴 공(표는 speed-broadcast.mjs · mitt-fix.mjs)
//  표:     node tests/bench/measure-report.mjs                   docs/MEASURE_MAP.md 에 넣을 표
//  중간에 멈춰도 된다 — 같은 명령을 다시 치면 안 잰 것(안 열린 영상 포함)만 잰다. 영상 목록 · 결과는 저장소 밖 <홈>/spraylab-measure (SPRAYLAB_MEASURE 로 바꾼다)
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const HOME = process.env.SPRAYLAB_MEASURE || path.join(os.homedir(), 'spraylab-measure');
const CHROME = [process.env.CHROME, 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome'].filter(Boolean).find((p) => fs.existsSync(p));
const MIME = {
  '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.png': 'image/png',
};
const ANALYZE_MS = 480000, MEASURE_MS = 180000, REPLY_MS = 60000, TRIES = 2;
const KINDS = ['구속', '회전수', '무브먼트'];
const HEIGHT_CM = 180;   // 옆 영상 구속은 투수 키를 적어야 숫자가 나온다 — 적기 전 · 뒤를 다 본다

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const running = new Set();
process.on('exit', () => running.forEach((c) => c.kill()));
process.on('SIGINT', () => process.exit(130));

// ── 앱 · 크롬 ────────────────────────────────────────────────
async function serve(root) {
  const server = http.createServer((req, res) => {
    const file = path.resolve(root, `.${decodeURIComponent(new URL(req.url, 'http://x').pathname)}`);
    if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return server;
}

async function openChrome() {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'sl-map-'));
  const child = spawn(CHROME, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--mute-audio',
    '--autoplay-policy=no-user-gesture-required', '--disable-background-timer-throttling', '--remote-allow-origins=*', 'about:blank'], { stdio: 'ignore' });
  const gone = new Promise((r) => child.on('exit', r));
  running.add(child);
  const close = async () => {
    child.kill(); await gone; running.delete(child);
    try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch { /* 임시 폴더에 남는다 */ }
  };
  try { return { ...await connect(await pageUrl(profile)), close }; } catch (e) { await close(); throw e; }
}

async function pageUrl(profile) {
  for (let i = 0; i < 150; i++) {
    await wait(200);
    try {
      const port = fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0];
      const page = (await (await fetch(`http://127.0.0.1:${port}/json`, { signal: AbortSignal.timeout(5000) })).json()).find((x) => x.type === 'page');
      if (page) return page.webSocketDebuggerUrl;
    } catch { /* 아직 안 떴다 */ }
  }
  throw new Error('크롬이 30초 안에 뜨지 않았다');
}

async function connect(url) {
  const ws = new WebSocket(url), waiting = new Map();
  let id = 0;
  const drop = () => { waiting.forEach(({ reject, timer }) => { clearTimeout(timer); reject(new Error('크롬이 답하지 않는다')); }); waiting.clear(); };
  ws.addEventListener('close', drop);
  ws.addEventListener('message', ({ data }) => {
    const m = JSON.parse(data), w = waiting.get(m.id);
    if (!w) return;
    waiting.delete(m.id); clearTimeout(w.timer);
    if (m.error) w.reject(new Error(m.error.message)); else w.resolve(m.result);
  });
  await new Promise((ok, no) => { ws.addEventListener('open', ok); ws.addEventListener('error', () => no(new Error('크롬에 붙지 못했다'))); });
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    if (ws.readyState !== WebSocket.OPEN) { reject(new Error('크롬과 끊겼다')); return; }
    waiting.set(++id, { resolve, reject, timer: setTimeout(() => { ws.close(); drop(); }, REPLY_MS) });
    ws.send(JSON.stringify({ id, method, params }));
  });
  const ev = async (expression) => {
    const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (exceptionDetails) throw new Error(`페이지 오류: ${(exceptionDetails.exception && exceptionDetails.exception.description) || exceptionDetails.text}`);
    return result.value;
  };
  const until = async (expression, ms) => {
    for (const end = Date.now() + ms; Date.now() < end; await wait(150)) {
      try { if (await ev(expression)) return true; } catch (e) { if (ws.readyState !== WebSocket.OPEN) throw e; }
    }
    return false;
  };
  return { send, ev, until };
}

// ── 화면에서 하는 일 ───────────────────────────────────────────
const HELPERS = `(() => {
  const $ = (id) => document.getElementById(id), seen = (e) => e.getClientRects().length > 0;
  window.__map = {
    kinds: () => [...$('expKinds').children].map((b) => b.textContent),
    pick: (name) => { const b = [...$('expKinds').children].find((x) => x.textContent === name); if (b) b.click(); return Boolean(b); },
    set: (box, value) => { box.value = value; for (const e of ['input', 'change']) box.dispatchEvent(new Event(e, { bubbles: true })); },
    input: (key) => document.querySelector('#expHand [data-key="' + key + '"]'),
    look: () => ({
      auto: seen($('autoBall')) ? $('autoMsg').textContent : null, result: $('expResult').textContent, ask: seen($('expAskFps')),
      zoom: seen($('expZoomAsk')) ? $('zoomCap').textContent : null,
      save: !$('stuffSave').disabled, stuff: $('stuffMsg').textContent,
      warn: [...document.querySelectorAll('#expNotes li.warn')].map((l) => l.textContent),
      got: [...document.querySelectorAll('#expSteps .mo-exp-got')].map((e) => e.textContent),
      buttons: [...document.querySelectorAll('#expBox button')].filter((b) => seen(b) && !b.disabled).map((b) => b.textContent.trim()),
      fps: +$('expFps').value,
      // 놓는 · 사이 · 끝 공 [x, y, 앱이 공을 알아봤나]
      balls: [...document.querySelectorAll('#expMarks .ball.dot')].map((d) => [+d.getAttribute('x1') / 1000, +d.getAttribute('y1') / 1000, !d.classList.contains('lost')]),
    }),
    folder: () => {
      for (let p = $('expBox').closest('.mo-folder'); p; p = p.parentElement.closest('.mo-folder')) {
        const b = document.querySelector('[data-folder="' + p.id + '"]');
        if (b) b.click();
      }
      $('expBox').open = true;
    },
    fps: () => +$('expFps').value,
    tap: (x, y) => {
      const m = $('expMarks'), r = m.getBoundingClientRect();
      m.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientX: r.left + x * r.width, clientY: r.top + y * r.height }));
    },
    mod: (name) => import(performance.getEntriesByType('resource').map((x) => x.name).find((x) => x.includes('/js/motion/' + name + '.js?'))),
  };
})()`;
const OPENED = `!document.getElementById('stageCard').hidden && document.getElementById('video').videoWidth > 0`;
const STARTED = `!document.getElementById('btnStop').hidden || !document.getElementById('results').hidden`;
const DONE = `document.getElementById('btnStop').hidden && !/중…|^준비하는|^$/.test(document.getElementById('status').textContent)`;
const MOMENTS = `/순간 \\d+곳을 찾았어요/.test(document.getElementById('status').textContent)`;
const QUIET = `!/중…$/.test(document.getElementById('autoMsg').textContent)`;

async function openClip(page, port, clip) {
  await page.send('Page.navigate', { url: `http://127.0.0.1:${port}/motion.html` });
  await wait(1200);
  await page.until(`document.readyState === 'complete' && Boolean(document.querySelector('input[name=mode][value=pitch]'))`, 20000);
  await wait(700);
  await page.ev(HELPERS);
  await page.ev(`document.querySelector('input[name=mode][value=pitch]').click()`);
  const { root } = await page.send('DOM.getDocument'), { nodeId } = await page.send('DOM.querySelector', { nodeId: root.nodeId, selector: '#file' });
  for (let i = 0; i < 4; i++) {
    await page.send('DOM.setFileInputFiles', { nodeId, files: [clip] });
    if (await page.until(OPENED, 6000)) { await wait(800); return true; }
  }
  return false;
}

const notOpened = async (page) => ({ opened: false, status: await page.ev(`document.getElementById('status').textContent`) });

const RESULT = `(async () => {
  const { state, options } = await __map.mod('page'), { frameCell } = await __map.mod('timeaxis'), { clip, result: r } = state;
  return { status: document.getElementById('status').textContent, mode: options().mode, readAs: r && r.mode, view: r && r.view, level: r && r.quality && r.quality.level,
    notes: r && r.quality && r.quality.notes, hz: clip && clip.hz, mainAt: r && r.events.main !== null ? frameCell(clip, r.events.main)[0] : null, hand: r && r.hand };
})()`;
const FOUND = `(async () => {
  const a = await __map.mod('page-autoball'), t = a.autoThrow(), b = ({ t, x, y }) => ({ t, x, y });
  return { points: a.autoPoints(), path: t && [t.start, ...t.mid, t.end].map(b) };
})()`;

// 한 칸: 눌러 저절로 재기가 끝날 때까지 기다린 뒤 화면을 적는다
async function visit(page, name) {
  if (!await page.ev(`__map.pick(${JSON.stringify(name)})`)) return { none: await page.ev(`__map.kinds()`) };
  await wait(500);
  const quiet = await page.until(QUIET, MEASURE_MS);
  await wait(700);
  return { ...(quiet ? {} : { stuck: true }), ...await page.ev(`__map.look()`), found: await page.ev(FOUND) };
}

// 「분석 시작」을 누르고 끝날 때까지 기다린다 → 시간을 넘겼나
async function pressAnalyze(page) {
  for (let i = 0; i < 4; i++) {
    await page.ev(`document.getElementById('btnAnalyze').click()`);
    if (await page.until(STARTED, 2500)) break;
  }
  return !(await page.until(DONE, ANALYZE_MS));
}

// 영상을 넣고 분석한 뒤 실험 측정을 편다 → 분석 결과 | null(안 열린다)
async function analyzeClip(page, port, job) {
  const t0 = Date.now();
  if (!await openClip(page, port, job.clip)) return null;
  await page.ev(`__map.set(document.getElementById('autoHeight'), '')`);
  let over = await pressAnalyze(page);
  const moments = !over && await page.ev(MOMENTS);   // 순간이 여러 개라 고르라고 물으면, 앱이 골라 둔 첫 순간으로 한 번 더 누른다
  if (moments) over = await pressAnalyze(page);
  const analyzeMs = Date.now() - t0;
  const got = { opened: true, moments, over, analyzeMs, ...await page.ev(RESULT) };
  got.asked = await openPanel(page, job.fps); await wait(900);
  return got;
}

async function autoOne(page, port, job) {
  const t0 = Date.now(), got = await analyzeClip(page, port, job);
  if (!got) return notOpened(page);
  const slots = {};
  for (const name of KINDS) slots[name] = await visit(page, name);
  if (!slots['무브먼트'].none) {   // 카메라 자리를 실제 자리로 고른다
    await page.ev(`__map.set(__map.input('view'), ${JSON.stringify(job.camera)})`); await wait(700);
    slots['무브먼트'].camera = await page.ev(`__map.look()`);
    await page.ev(`__map.pick('구속')`); await page.until(QUIET, MEASURE_MS);
    await page.ev(`__map.set(document.getElementById('autoHeight'), '${HEIGHT_CM}')`); await wait(700);
    slots['구속'].height = await page.ev(`__map.look()`);
  }
  return { ...got, slots, ms: Date.now() - t0 };
}

// ── 손으로 ────────────────────────────────────────────────────
// 사람이 눈으로 본 자리(clips.json 의 look)를 누른다. look = { a, b(놓는 · 미트 시각), spin { a, b, turns }, move { view, rubber, balls [[t, x, y]…] | auto, steps, kmh } }
const PLACE = { rubber: [2, 3], start: 4, end: 5, mid: 6 };   // 무브먼트 차례 번호(page-experiments.js KINDS.move.steps)

const seek = async (page, t) => {
  await page.ev(`(() => { const v = document.getElementById('video'), f = __map.fps(); v.pause(); v.currentTime = (Math.floor(${t} * f + 1e-6) + 0.5) / f; })()`);
  await page.until(`!document.getElementById('video').seeking`, 10000);
  await wait(250);
};
const stepButton = (page, i) => page.ev(`document.querySelectorAll('#expSteps > li')[${i}].querySelector('button').click()`);
const click = (page, id) => page.ev(`document.getElementById('${id}').click()`);

async function tapAt(page, i, x, y) {
  await stepButton(page, i); await wait(120);
  await page.ev(`__map.tap(${x}, ${y})`); await wait(250);
}

// 구속: 확대 화면에서 ① ② 를 고른다. 150km/h 를 넘어 숨으면 손 칸의 「지금 프레임」으로도 해 본다(그 길은 안 막는다)
async function handSpeed(page, { a, b }) {
  await page.ev(`__map.pick('구속')`); await wait(400);
  await click(page, 'btnZoomBack');
  for (const t of [a, b]) { await seek(page, t); await wait(700); await click(page, 'btnZoomHere'); await wait(400); }
  const zoomed = await page.ev(`__map.look()`);
  if (zoomed.save) return { zoomed };
  await page.ev(`__map.pick('회전수'); __map.pick('구속')`); await wait(400);
  for (const [i, t] of [[0, a], [1, b]]) { await seek(page, t); await stepButton(page, i); await wait(300); }
  return { zoomed, boxed: await page.ev(`__map.look()`) };
}

async function handSpin(page, { a, b, turns }) {
  await page.ev(`__map.pick('회전수')`); await wait(400);
  for (const [i, t] of [[0, a], [1, b]]) { await seek(page, t); await stepButton(page, i); await wait(300); }
  await page.ev(`__map.set(__map.input('turns'), '${turns}')`); await wait(300);
  return page.ev(`__map.look()`);
}

async function handMove(page, { view, rubber, balls, steps, kmh }) {
  await page.ev(`__map.pick('무브먼트')`); await wait(500);
  await page.until(QUIET, MEASURE_MS); await wait(700);
  await page.ev(`__map.set(__map.input('view'), '${view}')`); await wait(400);
  if (rubber) { await seek(page, rubber.t); for (const k of [0, 1]) await tapAt(page, PLACE.rubber[k], ...rubber.ends[k]); }
  const tapped = await page.ev(`__map.look()`);
  for (const [key, value] of Object.entries({ steps, kmh })) if (value) { await page.ev(`__map.set(__map.input('${key}'), '${value}')`); await wait(400); }
  if (balls) {
    const [first, last, mids] = [balls[0], balls.at(-1), balls.slice(1, -1)];
    for (const [i, [t, x, y]] of [[PLACE.start, first], [PLACE.end, last]]) { await seek(page, t); await tapAt(page, i, x, y); }
    await stepButton(page, PLACE.mid);
    for (const [t, x, y] of mids) { await seek(page, t); await page.ev(`__map.tap(${x}, ${y})`); await wait(250); }
  }
  return { tapped, ...await page.ev(`__map.look()`) };
}

// 영상을 열고(analyze 면 분석까지) 실험 측정을 편다 → 안 열렸으면 null
async function openTools(page, port, { clip, fps }, analyze) {
  if (!await openClip(page, port, clip)) return null;
  if (analyze) { await click(page, 'btnAnalyze'); await wait(2500); await page.until(DONE, ANALYZE_MS); }
  return { asked: await openPanel(page, fps) };
}

// 실험 측정을 편다. 초당 프레임을 물으면 실제 값으로 답한다 → 물었나
async function openPanel(page, fps) {
  await page.ev(`__map.folder()`);
  await page.until(`document.getElementById('expFpsNote').textContent || !document.getElementById('expAskFps').hidden`, 60000);
  const asked = await page.ev(`!document.getElementById('expAskFps').hidden`);
  if (asked) { await page.ev(`[...document.querySelectorAll('#expAskFpsBtns button')].find((b) => b.textContent === '${Math.round(fps)}fps').click()`); await wait(500); }
  return asked;
}

async function handOne(page, port, job) {
  const t0 = Date.now(), { look } = job, open = await openTools(page, port, job);
  if (!open) return notOpened(page);
  const speed = look.b ? await handSpeed(page, look) : null, spin = look.spin ? await handSpin(page, look.spin) : null;
  return { opened: true, ...open, speed, spin, ms: Date.now() - t0 };
}

// 무브먼트는 따로 돈다: 저절로 찾은 공을 쓰는 영상은 분석부터 해야 해서 오래 걸린다
async function moveOne(page, port, job) {
  const t0 = Date.now(), { move } = job.look, open = await openTools(page, port, job, move.auto);
  if (!open) return notOpened(page);
  return { opened: true, ...open, move: await handMove(page, move), ms: Date.now() - t0 };
}

// ── 구속 칸을 저절로만 ───────────────────────────────────────────
// 프레임은 하나도 안 고른다: 분석 → 구속 칸 → (움직임으로 찾은 것 → 추천 그대로) → 「AI로 공 찾기」 → 추천 그대로
const SEARCHED = `!/중…/.test(document.getElementById('autoMsg').textContent)`;   // AI 는 「중… 3/40장」 처럼 뒤에 글이 더 붙는다
const SHOWN = (id) => `(() => { const b = document.getElementById('${id}'); return b.getClientRects().length > 0 && !b.disabled && b.getAttribute('aria-disabled') !== 'true'; })()`;
const CAN_PICK = SHOWN('btnZoomHere');   // 그림이 보인 뒤 잠깐은 고르기를 안 받는다

// 확대 화면에 뜬 추천 프레임을 ① ② 그대로 받는다 → 화면 | null(추천이 없다)
async function takeSuggested(page) {
  const { got } = await page.ev(`__map.look()`);
  if (!got.slice(0, 2).every((g) => g.startsWith('추천'))) return null;
  for (let i = 0; i < 2; i++) {
    const picked = `__map.look().got[${i}].startsWith('✓')`;
    for (let k = 0; k < 5 && !await page.ev(picked); k++) {
      await wait(700); await page.until(CAN_PICK, 10000);
      await click(page, 'btnZoomHere'); await wait(500);
    }
    if (!await page.ev(picked)) throw new Error('추천 프레임을 받지 못했다');
  }
  return page.ev(`__map.look()`);
}

async function searchByAi(page) {
  if (!await page.ev(SHOWN('btnAiBall'))) return null;
  await click(page, 'btnAiBall'); await wait(500);
  const done = await page.until(SEARCHED, MEASURE_MS);
  await wait(700);
  const byAi = await page.ev(`(async () => { const t = (await __map.mod('page-autoball')).autoThrow(); return t && t.byAi; })()`);
  return { ...(done ? {} : { stuck: true }), byAi, ...await page.ev(`__map.look()`) };
}

async function speedOne(page, port, job) {
  const t0 = Date.now(), got = await analyzeClip(page, port, job);
  if (!got) return notOpened(page);
  const plain = await visit(page, '구속'), plainTaken = await takeSuggested(page);
  const ai = await searchByAi(page), aiTaken = ai && await takeSuggested(page);
  await page.ev(`localStorage.removeItem('sl_motion_aiball')`);   // 다음 영상도 AI 를 누르기 전부터 본다
  return { ...got, plain, plainTaken, ai, aiTaken, ms: Date.now() - t0 };
}

// AI 가 장마다 본 공 [x, y, 확신](앱이 본 그림의 px)을 앱 밖에서 받아 적는다 — 앱이 받는 답은 그대로다
//  · 앱이 기다리는 엔진(Promise)의 then 을 바꿔 넘긴다 → 「AI로 공 찾기」를 누르기 전에 부른다
const WATCH_AI = `(async () => {
  const shots = window.__shots = [];
  const loading = (await __map.mod('aiball')).loadFinder(), then = Promise.prototype.then.bind(loading);
  const watched = (find) => async (...args) => {
    const balls = await find(...args);
    shots.push({ balls: balls.map((b) => [b.x, b.y, b.conf]) });
    return balls;
  };
  loading.constructor = undefined;   // 이래야 await 가 아래 then 을 부른다
  loading.then = (ok, no) => then((find) => ok(watched(find)), no);
})()`;

// 앱이 이어 쓴 공 [실제 초, x, y] 와 장마다 본 것
const AI_PATH = `(async () => {
  const t = (await __map.mod('page-autoball')).autoThrow();
  if (!t || !t.byAi) return null;
  const { found, size, staturePx } = t.from;
  return { size, staturePx, stepS: t.stepS, letGo: found.meet.t, tailCut: t.end.tailCut, path: found.balls.map((b) => [b.t, b.on.x, b.on.y]), shots: __shots };
})()`;

// AI 가 던진 공을 어디까지 봤나: 분석 → 구속 칸 → 「AI로 공 찾기」
async function endOne(page, port, job) {
  const t0 = Date.now(), got = await analyzeClip(page, port, job);
  if (!got) return notOpened(page);
  await visit(page, '구속');
  await page.ev(WATCH_AI);
  const ai = await searchByAi(page), seen = await page.ev(AI_PATH);
  await page.ev(`localStorage.removeItem('sl_motion_aiball')`);
  return { ...got, ai, seen, ms: Date.now() - t0 };
}

// 중계 구속을 아는, 미트까지 간 공의 영상 id
function broadcastIds() {
  const read = (file) => JSON.parse(fs.readFileSync(path.join(HOME, file), 'utf8')), names = read('names.json');
  return read('broadcast.json').filter((r) => !r.bat).map((r) => names[r.name]);
}

// ── 돌리기 ────────────────────────────────────────────────────
const readLines = (file) => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);

// 크롬 하나가 jobs 에서 하나씩 꺼내 잰다. 크롬이 죽으면 새로 띄워 그 영상부터 다시(TRIES 번까지) — 그래도 안 되면 못 돌린 것으로 적는다
async function worker(port, jobs, one, save) {
  let page = null;
  for (let job = jobs.shift(); job; job = jobs.shift()) {
    for (let i = 1; i <= TRIES; i++) {
      try {
        if (!page) {
          page = await openChrome();
          for (const domain of ['Page', 'DOM']) await page.send(`${domain}.enable`);
          await page.send('Emulation.setDeviceMetricsOverride', { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false });
        }
        save({ id: job.id, ...await one(page, port, job) });
        break;
      } catch (e) {
        if (page) await page.close();
        page = null;
        if (i === TRIES) save({ id: job.id, crashed: e.message });
      }
    }
  }
  if (page) await page.close();
}

// 앱이 앞 · 뒤에서 찍은 투구로 읽은 영상인가(auto 의 기록) — 구속 칸에서 홈까지 가는 공을 찾는 것은 이것뿐이다
let depthIds = null;
function isDepthPitch({ id }) {
  depthIds ??= new Set(readLines(path.join(HOME, 'auto.jsonl')).filter((r) => r.view === 'depth' && r.readAs === 'pitch').map((r) => r.id));
  return depthIds.has(id);
}

// 명령마다 할 일과, 그 일을 할 수 있는 영상
const JOBS = {
  auto: { one: autoOne, has: () => true },
  hand: { one: handOne, has: ({ look }) => Boolean(look && (look.b || look.spin)) },
  move: { one: moveOne, has: ({ look }) => Boolean(look && look.move) },
  speed: { one: speedOne, has: ({ id }) => broadcastIds().includes(id) },
  end: { one: endOne, has: (clip) => broadcastIds().includes(clip.id) || isDepthPitch(clip) },
};

async function runAll(name, chromes, only) {
  const { one, has } = JOBS[name];
  const file = path.join(HOME, `${name}.jsonl`), done = new Set(readLines(file).filter((r) => r.opened).map((r) => r.id));
  const clips = JSON.parse(fs.readFileSync(path.join(HOME, 'clips.json'), 'utf8'));
  const jobs = clips.filter((c) => !done.has(c.id) && (!only.length || only.includes(c.id)) && has(c)), total = jobs.length;
  console.log(`${name}: 잴 영상 ${total}개 · 크롬 ${chromes}개`);
  let n = 0;
  const save = (r) => { fs.appendFileSync(file, `${JSON.stringify(r)}\n`); console.log(`  ${++n}/${total} ${r.id} ${r.ms ? Math.round(r.ms / 1000) + '초' : ''} ${r.crashed || ''}`); };
  const server = await serve(ROOT), { port } = server.address();
  await Promise.all(Array.from({ length: chromes }, () => worker(port, jobs, one, save)));
  server.closeAllConnections(); server.close();
}

const { values, positionals: [command, ...only] } = parseArgs({ allowPositionals: true, options: { chromes: { type: 'string', default: '2' } } });
if (JOBS[command]) await runAll(command, Number(values.chromes), only);
else { console.error('사용법: measure-map.mjs auto|hand|move|speed|end (표는 measure-report.mjs)'); process.exitCode = 1; }
