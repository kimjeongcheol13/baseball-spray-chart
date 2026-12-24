#!/usr/bin/env node
// 무브먼트 시각 벤치마크 — 시작이 늦고 끝이 이르면 휨 · 평균 구속이 얼마나 틀리나. 앱 코드는 바꾸지 않는다. CI 테스트가 아니다
//  node tests/bench/move-bench.mjs            docs/MOVE_BENCH.md 의 「표」 표시 사이를 채운다(1~2분)
//  node tests/bench/move-bench.mjs --print    고치지 않고 화면에만
//  실제 영상 표는 저장소 밖 <홈>/spraylab-measure 의 조사 기록(measure-map.mjs)으로 만든다(확대해서 다시 읽은 프레임 reread.json 도 거기). 그 폴더가 없으면 합성 공 표만 채운다
//  영상은 「묶음-번호」로만 적는다(대응표 names.json 은 저장소에 두지 않는다)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MIN_SIZE_PX, endBeforePlate, movement, pitchSpeed } from '../../js/motion/experiments.js';
import { CAMERAS, SIZE, errorOf, measure, measureWithTimes, shiftedBalls, shoot } from './move-synth.mjs';
import { FLIGHT_M, PITCHES } from './pitch-synth.mjs';

const HOME = process.env.SPRAYLAB_MEASURE || path.join(os.homedir(), 'spraylab-measure');
const DOC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../docs/MOVE_BENCH.md');
const SPEEDS = [90, 100, 110, 120, 130, 140], PITCH_KEYS = ['fast', 'curve'], FPS = [30, 60, 120];
const EARLY = [0, 1, 2, 3, 4, 5, 6], LATE = [0, 1, 2, 3];
const AUTO_END_KMH = 150;    // page-experiments.js 와 같은 값
const AVG_OF_RELEASE = 0.95; // experiments.js 와 같은 값: 날아간 평균 ÷ 구속계 값
const BAD_CM = 10;           // 휨이 이만큼 넘게 틀리면 「틀림」으로 센다

// ── 작은 도구 ────────────────────────────────────────────────
const table = (head, rows) => [head, head.map(() => '---'), ...rows].map((r) => `| ${r.join(' | ')} |`).join('\n');
const signed = (v) => { const n = Math.round(v); return n > 0 ? `+${n}` : String(n); };
const range = (vs) => { const lo = signed(Math.min(...vs)), hi = signed(Math.max(...vs)); return lo === hi ? lo : `${lo} ~ ${hi}`; };
const percent = (flags) => `${Math.round(100 * flags.filter(Boolean).length / flags.length)}%`;
const quantile = (vs, q) => [...vs].sort((a, b) => a - b)[Math.min(vs.length - 1, Math.floor(q * vs.length))];
const cross = (as, bs) => as.flatMap((a) => bs.map((b) => [a, b]));

let seed = 1;
const random = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
const gauss = () => Math.sqrt(-2 * Math.log(random())) * Math.cos(2 * Math.PI * random());

const scenes = Object.fromEntries(Object.keys(CAMERAS).map((key) => [key, cross(SPEEDS, PITCH_KEYS).map(([kmh, pitch]) => ({ kmh, pitch, ...shoot(kmh, pitch, key) }))]));

// ── 합성 공 1: 시작 · 끝이 몇 장 어긋나면 ─────────────────────────
const errorAt = (scene, fps, late, early) => errorOf(measure(scene, shiftedBalls(scene, fps, late, early), fps), scene.truth);

// 카메라 · fps 마다 한 줄, 어긋난 장 수마다 한 칸(여러 공의 가장 작은 ~ 가장 큰 오차)
function breakTable(key, pitch, steps, shiftOf) {
  const rows = cross(Object.keys(CAMERAS), FPS).map(([cam, fps]) => {
    const list = scenes[cam].filter((s) => s.pitch === pitch);
    return [CAMERAS[cam].name, fps, ...steps.map((n) => range(list.map((s) => errorAt(s, fps, ...shiftOf(n))[key])))];
  });
  return table(['카메라 자리', 'fps', ...steps.map((n) => `${n}장`)], rows);
}

