// The 17 wallpaper groups: fundamental domain, the neighbour across each side, and the
// group elements as words in those neighbours.
//
// The domains and side numbering are those of LayerGroup.init in the LayerGroups Swift
// package (Sources/LayerGroups/LayerGroups.swift), so a side index, and a set of
// counterchange flip flags, means the same thing here as there. test/groups.test.js
// checks this port against `swift run listsym --elements`.

import {
  IDENTITY, mul, inv, apply, det, translation as T, rotationAbout, reflectionAcross,
  product, matKey, centroid, cross, sub, almostEqualMat,
} from './geom.js';

export const SYMMETRIES = [
  'p1', 'p2', 'pm', 'pg', 'cm', 'pmm', 'pmg', 'pgg', 'cmm',
  'p4', 'p4m', 'p4g', 'p3', 'p3m1', 'p31m', 'p6', 'p6m',
];

export const LATTICE = {
  p1: 'oblique', p2: 'oblique', pm: 'rectangular', pg: 'rectangular', cm: 'rhombic',
  pmm: 'rectangular', pmg: 'rectangular', pgg: 'rectangular', cmm: 'rhombic',
  p4: 'square', p4m: 'square', p4g: 'square',
  p3: 'hexagonal', p3m1: 'hexagonal', p31m: 'hexagonal', p6: 'hexagonal', p6m: 'hexagonal',
};

/** Which lattice parameters a group leaves free. */
export function freeParameters(symmetry) {
  switch (LATTICE[symmetry]) {
    case 'oblique': return { angle: true, aspect: true };
    case 'rectangular': return { angle: false, aspect: true };
    case 'rhombic': return { angle: true, aspect: false };
    default: return { angle: false, aspect: false };
  }
}

export const DEFAULT_LATTICE = { angle: 70, aspect: 1.2 };

/** The lattice vectors for a group: e1 = (1, 0), e2 = aspect * rot(angle) e1. */
export function latticeVectors(symmetry, lattice = DEFAULT_LATTICE) {
  let { angle, aspect } = { ...DEFAULT_LATTICE, ...lattice };
  switch (LATTICE[symmetry]) {
    case 'hexagonal': angle = 60; aspect = 1; break;
    case 'square': angle = 90; aspect = 1; break;
    case 'rectangular': angle = 90; break;
    case 'rhombic': aspect = 1; break;
  }
  const t = (angle * Math.PI) / 180;
  return { e1: [1, 0], e2: [aspect * Math.cos(t), aspect * Math.sin(t)] };
}

// In lattice coordinates (the unit square is one cell).
const R180 = rotationAbout(180, 0.5, 0.5);
const R90 = rotationAbout(90, 0.5, 0.5);
const MY = [1, 0, 0, -1, 0, 1];            // y -> 1 - y   (mirror_y_half)
const MX = [-1, 0, 0, 1, 1, 0];            // x -> 1 - x   (mirror_x_half)
const GLIDEX = mul(T(0.5, 0), MY);
const GLIDE_PMG = mul(T(0, 0.5), MX);
const GLIDE_PGG = [1, 0, 0, -1, 0.5, 0.5]; // x -> x + 1/2, y -> 1/2 - y
const FLIPXY = [0, 1, 1, 0, 0, 0];
const FLIP_P4G = [0, -1, -1, 0, 0.5, 0.5]; // reflection across x + y = 1/2

