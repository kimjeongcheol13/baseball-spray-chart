// 자동 선수 고르기 — 「선수 고르기」 네모를 안 그렸는데 한 화면에 여러 사람이 보이면, 선수를 골라 네모를 정한다
//  · 타격: 구간 첫 프레임에서 가장 크게 찍힌 사람(방망이를 쥔 사람 먼저, autoRegion) · 투구: 구간을 여러 번 보고 크게 움직인 사람(pickMover)
//  · 네모가 없으면 엔진이 프레임마다 가장 크게 잡히는 사람을 따로 골라, 여러 사람이 나오는 영상에서는 프레임마다 다른 사람이 섞였다
//    → 고른 사람 둘레로 네모를 정해 끝까지 그 사람만 따라간다(pose.js samplePoses · track.js selectTrack)
//  · people = 한 프레임에서 찾은 사람들의 관절 목록(화면 전체 비율 0~1 · 같은 사람이 여러 번 있어도 된다 — pose.js findPeople). aspect = 화면 가로/세로
//  · 한 사람뿐이면 고르지 않는다(-1) — 네모 없이 읽던 그대로. 멀리서 찍은 타격 영상만 혼자여도 고른다(farBatter)
//  · 역할(투수 · 타자)로 고르지 않는 까닭: 「포수 = 쪼그려 앉은 사람 → 그 옆이 타자, 무리 밖이 투수」 규칙을 실제 영상 10개로 재 보니
//    다리를 든 · 내딛은 투수도 쪼그렸다고 잡혀 투수 모드에서 옆 구경꾼을 고른 영상이 있었다(2026-12-03). 그래서 역할은 안 본다
//    단, 포수 뒤 경기 영상은 「카메라 앞에서 등진 채 안 움직인 사람」 대신 「멀리서 카메라를 보는 사람」을 고른다(behindPlate · farPitcher) — 보는 방향은 역할이 아니라 자리다
import { pickRegion } from './view.js?v=12';
import { GRIP_GAP } from './rules.js?v=16';
import { facesCamera, squatting } from './landmarks.js?v=10';

const BODY_JOINTS = [0, 11, 12, 23, 24, 25, 26, 27, 28];   // 코 · 어깨 · 골반 · 무릎 · 발목 (track.js 와 같다)
const CORE_JOINTS = [11, 12, 23, 24];                      // 이 관절이 보여야 사람으로 친다
const MIN_VISIBLE = 0.5;     // 어깨 · 골반이 이만큼 보이지 않으면(화면 앞 머리 · 잘린 사람) 빼 둔다
const MIN_HEIGHT = 0.04;     // 화면 높이 대비 이보다 작으면 엉뚱한 인식으로 본다
const SAME_REACH = 0.6;      // 가운데 · 머리 · 발이 모두 몸통 길이의 이 배수 안이면 같은 사람(화면 조각마다 한 번씩 찾힌 것)
const EDGE = 0.02;           // 조각 가장자리에서 이 안(조각 비율)에 관절이 있으면 잘린 사람으로 보고 뺀다(화면 전체로 찾은 쪽이 있다)
const GRIP_HIGH = 0.3;       // 타격: 방망이를 쥔 손 = 두 손목이 모이고(GRIP_GAP, rules.js) 두 손목 가운데가 어깨(0) → 골반(1) 사이의 이 위치보다 위(가슴 위) — 차렷 · 무릎 짚은 손은 0.6~1.0
const STAND_LEGS = 0.8;      //  · 다시 볼 때는 선 사람만: 골반 → 발목 높이가 몸통(어깨 → 골반)의 이 배수 넘게 — 쥔 타자 1.1~1.5, 꿇어앉은 포수 0.45 · 잘못 잡힌 조각 0.07
const NEAR_FIRST = 0.4;      //  · 키가 처음 본 주인공의 이 배수 넘게 — 제대로 바뀐 타자 3명 0.45~0.92, 두 손을 모으고 선 먼 투수는 0.37 (2026-12-15)
const PLAYER_MIN = 0.2;      // 타격: 다리가 화면 안인 사람을 고를 최소 키(화면 높이 비율) — 그보다 작은 먼 투수 · 야수는 안 고른다. 타자는 0.28~0.33 이었다
const NEAR_CAMERA = 0.9;     // batterRegion: 발이 화면 높이의 이 아래면 카메라 바로 앞 사람
const BEHIND_SIZE = 0.6;     // behind: 앞사람 키가 뒷사람의 이 배수 넘을 때만 앞사람으로 친다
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