function breakTables(steps, shiftOf) {
  return cross(PITCH_KEYS, [['hb', '가로 휨'], ['ivb', '세로 휨(떠오름)']])
    .map(([pitch, [key, name]]) => `**${PITCHES[pitch].name} — ${name} 오차 (cm)**\n\n${breakTable(key, pitch, steps, shiftOf)}`).join('\n\n');
}

// 평균 구속 오차는 카메라 자리와 상관없고, 시작이 늦으나 끝이 이르나 같다
function speedTable() {
  const rows = cross(SPEEDS, FPS).map(([kmh, fps]) => {
    const scene = scenes.phone.find((s) => s.kmh === kmh && s.pitch === 'fast');
    return [kmh, scene.truth.kmh.toFixed(0), fps, ...EARLY.map((n) => signed(errorAt(scene, fps, 0, n).kmh))];
  });
  return table(['놓는 순간 km/h', '정답 평균', 'fps', ...EARLY.map((n) => `${n}장`)], rows);
}

// 정답 휨(카메라와 상관없다)
function truthTable() {
  const at = (kmh, pitch) => scenes.phone.find((s) => s.kmh === kmh && s.pitch === pitch).truth;
  const cell = (t) => `${signed(-t.hb)} / ${signed(t.ivb)}`;   // 오른손 투수의 팔 쪽 +
  return table(['놓는 순간 km/h', ...PITCH_KEYS.map((p) => `${PITCHES[p].name} (팔 쪽 / 떠오름)`)], SPEEDS.map((v) => [v, ...PITCH_KEYS.map((p) => cell(at(v, p)))]));
}

// ── 합성 공 2: 지금 거르기가 얼마나 잡나 ──────────────────────────
const SIZE_NOISE = 0.05, SIZE_TRIES = 20;   // 공 크기를 잰 값의 흔들림(비율) · 되풀이

// 공 크기로 「끝 공이 홈 전」이라고 보나(걸음 수를 맞게 넣은 투수 뒤 폰). 앱처럼 폭 1280 으로 줄인 그림에서, 초당 30장까지만 잰다
const SEEN_WIDTH = 1280, SEEN_FPS = 30;   // page-autoball.js MAX_SIDE · automove.js MAX_FPS
function sizesSayEarly(scene, balls, fps) {
  const measurable = (b, i) => i > 0 && i % (fps / SEEN_FPS) === 0 && b.rw * SEEN_WIDTH >= MIN_SIZE_PX;
  const seen = balls.filter(measurable).map((b) => ({ t: b.t, rw: b.rw * (1 + SIZE_NOISE * gauss()) }));
  return endBeforePlate({ balls: seen, tRelease: balls[0].t, end: balls.at(-1), cameraM: scene.setup.cameraM, flightM: FLIGHT_M });
}

const ALL_CAMERAS = Object.keys(CAMERAS);
const outOfRange = (r) => !r.sane, tooFast = (r) => !r.sane || r.avgKmh > AUTO_END_KMH;
const FILTERS = [
  { name: '손으로 찍은 끝 — 말이 되는 범위만', cams: ALL_CAMERAS, caught: outOfRange },
  { name: '자동 끝 — 범위 + 150km/h', cams: ALL_CAMERAS, caught: tooFast },
  { name: '위와 같고 투수 뒤 폰만', cams: ['phone'], caught: tooFast },
  { name: '투수 뒤 폰, 걸음 수 넣음 — 공 크기까지', cams: ['phone'], caught: (r, ...seen) => tooFast(r) || sizesSayEarly(...seen) },
];
const isBad = (e) => Math.max(Math.abs(e.hb), Math.abs(e.ivb)) > BAD_CM;

