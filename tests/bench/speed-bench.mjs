#!/usr/bin/env node
// 구속 자동 재기(투수 뒤 폰 영상) 벤치마크 — 정답을 아는 합성 영상(pitch-synth.mjs)을 앱 함수 그대로 잰다. CI 테스트가 아니다.
//  사용법: node tests/bench/speed-bench.mjs            (전체 · 8코어 약 수십 분)
//          node tests/bench/speed-bench.mjs --quick    (빠른 확인 · 조건 일부) · --smoke (8번 · 돌아가는지만)
//          중간에 멈춰도 된다 — 잰 것은 바로 저장하고, 같은 명령을 다시 치면 남은 것만 잰다(공 찾는 코드가 바뀌면 처음부터)
//          node tests/bench/speed-bench.mjs --recalc   (구속 계산만 고쳤을 때: 지난 전체 결과의 찾은 공으로 계산 · 표만 다시, 몇 초)
//          node tests/bench/speed-bench.mjs --release  (놓는 프레임 추천만: 투수 뒤 · 포수 뒤 — release-report.mjs. --quick 과 함께 쓸 수 있다)
//          컴퓨터를 같이 쓰고 있으면 환경 변수 BENCH_WORKERS=4 처럼 일꾼 수를 줄인다
//  결과: tests/bench/out/speed-bench.json(한 번 잴 때마다) · speed-bench.md(표)
//  · 앱 흐름(page-autoball.js measure → page-experiments.js fillAutoSpeed · compute · speedEndEarly)을 그대로 따른다:
//    pitchFrames(THROW_LOOK) → throwScene → ballWatch(findThrow) → throwMarks → autoSpeedMarks → pitchSpeed,
//    「공을 끝까지 못 따라갔어요」 = 150 km/h 초과 · 걸음 수를 넣었으면 endBeforePlate
//  · 두 단계: 공 찾기(measure — 오래 걸린다, 찾은 공을 저장)와 구속 계산(judge — 금방)
//  · 뼈대(손목 · 릴리스 시각)와 투수 키는 정답을 넣는다 — 공 찾기 · 시각 맞춤만 잰다
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { createHash } from 'node:crypto';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FLIGHT_M, OCCLUSIONS, SIZE, makeScene, poseFrames, renderFrame } from './pitch-synth.mjs';
import { report } from './speed-report.mjs';
import { judgeRelease, releaseJobs, releaseReport } from './release-report.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HERE, 'out');

const GRID = {
  fps: [30, 60, 120, 240],
  occ: Object.keys(OCCLUSIONS).filter((k) => !OCCLUSIONS[k].lateS),
  steps: [6, 10, 16],
  kmh: [90, 110, 130, 145],
  pitch: ['fast', 'curve'],
  phase: [0.1, 0.3, 0.5, 0.7, 0.9],
};
const QUICK = { ...GRID, kmh: [110, 145], phase: [0.3, 0.7] };
// 낙차가 유난히 큰 커브는 따로 본다(가림 없음만 · 표도 따로)
const BIG_CURVE = { ...GRID, occ: ['none'], pitch: ['curveBig'] };
// 얼룩을 따라가 끝이 늦는 공 — 걸음 수 검사 기준 비교(steps-sweep.mjs)에만 쓴다. 앱은 어느 fps 든 1/30초마다 봐서 두 fps 만 잰다
const LATE_END = { ...GRID, occ: Object.keys(OCCLUSIONS).filter((k) => OCCLUSIONS[k].lateS), fps: [30, 120] };
const SMOKE = { fps: [30, 240], occ: ['none', 'end10'], steps: [6, 16], kmh: [130], pitch: ['fast'], phase: [0.9] };
const STEP_ERRORS = [-2, -1, 1, 2];   // 걸음 수를 틀리게 넣었을 때(Q2)