// 타격: 다리가 화면 안에 다 들어온 사람 중 가장 크게 찍힌 사람의 번호 → -1 이면 고르지 않는다(사람이 둘 미만)
//  · 다리가 화면 밖으로 잘린 사람은 카메라 바로 앞 사람이다: 포수 뒤에서 찍은 폰 영상에서 심판 · 포수가 타자보다 커서 늘 그들을 골랐다
//    → 다리가 화면 안이고 키가 PLAYER_MIN 넘는 사람이 있으면 그중에서 고른다(소프트볼 영상 6곳 중 5곳 타자, 나머지 1곳은 타자가 가려 예전처럼 포수)
//      이 규칙만으로는 타격 영상 172장면 중 이 영상만 바뀌었다(시연 · 옆 · 60fps · 폰 영상)
//    → 그중 방망이를 쥔 손(holdsBat)인 사람이 있으면 그 사람 — 3루 쪽 폰 영상에서 타자보다 크게 찍힌 심판을 4곳 모두, 코치 · 어른을 2곳 피했다(타격 172장면 중 바뀐 곳 7, 2026-12-14)
//    다 잘렸거나 작으면 예전처럼 가장 큰 사람
//  · 쥔 사람이 없을 때는 다른 사람 머리보다 발이 위인 사람(behind)을 안 고른다 — 포수 뒤 영상에서 다리가 잘린 심판 대신 먼 투수를 골랐다(2026-12-18)
//    쥔 사람을 고를 때는 보지 않는다: 중견수 쪽 중계에서는 타자가 앞의 투수보다 뒤(위)에 서 있다
export function pickPlayer(people, aspect) {
  const bodies = people.map((lm) => bodyOf(lm, aspect));
  const found = distinct(bodies.map((b, i) => i).filter((i) => bodies[i]), bodies);
  if (found.length < 2) return -1;
  const inFrame = found.filter((i) => legsIn(people[i]) && bodies[i].height >= PLAYER_MIN);
  const gripping = inFrame.filter((i) => holdsBat(people[i], aspect));
  if (gripping.length) return gripping[0];
  const front = (list) => list.filter((i) => !behind(bodies[i], bodies));
  return front(inFrame)[0] ?? front(found)[0];
}

// 타격: 처음 본 사람들의 주인공(pickPlayer 가 고른 사람 · 한 사람뿐이면 그 사람)이 방망이를 안 쥐었으면 그 관절 → 다시 본다. 쥐었거나 아무도 없으면 null
//  · 옆에서 찍은 폰 영상의 타자는 작은 조각엔 다 안 들어가고 화면 전체로는 앞의 심판 한 명만 잡혔다 → 중간 조각으로 다시 본다(page-analyze.js)
//  · 다시 보는 것은 이때만 — 중간 조각을 늘 더하면 한 사람 영상(시연 영상 포함)에서도 네모가 생겨 172장면 중 46곳이 바뀌었다
export function notBatter(people, aspect) {
  const i = pickPlayer(people, aspect);
  const main = i >= 0 ? people[i] : people.find((lm) => bodyOf(lm, aspect));
  return main && !holdsBat(main, aspect) ? main : null;
}

