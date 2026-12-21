// 구속 벤치마크(speed-bench.mjs)가 잰 것 → 표(마크다운). 재는 코드와 나눠 두어 표를 고쳐도 다시 재지 않는다.
//  잰 것 한 줄: { fps, occ, steps, kmh, pitch, phase, truth, found, start · end(찾은 그대로), a, b(구속 두 칸 시각), r(pitchSpeed 결과), tapped(사람이 정답 프레임을 골랐을 때), early(걸음 오차 → 일찍 끊긴 것으로 봤나) }
import { AIR, DRAG_K, OCCLUSIONS, PITCHES } from './pitch-synth.mjs';

const WRONG_KMH = 5;          // 이만큼 넘게 틀리면 「틀린 숫자」
const TOO_FAST_KMH = 150;     // 끝이 자동일 때 앱이 숨기는 빠르기(page-experiments.js AUTO_END_KMH)
const EARLY_CUT_S = 1 / 30;   // 끝 공이 도착보다 앱이 보는 한 칸 넘게 이르면 「일찍 끊김」
const COVER_SLACK_S = 0.1;    // 가린 때보다 이만큼 넘게 먼저 끊겼으면 가림 탓이 아니다
const END_S = { end05: 0.05, end10: 0.1, end15: 0.15 };

// ── 한 줄 읽기 ────────────────────────────────────────────────
// d = 넣은 걸음 수 − 정답, null = 안 넣음. 숫자를 못 낸 것(noNumber)은 걸러진 것과 따로 센다
const noNumber = (r) => r.found && !r.r;
const hidden = (r, d) => r.found && Boolean(r.r) && (r.r.kmh > TOO_FAST_KMH || (d !== null && Boolean(r.early[d])));
const offered = (r, d) => r.found && Boolean(r.r) && !hidden(r, d);
const errOf = (r) => r.r.kmh - r.truth.avgKmh;
const isWrong = (r) => Math.abs(errOf(r)) > WRONG_KMH;
const cutEarly = (r) => r.found && r.b < r.truth.tHit - EARLY_CUT_S;
const cutByCover = (r) => cutEarly(r) && r.b > r.truth.tHit - END_S[r.occ] - COVER_SLACK_S;

// ── 셈 ───────────────────────────────────────────────────────
const f1 = (x) => (Number.isFinite(x) ? x.toFixed(1) : '—');
const share = (rows, test) => (rows.length ? `${Math.round(100 * rows.filter(test).length / rows.length)}%` : '—');
const meanOf = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : NaN);
const medianOf = (xs) => {
  const s = [...xs].sort((p, q) => p - q), h = s.length >> 1;
  return s.length ? (s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2) : NaN;
};
const inRange = (r) => r.r.low <= r.truth.avgKmh && r.truth.avgKmh <= r.r.high;
// 오차 칸 셋: 평균 · 중앙 절대오차 · 최대
const errCells = (rows) => {
  const e = rows.map(errOf), abs = e.map(Math.abs);
  return [f1(meanOf(e)), f1(medianOf(abs)), f1(abs.length ? Math.max(...abs) : NaN)];
};

const row = (cells) => `| ${cells.join(' | ')} |`;
const table = (head, rows) => [row(head), row(head.map(() => '---')), ...rows.map(row)].join('\n');

// ── 표 ───────────────────────────────────────────────────────
function mainTable(results, grid) {
  const rows = [];
  for (const fps of grid.fps) for (const occ of grid.occ) for (const steps of grid.steps) {
    const all = results.filter((r) => r.fps === fps && r.occ === occ && r.steps === steps), found = all.filter((r) => r.found), shown = found.filter((r) => offered(r, 0));
    rows.push([fps, OCCLUSIONS[occ].name, steps, all.length, share(all, (r) => r.found), share(found, noNumber), share(found, (r) => hidden(r, null)), share(found, (r) => hidden(r, 0)),
      shown.length, ...errCells(shown), share(shown, inRange)]);
  }
  return table(['fps', '가림', '걸음', '잰 수', '찾음', '숫자 없음', '걸러짐(걸음 안 넣음)', '걸러짐(맞게 넣음)', '안 걸러진 수', '오차 평균', '중앙 절대오차', '최대', '범위가 정답 품음'], rows);
}

