// 동작 분석 — 선수 상자를 그렸을 때 스윙 · 투구 순간 찾기의 판정 규칙 (page-find.js 가 부른다)
//  · 연구 도구(tools/find-research: sigs.py · speed.py · final.py · score.py · mkhyb.py)를 그대로 옮겼다
//    연구 도구와 설계 문서(DESIGN.md)는 앱 저장소 밖에 따로 둔다
//  · 2026-12-07 후보 규칙을 고쳤다: 컴퓨터 GPU · CPU 로 읽은 자세와 0.05초 어긋나게 읽은 자세까지 네 벌로 채점했다
//    (영상 11개 · 정답 181개. 채점표와 까닭은 DESIGN.md 9-2)
//  · 값을 바꾸면 연구 도구로 다시 채점한다. 자세는 영상 전체를 0.1초마다 · 사람 3명까지 읽은 것을 받는다
//  · 장면 같음(sceneOf)만 캔버스를 쓰고, 나머지는 모두 순수 함수다

export const FIND_RULES = {
  vis: 0.5,                 // 이보다 덜 보이는 관절은 안 본다
  step: 0.1,                // 영상 전체를 읽는 간격(초)
  hole: 1,                  //   읽은 장면이 이만큼(초) 넘게 비면 못 읽은 곳으로 본다
  chunk: 20,                //   이 길이(초) 조각으로 나눠 읽는다(연구 도구 s42.py 와 같은 조각)
  poses: 3,                 //   한 장면에서 사람 3명까지
  sceneEvery: 0.5,          // 장면 같음을 재는 간격(초, 연구 도구 scentrack.py)
  // 짧은 구간(다시 읽기 · 빈 곳)은 이만큼(초) 앞에서부터 읽고 버린다 — 추적이 자리 잡게
  //  (연구 판은 영상을 처음부터 이어 읽었다.
  //   1초면 v1 은 되지만 v4 330.4초에서 선수 한 명을 놓쳐 후보 1곳이 빠졌다 → 2초, 2026-12-05)
  warm: 2.0,
  pairMax: 0.31,            // 손목 빠르기: 이 시간 안의 두 장면을 견준다
  minGap: 0.08,             //   이보다 가까운 두 장면은 안 견준다(촘촘히 다시 읽은 곳의 떨림)
  sizeMin: 0.04, sizeMax: 0.3,   // 몸통 길이(화면 높이 대비)가 이 밖이면 빠르기를 재지 않는다
  nearL: 0.5,               // 몸통 길이 = 앞뒤 이 시간(초)의 가운데 값
  fast: 6,                  // 투구 · 스윙의 손목 빠르기(몸통 길이/초)
  pitch: { kneeUp: 0.45, stand: 1.1, standHip: 1.3, standKnee: 0.5, upright: 0.3, liftTo: 2.0, reach: 1.0 },
  swing: { grip: 0.8, sideways: 1.0 },
  gap: 2.0, maxLen: 2.0,    // 묶기: 2초 안이면 한 순간, 한 묶음은 2초까지
  link: { gapS: 0.3, reach: 0.6, size: 1.8 },   // 장면끼리 같은 사람으로 잇기(gapS 초까지는 안 보여도 잇는다)
  sure: { win: 1.5, seen: 0.5, size: 1.2, scene: 0.1 },
  // vis = 후보를 찾을 때만 쓰는 손목 문턱: 팔이 가장 빠를 때 흐려져 vis 0.5 아래로 떨어지고, 그 정도가 기기마다 다르다
  cand: { fast: 4, vis: 0.4, apart: 2, win: 1.0, size: 1.5, knee: 0.3, scene: 0.2 },
  // 화면에 보여 줄 시각: 손목 빠르기(cap 까지만 센다)를 앞뒤 width 초로 고르게 펴서 가장 높은 때 · 묶음 앞뒤 pad 초까지 본다
  //  early = 무릎 들기가 없는 순간은 묶음 처음에서 1초 늦을 때마다 빠르기를 이만큼 깎는다
  time: { cap: 10, width: 0.25, pad: 0.3, early: 1.5 },
  // 손목 low~fast 로 아깝게 못 넘은 곳만 ±half 초를 step 간격으로 다시 읽는다
  near: { low: 3.5, half: 0.5, step: 0.04 },
  // 상자가 비었을 때 화면 전체에서 찾기
  empty: { hold: 0.5, scene: 0.5, size: 1.5 },
};
const R = FIND_RULES;

