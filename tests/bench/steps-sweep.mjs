#!/usr/bin/env node
// 걸음 수 검사 기준 비교 — speed-bench.mjs 가 찾아 둔 공(out/speed-bench.json)으로 기준만 바꿔 가며 다시 거른다(몇 초).
//  사용법: node tests/bench/speed-bench.mjs 를 한 번 돌린 뒤 → node tests/bench/steps-sweep.mjs → out/steps-sweep.md
//  · 앱 코드는 안 바꾼다. 앱에 있는 것은 「일찍 끊긴 끝」 검사(0.07초 · 0.43m 어긋남 그대로)뿐이고, 나머지는 여기서만 해 보는 것이다
//  · 일찍: 공 크기로 본 홈 도착(흔들림을 뺀 이른 쪽) − 끝 공 > early초 → 거름 (experiments.js endBeforePlate 와 같다)
//  · 늦게: 끝 공 − 공 크기로 본 홈 도착(흔들림을 더한 늦은 쪽) > late초 → 거름 (같은 방식의 거울)
//  · 0.43m: 앱의 카메라 거리는 홈플레이트 앞 모서리까지, 날아간 거리(16.94m)는 뒤 꼭짓점까지다. 고침 = 카메라 거리에 0.432m 를 더한다
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { FLIGHT_M, OCCLUSIONS } from './pitch-synth.mjs';
import { arrivalFromSizes, cameraFromSteps, endBeforePlate, EARLY_END_S } from '../../js/motion/experiments.js';

const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'out');
const PLATE_DEPTH_M = 0.432;     // experiments.js 와 같은 값(내보내지 않아 옮겨 적었다)
const MAX_KMH = 150;             // 앱의 「너무 빠름」 거르기(page-experiments.js AUTO_END_KMH) — 어느 기준에서나 같이 건다
const LOOK_S = 1 / 30;           // 끝 시각이 정답과 앱이 보는 한 칸 넘게 다르면 「틀린 끝」
const EARLY_S = [0.03, 0.04, 0.05, 0.06, 0.07, 0.08, 0.09, 0.1];
const LATE_S = [0, 0.01, 0.02, 0.03, 0.04, 0.05, 0.06, 0.07, 0.08, 0.1, Infinity];   // Infinity = 늦은 검사 없음(지금 앱)
const STEP_ERRORS = [0, -1, 1, -2, 2];
const NOW = { early: EARLY_END_S, late: Infinity, fixed: false };

// ── 한 공 거르기 ─────────────────────────────────────────────
// 넣은 걸음 수 → 끝 공이 크기로 본 도착보다 { early(이른 정도), late(늦은 정도) }초 | null(크기를 못 재거나 걸음 수가 0 이하 — 안 거른다)
//  · 엉뚱한 끝을 뗀 길(tailCut)은 흔들림을 안 봐준다 — 앱과 같다
export function gaps({ mid, end, start }, steps, fixed) {
  const cam = cameraFromSteps(steps, 'pro');
  const arrive = cam && arrivalFromSizes({ balls: [...mid, end], tRelease: start.t, cameraM: cam.m + (fixed ? PLATE_DEPTH_M : 0), flightM: FLIGHT_M });
  if (!arrive) return null;
  const slack = end.tailCut ? 0 : arrive.sd;
  return { early: arrive.t - slack - end.t, late: end.t - arrive.t - slack };
}

const tooFast = (r) => r.r.kmh > MAX_KMH;
const flagged = (g, rule) => Boolean(g) && (g.early > rule.early || g.late > rule.late);
const hidden = (r, rule, d) => tooFast(r) || flagged(r.gaps[rule.fixed][d], rule);

const withGaps = (r) => ({
  ...r,
  gaps: Object.fromEntries([false, true].map((fixed) => [fixed, Object.fromEntries(STEP_ERRORS.map((d) => [d, gaps(r, r.steps + d, fixed)]))])),
});

