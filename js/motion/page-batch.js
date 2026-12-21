// 동작 분석 화면 — 「한꺼번에 분석」: 찾은 순간(page-find.js)을 차례로 재서 표로 만들고, 구종을 적고, 엑셀로 저장한다
//  · 재기는 page-analyze.js measure(「분석 시작」과 같은 계산), 줄 · 평균은 batch.js, 저장은 setbook.js
//  · 표는 다 재면 바로 이 기기에 저장된다 — 이름 · 구종을 고치면 그때그때 저장한다(저장 단추가 따로 없다)
import { track } from './usage.js?v=1';
import { diagNewRun } from './diaglog.js?v=1';
import { estimateFps } from './pose.js?v=48';
import { ANALYSIS_V, oldCalc } from './analyze.js?v=47';
import { metricList, formatValue, entrySequenceText, eventName, QUALITY_TEXT } from './metrics.js?v=28';
import { loadSets, putSet, removeSet, updateSet, updateRow, MAX_SETS } from './setbook.js?v=1';
import { TYPES, NO_TYPE, failText, rowOf, markTwins, counts, shaky, averageOf, typesIn, listCells, averageCells } from './batch.js?v=30';
import { openFolder, reveal } from './folders.js?v=1';
import { downloadXlsx } from './xlsx.js?v=1';
import { setSlow } from './slow.js?v=1';
import { ROLE_TEXT, sideText, $, el, state, node, sec, options, setStatus, setBusy, setRange } from './page.js?v=43';
import { setRegion } from './page-core.js?v=45';
import { analyze, measure, clearResult, markHandPicked, markModePicked, ENGINE_FAIL_TEXT } from './page-analyze.js?v=79';
import { foundMoments } from './page-find.js?v=64';
import { drawTable, metricHeads, averageRow, countText, renderGroups } from './page-group.js?v=34';

// ── 차례로 재기 ─────────────────────────────────────────────
export async function runBatch() {
  const moments = foundMoments();
  if (state.busy || !moments.length || !el.video.videoWidth) return;
  const opt = options(), url = state.url, before = { range: state.range, region: state.region, auto: state.regionAuto };
  const set = newSet(opt, before);
  const book = keeper(set), leaveCands = moments.some((m) => m.sure);
  clearResult();
  diagNewRun({ batch: moments.length, mode: opt.mode, hand: opt.hand, slow: opt.slow, model: opt.model });
  setBusy(true);
  $('batchCard').inert = true;   // 도는 동안 표를 고치면 다음 줄을 저장할 때 덮어쓴다
  let failed = false, stopped = false;
  try {
    const hz = await estimateFps(el.video, state.file && state.file.blob);
    let warm = null;   // 첫 줄이 끝난 때 — 첫 줄은 엔진 예열로 몇 배 걸려 남은 시간 셈에 넣지 않는다
    for (const m of moments) {
      tellProgress(set.rows.length, moments.length, warm);
      const got = await measure(opt, m.range, hz);
      if (!got || state.url !== url) break;   // 멈췄거나, 그사이 다른 영상이 열렸다(저장한 기록 불러오기 · 화면 녹화 끝)
      set.rows.push(rowOf(m, got, leaveCands));
      warm = warm ?? performance.now();
      if (got.result.ok) set.fps = got.result.fps;
      book.save();   // 한 줄마다 저장한다 — 폰이 도중에 창을 닫아도 거기까지 남는다
    }
    stopped = state.stopping;
  } catch (e) {
    console.error('[motion] 한꺼번에 분석 실패', e);
    failed = true;
  } finally {
    if (state.url === url) { setRegion(before.region, before.auto); setRange(before.range); }
    setBusy(false);
    $('batchCard').inert = false;
    $('batchProgress').textContent = '';
  }
  finish({ set: tidy(set), kept: set.rows.length > 0 && book.save(), total: moments.length, failed, stopped });
}
const tidy = (set) => ({ ...set, rows: markTwins(set.rows, set.slow) });

// 재는 동안 표를 저장한다: 처음 한 번은 통째로, 그다음은 줄 · 초당 프레임만 → save() 가 저장했는지
//  · 다른 창에서 지웠으면 다시 만들지 않고 그만 저장한다
function keeper(set) {
  let stored = false, gone = false;
  return {
    save() {
      if (gone) return false;
      const now = tidy(set);
      if (!stored) return (stored = putSet(now));
      gone = !updateSet(set.id, { rows: now.rows, fps: now.fps });
      return !gone;
    },
  };
}

