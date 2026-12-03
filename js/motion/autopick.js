// 자동 선수 고르기 — 「선수 고르기」 네모를 안 그렸는데 한 화면에 여러 사람이 보이면, 가장 크게 찍힌 사람을 골라 네모를 정한다
//  · 네모가 없으면 엔진이 프레임마다 가장 크게 잡히는 사람을 따로 골라, 여러 사람이 나오는 영상에서는 프레임마다 다른 사람이 섞였다
//    → 구간 첫 프레임에서 고른 사람 둘레로 네모를 정해 끝까지 그 사람만 따라간다(pose.js samplePoses · track.js selectTrack)
//  · people = 한 프레임에서 찾은 사람들의 관절 목록(화면 전체 비율 0~1 · 같은 사람이 여러 번 있어도 된다 — pose.js findPeople). aspect = 화면 가로/세로
//  · 한 사람뿐이면 고르지 않는다(-1) — 네모 없이 읽던 그대로
//  · 역할(투수 · 타자)로 고르지 않는 까닭: 「포수 = 쪼그려 앉은 사람 → 그 옆이 타자, 무리 밖이 투수」 규칙을 실제 영상 10개로 재 보니
//    다리를 든 · 내딛은 투수도 쪼그렸다고 잡혀 투수 모드에서 옆 구경꾼을 고른 영상이 있었다(2026-12-03). 그래서 크기만 본다
import { pickRegion } from './view.js?v=3';

const BODY_JOINTS = [0, 11, 12, 23, 24, 25, 26, 27, 28];   // 코 · 어깨 · 골반 · 무릎 · 발목 (track.js 와 같다)
const CORE_JOINTS = [11, 12, 23, 24];                      // 이 관절이 보여야 사람으로 친다
const MIN_VISIBLE = 0.5;     // 어깨 · 골반이 이만큼 보이지 않으면(화면 앞 머리 · 잘린 사람) 빼 둔다
const MIN_HEIGHT = 0.04;     // 화면 높이 대비 이보다 작으면 엉뚱한 인식으로 본다
const SAME_REACH = 0.6;      // 가운데 · 머리 · 발이 모두 몸통 길이의 이 배수 안이면 같은 사람(화면 조각마다 한 번씩 찾힌 것)
const EDGE = 0.02;           // 조각 가장자리에서 이 안(조각 비율)에 관절이 있으면 잘린 사람으로 보고 뺀다(화면 전체로 찾은 쪽이 있다)
const BOX_SIZE = 1.4;        // 네모 높이 = 고른 사람 키의 이 배수(투구 · 스윙 중 팔다리가 나가도 남게)
const BOX_WIDE = 2;          // 네모 너비 = 네모 높이의 이 배수(같은 화소 길이로) — 앞으로 내딛는 발 · 팔이 들어가게

const avg = (a, b) => (a + b) / 2;

// 조각 안에 몸이 다 들어왔는가(관절 좌표가 조각 기준 0~1). 걸친 사람은 머리 · 다리를 짐작해 엉뚱한 자리에 다른 사람처럼 나온다
export const wholeIn = (lm) => BODY_JOINTS.every((i) => lm[i] && lm[i].x > EDGE && lm[i].x < 1 - EDGE && lm[i].y > EDGE && lm[i].y < 1 - EDGE);

// 한 사람의 몸 → { x(가운데, 화면 높이 단위), top, feet, height, torso } · 사람으로 치지 않으면 null
//  · x · 키는 안 보이는 관절(엔진이 짐작한 자리)까지 넣어 잰다
export function bodyOf(lm, aspect) {
  const seen = (i) => lm[i] && (lm[i].visibility ?? 1) >= MIN_VISIBLE;
  if (!lm || !CORE_JOINTS.every(seen)) return null;
  const pts = BODY_JOINTS.map((i) => lm[i]).filter(Boolean);
  const xs = pts.map((p) => p.x * aspect), ys = pts.map((p) => p.y);
  const top = Math.min(...ys), height = Math.max(...ys) - top;
  const torso = avg(lm[23].y, lm[24].y) - avg(lm[11].y, lm[12].y);
  if (!(torso > 0) || height < MIN_HEIGHT) return null;
  return { x: avg(Math.min(...xs), Math.max(...xs)), top, feet: Math.max(lm[27].y, lm[28].y), height, torso };
}

// 가운데 · 머리 · 발이 모두 맞아야 같은 사람 — 앞뒤로 겹쳐 선 두 사람은 머리나 발 높이가 다르다
const same = (a, b) => {
  const reach = SAME_REACH * Math.max(a.torso, b.torso);
  return Math.abs(a.x - b.x) < reach && Math.abs(a.top - b.top) < reach && Math.abs(a.feet - b.feet) < reach;
};

// 같은 사람이 여러 번 찾혔으면 가장 크게 잡힌 하나만 남긴다 → 번호 목록(큰 사람부터)
function distinct(list, bodies) {
  const kept = [];
  for (const i of [...list].sort((a, b) => bodies[b].height - bodies[a].height)) {
    if (!kept.some((k) => same(bodies[k], bodies[i]))) kept.push(i);
  }
  return kept;
}

// 가장 크게 찍힌 사람의 번호 → -1 이면 고르지 않는다(사람이 둘 미만)
export function pickPlayer(people, aspect) {
  const bodies = people.map((lm) => bodyOf(lm, aspect));
  const found = distinct(bodies.map((b, i) => i).filter((i) => bodies[i]), bodies);
  return found.length < 2 ? -1 : found[0];
}

// 고른 사람을 감싸는 선수 고르기 네모(화면 비율 { x, y, w, h }). 화면을 넘으면 view.js pickRegion 이 안으로 들인다
export function regionAround(lm, aspect) {
  const b = bodyOf(lm, aspect);
  if (!b) return null;
  const h = b.height * BOX_SIZE, w = h * BOX_WIDE;   // 둘 다 화면 높이 단위
  const cx = b.x, cy = b.top + b.height / 2;
  const a = { x: (cx - w / 2) / aspect, y: cy - h / 2 }, z = { x: (cx + w / 2) / aspect, y: cy + h / 2 };
  return pickRegion(a, z, aspect, 0);
}

// 한 프레임의 사람들 → { region, index } | null(고르지 않음)
export function autoRegion(people, aspect) {
  const i = pickPlayer(people, aspect);
  const region = i >= 0 ? regionAround(people[i], aspect) : null;
  return region ? { region, index: i } : null;
}
