#!/usr/bin/env node
// 「구속」 칸 숫자 ↔ 중계 화면에 뜬 구속. docs/SPEED_BENCH.md 「실제 중계 영상 · 중계 구속과 견주기」 의 표를 찍는다. 앱 코드는 바꾸지 않는다. CI 테스트가 아니다
//  node tests/bench/speed-broadcast.mjs
//  기록은 저장소 밖 <홈>/spraylab-measure/broadcast.json 에 있다:
//   [{ name: '중계-13', from: '나', fps(앱이 본 값), real(서로 다른 장이 1초에 몇 장), a, b(앱 프레임 번호), bat(배트에 맞은 공), shown, unit: 'km/h' | 'mph', by: '기록' | '새로' }]
//   미트에 들어간 공의 a · b 는 다시 읽은 값(첫째 읽기)이고, a2 = ① 둘째 읽기, was = 전에 쓴 [a, b](by 가 읽은 값)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pitchSpeed, releaseSpeed } from '../../js/motion/experiments.js';
import { FLIGHT_M } from './pitch-synth.mjs';

const FILE = path.join(process.env.SPRAYLAB_MEASURE || path.join(os.homedir(), 'spraylab-measure'), 'broadcast.json');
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
show('미트에 들어간 공', HEAD, mitt.map(row));
show('배트에 맞은 공(참고)', HEAD.slice(0, -2), bat.map(batRow));
show('요약', SUM_HEAD, [...PARTS.flatMap(([n, test]) => READS.map(([k, rs]) => summary(n, k, rs.filter(test)))), summary('배트에 맞은 공(참고)', '전에 쓴 값', bat)]);
show('묶음마다', SIDE_HEAD, SIDES.map(side));
show('범위를 얼마까지 줄여도 되나', CUT_HEAD, [...PARTS.map(([n, test]) => cut(n, mitt.filter(test))), cut('전체 · 둘째 읽기', second)]);
show('한 장 잘못 고르면', SLIP_HEAD, [['표 그대로', 0], ['비행이 한 장 짧게(① 늦게 · ② 일찍)', -1], ['비행이 한 장 길게(① 일찍 · ② 늦게)', 1]].map(slipRow(enough(mitt.map(needOf)))));
const parted = mitt.map((r, i) => [r, second[i]]).filter(([p, q]) => p.a !== q.a);
const gapText = ([p, q]) => `${p.name} ${(q.a - p.a) * p.real / p.fps}장 ${signed(q.kmh - p.kmh)}km/h`;
console.log(`\n① 두 읽기: 같은 장 ${mitt.length - parted.length}/${mitt.length} · 다른 공 ${parted.map(gapText).join(' · ')}`);
