// 동작 분석 화면 — 「실험 측정(베타)」: 영상을 한 프레임씩 넘기며 찍어서 구속 · 회전수 · 무브먼트(투수), 타구 발사각 · 속도(타자)를 잰다
//  · 타구는 먼저 공을 저절로 찾아 잰다(page-autoball.js). 손으로 찍는 칸은 접어 두고, 손으로 찍으면 그 값을 쓴다
//  · 계산 규칙은 experiments.js 한 곳. 이 파일은 찍은 시각 · 자리를 모아 넘기고 글로 보여 주기만 한다
//  · 찍은 것은 이 화면에만 둔다(저장 · 전송 없음). 영상을 바꾸면 지운다
//  · page.js 의 state 는 읽기만 한다(분석했으면 그때 잰 fps 를 쓴다). 화면의 영상은 넘기기 · 찍기 말고는 건드리지 않는다
import { track } from './usage.js?v=1';
import { estimateFps, fastFileFps, looksDoubled } from './pose.js?v=64';
import { StallError } from './decode.js?v=15';
import {
  FPS_CHOICES, DEFAULT_FLIGHT_M, pitchSpeed, releaseSpeed, autoSpeedMarks, spinRate, launch, movement, armSide,
  findBall, ballSizeRange, aheadAt, SNAP_ERR_PX, SHAKE_WIDTH, measureShake,
  cameraFromRubber, flightFor, findRubber, rubberPad, slowFromKnown, moveGeo, SANE,
  cameraFromSteps, cameraFromBalls, blendCameras, behindRubber, endBeforePlate, PITCH_DISTANCE,
} from './experiments.js?v=12';
import { setSlow } from './slow.js?v=1';
import { $, el, state, node, options, setStatus } from './page.js?v=58';
import { showStuff, startStuff } from './page-stuff.js?v=60';
import { startAutoBall, showAutoBall, autoLaunch, autoSpeed, autoSpin, autoThrow, autoPoints, autoMissed, autoNoPlayer, autoTooShort, dropAuto, restartAuto, retryAfterFps } from './page-autoball.js?v=52';
import { farPickText, firstFrameAfter, handBox, lostNearEnd, offsetFromFirst, offsetFromRelease, pointInBox, releaseBox, zoomBox } from './mitt-zoom.js?v=6';
import { paint } from './release-strip.js?v=44';
import { ASK_FPS, needsFps, pickFps, pickedFps } from './fpsask.js?v=19';

// 저절로 재는 것(page-autoball.js) — 이 칸들은 손으로 찍는 칸을 접어 둔다
const AUTO = { launch: autoLaunch, speed: autoSpeed, spin: autoSpin };
const isAuto = () => exp.kind in AUTO;
const autoResult = () => (isAuto() ? AUTO[exp.kind]() : null);
// 공만 저절로 찾아 찍는 칸에 채우는 것(무브먼트) — 기준 끝(홈플레이트 · 투수판)은 코치가 찍는다
// 홈까지 따라간 공을 찍는 칸에 채우나: 무브먼트 · 앞 · 뒤 영상의 구속(공이 화면에서 거의 안 움직여 옆 영상처럼 키로 못 잰다)
const behindView = () => Boolean(state.result) && state.result.view === 'depth';
//  · 선수를 못 찾았거나 구간이 짧아 분석하지 못한 영상의 구속도 두 프레임을 고르면 잰다 — 확대 화면을 권할 수 있을 때 그렇게 안내한다
const fillsBalls = () => exp.kind === 'move' || (exp.kind === 'speed' && (behindView() || ((autoNoPlayer() || autoTooShort()) && offersZoom())));

// 회전수를 저절로 못 잰 까닭(autospin.js why · stalled 는 page-autoball.js)
const SPIN_WHY = {
  small: '공이 작게 찍혀 실밥이 안 보여 회전수는 자동으로 못 재요. 공이 크게 보이게(투수 가까이 · 줌) 240fps 로 찍어 주세요.',
  slow: '회전수는 120fps 이상 슬로모션이어야 자동으로 재요. 일반 영상은 한 장 사이에 공이 여러 바퀴 돌아요.',
  short: '공이 보인 장 수가 모자라 회전수를 자동으로 못 쟀어요. 공이 더 오래 화면에 보이게 찍어 주세요.',
  unclear: '공 모양이 다시 보이는 간격을 찾지 못해 회전수를 자동으로 못 쟀어요(흐림 · 실밥이 잘 안 보임). 아래 「직접 찍어서 재기」로 재 주세요.',
  stalled: '영상을 푸는 장치가 멈춰 회전수를 비워 뒀어요. 다른 앱이나 탭을 닫고 위의 버튼을 다시 눌러 주세요.',
};

// 잴 것 — steps: 찍을 차례(tap = 영상에서 공 · 끝점을 누른다, 아니면 지금 프레임 시각만 · place = 자리만 쓰고 시각은 안 쓴다
//   · multi = 여러 번 찍어 목록으로 모은다 · ball = 누른 곳 둘레에서 공을 찾아 가운데로 맞춘다), inputs: 같이 적을 숫자 칸(perBall = 공마다 다른 값 — 영상이 바뀌면 처음 값으로), ready: 계산해 볼 만큼 찍었나, fail: 그런데도 계산이 안 될 때 안내
const PAIR = (m) => m.a && m.b;
const PAIR_FAIL = '두 프레임이 너무 가깝거나 순서가 바뀌었어요. 둘째 프레임은 첫째보다 2장 이상 후여야 해요.';
const STILL_IN_HAND = '공이 손끝에 닿아 보이면 아직 떠나지 않은 장이에요.';   // ① 안내 끝 — 여기서 한 장이 갈린다(docs/SPEED_BENCH.md 중계 구속과 견주기)
const FIRST_VIEW = 'catcher';   // 「카메라 자리」 처음 값
const KINDS = {
  speed: {
    mode: 'pitch', label: '구속',
    steps: [{ key: 'a', text: '공이 손을 떠난 첫 프레임' }, { key: 'b', text: '공이 포수 미트에 닿은 첫 프레임', bat: '지금 배트에 맞았어요' }],
    inputs: [
      { key: 'flight', label: '공이 날아간 거리 (m)', value: DEFAULT_FLIGHT_M, step: '0.01' },
      { key: 'known', label: '알고 있는 구속 (km/h) — 중계 리플레이처럼 몇 배 느린지 모를 때 넣으면 배속을 거꾸로 재요 · 없으면 비워요', value: '', step: '1', perBall: true },
      { key: 'steps', label: '폰이 투수판 뒤 몇 걸음에 있었나요 (어른 걸음) — 투수 뒤에서 찍은 폰 영상만 · 넣으면 공 크기로 공을 끝까지 따라갔는지 봐요(한 걸음만 틀려도 틀릴 수 있어요)', value: '', step: '1', phoneOnly: true },
    ],
    ready: PAIR, fail: PAIR_FAIL,
    // 앞 · 뒤 영상: 놓는 순간은 늦게 잡히고(16걸음 시험 영상 141 vs 실제 128) 끝은 가려져 일찍 끊긴다(커브 146 vs 108) → 둘 다 사람이 확대 화면에서 고른다
    //  · turns = 고르는 차례. 안내는 [크게 보일 첫 문장, 작은 글씨(폰에서 두 줄 안 · ① 고르기만 세 줄)] — ask = 고르기 전 · hand = 손 칸으로 갔을 때
    //    · find = 앱이 공을 못 찾아 사람이 자리부터 잡을 때의 ask(없으면 ask 그대로)
    //    · blind = 「안 보여요」를 눌렀을 때 먼저 알릴 말(없으면 바로 손 칸) · here · no = 두 버튼 글
    //    · 타자가 친 공은 미트 대신 배트에 맞은 프레임을 고른다: 확대 화면은 btnZoomBat, 손 칸은 steps 의 bat(버튼 글)
    turns: {
      a: {
        ask: ['① 공이 손을 떠난 첫 프레임을 골라 주세요.', `공이 아직 손에 있으면 ▶, 이미 떠났으면 ◀로 넘겨 처음 떠난 장을 찾아요. ${STILL_IN_HAND}`],
        find: ['① 공이 손을 떠난 첫 프레임을 골라 주세요.', `투수 손을 누르면 그곳이 가운데로 와요. 막대와 버튼으로 넘겨요. ${STILL_IN_HAND}`],
        hand: ['영상을 공이 손을 떠나는 프레임으로 옮겨 주세요.', '아래 「공이 손을 떠난 첫 프레임」의 「지금 프레임」을 누르면 돼요.'],
        here: '이 프레임에서 손을 떠났어요', no: '손이 안 보여요 — 직접 찍을게요',
      },
      b: {
        ask: ['② 공이 미트에 닿은 첫 프레임을 골라 주세요.', '미트를 누르면 가운데로 와요. 안 보이면 「닿는 순간이 안 보여요」를 눌러요.'],
        hand: ['영상을 공이 미트에 닿는 프레임으로 옮겨 주세요.', '아래 「공이 포수 미트에 닿은 첫 프레임」의 「지금 프레임」을 누르면 돼요.'],
        blind: ['닿는 순간이 가려진 영상은 구속을 잴 수 없어요.', '포수 미트가 끝까지 보이게 찍은 영상으로 다시 해 보세요.'],
        here: '이 프레임에서 닿았어요', no: '닿는 순간이 안 보여요',
      },
    },
    askEarly: ['② 앱이 공을 끝까지 못 따라간 것 같아요.', '▶로 넘기며 미트에 닿은 첫 프레임을 찾아요. 안 보이면 「닿는 순간이 안 보여요」를 눌러요.'],
    askUnsure: ['② 추천이 불확실해요.', '미트에 닿은 첫 프레임을 직접 확인해 주세요.'],   // 끝 무렵에 공을 놓쳤다(lostNearEnd)
    keptUnsure: '추천이 불확실했어요. 미트에 닿은 장면이 맞는지 다시 확인해 주세요.',   // 그 추천을 그대로 골랐다
    tooFast: ['구속이 158km/h를 넘게 나왔어요.', '끝 프레임이나 놓는 순간을 다시 확인해 주세요.'],
    checkFast: '158km/h를 넘게 나왔어요. 한 장만 달라도 크게 바뀌니 고른 두 프레임을 한 번 더 확인해 주세요.',
    notes: [
      '중계 슬로 리플레이는 몇 배 느린지 정해져 있지 않아요. 같은 공의 중계 구속을 넣으면 배속을 알려 주고, 그 배속으로 두면 같은 리플레이에서 회전수도 잴 수 있어요.',
      '날아간 거리 = 투구 거리(정식 18.44m · 리틀 14.02m)에서 공을 놓는 곳이 투수판보다 앞선 만큼(보통 1.5m 안팎)을 뺀 값이에요.',
      '타자가 친 공은 배트에 맞은 순간까지로 재요. 홈플레이트 앞쪽 끝에서 맞았다고 보고 날아간 거리에서 0.43m(홈플레이트 길이)를 빼요.',
      '구속계처럼 공을 놓는 순간의 속도로 보여 줘요. 날아간 동안의 평균을 잰 뒤, 공이 오면서 느려지는 만큼(약 5%)을 더해 어림한 값이에요.',
      '옆에서 찍을 때: 투수부터 포수까지 한 화면에 들어오게 찍어요.',
      '투수 뒤에서 찍을 때: 포수 미트가 투수 몸에 가리지 않게 옆으로 조금 비켜서 찍어요. 미트에 닿는 순간이 안 보이면 구속을 못 재요.',
      '프레임이 많을수록(슬로모션) 범위가 좁아져요.',
    ],
  },
  spin: {
    mode: 'pitch', label: '회전수',
    steps: [{ key: 'a', text: '실밥 모양을 정할 프레임' }, { key: 'b', text: '같은 모양이 다시 보인 프레임' }],
    inputs: [{ key: 'turns', label: '그 사이 돈 바퀴 수', value: 1, step: '1', perBall: true }],
    ready: PAIR, fail: PAIR_FAIL,
    notes: [
      '공이 크게 보이게 240fps 슬로모션으로 찍어야 잴 수 있어요. 일반 영상은 한 프레임 사이에 공이 여러 바퀴 돌아 못 재요.',
      '같은 모양이 다시 보이기 전에 실제로 몇 바퀴 돌았는지 영상에서 확인하지 못하면 틀린 값이 나올 수 있어요.',
    ],
  },
  move: {
    mode: 'pitch', label: '무브먼트',
    steps: [
      { key: 'p', text: '홈플레이트 한쪽 끝 (포수 뒤 화면은 꼭 · 투수 뒤 화면은 보이면 찍어요 — 카메라 거리를 저절로 재요)', tap: true, place: true }, { key: 'q', text: '홈플레이트 다른 쪽 끝', tap: true, place: true },
      { key: 'rp', text: '투수판 한쪽 끝 (투수 뒤 화면은 꼭 · 포수 뒤 화면은 카메라 거리를 저절로 재요 · 안 보이면 건너뛰어요)', tap: true, place: true },
      { key: 'rq', text: '투수판 다른 쪽 끝', tap: true, place: true },
      { key: 'start', text: '공을 놓은 순간의 공 (구속을 넣었으면 처음 보인 공)', tap: true, ball: true },
      { key: 'end', text: '홈에 닿는 순간의 공', tap: true, ball: true },
      { key: 'mid', text: '그 사이 공 (3번 이상 · 잘못 찍은 공을 잡아내요)', tap: true, multi: true, ball: true },
    ],
    inputs: [
      { key: 'view', label: '카메라 자리', value: FIRST_VIEW, first: true, choices: [['catcher', '포수 뒤 (백네트 뒤)'], ['phone', '투수 뒤 · 폰 (불펜 · 연습)'], ['center', '투수 뒤 · 중계 중견수 화면']] },
      { key: 'league', label: '투구 거리', value: 'pro', choices: [['pro', '정식 18.44m'], ['little', '리틀 14.02m']] },
      { key: 'camera', label: '카메라 ~ 홈플레이트 거리 (m) — 홈플레이트 · 투수판 두 끝을 다 찍으면 저절로 들어가요 · 중계 화면은 비워도 돼요', value: '', step: '0.1' },
      { key: 'steps', label: '폰이 투수판 뒤 몇 걸음에 있었나요 (어른 걸음 · 위 거리가 비었을 때 써요)', value: '', step: '1', phoneOnly: true },
      { key: 'flight', label: '공이 날아간 거리 (m)', value: DEFAULT_FLIGHT_M, step: '0.01' },
      { key: 'kmh', label: '구속 (km/h) — 구속계로 쟀으면 넣어요 · 없으면 비워요', value: '', step: '1', perBall: true },
    ],
    ready: (m) => !!(m.start && m.end && (m.mid || []).length),
    fail: '홈플레이트 두 끝을 찍고 카메라 거리를 넣어 주세요(투수판 두 끝을 찍거나 줄자로 재서).',
    failCenter: '투수판 두 끝을 찍어 주세요(투수 뒤 화면은 투수판 폭으로 크기를 재요).',
    noBallSize: '저절로 찾은 공이 작거나 번지거나 적어서 공 크기로 카메라 거리를 못 쟀어요.',
    wideBallCamera: (c) => `공 크기로 잰 카메라 거리(약 ${c.cameraM}m ±${Math.round(c.cameraErrM * 10) / 10})가 넓어 휨을 못 정했어요 — 투수판 가까이서 찍으면 거리가 1m 만 틀려도 휨이 크게 바뀌어요. 「투수판 뒤 몇 걸음」을 넣어 주세요(공 크기와 섞어 좁혀요). 다음엔 투수판에서 10걸음 넘게 뒤에서, 줌 · 4K 로 찍으면 공 크기만으로도 좁아져요.`,
    toCatcher: '저절로 찾은 공이 다가오며 커져요 — 포수 뒤(투수 앞)에서 찍은 영상이에요. 위 「카메라 자리」를 「포수 뒤」로 바꾸면 공 크기로 거리를 재요.',
    toPhone: '저절로 찾은 공이 멀어지며 작아져요 — 투수 뒤에서 찍은 영상이에요. 위 「카메라 자리」를 「투수 뒤 · 폰」으로 바꾸면 공 크기로 거리를 재요.',
    nearPhone: '투수 뒤 폰은 투수판 두 끝과 카메라 거리가 있어야 해요. 카메라 거리는 홈플레이트 두 끝까지 찍으면 저절로 재요. 홈플레이트가 안 보이면 「투수판 뒤 몇 걸음」을 넣어 주세요. 그 전에 손으로 찍은 공(빨간 점)은 다시 눌러 주세요. 다음엔 투수판에서 10걸음 넘게 뒤에서 찍으면 걸음 수가 조금 틀려도 휨이 거의 안 바뀌어요.',
    speedFirst: '「구속」에서 놓는 · 미트 프레임을 골라 먼저 재면 그 구속으로 날아간 시간을 계산해요(타자가 친 공은 못 써요). 공을 찍은 뒤에 가면 찍은 표시가 지워져요.',
    outside: '사이 공은 놓는 순간과 홈에 닿는 순간 사이 프레임에서 찍어 주세요. 「마지막 지우기」로 방금 찍은 공을 지울 수 있어요.',
    lost: '놓는 순간 · 홈에 닿는 순간 · 사이 공 3개 이상을 영상에서 찾아야 계산해요. 빨간 점은 공을 못 찾은 자리예요 — 공 위를 다시 눌러 주세요. 공이 흰 유니폼 · 배경과 겹쳐 안 보이는 영상으로는 잴 수 없어요.',
    autoEnd: '자동으로 찾은 마지막 공이 홈에 닿기 전이라(투수 다리 · 그물 · 배경에 가려 놓침) 평균 구속 · 공 크기가 홈과 안 맞아 숫자를 보여 주지 않아요. 영상을 공이 미트에 닿는 프레임으로 넘기고 「홈에 닿는 순간의 공」을 눌러 공을 찍어 주세요. 그 순간 공이 가려져 안 보이는 영상으로는 잴 수 없어요.',
    insane: '계산한 휨이나 평균 구속이 실제 공이 날 수 있는 범위를 벗어나 숫자를 보여 주지 않아요. 홈플레이트(투수 뒤 화면은 투수판) 끝 · 카메라 거리 · 놓는 순간과 홈에 닿는 순간 프레임 · 넣은 구속을 확인해 주세요. 카톡 · SNS 로 받거나 화면 녹화한 영상이면 시간이 틀어져 있어요 — 폰에 찍힌 원본을 넣어 주세요.',
    notes: [
      '포수 뒤(백네트 뒤) 가운데에서 투수를 정면으로 찍어요. 홈플레이트 양 끝이 보여야 해요. 폰은 삼각대 · 펜스에 기대 고정하는 게 가장 좋고, 조금 기울거나 흔들린 것은 홈플레이트 · 배경으로 맞춰요.',
      '폰에 찍힌 원본 파일을 넣어요. 카톡 · SNS 로 주고받거나 화면 녹화한 영상은 프레임이 빠지거나 겹쳐 시간이 틀어져 잴 수 없어요.',
      '120 · 240fps 슬로모션으로 찍어요. 홈에 닿는 프레임이 ±1 틀리면 일반 영상(30fps)은 떠오름이 50cm 넘게 흔들려요.',
      '공보다 기준 두 끝을 먼저 찍어요 — 포수 뒤 화면은 홈플레이트, 투수 뒤 화면은 투수판이에요. 카메라 거리도 먼저 넣어요(투수 뒤 중계 화면은 비워도 돼요). 그다음 공을 누르면 그 둘레에서 이 순간 공 크기의 둥근 덩어리를 찾아 가운데로 맞춰요(점이 공 위에 오는지 보세요). 못 찾으면 빨간 점이 되고 계산에 안 써요.',
      '공을 놓은 순간과 홈에 닿는 순간을 꼭 그 프레임에서 찍어요(거리를 이 두 순간으로 나눠요). 흰 공이 흰 유니폼에 가려 놓는 순간이 안 보이면 구속을 먼저 넣고(공 크기를 맞추는 데 써요) 처음 보인 공부터 찍어요.',
      '카메라 거리가 틀리면 휨이 크게 틀려요. 「투구 거리」를 고르고 홈플레이트 두 끝과 투수판 두 끝을 다 찍으면 저절로 재요. 둘 중 하나가 가려지거나 너무 작게 보이면 줄자로 재 주세요.',
      '폰으로 투수 뒤에서 찍을 땐 투수판에서 10걸음 넘게 뒤에서 찍어요. 2~5m 뒤에서 찍으면 거리가 1m만 틀려도 휨이 1m 넘게 바뀌어요. 「카메라 자리」를 「투수 뒤 · 폰」으로 두면 저절로 찾은 공들이 멀어지며 작아지는 정도로 거리를 재요(공이 크게 찍힐수록 정확 — 줌 · 4K 가 좋아요). 못 재면 홈플레이트 · 투수판 두 끝을 다 찍거나 「투수판 뒤 몇 걸음」을 넣어요. 걸음 수를 넣으면 공 크기와 섞어 더 좁혀요.',
      '중계 중견수 화면(투수 뒤)은 「카메라 자리」를 「투수 뒤 · 중계 중견수 화면」으로 두고 투수판 두 끝을 찍어요. 홈플레이트는 포수 · 타자에 가려도 되고, 카메라 거리는 몰라도 돼요(비우면 100~170m 로 보고 범위에 넣어요). 중계는 초당 30장이라 범위가 넓게 나와요.',
      '휨 = 회전으로 휜 거리예요. 놓는 순간의 방향 그대로 곧게 갔을 때보다 홈에서 비켜 간 거리에서 공기 저항 몫을 빼요(Statcast · 랩소도와 같은 뜻). 떠오름은 중력으로 떨어진 만큼도 뺀 값이에요.',
    ],
  },
  launch: {
    mode: 'bat', label: '타구 발사각 · 속도',
    steps: [
      { key: 'p', text: '길이를 아는 것의 한쪽 끝', tap: true, place: true }, { key: 'q', text: '그 다른 쪽 끝', tap: true, place: true },
      { key: 'a', text: '맞은 직후의 공', tap: true }, { key: 'b', text: '2~5프레임 뒤의 공', tap: true },
    ],
    inputs: [{ key: 'cm', label: '두 끝 사이 실제 길이 (cm) — 예: 선수 키, 배트 길이', value: '', step: '1' }],
    ready: PAIR, fail: PAIR_FAIL,
    notes: [
      '직접 찍을 때: 공이 날아가는 방향의 옆에서, 폰을 수평으로 고정해 찍어야 맞아요. 공이 카메라 쪽이나 먼 쪽으로 가면 각도도 속도도 작게 나와요.',
      '직접 찍을 때: 길이를 아는 것은 공과 비슷한 거리에 있는 것으로 골라요(타자 키 · 배트). 안 찍으면 발사각만 나와요.',
    ],
  },
};

