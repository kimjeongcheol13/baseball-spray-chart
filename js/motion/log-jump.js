// 「저장한 기록 N개 보기 ↓」 바로가기 — 다시 찾아온 사람이 맨 위에서 바로 기록으로 내려가게
//  · page-records.js 를 고치지 않고 따라간다: 기록 목록(#logList)이 다시 그려질 때마다 기록 수를 세어 글자와 숨김을 바꾼다
//  · 보이는 모양은 css/motion.css 의 @media (max-width: 720px) 에만 있다. 넓은 화면에서는 늘 숨는다
export function startLogJump(list, link) {
  const update = () => {
    const n = list.querySelectorAll('.mo-log > li').length;
    link.hidden = n === 0;
    link.textContent = `저장한 기록 ${n}개 보기 ↓`;
  };
  new MutationObserver(update).observe(list, { childList: true });
  update();
}
