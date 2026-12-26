// The design: points in the fundamental domain and links between them.
//
//   point  { id, p: [x, y] }                 a position in the (closed) base domain
//   link   { id, a, b, word, h1, h2 }        a curve from point a in the base copy to
//                                            point b in the copy named by `word`
//
// `word` is a list of side indices: the copy reached from the base copy by crossing
// those sides in turn. The link is the cubic Bezier
//
//   P0 = a.p,  P1 = P0 + h1,  P2 = P3 + h2,  P3 = M(word) * b.p
//
// in the plane; h1 = h2 = null means a straight line. The pattern is every image of
// every link under the group.

import {
  apply, applyVec, inv, sub, add, matKey, bezierSplit, bezierPolyline, bezierSegmentCount, closestOnSegment,
} from './geom.js';
import {
  makeGroup, elementFromWord, inverseWord, shortWord, crossSide, identityElement, locate, sideDistance, worstSide,
  latticeChange, freeParameters, DEFAULT_LATTICE, SYMMETRIES,
} from './groups.js';

export const DEFAULT_PALETTE = ['#f3e9d2', '#1f4e5f', '#e07a3f', '#7fb7a3', '#8c3a55', '#e9c46a', '#40376e', '#b8c4bb'];

export function newDoc(symmetry = 'p4', lattice = DEFAULT_LATTICE) {
  return {
    version: 1,
    symmetry,
    lattice: { ...DEFAULT_LATTICE, ...lattice },
    points: [],
    links: [],
    nextId: 1,
    colouring: { option: 'auto', two: false },
    palette: DEFAULT_PALETTE.slice(),
    stroke: { colour: '#1b1b1b', width: 2 },
  };
}

const groupCache = new Map();
export function groupOf(doc) {
  const free = freeParameters(doc.symmetry);
  const key = `${doc.symmetry}|${free.angle ? doc.lattice.angle : ''}|${free.aspect ? doc.lattice.aspect : ''}`;
  let g = groupCache.get(key);
  if (!g) {
    g = makeGroup(doc.symmetry, doc.lattice);
    if (groupCache.size > 200) groupCache.clear();
    groupCache.set(key, g);
  }
  return g;
}

export const pointById = (doc, id) => doc.points.find((p) => p.id === id);
export const linkById = (doc, id) => doc.links.find((l) => l.id === id);

/** The link's Bezier in the plane, in the frame where its first point is in the base copy. */
export function linkBezier(doc, group, link) {
  const a = pointById(doc, link.a).p;
  const end = apply(elementFromWord(group, link.word).m, pointById(doc, link.b).p);
  if (!link.h1 || !link.h2) {
    return [a, [a[0] + (end[0] - a[0]) / 3, a[1] + (end[1] - a[1]) / 3],
      [end[0] + (a[0] - end[0]) / 3, end[1] + (a[1] - end[1]) / 3], end];
  }
  return [a, add(a, link.h1), add(end, link.h2), end];
}

export const isCurved = (link) => !!(link.h1 && link.h2);

/** Every link as a plane polyline, for the tiling analysis. */
export function linkPolylines(doc, group, tolerance = 2e-4) {
  return doc.links.map((link, i) => {
    const b = linkBezier(doc, group, link);
    const n = isCurved(link) ? bezierSegmentCount(b, tolerance * group.scale) : 1;
    return { link: i, pts: bezierPolyline(b, n) };
  });
}

// ---- snapping ----

/**
 * Snap a point given in domain coordinates to the domain's vertices, to the centres of
 * half-turn sides, and to its sides. Returns { p, kind, index } with kind one of
 * 'vertex' | 'centre' | 'side' | 'inside' | 'outside'.
 */
export function snapLocal(group, q, tol) {
  for (let i = 0; i < group.n; i++) {
    const v = group.fd[i];
    if (Math.hypot(q[0] - v[0], q[1] - v[1]) <= tol) return { p: [v[0], v[1]], kind: 'vertex', index: i };
  }
  for (let i = 0; i < group.n; i++) {
    if (group.kind[i] !== 'halfturn') continue;
    const a = group.fd[i], b = group.fd[(i + 1) % group.n];
    const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    if (Math.hypot(q[0] - m[0], q[1] - m[1]) <= tol) return { p: m, kind: 'centre', index: i };
  }
  let best = null;
  for (let i = 0; i < group.n; i++) {
    const c = closestOnSegment(q, group.fd[i], group.fd[(i + 1) % group.n]);
    if (c.d <= tol && (!best || c.d < best.d)) best = { p: c.point, kind: 'side', index: i, d: c.d };
  }
  if (best) return best;
  return { p: [q[0], q[1]], kind: worstSide(group, q, 0) < 0 ? 'inside' : 'outside', index: -1 };
}

/** Which sides a domain point lies on (within tol). */
export function sidesAt(group, p, tol = 1e-7) {
  const sides = [];
  for (let i = 0; i < group.n; i++) {
    if (closestOnSegment(p, group.fd[i], group.fd[(i + 1) % group.n]).d <= tol * group.scale) sides.push(i);
  }
  return sides;
}