// 옮겨 적은 계산이 앱과 같은 답을 내는지: 지금 기준 · 다섯 걸음 오차 모두
function checkSameAsApp(rows) {
  for (const r of rows) for (const d of STEP_ERRORS) {
    const cam = cameraFromSteps(r.steps + d, 'pro');
    const app = Boolean(cam) && endBeforePlate({ balls: [...r.mid, r.end], tRelease: r.start.t, end: r.end, cameraM: cam.m, flightM: FLIGHT_M });
    if (app !== flagged(r.gaps.false[d], NOW)) throw new Error(`앱과 다르다: ${JSON.stringify({ fps: r.fps, occ: r.occ, steps: r.steps, d })}`);
  }
}

// ── 공 나누기 ─────────────────────────────────────────────────
// clean = 가림 · 얼룩 없이 끝 시각이 정답과 한 칸 안 · tail = 얼룩이 튀었지만 앱이 떼어 내 끝이 맞은 공(이것도 멀쩡하다)
// early = 끝을 가려 한 칸 넘게 이름 · late = 얼룩을 따라가 한 칸 넘게 늦음
//  · 가리기 0.1초 넘게 전에 끊긴 것은 가림 탓이 아니라 뺀다(speed-report.mjs cutByCover 와 같다)
const COVER_SLACK_S = 0.1;
const offBy = (r) => r.b - r.truth.tHit;
const onTime = (r) => Math.abs(offBy(r)) <= LOOK_S;
const GROUPS = {
  early: (r, occ) => occ.endS && offBy(r) < -LOOK_S && offBy(r) > -occ.endS - COVER_SLACK_S,
  late: (r, occ) => occ.lateS && offBy(r) > LOOK_S,
  clean: (r) => r.occ === 'none' && onTime(r),
  tail: (r) => r.occ === 'tail' && onTime(r),
};
export function groupsOf(rows) {
  const usual = rows.filter((r) => r.pitch !== 'curveBig');   // 낙차가 유난히 큰 커브는 벤치마크에서도 따로 본다
  const groups = Object.fromEntries(Object.entries(GROUPS).map(([name, test]) => [name, usual.filter((r) => test(r, OCCLUSIONS[r.occ]))]));
  for (const [name, list] of Object.entries(groups)) if (!list.length) throw new Error(`${name} 공이 하나도 없다 — speed-bench.mjs 전체를 먼저 돌릴 것`);
  return groups;
}

// ── 셈 ───────────────────────────────────────────────────────
const pct = (xs, test) => (xs.length ? 100 * xs.filter(test).length / xs.length : NaN);
const passes = (xs, rule) => STEP_ERRORS.map((d) => pct(xs, (r) => !hidden(r, rule, d)));
const hides = (xs, rule) => STEP_ERRORS.map((d) => pct(xs, (r) => hidden(r, rule, d)));

// 묶음마다 걸음 오차(STEP_ERRORS)별 비율: 틀린 끝은 통과한 것, 멀쩡한 공은 걸러진 것
export const score = (g, rule) => ({ early: passes(g.early, rule), late: passes(g.late, rule), clean: hides(g.clean, rule), tail: hides(g.tail, rule) });

// ── 추천 고르기 ───────────────────────────────────────────────
// 멀쩡한 공을 이만큼(걸음 수 맞게, %)까지만 잃는 조합 가운데, 틀린 끝(일찍 · 늦게)이 가장 적게 통과하는 것
//  · 거의 같은 것(TIE %p 안)끼리는 멀쩡한 공을 덜 잃는 쪽
//  · 늦게 기준은 0.05초부터만 추천한다 — 실제 폰 영상에서는 끝이 맞아도 크기로 본 도착보다 0.044초 늦게 나왔다(docs/SPEED_BENCH.md)
//  · 틀린 끝 통과는 걸음 수를 맞게 · 1걸음 적게 · 1걸음 많게 넣은 셋의 평균 — 사람이 세면 한 걸음은 흔히 틀린다
export const MOST_LOST = { safe: 20, even: 10 };
const TIE = 1.5, MIN_LATE_S = 0.05;
const nearSteps = (list) => (list[0] + list[1] + list[2]) / 3;
const wrongOf = (s) => (nearSteps(s.early) + nearSteps(s.late)) / 2;

