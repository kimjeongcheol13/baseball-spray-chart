# vendor/ — 동작 분석(motion.html)이 쓰는 외부 파일

CDN(jsDelivr · Google Storage) 대신 같은 사이트에서 받도록 원본을 **고치지 않고** 그대로 넣었다(2026-12-20).
같은 주소의 내용은 바꾸지 않는다 — 새 판은 새 폴더로 넣고 `sw.js` 의 `VENDOR_CACHE` 숫자를 올린다.

| 폴더 | 무엇 | 판 | 받은 곳 | 라이선스 |
|---|---|---|---|---|
| `mp4box-2.4.1/` | mp4 상자 읽기(파일 fps · 차례대로 풀기) — `js/motion/decode.js` | 2.4.1 | `https://cdn.jsdelivr.net/npm/mp4box@2.4.1/dist/` | BSD-3-Clause (`mp4box-2.4.1/LICENSE`) |
| `mediapipe-tasks-vision-1.2.3/` | MediaPipe Tasks Vision 엔진(JS + WASM) — `js/motion/pose.js` | 1.2.3 | `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.3/` | Apache-2.0 (`LICENSE-APACHE-2.0.txt`) |
| `mediapipe-pose-landmarker/` | 자세 모델 lite · full · heavy (float16/1) — `js/motion/pose.js` | float16/1 | `https://storage.googleapis.com/mediapipe-models/pose_landmarker/` | Apache-2.0 (모델 카드 「MediaPipe BlazePose GHUM 3D」 LICENSED UNDER) |

- mp4box.js: Copyright (c) 2012 Telecom ParisTech/TSI/MM/GPAC Cyril Concolato — BSD-3-Clause 전문은 `mp4box-2.4.1/LICENSE`.
- MediaPipe: Copyright Google LLC — Apache License 2.0 전문은 `LICENSE-APACHE-2.0.txt`. 모델 카드:
  https://storage.googleapis.com/mediapipe-assets/Model%20Card%20BlazePose%20GHUM%203D.pdf
  (모델 카드의 쓰지 말 곳: 여러 사람 · 4m 넘게 먼 사람 · 머리가 안 보임 · 감시 · 신원 확인)

## sha256

```
5134a3aad27a58b93da0088d431f366da362b44e3ccfbe3462b3827a839011b1  mediapipe-pose-landmarker/pose_landmarker_full.task
64437af838a65d18e5ba7a0d39b465540069bc8aae8308de3e318aad31fcbc7b  mediapipe-pose-landmarker/pose_landmarker_heavy.task
59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a  mediapipe-pose-landmarker/pose_landmarker_lite.task
fb0c02c296f44ce0cc324ba16bd646d8773eb4a7847db4019cc4d0430db7a9b5  mediapipe-tasks-vision-1.2.3/vision_bundle.mjs
2aa5fd3fdd3d8208cd7587df0bb19fb6925c4ea16a76dd025aedc1f64d6a6309  mediapipe-tasks-vision-1.2.3/wasm/vision_wasm_internal.js
225bc06c0f51a9cf31fea0e9e0b0243e9e01fb5ef332cc1a7fa6656dbdfdaabf  mediapipe-tasks-vision-1.2.3/wasm/vision_wasm_internal.wasm
34fa8fd681e8b63998ca9e4c3b477830dd11310c8aaedc37ecb8f49c5452d259  mp4box-2.4.1/mp4box.all.mjs
183552fe973134bce551888434b581d5a2cb695a82d8907e2cd9d2b61e12ce24  mp4box-2.4.1/rolldown-runtime-w6R9maHv.mjs
ae15acb79233251b72af7f7cc9f47e7f47cadb209206753b7000b502a2391049  mp4box-2.4.1/styp-9TIZZDLN.mjs
```
