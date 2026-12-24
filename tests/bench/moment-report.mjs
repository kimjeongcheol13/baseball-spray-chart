// 순간 찾기 채점: 앱이 고른 임팩트 · 릴리스를 눈으로 확인한 정답(moment-answers.json)과 견줘 표로 낸다 — docs/MOMENT_BENCH.md
//  쓰는 법: node tests/bench/moment-report.mjs <motion-baseline.mjs 가 만든 runs/이름.jsonl>
const RULES = { momentSplit: '① 읽을 때마다 순간이 다름', noSwing: '② 스윙 없음' };
const LEVEL = { high: '높음', mid: '보통', low: '낮음' };
const keyOf = (clip) => clip.split(/[\\/]/).slice(-2).join('/').replace(/\.[^.]+$/, '');

// 앱이 고른 순간(영상 초): 진단 정보의 마지막 moment 줄. 없으면(옛 앱) 구간 시작 + 칸 번호로 센다 — 한 칸까지 어긋날 수 있다
function momentOf(row) {
  const lines = [...(row.diag || '').matchAll(/^moment: .*?\bat=([\d.]+)/gm)];
  return lines.length ? Number(lines.at(-1)[1]) : row.range.start + row.main / row.hz;
}

// 잰 줄 하나 + 정답 → { key, verdict('맞음' | '틀림' | '없음'), off(가장 가까운 정답까지 초 | null), level, rules }
export function judge(row, answer, tolerance) {
  const at = momentOf(row), off = answer.at.length ? Math.min(...answer.at.map((t) => Math.abs(t - at))) : null;
  const verdict = off === null ? '없음' : row.mode === answer.mode && off <= tolerance ? '맞음' : '틀림';
  return { key: keyOf(row.clip), verdict, off, level: row.quality.level, rules: Object.keys(RULES).filter((k) => row.quality.notes.includes(k)) };
}

// 잰 줄들 → 정답이 있는 영상만 채점. 못 잰 영상은 missing · 정답이 한 순간으로 정해지지 않는 영상(apart = 까닭)은 세지 않고 apart 로 따로
export function score(rows, { clips, tolerance }, tol = tolerance) {
  const last = new Map(rows.filter((r) => r.quality).map((r) => [keyOf(r.clip), r]));
  const keys = Object.keys(clips), done = keys.filter((k) => last.has(k)), mark = (k) => judge(last.get(k), clips[k], tol);
  return { list: done.filter((k) => !clips[k].apart).map(mark), apart: done.filter((k) => clips[k].apart).map((k) => ({ ...mark(k), why: clips[k].apart })), missing: keys.filter((k) => !last.has(k)) };
}

function table(list) {
  const good = list.filter((r) => r.verdict === '맞음'), bad = list.filter((r) => r.verdict !== '맞음'), none = bad.filter((r) => r.verdict === '없음');
  const line = (name, hit) => `| ${name} | ${bad.filter(hit).length} / ${bad.length} | ${none.filter(hit).length} / ${none.length} | ${good.filter(hit).length} / ${good.length} |`;
  return ['| | 틀림 · 없음 중 걸러 냄 | 그중 스윙 · 투구 없음 | 맞는데 걸림 |', '| --- | --- | --- | --- |',
    ...Object.entries(RULES).map(([k, name]) => line(name, (r) => r.rules.includes(k))),
    line('①이나 ②', (r) => r.rules.length > 0),
    line('신뢰도 「낮음」(다른 까닭까지)', (r) => r.level === 'low')].join('\n');
}

const names = (list, text) => list.map(text).join(', ') || '(없음)';
const offText = (r) => (r.off === null ? '없음' : `${r.off.toFixed(2)}초`);

export function report(rows, answers) {
  const { list, apart, missing } = score(rows, answers), good = list.filter((r) => r.verdict === '맞음');
  const strict = score(rows, answers, 0.1).list.filter((r) => r.verdict === '맞음').length;
  const left = list.filter((r) => r.verdict !== '맞음' && r.level !== 'low'), hurt = good.filter((r) => r.rules.length);
  return [`정답 ${list.length}개 · 맞음(±${answers.tolerance}초) ${good.length} · 틀림 ${list.filter((r) => r.verdict === '틀림').length} · 스윙 · 투구 없음 ${list.filter((r) => r.verdict === '없음').length} · ±0.1초로 보면 맞음 ${strict}`, '',
    table(list), '',
    `틀리거나 없는데 「보통」 · 「높음」으로 남음 ${left.length}: ${names(left, (r) => `${r.key}(${LEVEL[r.level]} · ${offText(r)})`)}`,
    `맞는데 ① · ②에 걸림 ${hurt.length}: ${names(hurt, (r) => r.key)}`,
    `세지 않고 따로 봄 ${apart.length}: ${names(apart, (r) => `${r.key}(${r.why} · ${offText(r)} · ${LEVEL[r.level]}${r.rules.length ? ' · 규칙에 걸림' : ''})`)}`,
    ...(missing.length ? [`못 잰 영상 ${missing.length}: ${missing.join(', ')}`] : [])].join('\n');
}

// 명령으로 부를 때만(자동 시험은 브라우저에서 위의 함수만 쓴다)
if (typeof process !== 'undefined' && process.argv[1].endsWith('moment-report.mjs')) {
  const fs = await import('node:fs');
  const file = process.argv[2];
  if (!file) { console.error('쓰는 법: node tests/bench/moment-report.mjs <잰 결과.jsonl>'); process.exit(1); }
  const rows = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  console.log(report(rows, JSON.parse(fs.readFileSync(new URL('./moment-answers.json', import.meta.url), 'utf8'))));
}
