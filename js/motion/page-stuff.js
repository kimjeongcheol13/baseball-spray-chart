// 동작 분석 화면 — 실험 측정 아래 「구위 점수 · 타구 점수(베타)」: 잰 숫자를 저장하고 같은 나이 평균과 견준다
//  · 견주는 규칙 · 기준표 · 출처는 stuff.js, 저장은 ballbook.js, 순위(익명으로 보태기 · 같은 나이 안의 자리)는 page-rank.js. 이 파일은 칸을 그리고 버튼을 잇기만 한다
//  · 고른 나이대(투수 · 타자 따로) · 마지막 이름은 이 기기에 기억한다(sl_motion_stuff — 이 키는 이 파일만 쓴다)
import { addBall, removeBall, loadBalls, ballsOf, latestByKind } from './ballbook.js?v=2';
import { ballValue, ballBlocked, savedSpeed, pitchCompare, batCompare, PITCH_LEVELS, BAT_LEVELS, STUFF_SOURCES, STUFF_NOTE, SWEET_SPOT } from './stuff.js?v=12';
import { $, el, node, options } from './page.js?v=53';
import { startRank, renderRank, shareSaved } from './page-rank.js?v=46';
import { diagNote, showDiag } from './diaglog.js?v=1';

const PREF_KEY = 'sl_motion_stuff';
const RECENT = 5;   // 아래 목록에 보일 최근 기록 수
// 실험 측정이 지금 보여 주는 결과 · 잰 방법(구속만) · 카드를 그린 투수/타자 · 손 · 방금 저장한 값(같은 숫자를 두 번 저장하지 않게)
const now = { kind: null, result: null, how: null, mode: null, hand: null, savedKey: null };

function readPrefs() {
  try { return JSON.parse(localStorage.getItem(PREF_KEY)) || {}; } catch { return {}; }
}
function savePrefs(change) {
  try { localStorage.setItem(PREF_KEY, JSON.stringify({ ...readPrefs(), ...change })); } catch { /* 기억 못 해도 화면은 돈다 */ }
}

const mode = () => options().mode;
const playerName = () => $('stuffName').value.trim();
const say = (text) => { $('stuffMsg').textContent = text; };

// 실험 측정이 결과를 그릴 때마다 부른다(결과가 없거나 이상하면 r = null → 저장 버튼을 끈다)
//  · diag = { fail(다 찍었는데 계산이 안 된 까닭 | null), fps, slow } — 저장 버튼이 꺼진 까닭을 진단 정보에 남긴다
//  · how = 구속을 잰 방법 'hand' | 'auto' | 'ai' — 기록에 함께 남긴다
//  · 저장 기록을 열면 투수/타자 · 손이 이벤트 없이 바뀐다 → 여기서 보고 카드를 다시 그린다
export function showStuff(kind, r, diag = null, how = null) {
  Object.assign(now, { kind, result: r, how });
  if (now.mode !== mode() || now.hand !== options().hand) refreshStuff();
  const value = ballValue(kind, r, options().hand);
  $('stuffSave').disabled = !value || valueKey(kind, value) === now.savedKey;
  noteBlocked(kind, r, value, diag);
}

// 저장 버튼이 꺼진 까닭을 진단 정보에 남기고 복사 버튼을 띄운다. 아직 덜 찍었으면 아무것도 안 한다
//  · 프레임을 넘길 때마다 불리므로 같은 까닭 · 같은 결과는 한 번만 적는다
let lastBlocked = '';
function noteBlocked(kind, r, value, diag) {
  const why = blockedWhy(kind, r, value, diag);
  showDiag('stuffDiag', Boolean(why));
  const key = why ? kind + why + JSON.stringify(r) : '';
  if (key === lastBlocked) return;
  lastBlocked = key;
  if (why) diagNote('stuff', { kind, why, fps: diag.fps, slow: diag.slow, ...factsOf(r) });
}

// 저장 버튼이 꺼진 까닭 | null(켜졌음 · 아직 덜 찍음)
function blockedWhy(kind, r, value, diag) {
  if (value || !diag) return null;
  if (r) return ballBlocked(kind, r);
  return diag.fail;
}