// 거르기 하나 · fps 하나 · 끝이 n장 이를 때 → [{ caught, bad }]
function filtered({ cams, caught }, fps, n) {
  const list = cams.flatMap((c) => scenes[c]);
  return list.flatMap((s) => {
    const balls = shiftedBalls(s, fps, 0, n), r = measure(s, balls, fps), bad = isBad(errorOf(r, s.truth));
    return Array.from({ length: SIZE_TRIES }, () => ({ caught: caught(r, s, balls, fps), bad }));
  });
}
function filterTable(flag) {
  seed = 1;
  const rows = cross(FILTERS, FPS).map(([f, fps]) => [f.name, fps, ...EARLY.map((n) => percent(filtered(f, fps, n).map(flag)))]);
  return table(['거르기', 'fps', ...EARLY.map((n) => `${n}장`)], rows);
}

// 정답이 앱이 보여 주는 범위(low ~ high) 밖에 있는 비율 — 가로나 세로 중 하나라도
const outside = (v, truth) => truth < v.low || truth > v.high;
function rangeTable() {
  const rows = cross(Object.keys(CAMERAS), FPS).map(([cam, fps]) => [CAMERAS[cam].name, fps, ...EARLY.map((n) => percent(scenes[cam].map((s) => {
    const r = measure(s, shiftedBalls(s, fps, 0, n), fps);
    return outside(r.hb, s.truth.hb) || outside(r.ivb, s.truth.ivb);
  })))]);
  return table(['카메라 자리', 'fps', ...EARLY.map((n) => `${n}장`)], rows);
}

// ── 합성 공 3: 고칠 후보 ─────────────────────────────────────────
// 실제처럼: 프레임은 놓는 순간과 어긋나 찍히고(phase), 공 자리는 조금 흔들리고, ① · ② 는 사람이 고른 프레임(놓은 뒤 첫 장 · 닿은 뒤 첫 장)
const PHASES = [0.125, 0.375, 0.625, 0.875], BALL_NOISE_PX = 0.5, NOISE_TRIES = 5;
const wobble = (b) => ({ ...b, x: b.x + BALL_NOISE_PX * gauss() / SIZE.width, y: b.y + BALL_NOISE_PX * gauss() / SIZE.height });

// ① · ② 는 사건 뒤 첫 장이라 사건보다 평균 반 장 늦다 → 반 장 앞당긴다(두 칸을 똑같이 옮기니 구속은 그대로)
const eventTimes = ({ t1, t2 }, fps) => ({ t1: t1 - 0.5 / fps, t2: t2 - 0.5 / fps });

// 한 공을 찍은 영상: 날아가는 동안의 공들 · 구속 칸의 ① ②
function film(scene, fps, phase, { firstEarly = 0, lastEarly = 0 } = {}) {
  const at = (i) => (i + phase) / fps, flying = [];
  for (let i = 0; at(i) < scene.T; i++) flying.push(wobble(scene.ball(at(i))));
  const picks = { t1: at(-firstEarly), t2: at(flying.length - lastEarly) };
  return { flying, picks: eventTimes(picks, fps), speed: pitchSpeed({ ...picks, fps, slow: 1, distance: FLIGHT_M }).kmh };
}

const FIXES = [
  { name: '지금', run: ({ scene, fps, found }) => measure(scene, found, fps) },
  { name: '가. 구속 칸 값 빌리기', run: ({ scene, fps, found, speed }) => measure(scene, found, fps, { kmh: speed / AVG_OF_RELEASE }) },
  { name: '나. 끝 공 확인받기', run: ({ scene, fps, late, flying }) => measure(scene, flying.slice(late), fps) },
  { name: '나 (한 장 이르게 고름)', run: ({ scene, fps, late, flying }) => measure(scene, flying.slice(late, -1), fps) },
  { name: '가 + 나', run: ({ scene, fps, late, flying, speed }) => measure(scene, flying.slice(late), fps, { kmh: speed / AVG_OF_RELEASE }) },
  { name: '다. ① · ② 시각 쓰기', run: ({ scene, found, picks }) => measureWithTimes(scene, found, picks) },
];
const CASES = [
  { name: '어긋남 없음(가장 좋은 때)', late: 0, early: 0 },
  { name: '시작 1장 늦음', late: 1, early: 0 },
  { name: '시작 2장 늦음', late: 2, early: 0 },
  { name: '끝 3장 이름', late: 0, early: 3 },
  { name: '끝 6장 이름', late: 0, early: 6 },
  { name: '시작 1장 늦고 끝 3장 이름', late: 1, early: 3 },
  { name: '끝 3장 이름, 구속 칸 ① · ② 둘 다 1장 이름', late: 0, early: 3, picked: { firstEarly: 1, lastEarly: 1 } },
  { name: '끝 3장 이름, 구속 칸 ② 만 3장 이름', late: 0, early: 3, picked: { lastEarly: 3 } },
];

