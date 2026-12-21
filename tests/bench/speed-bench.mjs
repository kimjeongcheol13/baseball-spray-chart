#!/usr/bin/env node
// 구속 자동 재기(투수 뒤 폰 영상) 벤치마크 — 정답을 아는 합성 영상(pitch-synth.mjs)을 앱 함수 그대로 잰다. CI 테스트가 아니다.
//  사용법: node tests/bench/speed-bench.mjs            (전체 · 8코어 약 수십 분)
//          node tests/bench/speed-bench.mjs --quick    (빠른 확인 · 조건 일부) · --smoke (8번 · 돌아가는지만)
//          중간에 멈춰도 된다 — 잰 것은 바로 저장하고, 같은 명령을 다시 치면 남은 것만 잰다(코드가 바뀌면 처음부터)
//  결과: tests/bench/out/speed-bench.json(한 번 잴 때마다) · speed-bench.md(표)
//  · 앱 흐름(page-autoball.js measure → page-experiments.js fillAutoSpeed · compute · speedEndEarly)을 그대로 따른다:
//    pitchFrames(THROW_LOOK) → throwScene → ballWatch(findThrow) → throwMarks → 프레임 가운데로 맞춤 → pitchSpeed,
//    「공을 끝까지 못 따라갔어요」 = 150 km/h 초과 · 걸음 수를 넣었으면 endBeforePlate
//  · 뼈대(손목 · 릴리스 시각)와 투수 키는 정답을 넣는다 — 공 찾기 · 시각 맞춤만 잰다
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { createHash } from 'node:crypto';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FLIGHT_M, OCCLUSIONS, SIZE, makeScene, poseFrames, renderFrame } from './pitch-synth.mjs';
import { report } from './speed-report.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HERE, 'out');

const GRID = {
  fps: [30, 60, 120, 240],
  occ: Object.keys(OCCLUSIONS),
  steps: [6, 10, 16],
  kmh: [90, 110, 130, 145],
  pitch: ['fast', 'curve'],
  phase: [0.1, 0.3, 0.5, 0.7, 0.9],
};
const QUICK = { ...GRID, kmh: [110, 145], phase: [0.3, 0.7] };
// 낙차가 유난히 큰 커브는 따로 본다(가림 없음만 · 표도 따로)
const BIG_CURVE = { ...GRID, occ: ['none'], pitch: ['curveBig'] };
const SMOKE = { fps: [30, 240], occ: ['none', 'end10'], steps: [6, 16], kmh: [130], pitch: ['fast'], phase: [0.9] };
const STEP_ERRORS = [-2, -1, 1, 2];   // 걸음 수를 틀리게 넣었을 때(Q2)

// ── 한 번 재기(일꾼) ─────────────────────────────────────────
const APP_FILES = ['automove.js?v=7', 'autoball.js?v=11', 'autopitch.js?v=6', 'experiments.js?v=7'];
const appUrl = (f) => new URL(`../../js/motion/${f}`, import.meta.url);

async function loadApp() {
  const parts = await Promise.all(APP_FILES.map((f) => import(appUrl(f).href)));
  return Object.assign({}, ...parts);
}

const DURATION_AFTER_S = 1.5;

function measure(app, job) {
  const scene = makeScene(job), { fps, tRel, cam } = scene, slow = 1;
  const pose = poseFrames(cam, tRel, fps), tPose = pose.at[pose.main];   // 릴리스가 든 뼈대 칸의 시작(page-autoball.js pitchLook · frameCell)
  const look = app.pitchFrames(tPose, { fps, slow, duration: tRel + DURATION_AFTER_S, ...app.THROW_LOOK });
  const sceneHands = app.throwScene({ ...pose, size: SIZE });
  const watch = app.ballWatch(SIZE, look.stepS, { ...sceneHands, staturePx: cam.staturePx, tMain: look.tMain }, app.findThrow);
  for (const time of look.times) {
    const i = Math.floor(time * fps + 1e-9);
    watch.add(i / fps / slow, renderFrame(scene, i));   // page-autoball.js readFrames: 그 프레임이 보이기 시작하는 시각
  }
  const found = watch.find();
  const truth = { tRel, tHit: scene.tHit, avgKmh: scene.flight.avgKmh, flightS: scene.flight.flightS };
  if (!found) return { ...job, truth, found: false };
  const marks = app.throwMarks(found, { size: SIZE, slow });
  return { ...job, truth, found: true, ...judge(app, marks, fps, slow) };
}

