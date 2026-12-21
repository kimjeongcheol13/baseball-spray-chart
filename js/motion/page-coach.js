// 동작 분석 화면 — 「훈련 방향 받기」(AI 훈련 코치 · 베타): 버튼 · 동의 창 · 결과 카드 · 과정 보기 · 그림 저장 · 검증 모드
//  · 계산은 coach.js(4단계), AI 는 coach-llm.js(기기 안 web-llm), 스냅숏은 page-export.js currentExport 를 그대로 쓴다
//  · 공개 범위: 카드는 다 쓰고, 승인 전 카드를 쓴 결과에는 「초안」을 붙인다(coach.js draftCard). ?mode=verify 는 지도자 확인 · 선수 응답 · 기기 점검 칸을 더 보인다
//  · 카드마다 「근거 자세히」, 결과 화면에 「이 앱이 참고한 연구」 — 글은 전부 assets/motion/evidence.json(evidence.js)
//  · 결과는 sl_motion_coach, 처방(0단계가 다음에 확인할 카드 · 숫자)은 sl_motion_plan, 검증 기록은 sl_motion_verify(localStorage)에만 둔다.
//    기록 동기화(sl_motion_log)에 넣지 않아 서버로 가지 않는다
//  · 검증 모드에는 「이 기기에서 AI 점검」(영상 없이 가상 기록으로 AI 가 도는지 · 걸린 시간)도 보인다
import { summarize } from './metrics.js?v=28';
import { COACH_RULES, runCoach, prepareCoach, lastPlan, planRecord, mergePlans, planCheckSummary, planStillFits, draftCard, DRAFT_NOTE, evidenceText, unitText, noPrevReason, SEQUENCE_KEY } from './coach.js?v=35';
import { MODEL, gpuStatus, modelCached, loadModel, loadCrashed, ask, DEVICE_SAMPLE } from './coach-llm.js?v=4';
import { WRONG_ANSWERS, scriptedLlm, koreanIds } from './wrong-answers.js?v=2';
import { makeAwake } from './awake.js?v=1';
import { currentExport, UNSAVED_ID } from './page-export.js?v=60';
import { readPlayers, writePlayers, namesOf, linkNames, unlinkName, splitByWord, migrateOldLinks } from './players.js?v=1';
import { renderTrend } from './page-records.js?v=90';
import { loadEvidence, evidenceDetails, mountReferences } from './evidence.js?v=2';
import { renderGroups } from './page-group.js?v=34';
import { loadLog } from './store.js?v=4';
import { framingGap } from './framing.js?v=21';
import { ANALYSIS_V, oldCalc } from './analyze.js?v=47';
import { state, el, node } from './page.js?v=43';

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
//  · 계산 규칙이 바뀌기 전에 남긴 처방은, 기준으로 삼은 숫자가 지금 기록의 숫자와 같을 때만 쓴다(coach.js planStillFits)
function findPlan(cur, all) {
  const sessionIds = all.map((s) => s.session_id);
  // 예전 계산 처방은 그 기록을 지금 계산으로 다시 쟀을 때만 쓴다 — 다시 계산 못 한 기록은 예전 숫자(분리각 180° 등)가 그대로라 처방과 늘 같아 보인다
  const stale = new Set(loadLog().filter(oldCalc).map((e) => String(e.id)));
  const plans = read(PLAN_KEY, []).filter((p) => !oldCalc(p) || (!stale.has(String(p.session_id)) && planStillFits(p, all)));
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
  const cards = await cardsFor(r.mode);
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

// AI 를 쓸 수 있으면 { llm, device }, 아니면 { llm: null, note, device } · 동의 창을 닫으면 null
//  · device = { gpu: 판정 code, gpu_text, model: 'cached' | 'downloaded' | null(안 받음), load_s: AI 파일 준비 초 }
//  · view = 진행률을 보일 { bar, msg } — 「훈련 방향 받기」와 기기 점검이 같은 함수를 쓴다
const awake = makeAwake();
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') awake.resume(); });
const secs = (s) => `${s.toFixed(1)}초`;
const WAIT_S = Math.round(COACH_RULES.timeoutMs / 1000);   // 화면에 적는 기다리는 한도 — 숫자는 coach.js 한 곳에서만 고친다
async function prepareAi(view = { bar, msg }) {
  const gpu = await gpuStatus(), device = { gpu: gpu.code, gpu_text: gpu.text, model: null, load_s: null };
  if (!gpu.ok) return { llm: null, device, note: `이 기기 · 브라우저에서는 AI 를 돌릴 수 없어 AI 없이 받았어요 — ${gpu.text}.` };
  const cached = await modelCached();
  if (!cached) {
    const pick = await askConsent();
    if (pick === null) return null;
    if (pick === 'rules') return { llm: null, device, note: '「AI 없이 받기」를 골라 규칙으로 받았어요.' };
  }
  device.model = cached ? 'cached' : 'downloaded';
  view.bar.hidden = false; view.bar.value = 0;
  awake.set(true);   // 받는 동안 화면이 꺼지면 안드로이드가 GPU 를 끊는다(awake.js)
  const t0 = performance.now();
  const engine = await loadModel((p) => { view.bar.value = p; view.msg.textContent = `AI 파일 준비 중 ${Math.round(p * 100)}% (처음 한 번만 받아요)`; });
  device.load_s = (performance.now() - t0) / 1000;
  awake.set(false);
  view.bar.hidden = true;
  return engine ? { llm: ask, device } : { llm: null, device, note: 'AI 를 불러오지 못해(메모리 부족 등) AI 없이 받았어요.' };
}

// AI 답 시간(초)을 시도마다 times 에 남기는 llm — 시작할 때 null 을 넣고 답이 오면 채운다(한도 안에 안 오면 null 로 남는다)
const timedAsk = (times) => async (messages, schema) => {
  const i = times.push(null) - 1, t0 = performance.now();
  try { return await ask(messages, schema); } finally { times[i] = (performance.now() - t0) / 1000; }
};
const answerText = (times) => (times.length ? times.map((t) => (t === null ? '답 없음' : secs(t))).join(' · ') : '없음');
const timeLine = (device, times) => `AI 파일 준비 ${secs(device.load_s)} · AI 답 ${answerText(times)}`;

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
  renderGroups();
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
  if (checking) { msg.textContent = 'AI 점검이 끝난 뒤 눌러 주세요.'; return; }   // AI 를 둘이 같이 돌리지 않는다
  btn.disabled = true; msg.textContent = '숫자를 모으는 중…';
  try {
    const verify = verifyMode(), got = await currentExport(new Date()), cards = await cardsFor(r.mode);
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
    let ai = { llm: null, note: null, device: null };
    if (needAi) { ai = await prepareAi(); if (!ai) { msg.textContent = ''; btn.disabled = false; return; } }
    msg.textContent = ai.llm ? `AI 가 훈련 카드를 고르는 중…(최대 ${WAIT_S}초)` : '훈련 카드를 고르는 중…';
    const times = [];
    const res = await runCoach({ snapshot, cards, llm: ai.llm && timedAsk(times), plan });
    const s3 = res.steps.find((s) => s.n === 3);
    if (s3 && ai.note) s3.lines.unshift(ai.note);
    if (s3 && ai.llm) s3.lines.push(`${timeLine(ai.device, times)}.`);
    const device = ai.device && { ...ai.device, answer_s: times.slice() };   // 검증 기록에 남긴다(AI 를 부르지 않았으면 null · 답이 안 온 시도는 null)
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
      name, note, alias: linked, others, device,   // name = 이 결과를 만든 이름, alias = 같은 선수로 묶인 다른 이름들, others = 묶기 버튼에 보일 이름들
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

// 고른 카드 중에 승인 전 카드가 있나 — 화면과 그림이 같이 쓴다(카드가 없는 결과에는 붙이지 않는다)
const usedDraft = (saved) => (saved.picked || []).some((p) => draftCard(p.card));
// 검증 모드 칸(지도자 확인 · 선수 응답 · 검증 기록)은 지금 주소가 검증 모드일 때만 — 저장 키(sigOf)에 모드가 없어서,
//  검증 모드에서 저장한 결과를 평범한 주소에서 열면 그 칸들이 같이 떴다(2026-12-08 카드를 평범한 주소에 열면서 닿게 됐다)
const showVerify = (saved) => !!saved.verify && verifyMode();
function render(saved) {
  const card = node('article', 'mo-coach-card'), when = new Date(saved.at).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  if (usedDraft(saved)) card.append(node('p', 'mo-coach-draft', DRAFT_NOTE));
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
    if (showVerify(saved)) sec.append(verdictRow(p.card.id));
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
  if (showVerify(saved)) out.append(verifyPanel(saved));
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
      device: saved.device || null,   // 기기 판정 · AI 파일 준비 · 답 시간(초) — 1.3 부터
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
  download(new Blob([JSON.stringify({ schema_version: '1.3', evidence_version: evidence ? evidence.version : null, exported_at: now.toISOString(), app: 'SprayLab Motion · AI 훈련 코치', pass_rule: PASS, tally: tally(list), records: list }, null, 2)], { type: 'application/json' }), `spraylab-verify_${ymd(now)}.json`);
}

// ── 결과 카드 그림(PNG) — 기기 안 캔버스로 만들고 바로 내려받는다(올리지 않는다)
function savePng(saved) {
  const W = 1080, P = 64, c = document.createElement('canvas'), g = c.getContext('2d'), F = (w, s) => `${w} ${s}px -apple-system, 'Apple SD Gothic Neo', 'Noto Sans KR', 'Malgun Gothic', sans-serif`;
  const blocks = [];
  const add = (text, size, color, weight = 400, gap = 10) => blocks.push({ text, size, color, weight, gap });
  add('SPRAYLAB MOTION · 훈련 방향', 26, '#4b8cf5', 700, 18);
  if (usedDraft(saved)) add(DRAFT_NOTE, 26, '#f59e0b', 700, 14);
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

// ── 기기 점검(검증 모드): 영상 없이, 넣어 둔 가상 타격 기록(DEVICE_SAMPLE)으로 이 기기에서 AI 가 도는지 본다
//  · 실제 runCoach 를 AI 로 한 번 돌린다. 결과는 sl_motion_coach · sl_motion_plan · sl_motion_verify 어디에도 저장하지 않는다
const MODEL_TEXT = { cached: '이미 있음', downloaded: '새로 받음' };
let checkText = '', checking = false;
async function runDeviceCheck() {
  const go = $('btnAiCheck'), copy = $('btnAiCheckCopy'), list = $('aiCheckOut'), view = { bar: $('aiCheckProgress'), msg: $('aiCheckMsg') };
  if (btn.disabled) { view.msg.textContent = '「훈련 방향 받기」가 끝난 뒤 눌러 주세요.'; return; }   // AI 를 둘이 같이 돌리지 않는다
  const lines = [`SprayLab Motion AI 점검 · ${new Date().toLocaleString('ko-KR')}`, `브라우저: ${navigator.userAgent}`];
  const show = (t) => { lines.push(t); list.append(node('li', '', t)); };
  checking = true; go.disabled = true; copy.hidden = true; list.replaceChildren(); view.msg.textContent = '기기를 확인하는 중…';
  try {
    const ai = await prepareAi(view);
    if (!ai) { view.msg.textContent = '점검을 멈췄어요.'; return; }
    show(`기기 판정: ${ai.device.gpu_text}`);
    if (!ai.llm) {
      view.msg.textContent = '';
      show(ai.device.gpu !== 'ok' ? 'AI 를 돌릴 수 없는 기기라 점검을 멈췄어요.'
        : ai.device.model ? `AI 파일을 불러오지 못했어요(메모리가 모자랐을 수 있어요) · ${secs(ai.device.load_s)}` : '「AI 없이 받기」를 골라 점검을 멈췄어요.');
      return;
    }
    show(`AI 파일: ${MODEL_TEXT[ai.device.model]} · 준비 ${secs(ai.device.load_s)}`);
    view.msg.textContent = `AI 가 가상 기록으로 훈련 카드를 고르는 중…(최대 ${WAIT_S}초)`;
    const times = [], cards = await cardsFor('bat');
    const res = await runCoach({ snapshot: DEVICE_SAMPLE, cards, llm: timedAsk(times) });
    const back = res.steps.find((s) => s.n === 4).lines.filter((l) => l.startsWith('되돌림'));
    show(`AI 답: ${answerText(times)} (시도 ${times.length}번)`);
    for (const l of res.steps.find((s) => s.n === 3).lines) if (!l.includes('을 골랐어요')) show(l);   // 한도 넘음 · AI 실행 멈춤
    show(`되돌림 ${back.length}번${back.length ? ` — ${back.join(' / ')}` : ''}`);
    show(`최종 출처: ${res.source === 'ai' ? 'AI' : '규칙(AI 결과를 쓰지 못함)'}`);
    for (const p of res.picked) show(`고른 카드: 「${p.card.title}」 — ${p.reason}`);
    view.msg.textContent = '';
  } catch (e) {
    console.warn('[motion] AI 점검이 멈췄어요', e);
    show(`점검이 멈췄어요(${e.message}).`);
    view.msg.textContent = '';
  } finally {
    checkText = lines.join('\n');
    checking = false; go.disabled = false; copy.hidden = list.children.length === 0;
  }
}

function copyCheck() {
  const m = $('aiCheckMsg');
  if (!(navigator.clipboard && navigator.clipboard.writeText)) { m.textContent = '이 주소(https 아님)에서는 복사할 수 없어요. 글을 길게 눌러 복사해 주세요.'; return; }
  navigator.clipboard.writeText(checkText).then(() => { m.textContent = '점검 결과를 복사했어요.'; }, () => { m.textContent = '복사하지 못했어요. 글을 길게 눌러 복사해 주세요.'; });
}

// ── 「AI 가 틀리면?」(검증 모드): 가상 기록에 일부러 틀린 답 세 개를 넣어 4단계 검사가 잡아내는지 보여 준다
//  · runCoach · validatePick 은 실제 「훈련 방향 받기」와 같은 코드다. 바꾼 건 AI 자리뿐(wrong-answers.js)
//  · AI 파일 · GPU 없이 바로 돈다(대회장 · 오프라인 시연용). 결과는 어디에도 저장하지 않는다
function caughtText(line, cards) {
  if (!line) return '→ 잡지 못하고 통과했어요';
  return `→ 앱이 잡아냄: ${koreanIds(line.replace(/^되돌림 \d+: /, ''), cards)}`;
}
async function runWrongDemo() {
  const go = $('btnWrongDemo'), list = $('wrongDemoOut');
  const show = (t) => list.append(node('li', '', t));
  go.disabled = true; list.replaceChildren();
  try {
    const log = [], cards = await cardsFor('bat');
    const cardName = (id) => `${cards.some((c) => c.id === id) ? '카드' : '없는 카드'} ${koreanIds(id, cards)}`;
    const res = await runCoach({ snapshot: DEVICE_SAMPLE, cards, llm: scriptedLlm(WRONG_ANSWERS, log) });
    const back = res.steps.find((s) => s.n === 4).lines.filter((l) => l.startsWith('되돌림'));
    log.forEach((a, i) => {
      show(`${i + 1}번째 답 — ${a.label}: ${cardName(a.pick.card_id)} · 「${a.pick.reason}」`);
      show(caughtText(back[i], cards));
    });
    show(`최종 출처: ${res.source === 'ai' ? 'AI' : '규칙 — 틀린 답을 모두 버리고 규칙으로 골랐어요'}`);
    for (const p of res.picked) show(`화면에 나간 카드: 「${p.card.title}」`);
  } catch (e) {
    console.warn('[motion] 틀린 답 시연이 멈췄어요', e);
    show(`시연이 멈췄어요(${e.message}).`);
  } finally {
    go.disabled = false;
  }
}

function startDeviceCheck() {
  $('aiCheck').hidden = false;
  if (loadCrashed()) { const w = $('aiCheckWarn'); w.textContent = '지난번에 AI 파일을 불러오다 페이지가 닫혔어요(메모리가 모자랐을 수 있어요).'; w.hidden = false; }
  $('btnAiCheck').addEventListener('click', runDeviceCheck);
  $('btnAiCheckCopy').addEventListener('click', copyCheck);
  $('btnWrongDemo').addEventListener('click', runWrongDemo);
}

export function startCoach() {
  // 예전 「견주기」로 묶었던 이름을 같은 선수 묶음으로 옮긴다(처음 한 번). app.js 가 기록 목록 · 추이보다 먼저 부른다
  migrateOldLinks(Object.values(read(RESULT_KEY, {})), loadLog());
  btn.addEventListener('click', () => runCoachNow());
  if (verifyMode()) { document.body.dataset.verify = '1'; startDeviceCheck(); }
  // 결과 화면(숫자 칸)이 새로 그려질 때마다 버튼 · 지난 결과 · 「이 앱이 참고한 연구」를 맞춘다 — page-results.js 를 고치지 않고 따라간다
  new MutationObserver(() => { refreshCoach(); mountReferences($('refNote'), state.result && state.result.mode); }).observe($('tiles'), { childList: true });
}