// 다시 본 사람들(people) 중 다리가 화면 안 · 키가 PLAYER_MIN · 처음 주인공의 NEAR_FIRST 배 넘고 방망이를 쥔 사람 중 가장 큰 사람의 둘레 네모 → 없으면 null
//  · first = 처음 본 주인공의 관절(notBatter). 그 사람과 같은 자리(가운데 x 가 몸통 길이 안)면 null — 같은 사람을 다르게 잡은 것이라 처음 네모를 그대로 쓴다
//    (막지 않으면 시연 영상 타자2 처럼 같은 타자의 네모만 조금 바뀌어 숫자가 달라졌다)
//  · 카메라 바로 앞 사람(발이 화면 맨 아래 NEAR_CAMERA — 포수 뒤 영상의 심판 · 포수)의 머리보다 발이 위인 사람은 안 고른다(behind)
//    손을 가슴에 모은 세트 자세 투수를 타자로 다시 읽었다(2026-12-18). 중계 화면 3,700여 장면에는 그런 사람 뒤에서 쥔 사람이 없었다
//    (중견수 쪽은 타자가 앞의 투수 뒤에 서지만 투수 발은 화면 맨 아래가 아니다 — 맨 아래 15% 로 넓히면 중계 타자 4곳이 빠졌다)
export function batterRegion(people, aspect, first) {
  const bodies = people.map((lm) => bodyOf(lm, aspect)), was = bodyOf(first, aspect);
  if (!was) return null;
  const apart = (b) => Math.abs(b.x - was.x) > Math.max(b.torso, was.torso);
  const tall = Math.max(PLAYER_MIN, NEAR_FIRST * was.height);
  const fits = (i) => bodies[i].height >= tall && legsIn(people[i]) && standing(people[i]) && holdsBat(people[i], aspect);
  const front = [was, ...bodies].filter((b) => b && b.feet > NEAR_CAMERA);   // 카메라 바로 앞 심판 · 포수
  const ok = bodies.map((b, i) => i).filter((i) => bodies[i] && apart(bodies[i]) && !behind(bodies[i], front) && fits(i));
  if (!ok.length) return null;
  const best = ok.reduce((a, b) => (bodies[b].height > bodies[a].height ? b : a));
  const region = regionAround(people[best], aspect);
  return region ? { region, index: best } : null;
}

// 다른 사람의 머리보다 발이 위에 있다 = 그 사람 뒤 멀리 서 있다(포수 뒤 영상의 투수 · 야수). 타자는 포수 · 심판 옆에 서 발이 그들 머리보다 아래다
//  · 쓰는 곳: 쥔 사람이 없을 때 고르기(pickPlayer) · 다리 잘린 심판 뒤에서 다시 찾기(batterRegion) — 백네트 뒤 영상 3개에서 먼 투수를 타자로 골랐다
//  · 앞사람은 키가 BEHIND_SIZE 배는 돼야 친다: 화면 아래에 작게 잘못 잡힌 뼈대 때문에 타자를 빼지 않게. 가려진 타자는 먼 투수보다 작게(0.20 · 0.25) 잡혔고, 화면 아래 잘못 잡힌 뼈대는 0.5 배였다
const behind = (b, bodies) => bodies.some((o) => o && o.height > BEHIND_SIZE * b.height && b.feet < o.top);

// 서 있다: 골반 → 발목 높이가 몸통 길이의 STAND_LEGS 배 넘게(다리를 접은 포수 · 머리에 잘못 잡힌 작은 뼈대는 아니다)
function standing(lm) {
  const y = (a, b) => (lm[a].y + lm[b].y) / 2;
  return y(27, 28) - y(23, 24) > STAND_LEGS * (y(23, 24) - y(11, 12));
}