function fixErrors({ run }, { late, early, picked }, fps, cam) {
  seed = 1;   // 후보마다 같은 흔들림으로 견준다
  return cross(scenes[cam], PHASES).flatMap(([scene, phase]) => Array.from({ length: NOISE_TRIES }, () => {
    const shot = film(scene, fps, phase, picked), found = shot.flying.slice(late, shot.flying.length - early);
    return errorOf(run({ scene, fps, late, found, ...shot }), scene.truth);
  }));
}
const absAt = (errors, key, q) => Math.round(quantile(errors.map((e) => Math.abs(e[key])), q));
function fixTable(fps) {
  const rows = cross(CASES, FIXES).map(([c, f]) => {
    const each = Object.keys(CAMERAS).map((cam) => fixErrors(f, c, fps, cam)), all = each.flat();
    const cell = (key) => `${absAt(all, key, 0.5)} (${absAt(all, key, 0.9)})`;
    return [c.name, f.name, cell('hb'), cell('ivb'), cell('kmh'), percent(all.map(isBad)), ...each.map((e) => percent(e.map(isBad)))];
  });
  return table(['어긋남', '방법', '가로 cm', '세로 cm', '평균 km/h', `휨이 ${BAD_CM}cm 넘게 틀림`, ...Object.values(CAMERAS).map((c) => c.name)], rows);
}

// 후보 라: 무브먼트의 평균이 구속 칸보다 gap km/h 넘게 다르면 막기 → 막히는 비율
const GAPS = [5, 10, 15];
function gapTable() {
  const rows = cross(CASES, [30, 60]).map(([{ name, late, early, picked }, fps]) => {
    const gaps = cross(scenes.phone, PHASES).map(([scene, phase]) => {
      const { flying, speed } = film(scene, fps, phase, picked);
      return Math.abs(measure(scene, flying.slice(late, flying.length - early), fps).avgKmh - speed);
    });
    return [name, fps, ...GAPS.map((g) => percent(gaps.map((v) => v > g)))];
  });
  return table(['어긋남', 'fps', ...GAPS.map((g) => `${g}km/h 넘게 다르면`)], rows);
}

// ── 실제 영상 ─────────────────────────────────────────────────
const readJson = (file) => JSON.parse(fs.readFileSync(path.join(HOME, file), 'utf8'));
const readRuns = (name) => new Map(fs.readFileSync(path.join(HOME, `${name}.jsonl`), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).map((r) => [r.id, r]));
const seconds = (text) => Number(/([\d.]+)초/.exec(text)[1]);
const frameAt = (t, fps) => Math.floor(t * fps + 0.01);   // 기록이 소수 셋째 자리라 조금 넉넉히
const kmhOf = (dt) => FLIGHT_M / dt * 3.6;

// 저장된 구속 칸 { t1, t2, kmh, low, high } | null
function savedSpeed(run) {
  const s = run && run.speed, look = s && (s.zoomed.save ? s.zoomed : s.boxed);
  if (!look || !look.save) return null;
  const [t1, t2] = look.got.map(seconds);
  const [kmh, low, high] = /약 (\d+) km\/h \(범위 (\d+)~(\d+)\)/.exec(look.result).slice(1).map(Number);
  return { t1, t2, kmh, low, high };
}

// 자동으로 찾은 길. 앱의 시각은 프레임이 시작하는 때라 손으로 찍은 칸(프레임 가운데)에 맞춘다
function foundPath(run) {
  const slot = run && run.slots && run.slots['무브먼트'], points = slot && slot.found && slot.found.path;
  return points ? { fps: slot.fps, balls: points.map((b) => ({ ...b, t: b.t + 0.5 / slot.fps })) } : null;
}

