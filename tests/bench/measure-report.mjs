#!/usr/bin/env node
// 실험 측정 지도의 표 — measure-map.mjs 가 적은 결과(<홈>/spraylab-measure)를 docs/MEASURE_MAP.md 의 「표」 표시 사이에 넣는다
//  node tests/bench/measure-report.mjs            docs/MEASURE_MAP.md 를 고친다
//  node tests/bench/measure-report.mjs --print    고치지 않고 화면에만
//  영상은 파일 이름 대신 「묶음-번호」로 적는다. 원래 이름과의 대응표(names.json)는 결과 폴더에만 두고 저장소에는 올리지 않는다
//  판정: 자동 = 사람이 고르지 않아도 저장 버튼이 켜졌다(옆 영상의 투수 키만 적음) · 사람 = 눈으로 본 자리를 손 칸에 눌러 저장 버튼이 켜졌다 · 없음 = 둘 다 아니다(까닭은 눈으로 본 것)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HOME = process.env.SPRAYLAB_MEASURE || path.join(os.homedir(), 'spraylab-measure');
const DOC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../docs/MEASURE_MAP.md');
const KINDS = ['구속', '회전수', '무브먼트'], HOW = ['자동', '사람', '없음'];

// 방법이 없는 까닭(clips.json eye 의 표시) → [표에 적을 말, 고치려면 무엇이 필요한가]
const WHY = {
  hid: ['미트에 닿는 순간이 가려짐', '미트가 보이게 다시 찍는 안내. 또는 가려지기 전까지 보인 공만으로 재는 방법(추측: 걸음 수 · 공 크기로 거리를 알아야 함)'],
  out: ['미트가 화면 밖', '공을 놓은 뒤 몇 장만으로 재는 옆 영상 자동 찾기를 더 잘 되게(추측), 아니면 포수까지 담아 찍는 안내'],
  hit: ['타자가 쳐서 미트에 안 닿음', '「방망이에 맞은 순간」도 끝으로 고를 수 있게 글을 바꾸기(추측: 기본 거리 16.94m 가 홈까지라 거의 맞을 것). 지금도 맞은 순간을 대신 고르면 저장은 되지만, 글은 미트에 닿는 순간만 묻는다'],
  cut: ['공이 닿기 전에 영상이 끝남', '조금 더 길게 자르라는 안내'],
  nomitt: ['포수가 없음(그물에 던짐)', '그물에 닿는 순간을 고르고 「공이 날아간 거리」에 그물까지 거리를 넣으라는 안내(추측: 거리 칸은 이미 있다)'],
  relout: ['놓는 순간이 화면 밖', '투수 손까지 담아 찍는 안내'],
  nothrow: ['던지는 장면이 없음', '고칠 것 없음(투구 영상이 아님)'],
  ballonly: ['사람 · 미트가 없는 그림', '고칠 것 없음(시험용 그림)'],
  small: ['공이 작아 실밥이 안 보임', '공이 크게 보이게 옆에서 240fps 로 찍는 안내. 앞 · 뒤 영상은 앱으로 고칠 수 없음'],
  blur: ['공이 흐려 실밥 무늬를 구별할 수 없음', '밝은 곳에서 셔터를 빠르게 찍는 안내(추측: 앱 계산으로는 못 살림)'],
  leaves: ['한 바퀴 돌기 전에 공이 화면 밖으로 나감', '투수 앞쪽을 넓게 담는 안내. 또는 반 바퀴로 재는 칸(추측)'],
  noseam: ['실밥을 그리지 않은 공', '고칠 것 없음(시험용 그림)'],
  side: ['옆에서 찍음(무브먼트는 앞 · 뒤 영상만)', '포수 뒤나 투수 뒤에서 찍는 안내. 지금 글은 「직접 찍어서 재기」로 잴 수 있다고 해 헷갈림'],
  plate: ['홈플레이트 두 끝이 포수 · 심판에 가려짐', '홈플레이트 말고 다른 길이 기준(포수 키, 타석 선)을 쓰는 방법(추측)'],
  noplate: ['홈플레이트가 화면 밖', '홈플레이트까지 담아 찍는 안내. 또는 다른 길이 기준(투수 키)을 쓰는 방법(추측)'],
  dirt: ['투수판이 흙에 덮여 안 보임', '투수판 말고 다른 길이 기준(투수 키, 마운드 폭)을 쓰는 방법(추측)'],
  norubber: ['투수판이 없거나 화면에 안 보임', '투수판 말고 다른 길이 기준(투수 키)을 쓰는 방법(추측). 지금은 걸음 수를 넣어도 투수판을 찍으라고 막는다(2개 눌러 봄)'],
  fast: ['자동이 공을 찾았지만 170km/h 를 넘게 나와 저장이 막힘(투수 키 180cm 로 적음)', '공 3개로만 재어 범위가 넓다. 공이 더 오래 보이게 찍는 안내. 키를 174cm 아래로 적으면 저장된다(추측: 값이 키에 비례)'],
  todo: ['아직 안 눌러 봄', '—'],
  endhid: ['홈에 닿는 순간의 공이 가려짐(투수 다리 · 머리, 심판 등)', '가려지기 전까지 보인 공만으로 계산하고 범위를 넓히는 방법(추측). 지금은 「구속」 칸에 130 을 넣어도 숫자가 안 나왔다(그린 공 영상 7개)'],
  endbat: ['홈에 닿는 순간의 공이 방망이나 미트와 겹쳐 앱이 못 알아봄(빨간 점)', '끝 공을 못 알아봐도 사람이 누른 자리를 그대로 쓰고 범위를 넓히는 방법(추측)'],
  failed: ['자리를 다 눌렀는데 숫자가 안 나옴', '영상마다 까닭이 달라 하나씩 봐야 함'],
};
const SEEN = { seen: '보임 / 보임', small: '보임 / 보임(작음)', hid: '보임 / 가림', out: '보임 / 화면 밖', hit: '보임 / 안 닿음(타격)', cut: '보임 / 영상이 먼저 끝남', nomitt: '보임 / 포수 없음', relout: '화면 밖 / 보임' };