// probed = fps 를 잰(재는 중인) 영상 주소 · picked = 사람이 fps 를 직접 골랐다(잰 값으로 덮지 않는다)
//  · unknown = 아직 fps 를 모르는 까닭(UNKNOWN_TEXT 의 열쇠) | null(안다) — 모르는 동안은 숫자를 비운다
//  · shakeRef = 무브먼트 흔들림 기준 프레임 { t, frame }(처음 찍은 프레임, 지우면 없앤다)
//  · speed = 구속 칸에서 잰 구속(rememberSpeed) | null — 잴 것을 바꿔도 남고, 영상이 바뀌면 잊는다
//    { kmh · low · high(날아간 평균과 범위 — 계산에 쓴다), shown(구속 칸에 보인 놓는 순간 속도 — 글에만 쓴다), from · to, 그때의 speedBase }
//  · zoom = 놓는 · 미트 프레임을 고르는 중(고른 뒤 · 손 칸으로 간 뒤에도 다시 고를 수 있게 남긴다)
//    { balls(찾은 공 | null 못 찾아 사람이 자리를 잡는다 — 그때는 auto · first 가 비어 있다), auto(앱이 추천한 두 칸 { a, b }), first(추천 프레임 { a, b }), unsure(미트 추천이 불확실하다), key(지금 차례 a 놓는 · b 미트),
//      seenAt(그 차례의 그림이 처음 보인 때, ms | null), pickedAt(마지막으로 고른 때), shown(확대 화면에 그린 프레임 | null), box(그 그림이 영상의 어디인가),
//      looks(차례마다 사람이 바꾼 보기 { a, b } — mitt-zoom.js 의 look), view('zoom' 확대 화면 | 'blind' 잴 수 없다는 안내 | 'hand' 손 칸으로 갔다) }
const exp = { kind: null, marks: {}, armed: null, probed: null, picked: false, unknown: null, tracked: new Set(), shakeRef: null, cameraErr: 0, speed: null, view: FIRST_VIEW, zoom: null };

const kindsFor = (mode) => Object.keys(KINDS).filter((k) => KINDS[k].mode === mode);
const kind = () => KINDS[exp.kind];
const fps = () => Number($('expFps').value);
const frameOf = (t) => Math.floor(t * fps() + 1e-6);
// 프레임 가운데 시각(경계에 서면 브라우저마다 앞 · 뒤 프레임이 갈린다)
// ponytail: 고른 fps 의 고른 간격으로 본다 — 29.97 · 가변 fps 영상은 수 초 뒤 한 프레임씩 어긋날 수 있다. 문제되면 rVFC mediaTime 으로 실제 프레임에 맞출 것
const frameCenter = (i) => (i + 0.5) / fps();
const timeText = (t) => `${frameOf(t)}번째 프레임 · ${t.toFixed(3)}초`;
const fmt = (n) => n.toLocaleString('ko-KR');

// ── 영상 fps ─────────────────────────────────────────────────
// 1초에 몇 장인지 모르는 동안은 숫자를 하나도 내지 않는다(exp.unknown) — 처음 값(30)이나 어림한 값으로 계산하지 않게
const UNKNOWN_TEXT = {
  reading: '이 영상이 1초에 몇 장인지 읽고 있어요.',
  ask: '촬영 fps를 골라 주세요 — 파일에서 읽지 못해 숫자를 비워 뒀어요.',
  offline: '필요한 파일을 받지 못해서, 이 영상이 1초에 몇 장인지 몰라 숫자를 비워 뒀어요. 인터넷이 연결되면 저절로 다시 읽어요.',
  stalled: '영상을 푸는 장치가 멈춰서, 이 영상의 그림이 1초에 몇 번 바뀌는지 몰라 숫자를 비워 뒀어요. 잠시 뒤 저절로 다시 읽어요.',
};
const PROBE_AGAIN_MS = 10000;   // 파일을 못 받았거나 푸는 장치가 멈췄을 때 이만큼 뒤에 다시 읽어 본다
const fpsUnknown = () => Boolean(exp.unknown);

// 영상마다 한 번 읽는다(필요한 파일을 못 받았거나 푸는 장치가 멈췄으면 될 때까지 되풀이한다)
async function probeFps() {
  const url = state.url;
  if (!url || exp.probed === url) return;
  exp.probed = url;
  try {
    const blob = state.file && state.file.blob, ask = await needsFps(blob), asked = pickedFps(blob);
    const read = ask || asked ? null : await fpsInFile(blob);
    if (url !== state.url || exp.picked) return;
    if (asked) showPicked(asked);   // 이 파일은 전에 골랐다(같은 파일을 다시 열었다)
    else if (ask) exp.unknown = 'ask';
    else setFps(read.fps, read.doubled);
  } catch (err) {
    console.warn('[motion] 실험 측정: 초당 프레임을 읽지 못했어요', err);
    if (url !== state.url || exp.picked) return;
    exp.unknown = err instanceof StallError ? 'stalled' : 'offline';
    exp.probed = null;
    setTimeout(() => { if ($('expBox').open) probeFps(); }, PROBE_AGAIN_MS);
  }
  render();
}

// 파일에 적힌 fps → { fps, doubled }. 같은 그림이 두 장씩 든 영상이면 실제로 바뀌는 그림 간격(반)으로 본다(pose.js looksDoubled)
//  · 구속 · 회전수 범위는 「그림이 바뀌는 간격」으로 정해진다 — 60 으로 두면 범위가 실제보다 좁게 나왔다(KBO 유튜브 영상, 2026-12-03)
//  · 분석은 슬로모션을 120 까지만 읽는다(pose.js READ_CAP) → 분석한 값을 쓰면 240fps 파일이 120 으로 잡혀 범위가 두 배로 넓었다
//  · 저장한 기록의 값(clip.hz)은 쓰지 않는다: 예전에 재생하며 어림한 값일 수 있다. 두 장씩 든 영상인지만 방금 한 분석에서 가져온다
async function fpsInFile(blob) {
  const fast = await fastFileFps(blob), clip = state.clip;
  if (fast) return { fps: fast, doubled: false };
  if (clip && clip.doubled) return { fps: clip.hz, doubled: true };
  const fps = await estimateFps(blob), checked = clip && clip.doubled === false;
  if (checked || !(el.video.duration > 0)) return { fps, doubled: false };
  const doubled = await looksDoubled(blob, el.video, fps, el.video.duration / 2).catch((e) => {
    if (e instanceof StallError) throw e;   // 모른 채 넘기면 두 배로 잰 숫자가 나올 수 있다
    return null;
  }) === true;
  return { fps: doubled ? fps / 2 : fps, doubled };
}