// 빈 표. 선수 이름은 비워 둔다 — 결과 칸의 이름은 앞서 본 다른 선수일 수 있다
//  · 앱이 고른 네모는 순간마다 새로 고르므로 남기지 않는다. auto: false = 사용자가 네모를 지웠다(화면 전체)
function newSet(opt, { region, auto }) {
  const pick = auto ? { region: null, auto: null } : { region, auto };
  return { id: Date.now(), at: new Date().toISOString(), name: '', ...opt, ...pick, fps: null, calc: ANALYSIS_V, video: { sig: state.file.sig, name: state.file.name }, rows: [] };
}

// 남은 시간 = 둘째 줄부터의 평균 × 남은 줄 수(둘째 줄이 끝나야 보인다)
function tellProgress(done, total, warm) {
  const left = done >= 2 ? ((performance.now() - warm) / (done - 1)) * (total - done) / 1000 : 0;
  const time = done < 2 ? '' : left < 90 ? ` · 약 ${Math.round(left)}초 남음` : ` · 약 ${Math.round(left / 60)}분 남음`;
  $('batchProgress').textContent = `${total}곳 중 ${done + 1}번째를 분석하는 중${time}`;
}

// 「한꺼번에 분석한 표」 칸의 안내 줄
function say(text, bad = false) {
  $('batchMsg').textContent = text;
  $('batchMsg').classList.toggle('bad', bad);
}

function finish({ set, kept, total, failed, stopped }) {
  const n = set.rows.length;
  if (!n) { setStatus(failed ? ENGINE_FAIL_TEXT : '분석을 중단했어요.', failed); return; }
  if (!kept) { removeSet(set.id); unsaved.unshift(set); }   // 앞의 몇 줄만 저장된 표가 따로 남지 않게
  track('motion_batch', { mode: set.mode, rows: n, ok: set.rows.filter(counts).length, stopped });
  openSet(set.id);
  renderGroups();
  const part = n < total ? ` ${total}곳 중 ${n}곳까지만 했어요${failed ? '(중간에 분석 엔진이 멈췄어요)' : ''}.` : '';
  const warn = kept ? '' : ' 이 표는 저장하지 못했어요(저장 공간이 모자라거나 다른 창에서 지웠어요). 닫기 전에 엑셀로 저장해 주세요.';
  const text = `${n}곳을 분석해 표로 만들었어요(「기록」의 「한꺼번에 분석한 표」).${part}${warn}`;
  setStatus(text, !kept || failed);
  say(text, !kept || failed);   // 표는 「기록」 칸에 있어 상태 줄이 안 보인다
  openFolder('foldBatch');
  if (kept) reveal($('logCard')); else reveal($('batchMsg'), { behavior: 'smooth', block: 'center' });   // 저장 못 했다는 알림은 표 아래에 있다
}

// ── 표 ─────────────────────────────────────────────────────
let openId = null;   // 지금 보는 표
let unsaved = [];    // 저장 공간이 모자라 못 넣은 표들(이 페이지가 열려 있는 동안만 보인다)

const allSets = () => unsaved.concat(loadSets());
const openedSet = () => allSets().find((s) => s.id === openId) || null;

// 지금 표를 고친다(이름 · 줄의 구종 · 빼기). 저장하지 못하면 알린다
function change(write, writeUnsaved) {
  if (unsaved.some((s) => s.id === openId)) { unsaved = unsaved.map((s) => (s.id === openId ? writeUnsaved(s) : s)); return; }
  if (write()) return;
  const gone = !loadSets().some((s) => s.id === openId);
  if (gone) renderSet();
  say(gone ? '이 표는 지워졌어요(다른 창에서 지웠거나 표가 50개를 넘었어요).' : '바꾼 것을 저장하지 못했어요. 브라우저 저장 공간을 확인해 주세요.');
}
const changeSet = (patch) => change(() => updateSet(openId, patch), (s) => ({ ...s, ...patch }));
const changeRow = (k, patch) => change(() => updateRow(openId, k, patch), (s) => ({ ...s, rows: s.rows.map((r, i) => (i === k ? { ...r, ...patch } : r)) }));

