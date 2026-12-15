// 동작 분석 — 두 대 촬영 3D(twocam.js)가 쓰는 작은 행렬 도구 (순수 함수). 벡터 = [x, y, z] · 행렬 = 3줄 배열
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const minus = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const times = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
export const norm = (a) => Math.hypot(a[0], a[1], a[2]);
export const unit = (a) => { const l = norm(a); return l ? times(a, 1 / l) : a; };
export const apply = (m, v) => [dot(m[0], v), dot(m[1], v), dot(m[2], v)];
export const transpose = (m) => [0, 1, 2].map((r) => [0, 1, 2].map((c) => m[c][r]));
export const multiply = (a, b) => { const t = transpose(b); return a.map((row) => t.map((col) => dot(row, col))); };

// 회전 벡터(축 × 각도 rad) → 회전 행렬
export function rotationOf(w) {
  const angle = norm(w);
  if (angle < 1e-12) return [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  const [x, y, z] = times(w, 1 / angle), c = Math.cos(angle), s = Math.sin(angle), k = 1 - c;
  return [
    [c + x * x * k, x * y * k - z * s, x * z * k + y * s],
    [y * x * k + z * s, c + y * y * k, y * z * k - x * s],
    [z * x * k - y * s, z * y * k + x * s, c + z * z * k],
  ];
}

// 대칭 행렬의 고윳값 · 고유벡터(야코비) → [{ value, vector }] 값이 작은 것부터
export function eigenSymmetric(matrix) {
  const n = matrix.length, a = matrix.map((r) => r.slice());
  const v = a.map((_, i) => a.map((__, j) => (i === j ? 1 : 0)));
  for (let sweep = 0; sweep < 50; sweep++) {
    let off = 0;
    for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) off += a[p][q] * a[p][q];
    if (off < 1e-22) break;
    for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) turnPair(a, v, p, q);
  }
  return a.map((row, i) => ({ value: row[i], vector: v.map((r) => r[i]) })).sort((x, y) => x.value - y.value);
}

// a[p][q] 를 0 으로 만드는 회전 한 번
function turnPair(a, v, p, q) {
  if (Math.abs(a[p][q]) < 1e-300) return;
  const n = a.length, theta = (a[q][q] - a[p][p]) / (2 * a[p][q]);
  const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1)), c = 1 / Math.sqrt(t * t + 1), s = t * c;
  for (let k = 0; k < n; k++) { const x = a[k][p], y = a[k][q]; a[k][p] = c * x - s * y; a[k][q] = s * x + c * y; }
  for (let k = 0; k < n; k++) { const x = a[p][k], y = a[q][k]; a[p][k] = c * x - s * y; a[q][k] = s * x + c * y; }
  for (let k = 0; k < n; k++) { const x = v[k][p], y = v[k][q]; v[k][p] = c * x - s * y; v[k][q] = s * x + c * y; }
}

// 점 쌍 [p, q] 들을 가장 잘 겹치는 회전 R (q ≈ R p · Horn 사원수). 쌍은 이미 같은 원점을 쓴다
export function bestRotation(pairs) {
  const s = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (const [p, q] of pairs) for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) s[i][j] += p[i] * q[j];
  const [[xx, xy, xz], [yx, yy, yz], [zx, zy, zz]] = s;
  const top = eigenSymmetric([
    [xx + yy + zz, yz - zy, zx - xz, xy - yx],
    [yz - zy, xx - yy - zz, xy + yx, zx + xz],
    [zx - xz, xy + yx, yy - xx - zz, yz + zy],
    [xy - yx, zx + xz, yz + zy, zz - xx - yy],
  ])[3].vector;
  const [w, x, y, z] = top;
  return [
    [1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y)],
    [2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x)],
    [2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)],
  ];
}

// 최소제곱(Levenberg–Marquardt · 숫자로 미분). residuals(x) → 길이가 늘 같은 배열, steps = 값마다 미분할 때 움직일 폭
//  → { x, cost(잔차 제곱합) }
export function leastSquares(residuals, start, steps, iterations) {
  const sum = (r) => r.reduce((t, v) => t + v * v, 0);
  let x = start.slice(), r = residuals(x), cost = sum(r), damping = 1e-2;
  for (let k = 0; k < iterations; k++) {
    const columns = x.map((_, i) => { const y = x.slice(); y[i] += steps[i]; return residuals(y).map((v, m) => (v - r[m]) / steps[i]); });
    const normal = columns.map((a) => columns.map((b) => a.reduce((t, v, m) => t + v * b[m], 0)));
    const slope = columns.map((a) => -a.reduce((t, v, m) => t + v * r[m], 0));
    let moved = false;
    for (let tries = 0; tries < 6 && !moved; tries++) {
      const delta = solveLinear(normal.map((row, i) => row.map((v, j) => (i === j ? v * (1 + damping) + 1e-12 : v))), slope);
      const y = delta && x.map((v, i) => v + delta[i]), ry = y && residuals(y), next = ry ? sum(ry) : Infinity;
      if (next < cost) {
        const small = cost - next < 1e-7 * cost;
        x = y; r = ry; cost = next; damping = Math.max(1e-9, damping / 5); moved = true;
        if (small) return { x, cost };
      } else damping *= 6;
    }
    if (!moved) break;
  }
  return { x, cost };
}

// 연립방정식 m·x = v (부분 피벗 가우스 소거) → x | null(풀 수 없음)
export function solveLinear(m, v) {
  const n = v.length, a = m.map((row, i) => [...row, v[i]]);
  for (let c = 0; c < n; c++) {
    let best = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(a[r][c]) > Math.abs(a[best][c])) best = r;
    if (!(Math.abs(a[best][c]) > 1e-18)) return null;
    [a[c], a[best]] = [a[best], a[c]];
    for (let r = c + 1; r < n; r++) {
      const f = a[r][c] / a[c][c];
      for (let k = c; k <= n; k++) a[r][k] -= f * a[c][k];
    }
  }
  const x = new Array(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let t = a[r][n];
    for (let k = r + 1; k < n; k++) t -= a[r][k] * x[k];
    x[r] = t / a[r][r];
  }
  return x;
}