// 두 손이 모여 가슴 위에 있다 — 방망이를 쥐고 자세 잡은 타자(옆에 선 심판 · 코치 · 포수는 손이 벌어지거나 아래에 있다)
//  · 손목이 가려져도 엔진이 짐작한 자리를 쓴다 — 짐작한 손목은 대개 아래로 처져 GRIP_HIGH 에서 걸린다
function holdsBat(lm, aspect) {
  if (!lm[15] || !lm[16]) return false;
  const shoulderY = (lm[11].y + lm[12].y) / 2;
  const torso = (lm[23].y + lm[24].y) / 2 - shoulderY;
  if (!(torso > 0)) return false;
  const gap = Math.hypot((lm[15].x - lm[16].x) * aspect, lm[15].y - lm[16].y) / torso;
  const height = ((lm[15].y + lm[16].y) / 2 - shoulderY) / torso;
  return gap < GRIP_GAP && height < GRIP_HIGH;
}
const LEGS = [23, 24, 25, 26, 27, 28];   // 골반 · 무릎 · 발목
const legsIn = (lm) => LEGS.every((i) => lm[i] && lm[i].y < 1 - EDGE && lm[i].x > EDGE && lm[i].x < 1 - EDGE);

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

// 타격 · 멀리서 찍은 영상(shotFromFar): 작게 찍힌 사람들 중 방망이를 쥔 가장 큰 사람 둘레 네모 { region, index } | null
//  · 한 사람뿐이어도 네모를 정한다 — 화면 전체로 읽으면 작은 타자는 찾아 놓고도 놓쳐 「사람을 찾지 못했어요」가 나왔다(2026-12-17)
//  · PLAYER_MIN 은 안 보고, 대신 서 있고 다리까지 보이며 가장 큰 사람의 NEAR_FIRST 배는 되는 사람만(더 멀리 선 투수 · 야수를 뺀다)
//  · 안 쥔 사람은 안 고른다 — 타자가 들어오기 전 장면에서 먼 투수를 타자로 읽었다(2026-12-18)
export function farBatter(people, aspect) {
  const bodies = people.map((lm) => bodyOf(lm, aspect));
  const tall = Math.max(TOO_SMALL, NEAR_FIRST * Math.max(0, ...bodies.map((b) => (b ? b.height : 0))));
  const fits = (i) => bodies[i] && bodies[i].height >= tall && legsIn(people[i]) && standing(people[i]) && holdsBat(people[i], aspect);
  const [index] = people.map((lm, i) => i).filter(fits).sort((a, b) => bodies[b].height - bodies[a].height);
  return index === undefined ? null : { region: regionAround(people[index], aspect), index };
}

// ── 투구: 구간을 여러 번 보고 크게 움직인 사람 ─────────────────────
//  · 한 순간의 크기로는 투수를 못 고른다: 중계에서 투수가 숙이거나 안 찾히면 타자가, 화면이 바뀌기 전이면 클로즈업이, 연습에서는 선 코치가 더 크다
//  · 투수는 다리를 들고 내딛고 팔을 벌려 자세가 크게 바뀌고, 타자 · 포수 · 심판 · 코치는 거의 그대로다 → 크기와 자세 변화를 같이 본다
//  · 값은 중계 · 불펜 · 연습 투구 27개로 정했다. 투수를 고른 수: 구간 시작의 가장 큰 사람 14 → 이 규칙 27(2026-12-07). 값을 정할 때 본 것들이라 새 영상에서는 이보다 낮다
//  · 화면이 바뀐 것은 모른다: 앞 장면과 뒤 장면의 다른 두 사람이 같은 자리 · 같은 크기면 한 사람으로 이어 움직인 것처럼 볼 수 있다
const LOOK_STEP = 0.5;                  // 보는 간격(영상 초). 0초부터 센 눈금이라, 겹치는 구간을 다시 읽을 때 이미 본 것을 또 쓴다
const LOOKS_MIN = 5, LOOKS_MAX = 12;    // 구간이 길거나 짧으면 간격을 2배 · 절반으로 바꿔 이 사이로 본다
const FRAME_FILL = 1.1;                 // 키가 화면보다 크면(얼굴 · 상반신 클로즈업에서 짐작한 몸) 뺀다
const LINK_REACH = 1.2;                 // 다음에 봤을 때 가운데 · 발이 몸통 길이의 이 배수 안이면 같은 사람
const LINK_SIZE = 2;                    // 몸통 길이가 이 배수 넘게 다르면 다른 사람
const TOO_SMALL = 0.1;                   // 키가 화면 높이의 이보다 작으면(멀리 있는 사람) 고르지 않는다 — 관절이 뭉쳐 숫자를 못 믿는다
const WELL_SEEN = 0.3;                   // 키가 이만하면 큰 조각으로도 잘 찾힌다
const MERGED = 1.25;                     // 가운데 · 발이 같은데 키가 이 배수 넘게 크면 뒤에 선 사람과 합쳐 잡힌 뼈대로 본다
const ANKLES = [27, 28], WRISTS = [15, 16], KNEES = [25, 26];

