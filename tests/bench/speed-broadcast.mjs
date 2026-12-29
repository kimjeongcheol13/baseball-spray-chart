#!/usr/bin/env node
// 「구속」 칸 숫자 ↔ 중계 화면에 뜬 구속. docs/SPEED_BENCH.md 「실제 중계 영상 · 중계 구속과 견주기」 의 표를 찍는다. 앱 코드는 바꾸지 않는다. CI 테스트가 아니다
//  node tests/bench/speed-broadcast.mjs
//  기록은 저장소 밖 <홈>/spraylab-measure/broadcast.json 에 있다:
//   [{ name: '중계-13', from: '나', fps(앱이 본 값), real(서로 다른 장이 1초에 몇 장), a, b(처음부터 센 프레임 번호, fps 로 셈), bat(배트에 맞은 공), shown, unit: 'km/h' | 'mph', by: '기록' | '새로' }]
//   미트에 들어간 공의 a · b 는 다시 읽은 값(첫째 읽기)이고, a2 = ① 둘째 읽기, was = 전에 쓴 [a, b](by 가 읽은 값)
//   start = 첫 그림이 늦게 나오는 만큼(초, 없으면 0 — 늦게 시작하는 파일 · 두 장씩 든 그림이 반 칸 밀린 파일) · endWhy = 앱의 ② 가 틀린 까닭(눈으로 보고 앱의 잇기 규칙을 다시 돌려 정했다)
//  앱이 저절로 낸 구속(「앱이 저절로 낸 구속」 절)은 measure-map.mjs speed 가 실제 화면에서 받아 적은 speed.jsonl 을 읽는다(없으면 그 표는 건너뛴다)
//  앱이 ② 를 틀릴 때 미리 알아챌 수 있나(「앱이 ②를 틀리게 추천할 때 미리 알 수 있나」 절)는 measure-map.mjs end 의 end.jsonl 을 읽는다
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pitchSpeed, releaseSpeed } from '../../js/motion/experiments.js';
import { lostNearEnd } from '../../js/motion/mitt-zoom.js';
import { FLIGHT_M } from './pitch-synth.mjs';

const HOME = process.env.SPRAYLAB_MEASURE || path.join(os.homedir(), 'spraylab-measure');
const FILE = path.join(HOME, 'broadcast.json'), SCREENS = path.join(HOME, 'speed.jsonl'), ENDS = path.join(HOME, 'end.jsonl');
const BAT_AHEAD_M = 0.43;      // page-experiments.js 와 같은 값
const KMH_PER_MPH = 1.609344;
const NEAR_KMH = 5;
const ENOUGH = 0.9;            // 범위가 중계 구속을 담아야 하는 비율
const AVG_OF_RELEASE = 0.95, REACH_ERR = 0.06;   // experiments.js 와 같은 값