// Q1: fps 마다(가림 없음) — 걸음 수를 안 넣었을 때와 맞게 넣었을 때
function fpsTable(results, grid, d) {
  const rows = grid.fps.map((fps) => {
    const all = results.filter((r) => r.fps === fps && r.occ === 'none'), found = all.filter((r) => r.found), shown = found.filter((r) => offered(r, d));
    return [fps, share(all, (r) => r.found), share(found, (r) => hidden(r, d)), share(found, (r) => hidden(r, d) && !isWrong(r)), shown.length, ...errCells(shown),
      f1(meanOf(shown.map((r) => r.r.high - r.r.low))), share(shown, inRange)];
  });
  return table(['fps', '찾음', '걸러짐', `맞는데 걸러짐(${WRONG_KMH} km/h 안)`, '안 걸러진 수', '오차 평균', '중앙 절대오차', '최대', '범위 폭 평균', '범위가 정답 품음'], rows);
}

// Q2: 끝을 가려 일찍 끊긴 공이 안 걸러지는 비율
function q2Table(results) {
  const all = results.filter((r) => END_S[r.occ]), cut = all.filter(cutEarly), ends = cut.filter(cutByCover);
  const cases = [['안 넣음', null], ['맞게', 0], ['2걸음 적게', -2], ['1걸음 적게', -1], ['1걸음 많게', 1], ['2걸음 많게', 2]];
  const rows = cases.map(([name, d]) => {
    const shown = ends.filter((r) => offered(r, d));
    return [name, share(ends, (r) => offered(r, d)), share(ends, (r) => offered(r, d) && isWrong(r)), ...errCells(shown)];
  });
  return [`끝을 가린 ${all.length}번 중 찾음 ${all.filter((r) => r.found).length} · 가림 탓에 일찍 끊김 ${ends.length}(아래 표의 분모) · 가리기 훨씬 전에 끊김 ${cut.length - ends.length}(뺌)`, '',
    table(['걸음 수', '안 걸러짐(앱이 끝으로 추천)', `추천을 그대로 고르면 ${WRONG_KMH} km/h 넘게 틀림`, '오차 평균', '중앙 절대오차', '최대'], rows)].join('\n');
}

// Q3: 고른 시각 − 정답(ms) — 가림 없음. 도착보다 한참 먼저 끊긴 공은 몇 개인지만 세고 평균에서 뺀다
function q3Table(results, grid) {
  const span = (xs) => (xs.length ? `${f1(Math.min(...xs))} ~ ${f1(Math.max(...xs))}` : '—');
  const rows = grid.fps.map((fps) => {
    const all = results.filter((r) => r.fps === fps && r.occ === 'none' && r.found && r.r), kept = all.filter((r) => r.b > r.truth.tHit - COVER_SLACK_S);
    const ms = (f) => kept.map((r) => 1000 * f(r));
    const start = ms((r) => r.a - r.truth.tRel), end = ms((r) => r.b - r.truth.tHit), inFrames = (xs) => f1(meanOf(xs) * fps / 1000);
    return [fps, kept.length, all.length - kept.length, f1(meanOf(start)), span(start), inFrames(start), f1(meanOf(ms((r) => r.start.t - r.truth.tRel))),
      f1(meanOf(end)), span(end), inFrames(end), f1(meanOf(ms((r) => r.end.t - r.truth.tHit)))];
  });
  return table(['fps', '센 수', '중간에 끊겨 뺀 수', '놓는 순간 평균(ms)', '범위(ms)', '파일 프레임', '찾은 그대로(ms)', '끝 공 평균(ms)', '범위(ms)', '파일 프레임', '찾은 그대로(ms)'], rows);
}

// Q4: 놓는 순간 속도 ÷ 날아간 동안 평균
function q4Table(results) {
  const seen = new Map(results.map((r) => [`${r.pitch}|${r.kmh}`, r]));
  const rows = [...seen.values()].sort((p, q) => p.pitch.localeCompare(q.pitch) || p.kmh - q.kmh)
    .map((r) => [PITCHES[r.pitch].name, r.kmh, f1(r.truth.avgKmh), (r.kmh / r.truth.avgKmh).toFixed(3), r.truth.flightS.toFixed(3)]);
  return [`가정한 공기 저항: 공기 밀도 ${AIR.rho} kg/m³ · 저항 계수 Cd ${AIR.cd} · 공 반지름 ${AIR.radiusM} m · 무게 ${AIR.massKg} kg → k = ${DRAG_K.toFixed(5)} /m (a = −k·v²)`, '',
    table(['구종', '놓는 순간', '날아간 평균', '비', '날아간 시간(초)'], rows)].join('\n');
}

