// Plane geometry: affine maps, points, cubic Beziers.
//
// An affine map is [a, b, c, d, tx, ty]:  x' = a x + b y + tx,  y' = c x + d y + ty.

export const IDENTITY = [1, 0, 0, 1, 0, 0];

export function mul(m, n) {
  return [
    m[0] * n[0] + m[1] * n[2],
    m[0] * n[1] + m[1] * n[3],
    m[2] * n[0] + m[3] * n[2],
    m[2] * n[1] + m[3] * n[3],
    m[0] * n[4] + m[1] * n[5] + m[4],
    m[2] * n[4] + m[3] * n[5] + m[5],
  ];
}

export function inv(m) {
  const det = m[0] * m[3] - m[1] * m[2];
  const a = m[3] / det, b = -m[1] / det, c = -m[2] / det, d = m[0] / det;
  return [a, b, c, d, -(a * m[4] + b * m[5]), -(c * m[4] + d * m[5])];
}

export function apply(m, p) {
  return [m[0] * p[0] + m[1] * p[1] + m[4], m[2] * p[0] + m[3] * p[1] + m[5]];
}

/** Apply only the linear part (for vectors). */
export function applyVec(m, v) {
  return [m[0] * v[0] + m[1] * v[1], m[2] * v[0] + m[3] * v[1]];
}

export function det(m) {
  return m[0] * m[3] - m[1] * m[2];
}

export function translation(x, y) {
  return [1, 0, 0, 1, x, y];
}

export function rotation(degrees) {
  const t = (degrees * Math.PI) / 180;
  const c = Math.cos(t), s = Math.sin(t);
  return [c, -s, s, c, 0, 0];
}

export function rotationAbout(degrees, cx, cy) {
  return mul(translation(cx, cy), mul(rotation(degrees), translation(-cx, -cy)));
}

/** Reflection across the line through `p` with direction `d`. */
export function reflectionAcross(p, d) {
  const l = Math.hypot(d[0], d[1]);
  const ux = d[0] / l, uy = d[1] / l;
  const lin = [2 * ux * ux - 1, 2 * ux * uy, 2 * ux * uy, 2 * uy * uy - 1, 0, 0];
  return mul(translation(p[0], p[1]), mul(lin, translation(-p[0], -p[1])));
}

export function product(...ms) {
  return ms.reduce(mul);
}

/** A string that is equal for equal maps (to about 1e-6). */
export function matKey(m) {
  let s = '';
  for (let i = 0; i < 6; i++) {
    const v = Math.round(m[i] * 1e6);
    s += (v === 0 ? 0 : v) + ',';
  }
  return s;
}

export function almostEqualMat(m, n, eps = 1e-7) {
  for (let i = 0; i < 6; i++) if (Math.abs(m[i] - n[i]) > eps) return false;
  return true;
}

// ---- points ----

export const add = (p, q) => [p[0] + q[0], p[1] + q[1]];
export const sub = (p, q) => [p[0] - q[0], p[1] - q[1]];
export const scale = (p, s) => [p[0] * s, p[1] * s];
export const lerp = (p, q, t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
export const dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
export const cross = (p, q) => p[0] * q[1] - p[1] * q[0];
export const dot = (p, q) => p[0] * q[0] + p[1] * q[1];

export function centroid(pts) {
  let x = 0, y = 0;
  for (const p of pts) { x += p[0]; y += p[1]; }
  return [x / pts.length, y / pts.length];
}

/** Signed area of a closed ring (positive when counter-clockwise). */
export function ringArea(ring) {
  let a = 0;
  for (let i = 0, n = ring.length; i < n; i++) {
    const p = ring[i], q = ring[(i + 1) % n];
    a += p[0] * q[1] - q[0] * p[1];
  }
  return a / 2;
}

export function pointInRing(p, ring) {
  let inside = false;
  for (let i = 0, n = ring.length, j = n - 1; i < n; j = i++) {
    const a = ring[i], b = ring[j];
    if ((a[1] > p[1]) !== (b[1] > p[1]) &&
        p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}

/** Closest point on segment ab to p, as { t, point, d }. */
export function closestOnSegment(p, a, b) {
  const vx = b[0] - a[0], vy = b[1] - a[1];
  const l2 = vx * vx + vy * vy;
  let t = l2 === 0 ? 0 : ((p[0] - a[0]) * vx + (p[1] - a[1]) * vy) / l2;
  t = Math.max(0, Math.min(1, t));
  const point = [a[0] + vx * t, a[1] + vy * t];
  return { t, point, d: Math.hypot(p[0] - point[0], p[1] - point[1]) };
}

// ---- cubic Beziers: arrays of four points ----

export function bezierPoint(b, t) {
  const s = 1 - t;
  const w0 = s * s * s, w1 = 3 * s * s * t, w2 = 3 * s * t * t, w3 = t * t * t;
  return [
    w0 * b[0][0] + w1 * b[1][0] + w2 * b[2][0] + w3 * b[3][0],
    w0 * b[0][1] + w1 * b[1][1] + w2 * b[2][1] + w3 * b[3][1],
  ];
}

export function bezierSplit(b, t) {
  const p01 = lerp(b[0], b[1], t), p12 = lerp(b[1], b[2], t), p23 = lerp(b[2], b[3], t);
  const p012 = lerp(p01, p12, t), p123 = lerp(p12, p23, t);
  const m = lerp(p012, p123, t);
  return [[b[0], p01, p012, m], [m, p123, p23, b[3]]];
}

export function bezierMap(m, b) {
  return b.map((p) => apply(m, p));
}

/** Is the control polygon straight and evenly spaced enough to be drawn as a line? */
export function bezierIsLine(b, eps = 1e-9) {
  const chord = sub(b[3], b[0]);
  const l = Math.hypot(chord[0], chord[1]) || 1;
  return Math.abs(cross(sub(b[1], b[0]), chord)) / l < eps &&
         Math.abs(cross(sub(b[2], b[0]), chord)) / l < eps;
}

/**
 * The curve as a polyline of n equal parameter steps. Uniform steps keep a curve and its
 * reverse (or its mirror image) on exactly the same sample points, which the arrangement
 * relies on to recognise curves that fold back onto themselves.
 */
export function bezierPolyline(b, n) {
  const pts = new Array(n + 1);
  pts[0] = b[0];
  for (let i = 1; i < n; i++) pts[i] = bezierPoint(b, i / n);
  pts[n] = b[3];
  return pts;
}

/** How many segments a curve needs: 1 for a line, more with the bend of the control polygon. */
export function bezierSegmentCount(b, tolerance) {
  if (bezierIsLine(b)) return 1;
  // Bound on the distance between the curve and its chord polyline of n steps:
  // (max second difference) * 6 / (8 n^2) ... the classic estimate.
  const d1 = Math.hypot(b[0][0] - 2 * b[1][0] + b[2][0], b[0][1] - 2 * b[1][1] + b[2][1]);
  const d2 = Math.hypot(b[1][0] - 2 * b[2][0] + b[3][0], b[1][1] - 2 * b[2][1] + b[3][1]);
  const n = Math.ceil(Math.sqrt((0.75 * Math.max(d1, d2)) / tolerance));
  return Math.max(4, Math.min(64, n + (n % 2)));
}
