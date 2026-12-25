// 동작 분석 160개 비교의 판정(순수 함수 · 파일과 브라우저를 모른다) — motion-baseline.mjs 와 tests/motion-baseline.test.js 가 쓴다
//  · 잰 것 하나 = { mode, clip, over(시간 초과), print(관절 지문), hz, metrics, diag … } — motion-run.mjs 가 만든다
export const CLIPS = 160;   // 기준 영상 수. 이만큼 끝나지 않았으면 「다름 0개」여도 실패다(2026-12-23: 크롬이 늦게 떠 16개가 빠졌는데 「다름 0」이 나왔다)

const FIELDS = ['print', 'range', 'main', 'events', 'metrics', 'quality', 'n', 'opt', 'hz', 'view', 'spread'];
const TAIL = 1e-6;          // 이보다 작은 차이는 소수점 끝자리(「끝자리만」이라고 적되, 다른 것은 다른 것으로 센다)

export const keyOf = (r) => `${r.mode}|${r.clip}`;
export const finished = (r) => !r.over && Boolean(r.print);

// jsonl → Map(영상 → 잰 것). 같은 영상이 두 번 있으면 나중 것(이어서 하기로 다시 잰 것)을 쓴다
export function parseRun(text) {
  const run = new Map();
  for (const line of text.split('\n')) {
    try { const r = JSON.parse(line); run.set(keyOf(r), r); } catch { /* 빈 줄 · 멈출 때 쓰다 만 줄 — 개수에서 드러난다 */ }
  }
  return run;
}

const isObject = (x) => x !== null && typeof x === 'object';
const near = (a, b) => a === b || (typeof a === 'number' && typeof b === 'number' && Math.abs(a - b) < TAIL);

function same(a, b, eq) {
  if (!isObject(a) || !isObject(b)) return eq(a ?? null, b ?? null);
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].every((k) => same(a[k], b[k], eq));
}

// 두 번 잰 것에서 값이 다른 영상 → [{ key, fields, tail(소수점 끝자리만 다르다) }]. 한쪽에 없는 영상은 fields 가 ['없음']
export function diffRuns(before, after) {
  const out = [];
  for (const key of new Set([...before.keys(), ...after.keys()])) {
    const a = before.get(key), b = after.get(key);
    if (!a || !b) { out.push({ key, fields: ['없음'], tail: false }); continue; }
    const fields = FIELDS.filter((f) => !same(a[f], b[f], Object.is));
    if (fields.length) out.push({ key, fields, tail: fields.every((f) => same(a[f], b[f], near)) });
  }
  return out;
}

const count = (run, re) => [...run.values()].reduce((sum, r) => sum + [...(r.diag || '').matchAll(re)].reduce((n, m) => n + Number(m[1] ?? 1), 0), 0);

// 한 번 잰 것의 요약 → { done(끝난 영상 수), unfinished(못 끝낸 영상), old(무시한 옛 신호), late(옮기기 시간 초과), stalls(디코더가 도중에 실패), noFps(파일의 초당 장수를 못 읽음) }
export function summarize(run) {
  const all = [...run.values()];
  return {
    done: all.filter(finished).length,
    unfinished: all.filter((r) => !finished(r)).map(keyOf),
    old: count(run, /^seek: .*\bold=(\d+)/gm),
    late: count(run, /^seek: .*\bok=false/gm),
    stalls: count(run, /^decode(?:Fail|Retry): /gm),
    noFps: count(run, /^fps: file=\(못 읽음\)/gm),
  };
}

const shortName = (key) => key.split(/[\\/]/).slice(-2).join('/');

// runs = [[이름, Map], …] — 첫째(기준)를 나머지 모두와, 나머지끼리는 이웃한 것과 견준다 → { ok, lines }
export function judge(runs, clips = CLIPS) {
  const lines = [];
  let ok = true;
  const fail = (line) => { ok = false; lines.push(`✘ ${line}`); };
  for (const [name, run] of runs) {
    const s = summarize(run);
    lines.push(`${name}: 끝난 영상 ${s.done}/${clips} · 무시한 옛 신호 ${s.old} · 옮기기 시간 초과 ${s.late} · 디코더 실패 ${s.stalls} · 초당 장수 못 읽음 ${s.noFps}`);
    if (s.done !== clips) fail(`${name}: 끝난 영상이 ${clips}개가 아니다 — 비교를 믿을 수 없다`);
    s.unfinished.forEach((key) => lines.push(`    못 끝냄 ${shortName(key)}`));
  }
  const [base, ...rest] = runs;
  const pairs = [...rest.map((run) => [base, run]), ...rest.slice(1).map((run, i) => [rest[i], run])];
  for (const [[from, a], [to, b]] of pairs) {
    const diffs = diffRuns(a, b);
    if (!diffs.length) { lines.push(`✔ ${from} ↔ ${to}: 모두 같음`); continue; }
    fail(`${from} ↔ ${to}: 다른 영상 ${diffs.length}개`);
    diffs.forEach((d) => lines.push(`    ${shortName(d.key)} — ${d.fields.join(' · ')}${d.tail ? ' (소수점 끝자리만)' : ''}`));
  }
  return { ok, lines };
}