// 결과에서 진단에 남길 숫자만(값 · 범위 · 프레임 수 · 판정)
const factsOf = (r) => (r ? {
  kmh: r.kmh, rpm: r.rpm, deg: r.deg, hb: r.hb && r.hb.cm, ivb: r.ivb && r.ivb.cm,
  low: r.low, high: r.high, frames: r.frames, balls: r.balls, sane: r.sane, tooFast: r.tooFast,
} : {});

const valueKey = (kind, value) => kind + JSON.stringify(value);

function onSave() {
  const value = ballValue(now.kind, now.result, options().hand);
  if (!value) return;
  const mark = now.kind === 'speed' ? { basis: 'release', how: now.how } : {};   // 계산 방식 표시(ballbook.js) — 놓는 순간 속도로 저장한다
  const saved = addBall({ name: playerName(), mode: mode(), kind: now.kind, hand: options().hand, value, ...mark });
  if (saved) { now.savedKey = valueKey(now.kind, value); $('stuffSave').disabled = true; }
  say(saved ? '저장했어요. 아래 점수에 바로 들어가요.' : '저장하지 못했어요. 브라우저 저장 공간이 꽉 찼거나 막혀 있어요.');
  savePrefs({ name: playerName() });
  renderCard();
  if (saved) shareSaved(saved, $('stuffLevel').value).then(renderCard);   // 보탠 뒤 순위를 다시 묻는다
}

function onRemove(id) {
  removeBall(id);
  now.savedKey = null;   // 지운 숫자를 다시 저장할 수 있게
  say('지웠어요.');
  renderCard();
}

// ── 그리기 ───────────────────────────────────────────────────
// 맨 앞 빈 칸 = 아직 안 고름(아무 나이나 기본으로 두면 고교생이 10세와 견줘진다)
const levelsOf = (m) => [['', '고르기']].concat(m === 'pitch' ? PITCH_LEVELS : BAT_LEVELS);

function renderLevels() {
  const levels = levelsOf(mode()), kept = readPrefs()[mode()];
  $('stuffLevel').replaceChildren(...levels.map(([value, text]) => Object.assign(node('option', '', text), { value })));
  $('stuffLevel').value = levels.some(([v]) => v === kept) ? kept : levels[0][0];
}

// 구속: 「구속 143 km/h」 · 「구속 이전 계산 136 · 새 기준 약 143 km/h」 · 「구속 140 km/h · 계산 방식 미확인」
function speedText(e) {
  const { kmh, note } = savedSpeed(e);
  if (kmh !== e.value.kmh) return `구속 ${note} · 새 기준 약 ${kmh} km/h`;
  return `구속 ${kmh} km/h${note && ` · ${note}`}`;
}
const VALUE_TEXT = {
  spin: (v) => `회전수 ${v.rpm} rpm`,
  move: (v) => `가로 휨(팔 쪽 +) ${v.arm} cm · 떠오름 ${v.ivb} cm`,
  launch: (v) => `발사각 ${v.deg}°${v.kmh === null ? '' : ` · 타구 속도 ${v.kmh} km/h`} (미검증)`,
};
const valueText = (e) => (e.kind === 'speed' ? speedText(e) : VALUE_TEXT[e.kind](e.value));
const dateText = (iso) => new Date(iso).toLocaleDateString('ko-KR', { month: 'numeric', day: 'numeric' });

function recentRow(e) {
  const li = node('li'), del = node('button', 'mo-btn', '지우기');
  del.type = 'button';
  del.setAttribute('aria-label', `${dateText(e.at)} ${valueText(e)} 지우기`);
  del.addEventListener('click', () => onRemove(e.id));
  li.append(node('span', '', `${dateText(e.at)} · ${valueText(e)}`), del);
  return li;
}

// 한 줄: 「구속 120 km/h · 평균 116 → 103」 · 옛 구속은 「구속 143 km/h(이전 계산 136) · …」 · 점수에 안 넣는 줄은 「… · 평균 36.1 (−1.1)」
function compareRow(r) {
  const tail = r.plus !== null ? ` → ${r.plus}` : ` (${r.diff > 0 ? '+' : ''}${r.diff})`;
  const sd = r.sd ? ` ± ${r.sd}` : '', note = r.note ? `(${r.note})` : '';
  return node('li', '', `${r.label} ${r.mine} ${r.unit}${note} · 평균 ${r.avg}${sd}${tail}`);
}