// Q5: 사람이 정답 프레임(그 순간 뒤 첫 프레임)을 골랐을 때 — 가림 없음, 찾은 공 모두
//  · 「너무 빠름」 거르기는 끝이 자동일 때만 걸린다(page-experiments.js speedEndEarly) → (다)만 뺀다
const TAPPED = { endOnly: '(가) 자동 놓는 순간 + 손 끝', both: '(나) 둘 다 손', startOnly: '(다) 손 놓는 순간 + 자동 끝' };
function tappedTable(results, grid) {
  const rows = Object.entries(TAPPED).flatMap(([key, name]) => grid.fps.map((fps) => {
    const all = results.filter((r) => r.fps === fps && r.occ === 'none' && r.found).map((r) => ({ ...r, r: r.tapped[key] }))
      .filter((r) => r.r && (key !== 'startOnly' || r.r.kmh <= TOO_FAST_KMH));
    return [name, fps, all.length, ...errCells(all), f1(meanOf(all.map((r) => r.r.high - r.r.low))), share(all, inRange)];
  }));
  return table(['칸', 'fps', '센 수', '오차 평균', '중앙 절대오차', '최대', '범위 폭 평균', '범위가 정답 품음'], rows);
}

// 가림 없음을 구종 · 구속마다 쪼갠 것(fps 는 모두 합침)
function pitchTable(results, grid, pitches) {
  const rows = [];
  for (const pitch of pitches) for (const kmh of grid.kmh) for (const steps of grid.steps) {
    const all = results.filter((r) => r.occ === 'none' && r.pitch === pitch && r.kmh === kmh && r.steps === steps), found = all.filter((r) => r.found), shown = found.filter((r) => offered(r, 0));
    rows.push([PITCHES[pitch].name, kmh, steps, all.length, share(all, (r) => r.found), share(found, (r) => r.b <= r.truth.tHit - COVER_SLACK_S), share(found, (r) => hidden(r, null)), share(found, (r) => hidden(r, 0)), shown.length, ...errCells(shown)]);
  }
  return table(['구종', '놓는 순간', '걸음', '잰 수', '찾음', '0.1초 넘게 먼저 끊김', '걸러짐(안 넣음)', '걸러짐(맞게 넣음)', '안 걸러진 수', '오차 평균', '중앙 절대오차', '최대'], rows);
}

export function report(everything, grid, title) {
  const big = everything.filter((r) => r.pitch === 'curveBig'), results = everything.filter((r) => r.pitch !== 'curveBig');
  const parts = [
    ['조건별 표 (오차 · 범위는 걸음 수를 맞게 넣었을 때 안 걸러진 것만 — 앱이 추천한 끝 시각 그대로 계산한 숫자)', mainTable(results, grid)],
    ['Q1 fps 마다 (가림 없음 · 걸음 수 안 넣음)', fpsTable(results, grid, null)],
    ['Q1 fps 마다 (가림 없음 · 걸음 수 맞게 넣음)', fpsTable(results, grid, 0)],
    ['Q2 끝을 가려 일찍 끊긴 공 (끝 0.05 · 0.1 · 0.15초)', q2Table(results)],
    ['Q3 자동으로 고른 시각 − 정답 (가림 없음 · 걸러진 것도 포함 · + 는 늦음)', q3Table(results, grid)],
    ['Q4 놓는 순간 ÷ 날아간 평균', q4Table(everything)],
    ['Q5 사람이 정답 프레임을 골랐을 때 (가림 없음)', tappedTable(results, grid)],
    ['구종 · 구속마다 (가림 없음 · fps 모두 합침)', pitchTable(results, grid, grid.pitch)],
  ];
  if (big.length) parts.push(['낙차가 유난히 큰 커브 (가림 없음 · fps 모두 합침 · 위 표들에는 안 들어감)', pitchTable(big, grid, ['curveBig'])]);
  return [`# 구속 자동 재기 벤치마크 결과 (${title})`, '', ...parts.flatMap(([head, body]) => [`## ${head}`, '', body, ''])].join('\n');
}