// ── 관절 ───────────────────────────────────────────────────────
// MediaPipe 33개 → 13개 [x, y, 보임]: 0 코 · 1·2 어깨 · 3·4 팔꿈치 · 5·6 손목 · 7·8 골반 · 9·10 무릎 · 11·12 발목
const JOINTS = [0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28];
//  · 좌표는 0.0001, 보임은 0.01 로 맞춘다 — 연구 도구가 이렇게 저장한 자료로 값을 골랐다(보임 0.497 → 0.50 은 「보임」)
const fix = (x, n) => +x.toFixed(n);   // 연구 도구 s42.py 와 같은 반올림(toFixed)
export const compact = (lm) => JOINTS.map((i) => [fix(lm[i].x, 4), fix(lm[i].y, 4), fix(lm[i].visibility ?? 1, 2)]);

const shown = (p, ...ks) => ks.every((k) => p[k][2] >= R.vis);
const mid = (p, a, b, k) => (p[a][k] + p[b][k]) / 2;
const median = (xs) => xs.slice().sort((a, b) => a - b)[Math.floor(xs.length / 2)];

// 몸통 길이(어깨 가운데 ~ 골반 가운데, 화면 높이 단위) · 어깨 · 골반이 안 보이면 0
export function torso(p, A) {
  if (!shown(p, 1, 2, 7, 8)) return 0;
  return Math.hypot((mid(p, 1, 2, 0) - mid(p, 7, 8, 0)) * A, mid(p, 1, 2, 1) - mid(p, 7, 8, 1));
}
const height = (p) => Math.max(...p.map((q) => q[1])) - Math.min(...p.map((q) => q[1]));
const hipAt = (p, A) => [mid(p, 7, 8, 0) * A, mid(p, 7, 8, 1)];

// ── 상자 안 선수 ────────────────────────────────────────────────
// frames [{ t, people: [13관절] }] · box { x, y, w, h } → [{ t, p }] (골반 가운데가 상자 안인 사람 중 가장 큰 사람, 없으면 null)
export function pickInBox(frames, box) {
  const inside = (p) => {
    const x = mid(p, 7, 8, 0), y = mid(p, 7, 8, 1);
    return x >= box.x && x <= box.x + box.w && y >= box.y && y <= box.y + box.h;
  };
  return frames.map(({ t, people }) => ({ t, p: largest((people || []).filter(inside)) }));
}
const largest = (ps) => ps.reduce((a, p) => (!a || height(p) > height(a) ? p : a), null);

// 상자가 빈 시각: 앞뒤 hold 초 동안 상자 안에 아무도 없고, 상자를 그린 장면과 색이 scene 이상 같다(클로즈업 · 관중 화면 건너뛰기)
//  · 카메라 구도가 달라 선수가 상자 밖에 선 투구를 잡으려고 그 시각만 화면 전체를 읽는다(v2 첫 투구, 2026-12-04)
//  · 영상 내내 상자 안에 아무도 없었으면 견줄 평소 크기가 없어 채울 수 없다 → 읽을 시각도 없다(영상 전체를 헛되이 또 읽지 않게)
export function emptyTimes(picked, sceneAt) {
  const seen = picked.filter((f) => f.p).map((f) => f.t);
  if (!seen.length) return [];
  let i = 0;
  return picked.filter(({ t, p }) => {
    while (i < seen.length && seen[i] < t - R.empty.hold) i++;
    const alone = i === seen.length || seen[i] > t + R.empty.hold;
    return !p && alone && sceneAt(t) >= R.empty.scene;
  }).map((f) => f.t);
}

