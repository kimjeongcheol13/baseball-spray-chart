// 동작 분석 화면 — 「여러 선수 비교」: 한꺼번에 분석한 표 + 저장한 기록을 선수마다(또는 선수 · 구종마다) 평균으로 묶어 견준다
//  · 계산은 batch.js. page-records.js renderLog · page-batch.js 가 기록 · 표가 바뀔 때마다 renderGroups 를 부른다
//  · drawTable 은 한 영상의 표(page-batch.js)도 같이 쓴다
import { track } from './usage.js?v=1';
import { metricList, formatValue } from './metrics.js?v=28';
import { MIN_FPS } from './rules.js?v=16';
import { loadLog } from './store.js?v=4';
import { loadSets } from './setbook.js?v=1';
import { readPlayers, rootOf } from './players.js?v=1';
import { poolRows, groupRows, typesIn, averageCells, SD_MIN, NO_TYPE } from './batch.js?v=30';
import { downloadXlsx } from './xlsx.js?v=1';
import { ROLE_TEXT, sideText, $, node } from './page.js?v=44';

// ── 표 그리기 ──────────────────────────────────────────────
// cell = 글자 | 요소 | { text, sub(아래 작은 글자), dim(흐리게), span(가로로 합칠 칸 수) }
function cellNode(cell, tag) {
  const td = node(tag, cell.dim ? 'dim' : '');
  if (cell instanceof Node || typeof cell === 'string') { td.append(cell); return td; }
  td.append(cell.text);
  if (cell.dim) td.append(node('span', 'mo-unsure', ' (믿기 어려움)'));   // 흐린 색은 화면 낭독기가 모른다
  if (cell.sub) td.append(node('small', '', cell.sub));
  if (cell.span) td.colSpan = cell.span;
  return td;
}

// header = [글자 | cell] · rows = [{ cells(첫 칸이 줄 이름), cls }] → <table>
export function drawTable(header, rows) {
  const table = node('table'), thead = node('thead'), tbody = node('tbody'), top = node('tr');
  top.append(...header.map((h) => { const th = cellNode(h, 'th'); th.scope = 'col'; return th; }));
  thead.append(top);
  for (const { cells, cls } of rows) {
    const tr = node('tr', cls || '');
    tr.append(...cells.map((c, i) => { const td = cellNode(c, i ? 'td' : 'th'); if (!i) td.scope = 'row'; return td; }));
    tbody.append(tr);
  }
  table.append(thead, tbody);
  return table;
}

export const metricHeads = (mode, list = metricList(mode)) => list.map((m) => ({ text: m.label, sub: m.unit }));

// averageOf 결과 → 지표 칸들(평균 + 작은 글자로 편차)
export const averageRow = (avg, mode, list = metricList(mode)) => list.map((m) => {
  const { mean, sd, shaky } = avg.cells[m.key];
  return { text: formatValue(mean), sub: sd === null ? '' : `편차 ${formatValue(sd)}`, dim: shaky };
});
export const countText = (avg) => ({ text: `${avg.n}개`, sub: avg.low ? `낮음 ${avg.low}개 뺌` : avg.weak ? '신뢰도 낮음' : '' });

// ── 여러 선수 비교 ─────────────────────────────────────────
const ALL = 'all', SPLIT = 'split';
const off = new Set();   // 체크를 푼 선수(이 페이지가 열려 있는 동안만)
const typeName = (t) => t || NO_TYPE;

// 고르는 칸을 다시 채우되 고른 값은 지킨다
function fill(select, options) {
  const keep = options.some(([v]) => v === select.value) ? select.value : options[0][0];
  select.replaceChildren(...options.map(([value, text]) => new Option(text, value)));
  select.value = keep;
}

const labelOf = (g) => `${g.name} (${sideText(g.mode, g.hand)})${g.type === null ? '' : ` · ${typeName(g.type)}`}`;

// 지금 고른 대로 묶은 것 → { mode, rows(그 동작의 줄 전부), groups(구종 · 선수까지 거른 묶음) }
function current(pool) {
  const mode = $('groupMode').value, type = $('groupType').value, rows = pool.filter((r) => r.mode === mode);
  const picked = type === ALL || type === SPLIT ? rows : rows.filter((r) => `type:${r.type || ''}` === type);
  const groups = groupRows(picked.filter((r) => !off.has(r.name)), mode, type !== ALL).map((g) => ({ ...g, mode }));
  return { mode, rows, groups: groups.map((g) => ({ ...g, label: labelOf(g) })) };
}