function latticeDefinition(symmetry) {
  switch (symmetry) {
    case 'p1': return {
      fd: [[0, 0], [1, 0], [1, 1], [0, 1]],
      nb: [T(0, -1), T(1, 0), T(0, 1), T(-1, 0)],
    };
    case 'p2': return {
      fd: [[0, 0], [1, 0], [0, 1]],
      nb: [mul(T(0, -1), R180), R180, mul(T(-1, 0), R180)],
    };
    case 'pm': return {
      fd: [[0, 0], [1, 0], [1, 0.5], [0, 0.5]],
      nb: [mul(T(0, -1), MY), T(1, 0), MY, T(-1, 0)],
    };
    case 'pg': return {
      fd: [[0, 0], [0.5, 0], [0.5, 1], [0, 1]],
      nb: [T(0, -1), GLIDEX, T(0, 1), mul(T(-1, 0), GLIDEX)],
    };
    case 'cm': return {
      fd: [[0, 0], [1, 0], [1, 1]],
      nb: [mul(T(0, -1), FLIPXY), mul(T(1, 0), FLIPXY), FLIPXY],
    };
    case 'pmm': return {
      fd: [[0, 0], [0.5, 0], [0.5, 0.5], [0, 0.5]],
      nb: [mul(T(0, -1), MY), MX, MY, mul(T(-1, 0), MX)],
    };
    case 'pmg': return {
      fd: [[0, 0], [0.5, 0], [0.5, 0.5], [0, 0.5]],
      nb: [mul(T(0, -1), MY), mul(MY, GLIDE_PMG), MY, product(T(-1, 0), MY, GLIDE_PMG)],
    };
    case 'pgg': return {
      fd: [[0, 0.5], [0.5, 0], [1, 0.5]],
      nb: [mul(T(-1, 0), GLIDE_PGG), GLIDE_PGG, R180],
    };
    case 'cmm': return {
      fd: [[0, 0], [1, 0], [0.5, 0.5]],
      nb: [mul(T(0, -1), R180), mul(R180, FLIPXY), FLIPXY],
    };
    case 'p4': return {
      fd: [[0, 0], [0.5, 0], [0.5, 0.5], [0, 0.5]],
      nb: [product(T(0, -1), R180, R90), R90, mul(R180, R90), mul(T(-1, 0), R90)],
    };
    case 'p4m': return {
      fd: [[0, 0], [0.5, 0], [0.5, 0.5]],
      nb: [product(T(0, -1), R180, R90, FLIPXY), mul(R90, FLIPXY), FLIPXY],
    };
    case 'p4g': return {
      fd: [[0, 0.5], [0.5, 0], [0.5, 0.5]],
      nb: [FLIP_P4G, R90, mul(R180, R90)],
    };
  }
  return null;
}

function hexDefinition(symmetry, e1, e2) {
  const s = [e1[0] + e2[0], e1[1] + e2[1]];
  const c3 = [s[0] / 3, s[1] / 3], c23 = [(2 * s[0]) / 3, (2 * s[1]) / 3];
  const r3 = rotationAbout(120, c3[0], c3[1]);
  const r3r3 = mul(r3, r3);
  const flipLong = reflectionAcross([0, 0], s);
  const flipShort = reflectionAcross(e1, [-s[1], s[0]]);
  const half = rotationAbout(180, s[0] / 2, s[1] / 2);
  switch (symmetry) {
    case 'p3': return {
      fd: [e2, c3, e1, c23],
      nb: [r3, r3r3, mul(T(e1[0], e1[1]), r3), mul(T(e2[0], e2[1]), r3r3)],
    };
    case 'p3m1': return {
      fd: [e2, c3, c23],
      nb: [mul(r3, flipLong), flipLong, product(T(e2[0], e2[1]), r3r3, flipLong)],
    };
    case 'p31m': return {
      fd: [[0, 0], e1, c3],
      nb: [product(T(-e2[0], -e2[1]), flipShort, r3r3), r3, r3r3],
    };
    case 'p6': return {
      fd: [[0, 0], e1, c3],
      nb: [mul(T(-e2[0], -e2[1]), half), r3, r3r3],
    };
    case 'p6m': return {
      fd: [[0, 0], [e1[0] / 2, e1[1] / 2], c3],
      nb: [product(T(-e2[0], -e2[1]), half, r3, flipLong), mul(r3, flipLong), flipLong],
    };
  }
  throw new Error('unknown symmetry ' + symmetry);
}

/** How a side is glued: to itself by a mirror, to itself by a half-turn, or to another side. */
function sideKind(i, fd, nb, nbSide) {
  if (nbSide[i] !== i) return det(nb[i]) < 0 ? 'glide' : (isTranslation(nb[i]) ? 'translation' : 'rotation');
  return det(nb[i]) < 0 ? 'mirror' : 'halfturn';
}

function isTranslation(m) {
  return Math.abs(m[0] - 1) < 1e-9 && Math.abs(m[1]) < 1e-9 && Math.abs(m[2]) < 1e-9 && Math.abs(m[3] - 1) < 1e-9;
}

/**
 * A wallpaper group with its fundamental domain.
 *
 *   fd[i]        vertices of the domain; side i runs from fd[i] to fd[i+1]
 *   nb[i]        the map taking the domain onto its neighbour across side i
 *   nbSide[i]    the side of the domain that nb[i] carries onto side i; nb[nbSide[i]] = nb[i]^-1
 *   kind[i]      'mirror' | 'halfturn' | 'translation' | 'rotation' | 'glide'
 *
 * A copy of the domain is named by the element g with copy = g(domain). The copy across
 * side i of copy g is g * nb[i].
 */