// 포수 뒤에서 찍은 경기 영상(behindPlate · farPitcher) — 홈 뒤 투구 영상 24개 중 투수를 감싼 네모 3 → 11, 중계 88(멀리 · 줄인 판 포함) · 가까운 투수 7 · 투수 없는 9개는 하나도 안 바뀜(2026-12-19)
//  · 2026-12-20 BACK_SHARE 0.3 → 0.65 + FAR_SMALLER: 실제 앱 홈 뒤 24개 중 뼈대가 투수 7 → 13. 중계 15 · 가까운 투수 9 · 투수 없는 9개는 main 과 같은 사람
const STILL_POSE = 0.3;      // 처음 고른 사람의 자세 변화(poseChange)가 이보다 작다 — 중계 화면의 투수는 88개 중 83개가 0.28 넘게 움직였다
const FRONT_MIN = 0.25;      //  · 그 사람 키가 화면 높이의 이 몫 넘게(카메라 앞) — 멀리 찍은 중계 화면의 작은 투수에게 작은 조각으로 헛되이 더 보지 않게(88개 중 23 → 3)
const BACK_SHARE = 0.65;     //  · 카메라를 본(facesCamera) 때가 이 몫 이하 — 등진 심판 · 포수와 옆으로 선 타자(0.5~0.63). 0.3 이면 홈 뒤 2개(third_15 · third_5)를 놓쳤다
                             //    중계의 옆모습 투수는 0.67 이었다. 투수 없는 영상(타격)의 먼 구경꾼은 FAR_SMALLER 가 막는다(fence_16: 0.55)
const FACING_SHARE = 0.6;    // 투수: 카메라를 본 때가 이 몫 이상(홈 쪽을 보고 던진다)
const SQUAT_SHARE = 0.3;     //  · 쪼그린 때가 이 몫 미만(포수가 아니다)
const SEEN_SHARE = 0.5;      //  · 본 때의 이 몫 이상 보였다(잠깐 잡힌 야수 · 구경꾼은 아니다)
const FAR_SMALLER = 0.5;     //  · 키가 처음 고른 사람 키의 이 배 미만 — 먼 사람 키 ÷ 앞사람 키가 홈 뒤 투수는 0.16~0.45(후보가 맞은 16개)
                             //    망원 중계는 먼 타자 · 심판이 0.16~0.80(후보가 있던 26개 중 13개가 0.5 이상). 중계는 STILL_POSE 가 먼저 거르고 이것은 두 번째 둑이다
const FAR_BY = 0.5;          //  · 발이 처음 고른 사람 발보다 그 키의 이 배 넘게 위(멀리)
const FAR_MIN = 0.07;        //  · 키가 화면 높이의 이 몫 넘게 — 투수는 0.09~0.25 였다(작게 잡히면 결과에 「작음」 안내가 붙는다)