const whenText = (s) => new Date(s.at).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const setLabel = (s) => `${s.name || '이름 없음'} · ${sideText(s.mode, s.hand)} · ${whenText(s)} · ${s.rows.length}개`;

export function openSet(id) {
  openId = id;
  say('');
  renderSet();
}

export function renderSet() {
  say('');
  const sets = allSets(), set = sets.find((s) => s.id === openId) || sets[0] || null;
  $('batchCard').hidden = !set;
  if (!set) return;
  openId = set.id;
  $('batchPick').replaceChildren(...sets.map((s) => new Option(setLabel(s), String(s.id))));
  $('batchPick').value = String(set.id);
  $('batchName').value = set.name;
  drawSet(set);
}

// 표 본문: 줄마다 시각(누르면 영상으로) · 구종 · 신뢰도 · 지표, 맨 위에 전체 평균과 구종별 평균
function drawSet(set) {
  const header = [eventName(set.mode), '구종', '신뢰도', ...metricHeads(set.mode), '회전 순서', '평균에'];
  $('batchTable').replaceChildren(drawTable(header, [...averageLines(set), ...set.rows.map((r, k) => rowLine(set, r, k))]));
  $('batchNote').textContent = noteOf(set);
}

// 전체 평균 + (구종을 적었으면) 구종마다 평균 [{ label, ...averageOf }]
function averagesOf(set) {
  const rows = set.rows.filter(counts), types = typesIn(rows);
  if (!rows.length) return [];
  const byType = types.some(Boolean) ? types.map((t) => ({ label: t || NO_TYPE, ...averageOf(rows.filter((r) => (r.type || '') === t), set.mode) })) : [];
  return [{ label: '전체 평균', ...averageOf(rows, set.mode) }, ...byType];
}
function averageLines(set) {
  return averagesOf(set).map((a) => {
    const count = countText(a), sub = count.sub ? `${count.text} · ${count.sub}` : count.text;
    return { cls: 'avg', cells: [{ text: a.label, sub }, '', '', ...averageRow(a, set.mode), '', ''] };
  });
}

function rowLine(set, r, k) {
  const start = [timeButton(set, r, k), r.fail ? '' : typeSelect(r, k)], metrics = metricList(set.mode);
  if (r.fail) return { cls: 'out', cells: [...start, { text: failText(r), span: metrics.length + 3 }] };
  return { cls: r.skip ? 'out' : '', cells: [...start, { text: QUALITY_TEXT[r.quality].replace('신뢰도 ', ''), dim: r.quality === 'low' },
    ...metrics.map((m) => ({ text: formatValue(r.metrics[m.key]), dim: shaky(r, m.key) })),
    { text: entrySequenceText({ ...r, fps: set.fps }), dim: r.quality === 'low' }, skipButton(r, k)] };
}

// label = 화면 낭독기가 읽을 말(보이는 글자를 담는다)
function button(text, label, onClick) {
  const b = node('button', 'mo-btn', text);
  b.type = 'button'; b.setAttribute('aria-label', label);
  b.addEventListener('click', onClick);
  return b;
}
function timeButton(set, r, k) {
  const text = `${k + 1}. ${sec(r.at ?? r.foundAt)}${r.sure === false ? ' 후보' : ''}`;
  return button(text, `${text} 자세히 보기`, () => showRow(openedSet() || set, r));
}
const skipButton = (r, k) => button(r.skip ? '넣기' : '빼기', `${k + 1}번을 평균에${r.skip ? ' 넣기' : '서 빼기'}`, () => { changeRow(k, { skip: !r.skip }); redraw(k, '빼기'); });

function typeSelect(r, k) {
  const s = node('select');
  s.setAttribute('aria-label', `${k + 1}번 구종`);
  s.append(new Option('–', ''), ...TYPES.map((t) => new Option(t, t)));
  s.value = r.type || '';
  s.addEventListener('change', () => { changeRow(k, { type: s.value }); redraw(k, '구종'); });
  return s;
}

// 줄을 고친 뒤 다시 그리고, 손대던 칸으로 초점을 되돌린다(키보드로 이어서 적게) · 보던 자리도 그대로
function redraw(k, what) {
  const box = $('batchTable'), { scrollLeft, scrollTop } = box, set = openedSet();
  if (!set) { renderSet(); return; }   // 다른 탭에서 지운 표
  drawSet(set);
  const tr = box.querySelectorAll('tbody tr:not(.avg)')[k];
  (what === '구종' ? tr.querySelector('select') : tr.querySelector('td:last-child .mo-btn')).focus({ preventScroll: true });
  box.scrollTo(scrollLeft, scrollTop);
  renderGroups();
}

