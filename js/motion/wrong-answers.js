// 동작 분석 — 「AI 가 틀리면?」 시연(검증 모드): AI 대신 일부러 틀린 답을 넣어 4단계 검사가 잡아내는지 본다
//  · 이 파일은 틀린 답만 만든다. 검사는 runCoach 가 실제로 쓰는 validatePick 그대로다(coach.js)
//  · 틀린 답은 AI 에게 준 입력(카드 id · 숫자 이름 · 방향)으로 만든다 — 방향을 뒤집을 숫자가 있는 첫 카드를 쓴다
//    (회전 순서처럼 방향 없는 숫자는 4단계에 방향 검사가 없어 뒤집어도 못 잡는다)
//  · 세 가지 모두 1.5B 모델이 실제로 낸 적 있는 실수다(coach.js 주석: 2026-12-06~10 방향 베끼기 · 없는 지표 이름 · 근거 주장)

// 방향 뒤집기: AI 입력의 방향 낱말(coach.js CHANGE_WORD) → 반대로 말하는 이유 낱말
const FLIP = { 낮아짐: '높아져서', 높아짐: '낮아져서' };

// 후보 목록에 없는 카드 id — drills_*.json 에 없는 이름이어야 한다(테스트가 본다)
export const MADE_UP_CARD = 'bat_wrist_power';
export const MADE_UP_TITLE = '손목 힘 키우기';

// 화면에 보일 글의 카드 id(영어)를 한국어 제목 「…」으로 바꾼다 — 4단계 검사 문장(coach.js)은 그대로 두고 시연 화면에서만
//  · 지어낸 카드는 MADE_UP_TITLE. id 는 영어 소문자 · 밑줄뿐이라 정규식에 그대로 넣는다
export function koreanIds(text, cards) {
  const names = [[MADE_UP_CARD, MADE_UP_TITLE], ...cards.map((c) => [c.id, c.title])];
  return names.reduce((t, [id, title]) => t.replace(new RegExp(`\\b${id}\\b`, 'g'), `「${title}」`), text);
}

// 방향을 뒤집을 수 있는 숫자
const flippable = (card) => card.numbers.find((n) => FLIP[n.change]);

export const WRONG_ANSWERS = [
  {
    label: '숫자를 거꾸로 읽음',
    make: (card) => {
      const n = flippable(card) || card.numbers[0];
      return { card_id: card.id, reason: `${n.name} 값이 지난 기록보다 ${FLIP[n.change] || '높아져서'} 이 연습을 추천해요.`, numbers_used: [n.key] };
    },
  },
  {
    label: '과장 · 의학 표현',
    make: (card) => ({ card_id: card.id, reason: '이 연습은 부상 예방 효과가 확실해서 꼭 해야 해요.', numbers_used: [card.numbers[0].key] }),
  },
  {
    label: '없는 카드를 지어냄',
    make: (card) => ({ card_id: MADE_UP_CARD, reason: '손목 힘을 키우는 연습을 추천해요.', numbers_used: [card.numbers[0].key] }),
  },
];

// AI 에게 준 입력(buildMessages 의 첫 user 메시지 JSON)에서 방향을 뒤집을 숫자가 있는 첫 후보 카드(없으면 첫 카드)
function firstCard(messages) {
  const { cards } = JSON.parse(messages.find((m) => m.role === 'user').content);
  return cards.find(flippable) || cards[0];
}

// runCoach 의 llm 자리에 끼우는 가짜 AI — 부를 때마다 다음 틀린 답을 낸다. log 에 낸 답을 차례로 쌓는다
export function scriptedLlm(answers, log) {
  return async (messages) => {
    const answer = answers[log.length % answers.length];
    const pick = answer.make(firstCard(messages));
    log.push({ label: answer.label, pick });
    return JSON.stringify({ picked: [pick] });
  };
}
