// 동작 분석 화면 — 「훈련 방향 받기」(AI 훈련 코치 · 베타): 버튼 · 동의 창 · 결과 카드 · 과정 보기 · 그림 저장 · 검증 모드
//  · 계산은 coach.js(4단계), AI 는 coach-llm.js(기기 안 web-llm), 스냅숏은 page-export.js currentExport 를 그대로 쓴다
//  · 공개 범위: 일반 모드는 지도자가 승인(coach_approved)한 카드가 있을 때만 버튼을 보인다. 주소에 ?mode=verify 면 초안까지 쓰고 「검증용 초안」을 붙인다
//  · 카드마다 「근거 자세히」, 결과 화면에 「이 앱이 참고한 연구」 — 글은 전부 assets/motion/evidence.json(evidence.js)
//  · 결과는 sl_motion_coach, 처방(0단계가 다음에 확인할 카드 · 숫자)은 sl_motion_plan, 검증 기록은 sl_motion_verify(localStorage)에만 둔다.
//    기록 동기화(sl_motion_log)에 넣지 않아 서버로 가지 않는다
import { summarize } from './metrics.js?v=8';
import { runCoach, prepareCoach, lastPlan, planRecord, mergePlans, planCheckSummary, usableCards, evidenceText, unitText, noPrevReason, SEQUENCE_KEY } from './coach.js?v=10';
import { MODEL, gpuReady, modelCached, loadModel, ask } from './coach-llm.js?v=1';
import { currentExport, UNSAVED_ID } from './page-export.js?v=19';
import { readPlayers, writePlayers, namesOf, linkNames, unlinkName, splitByWord, migrateOldLinks } from './players.js?v=1';
import { renderTrend } from './page-records.js?v=30';
import { loadEvidence, evidenceDetails, mountReferences } from './evidence.js?v=2';
import { loadLog } from './store.js?v=4';
import { framingGap } from './framing.js?v=4';
import { ANALYSIS_V, oldCalc } from './analyze.js?v=14';
import { state, el, node } from './page.js?v=14';

const RESULT_KEY = 'sl_motion_coach', VERIFY_KEY = 'sl_motion_verify', PLAN_KEY = 'sl_motion_plan', KEEP = 100, OTHERS_MAX = 5;
const TYPE = { bat: 'batting', pitch: 'pitching' };
const VERDICTS = [['right', '맞음'], ['fix', '고칠 필요'], ['wrong', '틀림']];
const ANSWERS = [['pay', '낸다'], ['no', '안 낸다'], ['unsure', '모르겠다']];
const PASS = { n: 15, yes: 3 };
export const verifyMode = () => new URLSearchParams(location.search).get('mode') === 'verify';
const $ = (id) => document.getElementById(id);
let evidence = null; // 불러온 evidence.json (render · savePng · 검증 기록이 쓴다)
const withEvidence = async () => (evidence = await loadEvidence());
const box = $('coachBox'), btn = $('btnCoach'), msg = $('coachMsg'), bar = $('coachProgress'), out = $('coachResult'), dialog = $('coachConsent');

// ── 저장소 (읽기 실패 · 꽉 참은 조용히 넘긴다 — 결과 화면은 그대로 보인다)
const read = (key, empty) => { try { return JSON.parse(localStorage.getItem(key)) || empty; } catch (e) { return empty; } };
const write = (key, v) => { try { localStorage.setItem(key, JSON.stringify(v)); return true; } catch (e) { console.warn('[motion] 코치 결과를 저장하지 못했어요', e); return false; } };
// 지금 분석을 가리키는 열쇠: 종류 · 숫자 · 초당 프레임이 같으면 같은 분석(저장 · 불러오기 뒤에도 그대로)
const sigOf = (r) => `${r.mode}|${Object.values(summarize(r)).join(',')}|${Math.round(r.fps)}`;
function keepResult(sig, saved) {
  const all = read(RESULT_KEY, {});
  all[sig] = saved;
  const keys = Object.keys(all).sort((a, b) => (all[a].at < all[b].at ? 1 : -1));
  for (const k of keys.slice(KEEP)) delete all[k];
  write(RESULT_KEY, all);
}