// 구간에서 사람들을 볼 시각들(영상 초)
export function lookTimes({ start, end }) {
  const length = end - start, slack = 1e-6;
  let step = LOOK_STEP;
  while (length > LOOKS_MAX * step + slack) step *= 2;
  while (length < LOOKS_MIN * step - slack && step > 0.01) step /= 2;
  const times = [];
  for (let n = Math.ceil(start / step - slack); n * step < end - slack; n++) times.push(n * step);
  return times;
}

// looks = 시각마다 찾은 사람들 → 투수 둘레 네모 { region } | null(한 사람뿐이거나 움직인 사람을 못 찾음)
export function pickMover(looks, aspect) {
  if (!looks.some((people) => bodiesIn(people, aspect).length > 1)) return null;   // 이은 수로 세면 안 된다: 혼자 던져도 크게 내딛거나 숙이면 둘로 끊긴다
  const best = moverIn(looks, aspect);
  if (!scoreOf(best, aspect)) return null;
  const usual = usualOf(best);
  if (usual.height < TOO_SMALL) return null;
  const region = regionAround(usual.lm, aspect);
  return region ? { region } : null;
}

// 포수 뒤에서 찍은 경기 영상인가: 크게 움직인 사람으로 고른 이가 카메라 앞에서 등지고(심판 · 포수) 거의 안 움직였다
//  · 중계(가운데 외야) 화면의 투수도 등을 보이지만 크게 움직인다 — 그래서 둘 다 볼 때만(이때만 작은 조각으로 더 본다)
export function behindPlate(looks, aspect) {
  const front = moverIn(looks, aspect);
  if (!(scoreOf(front, aspect) > 0)) return false;
  const big = usualOf(front).height > FRONT_MIN, still = poseChange(front, aspect) < STILL_POSE;
  return big && still && shareOf(front, facesCamera) <= BACK_SHARE;
}

// 그 영상의 투수 둘레 네모 { region } | null — 처음 고른 사람보다 멀리 서서 카메라를 보고, 쪼그리지 않고, 자주 보인 사람 중 크게 움직인 사람
//  · looks = 큰 조각으로 본 것 · closer = 같은 때 작은 조각으로 본 것(멀리 있는 투수는 작은 조각에서만 찾혔다)
export function farPitcher(looks, closer, aspect) {
  const front = usualOf(moverIn(looks, aspect));
  if (!front) return null;   // 움직인 사람이 없다(behindPlate 가 참이면 늘 있다)
  const both = looks.map((people, i) => [...people, ...(closer[i] || [])]);
  const pitcher = (track) => {
    const body = usualOf(track);
    const small = body.height > FAR_MIN && body.height < FAR_SMALLER * front.height;
    const far = small && body.feet < front.feet - FAR_BY * front.height;
    const seen = track.length >= SEEN_SHARE * both.length, facing = shareOf(track, facesCamera) >= FACING_SHARE;
    return far && seen && facing && shareOf(track, squatting) < SQUAT_SHARE;
  };
  const found = tracksIn(both, aspect).filter(pitcher);
  if (!found.length) return null;
  const best = found.reduce((a, b) => (scoreOf(b, aspect) > scoreOf(a, aspect) ? b : a));
  const region = regionAround(usualOf(best).lm, aspect);
  return region ? { region } : null;
}

// 본 것 중 절반에도 크게 찍힌 사람이 없었는가(멀리서 찍은 영상). 혼자 크게 찍힌 투수는 거의 늘 보인다
export function shotFromFar(looks, aspect) {
  const well = looks.filter((people) => bodiesIn(people, aspect).some((b) => b.height >= WELL_SEEN));
  return well.length * 2 < looks.length;
}

// 한 번 본 사람들(같은 사람은 하나로 · 큰 사람부터)
function bodiesIn(people, aspect) {
  const bodies = people.map((lm) => { const b = bodyOf(lm, aspect); return b && { ...b, lm }; });
  return distinct(bodies.map((b, i) => i).filter((i) => bodies[i]), bodies).map((i) => bodies[i]);
}

