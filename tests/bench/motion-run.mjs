// 실제 화면(motion.html)에서 영상을 하나씩 「분석 시작」 해 결과를 모은다 — motion-baseline.mjs run 이 쓴다
//  · 헤드리스 크롬을 개발자 도구 프로토콜로 움직인다(의존성 없음). 새 크롬으로 PER_CHROME 개씩 — 오래 쓴 크롬은 느려진다
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';

const LIMIT_MS = Number(process.env.LIMIT) || 480000;   // 영상 하나를 기다리는 시간. 4분이면 옮겨 읽기로 간 긴 영상이 빈 값이 된다(h/oh_mil_18)
const WARMUP_MS = 15000;      // 새 크롬의 첫 영상은 이만큼만 돌리고 버린다(엔진 준비가 섞인다)
const PER_CHROME = 20;
const REPLY_MS = 60000;       // 크롬이 이만큼 답이 없으면 탭이 죽은 것으로 본다(탭이 죽어도 연결은 살아 있어 답이 영영 안 온다)
const CHROME_TRIES = 3;       // 한 묶음에서 크롬이 안 뜨거나 죽으면 이만큼까지 새로 띄워 남은 것을 잰다
const MIN_FREE_MB = 1000;     // 남은 메모리가 이보다 적으면 새 크롬을 띄우기 전에 기다린다
const CHROME = [process.env.CHROME, 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].filter(Boolean).find((p) => fs.existsSync(p));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg' };

// Ctrl+C 로 멈춰도 띄운 크롬이 남지 않게 한다
const running = new Set();
process.on('exit', () => running.forEach((child) => child.kill()));
process.on('SIGINT', () => process.exit(130));

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// 앱 폴더를 127.0.0.1 로 내준다 → { port, close }
export async function serve(site) {
  const root = path.resolve(site);
  const server = http.createServer((req, res) => {
    const file = path.resolve(root, `.${decodeURIComponent(new URL(req.url, 'http://x').pathname)}`);
    if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream', 'content-length': fs.statSync(file).size, 'cache-control': 'no-store' });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { port: server.address().port, close: () => { server.closeAllConnections(); server.close(); } };
}

// 크롬 하나를 띄운다 → { send(명령), ev(식), until(참이 될 때까지), close }
async function openChrome() {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'sl-motion-'));
  const child = spawn(CHROME, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--mute-audio',
    '--autoplay-policy=no-user-gesture-required', '--disable-background-timer-throttling', '--remote-allow-origins=*', 'about:blank'], { stdio: 'ignore' });
  const gone = new Promise((r) => child.on('exit', r));
  running.add(child);
  const close = async () => {
    child.kill();
    await gone;
    running.delete(child);
    // 크롬은 꺼진 뒤에도 잠깐 파일을 잡고 있다. 끝내 못 지우면 임시 폴더에 남겨 둔다
    try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 20, retryDelay: 500 }); } catch { console.warn(`  못 지운 크롬 프로필: ${profile}`); }
  };
  try {
    return { ...await connect(await pageUrl(profile)), close };
  } catch (e) {
    await close();
    throw e;
  }
}

// 크롬이 고른 포트(DevToolsActivePort)로 첫 탭의 주소를 얻는다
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
  const drop = () => { waiting.forEach(({ reject, timer }) => { clearTimeout(timer); reject(new Error('크롬이 답하지 않거나 끊겼다')); }); waiting.clear(); };
  const hang = () => { ws.close(); drop(); };   // 끊어 두면 뒤따르는 명령도 바로 실패한다
  ws.addEventListener('close', drop);
  ws.addEventListener('message', ({ data }) => {
    const m = JSON.parse(data), w = waiting.get(m.id);
    if (!w) return;
    waiting.delete(m.id);
    clearTimeout(w.timer);
    if (m.error) w.reject(new Error(m.error.message)); else w.resolve(m.result);
  });
  await new Promise((resolve, reject) => { ws.addEventListener('open', resolve); ws.addEventListener('error', () => reject(new Error('크롬에 붙지 못했다'))); });
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    if (ws.readyState !== WebSocket.OPEN) { reject(new Error('크롬과 끊겼다')); return; }
    waiting.set(++id, { resolve, reject, timer: setTimeout(hang, REPLY_MS) });
    ws.send(JSON.stringify({ id, method, params }));
  });
  const ev = async (expression) => {
    const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (exceptionDetails) throw new Error(`페이지 오류: ${(exceptionDetails.exception && exceptionDetails.exception.description) || exceptionDetails.text}`);
    return result.value;
  };
  const until = async (expression, ms) => {
    for (const end = Date.now() + ms; Date.now() < end; await wait(150)) {
      try { if (await ev(expression)) return true; } catch (e) { if (ws.readyState !== WebSocket.OPEN) throw e; }   // 새 화면으로 넘어가는 중이면 다시 묻는다
    }
    return false;
  };
  return { send, ev, until };
}

// 분석이 끝난 화면에서 결과를 꺼낸다(페이지 안에서 돈다). 앱이 불러온 그 모듈(?v= 까지 같은 주소)을 다시 import 해야 같은 상태를 본다
const DUMP = `(async () => {
  const mod = (name) => import(performance.getEntriesByType('resource').map((x) => x.name).find((x) => x.includes('/js/motion/' + name + '.js?')));
  const [{ state, options }, { diagText }] = await Promise.all([mod('page'), mod('diaglog')]);
  const { clip, result: r } = state, round = (v) => (typeof v === 'number' ? Math.round(v * 1e5) / 1e5 : v);
  return {
    status: document.getElementById('status').textContent, range: state.range, opt: options(), hz: clip && clip.hz, n: clip && clip.frames.length,
    main: r && r.events.main, events: r && r.events, metrics: r && r.metrics, quality: r && r.quality, spread: state.spread, view: r && r.view, diag: diagText(),
    points: clip ? clip.frames.map((f) => (f.image ? f.image.map((p) => [round(p.x), round(p.y)]) : null)) : null,
  };
})()`;
const DONE = `document.getElementById('btnStop').hidden && !/중…|^준비하는|^$/.test(document.getElementById('status').textContent)`;
const STARTED = `!document.getElementById('btnStop').hidden || !document.getElementById('results').hidden`;
const OPENED = `!document.getElementById('stageCard').hidden && document.getElementById('video').videoWidth > 0`;

