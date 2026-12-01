// 동작 분석 ↔ 기록 앱 잇기: 동작 기록의 선수 이름으로 기록 앱(같은 기기 localStorage)의 경기 성적을 찾는다
//  · 숫자는 기록 앱과 똑같은 계산을 그대로 쓴다 — 타자 = batdata.js calcStats, 투수 = pitchcalc.js calcPitching, 경기 묶기 = games.js loadGames
//    (따로 계산하면 두 화면 숫자가 어긋난다). 그래서 이 파일만 js/features 의 모듈을 부른다(tests/motion-imports.test.js 가 허락한 곳)
//  · 같은 선수 = 이름 글자가 같을 때. 기록 앱 쪽 이름은 기록 앱처럼 글자 그대로 견주고(앞뒤 공백도 다른 선수), 동작 쪽 이름만 앞뒤 공백을 뗀다.
//    동작 쪽에서 묶은 다른 이름(players.js)도 같은 선수로 본다
import { loadGames } from '../features/games.js?v=1';
import { calcStats, f3, pct } from '../features/batdata.js?v=9';
import { calcPitching, warnLines } from '../features/pitchcalc.js?v=9';
import { rootOf, namesOf } from './players.js?v=1';

const clean = (s) => String(s == null ? '' : s).trim();
const ipText = (outs) => `${Math.floor(outs / 3)}${outs % 3 ? ` ${outs % 3}/3` : ''}`;

// 화면에 보일 칸 [이름, 값 만드는 함수] — 투수 · 타자 따로
export const GAME_ROWS = {
  bat: [
    ['경기 · 타석', (s) => `${s.games}경기 · ${s.pa}타석`],
    ['타율 / 출루율 / 장타율', (s) => `${f3(s.avg)} / ${f3(s.obp)} / ${f3(s.slg)}`],
    ['OPS', (s) => f3(s.ops)],
    ['안타 · 장타 · 홈런', (s) => `${s.h} · ${s.s2 + s.s3 + s.hr} · ${s.hr}`],
    ['삼진% · 볼넷%', (s) => `${pct(s.kRate)} · ${pct(s.bbRate)}`],
  ],
  pitch: [
    ['경기 · 투구 수', (s) => `${s.games}경기 · ${s.n}구`],
    ['이닝 · 상대 타석', (s) => `${ipText(s.outs)}이닝 · ${s.pa}타석`],
    ['스트라이크% · 초구 S%', (s) => `${pct(s.sPct)} · ${pct(s.fsPct)}`],
    ['삼진% · 볼넷%', (s) => `${pct(s.kRate)} · ${pct(s.bbRate)}`],
    ['피안타율 · WHIP', (s) => `${f3(s.avg)} · ${s.whip === null ? '–' : s.whip.toFixed(2)}`],
  ],
};

// 투수 성적의 경고 문구(결과 미기록 · 카운트 이상 · 새 버전 기록) — 기록 앱과 같은 글. 타자는 없다
export const gameWarnings = (s, mode) => (mode === 'pitch' ? warnLines(s) : []);

// 기록 앱의 저장 경기(같은 경기 사본은 하나로). 지금 기록 중인 경기는 기록 앱 화면에만 있어서 뺀다
export const readGames = () => loadGames({ withCurrent: false });

// 타자: names 중 하나로 기록된 타석 → calcStats + 경기 수 | null(타석 없음)
function batting(games, names) {
  const per = games.map((g) => g.abs.filter((a) => a && names.has(a.bname)));
  const abs = per.flat();
  return abs.length ? { ...calcStats(abs), games: per.filter((x) => x.length).length } : null;
}

// 투수: names 중 하나로 등판한 투구 → calcPitching + 경기 수 | null(투구 없음)
function pitching(games, names) {
  const per = games.map((g) => g.pitchers.filter((p) => p && names.has(p.name) && p.pitches.length));
  const apps = per.flat().map((p) => ({ pitches: p.pitches }));
  return apps.length ? { ...calcPitching(apps), games: per.filter((x) => x.length).length } : null;
}

// games = readGames() · names = 같은 선수로 볼 이름들 · mode = 'bat' | 'pitch' → 성적 | null
export function gameStats(games, names, mode) {
  const set = new Set([...names].map(clean).filter(Boolean));
  if (!set.size) return null;
  return mode === 'pitch' ? pitching(games, set) : batting(games, set);
}

// 동작 기록 목록 → 기록 앱 성적이 있는 선수 · 종류 [{ key, mode, name, stats }] (같은 선수 묶음은 하나 · 처음 나온 순서)
//  · links = players.js 의 이름 묶음. 대표 이름으로 묶고, 묶음의 모든 이름으로 기록 앱을 찾는다
export function linkedPlayers(list, games, links) {
  const found = new Map();
  for (const e of list) {
    const name = rootOf(links, e.name), key = `${e.mode}|${name}`;
    if (!name || found.has(key)) continue;
    found.set(key, { key, mode: e.mode, name, stats: gameStats(games, namesOf(links, name), e.mode) });
  }
  return [...found.values()].filter((p) => p.stats);
}