const EMPTY = { pitch: '이 이름 · 이 손으로 저장한 숫자가 아직 없어요. 위에서 잰 뒤 저장해 주세요.', bat: '이 이름으로 저장한 숫자가 아직 없어요. 위에서 잰 뒤 저장해 주세요.' };
const NO_SCORE = { pitch: ' 점수는 구속 · 회전수를 재면 나와요', bat: ' 점수는 타구 속도까지 재면 나와요(선수 키를 적어 주세요)' };

// 큰 숫자 옆 글: 무엇으로 낸 점수인지(구속만 · 회전수만일 수 있다)
function scoreNote(cmp) {
  if (cmp.score === null) return NO_SCORE[mode()];
  return ` 100 = 같은 나이 평균 (${cmp.rows.filter((r) => r.plus !== null).map((r) => r.label).join(' · ')})`;
}

function scoreParts(cmp, hasBalls) {
  if (!$('stuffLevel').value) return [node('p', 'mo-hint', '나이 · 수준을 고르면 점수가 나와요.')];
  if (!hasBalls || !cmp || !cmp.rows.length) return [node('p', 'mo-hint', EMPTY[mode()])];
  const big = node('p', 'mo-stuff-big', cmp.score === null ? '—' : String(cmp.score));
  big.append(node('small', '', scoreNote(cmp)));
  const rows = node('ul', 'mo-stuff-rows');
  rows.replaceChildren(...cmp.rows.map(compareRow));
  if (cmp.sweet !== undefined) rows.append(node('li', '', `발사각이 스위트 스팟(${SWEET_SPOT[0]}~${SWEET_SPOT[1]}°) ${cmp.sweet ? '안이에요' : '밖이에요'}`));
  return [big, rows];
}

function sourceLink(s) {
  const li = node('li'), a = node('a', '', s.label);
  Object.assign(a, { href: s.url, target: '_blank', rel: 'noopener' });
  li.append(a);
  return li;
}

// 투수는 지금 고른 손으로 잰 것만(왼손 · 오른손 기준표가 다르다)
function myBalls() {
  const m = mode(), list = ballsOf(loadBalls(), playerName(), m);
  return m === 'pitch' ? list.filter((e) => e.hand === options().hand) : list;
}

function renderCard() {
  const m = mode(), list = myBalls(), latest = latestByKind(list), level = $('stuffLevel').value;
  const cmp = m === 'pitch' ? pitchCompare(latest, level, options().hand) : batCompare(latest, level);
  $('stuffTitle').textContent = m === 'pitch' ? '구위 점수' : '타구 점수';
  $('stuffSave').textContent = m === 'pitch' ? '직구 숫자로 저장' : '이 숫자 저장';
  $('stuffScore').replaceChildren(...scoreParts(cmp, list.length > 0));
  $('stuffRecent').replaceChildren(...list.slice(0, RECENT).map(recentRow));
  $('stuffNote').textContent = STUFF_NOTE[m];
  $('stuffSources').replaceChildren(...STUFF_SOURCES[m].map(sourceLink));
  renderRank(latest, level);   // 순위는 저장한 값 그대로 묻는다(서버에 모인 값도 환산하지 않았다)
}

function onLevel() {
  savePrefs({ [mode()]: $('stuffLevel').value });
  renderCard();
}

// 투수/타자 · 손이 바뀌었을 때(폼을 바꿨거나 저장 기록을 열었을 때)
function refreshStuff() {
  now.mode = mode();
  now.hand = options().hand;
  renderLevels();
  renderCard();
}

export function startStuff() {
  $('stuffName').value = readPrefs().name || '';
  startRank(() => ({ latest: latestByKind(myBalls()), level: $('stuffLevel').value }));
  refreshStuff();
  $('stuffSave').addEventListener('click', onSave);
  $('stuffName').addEventListener('input', renderCard);
  $('stuffLevel').addEventListener('change', onLevel);
  el.setup.addEventListener('change', refreshStuff);
}
