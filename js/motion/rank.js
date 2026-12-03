// 동작 분석 — 순위(베타): 동의한 기기만 공 숫자를 익명으로 보태고, 같은 나이 · 종류 안에서 내 숫자의 자리를 묻는다(sql/21_motion_rank.sql)
//  · 보내는 것: 기기마다 만든 무작위 번호(sl_motion_rank_id — 계정 · 이름과 잇지 않는다) · 종류 · 나이(수준) · 숫자 하나. 선수 이름 · 영상 · 손은 안 보낸다
//  · 서버는 기기마다 가장 높은 값 하나씩 센다. 30대가 모이기 전에는 순위를 주지 않고, 준 뒤에도 10% 단위로만 준다
//  · 숫자를 보내는 것은 배포 주소(github.io)에서만(시험 · 내려받은 사본이 순위를 흐리지 않게), 순위를 묻는 것은 어느 주소에서나 한다(읽기만).
//    자동화 브라우저(시험 · 봇)는 둘 다 하지 않는다
//  · 서버와 주고받는 부분은 얇게 두고, 고르기 · 글은 순수 함수로 테스트한다
const RPC_URL = 'https://bsmbrngkpsdmbwoqcrps.supabase.co/rest/v1/rpc/';
// 공개용(anon) 열쇠 — sync.js · js/analytics.js 와 같은 값. 표는 막혀 있고 위 함수만 열린다
const SKEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImJzbWJybmdrcHNkbWJ3b3FjcnBzIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzk0MTE1OTcsImV4cCI6MjA5NDk4NzU5N30.kVkKSvrXMtVOEtTNEELr8_9bQret60pTngFRsHgY5nk';
const ID_KEY = 'sl_motion_rank_id';
export const MIN_PEOPLE = 30;   // sql/21 의 30 과 같아야 한다

const LABELS = { speed: '구속', spin: '회전수', exit: '타구 속도' };

// 저장한 공 기록 하나 → 순위를 매기는 숫자 { kind, value } | null(무브먼트 · 발사각은 높을수록 좋은 숫자가 아니라 순위를 안 낸다)
export function rankSample(entry) {
  if (!entry) return null;
  if (entry.kind === 'speed') return { kind: 'speed', value: entry.value.kmh };
  if (entry.kind === 'spin') return { kind: 'spin', value: entry.value.rpm };
  if (entry.kind === 'launch' && typeof entry.value.kmh === 'number') return { kind: 'exit', value: entry.value.kmh };
  return null;
}

// 잰 것마다 가장 최근 기록(ballbook latestByKind) → 순위를 물을 숫자들
export const rankSamples = (latest) => ['speed', 'spin', 'launch'].map((k) => rankSample(latest[k])).filter(Boolean);

// 서버 답 { n, pct(10% 단위 · 30대 전이면 null) } → 한 줄 · r = null 이면 못 물어본 것
export function rankText(kind, r) {
  const label = LABELS[kind];
  if (!r) return `${label}: 순위를 불러오지 못했어요. 인터넷을 확인해 주세요.`;
  if (r.pct === null || r.pct === undefined) return `${label}: 같은 나이에서 숫자를 보탠 기기가 ${r.n}대예요. ${MIN_PEOPLE}대가 모이면 순위가 보여요.`;
  return `${label}: 같은 나이 ${r.n}대 중 내 숫자보다 낮은 기기 ${r.pct}~${r.pct + 10}%`;
}

// 보내도 되는 곳인가(배포 주소 · 사람이 쓰는 브라우저)
export const canSend = (loc = globalThis.location, nav = globalThis.navigator) => /\.github\.io$/.test(loc.hostname) && !nav.webdriver;

// 순위를 물어봐도 되는 곳인가(웹 주소 · 사람이 쓰는 브라우저) — 묻기는 읽기만이라 배포 주소가 아니어도 된다
//  · 배포 주소에서만 보이게 했더니 내 컴퓨터 · 다른 주소로 연 사람은 순위를 아예 볼 수 없었다(2026-12-03 정우주 시험)
export const canAsk = (loc = globalThis.location, nav = globalThis.navigator) => /^https?:$/.test(loc.protocol) && !nav.webdriver;

// 이 기기의 무작위 번호(make 면 없을 때 만든다) | null(없음 · 저장소를 못 쓰면 보내지 않는다)
export function rankId(storage = globalThis.localStorage, make = true) {
  try {
    let id = storage.getItem(ID_KEY);
    if (!id && make) { id = crypto.randomUUID(); storage.setItem(ID_KEY, id); }
    return id;
  } catch (err) {
    console.warn('[motion] 순위용 번호를 만들지 못했어요', err);
    return null;
  }
}

async function rpc(name, body, fetchFn) {
  const res = await fetchFn(RPC_URL + name, {
    method: 'POST',
    headers: { apikey: SKEY, Authorization: 'Bearer ' + SKEY, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`${name} ${res.status}`);
  return res.status === 204 ? null : res.json();
}

export function shareSample(level, sample, fetchFn = fetch, storage) {
  const rid = rankId(storage);
  if (!rid) return Promise.resolve();
  return rpc('motion_rank_add', { p_rid: rid, p_kind: sample.kind, p_level: level, p_value: sample.value }, fetchFn);
}

export async function askRank(level, sample, fetchFn = fetch) {
  const rows = await rpc('motion_rank_get', { p_kind: sample.kind, p_level: level, p_value: sample.value }, fetchFn);
  return rows[0];
}

// 동의를 끄면: 이 기기가 보탠 숫자를 서버에서 지운다(번호는 그대로 — 다시 켜면 같은 기기로 센다)
export function forgetMine(fetchFn = fetch, storage) {
  const rid = rankId(storage, false);   // 보낸 적 없는 기기는 번호도 없다 — 지울 것도 없다
  return rid ? rpc('motion_rank_forget', { p_rid: rid }, fetchFn) : Promise.resolve();
}
