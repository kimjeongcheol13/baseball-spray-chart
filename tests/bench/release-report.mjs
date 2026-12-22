// 놓는 프레임(①) 추천 벤치(speed-bench.mjs --release): 무엇을 재나 · 잰 것 → 표
//  · 추천 ① = 앱 흐름 그대로(page-experiments.js fillAutoSpeed → openZoom): autoSpeedMarks 의 a 뒤 첫 프레임
//  · 정답 ① = 공이 손을 떠난 순간 뒤 첫 프레임. 늦음(장) = 추천 − 정답(+ 는 늦다)
//  · 구속 = 사람이 그 ① 과 정답 ② 를 골랐을 때 앱이 내는 숫자(②는 고정 — ①의 영향만 본다)
import { CATCHER_ZOOM, FLIGHT_M, PITCHES } from './pitch-synth.mjs';

const FPS = [30, 60, 120, 240], KMH = [70, 80, 90, 100, 110, 120, 130, 140], PITCH = ['fast', 'curve'];
const SPOTS = [...[6, 10, 16].map((steps) => ({ view: 'pitcher', steps })), ...Object.keys(CATCHER_ZOOM).map((m) => ({ view: 'catcher', behindM: Number(m) }))];
const VIEWS = { pitcher: '투수 뒤', catcher: '포수 뒤' };
const REPEATS = 2;
const CATCHER_SIDE_M = 1.5;
const POSE_EARLY_S = 0.07;   // 실제 투수 뒤 영상에서 뼈대 릴리스가 이만큼까지 일렀다(automove.js BACK_STEPS)
// 조건: 손에 든 공도 그리나 · 뼈대가 이르게 잡히나. 가운데 둘은 무엇 때문에 달라지는지 보려는 것이라 반만 잰다
const REAL = '실제에 가까운 조건', EASY = '쉬운 조건';
const CONDITIONS = [
  { name: REAL, inHand: true, early: true },
  { name: '손에 든 공만', inHand: true, early: false, half: true },
  { name: '이른 뼈대만', inHand: false, early: true, half: true },
  { name: EASY, inHand: false, early: false },
];
const inCondition = (c) => (r) => r.inHand === c.inHand && (r.poseEarlyS > 0) === c.early;

// 0~1 을 고르게 채우는 수열 — 놓는 순간이 프레임 사이 어디인지 · 뼈대가 얼마나 이른지를 조합마다 다르게 준다
const spread = (i, step) => (0.5 + i * step) % 1;
const GOLDEN = 0.6180339887, SILVER = 0.4142135623;

export function releaseJobs({ quick }) {
  const jobs = [];
  let place = 0;   // 몇 번째 조합인가 — 네 조건이 같은 투구를 잰다
  for (let n = 0; n < REPEATS; n++) for (const fps of FPS) for (const spot of SPOTS) for (const kmh of KMH) for (const pitch of PITCH) {
    const i = place++, side = (i + (i >> 1) + n) % 2 ? 1 : -1;   // 카메라가 선 쪽 — 구종 · 구속과 겹치지 않게 섞는다
    const sideM = spot.view === 'catcher' ? CATCHER_SIDE_M * side : undefined;
    if (quick && i % 11) continue;
    const job = { fps, ...spot, sideM, kmh, pitch, occ: 'none', phase: spread(i, GOLDEN) }, poseEarlyS = POSE_EARLY_S * spread(i, SILVER);
    for (const c of CONDITIONS) if (!c.half || n === 0) jobs.push({ ...job, inHand: c.inHand, poseEarlyS: c.early ? poseEarlyS : 0 });
  }
  return jobs;
}

// ── 한 줄 계산 ────────────────────────────────────────────────
const MAX_KMH = 150;   // 고른 구속이 이보다 빠르면 앱이 막는다(page-experiments.js pickedTooFast)
const SLIPS = [-2, -1, 1, 2, 3, 4];   // ①을 정답에서 이만큼(장) 잘못 골랐을 때
const rightFrame = (eventS, fps) => Math.ceil(eventS * fps - 1e-6);