const FPS_NOTE = '120 · 240fps 로 찍어 보통 빠르기로 재생되는 파일이면 여기서 직접 골라 주세요(파일에 잘못 적혔을 수 있어요). '
  + '느리게 재생되는 슬로모션 파일이면 여기는 그대로 두고 위 「촬영 속도」에서 배수만 골라요 — 둘 다 바꾸면 두 번 계산돼요.';

const DOUBLED_NOTE = '같은 그림이 두 장씩 든 영상이라 실제로 그림이 바뀌는 간격(절반)으로 골랐어요. ';
function setFps(measured, doubled = false) {
  exp.unknown = null;
  const pick = FPS_CHOICES.reduce((best, f) => (Math.abs(f - measured) < Math.abs(best - measured) ? f : best));
  $('expFpsNote').textContent = `파일에서 읽은 값은 초당 ${Math.round(measured)}프레임이에요. ${doubled ? DOUBLED_NOTE : ''}${FPS_NOTE}`;
  if ($('expFps').value !== String(pick)) { $('expFps').value = String(pick); clearMarks(); }
}

// 파일 fps 를 못 읽었을 때 촬영 fps 를 묻는다. 고르면 그 값으로 다시 잰다
function renderAsk() {
  $('expAskFps').hidden = exp.unknown !== 'ask' || !$('expBox').open;
}

// 고른 값을 칸 · 안내 · 진단에 적는다
function showPicked(f) {
  pickFps(state.file && state.file.blob, f);
  exp.unknown = null;
  exp.picked = true;
  $('expFps').value = String(f);
  $('expFpsNote').textContent = `고른 촬영 fps(${f})로 재요. ${FPS_NOTE}`;
  retryAfterFps();
}

// 고르면 그 값으로 다시 잰다 — 손으로 찍은 프레임은 그때 fps 의 칸에 맞춘 시각이라 다시 찍는다(기준 끝은 남긴다)
function onAskPicked(f) {
  showPicked(f);
  clearTapped();
}

// 찍은 시각은 그때 fps 의 프레임 가운데라, fps 를 바꾸면 범위가 틀어진다 → 처음부터 다시 찍는다
function onFpsPicked() {
  if (fpsUnknown()) { onAskPicked(fps()); return; }   // 묻는(읽는) 중에 위 칸에서 골라도 같은 것
  if (pickedFps(state.file && state.file.blob)) showPicked(fps());   // 고른 값을 고쳤다 — 저절로 잰 회전수도 그 값으로
  exp.picked = true;
  clearMarks();
}

// ── 프레임 넘기기 · 찍기 ──────────────────────────────────────
function step(dir) {
  const v = el.video;
  if (!v.videoWidth) return;
  v.pause();
  v.currentTime = Math.max(0, Math.min(v.duration, frameCenter(frameOf(v.currentTime) + dir)));
}

// bat = 미트가 아니라 배트에 맞은 순간이다(flightOf)
function markTime(key, bat = false) {
  if (isView('blind')) toHand();   // 안내를 둔 채 손 칸에서 찍었다 — 「그래도 직접 찍기」와 같다
  exp.marks[key] = { t: frameCenter(frameOf(el.video.currentTime)), bat };
  const wasHand = isView('hand');
  afterPick(key);
  if (wasHand && isView('zoom')) showPart('expZoomAsk');   // 손 칸에서 놓는 순간을 찍었다 — ② 확대 화면으로 이어 간다
}

// 영상에서 누를 차례를 켠다(다시 누르면 끈다). 폰에서는 영상이 위로 밀려나 있으니 보이게 올린다
function arm(key) {
  el.video.pause();
  exp.armed = exp.armed === key ? null : key;
  if (exp.armed) {
    el.stage.scrollIntoView({ block: 'nearest' });
    setStatus(`영상에서 「${stepOf(key).text}」을(를) 눌러 주세요.`);
  }
  render();
}

const stepOf = (key) => kind().steps.find((s) => s.key === key);

// 영상 위를 누른 자리(0~1)를 지금 프레임 시각과 함께 찍는다. 여러 번 찍는 차례는 켜 둔 채 목록에 더한다(같은 프레임이면 바꾼다)
function onTap(e) {
  if (!exp.armed || el.video.seeking) return;   // 넘기는 중이면 화면 그림이 아직 앞 프레임이다
  const r = $('expMarks').getBoundingClientRect();
  const x = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), y = Math.max(0, Math.min(1, (e.clientY - r.top) / r.height));
  const plain = withShake({ t: frameCenter(frameOf(el.video.currentTime)), x, y });
  const mark = stepOf(exp.armed).ball ? snapToBall(plain, r) : plain;
  if (stepOf(exp.armed).multi) { addToList(exp.armed, mark); render(); return; }
  const placed = stepOf(exp.armed).place;
  if (!placed) dropAuto();   // 공을 손으로 찍기 시작하면 저절로 찾은 공은 쓰지 않는다(기준 끝은 공 찾기와 따로라 찍어도 된다)
  exp.marks[exp.armed] = mark;
  const dropped = keepAutoMidsInside();
  exp.armed = null;
  setStatus(`찍었어요.${snapNote(mark)}${droppedNote(dropped)} 아래 「실험 측정」에서 다음 차례를 이어 가요.`);
  if (placed) { snapRubber(); fillCamera(); }   // 홈플레이트 · 투수판 끝을 (다시) 찍었을 때만 — 공을 찍을 때마다 고쳐 쓴 거리를 덮지 않게
  render();
}

// 놓는 순간 · 끝을 손으로 고쳐 찍으면 그 밖으로 나간 저절로 찾은 사이 공은 뺀다 — 손으로 찍은 사이 공은 그대로(틀리면 알린다)
//  (시험 영상 커브: 자동 길이 미트 뒤 얼룩 한 장까지 이어 가, 홈 순간을 손으로 찍자 「사이 공은 … 사이에서」로 막혔다)
//  → 뺀 공 수
function keepAutoMidsInside() {
  const { start, end, mid } = exp.marks;
  if (!mid) return 0;
  const inside = (b) => (!start || b.t > start.t) && (!end || b.t < end.t);
  exp.marks.mid = mid.filter((b) => !b.auto || inside(b));
  return mid.length - exp.marks.mid.length;
}

const droppedNote = (n) => (n > 0 ? ` 찍은 순간 밖에 있던 자동으로 찾은 사이 공 ${n}개는 뺐어요.` : '');

// 공을 찾았는지(공 차례) · 흔들림을 못 쟀는지 바로 알린다
function snapNote(mark) {
  const shake = mark.shakeLost ? ' 이 프레임은 화면 흔들림을 재지 못해 안 흔들렸다고 보고 계산해요.' : '';
  if (mark.snapped === undefined) return shake;
  return ballNote(mark) + shake;
}

function ballNote(mark) {
  if (mark.snapped) return ' 공을 찾아 가운데로 맞췄어요.';
  if (mark.needSetup && needsDistance()) return ' ' + distanceHelp();
  if (mark.needSetup && isCenter()) return ' 공을 찾으려면 투수판 두 끝을 먼저 찍고 다시 눌러 주세요(빨간 점).';
  if (mark.needSetup) return ' 공을 찾으려면 홈플레이트 두 끝을 찍고 카메라 거리를 넣은 뒤 다시 눌러 주세요(빨간 점). 투수 뒤에서 찍은 영상이면 「카메라 자리」부터 바꿔 주세요.';
  return ' 여기서 공을 찾지 못했어요(빨간 점) — 공 위를 다시 눌러 주세요.';
}

// 누른 곳 둘레(화면 SNAP_CSS px)를 지금 프레임에서 잘라 공을 찾는다 → 공 가운데로 옮긴 mark(snapped, err = 1px) | 누른 자리(snapped: false)
//  · 공 크기는 찍는 차례(놓는 순간 · 사이 · 홈 도착)와 기준 두 끝(홈플레이트 · 투수판) · 카메라 거리로 정한다(experiments.js ballSizeRange)
const SNAP_CSS = 24;   // 손가락이 공에서 벗어나는 정도(화면 px)
let snapCanvas = null;

function framePatch(x0, y0, w, h) {
  snapCanvas = snapCanvas || document.createElement('canvas');
  Object.assign(snapCanvas, { width: w, height: h });
  const g = snapCanvas.getContext('2d', { willReadFrequently: true });
  g.drawImage(el.video, x0, y0, w, h, 0, 0, w, h);
  return g.getImageData(0, 0, w, h);
}

// ── 흔들림 ──
// 무브먼트는 처음 찍은 프레임을 기준으로, 찍는 프레임마다 화면이 밀린 양을 재 둔다(mark.sx · sy = 영상 비율, 계산할 때 뺀다)
//  · 점은 지금 프레임의 공 위에 그대로 그린다(공 위에 오는지 사람이 본다)
//  · 못 재면(무늬 없음 · 가림 · 그물 무늬) 안 흔들렸다고 보고(삼각대 영상은 그게 맞다) shakeLost 로 경고만 붙인다
let shakeCanvas = null;

function shrunkFrame(source = el.video) {
  const v = el.video, k = Math.min(1, SHAKE_WIDTH / v.videoWidth);
  const w = Math.round(v.videoWidth * k), h = Math.round(v.videoHeight * k);
  shakeCanvas = shakeCanvas || document.createElement('canvas');
  Object.assign(shakeCanvas, { width: w, height: h });
  const g = shakeCanvas.getContext('2d', { willReadFrequently: true });
  g.drawImage(source, 0, 0, w, h);
  return g.getImageData(0, 0, w, h);
}

// 그림(ImageData 모양, 크기 아무거나)을 영상 프레임과 같은 크기로 줄인다 — 저절로 찾을 때의 기준 프레임
function shrunkImage({ data, width, height }) {
  const c = Object.assign(document.createElement('canvas'), { width, height });
  const rgba = new Uint8ClampedArray(data);
  for (let i = 3; i < rgba.length; i += 4) rgba[i] = 255;   // 줄인 그림은 알파를 안 채웠다(autoball.js halved)
  c.getContext('2d').putImageData(new ImageData(rgba, width, height), 0, 0);
  return shrunkFrame(c);
}

function withShake(mark) {
  if (exp.kind !== 'move') return mark;
  let frame = null;
  try { frame = shrunkFrame(); } catch { return { ...mark, sx: 0, sy: 0, shakeLost: true }; }   // 영상 그림을 못 읽는 브라우저
  if (!exp.shakeRef) exp.shakeRef = { t: mark.t, frame };
  if (mark.t === exp.shakeRef.t) return { ...mark, sx: 0, sy: 0 };
  const s = measureShake(exp.shakeRef.frame, frame);
  return s ? { ...mark, sx: s.dx / frame.width, sy: s.dy / frame.height } : { ...mark, sx: 0, sy: 0, shakeLost: true };
}

const steady = (mark) => ({ ...mark, x: mark.x - (mark.sx || 0), y: mark.y - (mark.sy || 0) });

// ── 투수판으로 카메라 거리 ──
// 홈플레이트 · 투수판 두 끝을 다 찍었으면 카메라 거리를 재서 칸에 넣는다(사람이 고쳐 쓰면 그 값을 쓴다)
//  · exp.cameraErr = 칸의 거리가 투수판으로 잰 것이면 그 흔들림(m, 결과 범위에 넣는다) · 사람이 넣었으면 0
//  · 두 끝을 같은 프레임에서 찍으면 흰 띠를 찾아 끝을 맞춘다(mark.onRubber) → 틀림이 손가락(화면 px)에서 영상 1px 로 준다
const RUBBER_TAP_CSS = 2;   // 투수판 끝을 찍은 손가락이 빗나가는 정도(화면 px)
const RUBBER_FIT_PX = 1;    // 흰 띠를 찾아 맞춘 끝의 틀림(영상 px — 합성 영상에서 0.3px 안, 실제 영상의 압축 · 흙 묻음 몫까지)

function rubberTapPx() {
  const shown = $('expMarks').getBoundingClientRect().width;
  return shown > 0 ? RUBBER_TAP_CSS * videoSize().width / shown : 1;
}

const bothOnRubber = (m) => !!(m.rp && m.rq && m.rp.onRubber && m.rq.onRubber);

// 투수판 두 끝을 지금 프레임에서 찍었으면 둘레를 잘라 흰 띠의 두 끝으로 옮긴다 — 못 찾으면 찍은 자리 그대로
function snapRubber() {
  const m = exp.marks, now = frameCenter(frameOf(el.video.currentTime));
  if (exp.kind !== 'move' || !(m.rp && m.rq) || m.rp.t !== now || m.rq.t !== now) return;
  const video = videoSize(), slack = rubberTapPx();
  const toPx = (mark) => ({ x: mark.x * video.width, y: mark.y * video.height }), a = toPx(m.rp), b = toPx(m.rq);
  const pad = rubberPad(a, b, slack), half = (k) => Math.abs(b[k] - a[k]) / 2 + pad;
  const box = patchRect((a.x + b.x) / 2, (a.y + b.y) / 2, half('x'), video, half('y'));
  const inBox = (q) => ({ x: q.x - box.x0, y: q.y - box.y0 });
  let hit = null;
  try {
    if (box.w > 2 && box.h > 2) hit = findRubber(framePatch(box.x0, box.y0, box.w, box.h), inBox(a), inBox(b), slack);
  } catch { hit = null; }   // 영상 그림을 못 읽는 브라우저 — 못 찾은 것으로
  exp.marks.rp = onRubberMark(m.rp, hit && hit.a, box, video);
  exp.marks.rq = onRubberMark(m.rq, hit && hit.b, box, video);
}

// 찾은 끝(잘라 온 네모 안 px)으로 옮긴 mark | 못 찾았으면 찍은 자리 그대로(onRubber: false)
function onRubberMark(mark, q, box, video) {
  if (!q) return { ...mark, onRubber: false };
  return { ...mark, x: (box.x0 + q.x) / video.width, y: (box.y0 + q.y) / video.height, onRubber: true };
}

// 카메라 자리: 포수 뒤 | 투수 뒤 폰 | 투수 뒤 중계 — 계산(experiments.js)엔 투수 뒤 둘 다 'center', 폰은 중계 기본 거리를 안 쓴다
const viewPick = () => inputOf('view').value;
const isCenter = () => exp.kind === 'move' && viewPick() !== 'catcher';
const isPhone = () => exp.kind === 'move' && viewPick() === 'phone';
const calcView = () => (isCenter() ? 'center' : 'catcher');
// 투수 뒤 폰인데 카메라 거리를 아직 모른다(적지도 · 재지도 · 걸음 수도 없음)
const needsDistance = () => isPhone() && !(cameraOf().cameraM > 0);

