// Folding: a curve drawn across several copies of the fundamental domain, cut where it
// crosses their sides and each piece carried back into the base domain.
//
// Crossing a side of any kind is the same step here: the walk moves to the neighbouring
// copy and the rest of the curve is carried back by that copy's element. The kinds differ
// in what that does to the picture. Across a mirror side the neighbour is the reflection,
// so the folded curve bounces off the side. Across a half-turn side it re-enters through
// the same side at the point opposite the side's midpoint. Across any other side it
// re-enters through the partner side.

import { apply, inv } from './geom.js';
import { crossSide, identityElement, sideDistance } from './groups.js';

const OUT = 1e-9;      // further outside than this counts as outside
const MIN_PIECE = 1e-12;

/**
 * Fold the plane segment p -> q, starting in copy `el` (which must contain p).
 * Appends [a, b] pieces in domain coordinates to `out`; returns the copy containing q.
 */
export function foldSegment(group, p, q, el, out) {
  let cur = p;
  for (let guard = 0; guard < 10000; guard++) {
    const im = inv(el.m);
    const a = apply(im, cur), b = apply(im, q);
    let tExit = Infinity, exitSide = -1, exitOut = 0;
    for (let i = 0; i < group.n; i++) {
      const db = sideDistance(group, i, b);
      if (db <= OUT) continue;
      const da = sideDistance(group, i, a);
      if (da >= db) continue;
      const t = Math.max(0, -da / (db - da));
      if (t < tExit - 1e-12 || (Math.abs(t - tExit) <= 1e-12 && db > exitOut)) {
        tExit = t; exitSide = i; exitOut = db;
      }
    }
    if (exitSide < 0 || tExit >= 1) {
      if (Math.hypot(b[0] - a[0], b[1] - a[1]) > MIN_PIECE) out.push([a, b]);
      return el;
    }
    const x = [a[0] + (b[0] - a[0]) * tExit, a[1] + (b[1] - a[1]) * tExit];
    if (Math.hypot(x[0] - a[0], x[1] - a[1]) > MIN_PIECE) out.push([a, x]);
    cur = apply(el.m, x);
    el = crossSide(group, el, exitSide);
  }
  throw new Error('foldSegment: did not finish');
}

/** Fold a plane polyline that starts in the base domain. Returns { pieces, end }. */
export function foldPolyline(group, pts, start = identityElement(group)) {
  const pieces = [];
  let el = start;
  for (let i = 0; i + 1 < pts.length; i++) el = foldSegment(group, pts[i], pts[i + 1], el, pieces);
  return { pieces, end: el };
}