// page-experiments.js fillAutoSpeed · compute · speedEndEarly 와 같은 계산
function judge(app, marks, fps, slow) {
  const frameOf = (t) => Math.floor(t * fps + 1e-6), center = (i) => (i + 0.5) / fps;
  const a = center(frameOf(marks.start.t)), b = center(frameOf(marks.end.t));
  const r = app.pitchSpeed({ t1: a, t2: b, fps, slow, distance: FLIGHT_M });
  const sizesEarly = (steps) => {
    const cam = app.cameraFromSteps(steps, 'pro');
    return Boolean(cam) && app.endBeforePlate({ balls: [...marks.mid, marks.end], tRelease: marks.start.t, end: marks.end, cameraM: cam.m, flightM: FLIGHT_M, slow });
  };
  return { a, b, rawStart: marks.start.t, rawEnd: marks.end.t, tailCut: Boolean(marks.end.tailCut), r, sizesEarly };
}

async function workerMain() {
  const app = await loadApp();
  for (const job of workerData.jobs) {
    const out = measure(app, job);
    const early = {};
    if (out.found) {
      for (const d of [0, ...STEP_ERRORS]) if (job.steps + d > 0) early[d] = out.sizesEarly(job.steps + d);
      delete out.sizesEarly;
    }
    parentPort.postMessage({ ...out, early });
  }
  parentPort.postMessage({ done: true });
}

// ── 모으기(주인) ─────────────────────────────────────────────
function jobsOf(grid) {
  const jobs = [];
  for (const fps of grid.fps) for (const occ of grid.occ) for (const steps of grid.steps)
    for (const kmh of grid.kmh) for (const pitch of grid.pitch) for (const phase of grid.phase) jobs.push({ fps, occ, steps, kmh, pitch, phase });
  return jobs;
}

// 잰 것을 한 줄씩 쌓는 파일 — 이름에 코드 지문을 넣어, 앱이나 벤치마크 코드가 바뀌면 옛 결과를 쓰지 않는다
function progressFile() {
  const h = createHash('sha256');
  const sources = [   // 표만 만드는 speed-report.mjs 는 빼서, 표를 고쳐도 다시 재지 않는다
    fileURLToPath(import.meta.url), path.join(HERE, 'pitch-synth.mjs'), ...APP_FILES.map((f) => fileURLToPath(appUrl(f))),
  ];
  for (const f of sources) h.update(fs.readFileSync(f));
  return path.join(OUT, `progress-${h.digest('hex').slice(0, 12)}.jsonl`);
}

const keyOf = (j) => [j.fps, j.occ, j.steps, j.kmh, j.pitch, j.phase].join('|');

function readProgress(file) {
  const done = new Map();
  if (!fs.existsSync(file)) return done;
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    try { const r = JSON.parse(line); done.set(keyOf(r), r); } catch { /* 멈출 때 쓰다 만 줄 — 다시 잰다 */ }
  }
  return done;
}

async function runAll(all, n) {
  const file = progressFile(), done = readProgress(file), started = Date.now();
  const results = all.map((j) => done.get(keyOf(j))).filter(Boolean), jobs = all.filter((j) => !done.has(keyOf(j)));
  if (results.length) console.log(`  이어서 하기: ${results.length}번은 이미 쟀다`);
  const chunks = Array.from({ length: n }, (_, k) => jobs.filter((_, i) => i % n === k)).filter((part) => part.length);
  await Promise.all(chunks.map((part) => new Promise((resolve, reject) => {
    const w = new Worker(fileURLToPath(import.meta.url), { workerData: { jobs: part } });
    w.on('message', (m) => {
      if (m.done) { resolve(); return; }
      results.push(m);
      fs.appendFileSync(file, `\n${JSON.stringify(m)}`);
      if (results.length % 50 === 0) console.log(`  ${results.length}/${all.length} · ${Math.round((Date.now() - started) / 1000)}초`);
    });
    w.on('error', reject);
    w.on('exit', (code) => { if (code) reject(new Error(`일꾼이 ${code} 로 끝남`)); });
  })));
  return results;
}

async function main() {
  const quick = process.argv.includes('--quick'), smoke = process.argv.includes('--smoke');
  const grid = smoke ? SMOKE : quick ? QUICK : GRID, tag = smoke ? '-smoke' : quick ? '-quick' : '';
  const jobs = [...jobsOf(grid), ...(grid === GRID ? jobsOf(BIG_CURVE) : [])], n = Math.max(1, Math.min(os.cpus().length - 1, 7));
  console.log(`구속 벤치마크: ${jobs.length}번 재기 · 일꾼 ${n}`);
  fs.mkdirSync(OUT, { recursive: true });
  const results = await runAll(jobs, n);
  fs.writeFileSync(path.join(OUT, `speed-bench${tag}.json`), JSON.stringify(results));
  const md = report(results, grid, `${smoke ? '돌아가는지만' : quick ? '빠른 확인' : '전체'} · ${jobs.length}번`);
  fs.writeFileSync(path.join(OUT, `speed-bench${tag}.md`), md);
  console.log(md);
}

if (isMainThread) main();
else workerMain();