// 홈플레이트 · 투수판 두 끝을 다 찍었으면 둘의 크기 비율로 카메라 거리를 잰다(포수 뒤 · 투수 뒤 모두 — experiments.js cameraFromRubber)
function fillCamera() {
  const m = exp.marks;
  if (exp.kind !== 'move' || !(m.p && m.q && m.rp && m.rq)) return;
  const pair = (a, b) => ({ p: steady(a), q: steady(b) }), view = calcView();
  const fitted = view !== 'center' && bothOnRubber(m);   // 먼 쪽 끝을 흰 띠로 맞췄나(투수 뒤면 먼 쪽은 손가락으로 찍은 홈플레이트)
  const cam = cameraFromRubber({
    plate: pair(m.p, m.q), rubber: pair(m.rp, m.rq), league: inputOf('league').value, size: videoSize(), view,
    tapPx: fitted ? Math.min(RUBBER_FIT_PX, rubberTapPx()) : rubberTapPx(),
  });
  if (!cam) { dropRubberCamera(bothOnRubber(m)); return; }
  inputOf('camera').value = String(cam.m);
  exp.cameraErr = (cam.high - cam.low) / 2;
  const found = bothOnRubber(m) ? '투수판 흰 띠를 찾아 두 끝을 맞췄어요. ' : '';
  setStatus(`${found}홈플레이트 · 투수판 크기로 잰 카메라 ~ 홈플레이트 거리 ${cam.m}m(${cam.low}~${cam.high})를 넣었어요. 결과 범위에 이 흔들림을 넣어요.`);
}

// 못 쟀으면 앞서 투수판으로 넣은 거리를 지운다(틀린 거리가 남아 계산에 쓰이지 않게)
function dropRubberCamera(found) {
  if (exp.cameraErr > 0) inputOf('camera').value = '';
  exp.cameraErr = 0;
  const why = found ? '' : '투수판 흰 띠를 찾아 맞추지 못했어요(두 끝은 같은 프레임에서 찍어요). ';
  if (isCenter()) { setStatus('홈플레이트가 화면에서 너무 작거나 투수판보다 크게 찍혀 카메라 거리를 못 재요. 큰 화면에서 홈플레이트 끝을 다시 찍거나 「투수판 뒤 몇 걸음」을 넣어 주세요.'); return; }
  setStatus(why + '투수판이 화면에서 너무 작거나 홈플레이트보다 크게 찍혀 카메라 거리를 못 재요. 폰을 가로로 돌리거나 컴퓨터처럼 큰 화면에서 투수판 끝을 다시 찍거나, 줄자로 재서 넣어 주세요.');
}

// 지금 차례의 공이 홈 앞 몇 m 범위에 있나 [먼, 가까운]: 홈 도착은 정해져 있고, 놓는 순간은 구속이 없으면 정해져 있다
//  · 나머지(사이 공 · 구속을 넣었을 때 처음 보인 공)는 찍은 시각으로(experiments.js aheadAt), 아직 모르면 어디서든
function aheadOf(key, t) {
  const flightM = inputValue('flight'), kmh = inputValue('kmh');
  if (key === 'end') return [0, 0];
  if (key === 'start' && !(kmh > 0)) return [flightM, flightM];
  const start = key === 'start' ? null : exp.marks.start;
  const a = aheadAt(t, start, exp.marks.end, flightM, { kmh, slow: options().slow });
  return a === null ? [flightM, 0] : [a, a];
}

// 무브먼트 카메라 자리 · 기준 두 끝 · 거리(experiments.js moveGeo · movement 에 그대로 넘긴다)
function moveSetup() {
  const m = exp.marks, pair = (a, b) => (a && b ? { p: steady(a), q: steady(b) } : null);
  const cam = cameraOf();
  return {
    view: calcView(), broadcast: !isPhone(), league: inputOf('league').value, plate: pair(m.p, m.q), rubber: pair(m.rp, m.rq),
    cameraM: cam.cameraM, cameraErrM: cam.cameraErrM, size: videoSize(),
  };
}

// 카메라 거리 { cameraM, cameraErrM, from }: 적었거나 홈플레이트 · 투수판으로 잰 거리 → 아니면 공 크기 · 걸음 수(둘 다 있으면 섞는다)
//  → 아니면 비움(중계 기본값 · experiments.js). from = 'balls' | 'steps' | 'both' | undefined(칸의 거리)
function cameraOf() {
  const typed = inputValue('camera');
  if (typed > 0) return { cameraM: typed, cameraErrM: exp.cameraErr };
  const balls = ballCamera(), steps = isPhone() ? cameraFromSteps(inputValue('steps'), inputOf('league').value) : null;
  const mixed = blendCameras([balls, steps]), both = calcView() === 'center' ? behindRubber(mixed, inputOf('league').value) : mixed;
  if (!both) return { cameraM: typed, cameraErrM: exp.cameraErr };
  return { cameraM: Math.round(both.m * 10) / 10, cameraErrM: both.errM, from: balls && steps ? 'both' : balls ? 'balls' : 'steps' };
}

// 거리를 몰라 계산을 못 할 때 안내 — 저절로 찾은 공이 있는데 크기로 못 잰 때만 그 까닭을 앞에 붙인다
function distanceHelp() {
  const triedBalls = !!(exp.marks.end && exp.marks.end.auto);
  return (triedBalls ? KINDS.move.noBallSize + ' ' : '') + KINDS.move.nearPhone;
}

// 저절로 찾은 공의 크기로 잰 카메라 거리 { m, errM } | null — 중계 중견수 화면만 빼고(멀어서 크기가 거의 안 바뀐다)
//  · view = 계산 쪽 카메라 자리('center' 투수 뒤 | 'catcher' 포수 뒤) — 고른 자리와 반대로도 재 보아 잘못 고른 것을 알린다(viewHint)
function ballCamera(view = calcView()) {
  const m = exp.marks;
  if (exp.kind !== 'move' || viewPick() === 'center' || !m.start || !m.end) return null;
  const cam = cameraFromBalls({
    balls: [...foundMids(m), m.end].filter((b) => b.rw > 0), start: m.start, end: m.end,
    flightM: inputValue('flight'), kmh: inputValue('kmh'), slow: options().slow, view,
  });
  return cam && { m: cam.m, errM: (cam.high - cam.low) / 2 };
}

// 공 크기가 고른 카메라 자리와 거꾸로 바뀌면(투수 뒤를 골랐는데 공이 커진다 · 그 반대) 바꾸라는 글 | ''
function viewHint() {
  if (exp.kind !== 'move' || viewPick() === 'center' || ballCamera()) return '';
  const other = calcView() === 'center' ? 'catcher' : 'center';
  if (!ballCamera(other)) return '';
  return other === 'catcher' ? KINDS.move.toCatcher : KINDS.move.toPhone;
}

// 칸이 비어 공 크기 · 걸음 수로 잰 거리를 썼으면 그 글
function cameraText() {
  const c = cameraOf(), how = { balls: '공 크기로', steps: '걸음 수로', both: '공 크기 · 걸음 수로' }[c.from];
  if (!how) return '';
  return ` · 카메라 ~ 홈 거리 ${how} 잰 약 ${c.cameraM}m (±${(Math.round(c.cameraErrM * 10) / 10)})`;
}

// 지금 차례에 공이 보일 반지름 범위(영상 px) | null(기준 두 끝 · 거리를 아직 안 넣음)
function expectedBallSize(t) {
  const g = moveGeo(moveSetup());
  return g ? ballSizeRange({ geo: g.geo, aheadM: aheadOf(exp.armed, t) }) : null;
}

// 누른 곳(영상 px cx, cy) 둘레 옆 r · 위아래 ry 네모 — 영상 밖은 자른다
function patchRect(cx, cy, r, { width, height }, ry = r) {
  const x0 = Math.max(0, Math.round(cx - r)), y0 = Math.max(0, Math.round(cy - ry));
  return { x0, y0, w: Math.min(width, Math.round(cx + r)) - x0, h: Math.min(height, Math.round(cy + ry)) - y0 };
}

function snapToBall(mark, rect) {
  const size = expectedBallSize(mark.t);
  if (!size) return { ...mark, snapped: false, needSetup: true };
  const video = videoSize(), cx = mark.x * video.width, cy = mark.y * video.height;
  const box = patchRect(cx, cy, SNAP_CSS * video.width / rect.width, video);
  let hit = null;
  try {
    if (box.w > 2 && box.h > 2) hit = findBall(framePatch(box.x0, box.y0, box.w, box.h), cx - box.x0, cy - box.y0, size);
  } catch { hit = null; }   // 영상 그림을 못 읽는 브라우저 — 못 찾은 것으로
  if (!hit) return { ...mark, snapped: false };
  const x = (box.x0 + hit.x) / video.width, y = (box.y0 + hit.y) / video.height;
  return { ...mark, x, y, err: SNAP_ERR_PX, snapped: true };
}

function addToList(key, mark) {
  const list = (exp.marks[key] || []).filter((b) => b.t !== mark.t);
  exp.marks[key] = [...list, mark];   // 찍은 차례 그대로 — 「마지막 지우기」가 방금 찍은 공을 지운다
  setStatus(`공 ${exp.marks[key].length}개 찍었어요.${snapNote(mark)} 영상 아래 ◀ ▶ 로 넘기며 계속 누르고, 다 찍었으면 「다 찍음」을 눌러요.`);
}

function dropLast(key) {
  exp.marks[key] = (exp.marks[key] || []).slice(0, -1);
  render();
}

// 찍은 것 · 흔들림 기준을 함께 잊는다(그리지는 않는다)
function resetMarks() {
  exp.marks = {};
  exp.shakeRef = null;
  exp.armed = null;
  exp.autoFrom = null;
  exp.zoom = null;
}

function clearMarks() {
  resetMarks();
  render();
}

// 「처음부터 다시」(맨 아래 버튼): 못 찾은 영상이면 위의 「확대 화면으로 고르기」로 데려간다
function onClear() {
  if (exp.kind === 'speed') exp.speed = null;   // 잰 구속도 버린다
  restartAuto();
  clearMarks();
  if (!$('btnZoomOpen').hidden) showPart('btnZoomOpen');
}

// 기준 끝(홈플레이트 · 투수판 · 길이 자 — place 차례)만 남기고 지운다: 저절로 재기 시작할 때
const placeKeys = () => kind().steps.filter((s) => s.place).map((s) => s.key);
const hasTapped = () => Object.keys(exp.marks).some((k) => !placeKeys().includes(k));

// 버튼 없이 저절로 재도 되나: 손으로 찍은 것 · 손으로 연 확대 화면을 지우지 않는다
//  · 구속 두 칸이 아직 앱의 추천이면 분석이 바뀔 때 처음부터 다시 찾는다
const pickingByHand = () => Boolean(exp.zoom) && !exp.zoom.balls;
const maySearch = () => !pickingByHand() && (!hasTapped() || isSuggested('a') || isSuggested('b'));

function clearTapped() {
  const keep = placeKeys();
  exp.marks = Object.fromEntries(Object.entries(exp.marks).filter(([k]) => keep.includes(k)));
  if (!Object.keys(exp.marks).length) exp.shakeRef = null;
  exp.armed = null;
  exp.zoom = null;
  render();
}

// 저절로 찾은 무브먼트 공을 찍는 칸에 한 번 채운다 — 그다음엔 손으로 찍은 공처럼 다시 눌러 고친다
//  · 구속 칸은 놓는 순간 · 마지막 공 시각만 두 칸(a · b)에 채운다
function fillAutoBalls() {
  const got = fillsBalls() ? autoThrow() : null, m = exp.marks;
  if (!got || exp.autoFrom === got.from || m.start || m.end || (m.mid || []).length || m.a || m.b) return;
  exp.autoFrom = got.from;
  if (exp.kind === 'speed') { fillAutoSpeed(got); return; }
  const shake = autoShake(got.ref), fit = (b) => ({ ...b, sx: b.sx + shake.sx, sy: b.sy + shake.sy });
  const onGrid = (b) => fit({ ...b, t: frameCenter(frameOf(b.t)) });   // 손으로 찍은 공과 같은 시각 칸 — 다시 찍으면 그 공을 바꾼다
  Object.assign(m, { start: fit(got.start), mid: got.mid.map(onGrid), end: onGrid(got.end) });
}

// 두 칸의 시각과 틀림은 experiments.js autoSpeedMarks 가 정한다 — 다시 찍으면 그 칸을 바꾼다
//  · 두 칸은 추천일 뿐이다 — 확대 화면을 추천 프레임으로 열고, 사람이 고른 프레임으로 바꾼다
function fillAutoSpeed(got) {
  Object.assign(exp.marks, autoSpeedMarks(got, { fps: fps(), slow: options().slow, stepS: got.stepS }));
  $('expHand').open = true;   // 채운 두 칸의 시각이 보이게(구속은 자동 칸이라 평소엔 접혀 있다)
  openZoom(got);
}

// ── 놓는 · 미트 프레임 고르기(확대 화면) ─────────────────────
//  · 차례: ① 놓는 프레임(a) → ② 미트 프레임(b). 둘 다 골라야 숫자를 보여 주고 저장한다(needsPick)
const lastFrame = () => frameOf(el.video.duration) - 1;
const isView = (view) => Boolean(exp.zoom) && exp.zoom.view === view;
// 구속 두 칸 가운데 아직 앱의 추천인 칸
const isSuggested = (key) => exp.kind === 'speed' && Boolean(exp.marks[key] && exp.marks[key].auto);
const isPicked = (key) => Boolean(exp.marks[key]) && !isSuggested(key);
// AI 가 놓는 순간부터 끝까지 본 공이고 사람이 아직 안 골랐나 — 숫자를 바로 보여 준다(고르면 고른 값이 이긴다)
const isByAi = () => Boolean(exp.zoom && exp.zoom.byAi) && isSuggested('a') && isSuggested('b');
// 구속을 잰 방법(저장할 때 남긴다): 저절로 재기 · AI 가 찾은 공 · 사람이 고른 두 프레임
const speedHow = (r) => (r && r.auto ? 'auto' : isByAi() ? 'ai' : 'hand');
//  · r = 계산한 구속: AI 가 찾았어도 공을 일찍 놓친 것 같으면(speedEndEarly) 사람이 고른다
const needsPick = (r) => Boolean(exp.zoom) && !(isPicked('a') && isPicked('b')) && !(isByAi() && r && r.sane && !speedEndEarly(r));
const DOUBLE_TAP_MS = 500;   // 그 차례의 그림이 보인 뒤 이만큼은 고르기를 안 받는다 — ① 을 두 번 톡톡 누르면 ② 가 앱의 추천으로 골라졌다
const showPart = (id) => $(id).scrollIntoView({ block: 'center' });