export const allRules = () => [false, true].flatMap((fixed) => EARLY_S.flatMap((early) => LATE_S.map((late) => ({ early, late, fixed }))));
// 추천 순서대로 → [{ rule, s }]
export function ranked(g, mostLost) {
  const fit = allRules().filter((rule) => rule.late >= MIN_LATE_S).map((rule) => ({ rule, s: score(g, rule) })).filter(({ s }) => s.clean[0] <= mostLost);
  const least = Math.min(...fit.map(({ s }) => wrongOf(s))), tied = ({ s }) => wrongOf(s) <= least + TIE;
  const near = fit.filter(tied).sort((a, b) => a.s.clean[0] - b.s.clean[0] || wrongOf(a.s) - wrongOf(b.s));
  return [...near, ...fit.filter((x) => !tied(x)).sort((a, b) => wrongOf(a.s) - wrongOf(b.s))];
}

// ── 표 ───────────────────────────────────────────────────────
const show = (v) => (Number.isFinite(v) ? `${v.toFixed(v < 10 ? 1 : 0)}` : '—');
const cell = (list) => list.map(show).join(' / ');
const row = (cells) => `| ${cells.join(' | ')} |`;
const table = (head, rows) => [row(head), row(head.map(() => '---')), ...rows.map(row)].join('\n');
const sec = (s) => (s === Infinity ? '없음' : `${s.toFixed(2)}초`);
const fixedText = (fixed) => (fixed ? '고침' : '그대로');
const ruleText = (r) => `일찍 ${sec(r.early)} · 늦게 ${sec(r.late)} · 0.43m ${fixedText(r.fixed)}`;

// 기준 하나씩: 다른 쪽 검사는 끈다
const oneByOne = (g, values, ruleOf, wrong) => [false, true].flatMap((fixed) => values.map((v) => {
  const s = score(g, ruleOf(v, fixed));
  return [sec(v), fixedText(fixed), cell(s[wrong]), cell(s.clean)];
}));
const earlyTable = (g) => table(['일찍 기준', '0.43m', '일찍 끊긴 끝이 통과', '멀쩡한 공이 걸러짐'],
  oneByOne(g, EARLY_S, (early, fixed) => ({ early, late: Infinity, fixed }), 'early'));
const lateTable = (g) => table(['늦게 기준 X', '0.43m', '늦게 잡힌 끝이 통과', '멀쩡한 공이 걸러짐'],
  oneByOne(g, LATE_S, (late, fixed) => ({ early: Infinity, late, fixed }), 'late'));

// 두 기준을 함께, 걸음 수를 맞게 넣었을 때 「일찍 통과 / 늦게 통과 / 멀쩡한데 걸러짐」
const comboTable = (g, fixed) => table(['일찍 \\ 늦게', ...LATE_S.map(sec)],
  EARLY_S.map((early) => [sec(early), ...LATE_S.map((late) => {
    const s = score(g, { early, late, fixed });
    return cell([s.early[0], s.late[0], s.clean[0]]);
  })]));

const rulesTable = (g, rules) => table(['조합', '기준', '일찍 끊긴 끝이 통과', '늦게 잡힌 끝이 통과', '멀쩡한 공이 걸러짐', '얼룩을 떼어 낸 멀쩡한 공이 걸러짐'],
  rules.map(([name, rule]) => { const s = score(g, rule); return [name, ruleText(rule), cell(s.early), cell(s.late), cell(s.clean), cell(s.tail)]; }));