// ── 처방 (sl_motion_plan)
// 지난 처방: 이 선수의 저장 기록(같은 이름 + 묶은 이름, all = 스냅숏의 기록들)에서 받은 처방 — 익명 ID 가 아니라 기록 번호로 찾는다
//  · 계산 규칙이 바뀌기 전에 남긴 처방은 쓰지 않는다 — 처방 숫자(기준값)가 예전 규칙으로 잰 값이라 지금 숫자와 견줄 수 없다
function findPlan(cur, all) {
  const sessionIds = all.map((s) => s.session_id), plans = read(PLAN_KEY, []).filter((p) => !oldCalc(p));
  return lastPlan(plans, { sessionIds, motionType: cur.motion_type, sessionId: cur.session_id, before: cur.recorded_at });
}

// 이번 처방을 남긴다 → 남기지 않은 이유(「과정 보기」 0단계에 붙인다) | null
//  · 저장한 기록만 남긴다: 저장 전 기록은 session_id 가 늘 UNSAVED_ID 라 서로 덮어쓰고, 나중에 저장하면 그 기록이 자기 처방과 견줘진다
function keepPlan(res, snapshot) {
  const rec = planRecord({ res, snapshot });
  if (!rec) return null;
  if (rec.session_id === UNSAVED_ID) return '이 기록은 아직 저장하지 않아 이번 훈련 카드를 남기지 않았어요. 기록을 저장한 뒤 다시 누르면 다음 확인에 쓰여요.';
  write(PLAN_KEY, mergePlans(read(PLAN_KEY, []), { ...rec, calc: ANALYSIS_V }));
  return null;
}


// ── 카드 파일(assets/motion/drills_*.json) — 판단 기준은 이 파일에 있다
const cardFiles = {};
function cardsFor(mode) {
  cardFiles[mode] ||= fetch(`assets/motion/drills_${TYPE[mode]}.json?v=3`).then((r) => r.json()).then((j) => j.cards || []).catch((e) => { console.warn('[motion] 훈련 카드를 읽지 못했어요', e); delete cardFiles[mode]; return []; });
  return cardFiles[mode];
}

// 결과 화면이 새로 그려질 때마다(숫자 칸이 바뀔 때) 버튼을 보일지 정하고, 이 분석의 지난 코치 결과가 있으면 다시 보여 준다
export async function refreshCoach() {
  const r = state.result;
  out.replaceChildren(); msg.textContent = ''; bar.hidden = true;
  if (!r) { box.hidden = true; return; }
  const cards = usableCards(await cardsFor(r.mode), verifyMode());
  await withEvidence();
  if (state.result !== r) return;
  box.hidden = !cards.length;
  btn.disabled = false;
  const saved = read(RESULT_KEY, {})[sigOf(r)];
  if (saved && !box.hidden) render(saved);
}

// 처음 쓸 때 묻는다 → 'ai' | 'rules' | null(닫음)
function askConsent() {
  $('coachConsentText').textContent = `AI 파일(약 ${MODEL.mb}MB)을 한 번 내려받습니다. 와이파이에서 받는 걸 권합니다. 영상과 숫자는 폰 밖으로 나가지 않습니다.`;
  return new Promise((resolve) => {
    dialog.addEventListener('close', () => resolve(dialog.returnValue || null), { once: true });
    dialog.returnValue = '';
    dialog.showModal();
  });
}

// AI 를 쓸 수 있으면 llm 함수, 아니면 { llm: null, note }
async function prepareAi() {
  if (!(await gpuReady())) return { llm: null, note: '이 기기 · 브라우저는 AI 실행(WebGPU · 16비트 연산)을 지원하지 않아 AI 없이 받았어요.' };
  if (!(await modelCached())) {
    const pick = await askConsent();
    if (pick === null) return null;
    if (pick === 'rules') return { llm: null, note: '「AI 없이 받기」를 골라 규칙으로 받았어요.' };
  }
  bar.hidden = false; bar.value = 0;
  const engine = await loadModel((p) => { bar.value = p; msg.textContent = `AI 파일 준비 중 ${Math.round(p * 100)}% (처음 한 번만 받아요)`; });
  bar.hidden = true;
  return engine ? { llm: ask, note: null } : { llm: null, note: 'AI 를 불러오지 못해(메모리 부족 등) AI 없이 받았어요.' };
}