// 때마다 본 사람들을 같은 사람끼리 이은 것들 · 그중 크게 움직인 사람(키² 합 × 자세 변화가 가장 큰) · 키가 가운데인 때(숙였거나 두 사람이 합쳐 잡힌 때를 피한다)
const tracksIn = (looks, aspect) => linkPeople(looks.map((people) => dropMerged(bodiesIn(people, aspect))));
const scoreOf = (track, aspect) => sum(track.map((b) => b.height ** 2)) * poseChange(track, aspect);
const moverIn = (looks, aspect) => tracksIn(looks, aspect).reduce((a, b) => (scoreOf(b, aspect) > scoreOf(a, aspect) ? b : a), []);
const usualOf = (track) => [...track].sort((a, b) => a.height - b.height)[Math.floor(track.length / 2)];
const shareOf = (track, test) => track.filter((b) => test(b.lm)).length / track.length;

// 두 사람이 합쳐 잡힌 뼈대를 뺀 나머지
const dropMerged = (bodies) => bodies.filter((b) => !bodies.some((real) => mergedOver(b, real)));

// big 이 real 과 그 뒤에 선 사람을 한 사람으로 잡은 것인가(발은 real · 머리는 뒷사람)
//  · 중견수 쪽 화면에서 심판이 투수 바로 뒤에 겹쳐 서면 「심판 머리 + 투수 발」이 나오고, 키가 커서 그쪽을 골랐다(2026-12-09)
function mergedOver(big, real) {
  const reach = SAME_REACH * real.torso;
  return big.height > MERGED * real.height && Math.abs(big.x - real.x) < reach && Math.abs(big.feet - real.feet) < reach;
}

// 때마다 본 사람들을 같은 사람끼리 잇는다 → [[몸, 몸, …], …]
function linkPeople(seen) {
  const tracks = [];
  for (const bodies of seen) {
    const open = new Set(tracks);   // 한 번 볼 때 한 사람에 한 몸만 잇는다
    for (const b of bodies) {
      const track = nearest([...open], b);
      if (track) { track.push(b); open.delete(track); } else tracks.push([b]);
    }
  }
  return tracks.map((t) => t.filter((b) => b.height <= FRAME_FILL)).filter((t) => t.length);
}

// b 가 이어질 사람(마지막으로 본 자리가 가장 가까운) | null
function nearest(tracks, b) {
  let best = null, least = Infinity;
  for (const track of tracks) {
    const g = gap(track[track.length - 1], b);
    if (g < least) { best = track; least = g; }
  }
  return best;
}

// 두 몸이 떨어진 정도(가운데 + 발). 같은 사람일 수 없으면 Infinity
function gap(a, b) {
  const big = Math.max(a.torso, b.torso), small = Math.min(a.torso, b.torso);
  const dx = Math.abs(a.x - b.x), dy = Math.abs(a.feet - b.feet), reach = LINK_REACH * big;
  return dx < reach && dy < reach && big < LINK_SIZE * small ? dx + dy : Infinity;
}

// 자세가 얼마나 바뀌었나: 발 벌림 · 손 벌림 · 무릎 높이(몸통 길이 단위)가 제 가운데 값에서 벗어난 평균
function poseChange(track, aspect) {
  const shapes = track.map((b) => shapeOf(b, aspect));
  return avgOf([0, 1, 2].map((k) => offMiddle(shapes.map((s) => s[k]))));
}

// 왼쪽 · 오른쪽이 뒤바뀌어 잡혀도 같은 값이 나오는 것만 쓴다
function shapeOf({ lm, torso }, aspect) {
  const apart = ([i, j]) => Math.hypot((lm[i].x - lm[j].x) * aspect, lm[i].y - lm[j].y) / torso;
  const low = Math.max(...ANKLES.map((i) => lm[i].y)), knee = Math.min(...KNEES.map((i) => lm[i].y));
  return [apart(ANKLES), apart(WRISTS), (low - knee) / torso];
}