/**
 * The shortest word for a link's far copy. A point on a mirror, or at a rotation
 * centre, sits at the same place in several copies; any of them names the same link.
 */
function endWord(group, word, p) {
  let best = shortWord(group, word);
  const fixing = [];
  for (let s = 0; s < group.n; s++) {
    const q = apply(group.nb[s], p);
    if (Math.hypot(q[0] - p[0], q[1] - p[1]) < 1e-9 * group.scale) fixing.push(s);
  }
  if (!fixing.length || !best.length) return best;
  const start = elementFromWord(group, best);
  const seen = new Set([matKey(start.m)]);
  const queue = [start];
  for (let qi = 0; qi < queue.length && queue.length < 40; qi++) {
    for (const s of fixing) {
      const next = crossSide(group, queue[qi], s);
      const k = matKey(next.m);
      if (seen.has(k)) continue;
      seen.add(k);
      queue.push(next);
      const w = shortWord(group, next.word);
      if (w.length < best.length) best = w;
    }
  }
  return best;
}

// ---- editing ----

/** Add a point at a plane position. Returns { id, el }: the point and the copy it was placed in. */
export function addPointAt(doc, group, plane, tol = 0) {
  const el = locate(group, plane);
  const s = snapLocal(group, apply(inv(el.m), plane), tol);
  const id = doc.nextId++;
  doc.points.push({ id, p: s.p });
  return { id, el, kind: s.kind };
}

/** Link point a (in the copy with word aWord) to point b (in the copy with word bWord). */
export function addLink(doc, group, a, aWord, b, bWord) {
  const word = endWord(group, [...inverseWord(group, aWord), ...bWord], pointById(doc, b).p);
  const id = doc.nextId++;
  doc.links.push({ id, a, b, word, h1: null, h2: null });
  return id;
}

export function removeLink(doc, id) {
  doc.links = doc.links.filter((l) => l.id !== id);
}

export function removePoint(doc, id) {
  doc.links = doc.links.filter((l) => l.a !== id && l.b !== id);
  doc.points = doc.points.filter((p) => p.id !== id);
}

/** Remove points that no link uses. */
export function removeLoosePoints(doc) {
  const used = new Set(doc.links.flatMap((l) => [l.a, l.b]));
  doc.points = doc.points.filter((p) => used.has(p.id));
}

/**
 * Move a point so that its instance in copy `el` sits at plane position `plane`.
 * Near a side or vertex it snaps there. Carried past a side, the point is renamed into
 * the neighbouring copy and the words of its links are rewritten, so nothing else moves.
 * Returns the copy the dragged instance is in afterwards.
 */
export function movePoint(doc, group, id, el, plane, tol = 0) {
  const pt = pointById(doc, id);
  const local = apply(inv(el.m), plane);
  const s = snapLocal(group, local, tol);
  if (s.kind !== 'outside') {
    pt.p = s.p;
    return el;
  }
  const h = locate(group, local);
  const hinv = inv(h.m);
  pt.p = apply(hinv, local);
  const hInverseWord = inverseWord(group, h.word);
  for (const link of doc.links) {
    const atA = link.a === id, atB = link.b === id;
    if (!atA && !atB) continue;
    let word = link.word;
    if (atA) {
      word = [...hInverseWord, ...word];
      if (link.h1) link.h1 = applyVec(hinv, link.h1);
      if (link.h2) link.h2 = applyVec(hinv, link.h2);
    }
    if (atB) word = [...word, ...h.word];
    link.word = endWord(group, word, pointById(doc, link.b).p);
  }
  return elementFromWord(group, shortWord(group, [...el.word, ...h.word]));
}

export function straighten(link) {
  link.h1 = link.h2 = null;
}

export function makeCurved(doc, group, link) {
  if (isCurved(link)) return;
  const b = linkBezier(doc, group, link);
  link.h1 = sub(b[1], b[0]);
  link.h2 = sub(b[2], b[3]);
}

/**
 * Set a control point of a link's Bezier. `which` is 1 or 2; `frame` is a plane position
 * in the frame of linkBezier.
 */
export function setHandle(doc, group, link, which, frame) {
  makeCurved(doc, group, link);
  const b = linkBezier(doc, group, link);
  if (which === 1) link.h1 = sub(frame, b[0]); else link.h2 = sub(frame, b[3]);
}

/** Bend a link so that its point at parameter t moves to `frame` (linkBezier's frame). */
export function bendLink(doc, group, link, t, frame) {
  makeCurved(doc, group, link);
  const b = linkBezier(doc, group, link);
  t = Math.max(0.08, Math.min(0.92, t));
  const s = 1 - t;
  const at = [
    s * s * s * b[0][0] + 3 * s * s * t * b[1][0] + 3 * s * t * t * b[2][0] + t * t * t * b[3][0],
    s * s * s * b[0][1] + 3 * s * s * t * b[1][1] + 3 * s * t * t * b[2][1] + t * t * t * b[3][1],
  ];
  const k = 1 / (3 * s * t * (s * s + t * t));
  const d = [frame[0] - at[0], frame[1] - at[1]];
  link.h1 = [link.h1[0] + d[0] * s * k, link.h1[1] + d[1] * s * k];
  link.h2 = [link.h2[0] + d[0] * t * k, link.h2[1] + d[1] * t * k];
}