// ── 한 번 재기(일꾼) ─────────────────────────────────────────
const appUrl = (f) => new URL(`../../js/motion/${f}`, import.meta.url);
const FIND_FILES = ['automove.js', 'autoball.js', 'autopitch.js'];

async function loadFinder() {
  const parts = await Promise.all(FIND_FILES.map((f) => import(appUrl(f).href)));
  return Object.assign({}, ...parts);
}

const DURATION_AFTER_S = 1.5;

function measure(app, job) {
  const scene = makeScene(job), { fps, tRel, cam } = scene, slow = 1;
  const pose = poseFrames(scene), tPose = pose.at[pose.main];   // 릴리스가 든 뼈대 칸의 시작(page-autoball.js pitchLook · frameCell)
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
  const { start, mid, end } = app.throwMarks(found, { size: SIZE, slow }), ball = ({ t, rw }) => ({ t, rw });
  return { ...job, truth, found: true, stepS: look.stepS, start: { t: start.t }, mid: mid.map(ball), end: { ...ball(end), tailCut: end.tailCut } };
}

// ── 구속 계산(주인) ─────────────────────────────────────────────
// 사람이 정답 프레임을 고른 칸: 그 순간 뒤 첫 프레임(「손을 떠난 · 미트에 닿은 첫 프레임」)의 가운데 — page-experiments.js 「지금 프레임」과 같다
const tapAt = (eventS, fps) => ({ t: (Math.ceil(eventS * fps - 1e-6) + 0.5) / fps });

// 손으로 고른 칸이 섞인 구속 { endOnly(끝만 손), startOnly(놓는 순간만 손), both(둘 다 손) } — 자동 칸은 찾은 그대로
function tappedSpeeds(speed, { a, b }, { truth, fps }) {
  const handA = tapAt(truth.tRel, fps), handB = tapAt(truth.tHit, fps);
  return { endOnly: speed(a, handB), startOnly: speed(handA, b), both: speed(handA, handB) };
}

// page-experiments.js fillAutoSpeed · compute · speedEndEarly 와 같은 계산 → 잰 것 + { a, b(두 칸 시각), r(구속), tapped(사람이 정답 프레임을 골랐을 때), early(걸음 오차마다 일찍 끊긴 것으로 봤나) }
function judge(app, m) {
  if (!m.found) return m;
  const slow = 1, { a, b } = app.autoSpeedMarks(m, { fps: m.fps, slow, stepS: m.stepS });
  const speed = (p, q) => app.pitchSpeed({ t1: p.t, t2: q.t, err1: p.err, err2: q.err, fps: m.fps, slow, distance: FLIGHT_M });
  const r = speed(a, b), tapped = tappedSpeeds(speed, { a, b }, m);
  const sizesEarly = (steps) => {
    const cam = app.cameraFromSteps(steps, 'pro');   // 0걸음 아래면 null — 앱도 그때는 안 거른다(speedSizesEarly)
    return Boolean(cam) && app.endBeforePlate({ balls: [...m.mid, m.end], tRelease: m.start.t, end: m.end, cameraM: cam.m, flightM: FLIGHT_M, slow });
  };
  const early = Object.fromEntries([0, ...STEP_ERRORS].map((d) => [d, sizesEarly(m.steps + d)]));
  return { ...m, a: a.t, b: b.t, r, tapped, early };
}

async function workerMain() {
  const app = await loadFinder();
  for (const job of workerData.jobs) parentPort.postMessage(measure(app, job));
  parentPort.postMessage({ done: true });
}

// ── 모으기(주인) ─────────────────────────────────────────────
function jobsOf(grid) {
  const jobs = [];
  for (const fps of grid.fps) for (const occ of grid.occ) for (const steps of grid.steps)
    for (const kmh of grid.kmh) for (const pitch of grid.pitch) for (const phase of grid.phase) jobs.push({ fps, occ, steps, kmh, pitch, phase });
  return jobs;
}

