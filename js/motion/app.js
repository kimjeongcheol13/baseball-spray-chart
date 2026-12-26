// 동작 분석 화면 (motion.html) — 영상 고르기 → 구간 정하기 → 포즈 뽑기 → 지표 · 그래프 · 저장
//  · 계산은 analyze.js, 엔진은 pose.js, 그림은 overlay.js · chart.js, 저장은 store.js 가 한다
//  · 화면 연결은 영역별로 나눴다: page.js(공통 상태) · page-input.js(영상 넣기) · page-core.js(재생 · 그리기) · page-find.js(순간 찾기)
//    · page-analyze.js(분석 실행) · page-results.js(결과) · page-records.js(기록 · 비교 · 추이) · page-sync.js(다른 기기와 잇기)
//    · 부르는 방향은 한쪽뿐이다: page-input → page-records → page-analyze → page-results → page-core → page.js
//      (page-sync · page-export 는 page.js 만, page-find 는 page-core 를, page-coach 는 page-export · page-records 를 더 부른다.
//       page-batch(한꺼번에 분석)는 page-find · page-analyze · page-group 을, page-group(여러 선수 비교)은 page-records 가 부른다)
//      (서로 부르면 ?v= 가 줄줄이 오른다 — tests/motion-imports.test.js 가 막는다). 여기는 버튼을 잇고 시작만 한다
//  · 화면의 칸(폴더 탭)은 folders.js 가 열고 닫는다 — 다른 파일이 닫힌 칸 안을 보여 주려면 reveal 을 부른다
//  · 모듈 파일을 고치면 그 파일을 부르는 import 의 ?v= 와 motion.html 의 app.js?v= 를 함께 올린다
import { startSync, rememberSendVideo } from './page-sync.js?v=59';
import { startUsage, track } from './usage.js?v=1';
import { attachDrop } from './drop.js?v=1';
import { startDiag, diagVideo, showDiag } from './diaglog.js?v=1';
import { warmLib } from './decode.js?v=14';
import { canCapture } from './capture.js?v=1';
import { VIEWS, el, state, setStatus, requestStop, setRangeEdge, tellReopened } from './page.js?v=54';
import { openVideo, onVideoReady, CAPTURE_TEXT, openLink, toggleCapture, onDropFile } from './page-input.js?v=101';
import {
  currentIndex, seekToFrame, stepFrame, fitCanvas, draw, setRegion, startPicking, onPickDown, onPickMove, onPickUp, onPickCancel,
  onPause, tick, toggleMotion, renderMotionButton, playLoop, togglePlay,
} from './page-core.js?v=56';
import { analyze, compute, markHandPicked, markModePicked, startAgain } from './page-analyze.js?v=92';
import { setView3d, startAudience, renderNotes } from './page-results.js?v=74';
import { initStrip } from './release-strip.js?v=40';
import { findMoments_ } from './page-find.js?v=75';
import { loadLog } from './store.js?v=4';
import { save, attachVideo, toggleCompare, toggleDuel, renderLog, pruneLibrary, drawTrendNow, pickTrendMetric, saveImage, refreshOldEntries } from './page-records.js?v=103';
import { exportJson } from './page-export.js?v=71';
import { startCoach } from './page-coach.js?v=118';
import { startMirrorStill } from './mirror-still.js?v=56';
import { startTileFold } from './tile-fold.js?v=1';
import { renderGames } from './page-games.js?v=48';
import { startFolders, reveal } from './folders.js?v=1';
import { saveReport } from './page-report.js?v=68';
import { startBatch } from './page-batch.js?v=63';
import { startGroups } from './page-group.js?v=45';
import { startExperiments } from './page-experiments.js?v=107';
import { startMarks } from './page-marks.js?v=27';
import { startClipSave } from './page-clipsave.js?v=27';
import { startKino } from './page-kino.js?v=27';
import { startDelay } from './page-delay.js?v=43';

// ── 연결 ───────────────────────────────────────────────────
// 설정 칸을 바꿨을 때 다시 계산할까 — 동작 · 방향 · 촬영 속도만. 이름 없는 칸(주소 입력) · 파일 · 모델 고르기는 계산과 무관하다
//  · 다시 계산은 뽑아 둔 포즈로 한다(엔진을 다시 돌리지 않는다)
function changesResult(target) {
  if (!state.clip) return false;
  if (target === el.file) return false;
  if (target === el.setup) return false;   // 코드가 칸을 바꾸고 폼에서 보낸 알림(page-analyze.js setMode) — 이미 계산했다
  if (!target.name || target.name === 'model') return false;
  return true;
}