// ── 같은 선수 (players.js) — 저장 이름이 달라도 한 번 묶으면 이 기기에서 계속 같은 선수로 본다. 저장한 이름은 바꾸지 않는다
// 지금 이름 → { names: 묶음의 이름 전부, linked: 묶은 다른 이름들, others: 「같은 선수로 묶기」 버튼에 보일 이름들 }
//  · others: 같은 낱말(예: 오승환)이 든 이름 먼저. 지난 기록이 이미 있으면 같은 낱말이 든 이름만 권한다
function playersFor(name, mode, hasPrev) {
  const names = namesOf(readPlayers(), name), linked = names.filter((n) => n !== name);
  if (!name) return { names, linked, others: [] };
  const savedNames = [...new Set(loadLog().filter((e) => e.mode === mode).map((e) => (e.name || '').trim()))];
  const { shared, rest } = splitByWord(name, savedNames.filter((n) => n && !names.includes(n)));
  return { names, linked, others: (hasPrev ? shared : [...shared, ...rest]).slice(0, OTHERS_MAX) };
}

// 묶기 · 풀기를 저장하고 코치와 내 기록 추이를 다시 그린다
function relink(next) {
  if (btn.disabled) return;
  if (!writePlayers(next)) { msg.textContent = '같은 선수 묶음을 저장하지 못했어요. 브라우저 저장 공간을 확인해 주세요.'; return; }
  renderTrend(loadLog());
  runCoachNow();
}
// name = 결과 카드를 만든 이름(이름 칸은 그 뒤에 바뀌었을 수 있다)
const linkTo = (name, other) => relink(linkNames(readPlayers(), name, other));
const unlinkMe = (name) => relink(unlinkName(readPlayers(), name));

// 지금 분석과 찍은 거리 · 자리가 다른 저장 기록들의 id(문자열) — 촬영 점검과 같은 기준(framing.js framingGap)
const otherCameraIds = (framing) => new Set(loadLog().filter((e) => framingGap(framing, e.framing)).map((e) => String(e.id)));