// 화면 전체에서 읽은 장면 full [{ t, people }] 로 빈 칸을 채운다: 평소 상자 안 선수 크기의 1/size ~ size 배 중 가장 큰 사람
//  · 시각은 0.1초 칸으로 맞춘다(연구 도구 score.py fallback 의 round(t, 1))
export function fillEmpty(picked, full) {
  const sizes = picked.filter((f) => f.p).map((f) => height(f.p));
  if (!sizes.length) return picked;
  const med = median(sizes), byT = new Map(full.map((f) => [tenth(f.t), f.people || []]));
  const fits = (p) => height(p) >= med / R.empty.size && height(p) <= med * R.empty.size;
  return picked.map((f) => (f.p || !byT.has(tenth(f.t)) ? f : { t: f.t, p: largest(byT.get(tenth(f.t)).filter(fits)) }));
}
const tenth = (t) => Math.round(t * 10);

// 읽은 장면 사이가 hole 초 넘게 빈 시간의 합(초) — 기기가 바쁘면 영상 일부를 못 읽는다
export function unreadOf(frames, duration) {
  const ts = [0, ...frames.map((f) => f.t), duration];
  return ts.slice(1).reduce((sum, t, i) => (t - ts[i] > R.hole ? sum + t - ts[i] : sum), 0);
}

// 시각들 → 이어진 것끼리 묶은 읽을 구간들 [{ from, to }] (0.1초 칸)
export function windowsOf(times) {
  const out = [];
  for (const k of [...new Set(times.map(tenth))].sort((a, b) => a - b)) {
    const w = out[out.length - 1];
    if (w && k - w.k1 <= 1) w.k1 = k; else out.push({ k0: k, k1: k });
  }
  return out.map((w) => ({ from: w.k0 / 10, to: w.k1 / 10 }));
}

// 촘촘히 다시 읽은 장면 dense 로 그 구간(windows)의 장면을 바꾼다
//  · 다시 읽다 끊겨 빈 0.1초 칸은 처음 읽은 장면을 그대로 둔다(지우면 그 투구가 통째로 사라진다)
export function spliceDense(picked, dense, windows) {
  const reread = new Set(dense.map((f) => tenth(f.t)));
  const inWin = (t) => windows.some((w) => t >= w.from - 1e-6 && t <= w.to + 1e-6);
  const replaced = ({ t }) => reread.has(tenth(t)) && inWin(t);
  return picked.filter((f) => !replaced(f)).concat(dense).sort((a, b) => a.t - b.t);
}

// ── 같은 사람으로 잇기 · 빠르기 ─────────────────────────────────
// link.gapS 초 넘게 안 보이면 끊는다(한 장면만 놓쳐도 끊으면 그 한 장면이 기기마다 달라 투구를 놓쳤다)
export function tracksOf(picked, A) {
  const tracks = [];
  let live = null, prev = null;
  for (const { t, p } of picked) {
    const e = p && extent(p, A);
    if (!e || e.h <= 0) continue;
    if (prev !== null && t - prev > R.link.gapS + 1e-6) live = null;
    prev = t;
    if (!live || !linked(live.at, e)) { live = { pts: [] }; tracks.push(live); }
    live.pts.push({ t, p }); live.at = e;
  }
  return tracks;
}
function extent(p, A) {
  const pts = [0, 1, 2, 7, 8, 9, 10, 11, 12].map((i) => p[i]);
  const xs = pts.map((q) => q[0] * A), ys = pts.map((q) => q[1]);
  const top = Math.min(...ys), bottom = Math.max(...ys);
  return { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (top + bottom) / 2, h: bottom - top };
}
function linked(a, b) {
  const ratio = b.h / a.h;
  return Math.hypot(a.x - b.x, a.y - b.y) <= R.link.reach * a.h && ratio > 1 / R.link.size && ratio < R.link.size;
}

