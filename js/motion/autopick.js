// 자동 선수 고르기 — 「선수 고르기」 네모를 안 그렸는데 한 화면에 여러 사람이 보이면, 모드에 맞는 사람을 골라 네모를 정한다
//  · 네모가 없으면 엔진이 프레임마다 가장 크게 잡히는 사람을 따로 골라, 중계 영상에서는 프레임마다 다른 사람이 섞였다
//  · people = 한 프레임에서 찾은 사람들의 관절 목록(화면 전체 비율 0~1 · 같은 사람이 여러 번 있어도 된다 — pose.js findPeople). aspect = 화면 가로/세로
//  · 규칙(포수 = 쪼그려 앉은 사람)
//      포수가 보이면: 타자 = 포수 옆에 선 사람, 투수 = 포수 무리(포수 · 타자 · 심판) 밖에 선 사람. 못 찾으면 고르지 않는다
//      포수가 안 보이면: 두 모드 모두 가장 크게 찍힌 선 사람(연습 영상 · 옆에서 찍은 투구 영상은 대개 이렇다)
//  · 한 사람뿐이면 고르지 않는다(-1) — 네모 없이 읽던 그대로
//  · 아직 실제 중계(가운데 외야 카메라) 영상으로는 확인하지 못했다. 틀리면 「선수 다시 고르기」로 바로잡는다
import { pickRegion } from './view.js?v=3';

const BODY_JOINTS = [0, 11, 12, 23, 24, 25, 26, 27, 28];   // 코 · 어깨 · 골반 · 무릎 · 발목 (track.js 와 같다)
const CORE_JOINTS = [11, 12, 23, 24];                      // 이 관절이 보여야 사람으로 친다
const LEG_JOINTS = [25, 26, 27, 28];                       // 쪼그려 앉았는지는 무릎 · 발목이 보일 때만 따진다(잘린 다리는 짐작이라 짧게 나온다)
const MIN_VISIBLE = 0.5;     // 어깨 · 골반이 이만큼 보이지 않으면(화면 앞 머리 · 잘린 사람) 빼 둔다
const MIN_HEIGHT = 0.04;     // 화면 높이 대비 이보다 작으면 엉뚱한 인식으로 본다
const CROUCH_LEG = 1.15;     // 골반 → 발 높이가 몸통(어깨 → 골반)의 이 배수보다 작으면 쪼그려 앉은 것(선 사람은 1.5 넘게)
const NEAR_X = 4;            // 포수 무리 = 포수와 가로로 몸통 길이의 이 배수 안
const NEAR_Y = 2;            //          발 높이 차이가 몸통 길이의 이 배수 안
const SAME_REACH = 0.6;      // 가운데끼리 몸통 길이의 이 배수 안이면 같은 사람(화면 조각마다 한 번씩 찾힌 것)
const BESIDE_X = 1.2;        // 포수 바로 뒤(심판)가 아니라 옆(타자) = 가로로 몸통 길이의 이 배수 넘게 떨어짐
const BOX_SIZE = 1.4;        // 네모 높이 = 고른 사람 키의 이 배수(투구 · 스윙 중 팔다리가 나가도 남게)
const BOX_WIDE = 1.6;        // 네모 너비 = 네모 높이의 이 배수(같은 화소 길이로) — 앞으로 내딛는 발 · 팔이 들어가게

const avg = (a, b) => (a + b) / 2;

// 한 사람의 몸 → { x(가운데, 화면 높이 단위), top, feet, height, torso, crouched } · 사람으로 치지 않으면 null
export function bodyOf(lm, aspect) {
  const seen = (i) => lm[i] && (lm[i].visibility ?? 1) >= MIN_VISIBLE;
  if (!lm || !CORE_JOINTS.every(seen)) return null;
  const pts = BODY_JOINTS.map((i) => lm[i]).filter(Boolean);
  const xs = pts.map((p) => p.x * aspect), ys = pts.map((p) => p.y);
  const top = Math.min(...ys), feet = Math.max(lm[27].y, lm[28].y);
  const hip = avg(lm[23].y, lm[24].y), torso = hip - avg(lm[11].y, lm[12].y);
  if (!(torso > 0) || Math.max(...ys) - top < MIN_HEIGHT) return null;
  return {
    x: avg(Math.min(...xs), Math.max(...xs)), top, feet, height: Math.max(...ys) - top, torso,
    crouched: LEG_JOINTS.every(seen) && feet - hip < CROUCH_LEG * torso,
  };
}

const nearCatcher = (b, c) => Math.abs(b.x - c.x) < NEAR_X * c.torso && Math.abs(b.feet - c.feet) < NEAR_Y * c.torso;
const besideCatcher = (b, c) => Math.abs(b.x - c.x) >= BESIDE_X * c.torso;

// 같은 사람이 여러 번 찾혔으면 가장 크게 잡힌 하나만 남긴다(조각 경계에 걸려 잘린 쪽은 작다) → 번호 목록
// 머리 쪽이나 발 쪽 어느 한 끝이 맞으면 같은 사람(조각 경계에 걸리면 다른 끝이 잘려 짧게 잡힌다)
const same = (a, b) => {
  const reach = SAME_REACH * Math.max(a.torso, b.torso);
  return Math.abs(a.x - b.x) < reach && (Math.abs(a.top - b.top) < reach || Math.abs(a.feet - b.feet) < reach);
};
function distinct(list, bodies) {
  const kept = [];
  for (const i of [...list].sort((a, b) => bodies[b].height - bodies[a].height)) {
    if (!kept.some((k) => same(bodies[k], bodies[i]))) kept.push(i);
  }
  return kept;
}

// 번호 목록 중 가장 크게 찍힌 사람 → 번호 | -1
const tallest = (list, bodies) => list.reduce((best, i) => (best < 0 || bodies[i].height > bodies[best].height ? i : best), -1);

// 모드에 맞는 사람의 번호 → -1 이면 고르지 않는다. mode = 'bat' | 'pitch'
export function pickPlayer(people, mode, aspect) {
  const bodies = people.map((lm) => bodyOf(lm, aspect));
  const found = distinct(bodies.map((b, i) => i).filter((i) => bodies[i]), bodies);
  if (found.length < 2) return -1;
  const standing = found.filter((i) => !bodies[i].crouched);
  const catcher = found.filter((i) => bodies[i].crouched).sort((a, b) => bodies[b].torso - bodies[a].torso)[0];
  if (catcher === undefined) return tallest(standing, bodies);
  const c = bodies[catcher], near = standing.filter((i) => nearCatcher(bodies[i], c));
  if (mode === 'bat') return tallest(near.filter((i) => besideCatcher(bodies[i], c)), bodies);
  return tallest(standing.filter((i) => !near.includes(i)), bodies);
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
export function autoRegion(people, mode, aspect) {
  const i = pickPlayer(people, mode, aspect);
  const region = i >= 0 ? regionAround(people[i], aspect) : null;
  return region ? { region, index: i } : null;
}