const lines = (name) => {
  const file = path.join(HOME, `${name}.jsonl`);
  const all = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
  return new Map(all.map((r) => [r.id, r]));   // 다시 잰 것이 있으면 나중 것
};
const clips = JSON.parse(fs.readFileSync(path.join(HOME, 'clips.json'), 'utf8')), skipped = JSON.parse(fs.readFileSync(path.join(HOME, 'skipped.json'), 'utf8'));
const auto = lines('auto'), hand = lines('hand'), move = lines('move');

// ── 영상 번호 ────────────────────────────────────────────────
// 한 번 붙인 번호는 바뀌지 않는다: 대응표에 없는 영상만 그 묶음의 다음 번호를 받는다
function nameClips(file) {
  const names = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};   // { '중계-01': 원래 이름 }
  const known = new Set(Object.values(names));
  for (const { id, group } of clips.filter((c) => !known.has(c.id))) {
    const head = `${group.replaceAll(' · ', '·')}-`;
    const last = Math.max(0, ...Object.keys(names).filter((n) => n.startsWith(head)).map((n) => Number(n.slice(head.length))));
    names[head + String(last + 1).padStart(2, '0')] = id;
  }
  fs.writeFileSync(file, `${JSON.stringify(names, null, 1)}\n`);
  return new Map(Object.entries(names).map(([name, id]) => [id, name]));
}
const nameOf = nameClips(path.join(HOME, 'names.json'));