// 한 사람의 보인 장면들 [{ t, p, L }] (L = 앞뒤 nearL 초 몸통 길이의 가운데 값)
function seenOf(track, A) {
  const seen = track.pts.map((f) => ({ ...f, L0: torso(f.p, A) })).filter((f) => f.L0);
  let from = 0, to = 0;   // seen[from] ~ seen[to - 1] 이 앞뒤 nearL 초(시각 순이라 앞으로만 민다 — 장면마다 전부 훑으면 긴 영상에서 화면이 멈춘다)
  return seen.map((f) => {
    while (f.t - seen[from].t > R.nearL) from++;
    while (to < seen.length && seen[to].t - f.t <= R.nearL) to++;
    return { ...f, L: median(seen.slice(from, to).map((o) => o.L0)) };
  });
}
// pairMax 초 안 · minGap 초 넘게 떨어진 두 장면 쌍(몸통 길이가 sizeMin~sizeMax 인 것만)
function* pairsOf(seen) {
  for (let i = 0; i < seen.length; i++) {
    for (let k = i + 1; k < seen.length; k++) {
      const dt = seen[k].t - seen[i].t;
      if (dt > R.pairMax) break;
      const L = (seen[i].L + seen[k].L) / 2;
      if (dt < R.minGap - 1e-6 || L < R.sizeMin || L > R.sizeMax) continue;
      yield { a: seen[i], b: seen[k], L, t: (seen[i].t + seen[k].t) / 2 };
    }
  }
}
const wristSpeed = (a, b, w, L, A) => Math.hypot((b.p[w][0] - a.p[w][0]) * A, b.p[w][1] - a.p[w][1]) / (b.t - a.t) / L;
// 두 손목 중 빠른 쪽(두 장면 모두 vis 이상 보인 손목만) · 없으면 -Infinity(가만히 있는 0 과 다르다 — 어떤 문턱도 못 넘는다)
function armSpeed({ a, b, L }, A, vis) {
  const wrists = [5, 6].filter((w) => Math.min(a.p[w][2], b.p[w][2]) >= vis);
  return Math.max(...wrists.map((w) => wristSpeed(a, b, w, L, A)));
}

// ── 모양 규칙: 투구 · 스윙 ──────────────────────────────────────
// 한 무릎 들기: 몸통이 서 있고, 든 무릎이 골반 가까이 · 디딤 발목은 무릎보다 아래로 곧게
function lifted(p, L) {
  const P = R.pitch, hy = mid(p, 7, 8, 1);
  if ((hy - mid(p, 1, 2, 1)) / L < P.upright) return false;
  return [[9, 12, 10], [10, 11, 9]].some(([k, a, o]) => shown(p, k, a, o)
    && (p[k][1] - hy) / L <= P.kneeUp && (p[a][1] - p[k][1]) / L >= P.stand
    && (p[a][1] - hy) / L >= P.standHip && (p[o][1] - hy) / L >= P.standKnee);
}
const gripOf = (p, L, A) => Math.hypot((p[5][0] - p[6][0]) * A, p[5][1] - p[6][1]) / L;
function sidewaysOf(a, b, A) {
  const dx = Math.abs(mid(b.p, 5, 6, 0) - mid(a.p, 5, 6, 0)) * A, dy = Math.abs(mid(b.p, 5, 6, 1) - mid(a.p, 5, 6, 1));
  return dx / Math.max(dy, 1e-6);
}

// 스윙: 두 손목이 붙어(grip) 함께 fast 이상 · 위아래보다 옆으로 · 발목까지 보임
function swingSpeed(pair, A) {
  const { a, b, L } = pair;
  if (!shown(a.p, 5, 6, 11, 12) || !shown(b.p, 5, 6)) return 0;
  if (gripOf(a.p, L, A) > R.swing.grip || gripOf(b.p, L, A) > R.swing.grip) return 0;
  const both = Math.min(wristSpeed(a, b, 5, L, A), wristSpeed(a, b, 6, L, A));
  return both >= R.fast && sidewaysOf(a, b, A) >= R.swing.sideways ? both : 0;
}