export function makeGroup(symmetry, lattice = DEFAULT_LATTICE) {
  const { e1, e2 } = latticeVectors(symmetry, lattice);
  const skew = [e1[0], e2[0], e1[1], e2[1], 0, 0];
  let def = latticeDefinition(symmetry);
  let fd, nb;
  if (def) {
    const unskew = inv(skew);
    fd = def.fd.map((p) => apply(skew, p));
    nb = def.nb.map((m) => product(skew, m, unskew));
  } else {
    def = hexDefinition(symmetry, e1, e2);
    fd = def.fd.map((p) => [p[0], p[1]]);
    nb = def.nb;
  }
  const n = fd.length;
  const nbInv = nb.map(inv);

  // The domain is convex. `sign` makes inward normals come out right either way round.
  let area = 0;
  for (let i = 0; i < n; i++) area += cross(fd[i], fd[(i + 1) % n]);
  const sign = area > 0 ? 1 : -1;

  const nbSide = new Array(n).fill(-1);
  for (let i = 0; i < n; i++) {
    const a = fd[i], b = fd[(i + 1) % n];
    for (let j = 0; j < n; j++) {
      const c = apply(nb[i], fd[j]), d = apply(nb[i], fd[(j + 1) % n]);
      if ((close(a, c) && close(b, d)) || (close(a, d) && close(b, c))) nbSide[i] = j;
    }
    if (nbSide[i] < 0) throw new Error(`${symmetry}: side ${i} has no partner`);
  }
  const kind = fd.map((_, i) => sideKind(i, fd, nb, nbSide));

  const group = {
    symmetry, lattice: { ...DEFAULT_LATTICE, ...lattice }, e1, e2, skew,
    fd, nb, nbInv, nbSide, kind, n, sign,
    center: centroid(fd),
    scale: Math.max(Math.hypot(e1[0], e1[1]), Math.hypot(e2[0], e2[1])),
  };
  group.relations = relations(group);
  return group;
}

function close(p, q, eps = 1e-7) {
  return Math.abs(p[0] - q[0]) < eps && Math.abs(p[1] - q[1]) < eps;
}

// ---- elements: { m, word, cnt } ----
//
//   m     the map, nb[word[0]] * nb[word[1]] * ...
//   word  a freely reduced word in the neighbour generators (side indices)
//   cnt   the exponent sum of each generator, an inverse counting -1. A homomorphism to an
//         abelian group is evaluated from cnt alone.

export const identityElement = (group) => ({ m: IDENTITY, word: [], cnt: group ? new Array(group.n).fill(0) : [] });

/** The element for the copy across side `side` of copy `el`. */
export function crossSide(group, el, side) {
  const word = el.word;
  const m = mul(el.m, group.nb[side]);
  const cnt = el.cnt.length ? el.cnt.slice() : new Array(group.n).fill(0);
  const partner = group.nbSide[side];
  // nb[side] is the inverse of nb[partner]; count it as such so that cnt is the same
  // however the word is written. Self-paired sides have order two and count +1.
  if (partner < side) cnt[partner] -= 1; else cnt[side] += 1;
  if (word.length && group.nbSide[word[word.length - 1]] === side) {
    return { m, word: word.slice(0, -1), cnt };
  }
  return { m, word: [...word, side], cnt };
}

export function mulElements(group, a, b) {
  return { m: mul(a.m, b.m), word: null, cnt: a.cnt.map((c, i) => c + b.cnt[i]) };
}

export function inverseElement(group, a) {
  return { m: inv(a.m), word: null, cnt: a.cnt.map((c) => -c) };
}

/** The neighbour generator of a side as an element. */
export function sideElement(group, side) {
  return crossSide(group, identityElement(group), side);
}

export function elementFromWord(group, word) {
  let el = identityElement(group);
  for (const s of word) el = crossSide(group, el, s);
  return el;
}

/**
 * A short word for the same element as `word`: the walk from the base copy straight
 * towards that copy. Words built up by editing can be long ways round.
 */
export function shortWord(group, word) {
  if (word.length < 2) return word.slice();
  const el = elementFromWord(group, word);
  const short = locate(group, apply(el.m, group.center)).word;
  return short.length < el.word.length ? short : el.word;
}