const setupOf = ({ w, h, look }) => {
  const [p, q] = look.move.rubber.ends.map(([x, y]) => ({ x, y }));
  return { view: 'center', size: { width: w, height: h }, flightM: FLIGHT_M, slow: 1, rubber: { p, q } };
};

// 구속 칸과 함께 견줄 영상들 [{ name, clip, seen([놓은 뒤 첫 장, 잡히거나 맞은 첫 장, 배트에 맞았으면 '맞음'] — 확대해서 다시 읽은 프레임), speed, hand(무브먼트 칸 기록) | null, auto(자동 길) | null }]
function loadClips() {
  const hand = readRuns('hand'), move = readRuns('move'), auto = readRuns('auto');
  const nameOf = new Map(Object.entries(readJson('names.json')).map(([name, id]) => [id, name])), reread = readJson('reread.json');
  return readJson('clips.json').map((clip) => {
    const m = move.get(clip.id), saved = m && m.move && m.move.save ? m.move : null;
    const name = nameOf.get(clip.id);
    return { name, clip, seen: reread[name], speed: savedSpeed(hand.get(clip.id)), hand: saved, auto: foundPath(auto.get(clip.id)) };
  }).filter((c) => c.speed);
}

// 시작이 몇 장 늦고 끝이 몇 장 이른가(+ = 늦음 · 이름)
function shiftOf({ t1, t2 }, start, end, fps) {
  const [a, b, s, e] = [t1, t2, start, end].map((t) => frameAt(t, fps));
  return { a, b, s, e, late: s - a, early: b - e };
}
function countBy(list, key) {
  const counts = new Map();
  for (const x of list) counts.set(x[key], (counts.get(x[key]) || 0) + 1);
  return [...counts].sort((p, q) => p[0] - q[0]).map(([n, c]) => `${signed(n)}장 ${c}개`).join(' · ');
}

// 1a. 두 칸이 다 저장된 영상
function savedRows(clips) {
  return clips.filter((c) => c.hand).map(({ name, clip, seen, speed, hand }) => {
    const start = seconds(hand.got[4]), end = seconds(hand.got[5]);
    return { name, seen, how: clip.look.move.auto ? '자동' : '손', fps: hand.fps, ...shiftOf(speed, start, end, hand.fps), speed: speed.kmh, move: Math.round(kmhOf(end - start)) };
  });
}
const shiftRow = (r) => [r.name, r.how, r.fps, `${r.a} → ${r.b}`, `${r.s} → ${r.e}`, signed(r.late), signed(r.early), r.speed, r.move, signed(r.move - r.speed)];
const SHIFT_HEAD = ['영상', '무브먼트 공', 'fps', '구속 ① → ②', '무브먼트 시작 → 끝', '시작 늦음(장)', '끝 이름(장)', '구속 칸', '무브먼트 평균', '차이'];
const AUTO_HEAD = [...SHIFT_HEAD, '150km/h 거르기'], caughtCell = (r) => (r.move > AUTO_END_KMH ? '걸림' : '통과');