// tracks → 맞은 순간들 [{ t, end, speed, L, kind: 'P' 투구 | 'S' 스윙 }] (시각 순)
//  · t = 견준 두 장면의 가운데(판정은 이것으로) · end = 뒤 장면(화면에 보여 줄 시각)
//  · 투구 = 무릎 들기 뒤 liftTo 초 안에, 들었던 자리에서 몸통 reach 배 안에서 손목 fast 이상
export function shapeHits(tracks, A) {
  const lifts = [], arms = [], hits = [];
  for (const track of tracks) {
    const seen = seenOf(track, A);
    if (seen.length < 3) continue;
    for (const f of seen) if (lifted(f.p, f.L)) lifts.push({ t: f.t, at: hipAt(f.p, A) });
    for (const pair of pairsOf(seen)) {
      const arm = armSpeed(pair, A, R.vis);
      if (arm >= R.fast) arms.push({ t: pair.t, end: pair.b.t, speed: arm, L: pair.L, at: hipAt(pair.b.p, A) });
      const swing = swingSpeed(pair, A);
      if (swing) hits.push({ t: pair.t, end: pair.b.t, speed: swing, L: pair.L, kind: 'S' });
    }
  }
  const P = R.pitch;
  for (const arm of arms) {
    const after = (l) => arm.t - l.t >= 0 && arm.t - l.t <= P.liftTo
      && Math.hypot(arm.at[0] - l.at[0], arm.at[1] - l.at[1]) <= P.reach * arm.L;
    if (lifts.some(after)) hits.push({ t: arm.t, end: arm.end, speed: arm.speed, L: arm.L, kind: 'P' });
  }
  return hits.sort(byTime);
}
const byTime = (a, b) => a.t - b.t || a.speed - b.speed;

// 빠르기만: 손목이 fast 이상인 순간들(후보 · 다시 읽을 곳)
export function speedHits(tracks, A, fast) {
  const hits = [];
  for (const track of tracks) {
    const seen = seenOf(track, A);
    if (seen.length < 3) continue;
    for (const pair of pairsOf(seen)) {
      const arm = armSpeed(pair, A, R.cand.vis);
      if (arm >= fast) hits.push({ t: pair.t, end: pair.b.t, speed: arm, L: pair.L, kind: 'P' });
    }
  }
  return hits.sort(byTime);
}

// 맞은 순간들 → 묶음들. gap 초 안이면 한 묶음, 한 묶음은 maxLen 초까지
export function momentsOf(hits, maxLen = R.maxLen) {
  const out = [];
  for (const h of hits) {
    const m = out[out.length - 1];
    if (m && h.t - m[m.length - 1].t < R.gap && h.t - m[0].t < maxLen) m.push(h);
    else out.push([h]);
  }
  return out;
}
const peakOf = (m) => m.reduce((a, h) => (h.speed > a.speed ? h : a), m[0]);

// 다시 읽을 곳: 손목 최고가 near.low 이상 fast 미만인 묶음의 가장 빠른 때 ±half 초
//  · 여기서만 묶음 길이 제한 없이 묶는다(채점한 판 mkhyb.py 와 같다 — 2초로 자르면 다시 읽는 양 +2% → +4% · 지울 후보 38 → 42)
export function nearWindows(picked, A) {
  const ms = momentsOf(speedHits(tracksOf(picked, A), A, R.near.low), Infinity);
  const wins = ms.map(peakOf).filter((b) => b.speed < R.fast)
    .map((b) => ({ from: Math.max(0, b.t - R.near.half), to: b.t + R.near.half }));
  return mergeWindows(wins);
}
// 겹치는 구간은 하나로(같은 장면을 두 번 읽지 않게)
function mergeWindows(wins) {
  const out = [];
  for (const w of wins.slice().sort((a, b) => a.from - b.from)) {
    const last = out[out.length - 1];
    if (last && w.from <= last.to) last.to = Math.max(last.to, w.to); else out.push({ ...w });
  }
  return out;
}