// 찾은 공을 한 줄씩 쌓는 파일 — 이름에 코드 지문을 넣어, 공 찾는 코드나 합성 영상이 바뀌면 옛 결과를 쓰지 않는다
//  · 지문 = 공 찾는 앱 파일과 그것들이 부르는 파일 전부 + 합성 영상 + measure(). ?v= 번호만 오른 것은 뺀다
//  · experiments.js 도 든다(공 찾기가 그 안의 함수를 쓴다) → 구속 계산만 고쳤으면 --recalc
function appSources(names, seen = new Set()) {
  for (const name of names) {
    if (seen.has(name)) continue;
    seen.add(name);
    const code = fs.readFileSync(fileURLToPath(appUrl(name)), 'utf8');
    appSources([...code.matchAll(/from '\.\/([\w-]+\.js)/g)].map((m) => m[1]), seen);
  }
  return [...seen].sort();
}

function progressFile() {
  const h = createHash('sha256').update(measure.toString());
  const sources = [path.join(HERE, 'pitch-synth.mjs'), ...appSources(FIND_FILES).map((f) => fileURLToPath(appUrl(f)))];
  for (const f of sources) h.update(fs.readFileSync(f, 'utf8').replace(/\?v=\d+/g, '').replace(/\r/g, ''));
  return path.join(OUT, `progress-${h.digest('hex').slice(0, 12)}.jsonl`);
}

const keyOf = (j) => [j.fps, j.occ, j.view, j.steps, j.behindM, j.sideM, j.kmh, j.pitch, j.phase, j.inHand, j.poseEarlyS].join('|');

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

const workerCount = () => Number(process.env.BENCH_WORKERS) || Math.max(1, Math.min(os.cpus().length - 1, 7));

// 놓는 프레임 추천 벤치
async function releaseMain(quick) {
  const jobs = releaseJobs({ quick }), n = workerCount(), out = path.join(OUT, `release-bench${quick ? '-quick' : ''}`);
  console.log(`놓는 프레임 벤치마크: ${jobs.length}번 재기 · 일꾼 ${n}`);
  fs.mkdirSync(OUT, { recursive: true });
  const [marks, zoom, measured] = await Promise.all([import(appUrl('experiments.js').href), import(appUrl('mitt-zoom.js').href), runAll(jobs, n)]);
  const judged = measured.map((m) => judgeRelease({ ...marks, ...zoom }, m)), md = releaseReport(judged);
  fs.writeFileSync(`${out}.json`, JSON.stringify(judged));
  fs.writeFileSync(`${out}.md`, md);
  console.log(md);
}

async function main() {
  const quick = process.argv.includes('--quick'), smoke = process.argv.includes('--smoke'), recalc = process.argv.includes('--recalc');
  const grid = recalc ? GRID : smoke ? SMOKE : quick ? QUICK : GRID, tag = smoke ? '-smoke' : quick ? '-quick' : '';
  const jobs = [grid, ...(grid === GRID ? [BIG_CURVE, LATE_END] : [])].flatMap(jobsOf);
  const n = workerCount();
  console.log(`구속 벤치마크: ${jobs.length}번 재기 · 일꾼 ${n}`);
  fs.mkdirSync(OUT, { recursive: true });
  const json = path.join(OUT, `speed-bench${tag}.json`);
  const measured = recalc ? JSON.parse(fs.readFileSync(json, 'utf8')) : await runAll(jobs, n), app = await import(appUrl('experiments.js').href);
  const results = measured.map((m) => judge(app, m));
  fs.writeFileSync(json, JSON.stringify(results));
  const md = report(results, grid, `${smoke ? '돌아가는지만' : quick ? '빠른 확인' : '전체'} · ${results.length}번`);
  fs.writeFileSync(path.join(OUT, `speed-bench${tag}.md`), md);
  console.log(md);
}

if (isMainThread) (process.argv.includes('--release') ? releaseMain(process.argv.includes('--quick')) : main());
else workerMain();