// 확대해서 다시 읽은 프레임과 견주기: − 는 이르다 · + 는 늦다. 무브먼트 끝은 마지막으로 보인 장(잡히거나 맞기 바로 앞 장)과 견준다
const SEEN_HEAD = ['영상', '무브먼트 공', 'fps', '다시 읽은 놓음 → 잡힘 · 맞음', '무브먼트 시작', '무브먼트 끝', '구속 ①', '구속 ②', '다시 읽은 평균', '구속 칸', '무브먼트 평균'];
const caught = (rows) => rows.filter((r) => r.seen && r.seen[1]);   // 땅에 튀어 잡힌 순간이 없는 영상은 뺀다
const offsets = ({ seen: [out, hit], a, b, s, e }) => ({ start: s - out, end: e - (hit - 1), one: a - out, two: b - hit });
const BAT_M = 0.43;   // 배트에 맞은 공은 이만큼 덜 난다(앱 구속 칸과 같은 값)
const seenKmh = ({ seen: [out, hit, batted], fps }) => Math.round((FLIGHT_M - (batted ? BAT_M : 0)) / ((hit - out) / fps) * 3.6);
function seenRow(r) {
  const o = offsets(r), [out, hit, batted] = r.seen, frames = `${out} → ${hit}${batted ? ' (맞음)' : ''}`;
  return [r.name, r.how, r.fps, frames, ...[o.start, o.end, o.one, o.two].map(signed), seenKmh(r), r.speed, r.move];
}
const SEEN_PARTS = [['start', '무브먼트 시작'], ['end', '무브먼트 끝'], ['one', '구속 ①'], ['two', '구속 ②']];
const seenSummary = (rows) => table(['무엇이', '이름(−)', '맞음', '늦음(+)', '평균(ms)'], SEEN_PARTS.map(([key, name]) => {
  const vs = rows.map((r) => ({ n: offsets(r)[key], ms: offsets(r)[key] / r.fps * 1000 }));
  const count = (test) => `${vs.filter(test).length}개`;
  return [name, count((v) => v.n < 0), count((v) => v.n === 0), count((v) => v.n > 0), signed(vs.reduce((sum, v) => sum + v.ms, 0) / vs.length)];
}));
const summary = (rows) => {
  const ms = (key) => Math.round(rows.reduce((s, r) => s + r[key] / r.fps, 0) / rows.length * 1000);
  return `시작 늦음: ${countBy(rows, 'late')} (평균 ${ms('late')}ms)\n\n끝 이름: ${countBy(rows, 'early')} (평균 ${ms('early')}ms)`;
};

// 1b. 자동 길을 찾은 영상
const autoRows = (clips) => clips.filter((c) => c.auto).map(({ name, seen, speed, auto: { fps, balls } }) => {
  const start = balls[0].t, end = balls.at(-1).t;
  return { name, seen, how: '자동', fps, ...shiftOf(speed, start, end, fps), speed: speed.kmh, move: Math.round(kmhOf(end - start)) };
});
const isSameThrow = (r) => Math.abs(r.late) / r.fps < 0.3;   // 0.3초 넘게 떨어졌으면 다른 움직임을 공으로 잡은 것

// 2. 실제 영상의 휨: 지금 · 구속 칸 값만 빌림 · ① ② 시각을 씀 · 다시 읽은 시각을 씀(정답에 가장 가깝다)
function realBreaks({ clip, seen, speed: { kmh, t1, t2 } }, { balls, fps }) {
  const setup = setupOf(clip), frameTimes = { t1: (seen[0] + 0.5) / fps, t2: (seen[1] + 0.5) / fps };
  const timed = (at) => {
    const times = eventTimes(at, fps), flying = balls.filter((b) => b.t > times.t1 && b.t < times.t2);   // 놓기 앞 · 잡힌 뒤의 점은 던진 공이 아니다
    return measureWithTimes({ setup }, flying, times);
  };
  return { now: movement({ ...setup, balls, fps }), borrowed: movement({ ...setup, balls, fps, kmh: kmh / AVG_OF_RELEASE }), timed: timed({ t1, t2 }), seen: timed(frameTimes) };
}
const pair = (r) => `${signed(r.hb.cm)} / ${signed(r.ivb.cm)}`;
// 손으로 찍은 공: 앱처럼 그 프레임의 가운데 시각으로 맞춘다
const tappedBalls = (clip, fps) => clip.look.move.balls.map(([t, x, y]) => ({ t: (frameAt(t, fps) + 0.5) / fps, x, y }));
const hasRubber = ({ clip: { look } }) => Boolean(look && look.move && look.move.rubber);
const apart = (p, q) => Math.max(Math.abs(p.hb.cm - q.hb.cm), Math.abs(p.ivb.cm - q.ivb.cm));
const comparable = (clips, ballsOf) => clips.filter((c) => hasRubber(c) && c.seen && c.seen[1] && ballsOf(c));
function realTable(clips, ballsOf) {
  const rows = comparable(clips, ballsOf).map((c) => {
    const r = realBreaks(c, ballsOf(c)), far = (x) => apart(x, r.seen);
    return [c.name, pair(r.now), pair(r.borrowed), pair(r.timed), pair(r.seen), far(r.now), far(r.borrowed), far(r.timed)];
  });
  const middle = ['가운데값', '', '', '', '', ...[5, 6, 7].map((i) => quantile(rows.map((r) => r[i]), 0.5))];
  return table(['영상', '지금 (가로 / 세로)', '구속 칸 값만 빌림', '① · ② 시각을 씀', '다시 읽은 시각을 씀', '지금의 차이', '값만 빌림의 차이', '① · ② 의 차이'], [...rows, middle]);
}