// ── 확실 · 후보 ────────────────────────────────────────────────
// picked [{ t, p }] · sceneAt(t) = 상자를 그린 장면과 색이 같은 정도 → { sure, cand } 각각 [{ at(화면에 보여 줄 시각), start, kind }] (시각 순)
//  · 확실: 모양 규칙 묶음 중 앞뒤 win 초 절반 넘게 선수가 보이고 · 몸이 평소보다 size 배 넘게 크지 않고 · 같은 장면
//  · 후보: 확실에서 apart 초 밖인 손목 cand.fast 이상 순간들의 묶음 · 몸 크기가 평소 근처 · 무릎이 보임 · 같은 장면
//    고른 시각이 확실과 pad 초 안이면 같은 순간이라 뺀다(긴 투구에서 같은 시각이 확실 · 후보 두 버튼으로 나왔다)
export function judge(picked, A, sceneAt) {
  const Ls = picked.filter((f) => f.p).map((f) => torso(f.p, A)).filter(Boolean);
  if (!Ls.length) return { sure: [], cand: [] };
  const med = median(Ls), tracks = tracksOf(picked, A);
  const arms = speedHits(tracks, A, 0);   // 가만히 있는 팔도 넣는다(안 보인 손목만 빠진다)
  const asMoment = (m, lateCost) => ({ at: showAt(m, arms, lateCost), start: m[0].t, kind: peakOf(m).kind });
  const shapes = momentsOf(shapeHits(tracks, A));
  const sure = shapes.filter((m) => isSure(m, picked, med, sceneAt))
    .map((m) => asMoment(m, peakOf(m).kind === 'P' ? 0 : R.time.early));
  // 확실 근처는 묶기 전에 순간마다 뺀다(묶음째 빼면 바로 다음 투구까지 같이 빠진다 — v8 140.7, 앞 투구와 3.6초)
  const far = (h) => !sure.some((s) => Math.abs(h.t - s.start) <= R.cand.apart);
  const cand = momentsOf(speedHits(tracks, A, R.cand.fast).filter(far))
    .filter((m) => isCand(m, picked, A, med, sceneAt)).map((m) => asMoment(m, R.time.early));
  return { sure: toShow(sure), cand: toShow(cand).filter((c) => !sure.some((s) => Math.abs(c.at - s.at) <= R.time.pad)) };
}
// 보여 줄 목록: 겹친 것을 빼고 at 순으로(묶음이 시작한 순서와 at 순서가 다를 수 있다)
const toShow = (moments) => moments.filter(lastAt).sort((a, b) => a.at - b.at);
// 긴 동작이 묶음 둘로 나뉘어 같은 시각을 가리키면 하나만, 시작이 그 순간에 가까운 뒤의 것을 남긴다(같은 버튼이 두 개 나오지 않게)
const lastAt = (m, i, all) => m.at !== all[i + 1]?.at;

// 화면에 보여 줄 시각: 팔이 한동안 빠른 때(릴리스 · 임팩트)
//  · 가장 빠른 한 쌍으로 고르면 손목을 한 장면 잘못 짚은 곳이나 던진 뒤의 팔을 골랐다
//    (정답 178곳 × 자세 네 벌: 0.5초 안 83% → 93%, 1초 넘게 어긋남 59 → 20곳, 2026-12-08)
//  · 무릎을 들고 던진 투구는 묶음 어디서든 고르고, 나머지(스윙 · 후보)는 앞쪽을 먼저 본다(lateCost)
//    — 스윙은 묶음의 맨 앞이고, 뒤는 방망이를 거두거나 달리는 팔이다
//  · 두 장면의 가운데가 아니라 뒤 장면 시각: 가운데로 잡으면 누른 순간에 스윙 직전 자세가 나왔다(scan.js verifyMoment 와 같은 까닭)
function showAt(m, arms, lateCost) {
  const T = R.time, from = m[0].t - T.pad, to = m[m.length - 1].t + T.pad;
  const near = arms.filter((h) => h.t >= from - 4 * T.width && h.t <= to + 4 * T.width);
  let best = null;
  for (const h of near) {
    if (h.t < from || h.t > to) continue;
    const speed = speedAround(near, h.end) - lateCost * (h.end - m[0].t);
    if (!best || speed > best.speed) best = { at: h.end, speed };
  }
  return best.at;
}
// 시각 t 둘레의 손목 빠르기(가까울수록 무겁게 잰 평균) · 무게에 1 을 더해 장면 한둘만 있는 곳이 이기지 않게 한다
function speedAround(arms, t) {
  let sum = 0, weight = 1;
  for (const h of arms) {
    const w = Math.exp(-((h.t - t) ** 2) / (2 * R.time.width ** 2));
    sum += w * Math.min(h.speed, R.time.cap);
    weight += w;
  }
  return sum / weight;
}