export function judgeRelease(app, m) {
  const { fps, truth } = m, center = (frame) => (frame + 0.5) / fps;
  const speed = (frame) => app.pitchSpeed({ t1: center(frame), t2: center(rightFrame(truth.tHit, fps)), fps, slow: 1, distance: FLIGHT_M }).kmh;
  const right = rightFrame(truth.tRel, fps), rightKmh = speed(right), slips = Object.fromEntries(SLIPS.map((k) => [k, speed(right + k) - rightKmh]));
  if (!m.found) return { ...m, slips };
  const first = app.firstFrameAfter(app.autoSpeedMarks(m, { fps, slow: 1, stepS: m.stepS }).a.t, fps, Infinity);
  const late = first - right, kmh = speed(first);
  return { ...m, slips, late, lateMs: 1000 * late / fps, err: kmh - truth.avgKmh, errRight: rightKmh - truth.avgKmh, blocked: kmh > MAX_KMH };
}

// ── 셈 ───────────────────────────────────────────────────────
const f1 = (x) => (Number.isFinite(x) ? x.toFixed(1).replace(/^-0\.0$/, '0.0').replace('-', '−') : '—');
const signed = (x) => (x > 0.05 ? '+' : '') + f1(x);
const pct = (part, all) => (all ? `${(100 * part / all).toFixed(part && part < all ? 1 : 0)}%` : '—');
const share = (rows, test) => pct(rows.filter(test).length, rows.length);
const mean = (xs) => xs.reduce((s, x) => s + x, 0) / xs.length;
const quantile = (xs, q) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.max(0, Math.ceil(q * xs.length) - 1))];
const middle90 = (xs) => `${signed(quantile(xs, 0.05))} ~ ${signed(quantile(xs, 0.95))}`;
const worst = (xs) => xs.reduce((a, b) => (Math.abs(b) > Math.abs(a) ? b : a), 0);

const line = (cells) => `| ${cells.join(' | ')} |`;
const table = (head, rows) => [line(head), line(head.map(() => '---')), ...rows.map(line)].join('\n');
const range = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
const msOf = (frames, fps) => `${Math.round(1000 * frames / fps)}ms`;

// 방향 × fps 마다 한 줄(cells(찾은 것들, fps, 잰 것 모두))
const byFps = (rows, cells) => Object.entries(VIEWS).flatMap(([view, name]) => FPS.map((fps) => {
  const all = rows.filter((r) => r.view === view && r.fps === fps);
  return [name, `${fps} (1장 ${msOf(1, fps)})`, ...cells(all.filter((r) => r.found), fps, all)];
}));

// ── 표 ───────────────────────────────────────────────────────
// ①을 k장 잘못 고르면 구속이 얼마나 바뀌나(자동 추천과 상관없다)
function slipTable(rows) {
  const slow = (r) => r.kmh <= 90, fast = (r) => r.kmh >= 120;
  const cells = FPS.flatMap((fps) => [['70~90', slow], ['120~140', fast]].map(([name, test]) => {
    const some = rows.filter((r) => r.fps === fps && test(r));
    return [`${fps} (1장 ${msOf(1, fps)})`, name, ...SLIPS.map((k) => signed(mean(some.map((r) => r.slips[k]))))];
  }));
  return table(['fps', '놓는 순간 km/h', ...SLIPS.map((k) => `${Math.abs(k)}장 ${k < 0 ? '이르게' : '늦게'}`)], cells);
}

// 조건마다 한 줄씩(네 조건이 모두 잰 투구만)
function conditionTable(judged) {
  const throwOf = (r) => [r.fps, r.view, r.steps, r.behindM, r.kmh, r.pitch, r.phase].join('|');
  const shared = new Set(judged.filter(inCondition(CONDITIONS[1])).map(throwOf));
  const cells = Object.entries(VIEWS).flatMap(([view, name]) => CONDITIONS.map((c) => {
    const all = judged.filter((r) => r.view === view && inCondition(c)(r) && shared.has(throwOf(r))), found = all.filter((r) => r.found), ms = found.map((r) => r.lateMs);
    return [name, c.name, all.length, pct(found.length, all.length), share(found, (r) => r.late < 0), share(found, (r) => r.late === 0), share(found, (r) => r.late > 0), `${signed(mean(ms))}ms`, `${middle90(ms)}ms`, ...errCells(found.map((r) => r.err))];
  }));
  return table(['방향', '조건', '잰 수', '공 찾음', '이름', '같음', '늦음', '늦음 평균', '10번 중 9번', '구속 오차 평균', '10번 중 9번', '최대'], cells);
}