// 고친 앱: 투수 뒤 중계 화면은 구속 칸에서 잰 값(measured)으로 비행 시간을 잡는다. 배트에 맞은 공은 구속 칸이 값을 넘겨주지 않아 그대로다
//  · 기준 = 다시 읽은 시각을 쓴 휨 · 가림 = 화면이 숫자를 숨긴다(말이 안 되는 값 · 자동 끝 공 평균 150km/h 초과 — page-experiments.js)
function fixedRow(c, { balls, fps }, isAuto) {
  const base = { ...setupOf(c.clip), balls, fps }, batted = Boolean(c.seen[2]);
  const now = movement(base), after = batted ? now : movement({ ...base, measured: c.speed }), truth = realBreaks(c, { balls, fps }).seen;
  const hidden = (r) => !r.sane || (isAuto && r.ballsKmh > AUTO_END_KMH);
  return { name: c.name, batted, now, after, truth, hidden: { now: hidden(now), after: hidden(after) }, off: { now: apart(now, truth), after: apart(after, truth) } };
}
const covers = (r, truth) => !outside(r.hb, truth.hb.cm) && !outside(r.ivb, truth.ivb.cm);
const widths = (r) => `${r.hb.high - r.hb.low} / ${r.ivb.high - r.ivb.low}`;
const shownPair = (r, hidden) => `${pair(r)}${hidden ? ' (가림)' : ''}`;
const FIXED_HEAD = ['영상', '지금 (가로 / 세로)', '고친 뒤', '기준', '지금의 차이', '고친 뒤의 차이', '지금 범위 폭', '고친 뒤 범위 폭', '비고'];
const fixedCells = (r) => [
  r.name, shownPair(r.now, r.hidden.now), shownPair(r.after, r.hidden.after), pair(r.truth), r.off.now, r.off.after, widths(r.now), widths(r.after),
  r.batted ? '배트에 맞은 공 — 그대로' : '',
];
// 여러 영상을 한 줄로: 차이의 가운데값 · 10cm 넘게 틀린 수 · 범위가 기준을 담은 수
function fixedLine(name, rows) {
  const count = (test) => rows.filter(test).length, both = (f) => ['now', 'after'].map(f).join(' → ');
  if (!rows.length) return [name, 0, '-', '-', '-'];
  const middle = both((k) => quantile(rows.map((r) => r.off[k]), 0.5));
  const bad = both((k) => count((r) => r.off[k] > BAD_CM));
  const covered = both((k) => count((r) => covers(r[k], r.truth)));
  return [name, rows.length, middle, bad, covered];
}
const SUMMARY_HEAD = ['어떤 영상', '개수', '차이의 가운데값 (cm)', `${BAD_CM}cm 넘게 틀림 (개)`, '범위가 기준을 담음 (개)'];
function fixedParts(clips, handOf, autoOf) {
  const rowsOf = (ballsOf, isAuto) => comparable(clips, ballsOf).map((c) => fixedRow(c, ballsOf(c), isAuto));
  const hand = rowsOf(handOf, false), auto = rowsOf(autoOf, true), borrowed = (r) => !r.batted;
  const autoUsed = auto.filter(borrowed);
  return {
    고친손: table(FIXED_HEAD, hand.map(fixedCells)), 고친자동: table(FIXED_HEAD, auto.map(fixedCells)),
    고친요약: table(SUMMARY_HEAD, [
      fixedLine('손 — 전체', hand),
      fixedLine('손 — 구속 칸 값을 쓴 것', hand.filter(borrowed)),
      fixedLine('자동 — 전체(가린 것도 셈)', auto),
      fixedLine('자동 — 구속 칸 값을 쓴 것(가린 것도 셈)', autoUsed),
      fixedLine('자동 — 구속 칸 값을 쓰고 화면에 보이는 것', autoUsed.filter((r) => !r.hidden.after)),
      fixedLine('자동 — 구속 칸 값을 쓰고 가려진 것', autoUsed.filter((r) => r.hidden.after)),
    ]),
  };
}

