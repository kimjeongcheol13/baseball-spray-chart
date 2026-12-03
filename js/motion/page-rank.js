// 동작 분석 화면 — 구위 · 타구 점수 카드 안 「순위(베타)」: 켠 기기만 숫자를 익명으로 보태고, 같은 나이 안의 자리를 보여 준다
//  · 보내기 · 묻기 · 글은 rank.js. 이 파일은 켜기 칸 · 순위 줄을 그리고 잇기만 한다
//  · 켬/끔은 이 기기에 기억한다(sl_motion_rank_share — 이 키는 이 파일만 쓴다). 처음에는 꺼져 있다
import { rankSample, rankSamples, rankText, canSend, canAsk, shareSample, askRank, forgetMine } from './rank.js?v=2';
import { $, node } from './page.js?v=11';

const SHARE_KEY = 'sl_motion_rank_share';
let current = () => ({ latest: {}, level: '' });   // 카드가 지금 보여 주는 선수의 최근 기록 · 고른 나이(startRank 가 채운다)
let asked = 0;   // 가장 최근 물음 번호 — 늦게 도착한 옛 답은 버린다
const sending = new Set();   // 가는 중인 보태기 — 끌 때 다 끝난 뒤 지운다(지운 뒤에 도착하지 않게)
const ASK_WAIT_MS = 400;     // 이름을 치는 동안은 묻지 않는다

function isOn() {
  try { return localStorage.getItem(SHARE_KEY) === '1'; } catch { return false; }
}
function setOn(on) {
  try { if (on) localStorage.setItem(SHARE_KEY, '1'); else localStorage.removeItem(SHARE_KEY); } catch { /* 기억 못 하면 다음에 다시 꺼진 채로 */ }
}
const sayRank = (text) => { $('rankMsg').textContent = text; };
const lines = (texts) => $('rankList').replaceChildren(...texts.map((t) => node('li', '', t)));

// 저장한 기록 하나를 보탠다(켠 기기 · 나이를 고른 경우 · 순위를 매기는 종류만). 실패하면 알리고 넘어간다
export async function shareSaved(entry, level) {
  const sample = rankSample(entry);
  if (!isOn() || !canSend() || !level || !sample) return;
  const job = shareSample(level, sample).catch((err) => {
    console.warn('[motion] 순위용 숫자를 보내지 못했어요', err);
    sayRank('숫자를 보태지 못했어요. 인터넷을 확인해 주세요.');
  });
  sending.add(job);
  await job;
  sending.delete(job);
}

// 순위 줄 — latest = 잰 것마다 최근 기록(ballbook latestByKind)
export async function renderRank(latest, level) {
  const ticket = ++asked;
  if (!isOn()) { lines([]); return; }
  if (!canAsk()) { lines(['순위는 인터넷 주소(http · https)로 연 화면에서만 보여요.']); return; }
  if (!level) { lines(['나이 · 수준을 고르면 순위가 보여요.']); return; }
  const samples = rankSamples(latest);
  if (!samples.length) { lines(['구속 · 회전수 · 타구 속도를 저장하면 순위를 보여 드려요.']); return; }
  lines(['순위를 불러오는 중…']);
  await new Promise((resolve) => setTimeout(resolve, ASK_WAIT_MS));
  if (ticket !== asked) return;
  const answers = await Promise.all(samples.map((s) => askRank(level, s).catch(() => null)));
  if (ticket !== asked) return;
  const notSent = canSend() ? [] : [NOT_SENT];
  lines([...samples.map((s, i) => rankText(s.kind, answers[i])), ...notSent]);
}

// 배포 주소가 아니면(내 컴퓨터 · 다른 주소) 순위만 보여 주고 숫자는 보내지 않는다(rank.js canSend)
const NOT_SENT = '이 주소에서는 숫자를 보태지 않고, 배포 사이트(github.io)에 모인 순위만 보여 드려요.';

async function turnOn() {
  setOn(true);
  const { latest, level } = current();
  await Promise.all(Object.values(latest).map((e) => shareSaved(e, level)));   // 지금 보이는 최근 숫자부터 보탠다
  if (!isOn()) return;   // 그 사이 껐다
  if (!canSend()) { sayRank('켰어요.'); return; }   // 보태지 않는다는 말은 순위 줄 끝에 붙는다(renderRank)
  sayRank(level ? '켰어요. 이 선수의 최근 숫자와 앞으로 저장하는 숫자를 이름 없이 보태요(기기마다 가장 높은 숫자 하나로 세요).'
    : '켰어요. 나이 · 수준을 고른 뒤 저장하는 숫자부터 이름 없이 보태요.');
}

async function turnOff() {
  setOn(false);
  if (!canSend()) { sayRank('껐어요.'); return; }
  try {
    await Promise.all([...sending]);   // 가는 중인 보태기가 지운 뒤에 도착하지 않게
    await forgetMine();
    sayRank('껐어요. 이 기기가 보탠 숫자를 서버에서 지웠어요.');
  } catch (err) {
    console.warn('[motion] 순위용 숫자를 지우지 못했어요', err);
    sayRank('껐어요. 서버의 숫자는 지우지 못했어요 — 인터넷이 될 때 다시 켰다 꺼 주세요.');
  }
}

async function onToggle() {
  await ($('rankShare').checked ? turnOn() : turnOff());
  const { latest, level } = current();
  renderRank(latest, level);
}

// getCurrent: () => { latest, level } — 카드가 지금 보여 주는 것
export function startRank(getCurrent) {
  current = getCurrent;
  $('rankShare').checked = isOn();
  $('rankShare').addEventListener('change', onToggle);
}