const LATE_COLUMNS = 6;
function lateTable(rows) {
  const lates = range(1, LATE_COLUMNS);
  const head = ['방향', 'fps', '잰 수', '공 찾음', '2장 넘게 이름', '2장 이름', '1장 이름', '같음', ...lates.map((n) => `${n}장 늦음`), '더 늦음', '평균', '10번 중 9번', '가장 늦음'];
  return table(head, byFps(rows, (found, fps, all) => {
    const ms = found.map((r) => r.lateMs), is = (n) => share(found, (r) => r.late === n), last = Math.max(...found.map((r) => r.late));
    return [all.length, pct(found.length, all.length), share(found, (r) => r.late < -2), is(-2), is(-1), is(0), ...lates.map(is), share(found, (r) => r.late > LATE_COLUMNS),
      `${signed(mean(ms))}ms`, `${middle90(ms)}ms`, `${last}장(${msOf(last, fps)})`];
  }));
}

const errCells = (xs) => [signed(mean(xs)), middle90(xs), signed(worst(xs))];
function errTable(rows) {
  const head = ['방향', 'fps', '추천 그대로: 평균', '10번 중 9번', '최대', '정답 ①을 골랐을 때: 평균', '10번 중 9번', '최대', '150km/h 넘어 앱이 막음'];
  return table(head, byFps(rows, (found) => [...errCells(found.map((r) => r.err)), ...errCells(found.map((r) => r.errRight)), share(found, (r) => r.blocked)]));
}

function openEarlierTable(rows) {
  const steps = range(0, 6);
  return table(['방향', 'fps', ...steps.map((n) => (n ? `${n}장 앞` : '추천 그대로')), '모두 담으려면'],
    byFps(rows, (found, fps) => { const need = Math.max(0, ...found.map((r) => r.late)); return [...steps.map((n) => share(found, (r) => r.late <= n)), `${need}장(${msOf(need, fps)})`]; }));
}

function pickLaterTable(rows) {
  const steps = range(1, 4);
  return table(['방향', 'fps', ...steps.map((k) => `${k}장 뒤가 정답`), '더 뒤가 정답', '정답이 추천보다 뒤(모두)'],
    byFps(rows, (found) => [...steps.map((k) => share(found, (r) => r.late === -k)), share(found, (r) => r.late < -4), share(found, (r) => r.late < 0)]));
}

// 구종 · 구속마다(fps 모두 합침)
function pitchTable(rows) {
  const cells = PITCH.flatMap((pitch) => KMH.map((kmh) => {
    const all = rows.filter((r) => r.pitch === pitch && r.kmh === kmh), found = all.filter((r) => r.found), ms = found.map((r) => r.lateMs);
    return [PITCHES[pitch].name, kmh, all.length, pct(found.length, all.length), `${signed(mean(ms))}ms`, `${middle90(ms)}ms`, ...errCells(found.map((r) => r.err))];
  }));
  return table(['구종', '놓는 순간 km/h', '잰 수', '공 찾음', '늦음 평균', '10번 중 9번', '구속 오차 평균', '10번 중 9번', '최대'], cells);
}

export function releaseReport(judged) {
  const [real, , , easy] = CONDITIONS.map((c) => judged.filter(inCondition(c)));
  const parts = [
    ['①을 정답에서 몇 장 잘못 고르면 구속이 바뀌는 양 (km/h · 자동 추천과 상관없음)', slipTable(easy)],
    [`1. 추천 ①과 정답의 차이 — ${REAL}`, lateTable(real)],
    [`2. 추천 ①을 그대로 골랐을 때 구속 오차 (km/h) — ${REAL}`, errTable(real)],
    [`3. ① 확대 화면을 추천보다 앞에서 열 때, 정답이 첫 화면과 같거나 뒤에 있는 비율 — ${REAL}`, openEarlierTable(real)],
    [`4. 추천보다 뒤를 골랐을 때 그게 정답인 비율 — ${REAL}`, pickLaterTable(real)],
    [`구종 · 구속마다 (방향 · fps 모두 합침) — ${REAL}`, pitchTable(real)],
    ['조건 넷 견주기 (fps 모두 합침)', conditionTable(judged)],
    [`1. 추천 ①과 정답의 차이 — ${EASY}`, lateTable(easy)],
    [`2. 추천 ①을 그대로 골랐을 때 구속 오차 (km/h) — ${EASY}`, errTable(easy)],
  ];
  return parts.flatMap(([head, body]) => [`### ${head}`, '', body, '']).join('\n');
}
