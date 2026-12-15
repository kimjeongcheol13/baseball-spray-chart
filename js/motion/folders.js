// 동작 분석 화면 — 폴더 탭: 칸 이름은 늘 다 보이고, 고른 칸의 내용만 보인다 (motion.html 의 .mo-tabs · .mo-folder)
//  · 탭 = <button role="tab" data-folder="칸 id">. 칸(.mo-folder)의 hidden 은 이 파일만 바꾼다 — 칸 안에 든 카드의 hidden 은 원래 코드가 그대로 바꾼다
//  · 칸과 같이 열고 닫을 접는 상자에는 data-with-folder 를 붙인다(지연 거울 · 실험 측정)
//  · 다른 파일은 openFolder(칸) · reveal(그 안의 요소)을 부른다. 닫힌 칸 안으로는 scrollIntoView 가 먹지 않는다
const STUCK_PX = 68;   // 위에 붙은 큰 탭이 가리는 높이(motion.css 의 scroll-margin-top 과 같게)
const panelOf = (tab) => document.getElementById(tab.dataset.folder);
const tabsIn = (bar) => [...bar.querySelectorAll('[role="tab"]')];

function show(tab) {
  const next = panelOf(tab), tabs = tabsIn(tab.parentElement), open = tabs.map(panelOf).find((p) => !p.hidden);
  if (open === next) return;
  const hadFocus = open.contains(document.activeElement);
  for (const t of tabs) { t.setAttribute('aria-selected', String(t === tab)); t.tabIndex = t === tab ? 0 : -1; }
  open.hidden = true;
  next.hidden = false;
  if (hadFocus) tab.focus({ preventScroll: true });   // 닫힌 칸에 초점이 갇히지 않게
  syncDetails(open);
  syncDetails(next);
  open.dispatchEvent(new Event('folderclose'));
}

// 이 상자들이 닫힐 때 카메라 · 찍기를 끄는 코드(page-delay.js · page-experiments.js 의 toggle)가 칸을 떠날 때도 그대로 돈다
function syncDetails(panel) {
  for (const box of panel.querySelectorAll(':scope > [data-with-folder]')) box.open = !panel.hidden;
}

export function openFolder(id) {
  show(document.querySelector(`[data-folder="${id}"]`));
}

// target 이 든 칸을 (바깥 칸까지) 모두 열고 그 자리로 간다
export function reveal(target, where = { behavior: 'smooth', block: 'start' }) {
  for (let p = target.closest('.mo-folder'); p; p = p.parentElement.closest('.mo-folder')) openFolder(p.id);
  target.scrollIntoView(where);
}

function onClick(e) {
  const tab = e.target.closest('[role="tab"]');
  if (!tab) return;
  show(tab);
  // 길게 내려간 채로 위에 붙은 탭을 눌렀으면 새 칸의 처음부터 보인다
  if (panelOf(tab).getBoundingClientRect().top < STUCK_PX) panelOf(tab).scrollIntoView({ block: 'start' });
}

// ← → Home End 로 탭을 옮긴다
function onKey(e) {
  const tabs = tabsIn(e.currentTarget).filter((t) => !t.hidden), at = tabs.indexOf(e.target), last = tabs.length - 1;
  const to = { ArrowLeft: at ? at - 1 : last, ArrowRight: at === last ? 0 : at + 1, Home: 0, End: last }[e.key];
  if (at < 0 || to === undefined) return;
  e.preventDefault();
  show(tabs[to]);
  tabs[to].focus();
}

export function startFolders(root = document) {
  for (const bar of root.querySelectorAll('.mo-tabs')) {
    for (const tab of tabsIn(bar)) {
      const panel = panelOf(tab);
      tab.id = tab.id || `tab-${panel.id}`;
      tab.setAttribute('aria-controls', panel.id);
      tab.setAttribute('aria-selected', String(!panel.hidden));
      tab.tabIndex = panel.hidden ? -1 : 0;
      panel.setAttribute('role', 'tabpanel');
      panel.setAttribute('aria-labelledby', tab.id);
    }
    bar.addEventListener('click', onClick);
    bar.addEventListener('keydown', onKey);
  }
}