function isSure(m, picked, med, sceneAt) {
  const b = peakOf(m), S = R.sure;
  const win = picked.filter((f) => Math.abs(f.t - b.t) <= S.win);
  const seen = win.filter((f) => f.p).length / Math.max(win.length, 1);
  return seen >= S.seen && b.L / med <= S.size && sceneAt(b.t) >= S.scene;
}
// 몸 크기 · 무릎은 묶음 전체와 앞뒤 win 초로 본다(가장 빠른 한 순간만 보면 그 순간이 기기마다 달라 결과가 갈린다)
function isCand(m, picked, A, med, sceneAt) {
  const b = peakOf(m), C = R.cand, from = m[0].t - C.win, to = m[m.length - 1].t + C.win;
  const near = picked.filter((f) => f.p && f.t >= from && f.t <= to).map((f) => f.p);
  const Ls = near.map((p) => torso(p, A)).filter(Boolean);
  const size = (Ls.length ? median(Ls) : b.L) / med;
  const knee = near.filter((p) => Math.min(p[9][2], p[10][2]) >= R.vis).length / Math.max(near.length, 1);
  return size >= 1 / C.size && size <= C.size && knee >= C.knee && sceneAt(b.t) >= C.scene;
}

// ── 장면 같음 ─────────────────────────────────────────────────
// 96×54 로 줄인 화면의 색 분포(HSV 16 · 4 · 4 칸, 연구 도구 scene.py 와 같은 칸) — 리플레이 · 클로즈업 · 다른 카메라를 가른다
export const SCENE_W = 96, SCENE_H = 54;
export function histOf(rgba) {
  const bins = new Float64Array(256);
  for (let i = 0; i < rgba.length; i += 4) {
    const [h, s, v] = hsv(rgba[i], rgba[i + 1], rgba[i + 2]);
    bins[((h * 16) >> 8) * 16 + ((s * 4) >> 8) * 4 + ((v * 4) >> 8)] += 1;
  }
  const n = rgba.length / 4;
  return bins.map((c) => c / n);
}
// PIL 의 RGB → HSV 와 같은 값(0~255)
function hsv(r, g, b) {
  const max = Math.max(r, g, b), min = Math.min(r, g, b), c = max - min;
  if (!c) return [0, 0, max];
  const rc = (max - r) / c, gc = (max - g) / c, bc = (max - b) / c;
  const h6 = r === max ? bc - gc : g === max ? 2 + rc - bc : 4 + gc - rc;
  const h = ((h6 / 6 + 1) % 1);
  return [Math.floor(h * 255), Math.floor((c / max) * 255), max];
}
// 두 색 분포가 겹치는 정도 0~1 (한쪽이 없으면 1 — 장면을 가르지 않는다)
export const sameScene = (a, b) => (a && b ? a.reduce((s, x, i) => s + Math.min(x, b[i]), 0) : 1);

let tiny = null;
// 영상 요소 · 풀린 프레임 → 색 분포
export function sceneOf(img) {
  if (!tiny) {
    const c = Object.assign(document.createElement('canvas'), { width: SCENE_W, height: SCENE_H });
    tiny = c.getContext('2d', { willReadFrequently: true });
  }
  tiny.drawImage(img, 0, 0, SCENE_W, SCENE_H);
  return histOf(tiny.getImageData(0, 0, SCENE_W, SCENE_H).data);
}

// 장면들의 색 분포 [{ t, hist }] · 기준 ref → sceneAt(t): 가장 가까운 장면의 같음
export function sceneTrack(samples, ref) {
  const pts = samples.map((s) => ({ t: s.t, v: sameScene(s.hist, ref) })).sort((a, b) => a.t - b.t);
  return (t) => {
    let lo = 0, hi = pts.length - 1;
    if (hi < 0) return 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (pts[m].t <= t) lo = m; else hi = m; }
    return Math.abs(pts[lo].t - t) <= Math.abs(pts[hi].t - t) ? pts[lo].v : pts[hi].v;
  };
}