export async function runCoachNow() {
  const r = state.result;
  if (!r || btn.disabled) return;   // 결과가 없거나 이미 도는 중(묶기 버튼 두 번 누름 등)
  btn.disabled = true; msg.textContent = '숫자를 모으는 중…';
  try {
    const verify = verifyMode(), got = await currentExport(new Date()), cards = usableCards(await cardsFor(r.mode), verify);
    const all = got.data.sessions, at = all.findIndex((s) => s.session_id === got.currentId);
    const mine = (at < 0 ? all : all.slice(0, at + 1)).filter((s) => s.motion_type === TYPE[r.mode]);
    // 계산 규칙이 바뀌기 전 숫자(다시 계산 못 한 기록)는 지난 기록으로 견주지 않는다 — 지금 기록은 남긴다
    const oldIds = new Set(loadLog().filter(oldCalc).map((e) => String(e.id)));
    // 찍은 거리 · 자리가 다른 기록도 견주지 않는다 — 촬영 차이를 폼 변화로 읽는다(옆 리플레이 보폭 164% vs 중견수 화면 95% → 「보폭 되찾기」 처방, 2026-12-03)
    const camIds = otherCameraIds(state.framing);
    const isOld = (s) => oldIds.has(s.session_id), isCam = (s) => !isOld(s) && camIds.has(s.session_id);
    const sessions = mine.filter((s) => s.session_id === got.currentId || (!isOld(s) && !isCam(s)));
    const prevs = mine.filter((s) => s.session_id !== got.currentId);
    const skippedOld = prevs.filter(isOld).length, skippedCam = prevs.filter(isCam).length;
    const snapshot = { player: { id: got.playerId }, sessions };
    const name = el.player.value.trim(), players = playersFor(name, r.mode, sessions.length > 1);
    const cur = sessions[sessions.length - 1], plan = findPlan(cur, all);
    // AI 가 필요한지 먼저 본다 — 다시 찍어야 하거나 맞는 카드가 없으면 모델을 받지 않는다
    const needAi = prepareCoach({ snapshot, cards, plan }).candidates.length > 0;
    let ai = { llm: null, note: null };
    if (needAi) { ai = await prepareAi(); if (!ai) { msg.textContent = ''; btn.disabled = false; return; } }
    msg.textContent = ai.llm ? 'AI 가 훈련 카드를 고르는 중…(최대 90초)' : '훈련 카드를 고르는 중…';
    const res = await runCoach({ snapshot, cards, llm: ai.llm, plan });
    if (ai.note) { const s3 = res.steps.find((s) => s.n === 3); if (s3) s3.lines.unshift(ai.note); }
    const unkept = keepPlan(res, snapshot);
    if (unkept) res.steps.find((s) => s.n === 0).lines.push(unkept);
    // 지난 기록이 없으면 왜 없는지(이름 칸 비었음 · 첫 기록을 열었음 · 이름이 다름)를 결과 카드와 2단계에 적는다
    const { linked, others } = players;
    const linkedNote = linked.length ? `${linked.map((n) => `「${n}」`).join(', ')} 이름도 같은 선수로 묶여 있어요(저장한 이름은 그대로예요).` : null;
    const oldNote = `계산 방식이 바뀌기 전에 저장한 기록 ${skippedOld}개는 숫자를 다시 계산할 데이터가 없어 견주지 않았어요.`;
    const camNote = skippedCam ? `찍은 거리 · 자리가 다른 지난 기록 ${skippedCam}개는 견주지 않았어요 — 촬영 차이를 폼 변화로 잘못 읽을 수 있어요. 같은 자리 · 같은 방향에서 찍은 기록끼리 견줘요.` : null;
    const why = sessions.length > 1 ? linkedNote : skippedOld ? oldNote : camNote ? null : noPrevReason({ name, motion: r.mode === 'bat' ? '타격' : '투구', others,
      later: at < 0 ? 0 : all.slice(at + 1).filter((s) => s.motion_type === TYPE[r.mode]).length });
    const note = [why, camNote].filter(Boolean).join(' ') || null;
    if (note) { const s2 = res.steps.find((s) => s.n === 2); if (s2) s2.lines.splice(1, 0, note); }
    const saved = {
      at: new Date().toISOString(), verify, snapshot, status: res.status, source: res.source, summary: res.summary, steps: res.steps,
      name, note, alias: linked, others,   // name = 이 결과를 만든 이름, alias = 같은 선수로 묶인 다른 이름들, others = 묶기 버튼에 보일 이름들
      plan_check: planCheckSummary(res.plan_check),
      picked: res.picked.map((p) => ({ card: p.card, reason: p.reason, numbers: p.numbers_used.map((k) => numberOf(cur, res.findings, k)) })),
    };
    keepResult(sigOf(r), saved);
    await withEvidence();
    msg.textContent = '';
    render(saved);
  } catch (e) {
    console.warn('[motion] 훈련 방향을 만들지 못했어요', e);
    msg.textContent = '훈련 방향을 만들지 못했어요. 다시 눌러 주세요.';
  }
  btn.disabled = false;
}

// 근거 숫자 한 줄에 쓸 값: 이번 값 · 단위 · 지난 값 (카드는 지난 기록과만 견줘서 고른다 — 참고 범위는 쓰지 않는다)
function numberOf(cur, findings, key) {
  // 회전 순서: 어긋났으면 그 차례, 이어가는 카드인데 이번엔 어긋나지 않았으면 그렇다고
  if (key === SEQUENCE_KEY) { const f = findings.find((x) => x.key === key); return { key, label: '회전 순서', text: f ? f.value : '이번엔 골반부터 차례대로' }; }
  const m = cur.metrics.find((x) => x.key === key) || { label: key }, f = findings.find((x) => x.key === key && x.last !== undefined);
  return { key, label: m.label, text: `${m.value}${unitText(m.unit)}${m.uncertainty ? ` ± ${m.uncertainty}` : ''}${f ? ` · 지난 기록 ${f.last}` : ''}` };
}

// ── 결과 카드
function button(label, onClick) {
  const b = node('button', 'mo-btn', label);
  b.type = 'button'; b.addEventListener('click', onClick);
  return b;
}
const actionRow = (buttons) => { const row = node('div', 'mo-actions'); row.append(...buttons); return row; };

