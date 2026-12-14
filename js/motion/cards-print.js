// 지도자 검토용 훈련 카드 인쇄 페이지(motion-cards.html) — drills_*.json · evidence.json 을 읽어 그린다. 카드 문장은 여기에 복사해 두지 않는다
//  · 서버로는 아무것도 보내지 않는다. 체크칸 · 메모 줄은 종이에 손으로 쓰는 칸이다
//  · 다 그리면 #cards[data-count] = 그린 카드 수 (tests/motion-cards.test.js 가 본다)
import { loadEvidence } from './evidence.js?v=2';
import { COACH_RULES } from './coach.js?v=28';
import { MIN_CHANGE_PCT } from './rules.js?v=10';

const FILES = [['batting', '타격'], ['pitching', '투구']];
// when 조건 → 쉬운 말. 숫자는 coach.js · rules.js 기준을 그대로 읽는다(여기에 따로 적지 않는다)
const WHAT = {
  pelvis_peak_velocity: '골반 회전 속도', trunk_peak_velocity: '몸통 회전 속도', max_hip_shoulder_separation: '골반과 어깨 사이 꼬임(최대 분리각)',
  stride_length: '앞발 내딛기 폭', head_displacement: '머리 움직임',
};
const IS = { lower_than_last: '지난 기록보다 줄었을 때', higher_than_last: '지난 기록보다 커졌을 때' };
const RULE = `차이가 측정 흔들림(±)보다 크고 ${MIN_CHANGE_PCT}% 넘게 달라졌을 때만 권해요.`;
const SEQ_RULE = `초당 ${COACH_RULES.seqMinFps}프레임 이상 영상에서, 뒤 부위가 ${COACH_RULES.seqMinFrames}프레임 이상 먼저 가장 빨라졌을 때만 봐요.`;

const make = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
const josa = (w) => { const c = w.charCodeAt(w.length - 1) - 0xac00; return c >= 0 && c < 11172 && c % 28 ? '이' : '가'; };

// card.when → [본문, 덧붙임]. 모르는 조건은 원래 값을 그대로 보여 준다(새 조건이 조용히 빠지지 않게)
export function whenText(card) {
  const parts = (card.when || []).map((w) => {
    if (w.is === 'sequence_off') return `회전 순서(골반 → 몸통 → ${card.motion_type === 'pitching' ? '팔' : '손'})가 어긋났을 때`;
    const what = WHAT[w.metric], is = IS[w.is];
    return what && is ? `${what}${josa(what)} ${is}` : `${w.metric} · ${w.is}`;
  });
  return [parts.join(' 그리고 '), (card.when || []).some((w) => w.is === 'sequence_off') ? SEQ_RULE : RULE];
}

function checks(id) {
  const row = make('div', 'mc-checks');
  for (const t of ['맞음', '고칠 필요', '틀림']) {
    const l = make('label'), box = make('input');
    box.type = 'checkbox'; box.name = `${id}-${t}`;
    l.append(box, make('span', '', t));
    row.append(l);
  }
  return row;
}
const lines = (n) => Array.from({ length: n }, () => make('div', 'mc-line'));

export function cardNode(card, n, ev) {
  const art = make('article', 'mc-card'), [when, rule] = whenText(card), e = card.evidence || {};
  art.dataset.id = card.id;
  const ol = make('ol');
  ol.append(...(card.how || []).map((t) => make('li', '', t)));
  const dl = make('dl');
  const row = (k, ...v) => { dl.append(make('dt', '', k)); const dd = make('dd'); dd.append(...v); dl.append(dd); };
  row('언제 권하나', make('span', '', when), make('small', '', rule));
  row('왜', make('span', '', card.why));
  row('방법', ol);
  row('주의', make('span', '', card.caution));
  row('근거', make('b', '', `${(ev.levels || {})[e.level] || '근거 수준 없음'} · ${e.status === 'coach_approved' ? '코치 확인' : '초안'}`), make('span', 'mc-sum', e.summary || ''),
    make('small', '', `참고 논문 ${(e.refs || []).length}편 — 목록은 앱의 「근거 자세히」`));
  art.append(make('h3', '', `${n}. ${card.title}`), dl, checks(card.id), make('p', 'mc-memo', '메모'), ...lines(2));
  return art;
}

export async function renderCards(root) {
  const [ev, ...sets] = await Promise.all([loadEvidence(), ...FILES.map(([f]) => fetch(`assets/motion/drills_${f}.json?v=3`).then((r) => r.json()))]);
  let n = 0;
  sets.forEach((s, i) => {
    const sec = make('section', 'mc-set');
    sec.append(make('h2', '', `${FILES[i][1]} 카드 ${s.cards.length}장`), ...s.cards.map((c) => cardNode(c, ++n, ev)));
    root.append(sec);
  });
  root.dataset.count = String(n);
  return n;
}

const root = document.getElementById('cards');
if (root) {
  document.getElementById('btnPrint').addEventListener('click', () => window.print());
  renderCards(root).catch((e) => { console.warn('[motion] 카드를 읽지 못했어요', e); root.dataset.count = '0'; root.append(make('p', 'mo-hint', '카드 파일을 읽지 못했어요. 새로 고침해 주세요.')); });
}