/**
 * Put a new point on a link at parameter t, splitting it in two.
 * Returns { id, word }: the new point and the copy (relative to the link's frame) it is in.
 */
export function splitLink(doc, group, linkId, t) {
  const link = linkById(doc, linkId);
  const curved = isCurved(link);
  const b = linkBezier(doc, group, link);
  const [b1, b2] = bezierSplit(b, t);
  const h = locate(group, b1[3]);
  const hinv = inv(h.m);
  const id = doc.nextId++;
  doc.points.push({ id, p: apply(hinv, b1[3]) });
  const first = { id: doc.nextId++, a: link.a, b: id, word: h.word.slice(), h1: null, h2: null };
  const second = {
    id: doc.nextId++, a: id, b: link.b,
    word: endWord(group, [...inverseWord(group, h.word), ...link.word], pointById(doc, link.b).p),
    h1: null, h2: null,
  };
  if (curved) {
    first.h1 = sub(b1[1], b1[0]); first.h2 = sub(b1[2], b1[3]);
    second.h1 = applyVec(hinv, sub(b2[1], b2[0])); second.h2 = applyVec(hinv, sub(b2[2], b2[3]));
  }
  const at = doc.links.indexOf(link);
  doc.links.splice(at, 1, first, second);
  return { id, word: h.word.slice(), links: [first.id, second.id] };
}

/** Change the lattice shape, carrying the design along. */
export function setLattice(doc, lattice) {
  const next = { ...doc.lattice, ...lattice };
  const m = latticeChange(doc.symmetry, doc.lattice, next);
  for (const pt of doc.points) pt.p = apply(m, pt.p);
  for (const link of doc.links) {
    if (link.h1) link.h1 = applyVec(m, link.h1);
    if (link.h2) link.h2 = applyVec(m, link.h2);
  }
  doc.lattice = next;
}

// ---- files ----

export function serialise(doc, extra = {}) {
  const r = (x) => Math.round(x * 1e9) / 1e9;
  return JSON.stringify({
    app: 'tile_toy',
    version: 1,
    symmetry: doc.symmetry,
    lattice: doc.lattice,
    points: doc.points.map((p) => ({ id: p.id, p: p.p.map(r) })),
    links: doc.links.map((l) => ({
      id: l.id, a: l.a, b: l.b, word: l.word,
      h1: l.h1 ? l.h1.map(r) : null, h2: l.h2 ? l.h2.map(r) : null,
    })),
    colouring: doc.colouring,
    palette: doc.palette,
    stroke: doc.stroke,
    ...extra,
  }, null, 1);
}

export function parse(text) {
  const d = typeof text === 'string' ? JSON.parse(text) : text;
  if (!d || !SYMMETRIES.includes(d.symmetry)) throw new Error('not a tile_toy design');
  const doc = newDoc(d.symmetry, d.lattice);
  const group = groupOf(doc);
  const pair = (v) => Array.isArray(v) && v.length === 2 && v.every(Number.isFinite);
  for (const p of d.points || []) {
    if (!Number.isInteger(p.id) || !pair(p.p)) throw new Error('bad point');
    doc.points.push({ id: p.id, p: [p.p[0], p.p[1]] });
  }
  const ids = new Set(doc.points.map((p) => p.id));
  for (const l of d.links || []) {
    if (!ids.has(l.a) || !ids.has(l.b) || !Array.isArray(l.word) ||
        !l.word.every((s) => Number.isInteger(s) && s >= 0 && s < group.n)) throw new Error('bad link');
    const curved = pair(l.h1) && pair(l.h2);
    doc.links.push({
      id: Number.isInteger(l.id) ? l.id : 0, a: l.a, b: l.b, word: l.word.slice(),
      h1: curved ? [l.h1[0], l.h1[1]] : null, h2: curved ? [l.h2[0], l.h2[1]] : null,
    });
  }
  doc.nextId = 1 + Math.max(0, ...doc.points.map((p) => p.id), ...doc.links.map((l) => l.id));
  for (const l of doc.links) if (!l.id) l.id = doc.nextId++;
  if (d.colouring && typeof d.colouring.option === 'string') {
    doc.colouring = { option: d.colouring.option, two: !!d.colouring.two };
  }
  if (Array.isArray(d.palette) && d.palette.every((c) => /^#[0-9a-fA-F]{6}$/.test(c)) && d.palette.length >= 2) {
    doc.palette = d.palette.slice(0, 16);
    while (doc.palette.length < DEFAULT_PALETTE.length) doc.palette.push(DEFAULT_PALETTE[doc.palette.length]);
  }
  if (d.stroke && /^#[0-9a-fA-F]{6}$/.test(d.stroke.colour) && Number.isFinite(d.stroke.width)) {
    doc.stroke = { colour: d.stroke.colour, width: Math.max(0, Math.min(20, d.stroke.width)) };
  }
  return doc;
}

export { identityElement, sideDistance };