function render(saved) {
  const card = node('article', 'mo-coach-card'), when = new Date(saved.at).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  if (saved.verify) card.append(node('p', 'mo-coach-draft', '검증용 초안 — 지도자 확인 전이에요'));
  for (const line of saved.plan_check || []) card.append(node('p', 'mo-drill-note', line.text));   // 0단계 판정 (이 칸이 생기기 전 결과에는 없다)
  card.append(node('p', 'mo-coach-summary', saved.summary));
  if (saved.note) card.append(node('p', 'mo-drill-note', saved.note));
  const owner = saved.name ?? el.player.value.trim();   // 이름 칸이 생기기 전 결과에는 name 이 없다
  if (owner && saved.alias && saved.alias.length) card.append(actionRow([button('이 이름 묶음 풀기', () => unlinkMe(owner))]));
  // 같은 선수인데 이름이 다른 기록: 눌러 묶으면 이 기기에서 계속 같은 선수로 본다(지금 이름보다 앞서 저장한 기록과 견줘진다)
  if (owner && saved.others && saved.others.length) {
    card.append(node('p', 'mo-hint', '같은 선수라면 이름을 눌러 묶어 주세요. 한 번 묶으면 이 기기에서 계속 같은 선수로 봐요(코치 · 내 기록 추이 · 숫자 내보내기). 저장한 이름은 바뀌지 않아요.'),
      actionRow(saved.others.map((n) => button(`같은 선수로 묶기: 「${n}」`, () => linkTo(owner, n)))));
  }
  for (const p of saved.picked) {
    const sec = node('section', 'mo-drill'), ol = node('ol');
    ol.append(...p.card.how.map((t) => node('li', '', t)));
    sec.append(node('h4', '', p.card.title), node('p', 'mo-drill-why', p.reason), ol, node('p', 'mo-drill-note', `주의 · ${p.card.caution}`),
      node('p', 'mo-drill-note', `근거 · ${evidenceText(p.card)}`), evidenceDetails(p.card, evidence || { papers: [] }));
    if (saved.verify) sec.append(verdictRow(p.card.id));
    card.append(sec);
  }
  const nums = saved.picked.flatMap((p) => p.numbers).filter((n, i, a) => a.findIndex((x) => x.key === n.key) === i);
  if (nums.length) { const ul = node('ul', 'mo-coach-nums'); ul.append(...nums.map((n) => node('li', '', `${n.label} ${n.text}`))); card.append(node('h4', 'mo-coach-sub', '근거 숫자'), ul); }
  card.append(node('p', 'mo-coach-foot', '훈련은 지도자와 상의하세요.'),
    node('p', 'mo-hint', `${saved.source === 'ai' ? '기기 안 AI 가 카드 중에서 골랐어요' : saved.source === 'rules' ? 'AI 없이 규칙으로 골랐어요' : '훈련 카드를 고르기 전에 멈췄어요'} · ${when}`));
  const how = node('details', 'mo-guide mo-coach-steps'), sum = node('summary', '', '과정 보기');
  how.append(sum, ...saved.steps.map((s) => { const d = node('div', 'mo-coach-step'); const ul = node('ul'); ul.append(...s.lines.map((t) => node('li', '', t))); d.append(node('b', '', `${s.n}. ${s.title}`), ul); return d; }));
  const acts = node('div', 'mo-actions'), png = node('button', 'mo-btn', '그림으로 저장');
  png.type = 'button'; png.addEventListener('click', () => savePng(saved));
  acts.append(png);
  out.replaceChildren(card, how, acts);
  if (saved.verify) out.append(verifyPanel(saved));
}