// 찾은 공 · 추천 프레임(자동 시각 뒤 첫 프레임)을 기억하고 ① 부터 연다
//  · AI 가 찾은 공은 불확실한지 안 따진다 — 흰 유니폼 앞에서 여러 장 안 보이는 게 보통이라 이 잣대로 재 본 적이 없다
function openZoom({ start, mid, end, stepS, byAi }) {
  const { a, b } = exp.marks, first = (mark) => firstFrameAfter(mark.t, fps(), lastFrame());
  const unsure = !byAi && lostNearEnd([...mid, end], stepS * options().slow);
  startZoom({ balls: [start, ...mid, end], byAi, unsure, auto: { a, b }, first: { a: first(a), b: first(b) } });
}

// 「확대 화면으로 고르기」: 앱이 공을 못 찾은 영상 — 지금 영상 위치에서 ① 부터(손 칸에서 찍은 것은 버린다)
function openByHand() {
  dropAuto();   // 아직 찾는 중이면 그만둔다 — 뒤늦게 찾은 공이 고르던 것을 덮지 않게(다시 찾기는 maySearch 가 막는다)
  exp.marks = {};
  startZoom({ balls: null, auto: {}, first: {} });
  render();
  showPart('expZoomAsk');
}

const asIs = () => ({ at: null, big: false });   // 사람이 아직 안 바꾼 보기

function startZoom(found) {
  exp.zoom = { ...found, looks: { a: asIs(), b: asIs() } };
  showTurn('a');
}

// 그 차례의 확대 화면을 연다: 영상을 고른 프레임(아직이면 추천 프레임, 추천이 없으면 지금 프레임)으로 옮기고, 다 옮기면 그린다
function showTurn(key) {
  const { first } = exp.zoom, now = Math.min(frameOf(el.video.currentTime), lastFrame());
  exp.zoom.key = key;
  openView();
  el.video.pause();
  el.video.currentTime = isPicked(key) ? exp.marks[key].t : frameCenter(first[key] ?? now);
}

// 확대 화면을 (다시) 편다 — 그림이 보일 때까지, 보이고 DOUBLE_TAP_MS 까지는 고르지 못한다
const openView = () => Object.assign(exp.zoom, { view: 'zoom', seenAt: null, shown: null });

// at(누른 때 · 지금, ms)에 고를 수 있나
const canPick = (at) => exp.zoom.shown !== null && at - exp.zoom.seenAt >= DOUBLE_TAP_MS;

// 한 칸을 정했다(확대 화면 · 손 칸): 놓는 순간을 정했고 미트를 아직 안 골랐으면 ② 로 넘어간다(② 를 손 칸에서 찍는 중이면 그대로)
function afterPick(key) {
  const mittByHand = isView('hand') && exp.zoom.key === 'b';
  if (exp.zoom && key === 'a' && !isPicked('b') && !mittByHand) showTurn('b');
  render();
}

// 「이 프레임에서 …」: 확대 화면에 보이는 프레임이 그 차례의 칸이 된다(손으로 찍은 칸)
//  · 넘기는 중이면 영상 시각이 아니라 그려진 프레임을 쓴다 — 사람이 본 그림과 고른 프레임이 같아야 한다
//  · 재생 중에는 확대 화면이 멈춰 있다 → 영상만 멈춘다(멈춘 프레임을 보고 다시 누른다)
//  · bat = 미트가 아니라 배트에 맞은 순간이다(flightOf)
function pickHere(e, bat = false) {
  if (!el.video.paused) { el.video.pause(); return; }
  if (!canPick(e.timeStamp) || justPicked(e)) return;   // timeStamp = 누른 때(폰이 바빠 늦게 전해져도 맞다)
  const { key, shown } = exp.zoom;
  exp.zoom.pickedAt = e.timeStamp;
  exp.marks[key] = { t: frameCenter(shown), zoomed: true, bat };   // zoomed = 확대 화면에서 고른 칸(pickedTooFast)
  afterPick(key);
}

// 영상을 틀었다 멈췄다: 멈춘 프레임으로 확대 화면을 다시 그린다(그릴 때까지 옛 그림을 고르지 못하게)
function onPaused() {
  if (!isView('zoom') || !$('expBox').open) return;
  exp.zoom.shown = null;
  step(0);
}

// 확대 화면을 눌렀다: 누른 자리를 가운데로 — 그 차례 동안 프레임을 넘겨도 그 자리에 둔다
function onZoomTap(e) {
  const { box, looks, key, shown } = exp.zoom, c = $('zoomView');
  if (shown === null) return;   // 아직 앞 차례의 그림이다
  looks[key].at = pointInBox(box, e.offsetX / c.clientWidth, e.offsetY / c.clientHeight);
  renderZoom();
}

// 방금 골랐나: 고르면 저장하기 버튼이 나타나거나 사라져 누르던 자리에 다른 버튼이 온다 — 두 번 톡톡의 둘째는 안 받는다
const justPicked = (e) => e.timeStamp - exp.zoom.pickedAt < DOUBLE_TAP_MS;

// 「이 구속 저장하기」: 저장 칸으로 간다
function onGoSave(e) {
  if (justPicked(e)) return;
  showPart('stuffSave');
  $('stuffSave').focus({ preventScroll: true });
}

// 「영상 전체」: 손으로 연 화면에서 자리를 다시 잡는다
function showWhole() {
  exp.zoom.looks[exp.zoom.key] = asIs();
  renderZoom();
}

// 「더 크게」 ↔ 「원래 크기로」 — 되돌릴 때는 가운데도 앱이 잡은 자리로(잘못 눌렀을 때 돌아갈 길)
//  · 앱이 잡은 자리가 없으면 누른 자리에 둔다(처음으로 가는 것은 「영상 전체」)
function toggleBig() {
  const look = exp.zoom.looks[exp.zoom.key];
  look.big = !look.big;
  if (!look.big && !pickingByHand()) look.at = null;
  renderZoom();
}

// 「안 보여요」: 그 차례에 알릴 말이 있으면(미트가 가려진 영상은 못 잰다) 먼저 알리고, 없으면 바로 손 칸으로 간다
function onCantSee(e) {
  if (justPicked(e)) return;
  exp.speed = null;   // 앞에 잰 구속도 못 믿는다 — 돌아와 숫자가 다시 보이면 그때 다시 기억한다
  if (!KINDS.speed.turns[exp.zoom.key].blind) { leaveZoom(); return; }
  exp.zoom.view = 'blind';
  render();
  showPart('zoomBlind');
}

// 「확대 화면으로 돌아가기」: 고른 것 · 보던 자리는 그대로 둔다
function closeBlind() {
  openView();
  render();
  showPart('expZoomAsk');
}

// 안 보인다고 한 칸은 비운다 — 골라 둔 프레임이 숫자로 되살아나지 않게(다른 칸은 그대로 둔다)
function toHand() {
  delete exp.marks[exp.zoom.key];
  exp.zoom.view = 'hand';
}

// 이 차례를 손으로 찍는 칸에서 이어 간다
function leaveZoom() {
  toHand();
  $('expHand').open = true;
  render();   // 확대 화면이 접힌 뒤에 옮겨야 손 칸이 보이는 자리에 온다
  showPart('expHand');
}

// 「확대 화면에서 다시 고르기」: 손 칸에서 찍은 것을 버리고 앱의 추천부터(없으면 빈 칸으로) 다시 고른다(다른 칸은 그대로 둔다)
function backToZoom() {
  const { key, auto } = exp.zoom;
  delete exp.marks[key];
  if (auto[key]) exp.marks[key] = auto[key];
  showTurn(key);
  render();
  showPart('expZoomAsk');
}

// 고르기 버튼: 아직 못 고르는 동안 흐리게 보인다(누르기를 막는 것은 pickHere)
function renderReady() {
  if (!isView('zoom')) return;
  for (const id of ['btnZoomHere', 'btnZoomBat']) $(id).setAttribute('aria-disabled', String(!canPick(performance.now())));
}

// 둘 다 골라 숫자가 나왔으면 다음 할 일은 저장이다 — 주황 버튼을 「이 구속 저장하기」에 넘긴다
function renderNext(done) {
  $('btnZoomSave').hidden = !done;
  $('btnZoomHere').classList.toggle('primary', !done);
}

// ①② 버튼(고른 차례엔 ✓ — ② 는 ① 을 고른 뒤에 열린다) · 고르기 버튼 글
function renderTurn() {
  const { key, looks, balls } = exp.zoom, turn = KINDS.speed.turns[key];
  for (const b of $('zoomTurns').children) {
    b.setAttribute('aria-pressed', String(b.dataset.turn === key));
    b.classList.toggle('done', isPicked(b.dataset.turn));
  }
  $('btnTurnMitt').disabled = !isPicked('a');
  $('btnZoomHere').textContent = turn.here;
  $('btnZoomBat').hidden = key !== 'b';
  $('btnZoomNo').textContent = turn.no;
  $('btnZoomBig').textContent = looks[key].big ? '원래 크기로' : '더 크게';
  $('btnZoomBig').disabled = !balls && !looks[key].at;   // 영상 전체를 보는 중 — 어디를 크게 볼지 먼저 누른다
  $('btnZoomWhole').hidden = Boolean(balls) || !looks[key].at;
  $('zoomSeek').hidden = Boolean(balls);   // 추천 프레임이 없으면 어디로든 갈 수 있게 재생 막대를 함께 둔다
}

// 확대 화면으로 구속을 재 보라고 권할 영상인가 — 안내 글(page-autoball.js)과 주황 버튼이 같은 답을 쓴다
const offersZoom = () => exp.kind === 'speed' && el.video.videoWidth > 0 && !fpsUnknown() && !(autoTooShort() && !holdsPitch());

// 영상 전체에 공이 홈까지 가는 시간이 담기나: 첫 프레임에 놓고 마지막 프레임에 닿았다고 해도 너무 빠르면(pickedTooFast 와 같은 잣대) 골라도 숫자가 막힌다
function holdsPitch() {
  const r = pitchSpeed({ t1: frameCenter(0), t2: frameCenter(lastFrame()), fps: fps(), slow: options().slow, distance: inputValue('flight') });
  return Boolean(r) && r.low <= AUTO_END_KMH;
}

// 확대 화면으로 가는 버튼 둘
//  · 자동으로 못 찾은 바로 뒤: 안내 글 밑의 주황 버튼(btnZoomOpen, 손으로 찍기 시작하면 접는다) · 「자동으로 재기」는 보조 모양
//  · 손 칸(btnZoomBack): 공을 못 찾은 구속 영상이면 여는 버튼, 확대 화면에서 넘어왔으면 돌아가는 버튼
function renderToZoom() {
  const b = $('btnZoomBack'), usable = exp.kind === 'speed' && el.video.videoWidth > 0 && !fpsUnknown();
  const missed = offersZoom() && !exp.zoom && autoMissed(), offer = missed && !hasTapped();
  $('btnZoomOpen').hidden = !offer;
  $('btnAutoBall').classList.toggle('primary', !missed && !pickingByHand());
  b.hidden = !(usable && !offer && (exp.zoom ? isView('hand') : !autoResult()));
  b.textContent = exp.zoom ? '확대 화면에서 다시 고르기' : '확대 화면으로 고르기';
}

// 재생 막대의 값 = 프레임 번호
function renderSeek(frame) {
  const bar = $('zoomSeek');
  bar.max = String(lastFrame());
  bar.value = String(frame);
}

// 확대 화면에 그릴 네모(영상의 0~1)
function boxNow(t) {
  const { balls, key, looks } = exp.zoom, look = looks[key], size = videoSize();
  if (!balls) return handBox(size, look);
  return key === 'a' ? releaseBox(balls, size, look) : zoomBox(balls, t, size, options().slow, look);
}

// 네모가 영상 밖까지 걸치면(영상 전체 보기) 영상을 통째로 놓는다 — 사파리는 영상 밖까지 잘라 그리라고 하면 아무것도 안 그린다
function paintBox(canvas, v, box) {
  if (box.w <= 1 && box.h <= 1) { paint(canvas, v, box); return; }
  const side = canvas.width = canvas.height = Math.round(canvas.clientWidth * (window.devicePixelRatio || 1));
  canvas.getContext('2d').drawImage(v, -box.x / box.w * side, -box.y / box.h * side, side / box.w, side / box.h);
}

// 그림 밑 글자의 앞부분: 추천에서 몇 장 떨어졌나(추천이 없으면 빈 글자)
function offsetText(frame) {
  const { balls, first, key } = exp.zoom;
  if (!balls) return '';
  return `${key === 'a' ? offsetFromRelease(frame, first.a) : offsetFromFirst(frame, first[key])} · `;
}

// 확대 화면을 지금 영상 프레임으로 그린다 — 옮기는 중이면 앞 그림을 두고, 다 옮기면(seeked) 다시 부른다
function renderZoom() {
  const v = el.video, canvas = $('zoomView'), usable = v.videoWidth > 0 && !fpsUnknown(), on = isView('zoom') && usable;
  $('expZoomAsk').hidden = !on;
  $('zoomBlind').hidden = !(isView('blind') && usable);
  renderToZoom();
  if (!on) return;
  renderTurn();
  renderReady();
  if (!canvas.clientWidth || v.seeking || v.readyState < 2) return;   // 다른 탭이면 폭이 0 — 돌아올 때 그린다
  const { key } = exp.zoom, frame = Math.min(frameOf(v.currentTime), lastFrame()), t = frameCenter(frame);
  const picked = isPicked(key) && frameOf(exp.marks[key].t) === frame;
  exp.zoom.shown = frame;
  if (exp.zoom.seenAt === null) {
    exp.zoom.seenAt = performance.now();
    setTimeout(renderReady, DOUBLE_TAP_MS + 10);   // 조금 넉넉히 — 타이머가 일찍 깨면 흐린 채로 남는다
  }
  renderReady();
  exp.zoom.box = boxNow(t);
  paintBox(canvas, v, exp.zoom.box);
  renderSeek(frame);
  $('zoomCap').textContent = `${offsetText(frame)}${timeText(t)}${picked ? ' · ✓ 고름' : ''}`;
}