// 앱이 영상을 고르면 받는 라이브러리(mp4box)를 미리 받아 둔다. 같은 주소라 앱은 받아 둔 것을 쓴다
//  · 2026-12-23 전의 앱은 10초 안에 못 받으면 파일의 초당 장수 대신 재생으로 잰 값(최대 60)을 쓴다. 노트북이 바쁘면 240fps 영상이 60 이 됐다(2026-12-23)
const LOAD_LIB = `(async () => {
  const at = performance.getEntriesByType('resource').map((x) => x.name).find((x) => x.includes('/js/motion/decode.js'));
  const lib = at && (await (await fetch(at)).text()).match(/'([^']*vendor\\/mp4box[^']*)'/);
  if (lib) await import(new URL(lib[1], at).href);
  return Boolean(lib);
})()`;

// 새 화면에 영상을 넣는다
async function openClip({ send, ev, until }, port, { mode, clip }) {
  await ev('window.__old = true');   // 바쁘면 새 화면이 늦게 뜬다 — 앞 영상의 화면을 새 화면으로 잘못 보지 않게
  await send('Page.navigate', { url: `http://127.0.0.1:${port}/motion.html` });
  await wait(1200);
  await until(`!window.__old && document.readyState === 'complete' && Boolean(document.querySelector('input[name=mode][value=${mode}]'))`, 15000);
  await wait(700);
  if (!await ev(LOAD_LIB)) throw new Error('decode.js 에서 mp4box 주소를 못 찾았다');
  await ev(`document.querySelector('input[name=mode][value=${mode}]').click()`);
  const { root } = await send('DOM.getDocument'), { nodeId } = await send('DOM.querySelector', { nodeId: root.nodeId, selector: '#file' });
  for (let i = 0; i < 5; i++) {
    await send('DOM.setFileInputFiles', { nodeId, files: [clip] });
    if (await until(OPENED, 6000)) break;
  }
  await wait(1200);
}

// 영상 하나를 분석한다 → 잰 것
async function analyze(page, port, job, limit) {
  await openClip(page, port, job);
  const t0 = Date.now();
  for (let i = 0; i < 4; i++) {
    await page.ev(`document.getElementById('btnAnalyze').click()`);
    if (await page.until(STARTED, 2500)) break;
  }
  const over = !(await page.until(DONE, limit)), ms = Date.now() - t0;
  const { points, ...got } = await page.ev(DUMP);
  const print = points && createHash('sha1').update(JSON.stringify(points)).digest('hex').slice(0, 12);
  return { clip: job.clip, mode: job.mode, ms, over, print, ...got };
}

async function memory() {
  for (let i = 0; i < 80 && os.freemem() / 2 ** 20 < MIN_FREE_MB; i++) {
    if (!i) console.log(`  남은 메모리가 ${MIN_FREE_MB}MB 보다 적어 기다린다`);
    await wait(15000);
  }
}

// 크롬 하나로 left 를 앞에서부터 잰다. 잰 것은 left 에서 뺀다
async function runChrome(port, left, save) {
  await memory();
  const page = await openChrome();
  try {
    await page.send('Page.enable');
    await page.send('DOM.enable');
    await page.send('Emulation.setDeviceMetricsOverride', { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false });
    await analyze(page, port, left[0], WARMUP_MS);
    while (left.length) {
      save(await analyze(page, port, left[0], LIMIT_MS));
      left.shift();
    }
  } finally {
    await page.close();
  }
}

// 한 묶음을 다 잰다. 크롬이 깨지면 새로 띄워 남은 것을 잰다 — 하던 영상은 맨 뒤로 보내, 그 영상 때문이어도 나머지는 재게 한다
async function runChunk(port, chunk, save) {
  const left = [...chunk];
  for (let i = 1; left.length; i++) {
    try { await runChrome(port, left, save); } catch (e) {
      if (i >= CHROME_TRIES) throw e;
      console.warn(`  ${path.basename(left[0].clip)}: ${e.message} — 크롬을 새로 띄운다(${i}/${CHROME_TRIES})`);
      left.push(left.shift());
    }
  }
}

// jobs = [{ mode, clip }] 를 크롬 chromes 개로 잰다. 한 묶음이 깨져도 나머지는 잰다(빠진 것은 같은 명령을 다시 치면 이어서 잰다)
export async function runClips({ port, jobs, chromes, save }) {
  if (!CHROME) throw new Error('크롬을 찾지 못했다 — CHROME 환경 변수에 실행 파일 경로를 지정');
  const chunks = [];
  for (let i = 0; i < jobs.length; i += PER_CHROME) chunks.push(jobs.slice(i, i + PER_CHROME));
  await Promise.all(Array.from({ length: chromes }, async () => {
    for (let chunk = chunks.shift(); chunk; chunk = chunks.shift()) {
      try { await runChunk(port, chunk, save); } catch (e) { console.error(`✘ 묶음 하나가 깨졌다: ${e.message}`); }
    }
  }));
}
