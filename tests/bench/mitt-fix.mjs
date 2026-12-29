#!/usr/bin/env node
// 구속 칸의 ②(미트 프레임) 추천을 이렇게 고치면 얼마나 좋아지고 어디서 나빠지나. docs/SPEED_BENCH.md 「② 추천을 고치면」 절의 표를 찍는다. 앱 코드는 바꾸지 않는다. CI 테스트가 아니다
//  A = 「끝 공의 다음 장」 대신 「끝 공의 그림이 처음 바뀌는 장」 · B = 끝 공 뒤로 AI 가 이어 본 공까지 따라간 다음 ② 를 잡는다(speed-broadcast.mjs ballsAfter)
//  준비: node tests/bench/measure-map.mjs end       AI 가 장마다 본 공(end.jsonl)
//        node tests/bench/mitt-fix.mjs pictures      그림이 바뀌는 시각(pictures.jsonl) — ffmpeg · ffprobe 가 있어야 한다
//  표:   node --no-warnings tests/bench/mitt-fix.mjs
//  기록은 모두 저장소 밖 <홈>/spraylab-measure 에 있다. 크게 바뀐 영상을 눈으로 보고 적은 것은 mitt-fix.json { 영상: 판정 }
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { autoSpeedMarks, pitchSpeed, releaseSpeed } from '../../js/motion/experiments.js';
import { firstFrameAfter } from '../../js/motion/mitt-zoom.js';
import { FLIGHT_M } from './pitch-synth.mjs';
import { HIDE_KMH, HOME, SCREEN_SUM_HEAD, ballsAfter, gunCell, lateCell, lastRuns, mitt, pictureAt, readScreens, screenSum, show, signed, truePicture } from './speed-broadcast.mjs';

const ENDS = path.join(HOME, 'end.jsonl'), PICTURES = path.join(HOME, 'pictures.jsonl'), SEEN_BY_EYE = path.join(HOME, 'mitt-fix.json');
const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const readLines = (file) => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);

// ── 그림이 바뀌는 시각 ───────────────────────────────────────────
const LOOK_S = [-0.1, 0.8];    // 끝 공 앞뒤로 볼 구간(초)
const COPY_OF_NEXT = 0.35;     // 앞 장과의 차이가 이웃 차이들의 이만큼도 안 되면 같은 그림(실제: 같은 그림 0.15 아래 · 다른 그림 0.46 위)
const WIDTH = 480;
const run = promisify(execFile), BIG = { encoding: 'buffer', maxBuffer: 2 ** 30 };