// 찾은 공은 재기 첫 프레임을 기준으로 흔들림을 쟀다 → 손으로 찍는 기준(shakeRef)으로 옮길 양 { sx, sy }
//  · 아직 기준이 없으면 그 첫 프레임을 기준으로 삼는다(뒤에 찍는 홈 · 투수판이 같은 기준을 쓴다)
function autoShake(ref) {
  const none = { sx: 0, sy: 0 };
  if (!ref) return none;
  let frame = null;
  try { frame = shrunkImage(ref.image); } catch { return none; }
  if (!exp.shakeRef) { exp.shakeRef = { t: ref.t, frame }; return none; }
  const s = measureShake(exp.shakeRef.frame, frame);
  return s ? { sx: s.dx / frame.width, sy: s.dy / frame.height } : none;
}

// ── 계산 · 글 ────────────────────────────────────────────────
const inputOf = (key) => $('expHand').querySelector(`[data-key="${key}"]`);
const inputValue = (key) => Number(inputOf(key).value);
const videoSize = () => ({ width: el.video.videoWidth, height: el.video.videoHeight });

// 무브먼트 공: 영상에서 찾은 공만 쓴다(못 찾은 공은 손가락 오차가 공 휨만큼 커서 범위로도 못 감싼다)
//  · 사이 공이 셋 이상(공 다섯)이어야 놓는 순간 공을 잘못 맞춘 것이 길 흩어짐으로 드러난다(셋이면 길이 공을 다 지나 못 잰다)
const MIN_FOUND_MIDS = 3;
const foundMids = (m) => (m.mid || []).filter((b) => b.snapped);
// 저절로 찾은 마지막 공을 홈 도착으로 썼는데 평균 구속이 너무 빠르다 — 공을 홈에 닿기 전에 놓쳤다
//  · 평균 150 km/h = 놓을 때 약 157 — 거의 아무도 못 던진다. 정답 아는 시험 영상(135 km/h): 끝 0.1초를 투수 다리에 가려 놓치자
//    평균 129 → 156 km/h · 떠오름 39 → 7 cm 로 틀렸다(손으로 홈 순간을 찍으면 34 cm · 범위 11~57)
const AUTO_END_KMH = 150;
const autoEnd = () => Boolean(exp.marks.end && exp.marks.end.auto);
//  · 구속을 넣었으면 이 거르기는 안 하고 아래 확인 줄만 남는다. 구속 칸에서 잰 구속을 빌렸을 때는 그대로 거른다
//    — 빌린 값이 아니라 첫 공 ~ 끝 공 시각으로 센 평균(ballsKmh)으로 본다. 구속만 고쳐도 끝 공 자리는 여전히 틀리다(docs/MOVE_BENCH.md)
//  · 157 km/h 넘게 던지는 투수는 자동 끝 공으로는 숨겨진다 — 미트 닿는 순간을 손으로 찍으면 나온다
const tooFast = (r) => !(inputValue('kmh') > 0) && r.ballsKmh > AUTO_END_KMH;
const endTooSoon = (r) => autoEnd() && (tooFast(r) || sizesSayEarly());
// 저절로 채운 미트 프레임이 홈 전이다(공을 놓쳤다): 평균이 너무 빠르거나, 걸음 수를 넣었으면 공 크기가 아직 홈 크기가 아니다
//  · 구속 칸도 평균으로 본다: 평균 150 = 화면에 보이는 놓는 순간 속도 158(KINDS.speed 의 글). AI 가 찾은 공과 사람이 고른 공이 같은 기준을 쓴다
const speedTooFast = (r) => (r.avgKmh ?? r.kmh) > AUTO_END_KMH;
const speedEndEarly = (r) => speedTooFast(r) || speedSizesEarly();
// 확대 화면에서 고른 구속이 너무 빠르다 — 고른 미트 프레임이 이르거나 놓는 프레임이 늦다(두 칸 다 손 칸에서 찍었으면 안 막는다)
//  · 한 장 틀린 몫을 뺀 평균까지 넘을 때만 막는다: 30fps 는 한 장 차이로 평균 141 → 152 km/h 라 가운데 값만 보면 맞게 고른 것도 막혔다(docs/MEASURE_MAP.md)
//  · 가운데 값만 넘으면 숫자를 보여 주고 한 번 더 확인하라고 알린다(checkFastNote)
const pickedTooFast = (r) => exp.kind === 'speed' && [exp.marks.a, exp.marks.b].some((m) => m && m.zoomed) && r.avgLow > AUTO_END_KMH;
// 숨긴 결과(일찍 끊긴 자동 끝 공 · 아직 안 고른 놓는 · 미트 프레임 · 닿는 순간이 안 보인다고 한 영상 · 너무 빠르게 나온 고른 프레임) — 저장도 못 하게 한다
const hiddenResult = (r) => Boolean(r) && (needsPick(r) || isView('blind') || pickedTooFast(r) || (exp.kind === 'move' && endTooSoon(r)));

// ── 구속 칸에서 잰 구속을 무브먼트에 빌려 주기 ──
// ① · ② 를 사람이 다 고른 구속만 기억한다. 가려진 숫자 · 이상한 값 · 배트에 맞은 순간까지로 잰 값이면 앞의 것도 잊는다
//  · 고르는 중(한 칸이라도 추천 · 빈 칸)에는 앞에 잰 값을 그대로 둔다 — 잴 것을 바꿨다 오면 두 칸이 비어 있다
function rememberSpeed(r) {
  const { a, b } = exp.marks;
  if (exp.kind !== 'speed' || !isPicked('a') || !isPicked('b')) return;
  const good = r && r.sane && !hiddenResult(r) && !b.bat;
  exp.speed = good ? { shown: r.kmh, kmh: r.avgKmh, low: r.avgLow, high: r.avgHigh, from: a.t, to: b.t, ...speedBase() } : null;
}

// 구속이 이 값들로 나왔다 — 하나라도 달라졌으면 그 구속은 이제 맞지 않는다
const speedBase = () => ({ flight: inputValue('flight'), fps: fps(), slow: options().slow });
const SPEED_BASE_TEXT = {
  flight: ['날아간 거리', (v) => `${v}m`],
  fps: ['초당 프레임', (v) => `${v}fps`],   // 고르는 칸과 같은 말
  slow: ['촬영 속도', (v) => (v === 1 ? '일반 영상' : `${v}배 느림`)],
};

// 무브먼트가 구속 칸의 구속을 쓰는 자리인가
//  · 투수 뒤 중계 화면만: 폰 두 자리는 끝 공 자리가 틀린 몫이 커서 구속만 고치면 나아지지 않는다(docs/MOVE_BENCH.md)
//  · 사람이 넣은 구속이 먼저다
const wantsSpeed = () => exp.kind === 'move' && viewPick() === 'center' && !(inputValue('kmh') > 0);

// 무브먼트가 쓸 구속 칸의 구속 | null
function borrowedSpeed() {
  const { start, end } = exp.marks;
  return wantsSpeed() && exp.speed && start && end && !whyNotSpeed() ? exp.speed : null;
}

// 기억한 구속을 못 쓰는 까닭 | ''
//  · 같은 공이어야 한다(영상 하나에 공이 여럿일 수 있다 → ① ~ ② 와 찍은 공의 시각이 겹치나) — 한쪽만 찍어도 어긋나면 바로 알린다
function whyNotSpeed() {
  const s = exp.speed, { start, end } = exp.marks, now = speedBase();
  const changed = Object.keys(now).filter((key) => s[key] !== now[key]).map((key) => {
    const [name, show] = SPEED_BASE_TEXT[key];
    return `${name}(잴 때 ${show(s[key])} · 지금 ${show(now[key])})`;
  });
  if (changed.length) return `잴 때와 다른 것이 있어요 — ${changed.join(', ')}`;
  return (start && start.t >= s.to) || (end && end.t <= s.from) ? '그때 잰 공과 지금 찍은 공이 달라요' : '';
}

// 카메라 자리 바로 밑의 한 줄: 구속부터 재라 · 잰 구속을 못 쓰는 까닭 | ''
//  · 찍기 전에 보여야 한다 — 잴 것을 바꾸면 무브먼트에서 찍은 표시가 지워진다
function speedHint() {
  if (!wantsSpeed()) return '';
  return exp.speed ? whyNotText() : KINDS.move.speedFirst;
}

function whyNotText() {
  const why = whyNotSpeed();
  return why && `「구속」에서 잰 ${fmt(exp.speed.shown)} km/h는 쓰지 않아요. ${why}.`;
}

// 구속을 잴 거리(m): 칸의 거리는 홈플레이트 뒤 끝까지다. 배트에는 앞쪽 끝쯤에서 맞는다고 보고 홈플레이트 길이만큼 뺀다
const BAT_AHEAD_M = 0.43;
const flightOf = (hit) => inputValue('flight') - (hit.bat ? BAT_AHEAD_M : 0);

// 구속 칸은 투구 거리 칸이 없다 — 날아간 거리로 리그를 가른다(정식 16.94 · 리틀 12.52m)
const leagueOf = (flightM) => (flightM < PITCH_DISTANCE.little ? 'little' : 'pro');

// 앞 · 뒤 폰 영상 구속 칸: 걸음 수를 넣었을 때만 공 크기로 자동 끝 공이 홈 전인지 본다(무브먼트와 같은 잣대)
//  · 걸음 수가 없으면 못 가린다 — 홈플레이트가 화면 어디인지 몰라 끝 공 자리만으로는 모른다
//    (시험 영상: 가려져 끊긴 끝 공도 제대로 된 끝보다 화면 높이 3~6% 위일 뿐이고, 그 자리는 카메라 자리마다 다르다)
function speedSizesEarly() {
  const got = autoThrow(), flightM = inputValue('flight');
  const cam = got && cameraFromSteps(inputValue('steps'), leagueOf(flightM));
  if (!cam) return false;
  return endBeforePlate({ balls: [...got.mid, got.end], tRelease: got.start.t, end: got.end, cameraM: cam.m, flightM, slow: options().slow });
}

// 공 크기와 따로 잰 카메라 거리(적은 값 · 걸음 수, m) | 0
function ownCameraM() {
  const steps = isPhone() ? cameraFromSteps(inputValue('steps'), inputOf('league').value) : null;
  return inputValue('camera') || (steps ? steps.m : 0);
}

// 투수 뒤 폰 영상에서 자동 끝 공이 홈 전인가(공 크기가 아직 홈 크기까지 안 줄었다 — endBeforePlate)
//  · 중계 중견수 화면은 빼다 — 카메라가 멀어 공 크기가 거의 안 바뀐다(ballCamera 와 같다)
function sizesSayEarly() {
  const m = exp.marks, cameraM = ownCameraM();
  if (!isPhone() || calcView() !== 'center' || !(cameraM > 0)) return false;
  return endBeforePlate({ balls: [...foundMids(m), m.end], tRelease: m.start.t, end: m.end, cameraM, flightM: inputValue('flight'), slow: options().slow });
}

// 계산이 안 되는 까닭 | null. 사이 공이 두 순간 밖이면 안 된다(첫 · 마지막 공을 거리의 두 끝으로 쓰기 때문)
function moveProblem(m) {
  if (!m.start.snapped || !m.end.snapped || foundMids(m).length < MIN_FOUND_MIDS) return KINDS.move.lost;
  return foundMids(m).every((b) => b.t > m.start.t && b.t < m.end.t) ? null : KINDS.move.outside;
}

const usedMarks = (m) => [m.p, m.q, m.rp, m.rq, m.start, ...foundMids(m), m.end].filter(Boolean);
const pitchPath = (m) => [m.start, ...foundMids(m), m.end].map(steady);

function compute() {
  if (fpsUnknown()) return null;
  const m = exp.marks, base = { fps: fps(), slow: options().slow };
  if (!kind().ready(m)) return autoResult();   // 손으로 다 찍었으면 그 값이 이긴다
  if (exp.kind === 'speed') {
    return releaseSpeed(pitchSpeed({ ...base, t1: m.a.t, t2: m.b.t, err1: m.a.err, err2: m.b.err, distance: flightOf(m.b) }));
  }
  if (exp.kind === 'spin') return spinRate({ ...base, t1: m.a.t, t2: m.b.t, turns: inputValue('turns') });
  const plate = m.p && m.q ? { p: m.p, q: m.q } : null;
  if (exp.kind === 'move') {
    if (moveProblem(m)) return null;
    const pitch = { flightM: inputValue('flight'), kmh: inputValue('kmh'), measured: borrowedSpeed() };
    return movement({ ...base, ...moveSetup(), ...pitch, balls: pitchPath(m) });
  }
  const ruler = plate ? { ...plate, meters: inputValue('cm') / 100 } : null;
  return launch({ ...base, a: m.a, b: m.b, ruler, size: videoSize() });
}

// 가로 휨 글: 팔 쪽 · 글러브 쪽(범위가 0을 넘나들면 방향을 말하지 않는다)
function breakSideText(hb) {
  const a = armSide(hb, options().hand);
  if (!a.side) return `가로 휨 방향 판단 어려움 (팔 쪽 + 로 ${a.low}~${a.high} cm)`;
  const s = a.side === 'arm' ? 1 : -1, [lo, hi] = [a.low * s, a.high * s].sort((x, y) => x - y);
  return `가로 휨 ${a.side === 'arm' ? '팔 쪽' : '글러브 쪽'} 약 ${a.cm * s} cm (범위 ${lo}~${hi})`;
}

function moveText(r) {
  const ivb = `떠오름(중력 뺀) 약 ${r.ivb.cm} cm (범위 ${r.ivb.low}~${r.ivb.high})`;
  const avg = inputValue('kmh') > 0 || borrowedSpeed() ? '' : ` · 평균 약 ${r.avgKmh} km/h`;   // 넣은 구속 · 구속 칸의 구속에서 센 것이면 안 보인다
  return `${breakSideText(r.hb)} · ${ivb} · 실제로 떨어진 양 약 ${r.dropCm} cm${avg} · 공 ${r.balls}개 · ${r.flightS.toFixed(2)}초${cameraText()}`;
}

// 구속 칸의 구속으로 계산했으면 결과 밑에 붙일 알림 [] | [글]
function speedNote() {
  if (!wantsSpeed() || !exp.speed) return [];
  const { shown, kmh, low, high } = exp.speed, why = whyNotText();
  if (why) return [node('small', 'warn', why)];
  return [node('small', '', `「구속」에서 잰 ${fmt(shown)} km/h(날아간 동안 평균 ${kmh} km/h · 범위 ${low}~${high})로 날아간 시간을 계산했어요.`)];
}