export function inverseWord(group, word) {
  return word.map((s) => group.nbSide[s]).reverse();
}

/** word(a)^-1 * word(b), freely reduced. */
export function relativeWord(group, a, b) {
  return elementFromWord(group, [...inverseWord(group, a), ...b]).word;
}

/**
 * Signed distance from p to the line of side i, positive outside the domain.
 */
export function sideDistance(group, i, p) {
  const a = group.fd[i], b = group.fd[(i + 1) % group.n];
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
  return (-group.sign * cross(sub(b, a), sub(p, a))) / l;
}

/** The side p is furthest outside of, or -1 when p is in the (closed, with tolerance) domain. */
export function worstSide(group, p, tol = 1e-9) {
  let worst = -1, worstD = tol;
  for (let i = 0; i < group.n; i++) {
    const d = sideDistance(group, i, p);
    if (d > worstD) { worstD = d; worst = i; }
  }
  return worst;
}

/**
 * The copy that contains plane point p, found by walking from copy `el`.
 * Returns the element; inv(el.m) * p is then in the domain.
 */
export function locate(group, p, el = identityElement(group), tol = 1e-9) {
  for (let guard = 0; guard < 100000; guard++) {
    const q = apply(inv(el.m), p);
    const side = worstSide(group, q, tol);
    if (side < 0) return el;
    el = crossSide(group, el, side);
  }
  throw new Error('locate: did not converge');
}

/**
 * Every element whose copy of the domain satisfies `keep(m)`, breadth-first from `start`
 * so that words are short. `keep` should describe a connected region containing the start.
 */
export function elementsWhere(group, keep, start = identityElement(group), limit = 20000) {
  const seen = new Map([[matKey(start.m), start]]);
  const queue = [start];
  for (let qi = 0; qi < queue.length && seen.size < limit; qi++) {
    const el = queue[qi];
    for (let s = 0; s < group.n; s++) {
      const next = crossSide(group, el, s);
      const k = matKey(next.m);
      if (seen.has(k) || !keep(next.m)) continue;
      seen.set(k, next);
      queue.push(next);
    }
  }
  return queue;
}

/** Elements whose copy's centre lies within `radius` of the base copy's centre. */
export function ball(group, radius) {
  const c = group.center;
  return elementsWhere(group, (m) => {
    const p = apply(m, c);
    return Math.hypot(p[0] - c[0], p[1] - c[1]) <= radius;
  });
}

/**
 * Relations among the neighbour generators, as words that multiply to the identity:
 * one for each pair of glued sides and one for the circuit round each domain vertex.
 * By Poincare's polygon theorem these present the group.
 */
function relations(group) {
  const words = [];
  for (let i = 0; i < group.n; i++) words.push([i, group.nbSide[i]]);
  for (let v = 0; v < group.n; v++) {
    // Walk round vertex v, always leaving the current copy by the side that follows the
    // vertex in the direction of travel.
    const target = group.fd[v];
    let el = { m: IDENTITY };
    let vertex = v, side = v; // leave by side `vertex` (fd[vertex] -> fd[vertex+1])
    const word = [];
    for (let guard = 0; guard < 64; guard++) {
      word.push(side);
      const enteredBy = group.nbSide[side];
      el = { m: mul(el.m, group.nb[side]) };
      // Which vertex of the new copy sits at the target?
      const local = apply(inv(el.m), target);
      let k = -1;
      for (let j = 0; j < group.n; j++) if (close(local, group.fd[j], 1e-6)) k = j;
      if (k < 0) throw new Error('vertex circuit lost its vertex');
      // The two sides at vertex k are k (starting there) and k-1 (ending there).
      const other = k === enteredBy ? (k + group.n - 1) % group.n : k;
      vertex = k; side = other;
      if (almostEqualMat(el.m, IDENTITY, 1e-7)) break;
    }
    if (!almostEqualMat(el.m, IDENTITY, 1e-7)) throw new Error('vertex circuit did not close');
    words.push(word);
  }
  return words;
}

/** The affine map that carries a design from one lattice shape to another. */
export function latticeChange(symmetry, from, to) {
  const a = latticeVectors(symmetry, from), b = latticeVectors(symmetry, to);
  const sa = [a.e1[0], a.e2[0], a.e1[1], a.e2[1], 0, 0];
  const sb = [b.e1[0], b.e2[0], b.e1[1], b.e2[1], 0, 0];
  return mul(sb, inv(sa));
}