// ── 검증 모드: 지도자 확인 · 선수 응답 · 검증 기록
const draft = { checks: {}, answer: null };
function verdictRow(cardId) {
  const row = node('div', 'mo-verdict'), memo = node('input', 'mo-input');
  memo.type = 'text'; memo.maxLength = 80; memo.placeholder = '한 줄 메모 (선택)'; memo.setAttribute('aria-label', '지도자 메모');
  memo.addEventListener('input', () => { (draft.checks[cardId] ||= {}).memo = memo.value.trim(); });
  row.append(node('span', 'mo-verdict-label', '지도자 확인'));
  for (const [v, label] of VERDICTS) {
    const b = node('button', 'mo-btn', label);
    b.type = 'button'; b.setAttribute('aria-pressed', 'false');
    b.addEventListener('click', () => { (draft.checks[cardId] ||= {}).verdict = v; for (const x of row.querySelectorAll('button')) x.setAttribute('aria-pressed', String(x === b)); });
    row.append(b);
  }
  row.append(memo);
  return row;
}

export const tally = (records) => { const answered = records.filter((r) => r.answer); return { n: answered.length, yes: answered.filter((r) => r.answer === 'pay').length }; };
const tallyText = () => { const t = tally(read(VERIFY_KEY, [])); return `응답 ${t.n}명 중 '낸다' ${t.yes}명 (통과 기준: ${PASS.n}명 중 ${PASS.yes}명)`; };

function verifyPanel(saved) {
  draft.checks = {}; draft.answer = null;
  const panel = node('div', 'mo-verify'), row = node('div', 'mo-verdict'), count = node('p', 'mo-hint', tallyText()), done = node('p', 'mo-status');
  panel.append(node('h4', 'mo-coach-sub', '선수 응답'), node('p', '', '이 결과를 받으려고 한 달 3만 원을 내시겠어요?'), row);
  for (const [v, label] of ANSWERS) {
    const b = node('button', 'mo-btn', label);
    b.type = 'button'; b.setAttribute('aria-pressed', 'false');
    b.addEventListener('click', () => { draft.answer = v; for (const x of row.querySelectorAll('button')) x.setAttribute('aria-pressed', String(x === b)); });
    row.append(b);
  }
  const acts = node('div', 'mo-actions'), keep = node('button', 'mo-btn primary', '이 검증 기록 저장'), dl = node('button', 'mo-btn', '검증 기록 내보내기');
  keep.type = dl.type = 'button';
  keep.addEventListener('click', () => {
    const list = read(VERIFY_KEY, []), last = saved.snapshot.sessions[saved.snapshot.sessions.length - 1];
    list.push({ at: new Date().toISOString(), player_id: saved.snapshot.player.id, session_id: last.session_id, snapshot: saved.snapshot,
      evidence_version: evidence ? evidence.version : null,
      coach: { status: saved.status, source: saved.source, summary: saved.summary, plan_check: saved.plan_check || [], picked: saved.picked.map((p) => ({ card_id: p.card.id, evidence_level: (p.card.evidence && p.card.evidence.level) || null, reason: p.reason, numbers: p.numbers.map((n) => n.key) })), steps: saved.steps },
      checks: saved.picked.map((p) => ({ card_id: p.card.id, verdict: (draft.checks[p.card.id] || {}).verdict || null, memo: (draft.checks[p.card.id] || {}).memo || '' })),
      answer: draft.answer });
    done.textContent = write(VERIFY_KEY, list) ? `저장했어요(이 기기 검증 기록 ${list.length}개).` : '저장하지 못했어요. 브라우저 저장 공간을 확인해 주세요.';
    count.textContent = tallyText();
    keep.disabled = true;
  });
  dl.addEventListener('click', exportVerify);
  acts.append(keep, dl);
  panel.append(acts, count, done);
  return panel;
}