// 무브먼트 주의: 이상한 값 · 범위를 넓히는 두 까닭(느린 영상 · 놓는 순간 공을 못 찾음)
function moveWarnings(r) {
  return [
    fps() * options().slow < 120 && '범위를 좁히려면 120 · 240fps 슬로모션으로 찍어 주세요.',
    foundMids(exp.marks).length < exp.marks.mid.length && '찾지 못한 사이 공(빨간 점)은 빼고 계산했어요.',
    r.offPath && '점 하나가 공이 날아간 길에서 벗어나 있어요. 점마다 공 위에 있는지 보고 다시 찍어 주세요. 다 맞는데도 그렇다면 카톡 · SNS · 화면 녹화로 시간이 틀어진 영상일 수 있어요.',
    usedMarks(exp.marks).some((b) => b.shakeLost) && '화면 흔들림을 재지 못한 프레임이 있어요. 폰을 고정해 찍었다면 괜찮고, 손에 들고 찍었다면 범위보다 틀릴 수 있어요.',
    autoEnd() && '마지막 공은 자동으로 찾았어요. 그 공이 미트에 닿는 순간이 맞는지 영상에서 확인해 주세요 — 투수 몸에 가려 일찍 끊기면 떠오름이 크게 틀릴 수 있어요. 아니면 미트에 닿는 프레임에서 「홈에 닿는 순간의 공」을 다시 찍어 주세요.',
  ].filter(Boolean);
}

// 「촬영 속도」(위 분석 설정)는 영상을 바꿔도 그대로 남는다 → 구속 · 회전수에 어떤 배수를 썼는지 늘 보이고, 값이 이상하면 그것부터 짚는다
//  · 리플레이를 분석하느라 2배로 둔 채 일반 영상의 구속을 재서 305 km/h 가 나왔다(2026-12-03)
const AI_NOTE = '놓는 순간의 속도(구속계와 같은 뜻)로 어림한 값이에요. 노란 선은 공이 지나간 길이에요. 공과 어긋나면 아래 확대 화면에서 두 프레임을 골라 고칠 수 있어요.';
const slowText = () => (options().slow === 1 ? '' : ` · 촬영 속도 ${options().slow}배 느린 영상으로 계산`);
const slowCheck = () => (options().slow === 1 ? null
  : `위 「촬영 속도」가 ${options().slow}배 느림으로 되어 있어요. 이 영상이 보통 빠르기면 「일반 영상」으로 바꿔 주세요. 아니면 찍은 프레임 · 거리를 다시 확인해 주세요.`);

// 구속 재기 + 아는 구속 → [거꾸로 잰 배속 글, 「이 배속으로 두기」 버튼] (아는 구속이 없으면 []) — 결과 줄(p) 뒤에 붙인다
//  · 버튼을 누르면 위 「촬영 속도」가 그 배수가 되고, 같은 리플레이의 회전수 · 동작 분석이 그 배수로 계산된다
function knownSlow(r) {
  const known = inputValue('known'), s = slowFromKnown(r, options().slow, known);
  if (!s) return [];
  const line = node('span', '', ` · ${fmt(known)} km/h 로 거꾸로 재면 이 영상은 약 ${s.slow}배 느려요(범위 ${s.low}~${s.high}배) `);
  const slow = options().slow;
  if (slow >= s.low && slow <= s.high) return [line];   // 지금 배수가 범위 안이면 이미 맞다(누를 때마다 0.1 씩 오가지 않게)
  const b = node('button', 'mo-btn', `촬영 속도를 ${s.slow}배로 두기`);
  b.type = 'button';
  // 칸 자체에서 change 를 올린다 — 폼에서 올리면 app.js 가 이름 없는 칸으로 보고 다시 계산하지 않는다
  b.addEventListener('click', () => {
    const box = el.setup.elements.slow;
    setSlow(box, s.slow);
    box.dispatchEvent(new Event('change', { bubbles: true }));
  });
  return [line, b];
}

// 저절로 잰 타구(page-autoball.js autoLaunch)
function autoText(r) {
  const speed = r.kmh === null ? '타구 속도는 위에 선수 키를 적으면 나와요' : `타구 속도 약 ${fmt(r.kmh)} km/h (범위 ${fmt(r.low)}~${fmt(r.high)})`;
  const degRange = r.distanceM ? ` (범위 ${r.degLow}~${r.degHigh}°)` : '';   // 앞 · 뒤 영상은 카메라 거리 · 기울기 어림까지 범위에 넣는다
  return `발사각 약 ${r.deg}°${degRange} · ${speed}${slowText()}`;
}

// 저절로 잰 타구의 주의: 키는 앞 선수 것이 남아 있을 수 있어 무엇으로 계산했는지 늘 알린다
function autoWarnings(r) {
  const camera = r.distanceM && (r.guessed
    ? `앞 · 뒤에서 찍은 영상이라 카메라와 타자 사이를 약 ${fmt(r.distanceM)}m(폰 기본 카메라 1배)로 어림해 계산했어요. 줌을 썼거나 실제 거리가 다르면 위 칸에 적어 주세요.`
    : `카메라와 타자 사이 ${fmt(r.distanceM)}m로 계산했어요.`);
  if (r.kmh === null) return [camera].filter(Boolean);
  const height = `선수 키 ${r.cm}cm로 계산했어요. 다른 선수면 위에서 키를 고쳐 주세요.`;
  return (r.sane ? [height] : [slowCheck() || '타구 속도가 이상해요.', height]).concat(camera || []);
}

// 저절로 잰 구속(page-autoball.js autoSpeed) — 놓는 순간 빠르기라 구속계와 같은 뜻
function autoSpeedText(r) {
  if (r.kmh === null) return '구속은 위에 투수 키를 적으면 나와요';
  return `놓는 순간 약 ${fmt(r.kmh)} km/h (범위 ${fmt(r.low)}~${fmt(r.high)}) · 공 ${r.balls}개로 잼${slowText()}`;
}

function autoSpeedWarnings(r) {
  if (r.kmh === null) return [];
  const height = `투수 키 ${r.cm}cm로 계산했어요. 다른 선수면 위에서 키를 고쳐 주세요.`;
  return r.sane ? [height] : [slowCheck() || '구속이 이상해요.', height];
}

// 결과 → [본문, 덧붙일 주의들]
function resultText(r) {
  const check = '찍은 프레임 · 거리 · 촬영 속도를 다시 확인해 주세요.';
  if (exp.kind === 'speed' && r.auto) return [autoSpeedText(r), autoSpeedWarnings(r)];
  if (exp.kind === 'spin' && r.auto) {
    const half = '포심처럼 실밥이 반 바퀴마다 같아 보이는 공은 두 배로 나올 수 있어요. 구종에 비해 너무 높으면 반으로 보세요.';
    return [`약 ${fmt(r.rpm)} rpm (범위 ${fmt(r.low)}~${fmt(r.high)}) · 한 바퀴 약 ${r.frames}장${slowText()}`, [r.sane ? half : slowCheck() || check]];
  }
  if (exp.kind === 'speed') {
    const warn = [!r.sane && (slowCheck() || check)].filter(Boolean);
    if (isByAi()) return [`구속 약 ${fmt(r.kmh)} km/h (범위 ${fmt(r.low)}~${fmt(r.high)}) · AI가 찾은 공 ${exp.zoom.balls.length}개${slowText()}`, [...warn, AI_NOTE]];
    const until = exp.marks.b.bat ? ' · 배트에 맞은 순간까지' : '';
    return [`약 ${fmt(r.kmh)} km/h (범위 ${fmt(r.low)}~${fmt(r.high)})${until} · ${r.frames}프레임 사이${slowText()}`, warn];
  }
  if (exp.kind === 'spin') {
    const warn = [r.tooFast && '한 바퀴가 4프레임도 안 걸려요. 이 영상으로는 실제 회전을 놓쳤을 수 있어요.', !r.sane && (slowCheck() || check)].filter(Boolean);
    return [`약 ${fmt(r.rpm)} rpm (범위 ${fmt(r.low)}~${fmt(r.high)}) · ${r.frames}프레임 사이${slowText()}`, warn];
  }
  if (exp.kind === 'move') {
    return [moveText(r), moveWarnings(r)];
  }
  if (r.auto) return [autoText(r), autoWarnings(r)];
  const speed = r.kmh === null ? '타구 속도는 길이를 아는 두 끝과 실제 길이를 넣으면 나와요' : `타구 속도 약 ${fmt(r.kmh)} km/h`;
  return [`발사각 약 ${r.deg}° · ${speed} · ${r.frames}프레임 사이`, [!r.saneDeg && '각도가 이상해요. 공 두 개를 순서대로 찍었는지 확인해 주세요.', !r.sane && check].filter(Boolean)];
}

// 계산이 안 된 까닭: 무브먼트는 사이 공이 범위 밖인지 먼저 본다
const failText = () => viewHint() || (needsDistance() && distanceHelp()) || (exp.kind === 'move' && moveProblem(exp.marks))
  || (isCenter() ? KINDS.move.failCenter : kind().fail);

// 휨이 말이 안 될 때 글: 마지막 공을 일찍 놓침 → 공 크기 거리만으로 범위가 넓음 → 그 밖(끝 · 거리 · 프레임 확인)
function insaneText(r) {
  if (endTooSoon(r)) return KINDS.move.autoEnd;
  const cam = cameraOf();
  return isCenter() && cam.from === 'balls' ? KINDS.move.wideBallCamera(cam) : KINDS.move.insane;
}

// 「버튼 이름」이 줄 사이에서 끊기지 않게 — 그 안의 빈칸을 줄이 안 바뀌는 빈칸으로
const keepNames = (text) => text.replace(/「[^」]*」/g, (name) => name.replaceAll(' ', '\u00a0'));

// 안내 [첫 문장, 나머지]: 첫 문장만 크게, 나머지는 작은 글씨
function showGuide(out, [head, more]) {
  out.replaceChildren(head + ' ', node('small', '', keepNames(more)));
}

// 놓는 · 미트 프레임을 아직 안 골랐을 때 안내 | null(다 골랐다 · 확대 화면으로 재는 영상이 아니다)
function pickText(r) {
  if (!exp.zoom) return null;
  const { key } = exp.zoom, turn = KINDS.speed.turns[key];
  if (isView('blind')) return turn.blind;
  if (isView('hand') && !exp.marks[key]) return turn.hand;
  if (!needsPick(r)) return null;
  if (pickingByHand() && turn.find) return turn.find;
  if (key !== 'b') return turn.ask;
  if (r && speedEndEarly(r)) return KINDS.speed.askEarly;
  return exp.zoom.unsure ? KINDS.speed.askUnsure : turn.ask;
}

// 고른 ① 이 앱이 본 놓는 순간과 많이 다르면 숫자 밑에 붙일 알림 [] | [글] — 막지는 않는다
function farPickNote() {
  if (!exp.zoom || !exp.zoom.balls) return [];   // 손으로 연 화면은 앱이 본 순간이 없다
  const shotFps = fps() * options().slow;   // 실제 1초에 찍은 장 수
  const text = farPickText(frameOf(exp.marks.a.t), exp.zoom.first.a, shotFps);
  return text ? [node('small', 'warn', text)] : [];
}

// 불확실하다고 알린 미트 추천을 그대로 골랐으면 숫자 바로 밑에 붙일 알림 [] | [글] — 배트에 맞은 순간으로 골랐으면 미트 이야기가 아니다
function unsurePickNote() {
  const { b } = exp.marks;
  const kept = exp.zoom && exp.zoom.unsure && !b.bat && frameOf(b.t) === exp.zoom.first.b;
  return kept ? [node('small', 'warn', KINDS.speed.keptUnsure)] : [];
}

// 막지 않은 구속이 158km/h(평균 150)를 넘으면 숫자 밑에 붙일 알림 [] | [글] — 말이 안 되는 값(sane 아님)은 이미 다시 확인하라고 한다
const checkFastNote = (r) => (r.sane && speedTooFast(r) ? [node('small', 'warn', KINDS.speed.checkFast)] : []);

// 실제 1초에 찍은 장 수가 적은 영상으로 잰 구속이면 숫자 밑에 붙일 안내 [] | [글]: 한 장을 잘못 고르면 구속이 몇 % 달라지나
//  · 슬로 배수를 골랐으면 그만큼 곱한 장 수로 본다(30fps 파일이라도 4배 느린 영상이면 120장) · AI 가 찾은 공은 사람이 장을 고르지 않아 촬영 속도만 알린다
const FEW_FPS = 50;
function fewFramesNote(r) {
  const shot = Math.round(fps() * options().slow);
  if (shot >= FEW_FPS) return [];
  const step = isByAi() ? '' : `이 영상은 초당 ${shot}장이라 한 장 차이가 약 ${Math.round(100 / r.frames)}%예요. 슬로모션이 아닌 일반 촬영 60fps로 찍으면 더 정확해요. `;
  return [node('small', '', keepNames(`${step}슬로모션 영상이면 위 「촬영 속도」를 먼저 골라 주세요.`))];
}

function renderResult(r) {
  const out = $('expResult');
  if (fpsUnknown()) {
    out.textContent = UNKNOWN_TEXT[exp.unknown];
    return [];
  }
  const pick = pickText(r);
  if (pick) {   // 확대 화면 · 버튼은 아래 고정 칸(expZoomAsk) — 그릴 때마다 새로 만들면 누르는 손가락이 헛돈다
    showGuide(out, pick);
    return [];
  }
  if (!r) {
    out.textContent = kind().ready(exp.marks) ? failText() : '';
    return [];
  }
  if (exp.kind === 'move' && (!r.sane || endTooSoon(r))) {   // 말이 안 되는 휨 · 일찍 끊긴 자동 끝 공을 그럴듯한 숫자로 보여 주지 않는다
    out.textContent = insaneText(r);
    if (!endTooSoon(r)) out.append(...speedNote());   // 빌린 구속이 틀려서일 수도 있다
    return [];
  }
  if (pickedTooFast(r)) {
    showGuide(out, KINDS.speed.tooFast);
    return [slowCheck()].filter(Boolean);   // 촬영 속도를 잘못 고른 것일 수도 있다
  }
  if (r.why) {   // 저절로 찾은 공으로 회전수는 못 잰 까닭(아래 손 칸으로 잰다)
    out.textContent = SPIN_WHY[r.why];
    return [];
  }
  const [text, warn] = resultText(r);
  out.textContent = `${exp.kind === 'launch' ? '미검증' : '추정'} · ${text}`;
  out.append(...speedNote());
  if (exp.kind === 'speed' && !r.auto) out.append(...knownSlow(r), ...unsurePickNote(), ...checkFastNote(r), ...farPickNote(), ...fewFramesNote(r));
  if (!exp.tracked.has(exp.kind)) { exp.tracked.add(exp.kind); track('motion_experiment', { kind: exp.kind }); }
  return warn;
}