// 영상 넣기: 파일 · 주소 · 화면 녹화 · 끌어 놓기 · 설정 칸
function bindInput() {
  el.file.addEventListener('change', () => { track('motion_video_open', { source: 'file' }); openVideo(el.file.files[0]); });
  el.linkBox.hidden = !canCapture();
  el.link.addEventListener('click', openLink);
  el.linkUrl.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); openLink(); } });
  el.captureMsg.textContent = canCapture() ? CAPTURE_TEXT.idle : CAPTURE_TEXT.unsupported;
  el.capture.addEventListener('click', toggleCapture);
  attachDrop(document, {
    onFile: onDropFile,
    onReject: () => { el.dropMsg.textContent = '영상 파일(MP4 · MOV 등)만 열 수 있어요.'; reveal(el.dropMsg); },
    onHover: (on) => { el.dropHint.hidden = !on; },
  });
  el.setup.addEventListener('submit', (e) => e.preventDefault());
  el.setup.addEventListener('change', (e) => {
    if (e.target.name === 'hand') markHandPicked();
    if (e.target.name === 'mode') markModePicked();
    if (changesResult(e.target)) compute(null); else draw();
  });
  tellReopened();
}

// 영상 재생
function bindPlayer() {
  el.video.addEventListener('loadedmetadata', onVideoReady);
  el.video.addEventListener('error', onVideoError);
  el.video.addEventListener('play', () => { el.play.textContent = '멈춤'; renderMotionButton(); playLoop(); });
  el.video.addEventListener('pause', onPause);
  el.video.addEventListener('seeked', () => { if (!state.busy) tick(); });
  el.play.addEventListener('click', togglePlay);
  el.prev.addEventListener('click', () => stepFrame(-1));
  el.next.addEventListener('click', () => stepFrame(1));
  el.seek.addEventListener('input', () => { el.video.currentTime = Number(el.seek.value) * el.video.duration; });
  el.rate.addEventListener('change', () => { el.video.playbackRate = Number(el.rate.value); });
}

// 영상을 못 열었다 — 브라우저가 알려 준 까닭(MediaError 번호)을 진단 정보에 남긴다
function onVideoError() {
  const err = el.video.error;
  diagVideo('openError', { code: err ? err.code : '(없음)', message: (err && err.message) || '(없음)' });
  setStatus('이 영상은 열 수 없어요. MP4 · MOV 파일로 다시 시도해 주세요.', true);
  showDiag('diagCopy', true);
}

// 구간 · 순간 찾기 · 선수 고르기 · 분석 시작
function bindRange() {
  el.start.addEventListener('click', () => setRangeEdge('start'));
  el.find.addEventListener('click', findMoments_);
  el.end.addEventListener('click', () => setRangeEdge('end'));
  el.analyze.addEventListener('click', analyze);
  el.stop.addEventListener('click', requestStop);
  startAgain();
  el.pick.addEventListener('click', startPicking);
  el.pickClear.addEventListener('click', () => { clearPick(); renamePick(); });
  el.overlay.addEventListener('pointerdown', onPickDown);
  el.overlay.addEventListener('pointermove', onPickMove);
  el.overlay.addEventListener('pointerup', (e) => { onPickUp(e); renamePick(); });
  el.overlay.addEventListener('pointercancel', onPickCancel);
}

// 네모를 그리거나 지우면 버튼 이름이 바뀐다 → 결과의 안내 글도 같은 이름으로
function renamePick() { if (state.result) renderNotes(state.result); }

function clearPick() {
  setRegion(null, false);   // 지웠으면 분석 시작 때 자동으로도 고르지 않는다
  if (state.clip) setStatus('화면 전체에서 찾도록 되돌렸어요. 「분석 시작」을 다시 눌러 주세요.');
  else setStatus('화면 전체에서 가장 크게 찍힌 사람을 분석해요.');
}

// 결과: 순간 옮기기 · 동작 다시 보기 · 3D 방향
function bindResults() {
  el.goPlant.addEventListener('click', () => seekToFrame(state.result.events.plant));
  el.goMain.addEventListener('click', () => seekToFrame(state.result.events.main));
  el.setMain.addEventListener('click', setMainHere);
  el.autoMain.addEventListener('click', () => compute(null));
  initStrip(compute);   // 확인 띠에서 고른 프레임을 릴리스 · 임팩트로(compute 가 그 프레임으로 영상도 옮긴다)
  el.motion.addEventListener('click', toggleMotion);
  el.motionRate.addEventListener('change', () => { if (state.loop) { el.video.playbackRate = Number(el.motionRate.value); el.rate.value = el.motionRate.value; } });
  for (const b of document.querySelectorAll('[data-view]')) b.addEventListener('click', () => setView3d(b.dataset.view));
}

// 지금 프레임을 임팩트 · 릴리스로
function setMainHere() {
  const i = currentIndex();
  if (i === null) setStatus('분석 구간 안의 프레임에서 눌러 주세요.', true);
  else compute(i);
}

// 저장 · 기록 · 추이 · 나란히 보기 · 내보내기
function bindRecords() {
  el.save.addEventListener('click', save);
  el.sendVideo.addEventListener('change', rememberSendVideo);
  el.attach.addEventListener('change', () => attachVideo(el.attach.files[0]));
  el.trendGroup.addEventListener('change', () => { track('motion_trend'); drawTrendNow(); });
  el.trendMetric.addEventListener('change', () => { track('motion_trend'); pickTrendMetric(el.trendMetric.value); });
  el.gamePick.addEventListener('change', () => { track('motion_games'); renderGames(); });
  el.duelPlay.addEventListener('click', toggleDuel);
  el.duelRate.addEventListener('change', () => { if (state.duel) state.duel.setRate(Number(el.duelRate.value)); });
  for (const b of document.querySelectorAll('[data-duel-view]')) b.addEventListener('click', () => setDuelView(b.dataset.duelView));
  el.image.addEventListener('click', saveImage);
  el.report.addEventListener('click', saveReport);
  document.getElementById('btnExport').addEventListener('click', exportJson);
}