// ── 작은 도구 ────────────────────────────────────────────────
const table = (head, rows) => [head, head.map(() => '---'), ...rows].map((r) => `| ${r.join(' | ')} |`).join('\n');
const signed = (v, digits = 0) => (v > 0 ? '+' : '') + v.toFixed(digits);
const mean = (xs) => xs.reduce((s, x) => s + x, 0) / xs.length;
const sorted = (xs) => [...xs].sort((p, q) => p - q);
const median = (xs) => { const s = sorted(xs), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const share = (xs, test) => { const n = xs.filter(test).length; return `${n}/${xs.length} (${Math.round(100 * n / xs.length)}%)`; };
// 이만큼이면 열에 아홉을 담는다: 작은 것부터 세어 ENOUGH 를 채우는 값
const enough = (xs) => sorted(xs)[Math.ceil(ENOUGH * xs.length) - 1];

// ── 한 영상 ─────────────────────────────────────────────────
function measure(clip) {
  const at = (frame) => (frame + 0.5) / clip.fps;
  const r = releaseSpeed(pitchSpeed({ t1: at(clip.a), t2: at(clip.b), fps: clip.fps, slow: 1, distance: FLIGHT_M - (clip.bat ? BAT_AHEAD_M : 0) }));
  const gun = clip.unit === 'mph' ? clip.shown * KMH_PER_MPH : clip.shown;
  return { ...clip, ...r, gun, diff: r.kmh - gun, inside: r.low <= gun && gun <= r.high };
}

// 범위 반쪽을 몇 배로 줄여야 중계 구속이 딱 끝에 걸리나(1 보다 크면 지금 범위 밖)
const needOf = (r) => (r.gun < r.kmh ? (r.kmh - r.gun) / (r.kmh - r.low) : (r.gun - r.kmh) / (r.high - r.kmh));
// 프레임 ±1 은 그대로 두고 미트 · 놓는 자리 몫(지금 6%)을 얼마로 해야 담나
const reachOf = (r) => Math.max(0, 1 - r.gun * AVG_OF_RELEASE / r.avgLow, r.gun * AVG_OF_RELEASE / r.avgHigh - 1);

// ── 표 ─────────────────────────────────────────────────────
const gunCell = (r) => (r.unit === 'mph' ? `${Math.round(r.gun)} (${r.shown}mph)` : r.shown);
const fpsCell = (r) => (r.real === r.fps ? r.fps : `${r.real} (앱 ${r.fps})`);
const HEAD = ['영상', '방송', 'fps', '프레임 수', '앱 숫자(범위)', '날아간 평균', '중계 화면', '차이', '둘째 읽기 차이', '전에 쓴 값의 차이'];
const batRow = (r) => [r.name, r.from, fpsCell(r), r.frames, `${r.kmh} (${r.low}~${r.high})`, r.avgKmh, gunCell(r), signed(r.diff)];
const row = (r, i) => [...batRow(r), signed(second[i].diff), `${signed(before[i].diff)} (${r.by})`];

const SUM_HEAD = ['묶음', '읽기', '영상', '차이 가운데값', '차이 평균', '가장 큰 차이', '±5km/h 안', '범위가 담음', '범위 폭 가운데값', '날아간 평균 ÷ 중계(가운데값)'];
function summary(name, kind, rs) {
  const diffs = rs.map((r) => r.diff), worst = diffs.reduce((p, q) => (Math.abs(q) > Math.abs(p) ? q : p));
  return [name, kind, rs.length, signed(median(diffs), 1), signed(mean(diffs), 1), signed(worst, 1), share(rs, (r) => Math.abs(r.diff) <= NEAR_KMH), share(rs, (r) => r.inside),
    median(rs.map((r) => r.high - r.low)), median(rs.map((r) => r.avgKmh / r.gun)).toFixed(3)];
}

// 묶음마다 세 읽기의 차이를 나란히: 평균(가운데값)
const SIDE_HEAD = ['묶음', '영상', '전에 쓴 값', '다시 읽기 첫째', '다시 읽기 둘째'];
function meanCell(rs) {
  const diffs = rs.map((r) => r.diff);
  return `${signed(mean(diffs), 1)} (${signed(median(diffs), 1)})`;
}
const side = ([name, test]) => [name, mitt.filter(test).length, ...READS.map(([, rs]) => meanCell(rs.filter(test)))];

const CUT_HEAD = ['묶음', '영상', '열에 아홉을 담는 ±km/h', '지금 범위의 몇 배', '범위 폭 가운데값(지금 → 줄이면)', '자리 몫(지금 6%)'];
function cut(name, rs) {
  const k = enough(rs.map(needOf)), width = median(rs.map((r) => r.high - r.low));
  return [name, rs.length, `±${enough(rs.map((r) => Math.abs(r.diff))).toFixed(1)}`, k.toFixed(2), `${width} → ${Math.round(width * k)}`, `${(100 * enough(rs.map(reachOf))).toFixed(1)}%`];
}

// ① 이나 ② 를 한 장 잘못 골랐다면: by = 비행이 길어지는 장 수. 같은 장이 두 번씩 든 영상은 서로 다른 장으로 한 장을 센다
const slip = (by) => (r) => measure({ ...r, b: r.b + by * r.fps / r.real });
const SLIP_HEAD = ['고른 장', '영상', '차이 가운데값', '차이 평균', '±5km/h 안', '지금 범위가 담음', '줄인 범위가 담음'];
const slipRow = (k) => ([name, by]) => {
  const rs = mitt.map(slip(by));
  return [name, rs.length, ...[median, mean].map((f) => signed(f(rs.map((r) => r.diff)), 1)), share(rs, (r) => Math.abs(r.diff) <= NEAR_KMH), share(rs, (r) => r.inside), share(rs, (r) => needOf(r) <= k)];
};

function selfCheck() {
  const r = measure({ fps: 30, a: 0, b: 13, shown: 148, unit: 'km/h' });
  assert.deepEqual([r.kmh, r.low, r.high, r.avgKmh, r.diff, r.inside], [148, 130, 170, 141, 0, true]);
  assert.equal(reachOf({ ...r, gun: r.high }) <= REACH_ERR + 0.005, true);
}

selfCheck();
const all = JSON.parse(fs.readFileSync(FILE, 'utf8')).map(measure), mitt = all.filter((r) => !r.bat), bat = all.filter((r) => r.bat);
const second = mitt.map((r) => measure({ ...r, a: r.a2 })), before = mitt.map((r) => measure({ ...r, a: r.was[0], b: r.was[1] }));
const PARTS = [['전체', () => true], ['30fps', (r) => r.real === 30], ['60fps', (r) => r.real === 60]];
const READS = [['전에 쓴 값', before], ['다시 읽기 첫째', mitt], ['다시 읽기 둘째', second]];
const old = (by) => (r) => r.by === by, from = (g) => (r) => r.from === g, both = (p, q) => (r) => p(r) && q(r);
const SIDES = [...PARTS, ['전에 「기록」을 쓴 공', old('기록')], ['전에 「새로」 읽은 공', old('새로')],
  ['30fps · 기록', both(PARTS[1][1], old('기록'))], ['30fps · 새로', both(PARTS[1][1], old('새로'))],
  ...[...new Set(mitt.map((r) => r.from))].sort().map((g) => [`방송 ${g}`, from(g)]),
  ['방송 마 · 기록', both(from('마'), old('기록'))], ['방송 마 · 새로', both(from('마'), old('새로'))],
  ['중계 149km/h 이상', (r) => r.gun >= 149], ['중계 149km/h 미만', (r) => r.gun < 149]];
const show = (title, head, rows) => console.log(`\n${title}\n\n${table(head, rows)}`);

function showReads() {
  show('미트에 들어간 공', HEAD, mitt.map(row));
  show('배트에 맞은 공(참고)', HEAD.slice(0, -2), bat.map(batRow));
  show('요약', SUM_HEAD, [...PARTS.flatMap(([n, test]) => READS.map(([k, rs]) => summary(n, k, rs.filter(test)))), summary('배트에 맞은 공(참고)', '전에 쓴 값', bat)]);
  show('묶음마다', SIDE_HEAD, SIDES.map(side));
  show('범위를 얼마까지 줄여도 되나', CUT_HEAD, [...PARTS.map(([n, test]) => cut(n, mitt.filter(test))), cut('전체 · 둘째 읽기', second)]);
  show('한 장 잘못 고르면', SLIP_HEAD, [['표 그대로', 0], ['비행이 한 장 짧게(① 늦게 · ② 일찍)', -1], ['비행이 한 장 길게(① 일찍 · ② 늦게)', 1]].map(slipRow(enough(mitt.map(needOf)))));
  const parted = mitt.map((r, i) => [r, second[i]]).filter(([p, q]) => p.a !== q.a);
  const gapText = ([p, q]) => `${p.name} ${(q.a - p.a) * p.real / p.fps}장 ${signed(q.kmh - p.kmh)}km/h`;
  console.log(`\n① 두 읽기: 같은 장 ${mitt.length - parted.length}/${mitt.length} · 다른 공 ${parted.map(gapText).join(' · ')}`);
}

// ── 앱이 저절로 낸 구속 ─────────────────────────────────────────
// 화면(speed.jsonl)에 뜬 글에서 숫자와 추천 프레임을 읽는다. 여기서 다시 계산하지 않는다
const NUMBER = /약 (\d+) km\/h \(범위 (\d+)~(\d+)\)/, FRAME = /(\d+)번째 프레임/;

function shownIn(clip, screen) {
  const m = screen && NUMBER.exec(screen.result);
  if (!m) return null;
  const [kmh, low, high] = m.slice(1).map(Number);
  return { gun: clip.gun, kmh, low, high, diff: kmh - clip.gun, inside: low <= clip.gun && clip.gun <= high };
}

// 영상 시각(초)에 보이는 그림이 몇 번째인가 · 다시 읽은 값은 처음부터 센 그림 번호라 첫 그림이 늦게 나오는 파일(start)도 그대로다
const pictureAt = (t, { start = 0, real }) => Math.floor((t - start) * real + 0.01);
const truePicture = (frame, { fps, real }) => Math.floor((frame + 0.5) * real / fps);

// 추천 ① · ② 가 다시 읽은 값보다 몇 장 늦나(+ 늦음 · − 이름). 서로 다른 장으로 센다(같은 장이 두 번씩 든 영상도)
function lateBy(clip, screen) {
  const found = screen && screen.got.slice(0, 2).map((g) => FRAME.exec(g));
  if (!found || !found.every(Boolean)) return null;
  return [clip.a, clip.b].map((frame, i) => pictureAt((+found[i][1] + 0.5) / screen.fps, clip) - truePicture(frame, clip));
}

// 숫자가 없을 때 화면에 뜬 글
const whyNone = (screen) => `「${screen.zoom ? screen.result : screen.auto}」`;

// 영상마다 마지막으로 열린 기록: 영상 → 기록
function lastRuns(file) {
  const names = JSON.parse(fs.readFileSync(path.join(HOME, 'names.json'), 'utf8')), last = new Map();
  for (const line of fs.readFileSync(file, 'utf8').split('\n').filter(Boolean)) { const r = JSON.parse(line); if (r.opened) last.set(r.id, r); }
  return ({ name }) => last.get(names[name]);
}

function readScreens() {
  const runOf = lastRuns(SCREENS);
  return mitt.map((clip) => {
    const run = runOf(clip);
    if (!run) return null;
    const { plain, plainTaken, ai, aiTaken } = run, end = ai ? aiTaken : plainTaken;
    return {
      clip, fps: plain.fps, byAi: Boolean(ai && ai.byAi),
      ga: shownIn(clip, ai), gaWhy: whyNone(ai || plain),
      na: shownIn(clip, end), naWhy: end ? whyNone(end) : '받을 추천이 없음', late: lateBy(clip, end),
      move: shownIn(clip, plainTaken), moveLate: lateBy(clip, plainTaken),   // AI 를 누르기 전
    };
  });
}

// 화면에 뜬 글은 길어서 표에는 번호로 적고, 글은 「숫자가 안 나온 까닭」 표에 그대로 둔다
const texts = [];
function textNo(why) {
  if (!texts.includes(why)) texts.push(why);
  return `글${texts.indexOf(why) + 1}`;
}
const shotCell = (n, why) => (n ? `${n.kmh} (${n.low}~${n.high})` : `안 나옴(${textNo(why)})`);
const diffCell = (n) => (n ? signed(n.diff) : '-'), insideCell = (n) => (n ? (n.inside ? '예' : '아니요') : '-');
const lateCell = (v) => (v === 0 ? '같음' : `${Math.abs(v)}장 ${v < 0 ? '이름' : '늦음'}`);
const SCREEN_HEAD = ['영상', '앱이 본 fps', '가', '나', '중계 화면', '차이 가 / 나', '범위가 담음 가 / 나', '앱의 ①', '앱의 ②', '공을 찾은 것'];
const screenRow = (r) => [r.clip.name, r.fps, shotCell(r.ga, r.gaWhy), shotCell(r.na, r.naWhy), gunCell(r.clip), `${diffCell(r.ga)} / ${diffCell(r.na)}`,
  `${insideCell(r.ga)} / ${insideCell(r.na)}`, ...(r.late ? r.late.map(lateCell) : ['-', '-']), r.late ? (r.byAi ? 'AI' : '움직임') : '-'];

const SCREEN_SUM_HEAD = ['읽기', '숫자가 나온 영상', '차이 가운데값', '차이 평균', '가장 큰 차이', '±5km/h 안', '범위가 담음', '범위 폭 가운데값'];
function screenSum(name, total, ns) {
  if (!ns.length) return [name, `0/${total}`, ...Array(6).fill('-')];
  const diffs = ns.map((r) => r.diff), worst = diffs.reduce((p, q) => (Math.abs(q) > Math.abs(p) ? q : p));
  return [name, `${ns.length}/${total}`, ...[median(diffs), mean(diffs), worst].map((v) => signed(v, 1)),
    share(ns, (r) => Math.abs(r.diff) <= NEAR_KMH), share(ns, (r) => r.inside), median(ns.map((r) => r.high - r.low))];
}

const LATE_HEAD = ['추천', '추천이 나온 영상', '이름', '같음', '늦음', '틀린 장 수(영상마다)', '초로 보면'];
const SIGNS = [(v) => v < 0, (v) => v === 0, (v) => v > 0];
// lates = [장 수, 실제 초당 장 수][] — 한 장이 1/30초인 영상과 1/60초인 영상이 섞여 있어 초로도 적는다
function lateRow(name, lates) {
  const frames = lates.map(([n]) => n), list = (xs, digits) => sorted(xs).filter(Boolean).map((v) => signed(v, digits)).join(' · ');
  return [name, lates.length, ...SIGNS.map((test) => frames.filter(test).length), list(frames), list(lates.map(([n, real]) => n / real), 2)];
}

// 나에서 숫자가 나온 영상만: 앱의 추천에서 한쪽만 다시 읽은 값으로 바꾸면 숫자가 어떻게 되나 — 이 표만 계산 함수로 따져 본 것이다(화면에서 본 숫자가 아니다)
const HIDE_KMH = 150;   // page-experiments.js AUTO_END_KMH: 이보다 빠르면 숫자를 숨긴다 — 사람이 고른 ①② 는 범위 아래쪽 평균으로, AI 로 바로 나온 숫자는 가운데 평균으로 본다
function fixed({ clip, late }, [keepA, keepB]) {
  const [a, b] = late.map((n) => n * clip.fps / clip.real);
  return measure({ ...clip, a: clip.a + (keepA ? a : 0), b: clip.b + (keepB ? b : 0) });
}
function fixRow(runs, name, keep) {
  const got = runs.map((r) => fixed(r, keep));
  return screenSum(name, got.length, got.filter((r) => r.avgLow <= HIDE_KMH));
}

function noneRows(runs, name, key, why) {
  const groups = Object.groupBy(runs.filter((r) => !r[key]), (r) => r[why]);
  return Object.entries(groups).map(([text, rs]) => [name, textNo(text), rs.length, text]);
}

function showScreens() {
  const read = readScreens(), runs = read.filter(Boolean);
  const of = (key) => runs.map((r) => r[key]).filter(Boolean), found = runs.filter((r) => r.late), numbered = runs.filter((r) => r.na);
  const but = (ns) => { const top = Math.max(...ns.map((r) => Math.abs(r.diff))); return ns.filter((r) => Math.abs(r.diff) < top); };
  if (runs.length < read.length) console.log(`\n(화면에서 아직 못 돌린 영상 ${read.length - runs.length}개)`);
  show('앱이 저절로 낸 구속 · 영상마다', SCREEN_HEAD, runs.map(screenRow));
  show('앱이 저절로 낸 구속 · 요약', SCREEN_SUM_HEAD, [
    screenSum('가 · AI 공 찾기로 바로', runs.length, of('ga')),
    screenSum('나 · 추천 ①② 그대로', runs.length, of('na')),
    screenSum('가에서 가장 크게 틀린 하나를 빼면', runs.length, but(of('ga'))),
    screenSum('나에서 가장 크게 틀린 하나를 빼면', runs.length, but(of('na'))),
    screenSum('참고: AI 없이(폰) 추천 그대로', runs.length, of('move')),
    screenSum('다시 읽기 첫째', mitt.length, mitt),
    screenSum('다시 읽기 첫째 · 나에서 숫자가 나온 영상만', mitt.length, numbered.map((r) => r.clip)),
  ]);
  show('앱의 ① · ② 가 어느 쪽으로 틀렸나', LATE_HEAD, [['', 'late'], [' · AI 없이', 'moveLate']]
    .flatMap(([tail, key]) => ['①', '②'].map((mark, i) => lateRow(mark + tail, runs.filter((r) => r[key]).map((r) => [r[key][i], r.clip.real])))));
  show('숫자가 안 나온 까닭', ['', '글', '영상', '화면에 뜬 글'], [...noneRows(runs, '가', 'ga', 'gaWhy'), ...noneRows(runs, '나', 'na', 'naWhy')]);
  const count = (a, b) => found.filter(({ late }) => Boolean(late[0]) === a && Boolean(late[1]) === b).length;
  console.log(`\n추천이 나온 ${found.length}개: ①만 틀림 ${count(true, false)} · ②만 틀림 ${count(false, true)} · 둘 다 틀림 ${count(true, true)} · 둘 다 같음 ${count(false, false)}`);
  show('한쪽만 고치면(계산으로 따져 본 것)', ['고른 장', ...SCREEN_SUM_HEAD.slice(1)], [
    fixRow(numbered, '앱의 ① · ② 그대로', [true, true]), fixRow(numbered, '①만 다시 읽은 값으로', [false, true]),
    fixRow(numbered, '②만 다시 읽은 값으로', [true, false]), fixRow(numbered, '둘 다 다시 읽은 값으로', [false, false]),
  ]);
}

// ── 앱이 ② 를 틀릴 때 미리 알 수 있나 ──────────────────────────────
// 「끝 공 뒤로도 공이 보였나」: 앱이 쓴 마지막 공 뒤로 AI 가 잇달아 본 공들 [t, x, y] · pic(t) = 그 시각에 보이는 그림의 번호
//  · 다음 공은 마지막 두 공의 빠르기로 내다본 자리 곁이어야 한다 — 한 걸음의 DRIFT + 공 반 개(autoball.js follow 와 같은 값) · 한 장이라도 못 보면 끝
const DRIFT = 0.25, BALL_OF_BODY = 0.073 / 1.7;   // 공 지름 ÷ 투수 키(앱이 어림하는 값)
const SAME_PX = 0.03, MORE_BALLS = 2;             // 이만큼 더 봤으면 일찍 끊긴 것으로 본다(22개를 보고 정한 값)

function ballsAfter({ path: balls, shots, staturePx }, pic) {
  const where = ([, x, y]) => shots.findIndex((s) => s.balls.some((b) => Math.hypot(b[0] - x, b[1] - y) < SAME_PX));
  const first = balls[0], end = balls[balls.length - 1], k0 = where(first), k1 = where(end);
  const step = (end[0] - first[0]) / (k1 - k0), more = [];
  let [a, b] = balls.slice(-2), missed = null;   // missed = 공을 못 본 그림(같은 그림이 한 번 더 오면 다시 본다)
  for (let k = k1 + 1; k < shots.length; k++) {
    const t = end[0] + (k - k1) * step;
    if (pic(t) === pic(b[0])) continue;   // 같은 그림
    if (missed !== null && pic(t) !== missed) break;
    const u = (t - b[0]) / (b[0] - a[0]), move = [(b[1] - a[1]) * u, (b[2] - a[2]) * u];
    const off = (q) => Math.hypot(q[0] - b[1] - move[0], q[1] - b[2] - move[1]);
    const next = shots[k].balls.find((q) => off(q) <= DRIFT * Math.hypot(...move) + BALL_OF_BODY * staturePx / 2);
    if (!next) { missed = pic(t); continue; }
    missed = null;
    [a, b] = [b, [t, next[0], next[1]]];
    more.push(b);
  }
  return more;
}

// 움직임으로 찾은 공에 앱이 쓰는 잣대(앱은 AI 가 찾은 공에는 안 쓴다). 넘기는 공은 앱과 같다: 놓는 순간 뒤의 공만
function lostEnd({ path: balls, letGo, stepS }) {
  const after = balls.filter(([t], i) => i === balls.length - 1 || t > letGo);
  return lostNearEnd(after.map(([t]) => ({ t })), stepS);
}

const hidden = (e) => !e.ga, sawMore = (e) => e.more >= MORE_BALLS;   // hidden = 가에서 숫자를 숨김(추천이 나온 영상에서는 평균 150 초과뿐이다)
const GAUGES = [
  ['지금 앱: 평균 150 넘으면 숫자를 숨김', hidden],
  ['움직임용 잣대: 끝 무렵에 잇달아 2장 못 봄', (e) => e.lost],
  [`후보 1: 끝 공 뒤로도 공을 ${MORE_BALLS}장 이상 더 봄`, sawMore],
  ['후보 2: 앱이 길의 끝을 잘라 냄', (e) => e.cut],
  ['움직임용 잣대 + 후보 1', (e) => e.lost || sawMore(e)],
  ['지금 앱 + 후보 1', (e) => hidden(e) || sawMore(e)],
  ['지금 앱 + 움직임용 잣대 + 후보 1', (e) => hidden(e) || e.lost || sawMore(e)],
];

function readEnds() {
  const runOf = lastRuns(ENDS), screens = readScreens().filter((r) => r && r.late);
  const ends = screens.map(({ clip, late, ga }) => {
    const { seen } = runOf(clip) || {};
    if (!seen) return null;
    const lastBall = pictureAt(seen.path[seen.path.length - 1][0], clip);
    return { clip, ga, late: late[1], end: lastBall - truePicture(clip.b, clip), more: ballsAfter(seen, (t) => pictureAt(t, clip)).length, lost: lostEnd(seen), cut: seen.tailCut };
  }).filter(Boolean);
  if (ends.length < screens.length) console.log(`\n공 자취 기록이 없어 뺀 영상 ${screens.length - ends.length}개`);
  return ends;
}

const beforeCell = (n) => (n === 0 ? '미트 장' : `${Math.abs(n)}장 ${n < 0 ? '앞' : '뒤'}`);
const numbersOf = (es) => es.map((e) => e.clip.name.slice(3)).join(' · ');
const caught = (ends, test) => { const hit = ends.filter(test); return `${hit.length}/${ends.length}${hit.length ? ` (${numbersOf(hit)})` : ''}`; };

function showEnds() {
  const ends = readEnds(), wrong = ends.filter((e) => e.late), right = ends.filter((e) => !e.late), far = wrong.filter((e) => Math.abs(e.late) >= 3);
  const marks = (e) => GAUGES.slice(0, 4).map(([, test]) => (test(e) ? '걸림' : '-'));
  show('② 가 틀린 영상 하나씩', ['영상', '중계 화면', '앱의 ②', '앱이 쓴 마지막 공', 'AI가 본 마지막 공', '까닭', '지금 앱', '움직임용', '후보 1', '후보 2'],
    wrong.map((e) => [e.clip.name, gunCell(e.clip), lateCell(e.late), beforeCell(e.end), beforeCell(e.end + e.more), e.clip.endWhy, ...marks(e)]));
  show('까닭마다', ['까닭', '개수', '영상'], Object.entries(Object.groupBy(wrong, (e) => e.clip.endWhy)).map(([why, es]) => [why, es.length, numbersOf(es)]));
  show('잣대마다 · 추천이 나온 영상', ['잣대', '② 가 틀린 것 중 잡음', '3장 이상 틀린 것 중 잡음', '② 가 맞은 것 중 잘못 잡음'],
    GAUGES.map(([name, test]) => [name, caught(wrong, test), caught(far, test), caught(right, test)]));
  showNumbered(ends.filter((e) => e.ga));
  for (const n of [1, 3]) console.log(`\n후보 1 을 ${n}장 이상으로 하면: 틀린 것 ${caught(wrong, (e) => e.more >= n)} · 맞은 것 ${caught(right, (e) => e.more >= n)}`);
  console.log(`\nAI가 본 마지막 공의 다음 장을 ② 로 했다면 같음 ${caught(ends, (e) => e.end + e.more + 1 === 0)} · 지금 같음 ${right.length}/${ends.length}`);
}

// 가에서 숫자가 나온 영상 — 숨긴 것이 없으니 「지금 앱」이 든 줄은 뺀다
function showNumbered(ends) {
  const outside = ends.filter((e) => !e.ga.inside), inside = ends.filter((e) => e.ga.inside);
  show('잣대마다 · 가에서 숫자가 나온 영상', ['잣대', '범위 밖이던 것 중 잡음', '범위 안이던 것 중 잡음', '그중 ② 가 맞은 것'],
    GAUGES.filter(([name]) => !name.startsWith('지금 앱')).map(([name, test]) => [name, caught(outside, test), caught(inside, test), inside.filter((e) => !e.late && test(e)).length]));
}

function selfCheckEnds() {
  const clip = { start: 1 / 30, real: 30, fps: 30 }, at = (k) => (k + 1) / 30;   // 0.033초 늦게 시작하는 파일: k 번째 그림의 시각
  assert.deepEqual([pictureAt(at(5), clip), pictureAt(at(5) + 0.02, clip), truePicture(5, clip), truePicture(11, { real: 30, fps: 60 })], [5, 5, 5, 5]);
  const shots = [0, 10, 20, 30, 40, 90].map((x) => ({ balls: [[x, 0, 1]] }));   // 앱은 셋째 공까지만 이었고, 두 장 더 보인 뒤 멀리 튄다
  const seen = { path: [0, 1, 2].map((k) => [at(k), k * 10, 0]), shots, staturePx: 100 };
  assert.deepEqual(ballsAfter(seen, (t) => pictureAt(t, clip)).map((b) => b[1]), [30, 40]);
}

selfCheckEnds();
export { HOME, HIDE_KMH, SCREEN_SUM_HEAD, ballsAfter, gunCell, lateCell, lastRuns, mitt, pictureAt, readScreens, screenSum, show, signed, truePicture };

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  showReads();
  if (fs.existsSync(SCREENS)) showScreens();
  if (fs.existsSync(SCREENS) && fs.existsSync(ENDS)) showEnds();
}