// 잴 것 바꾸기(같은 것을 다시 누르면 적은 숫자를 지우지 않는다). 숫자 칸을 먼저 만들고 그린다
function pickKind(k) {
  if (k === exp.kind) return;
  exp.kind = k;
  renderInputs();
  clearMarks();
  renderKinds();
}

// ── 그리기 ───────────────────────────────────────────────────
function renderKinds() {
  const box = $('expKinds'), list = kindsFor(options().mode);
  if (!list.includes(exp.kind)) { exp.kind = list[0]; resetMarks(); renderInputs(); }
  box.replaceChildren(...list.map((k) => {
    const b = node('button', 'mo-btn' + (k === exp.kind ? ' primary' : ''), KINDS[k].label);
    b.type = 'button';
    b.setAttribute('aria-pressed', String(k === exp.kind));
    b.addEventListener('click', () => pickKind(k));
    return b;
  }));
  $('expTrust').textContent = exp.kind === 'launch' ? '타구 발사각 · 속도는 공식 측정값과 견주어 보지 않은 미검증 값이에요. 참고로만 봐 주세요.'
    : '영상에서 잰 추정값이에요. 틀릴 수 있는 폭(범위)을 같이 보여 드려요.';
  $('expTitle').textContent = '· ' + list.map((k) => KINDS[k].label).join(' · ');
  box.hidden = list.length < 2;   // 잴 것이 하나면 고를 것이 없다
}

// 손으로 찍는 칸: 저절로 재는 것(타구 · 구속 · 회전수)은 결과 아래에 접어 두고, 나머지는 늘 펼친다(접는 제목도 숨긴다)
function foldHand() {
  const folded = isAuto();
  if (folded) $('expZoomAsk').after($('expHand'));   // 자동 칸: 결과 · 프레임 고르기 바로 밑에 접어 둔다
  else $('expResult').before($('expHand'));
  $('expHandTitle').hidden = !folded;
  $('expHand').open = !folded;
}

// 숫자 칸들(잴 것마다 다르다) — 값을 고치면 결과만 다시 그린다
function renderInputs() {
  exp.cameraErr = 0;
  foldHand();
  const rows = (list) => list.map((f) => {
    const label = node('label', 'mo-field mo-exp-input'), input = f.choices ? choiceInput(f) : numberInput(f);
    input.dataset.key = f.key;
    input.addEventListener(f.choices ? 'change' : 'input', () => onInput(f.key));
    label.append(node('span', '', f.label), input);
    return label;
  });
  $('expFirst').replaceChildren(...rows(kind().inputs.filter((f) => f.first)));   // 찍기 전에 고르는 칸은 찍는 줄들 위에
  $('expInputs').replaceChildren(...rows(kind().inputs.filter((f) => !f.first)));
  if (exp.kind === 'move') inputOf('view').value = exp.view;   // 다른 칸에 갔다 와도 고른 자리 그대로
  showViewInputs();
}

// 투수 뒤 폰에만 쓰는 칸(걸음 수)은 그때만 보인다
//  · 구속 칸은 앞 · 뒤 영상일 때(걸음 수로 공을 끝까지 따라갔는지 본다)
function showViewInputs() {
  const show = isPhone() || (exp.kind === 'speed' && behindView());
  kind().inputs.filter((f) => f.phoneOnly).forEach((f) => { inputOf(f.key).closest('label').hidden = !show; });
}

function numberInput(f) {
  const input = node('input', 'mo-input');
  Object.assign(input, { type: 'number', inputMode: 'decimal', min: '0', step: f.step, value: String(f.value) });
  return input;
}

function choiceInput(f) {
  const select = node('select');
  select.replaceChildren(...f.choices.map(([value, text]) => Object.assign(node('option', '', text), { value })));
  select.value = f.value;
  return select;
}

// 리그를 바꾸면 날아간 거리 기본값과 투수판으로 잰 카메라 거리를 다시 넣는다
function onInput(key) {
  if (key === 'camera') exp.cameraErr = 0;   // 사람이 고쳐 쓴 거리
  if (key === 'view') {
    exp.view = viewPick();
    // 카메라 자리가 바뀌면 거리도 다른 뜻이다(포수 뒤 ~4m · 중계 ~135m) — 사람이 쓴 값도 지우고, 포수 뒤면 투수판으로 다시 잰다
    inputOf('camera').value = '';
    exp.cameraErr = 0;
    showViewInputs();
    fillCamera();
  }
  if (key === 'league') {
    inputOf('flight').value = String(flightFor(inputOf('league').value));
    fillCamera();
  }
  renderLive();
}

const BTN_TEXT = { time: '지금 프레임', tap: '영상에서 누르기', armed: '영상에서 누르세요 · 취소', multiArmed: '다 찍음' };

function markText(s, mark) {
  if (!mark || (s.multi && !mark.length)) return '';
  if (s.multi) return `✓ ${mark.length}개 찍음`;
  if (s.place) return '✓ 찍음';
  if (isSuggested(s.key)) return `추천 ${timeText(frameCenter(exp.zoom.first[s.key]))}`;   // 확대 화면과 같은 프레임 · 같은 초
  return `✓ ${timeText(mark.t)}${mark.bat ? ' · 배트에 맞음' : ''}`;
}

function button(text, primary, onClick) {
  const b = node('button', 'mo-btn' + (primary ? ' primary' : ''), text);
  b.type = 'button';
  b.addEventListener('click', onClick);
  return b;
}

function stepRow(s) {
  const li = node('li'), mark = exp.marks[s.key], armed = exp.armed === s.key;
  const text = !s.tap ? BTN_TEXT.time : !armed ? BTN_TEXT.tap : s.multi ? BTN_TEXT.multiArmed : BTN_TEXT.armed;
  li.append(node('span', 'mo-exp-what', s.text), button(text, armed, () => (s.tap ? arm(s.key) : markTime(s.key))));
  if (s.bat) li.append(button(s.bat, false, () => markTime(s.key, true)));
  if (s.multi && mark && mark.length) li.append(button('마지막 지우기', false, () => dropLast(s.key)));
  li.append(node('span', 'mo-exp-got', markText(s, mark)));
  return li;
}

const RING = 14;   // 저절로 찾은 공에 치는 동그라미 반지름(화면 폭의 1/1000) — 속이 비어 안의 공이 보인다

// 찍은 점: 길이 기준(흰 점선) · 공(노란 선). 점은 길이 0 인 선에 둥근 끝(늘려 그려도 동그랗게)
function renderMarks() {
  const svg = $('expMarks'), m = exp.marks, parts = [], found = isAuto() ? autoPoints() : [];
  const pt = (p) => `x1="${p.x * 1000}" y1="${p.y * 1000}"`;
  const seg = (p, q, cls) => `<line class="${cls}" ${pt(p)} x2="${q.x * 1000}" y2="${q.y * 1000}"/>`;
  const dot = (p, cls) => `<line class="${cls} dot" ${pt(p)} x2="${p.x * 1000 + 0.01}" y2="${p.y * 1000}"/>`;   // 길이 0 은 옛 WebKit 이 안 그린다
  const ring = (p) => `<ellipse class="ball" cx="${p.x * 1000}" cy="${p.y * 1000}" rx="${RING}" ry="${RING * el.video.videoWidth / el.video.videoHeight}"/>`;
  if (m.p && m.q) parts.push(seg(m.p, m.q, 'ruler'));
  if (m.rp && m.rq) parts.push(seg(m.rp, m.rq, 'ruler'));
  if (m.a && m.b && m.a.x !== undefined && m.b.x !== undefined) parts.push(seg(m.a, m.b, 'ball'));
  const balls = [m.start, ...(m.mid || []), m.end].filter(Boolean);
  const path = balls.filter((b) => b.snapped !== false).sort((a, b) => a.t - b.t);   // 길은 찾은 공으로만
  path.slice(1).forEach((b, i) => parts.push(seg(path[i], b, 'ball')));   // 무브먼트: 찍은 공을 시각 순서로 잇는다
  const flight = exp.zoom && exp.zoom.byAi ? exp.zoom.balls : [];   // AI 가 본 투구: 길은 선으로, 동그라미는 양 끝만(공마다 치면 겹쳐 공이 안 보인다)
  flight.slice(1).forEach((b, i) => parts.push(seg(flight[i], b, 'ball')));
  (flight.length ? [flight[0], flight[flight.length - 1]] : found).forEach((b) => parts.push(ring(b)));
  const ends = [['p', 'ruler'], ['q', 'ruler'], ['rp', 'ruler'], ['rq', 'ruler'], ['a', 'ball'], ['b', 'ball']];
  for (const [key, cls] of ends) if (m[key] && m[key].x !== undefined) parts.push(dot(m[key], cls));
  balls.forEach((b) => parts.push(dot(b, b.snapped === false ? 'ball lost' : 'ball')));   // 빨간 점 = 공을 못 찾은 자리
  const open = $('expBox').open;
  svg.innerHTML = open ? parts.join('') : '';
  svg.classList.toggle('on', !!exp.armed && open);   // 닫힌 상자의 보이지 않는 층이 영상 누르기(선수 고르기)를 막지 않게
}

// 찍을 차례 버튼까지 다시 그린다(찍은 것 · 차례 · 잴 것이 바뀔 때)
function render() {
  if (!exp.kind) return;
  fillAutoBalls();
  $('expSteps').replaceChildren(...kind().steps.map(stepRow));
  renderLive();
}

function showSpeedHint() {
  const box = $('expSpeedHint'), text = speedHint();
  if (box.textContent === text) return;   // 프레임을 넘길 때마다 다시 쓰면 화면 읽기가 되풀이해 읽는다
  box.hidden = !text;
  box.textContent = text;
}

// 시각 · 결과 · 점만(프레임을 넘길 때 · 숫자를 고칠 때) — 버튼은 그대로 둬야 넘기자마자 누른 손가락이 헛돌지 않는다
function renderLive() {
  if (!exp.kind) return;
  const k = kind(), hasVideo = !!el.video.videoWidth;
  showSpeedHint();
  showViewInputs();   // 구속 칸 걸음 수는 분석이 끝나 앞 · 뒤 영상인 걸 알아야 보인다
  showAutoBall(isAuto() || fillsBalls(), $('expBox').open && maySearch(), fillsBalls() && exp.kind, offersZoom());
  renderAsk();
  $('expTime').textContent = hasVideo ? timeText(el.video.currentTime) : '영상이 있어야 잴 수 있어요';
  const r = hasVideo ? compute() : null;
  if (hasVideo) rememberSpeed(r);
  const warn = hasVideo ? renderResult(r) : [];
  renderZoom();
  renderNext(Boolean(r) && r.sane && !hiddenResult(r));   // 저장할 수 있는 구속일 때만(stuff.js ballValue 와 같은 잣대)
  const fail = fpsUnknown() ? UNKNOWN_TEXT[exp.unknown] : r || !hasVideo || !k.ready(exp.marks) ? null : failText();
  showStuff(exp.kind, hiddenResult(r) ? null : r, { fail, fps: fps(), slow: options().slow }, speedHow(r));   // 저장 버튼은 보여 준 결과로만 켠다
  $('expNotes').replaceChildren(...[...warn.map((w) => node('li', 'warn', w)), ...k.notes.map((n) => node('li', '', n))]);
  renderMarks();
}

// 새 영상(저장 기록 열기 포함 — 동작 칸이 이벤트 없이 바뀐다): 찍은 것 · 잰 fps 를 잊는다
function onNewVideo() {
  exp.probed = null;
  exp.picked = false;
  exp.unknown = state.url ? 'reading' : null;
  exp.speed = null;
  $('expFps').value = '30';   // 읽기 전 모양만(가장 흔한 폰 영상)
  $('expFpsNote').textContent = '';
  renderKinds();
  // 공마다 다른 값(perBall)만 처음 값으로. 거리 · 걸음 수 · 카메라 자리는 그대로 — 같은 촬영을 이어서 재는 일이 많다
  for (const f of kind().inputs.filter((f) => f.perBall)) inputOf(f.key).value = f.value;
  clearMarks();
  if ($('expBox').open) probeFps();
}

function onToggle() {
  if ($('expBox').open) probeFps(); else exp.armed = null;
  render();
}

export function startExperiments() {
  renderKinds();
  renderInputs();
  $('expBox').addEventListener('toggle', onToggle);
  $('expPrev').addEventListener('click', () => step(-1));
  for (const b of $('zoomSteps').children) b.addEventListener('click', () => step(Number(b.dataset.step)));
  for (const b of $('zoomTurns').children) b.addEventListener('click', () => { showTurn(b.dataset.turn); render(); });
  $('btnZoomHere').addEventListener('click', pickHere);
  $('btnZoomBat').addEventListener('click', (e) => pickHere(e, true));
  $('btnZoomNo').addEventListener('click', onCantSee);
  $('zoomView').addEventListener('click', onZoomTap);
  $('btnZoomBig').addEventListener('click', toggleBig);
  $('btnZoomSave').addEventListener('click', onGoSave);
  $('btnZoomWhole').addEventListener('click', showWhole);
  $('btnZoomOpen').addEventListener('click', openByHand);
  $('btnBlindBack').addEventListener('click', closeBlind);
  $('btnBlindHand').addEventListener('click', leaveZoom);
  $('btnZoomBack').addEventListener('click', () => (exp.zoom ? backToZoom() : openByHand()));
  $('zoomSeek').addEventListener('input', () => { el.video.pause(); el.video.currentTime = frameCenter(Number($('zoomSeek').value)); });
  $('expNext').addEventListener('click', () => step(1));
  $('expFps').replaceChildren(...FPS_CHOICES.map((f) => { const o = node('option', '', `${f}fps`); o.value = String(f); return o; }));
  $('expFps').value = '30';
  $('expFps').addEventListener('change', onFpsPicked);
  $('expAskFpsBtns').replaceChildren(...ASK_FPS.map((f) => button(`${f}fps`, false, () => onAskPicked(f))));
  $('expClear').addEventListener('click', onClear);
  startAutoBall({ onStart: clearTapped, onChange: render });
  $('expMarks').addEventListener('pointerup', onTap);
  startStuff();
  el.setup.addEventListener('change', () => { renderKinds(); render(); });
  el.video.addEventListener('loadedmetadata', onNewVideo);
  el.video.addEventListener('pause', onPaused);
  new ResizeObserver(renderZoom).observe($('zoomView'));
  el.video.addEventListener('seeked', () => { if ($('expBox').open) renderLive(); });
  render();
}