// ── 판정 ─────────────────────────────────────────────────────
const number = (look) => look.result.replace(/^추정 · /, '').replace(/ \(범위.*$/, '');
const foundBall = (slot) => Boolean(slot.found && (slot.found.path || slot.found.points.length));   // 자동이 던진 공을 찾았나(앞 · 뒤 = 길, 옆 = 점들)
const human = (look, note = '') => ({ how: '사람', value: number(look), note });
const none = (why) => ({ how: '없음', why });

// 사람이 고르면 되나 — 앱에서 눌러 본 결과가 먼저고, 눌러 보지 못한 것은 눈으로 본 까닭을 쓴다
const BY_HAND = {
  구속: ({ id, eye, look }) => {
    const got = hand.get(id) && hand.get(id).speed;
    if (eye.m === 'hit') return none('hit');   // 맞은 순간을 대신 누르면 저장되지만 화면이 시키는 것이 아니다
    if (!got) return none(look && look.b ? 'todo' : (WHY[eye.m] ? eye.m : 'nothrow'));
    if (got.zoomed.save) return human(got.zoomed);
    return got.boxed && got.boxed.save ? human(got.boxed, '확대 화면은 150km/h 넘는다고 막음 → 「지금 프레임」으로') : none('failed');
  },
  회전수: ({ id, eye, look }) => {
    const got = hand.get(id) && hand.get(id).spin;
    if (got) return got.save ? human(got) : none('failed');
    return none(look && look.spin ? 'todo' : eye.spin);
  },
  무브먼트: ({ id, eye, look }) => {
    const got = move.get(id) && move.get(id).move;
    if (got) return got.save ? human(got, eye.moveNote) : none(eye.end || 'failed');
    if (look && look.move) return none('todo');
    return none(eye.move);
  },
};

function judge(clip, kind) {
  const ran = auto.get(clip.id), slot = ran && ran.slots && ran.slots[kind];
  const shown = slot && !slot.none ? [slot, slot.height].find((s) => s && s.save) : null;
  if (shown) return { how: '자동', value: number(shown) };
  const byHand = BY_HAND[kind](clip);
  return byHand.how === '없음' && slot && slot.height && /km\/h/.test(slot.height.result) ? none('fast') : byHand;   // 숫자는 나왔는데 저장이 막혔다
}

// ── 글 · 버튼에 번호 붙이기 ───────────────────────────────────────
function numbered(mark) {
  const seen = new Map();
  const of = (text) => {
    if (!seen.has(text)) seen.set(text, { code: `${mark}${seen.size + 1}`, n: 0 });
    const e = seen.get(text);
    e.n++;
    return e.code;
  };
  return { of, list: () => [...seen] };
}
const texts = numbered('글'), presses = numbered('버튼');
const PLAIN = /^(구속|회전수|무브먼트|◀|▶|◀◀ 5장|◀ 1장|1장 ▶|5장 ▶▶|더 크게|처음부터 다시|마지막 지우기|진단 정보 복사)$/;   // 늘 있는 것은 뺀다
const pressable = (slot) => [...new Set(slot.buttons.filter((b) => !PLAIN.test(b)))].map((b) => `「${b}」`).join(' ');

// 공을 찾은 뒤에 나온 글 — 숫자(「끝까지 가면」 칸에 적는다)는 빼고, 옆 영상 구속은 키를 적은 뒤의 경고까지
const after = (slot) => [slot.result, ...(slot.height ? slot.height.warn : [])].filter((t) => t && !/km\/h/.test(t));

function autoCell(clip, kind) {
  const ran = auto.get(clip.id);
  if (!ran) return '아직 안 돌림';
  if (ran.crashed) return '크롬이 멈춤';
  if (!ran.opened) return '영상이 안 열림';
  const slot = ran.slots[kind];
  if (slot.none) return `칸이 없음(앱이 타격으로 바꿈)`;
  const said = [slot.auto || slot.result || '(글 없음)', ...(foundBall(slot) ? after(slot) : [])].map(texts.of).join(' ');
  return `${slot.save || slot.zoom || foundBall(slot) ? '찾음' : '못 찾음'} ${said} · ${presses.of(pressable(slot) || '없음')}${slot.stuck ? ' · 3분 넘게 안 끝남' : ''}`;
}
const VERDICT = { 자동: '자동으로 됨', 사람: '사람이 고르면 됨', 없음: '방법 없음' };
const endCell = (j) => `**${VERDICT[j.how]}** ${j.how === '없음' ? `— ${WHY[j.why][0]}` : j.value + (j.note ? ` (${j.note})` : '')}`;

// ── 표 ──────────────────────────────────────────────────────
const table = (head, rows) => [`| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`, ...rows.map((r) => `| ${r.join(' | ')} |`)].join('\n');
const count = (list, of) => { const m = new Map(); list.forEach((x) => m.set(of(x), (m.get(of(x)) || 0) + 1)); return [...m].sort((a, b) => b[1] - a[1]); };
const groups = [...new Set(clips.map((c) => c.group))];
const judged = clips.flatMap((clip) => KINDS.map((kind) => ({ clip, kind, ...judge(clip, kind) })));
const nOf = (list, how) => list.filter((j) => j.how === how).length;

function clipList() {
  return table(['묶음', '영상 수', '방향', 'fps', '실제 / 그림'], groups.map((g) => {
    const list = clips.filter((c) => c.group === g), join = (of) => count(list, of).map(([v, n]) => (n === list.length ? v : `${v} ${n}개`)).join(', ');
    return [g, list.length, join((c) => c.view), join((c) => Math.round(c.fps)), join((c) => c.real)];
  }));
}
const KIND_OF = {
  실제: '실제 영상', '실제(시간표 다시 매김)': '실제 영상 · 슬로모션(재생 시각을 다시 매김)', '공을 그려 넣음': '공을 그려 넣은 영상',
  '그림(사람 없이 공만)': '공만 그린 영상', '줄무늬 시험 화면': '줄무늬 시험 화면', '다른 형식으로 바꾼 사본': '형식만 바꾼 사본(실제 장면)',
};
const kindList = () => table(['종류', '개수'], Object.entries(KIND_OF).map(([real, name]) => [name, clips.filter((c) => c.real === real).length]));
const isReal = (c) => c.real.startsWith('실제');
function totals() {
  const row = (name, list) => KINDS.map((k) => [name, k, ...HOW.map((h) => nOf(list.filter((j) => j.kind === k), h))]);
  const reals = judged.filter((j) => isReal(j.clip));
  const rows = [...row(`전체 ${clips.length}개`, judged), ...row(`그중 실제 영상 ${clips.filter(isReal).length}개`, reals)];
  return table(['영상', '칸', ...HOW.map((h) => VERDICT[h])], rows);
}
const byGroup = () => table(['묶음', ...KINDS.map((k) => `${k} (자동 / 사람 / 없음)`)], groups.map((g) => [g, ...KINDS.map((k) => {
  const list = judged.filter((j) => j.clip.group === g && j.kind === k);
  return HOW.map((h) => nOf(list, h)).join(' / ');
})]));
const reasons = () => table(['칸', '막히는 까닭', '건수', '고치려면'], count(judged.filter((j) => j.how === '없음'), (j) => `${j.kind}|${j.why}`).map(([key, n]) => {
  const [kind, why] = key.split('|');
  return [kind, WHY[why][0], n, WHY[why][1]];
}));
const autoFails = () => table(['칸', '자동이 못 찾았을 때 나온 글', '건수'], count(clips.flatMap(({ id }) => KINDS.flatMap((k) => {
  const s = auto.get(id) && auto.get(id).slots && auto.get(id).slots[k];
  return s && !s.none && !s.save && !s.zoom && !foundBall(s) ? [`${k}|${s.auto}`] : [];
})), (x) => x).map(([key, n]) => [...key.split('|'), n]));

function details() {
  const head = ['영상', '방향 · fps', '놓는 순간 / 미트', ...KINDS.flatMap((k) => [`${k}: 자동 · 누를 수 있는 것`, '끝까지 가면'])];
  const row = (c) => [nameOf.get(c.id), `${c.view} · ${Math.round(c.fps)}`, SEEN[c.eye.m] || '던지는 장면 없음',
    ...KINDS.flatMap((k) => [autoCell(c, k), endCell(judge(c, k))])];
  return groups.map((g) => `#### ${g}\n\n${table(head, clips.filter((c) => c.group === g).map(row))}`).join('\n\n');
}
const legend = (list) => list.map(([text, { code, n }]) => `- **${code}** (${n}번) ${text}`).join('\n');

// 못 읽음 · 멈춤 · 오래 걸림 · 방향이나 투수/타자를 다르게 읽음
function troubles() {
  const nobody = clips.filter((c) => c.eye.m === 'ballonly' && auto.get(c.id) && !auto.get(c.id).readAs).length;
  const rows = clips.filter((c) => c.eye.m !== 'ballonly').flatMap(({ id, view }) => {
    const r = auto.get(id), out = [];
    if (!r) return [];
    if (r.crashed) out.push(`크롬이 멈춤: ${r.crashed}`);
    if (r.opened === false) out.push(`영상이 안 열림: ${r.status}`);
    if (r.over) out.push('분석이 8분 안에 안 끝남');
    if (r.asked) out.push('파일에서 초당 프레임을 못 읽어 물음 → 실제 값으로 답하고 이어서 쟀다');
    if (r.moments) out.push('투구 순간을 여러 곳 찾아 고르라고 물음 → 앱이 골라 둔 첫 순간으로 이어서 쟀다');
    if (r.opened && !r.readAs) out.push(`분석이 투구를 못 읽음: ${texts.of(r.status)}`);
    if (r.readAs === 'bat') out.push('투구인데 타격으로 읽음');
    if (r.view === 'side' && /뒤\(중계\)|^투수 뒤$|^포수 뒤$/.test(view)) out.push('앞 · 뒤 영상인데 옆으로 읽음');
    if (r.view === 'depth' && view === '옆') out.push('옆 영상인데 앞 · 뒤로 읽음');
    if (r.slots) KINDS.filter((k) => r.slots[k].stuck).forEach((k) => out.push(`${k} 자동 재기가 3분 안에 안 끝남`));
    return out.map((what) => [nameOf.get(id), what]);
  });
  return `${table(['영상', '무슨 일'], rows)}\n\n사람 없이 공만 그린 그림 ${nobody}개도 분석이 못 읽었다(사람이 없으니 당연하다). 표에는 넣지 않았다.`;
}
const left = () => table(['뺀 까닭', '개수'], Object.entries(skipped).sort((a, b) => b[1].length - a[1].length).map(([why, list]) => [why, list.length]));

const rows = details();   // 번호는 표를 만들면서 붙는다 — 아래 풀이보다 먼저
const PARTS = {
  종류: kindList(), 영상: clipList(), 건수: totals(), 묶음: byGroup(), 까닭: reasons(), 자동: autoFails(), 말썽: troubles(), 뺀것: left(),
  글: legend(texts.list()), 버튼: legend(presses.list()), 전체: rows,
};

const missing = clips.filter((c) => !auto.has(c.id)).length;
if (missing) console.error(`아직 자동으로 안 돌린 영상 ${missing}개`);
if (process.argv.includes('--print')) {
  for (const [name, body] of Object.entries(PARTS)) console.log(`\n== ${name}\n${body}`);
} else {
  let doc = fs.readFileSync(DOC, 'utf8');
  for (const [name, body] of Object.entries(PARTS)) {
    const from = `<!-- 표:${name} -->`, to = '<!-- /표 -->', start = doc.indexOf(from), end = doc.indexOf(to, start);
    if (start < 0 || end < 0) throw new Error(`문서에 ${from} 자리가 없다`);
    doc = `${doc.slice(0, start + from.length)}\n${body}\n${doc.slice(end)}`;
  }
  fs.writeFileSync(DOC, doc);
}