function setDuelView(name) {
  if (!state.duel) return;
  const [yaw, pitch] = VIEWS[name];
  state.duel.setView(yaw, pitch);
}

// 두 기록 겹쳐 보기: B 의 「영상 + 선」을 A 위에 반투명으로 겹친다(css .mo-duel-pair.ghost · 진하기 --ghost)
function bindGhost() {
  const box = document.getElementById('duelGhost'), level = document.getElementById('duelGhostLevel'), pair = document.getElementById('duelPair');
  const apply = () => {
    pair.classList.toggle('ghost', box.checked);
    pair.style.setProperty('--ghost', level.value);
    document.getElementById('duelGhostLevelWrap').hidden = document.getElementById('duelGhostHint').hidden = !box.checked;
  };
  box.addEventListener('change', () => { apply(); if (box.checked) track('motion_duel_ghost'); });
  level.addEventListener('input', apply);
}

// 크기가 바뀌면 다시 그리기 — 추이 그래프는 보이는 폭 그대로 그리므로 폭이 바뀔 때만
function bindResize() {
  new ResizeObserver(fitCanvas).observe(el.stage);
  let trendWidth = 0;
  new ResizeObserver(() => {
    const w = el.trendChart.clientWidth;
    if (w === trendWidth) return;
    trendWidth = w;   // 0(칸이 닫힘)도 기억한다 — 닫힌 동안 그린 그래프는 폭을 몰라, 다시 열릴 때 꼭 새로 그려야 한다
    if (!w || el.trendBox.hidden) return;
    drawTrendNow();
  }).observe(el.trendChart);
}

// 폴더 탭(folders.js) — 다른 것을 잇고 난 뒤에 부른다
function bindFolders() {
  startFolders();
  document.getElementById('tabAi').hidden = document.getElementById('aiCheck').hidden;   // 검증 모드에서만(page-coach.js startDeviceCheck)
  document.getElementById('expBox').addEventListener('toggle', draw);   // 「실험 측정」에 들어가고 나올 때 영상 위 숫자 카드를 감추고 되돌린다(page-core.js draw)
  // 「그리기」 칸을 떠나면 켜 둔 도구를 끈다 — 눌린 버튼이 안 보이는데 영상을 누르면 선이 그려지지 않게
  document.getElementById('foldDraw').addEventListener('folderclose', () => {
    const on = document.querySelector('#markBar [aria-pressed="true"]');
    if (on) on.click();
  });
  // 「구간 · 선수」 칸을 떠나면 선수 고르기도 끈다 — 「고르기 취소」가 안 보이는데 영상 누르기를 가로채지 않게
  document.getElementById('foldRange').addEventListener('folderclose', () => { if (state.picking) startPicking(); });
}

function bind() {
  bindInput();
  bindPlayer();
  startDiag();
  bindRange();
  bindResults();
  bindRecords();
  startCoach();
  startTileFold(el.tiles);
  startMirrorStill();
  startExperiments();
  startBatch();
  startGroups();
  startAudience();
  startMarks();
  startClipSave();
  startKino();
  startDelay();
  bindGhost();
  bindResize();
  bindFolders();
}

// 2대 촬영 화면(page-pc.js)의 「두 영상 비교하러 가기」: #compare=기록,기록 으로 들어오면 그 둘을 「비교」 칸에 올린다
//  · 다른 기기에서 온 기록과 그 영상은 로그인 연결 · 맞추기(startSync)가 끝나야 열린다 → 그 뒤에 부른다
function openAsked() {
  const asked = /^#compare=(\d+),(\d+)$/.exec(location.hash);
  if (!asked) return;
  history.replaceState(null, '', location.pathname + location.search);
  const ids = asked.slice(1).map(Number), log = loadLog();
  if (ids.every((id) => log.some((e) => e.id === id))) {
    for (const id of ids) toggleCompare(id, true);
    return;
  }
  el.logMsg.textContent = '비교할 기록을 찾지 못했어요. 인터넷 연결과 로그인을 확인해 주세요.';
  reveal(el.logMsg);
}

startUsage();
bind();
renderLog();
warmLib();   // 영상을 고르기 전에 받아 둔다
// 로그인했으면 다른 기기와 기록을 맞추고(page-sync.js), 그다음 예전 규칙으로 계산한 기록을 다시 계산한다(받아 온 기록까지)
startSync({ renderLog, pruneLibrary }).then(openAsked).then(refreshOldEntries).catch((err) => console.warn('[motion] 예전 기록 다시 계산 실패', err));
