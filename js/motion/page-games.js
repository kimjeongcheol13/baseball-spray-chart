// 동작 분석 화면 — 저장한 기록 아래 「경기 기록」: 동작 기록의 선수를 기록 앱의 경기 성적과 잇는다 (계산은 gamelink.js)
import { readGames, linkedPlayers, gameWarnings, GAME_ROWS } from './gamelink.js?v=1';
import { readPlayers } from './players.js?v=1';
import { loadLog } from './store.js?v=4';
import { ROLE_TEXT, el, node } from './page.js?v=16';

// 기록 앱 경기를 못 읽으면(깨진 저장값 등) 칸을 숨기고 동작 화면은 그대로 둔다
function findLinked(list) {
  try { return linkedPlayers(list, readGames(), readPlayers()); } catch (e) { console.warn('[motion] 기록 앱 경기를 읽지 못했어요', e); return []; }
}

function drawStats(p) {
  const rows = GAME_ROWS[p.mode] || [];
  el.gameStats.replaceChildren(...rows.flatMap(([label, value]) => [node('dt', '', label), node('dd', '', value(p.stats))]));
  el.gameWarn.replaceChildren(...gameWarnings(p.stats, p.mode).map((w) => node('li', '', w)));
}

// 고를 수 있는 선수 · 종류를 채우고 성적을 그린다. 고른 것은 다시 그려도 유지한다
export function renderGames(list = loadLog()) {
  const found = findLinked(list);
  el.gameBox.hidden = !found.length;
  if (!found.length) return;
  const keep = found.some((p) => p.key === el.gamePick.value) ? el.gamePick.value : found[0].key;
  el.gamePick.replaceChildren(...found.map((p) => { const o = node('option', '', `${p.name} · ${ROLE_TEXT[p.mode]}`); o.value = p.key; return o; }));
  el.gamePick.value = keep;
  drawStats(found.find((p) => p.key === keep));
}