async function frameTimes(clip) {
  const { stdout } = await run('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'packet=pts_time', '-of', 'csv=p=0', clip]);
  return stdout.split('\n').map((l) => parseFloat(l)).filter(Number.isFinite).sort((a, b) => a - b);
}

// 이웃한 장마다 밝기가 다른 만큼(평균)
async function changes(clip, from, count) {
  const pick = `select='between(n,${from},${from + count - 1})',scale=${WIDTH}:-2`;
  const { stdout } = await run('ffmpeg', ['-v', 'error', '-threads', '2', '-i', clip, '-vf', pick, '-fps_mode', 'passthrough', '-pix_fmt', 'gray', '-f', 'rawvideo', '-'], BIG);
  const size = stdout.length / count;
  if (!Number.isInteger(size)) throw new Error('프레임 수가 맞지 않는다');
  return Array.from({ length: count - 1 }, (_, k) => {
    let sum = 0;
    for (let i = k * size; i < (k + 1) * size; i++) sum += Math.abs(stdout[i] - stdout[i + size]);
    return sum / size;
  });
}

// 앞 장과 같은 그림인 장을 뺀, 그림마다 처음 나오는 시각
function firstShown(times, diffs) {
  const isCopy = (k) => { const near = [diffs[k - 1], diffs[k + 1]].filter((d) => d !== undefined); return diffs[k] < COPY_OF_NEXT * Math.max(...near); };
  return times.filter((_, k) => !k || !isCopy(k - 1));
}

async function writePictures() {
  const clips = new Map(readJson(path.join(HOME, 'clips.json')).map((c) => [c.id, c.clip])), done = new Set(readLines(PICTURES).map((r) => r.id));
  const todo = [...new Map(readLines(ENDS).filter((r) => r.seen).map((r) => [r.id, r])).values()].filter((r) => !done.has(r.id));
  for (const { id, seen } of todo) {
    const end = seen.path.at(-1)[0], all = await frameTimes(clips.get(id));
    const from = all.findIndex((t) => t >= end + LOOK_S[0]), times = all.slice(from).filter((t) => t <= end + LOOK_S[1]);
    const starts = firstShown(times, await changes(clips.get(id), from, times.length));
    fs.appendFileSync(PICTURES, `${JSON.stringify({ id, starts, shown: times.length })}\n`);
  }
  console.log(`그림이 바뀌는 시각: 새로 잰 영상 ${todo.length}개`);
}

// ── ② 와 숫자 ─────────────────────────────────────────────────
//  · b = 뒤로 이어 본 공이 이만큼은 돼야 따라간다
const WAYS = [['지금', {}], ['A만', { a: true }], ['B만', { b: 1 }], ['둘 다', { a: true, b: 1 }],
  ['B만 · 2장부터', { b: 2 }], ['둘 다 · B는 2장부터', { a: true, b: 2 }]];
const B_ONLY = 2, BOTH = 3;   // WAYS 의 차례
const NEAR_S = 0.002;   // 시각을 적을 때 잘린 몫
const pictureOf = (starts) => (t) => starts.findLastIndex((s) => s <= t + NEAR_S);

// 앱과 똑같이(page-experiments.js fillAutoSpeed · openZoom) 두 칸과 ② 를 낸다 → { frame(② 프레임), picture(그 그림 번호), marks, added(이어 본 공 수) }
function suggest({ ai, seen }, starts, { a, b }) {
  const { fps } = ai, pic = pictureOf(starts), seenOn = b ? ballsAfter(seen, pic) : [], more = seenOn.length >= b ? seenOn : [];
  const end = (more.at(-1) || seen.path.at(-1))[0], endPic = pic(end);
  const marks = autoSpeedMarks({ start: { t: seen.letGo }, end: { t: end } }, { fps, slow: 1, stepS: seen.stepS });
  const shown = (frame) => pic((frame + 0.5) / fps);
  let frame = firstFrameAfter(marks.b.t, fps, Infinity);
  if (a) {
    while (shown(frame) === endPic && endPic < starts.length - 1) frame++;
    marks.b = untilNextPicture(starts, endPic, seen.stepS);
  }
  return { frame, picture: shown(frame), marks, added: more.length };
}

// A 의 미트 시각: 끝 공의 그림이 나온 때 ~ 그림이 바뀐 때의 가운데(앱은 「공을 본 간격」의 가운데)
function untilNextPicture(starts, k, stepS) {
  const half = Math.max(stepS, (starts[k + 1] ?? starts[k]) - starts[k]) / 2;
  return { t: starts[k] + half, auto: true, err: half };
}

// 「AI로 공 찾기」로 바로 나오는 숫자 | 숨기면 shown = false
function speedOf({ marks: { a, b } }, fps, gun) {
  const r = releaseSpeed(pitchSpeed({ t1: a.t, t2: b.t, fps, slow: 1, distance: FLIGHT_M, err1: a.err, err2: b.err }));
  return { ...r, gun, diff: r.kmh - gun, inside: r.low <= gun && gun <= r.high, shown: r.sane && r.avgKmh <= HIDE_KMH };
}

// ── 정답이 있는 영상(중계 구속을 아는 공) ────────────────────────────
function readKnown() {
  const runOf = lastRuns(ENDS), pictures = new Map(readLines(PICTURES).map((r) => [r.id, r.starts]));
  return readScreens().filter((r) => r && r.late).map(({ clip, late, ga }) => {
    const rec = runOf(clip), starts = pictures.get(rec.id);
    const ways = WAYS.map(([, way]) => {
      const got = suggest(rec, starts, way);
      return { ...got, late: pictureAt((got.frame + 0.5) / rec.ai.fps, clip) - truePicture(clip.b, clip), speed: speedOf(got, rec.ai.fps, clip.gun) };
    });
    checkSame(clip, ways[0], late[1], ga);
    return { clip, ways, slow: clip.gun <= SLOW_KMH + 0.5 };
  });
}

// 「지금」은 화면에서 받아 적은 것과 똑같아야 한다
function checkSame({ name }, now, late, ga) {
  assert.equal(now.late, late, `${name}: ② 가 화면과 다르다`);
  assert.deepEqual(now.speed.shown && [now.speed.kmh, now.speed.low, now.speed.high], ga ? [ga.kmh, ga.low, ga.high] : false, `${name}: 숫자가 화면과 다르다`);
}

const SLOW_KMH = 131;
const nameOf = (r) => r.clip.name.slice(3), lateText = (n) => `${Math.abs(n)}장 ${n < 0 ? '이름' : '늦음'}`;
const listOf = (rs) => rs.map(nameOf).join(' · ') || '-';

function showKnown() {
  const all = readKnown(), was = all.filter((r) => r.ways[0].speed.shown), hid = all.filter((r) => !r.ways[0].speed.shown);
  show('② 가 맞은 개수', ['고친 것', '맞음', '새로 맞게 된 것', '맞다가 틀리게 된 것', '남은 틀린 것'], WAYS.map(([name], i) => {
    const right = (r) => r.ways[i].late === 0, before = (r) => r.ways[0].late === 0;
    return [name, `${all.filter(right).length}/${all.length}`, listOf(all.filter((r) => right(r) && !before(r))), listOf(all.filter((r) => !right(r) && before(r))),
      all.filter((r) => !right(r)).map((r) => `${nameOf(r)}(${lateText(r.ways[i].late)})`).join(' · ')];
  }));
  show('② 가 바뀐 영상', ['영상', ...WAYS.map(([name]) => name), 'B 가 이은 공'], all.filter((r) => r.ways.some((w) => w.late !== r.ways[0].late))
    .map((r) => [r.clip.name, ...r.ways.map((w) => lateCell(w.late)), r.ways[B_ONLY].added]));
  const sums = (rs) => WAYS.map(([name], i) => screenSum(name, rs.length, rs.map((r) => r.ways[i].speed).filter((s) => s.shown)));
  show('바로 나온 숫자 · 지금 숫자가 나오는 영상', SCREEN_SUM_HEAD, sums(was));
  show('바로 나온 숫자 · 지금 숨은 영상', SCREEN_SUM_HEAD, sums(hid));
  show(`바로 나온 숫자 · 중계 ${SLOW_KMH}km/h 이하`, SCREEN_SUM_HEAD, sums(all.filter((r) => r.slow)));
  show('바로 나온 숫자 · 추천이 나온 영상 모두', SCREEN_SUM_HEAD, sums(all));
  const cell = ({ speed: s }) => (s.shown ? `${s.kmh} (${s.low}~${s.high}) ${signed(s.diff)}${s.inside ? '' : ' 범위 밖'}` : `숨음(평균 ${s.avgKmh})`);
  show('바로 나온 숫자 · 영상마다', ['영상', '중계 화면', ...WAYS.map(([name]) => name)], all.map((r) => [r.clip.name, gunCell(r.clip), ...r.ways.map(cell)]));
}

// ── 정답이 없는 영상까지: ② 가 몇 개, 몇 장 바뀌나 ───────────────────────
const FAR = 3;   // 이만큼 바뀐 것은 눈으로 본다
const byName = (p, q) => p.name.localeCompare(q.name, 'ko', { numeric: true });

function readOthers() {
  const runOf = lastRuns(ENDS), names = Object.keys(readJson(path.join(HOME, 'names.json')));
  const hits = new Set(readJson(path.join(HOME, 'clips.json')).filter((c) => c.eye.m === 'hit').map((c) => c.id));
  const batted = new Set(readJson(path.join(HOME, 'broadcast.json')).filter((r) => r.bat).map((r) => r.name));
  const known = new Set(mitt.map((r) => r.name)), pictures = new Map(readLines(PICTURES).map((r) => [r.id, r.starts]));
  const rows = names.map((name) => ({ name, rec: runOf({ name }) })).filter((r) => r.rec && !known.has(r.name)).sort(byName)
    .map((r) => ({ ...r, hit: hits.has(r.rec.id) || batted.has(r.name) }));
  const notYet = rows.filter((r) => r.rec.seen && !pictures.has(r.rec.id));
  if (notYet.length) console.log(`\n(그림이 바뀌는 시각을 아직 안 잰 영상 ${notYet.length}개는 뺐다)`);
  return rows.filter((r) => !notYet.includes(r)).map((r) => ({ ...r, ...(r.rec.seen && fixOf(r.rec, pictures.get(r.rec.id))) }));
}

// 고치면 ② 가 뒤로 가는 만큼(그림 수) — WAYS 의 「지금」 다음 차례대로
// speeds = 바로 나온 숫자(WAYS 차례대로)
function fixOf(rec, starts) {
  const got = WAYS.map(([, way]) => suggest(rec, starts, way));
  return { moves: got.slice(1).map((g) => g.picture - got[0].picture), speeds: got.map((g) => speedOf(g, rec.ai.fps, NaN)) };
}

const groupOf = (r) => r.name.slice(0, r.name.lastIndexOf('-')), isFar = (r) => r.moves.some((n) => n >= FAR);
function moveRow(name, rs) {
  const found = rs.filter((r) => r.moves), count = (i) => { const ns = found.map((r) => r.moves[i]).filter(Boolean).sort((p, q) => p - q); return ns.length ? `${ns.length}개 (${ns.join(' · ')})` : '0개'; };
  return [name, rs.length, found.length, ...WAYS.slice(1).map((_, i) => count(i)), found.filter(isFar).length];
}

const kmhText = (s) => (s.shown ? `${s.kmh}` : `숨음(평균 ${s.avgKmh})`);

function showOthers() {
  const all = readOthers(), thrown = all.filter((r) => !r.hit), hits = all.filter((r) => r.hit), judged = fs.existsSync(SEEN_BY_EYE) ? readJson(SEEN_BY_EYE) : {};
  const HEAD = ['묶음', '돌린 영상', 'AI 가 던진 공을 찾은 영상', ...WAYS.slice(1).map(([name]) => `${name}: ② 가 바뀐 영상(장 수)`), `${FAR}장 이상 바뀐 영상`];
  show('정답이 없는 영상 · 배트에 안 맞은 공', HEAD, [...Object.entries(Object.groupBy(thrown, groupOf)).map(([g, rs]) => moveRow(g, rs)), moveRow('모두', thrown)]);
  show('정답이 없는 영상 · 배트에 맞은 공', HEAD, [...Object.entries(Object.groupBy(hits, groupOf)).map(([g, rs]) => moveRow(g, rs)), moveRow('모두', hits)]);
  const far = all.filter((r) => r.moves && isFar(r));
  show(`${FAR}장 이상 바뀐 영상 하나씩`, ['영상', '배트에 맞음', ...WAYS.slice(1).map(([name]) => name), '바로 나온 숫자(지금 → 둘 다)', '눈으로 본 것'],
    far.map((r) => [r.name, r.hit ? '예' : '-', ...r.moves, `${kmhText(r.speeds[0])} → ${kmhText(r.speeds[BOTH])}`, judged[r.name] || '아직']));
  const opened = all.filter((r) => r.speeds && !r.speeds[0].shown && r.speeds[BOTH].shown);
  console.log(`\n숨어 있다가 「둘 다」로 고치면 숫자가 나오는 영상: ${opened.map((r) => `${r.name}(${kmhText(r.speeds[BOTH])})`).join(' · ') || '없음'}`);
}

function selfCheck() {
  assert.deepEqual(firstShown([0, 1, 2, 3, 4], [5, 0.2, 4, 0.1]), [0, 1, 3]);   // 1 = 2 · 3 = 4 가 같은 그림
  // 같은 그림이 두 장씩(30그림을 60fps 로): 끝 공은 2번 그림(4 · 5번 장)인데 뒤로 공이 하나 더 보인다
  const starts = [0, 1, 2, 3, 4, 5].map((k) => k / 30), ball = (k) => ({ balls: [[Math.floor(k / 2) * 10, 0, 1]] });
  const shots = [...[0, 1, 2, 3, 4, 5, 6, 7].map(ball), { balls: [] }, { balls: [] }];
  const rec = { ai: { fps: 60 }, seen: { letGo: 0, stepS: 1 / 60, staturePx: 100, shots, path: [0, 1, 2].map((k) => [k / 30, k * 10, 0]) } };
  assert.deepEqual(WAYS.map(([, way]) => { const s = suggest(rec, starts, way); return [s.frame, s.picture, s.added]; }), [[5, 2, 0], [6, 3, 0], [7, 3, 1], [8, 4, 1], [5, 2, 0], [6, 3, 0]]);
}

selfCheck();
if (process.argv[2] === 'pictures') await writePictures();
else { showKnown(); showOthers(); }