// ── 확인 · 쓰기 ────────────────────────────────────────────────
// 옮겨 적은 식(measureWithTimes)이 앱의 movement 와 같은가
function checkCopy() {
  for (const [cam, fps] of cross(Object.keys(CAMERAS), FPS)) for (const scene of scenes[cam]) {
    const balls = shiftedBalls(scene, fps, 1, 2), app = measure(scene, balls, fps), mine = measureWithTimes(scene, balls, { t1: balls[0].t, t2: balls.at(-1).t });
    for (const key of ['hb', 'ivb']) if (Math.abs(app[key].cm - mine[key].cm) > 1) throw new Error(`옮긴 식이 앱과 다르다: ${cam} ${fps}fps ${key} ${app[key].cm} ≠ ${mine[key].cm}`);
  }
}

function realParts() {
  if (!fs.existsSync(path.join(HOME, 'names.json'))) { console.error('조사 기록이 없어 실제 영상 표는 건너뛴다'); return {}; }
  const clips = loadClips(), saved = savedRows(clips), auto = autoRows(clips), same = auto.filter(isSameThrow);
  const name = new Set(same.map((r) => r.name)), autoOf = (c) => (name.has(c.name) ? c.auto : null);
  const handOf = (c) => (c.hand && c.clip.look.move.balls ? { fps: c.hand.fps, balls: tappedBalls(c.clip, c.hand.fps) } : null);
  return {
    저장: table(SHIFT_HEAD, saved.map(shiftRow)), 저장요약: summary(saved.filter((r) => r.how === '손')),
    자동: table(AUTO_HEAD, same.map((r) => [...shiftRow(r), caughtCell(r)])), 자동요약: summary(same),
    저장다시: table(SEEN_HEAD, caught(saved).map(seenRow)), 저장다시요약: seenSummary(caught(saved).filter((r) => r.how === '손')),
    자동다시: table(SEEN_HEAD, caught(same).map(seenRow)), 자동다시요약: seenSummary(caught(same)),
    손휨: realTable(clips, handOf), 자동휨: realTable(clips, autoOf), ...fixedParts(clips, handOf, autoOf),
  };
}

checkCopy();
const PARTS = {
  ...realParts(), 정답: truthTable(), 끝: breakTables(EARLY, (n) => [0, n]), 시작: breakTables(LATE, (n) => [n, 0]), 구속: speedTable(),
  거르기: filterTable((x) => x.caught), 빠져나감: filterTable((x) => !x.caught && x.bad), 범위: rangeTable(), 후보30: fixTable(30), 후보60: fixTable(60), 견주기: gapTable(),
};
if (process.argv.includes('--print')) {
  for (const [name, body] of Object.entries(PARTS)) console.log(`\n== ${name}\n${body}`);
} else {
  let doc = fs.readFileSync(DOC, 'utf8');
  for (const [name, body] of Object.entries(PARTS)) {
    const from = `<!-- 표:${name} -->`, start = doc.indexOf(from), end = doc.indexOf('<!-- /표 -->', start);
    if (start < 0 || end < 0) throw new Error(`문서에 ${from} 자리가 없다`);
    doc = `${doc.slice(0, start + from.length)}\n${body}\n${doc.slice(end)}`;
  }
  fs.writeFileSync(DOC, doc);
}