function noteOf(set) {
  const off = set.rows.filter((r) => r.fail).length, cands = set.rows.some((r) => r.sure === false && r.skip), live = set.rows.filter(counts), low = live.filter((r) => r.quality === 'low').length;
  const dim = live.some((r) => metricList(set.mode).some((m) => shaky(r, m.key)));
  const old = oldCalc(set) ? '계산 방식이 바뀌기 전 표라 「여러 선수 비교」에는 넣지 않아요. 같은 영상으로 다시 분석해 주세요. ' : '';
  const lowText = `${dim ? '흐린 숫자는 믿기 어려운 숫자예요. ' : ''}${low ? `신뢰도 낮음 ${low}개는 믿을 줄이 있으면 평균에서 빼요. ` : ''}`;
  const candText = cands ? '「후보」 줄은 처음부터 빼 두었어요(다시 보기 화면일 때가 많아요). 진짜 투구 · 스윙이면 「빼기」를 풀어 주세요. ' : '';
  return `${old}${candText}${lowText}${off ? `숫자가 없는 ${off}줄은 평균에 넣지 않아요. ` : ''}편차는 공마다 달라지는 정도예요(작을수록 일정해요). 시각을 누르면 영상과 함께 자세히 봐요. 표를 옆으로 밀면 나머지 칸이 보여요.`;
}

// 줄 하나를 「분석 시작」처럼 자세히 본다 — 표를 만들 때와 같은 설정 · 네모 · 구간으로 다시 재서 같은 숫자가 나온다
function showRow(set, r) {
  if (state.busy) return;
  if (!state.file || state.file.sig !== set.video.sig) { say(`이 표를 만든 영상(${set.video.name})을 「분석」에서 먼저 열어 주세요.`); return; }
  say('');
  const f = el.setup.elements;
  f.mode.value = set.mode; f.hand.value = set.hand; f.model.value = set.model; setSlow(f.slow, set.slow);
  markHandPicked(); markModePicked();   // 표와 같은 손 · 투수/타자로 잰다(자동으로 바꾸면 표 숫자와 달라진다)
  el.player.value = set.name;
  setRegion(set.region, set.auto);
  setRange(r.range);
  reveal(el.stageCard);
  analyze();
}

function removeOpened() {
  const set = openedSet();
  if (!set || !window.confirm(`「${setLabel(set)}」 표를 지울까요? 되돌릴 수 없어요.`)) return;
  if (unsaved.includes(set)) unsaved = unsaved.filter((s) => s !== set);
  else removeSet(set.id);
  openSet(null);
  renderGroups();
}

function saveSet() {
  const set = openedSet();
  if (!set) return;
  track('motion_batch_xlsx', { mode: set.mode, rows: set.rows.length });
  const averages = averagesOf(set), sheets = [['목록', listCells(set)], ...(averages.length ? [['평균', averageCells(averages, set.mode, [], '구분')]] : [])];
  say(`엑셀로 저장했어요(${downloadXlsx(set.name || ROLE_TEXT[set.mode], sheets)}).`);
}

// 표는 다시 그리지 않는다 — 이름을 적고 바로 표의 버튼을 누르면 그 누름이 사라진다
function rename() {
  changeSet({ name: $('batchName').value.trim() });
  const set = openedSet();
  if (!set) { renderSet(); return; }
  $('batchPick').selectedOptions[0].textContent = setLabel(set);
  renderGroups();
}

export function startBatch() {
  $('btnBatch').addEventListener('click', runBatch);
  const showButton = () => { $('btnBatch').hidden = !foundMoments().length; };
  new MutationObserver(showButton).observe(el.momentList, { childList: true, subtree: true });
  showButton();
  $('batchPick').addEventListener('change', () => openSet(Number($('batchPick').value)));
  $('batchName').addEventListener('change', rename);
  $('batchXlsx').addEventListener('click', saveSet);
  $('batchDelete').addEventListener('click', removeOpened);
  $('batchKeep').textContent = `표는 이 기기에만 저장해요(최근 ${MAX_SETS}개 · 영상은 넣지 않아요).`;
  renderSet();
}