const sum = (xs) => xs.reduce((a, b) => a + b, 0);
const avgOf = (xs) => (xs.length ? sum(xs) / xs.length : 0);
const middle = (xs) => { const s = [...xs].sort((a, b) => a - b), n = s.length; return avg(s[(n - 1) >> 1], s[n >> 1]); };
const offMiddle = (xs) => { const m = middle(xs); return avgOf(xs.map((x) => Math.abs(x - m))); };

// 자동으로 고른 네모로 읽고, 네모 가운데의 선수를 놓쳤으면 화면 전체로 다시 읽는다(page-analyze readRange)
//  · 포수 뒤에서 찍은 영상: 카메라 앞 심판을 골라 네모 가운데가 비었고, 사용자가 그리지도 않은 네모를 「다시 감싸 주세요」라며 멈췄다(2026-12-14)
//  · whole = 이 분석에서 이미 놓쳤다 → 고르지 않고 화면 전체로 읽는다(매번 고르고 놓치고 다시 읽어 88초 걸렸다)
//  · repick() → 놓쳤을 때 네모를 한 번 다시 골랐나(없어도 된다) — 다시 고른 네모로도 놓치면 화면 전체로
//  · pick() → 네모를 골랐나 · read(picked) → 읽은 것 | null · missed(읽은 것) → 네모 안에 다른 사람만 있었나 · clear() → 네모 지우기
//  → { out(읽은 것 | null), picked(자동 네모로 읽었나), whole(다음 읽기도 화면 전체로) }
export async function readAutoBox({ whole, pick, repick, read, missed, clear, stopped }) {
  if (whole) clear();
  const picked = !whole && await pick();
  if (stopped()) return { out: null, picked: false, whole };   // 찾다 그만뒀으면 아까 읽은 것이 있어도 쓰지 않는다
  const out = await read(picked);
  if (!out || !picked || !missed(out)) return { out, picked, whole };
  const again = repick && await repick();
  if (stopped()) return { out: null, picked: false, whole };
  const retry = again && await read(true);
  if (retry && !missed(retry)) return { out: retry, picked: true, whole };
  clear();
  return { out: await read(false), picked: false, whole: true };
}

// 타격: 읽은 사람이 타자가 아니었을 때(심판 · 포수) 구간 뒤쪽을 차례로 보며 타자를 찾아 거기서부터 다시 읽는다(page-analyze fromLaterBatter)
//  · 구간이 타자가 걸어 들어오는 장면으로 시작하면 처음 본 프레임에서는 방망이 쥔 타자를 찾을 수 없다(3루 쪽 소프트볼 영상, 2026-12-15)
//  · find(t) → 타자 둘레 네모 | null · read(네모, t) → t 부터 읽은 것 | null · fine(읽은 것) → 이번엔 타자인가 · stopped() → 중단
//  · again(읽은 것, t) → 임팩트에 맞춰 다시 읽은 것 | null · same(둘) → 같은 스윙인가. 다른 장면의 순간을 잡았으면 먼저 읽은 것을 쓴다
//  → 쓸 읽기 | null(못 찾음 · 중단). 사람마다 다시 읽기는 LATER_READS 번까지만(엉뚱한 사람을 되풀이해 읽지 않게)
const LATER_READS = 2;
export async function laterBatter({ times, find, read, fine, again, same, stopped }) {
  let left = LATER_READS;
  for (const t of times) {
    if (stopped() || !left) return null;
    const region = await find(t);
    if (stopped()) return null;
    if (!region) continue;
    left--;
    const out = await read(region, t);
    if (!out || !fine(out)) continue;
    const exact = await again(out, t);
    return exact && fine(exact) && same(out, exact) ? exact : out;
  }
  return null;
}