// 걸음 수별 · 구속별. 「검사 못 함」 = 크기를 잴 공이 모자라 걸음 수를 맞게 넣어도 안 보는 공
const CUTS = [...[6, 10, 16].map((v) => [`${v}걸음`, (r) => r.steps === v]), ...[90, 110, 130, 145].map((v) => [`${v} km/h`, (r) => r.kmh === v])];
const unchecked = (r) => !r.gaps.false[0];
const splitTable = (g, rule) => table(['나눔', '일찍 끊긴 끝이 통과', '늦게 잡힌 끝이 통과', '멀쩡한 공이 걸러짐', '검사 못 함(일찍 / 늦게 / 멀쩡)', '센 수(일찍 / 늦게 / 멀쩡)'],
  CUTS.map(([label, test]) => {
    const part = Object.fromEntries(Object.entries(g).map(([name, list]) => [name, list.filter(test)])), s = score(part, rule);
    const main = [part.early, part.late, part.clean];
    return [label, cell(s.early), cell(s.late), cell(s.clean), cell(main.map((xs) => pct(xs, unchecked))), main.map((xs) => xs.length).join(' / ')];
  }));

// 고른 공에만 맞춘 것은 아닌지: 공 셋(phase)으로 고르고 나머지 둘로 잰다
const PICK_PHASES = [0.1, 0.5, 0.9];
function holdoutTable(rows) {
  const [forPick, rest] = [true, false].map((keep) => groupsOf(rows.filter((r) => PICK_PHASES.includes(r.phase) === keep)));
  return table(['조합', '공 3/5로 고른 기준', '일찍 통과(고른 공 → 나머지)', '늦게 통과', '멀쩡한데 걸러짐'], Object.entries(NAMES).map(([key, name]) => {
    const { rule, s } = ranked(forPick, MOST_LOST[key])[0], t = score(rest, rule);
    return [name, ruleText(rule), ...['early', 'late', 'clean'].map((k) => `${show(s[k][0])} → ${show(t[k][0])}`)];
  }));
}

const NAMES = { safe: '안전 우선', even: '균형' };
function report(rows) {
  const g = groupsOf(rows), best = Object.keys(NAMES).map((key) => [NAMES[key], ranked(g, MOST_LOST[key])]);
  const rules = [['지금 앱', NOW], ...best.map(([name, list]) => [name, list[0].rule])];
  const near = best.flatMap(([name, list]) => list.slice(0, 5).map(({ rule }, i) => [`${name} ${i + 1}위`, rule]));
  const part = (head, body) => [`### ${head}`, '', body, ''];
  return [
    `일찍 끊긴 끝 ${g.early.length}개 · 늦게 잡힌 끝 ${g.late.length}개 · 멀쩡한 공 ${g.clean.length}개 · 얼룩을 떼어 낸 멀쩡한 공 ${g.tail.length}개. 숫자는 모두 %고, 「/」로 나눈 다섯은 걸음 수를 맞게 / 1걸음 적게 / 1걸음 많게 / 2걸음 적게 / 2걸음 많게 넣은 것이다. 150 km/h 거르기는 늘 켰다.`, '',
    ...part('추천 조합', rulesTable(g, rules)),
    ...part('추천에 가까운 조합', rulesTable(g, near)),
    ...part('고르지 않은 공으로 확인 (걸음 수 맞게)', holdoutTable(rows)),
    ...part('일찍 기준만 (늦은 검사 없음)', earlyTable(g)),
    ...part('늦게 기준만 (일찍 검사 없음)', lateTable(g)),
    ...[false, true].flatMap((fixed) => part(`두 기준 함께 · 0.43m ${fixedText(fixed)} (걸음 수 맞게: 일찍 통과 / 늦게 통과 / 멀쩡한데 걸러짐)`, comboTable(g, fixed))),
    ...rules.flatMap(([name, rule]) => part(`걸음 수별 · 구속별 — ${name} (${ruleText(rule)})`, splitTable(g, rule))),
  ].join('\n');
}

function main() {
  const rows = JSON.parse(fs.readFileSync(path.join(OUT, 'speed-bench.json'), 'utf8')).filter((r) => r.found && r.r).map(withGaps);
  checkSameAsApp(rows);
  const md = report(rows);
  fs.writeFileSync(path.join(OUT, 'steps-sweep.md'), md);
  console.log(md);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