function download(blob, name) {
  const a = document.createElement('a'), url = URL.createObjectURL(blob);
  a.href = url; a.download = name; a.click();
  URL.revokeObjectURL(url);
}
const ymd = (d) => `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;

// 검증 기록 전부(스냅숏 · 코치 결과 · 지도자 확인 · 선수 응답)를 파일 하나로. 선수 이름은 처음부터 없다(익명 ID 만)
function exportVerify() {
  const list = read(VERIFY_KEY, []), now = new Date();
  download(new Blob([JSON.stringify({ schema_version: '1.2', evidence_version: evidence ? evidence.version : null, exported_at: now.toISOString(), app: 'SprayLab Motion · AI 훈련 코치', pass_rule: PASS, tally: tally(list), records: list }, null, 2)], { type: 'application/json' }), `spraylab-verify_${ymd(now)}.json`);
}

// ── 결과 카드 그림(PNG) — 기기 안 캔버스로 만들고 바로 내려받는다(올리지 않는다)
function savePng(saved) {
  const W = 1080, P = 64, c = document.createElement('canvas'), g = c.getContext('2d'), F = (w, s) => `${w} ${s}px -apple-system, 'Apple SD Gothic Neo', 'Noto Sans KR', 'Malgun Gothic', sans-serif`;
  const blocks = [];
  const add = (text, size, color, weight = 400, gap = 10) => blocks.push({ text, size, color, weight, gap });
  add('SPRAYLAB MOTION · 훈련 방향', 26, '#4b8cf5', 700, 18);
  if (saved.verify) add('검증용 초안 — 지도자 확인 전', 26, '#f59e0b', 700, 14);
  for (const line of saved.plan_check || []) add(line.text, 24, '#C3C9D4', 400, 12);
  add(saved.summary, 38, '#F5F7FA', 700, 28);
  for (const p of saved.picked) {
    add(p.card.title, 34, '#F5F7FA', 700, 10);
    add(p.reason, 28, '#C3C9D4', 400, 12);
    p.card.how.forEach((t, i) => add(`${i + 1}. ${t}`, 26, '#C3C9D4', 400, 8));
    add(`주의 · ${p.card.caution}`, 24, '#8C94A3', 400, 8);
    const names = (p.card.evidence.refs || []).slice(0, 3).map((id) => ((evidence && evidence.papers) || []).find((x) => x.id === id)).filter(Boolean).map((x) => x.short.replace(/\s*\(.*\)\s*$/, ''));
    add(`근거 · ${evidenceText(p.card)}`, 24, '#8C94A3', 400, names.length ? 8 : 26);
    if (names.length) add(`연구 · ${names.join(' · ')}`, 24, '#8C94A3', 400, 26);
  }
  const nums = saved.picked.flatMap((p) => p.numbers).filter((n, i, a) => a.findIndex((x) => x.key === n.key) === i);
  if (nums.length) add(`근거 숫자 · ${nums.map((n) => `${n.label} ${n.text}`).join(' / ')}`, 24, '#8C94A3', 400, 20);
  add('훈련은 지도자와 상의하세요. 카메라 한 대 영상으로 추정한 값이에요.', 24, '#F5F7FA', 600, 0);
  const wrap = (b) => {
    g.font = F(b.weight, b.size);
    const lines = []; let line = '';
    for (const ch of b.text) { if (g.measureText(line + ch).width > W - P * 2 && line) { lines.push(line); line = ch.trimStart(); } else line += ch; }
    if (line) lines.push(line);
    return lines;
  };
  const laid = blocks.map((b) => ({ ...b, lines: wrap(b) }));
  c.width = W; c.height = P * 2 + laid.reduce((h, b) => h + b.lines.length * b.size * 1.45 + b.gap, 0);
  g.fillStyle = '#0B0D12'; g.fillRect(0, 0, W, c.height);
  let y = P;
  for (const b of laid) {
    g.font = F(b.weight, b.size); g.fillStyle = b.color; g.textBaseline = 'top';
    for (const l of b.lines) { g.fillText(l, P, y); y += b.size * 1.45; }
    y += b.gap;
  }
  c.toBlob((blob) => { if (blob) download(blob, `spraylab-coach_${ymd(new Date())}.png`); }, 'image/png');
}

export function startCoach() {
  // 예전 「견주기」로 묶었던 이름을 같은 선수 묶음으로 옮긴다(처음 한 번). app.js 가 기록 목록 · 추이보다 먼저 부른다
  migrateOldLinks(Object.values(read(RESULT_KEY, {})), loadLog());
  btn.addEventListener('click', () => runCoachNow());
  if (verifyMode()) document.body.dataset.verify = '1';
  // 결과 화면(숫자 칸)이 새로 그려질 때마다 버튼 · 지난 결과 · 「이 앱이 참고한 연구」를 맞춘다 — page-results.js 를 고치지 않고 따라간다
  new MutationObserver(() => { refreshCoach(); mountReferences($('refNote'), state.result && state.result.mode); }).observe($('tiles'), { childList: true });
}