const readPool = (log = loadLog()) => { const links = readPlayers(); return poolRows(loadSets(), log, (name) => rootOf(links, name)); };

export function renderGroups(log) {
  const pool = readPool(log), modes = ['pitch', 'bat'].filter((m) => pool.some((r) => r.mode === m));
  $('groupCard').hidden = !modes.length;
  if (!modes.length) return;
  fill($('groupMode'), modes.map((m) => [m, ROLE_TEXT[m]]));
  const types = typesIn(pool.filter((r) => r.mode === $('groupMode').value)), typed = types.some(Boolean);
  fill($('groupType'), [[ALL, '구종 모두 합쳐서'], ...(typed ? [[SPLIT, '구종마다 나눠서'], ...types.map((t) => [`type:${t}`, t ? `${t}만` : `${NO_TYPE}만`])] : [])]);
  draw(pool);
}

// 한 선수라도 값이 있는 지표만 — 모든 선수가 「–」인 칸(30fps 기록의 회전 속도 · 중계 화면의 보폭 등)은 표에서 뺀다
const filledMetrics = (groups, mode) => metricList(mode).filter((m) => groups.some((g) => g.cells[m.key].mean !== null));

function draw(pool = readPool()) {
  const { mode, rows, groups } = current(pool), list = filledMetrics(groups, mode);
  drawNames([...new Set(rows.map((r) => r.name))].sort((a, b) => a.localeCompare(b, 'ko')));
  const body = groups.map((g) => ({ cells: [g.label, countText(g), fpsText(g.fps), ...averageRow(g, mode, list)] }));
  $('groupTable').replaceChildren(groups.length ? drawTable(['선수', '쓴 개수', '초당 프레임', ...metricHeads(mode, list)], body) : node('p', 'mo-hint', '고른 선수의 기록이 없어요.'));
  const hidden = groups.length ? metricList(mode).length - list.length : 0;
  $('groupNote').textContent = noteOf(groups) + (hidden ? ` 값이 하나도 없는 숫자 ${hidden}개는 표에서 뺐어요.` : '');
  $('groupXlsx').disabled = !groups.length;
}

const fpsText = (span) => (!span ? '–' : Math.round(span[0]) === Math.round(span[1]) ? formatValue(span[0]) : `${formatValue(span[0])}~${formatValue(span[1])}`);

function noteOf(groups) {
  if (groups.length < 2) return '이름을 적은 표나 기록이 두 선수(또는 두 구종) 이상 있으면 나란히 견줄 수 있어요.';
  const slow = groups.some((g) => g.fps && g.fps[0] < MIN_FPS), fast = groups.some((g) => g.fps && g.fps[1] >= MIN_FPS);
  const mixed = slow && fast ? `초당 ${MIN_FPS}프레임보다 느린 영상이 섞여 있어요. 느린 영상은 회전 속도가 낮게 나오니 선수 차이로 보지 마세요. ` : '';
  return `${mixed}찍은 자리 · 각도가 다르면 숫자도 달라져요. 같은 자리에서 찍은 선수끼리 견주세요. 편차는 ${SD_MIN}개부터 보여요.`;
}

function drawNames(names) {
  $('groupNames').replaceChildren(...names.map((name) => {
    const label = node('label', 'mo-check'), box = node('input');
    box.type = 'checkbox'; box.checked = !off.has(name);
    box.addEventListener('change', () => { if (box.checked) off.delete(name); else off.add(name); drawKeepFocus(name); });
    label.append(box, node('span', '', name));
    return label;
  }));
}
// 다시 그리면 누른 체크 칸이 새로 생긴다 → 키보드로 고르던 자리를 되돌린다
function drawKeepFocus(name) {
  draw();
  const label = [...$('groupNames').children].find((l) => l.textContent === name);
  if (label) label.querySelector('input').focus();
}

function saveGroups() {
  const { mode, groups } = current(readPool());
  if (!groups.length) return;
  track('motion_group_xlsx', { mode, groups: groups.length });
  const name = downloadXlsx(`${ROLE_TEXT[mode]}_비교`, [['비교', averageCells(groups, mode, [{ label: '초당 프레임', of: (g) => fpsText(g.fps) }])]]);
  $('groupMsg').textContent = `엑셀로 저장했어요(${name}).`;
}

export function startGroups() {
  $('groupMode').addEventListener('change', () => renderGroups());
  $('groupType').addEventListener('change', () => { track('motion_group'); draw(); });
  $('groupXlsx').addEventListener('click', saveGroups);
}
