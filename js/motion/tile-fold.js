// 숫자 칸 설명 접기 — 폰(≤720px)에서는 숫자 · 지난 기록 · 참고 범위만 보이고, 칸을 누르면 설명 2줄이 펼쳐진다
//  · page-results.js 를 고치지 않고 따라간다: 숫자 칸이 새로 그려질 때마다 칸마다 「설명 보기」 버튼(칸 전체를 덮는 투명 버튼)을 붙인다
//  · 접고 펴는 모양은 css/motion.css 의 @media (max-width: 720px) 에만 있다. 넓은 화면에서는 버튼이 숨고 설명이 늘 보인다
export function startTileFold(tiles) {
  const addButtons = () => {
    for (const box of tiles.querySelectorAll('.mo-tile:not(.wide)')) {
      if (box.querySelector('.mo-tile-more')) continue;
      const label = box.querySelector('.mo-tile-label'), value = box.querySelector('.mo-tile-value');
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'mo-tile-more';
      b.setAttribute('aria-expanded', 'false');
      // 손가락으로 훑으면 이 버튼이 먼저 읽힌다 → 이름에 숫자까지 넣는다
      b.setAttribute('aria-label', `${label ? label.textContent : ''} ${value ? value.textContent : ''} · 설명 보기`);
      b.addEventListener('click', () => {
        const open = box.classList.toggle('open');
        b.setAttribute('aria-expanded', String(open));
      });
      // 이름 바로 뒤에 둔다: 펼친 뒤 화면 읽기가 다음으로 설명을 읽게(자리는 position: absolute 라 그대로)
      if (label) label.after(b); else box.append(b);
    }
  };
  new MutationObserver(addButtons).observe(tiles, { childList: true });
  addButtons();
}
