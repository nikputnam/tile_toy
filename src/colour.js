// Colouring the tiles.
//
// A colour symmetry is a normal subgroup K of the wallpaper group G with G/K finite: the
// elements of K keep every colour, the others permute the colours. Tiles in one K-orbit
// form a *class* and share a colour. Two families of K are offered:
//
//   - kernels of homomorphisms G -> Z2 (counterchange: half the elements swap two
//     colours), and G -> Z3;
//   - the translations m * L of the lattice, which always separate neighbours for m
//     large enough and so guarantee that a proper colouring can be found.
//
// A homomorphism to Z_m is fixed by its value on each side's neighbour generator. The
// Z2 ones are exactly the counterchange flip flags of the LayerGroups package
// (dflipFlags); LIBRARY records which flags and which two-colour state each one is.

import { apply, inv, matKey, det } from './geom.js';
import { identityElement, sideElement, mulElements, inverseElement, ball } from './groups.js';

/**
 * flippedSides bitmask -> [dflipFlags, state name], from LayerGroups'
 * Wander/library_states.json (itself derived from `listsym --elements`).
 */
export const LIBRARY = {
  p1: [[0, 0, 'p1'], [10, 1, 'p1/p1'], [5, 2, 'p1/p1'], [15, 3, 'p1/p1']],
  p2: [[0, 0, 'p2'], [4, 1, 'p2/p2'], [1, 2, 'p2/p2'], [5, 3, 'p2/p2'], [7, 4, 'p2/p1'], [3, 5, 'p2/p2'], [6, 6, 'p2/p2'], [2, 7, 'p2/p2']],
  pm: [[0, 0, 'pm'], [10, 1, 'pm/pm'], [1, 2, 'pm/pm (a)'], [11, 3, 'pm/cm'], [5, 4, 'pm/p1'], [15, 5, 'pm/pg'], [4, 6, 'pm/pm (a)'], [14, 7, 'pm/cm']],
  pg: [[0, 0, 'pg'], [5, 2, 'pg/pg'], [10, 4, 'pg/p1'], [15, 6, 'pg/pg']],
  cm: [[0, 0, 'cm'], [3, 3, 'cm/pm'], [7, 4, 'cm/p1'], [4, 7, 'cm/pg']],
  pmm: [[0, 0, 'pmm'], [8, 1, 'pmm/pmm'], [1, 2, 'pmm/pmm'], [9, 3, 'pmm/cmm'], [5, 4, 'pmm/pm'], [13, 5, 'pmm/pmg'], [4, 6, 'pmm/pmm'], [12, 7, 'pmm/cmm'], [10, 8, 'pmm/pm'], [2, 9, 'pmm/pmm'], [11, 10, 'pmm/pmg'], [3, 11, 'pmm/cmm'], [15, 12, 'pmm/p2'], [7, 13, 'pmm/pmg'], [14, 14, 'pmm/pmg'], [6, 15, 'pmm/cmm']],
  pmg: [[0, 0, 'pmg'], [8, 1, 'pmg/pmg'], [15, 4, 'pmg/pg'], [7, 5, 'pmg/pgg'], [10, 8, 'pmg/pm'], [2, 9, 'pmg/pmg'], [5, 12, 'pmg/p2'], [13, 13, 'pmg/pgg']],
  pgg: [[0, 0, 'pgg'], [4, 4, 'pgg/pg'], [3, 8, 'pgg/p2'], [7, 12, 'pgg/pg']],
  cmm: [[0, 0, 'cmm'], [1, 3, 'cmm/pmm'], [6, 4, 'cmm/p2'], [7, 7, 'cmm/pgg']],
  p4: [[0, 0, 'p4'], [9, 3, 'p4/p4'], [15, 4, 'p4/p2'], [6, 7, 'p4/p4']],
  p4m: [[0, 0, 'p4m'], [1, 3, 'p4m/p4m'], [7, 4, 'p4m/p4'], [6, 7, 'p4m/p4g'], [3, 8, 'p4m/cmm'], [2, 11, 'p4m/p4m'], [4, 12, 'p4m/pmm'], [5, 15, 'p4m/p4g']],
  p4g: [[0, 0, 'p4g'], [1, 4, 'p4g/p4'], [6, 8, 'p4g/cmm'], [7, 12, 'p4g/pgg']],
  p3: [[0, 0, 'p3']],
  p3m1: [[0, 0, 'p3m1'], [7, 4, 'p3m1/p3']],
  p31m: [[0, 0, 'p31m'], [1, 4, 'p31m/p3']],
  p6: [[0, 0, 'p6'], [1, 4, 'p6/p3']],
  p6m: [[0, 0, 'p6m'], [7, 4, 'p6m/p6'], [1, 8, 'p6m/p3m1'], [6, 12, 'p6m/p31m']],
};

// ---- homomorphisms ----

/**
 * All homomorphisms G -> Z_m, each as the list of values on the side generators.
 * Found by trying every assignment against the group's relations.
 */
export function homomorphisms(group, m) {
  const n = group.n;
  const free = [];
  for (let i = 0; i < n; i++) if (group.nbSide[i] >= i) free.push(i);
  const result = [];
  const total = Math.pow(m, free.length);
  for (let code = 0; code < total; code++) {
    const v = new Array(n).fill(0);
    let c = code;
    for (const i of free) { v[i] = c % m; c = Math.floor(c / m); }
    for (let i = 0; i < n; i++) if (group.nbSide[i] < i) v[i] = (m - v[group.nbSide[i]]) % m;
    if (group.relations.every((w) => w.reduce((s, side) => s + v[side], 0) % m === 0)) result.push(v);
  }
  return result;
}

/** Value of a homomorphism (side values v, modulus m) on an element. */
export function homValue(group, v, m, el) {
  let s = 0;
  for (let i = 0; i < group.n; i++) if (el.cnt[i]) s += el.cnt[i] * v[i];
  return ((s % m) + m) % m;
}

// ---- options ----

/**
 * The colour symmetries offered for a group. Each has
 *   id      stable across edits (used to remember the choice)
 *   kind    'none' | 'counterchange' | 'three' | 'translations'
 *   label   e.g. "pmm/cmm"
 *   keyOf   (element) -> string, the element's image in G/K
 */
export function colourOptions(group) {
  const options = [];
  const lib = LIBRARY[group.symmetry] || [];
  const elements = ball(group, 3.2 * group.scale);

  for (const v of homomorphisms(group, 2)) {
    const mask = v.reduce((s, x, i) => s + (x ? 1 << i : 0), 0);
    const known = lib.find((e) => e[0] === mask);
    const keyOf = (el) => String(homValue(group, v, 2, el));
    if (mask === 0) {
      options.push({
        id: 'none', kind: 'none', label: group.symmetry, flags: 0, order: 1, values: v, modulus: 1,
        detail: 'every symmetry keeps the colours', keyOf: () => '0',
      });
      continue;
    }
    const kernel = classify(group, elements.filter((el) => keyOf(el) === '0'));
    options.push({
      id: 'z2:' + mask, kind: 'counterchange', order: 2, values: v, modulus: 2, mask,
      label: known ? known[2] : `${group.symmetry}/${kernel}`,
      flags: known ? known[1] : null,
      kernel,
      detail: describeSwaps(group, v),
      keyOf,
    });
  }

  const seen3 = new Set();
  for (const v of homomorphisms(group, 3)) {
    if (v.every((x) => x === 0)) continue;
    const twin = v.map((x) => (3 - x) % 3); // the same kernel
    const canon = [v.join(''), twin.join('')].sort()[0];
    if (seen3.has(canon)) continue;
    seen3.add(canon);
    const keyOf = (el) => String(homValue(group, v, 3, el));
    const kernel = classify(group, elements.filter((el) => keyOf(el) === '0'));
    options.push({
      id: 'z3:' + canon, kind: 'three', order: 3, values: v, modulus: 3,
      label: `${group.symmetry}/${kernel} ×3`, flags: null, kernel,
      detail: describeSwaps(group, v, 'cycles three colours across'), keyOf,
    });
  }

  const basis = inv([group.e1[0], group.e2[0], group.e1[1], group.e2[1], 0, 0]);
  for (const m of [1, 2, 3]) {
    const keyOf = (el) => {
      const t = apply(basis, [el.m[4], el.m[5]]);
      const f = (x) => { const r = Math.round(x * 12) % (12 * m); return r < 0 ? r + 12 * m : r; };
      const r = (x) => Math.round(x * 1000);
      return `${r(el.m[0])},${r(el.m[1])},${r(el.m[2])},${r(el.m[3])};${f(t[0])},${f(t[1])}`;
    };
    options.push({
      id: 'lat:' + m, kind: 'translations', order: 100 * m, modulus: 0, flags: null,
      label: m === 1 ? 'translations' : `translations ×${m}`,
      detail: m === 1 ? 'tiles share a colour only when one is a translate of the other'
        : `colours repeat every ${m} cells`,
      keyOf,
    });
  }
  for (const o of options) o.cosets = countCosets(group, o);
  return options;
}

/** The index of the option's subgroup: how many colour classes one tile type can split into. */
function countCosets(group, option) {
  const id = identityElement(group);
  const gens = group.fd.map((_, i) => sideElement(group, i));
  const seen = new Set([option.keyOf(id)]);
  const queue = [id];
  for (let qi = 0; qi < queue.length && seen.size < 4000; qi++) {
    for (const g of gens) {
      const el = mulElements(group, queue[qi], g);
      const k = option.keyOf(el);
      if (!seen.has(k)) { seen.add(k); queue.push(el); }
    }
  }
  return seen.size;
}

function describeSwaps(group, v, verb = 'swaps colours across') {
  const names = [];
  for (let i = 0; i < group.n; i++) {
    if (group.nbSide[i] < i) continue;
    if (v[i]) names.push(group.kind[i] === 'halfturn' ? 'half-turn' : group.kind[i]);
  }
  const count = new Map();
  for (const n of names) count.set(n, (count.get(n) || 0) + 1);
  const parts = [...count.entries()].map(([n, c]) => (c > 1 ? `${c} ${n}s` : `the ${n}`));
  return verb + ' ' + parts.join(', ');
}

// ---- naming a subgroup ----

/**
 * The wallpaper type of a subgroup, from its elements near the origin.
 * Follows the usual recognition chart: highest rotation order, then mirrors and glides.
 */
export function classify(group, elements) {
  const inner = 1.2 * group.scale;
  let maxOrder = 1;
  const centres = [];   // { order, c }
  const mirrors = [];   // { p, d } axis
  const glides = [];
  for (const { m } of elements) {
    if (det(m) > 0) {
      const cos = m[0], sin = m[2];
      if (Math.abs(cos - 1) < 1e-6) continue; // a translation
      const angle = Math.atan2(sin, cos);
      const order = Math.round((2 * Math.PI) / Math.abs(angle));
      // centre: (I - L) c = t
      const a = 1 - m[0], b = -m[1], c = -m[2], d = 1 - m[3];
      const D = a * d - b * c;
      const centre = [(d * m[4] - b * m[5]) / D, (-c * m[4] + a * m[5]) / D];
      maxOrder = Math.max(maxOrder, order);
      centres.push({ order, c: centre });
    } else {
      // reflection part L, axis direction u with L u = u
      const theta = Math.atan2(m[2], m[0]) / 2;
      const u = [Math.cos(theta), Math.sin(theta)];
      const along = m[4] * u[0] + m[5] * u[1];
      const p = [(m[4] - along * u[0]) / 2, (m[5] - along * u[1]) / 2];
      (Math.abs(along) < 1e-6 ? mirrors : glides).push({ p, d: u });
    }
  }
  const sameAxis = (a, b) => Math.abs(a.d[0] * b.d[1] - a.d[1] * b.d[0]) < 1e-6 &&
    Math.abs((a.p[0] - b.p[0]) * b.d[1] - (a.p[1] - b.p[1]) * b.d[0]) < 1e-6;
  const onMirror = (c) => mirrors.some((mi) => Math.abs((c[0] - mi.p[0]) * mi.d[1] - (c[1] - mi.p[1]) * mi.d[0]) < 1e-6);
  const near = (c) => Math.hypot(c[0] - group.center[0], c[1] - group.center[1]) < inner;
  const directions = [];
  for (const mi of mirrors) {
    if (!directions.some((d) => Math.abs(d[0] * mi.d[1] - d[1] * mi.d[0]) < 1e-6)) directions.push(mi.d);
  }
  const nearGlides = glides.filter((g) => near(g.p));
  const glideOffMirror = nearGlides.some((g) => !mirrors.some((mi) => sameAxis(g, mi)));
  const top = centres.filter((c) => c.order === maxOrder && near(c.c));

  switch (maxOrder) {
    case 1:
      if (mirrors.length) return glideOffMirror ? 'cm' : 'pm';
      return glides.length ? 'pg' : 'p1';
    case 2:
      if (!mirrors.length) return glides.length ? 'pgg' : 'p2';
      if (directions.length === 1) return 'pmg';
      return top.some((c) => !onMirror(c.c)) ? 'cmm' : 'pmm';
    case 3:
      if (!mirrors.length) return 'p3';
      return top.every((c) => onMirror(c.c)) ? 'p3m1' : 'p31m';
    case 4:
      if (!mirrors.length) return 'p4';
      return top.some((c) => onMirror(c.c)) ? 'p4m' : 'p4g';
    case 6:
      return mirrors.length ? 'p6m' : 'p6';
  }
  return '?';
}

// ---- classes ----

/**
 * The colour classes of a tiling under an option, and which classes touch.
 *
 * Returns
 *   nodes      [{ type, key }]            one per class
 *   edges      [{ a, b, w }]              classes that share a boundary (a < b), w = length
 *   loops      [{ a, w }]                 a class whose own tiles share a boundary
 *   swaps      [[a, b]]                   counterchange only: classes exchanged by the swap
 *   fixed      [a]                        counterchange only: tiles the swap maps to themselves
 *   nodeOf(pieceIndex, element)           the class of piece P in copy `element`
 */
export function colourClasses(analysis, option) {
  const { group, types, pieces, contacts } = analysis;
  const id = identityElement(group);
  const gens = group.fd.map((_, i) => sideElement(group, i));

  // Representatives of G/K.
  const reps = new Map([[option.keyOf(id), id]]);
  const queue = [id];
  for (let qi = 0; qi < queue.length && reps.size < 4000; qi++) {
    for (const g of gens) {
      const el = mulElements(group, queue[qi], g);
      const k = option.keyOf(el);
      if (!reps.has(k)) { reps.set(k, el); queue.push(el); }
    }
  }

  // Class of the tile h(reference tile of type i): the keys of h * s for s in the
  // stabiliser, named by the smallest.
  const nodes = [];
  const nodeIndex = new Map();
  const classCache = types.map(() => new Map());
  function classOf(i, h) {
    const k0 = option.keyOf(h);
    const cache = classCache[i];
    let node = cache.get(k0);
    if (node !== undefined) return node;
    const stabGens = types[i].gens;
    const orbit = new Map([[k0, h]]);
    const q = [h];
    for (let qi = 0; qi < q.length; qi++) {
      for (const s of stabGens) {
        for (const el of [mulElements(group, q[qi], s), mulElements(group, q[qi], inverseElement(group, s))]) {
          const k = option.keyOf(el);
          if (!orbit.has(k)) { orbit.set(k, el); q.push(el); }
        }
      }
    }
    const canon = [...orbit.keys()].sort()[0];
    const name = i + '#' + canon;
    node = nodeIndex.get(name);
    if (node === undefined) {
      node = nodes.length;
      nodeIndex.set(name, node);
      nodes.push({ type: i, key: canon });
    }
    for (const k of orbit.keys()) cache.set(k, node);
    return node;
  }
  for (let i = 0; i < types.length; i++) for (const g of reps.values()) classOf(i, g);

  const edgeMap = new Map();
  const loopMap = new Map();
  for (const { i, j, r, len } of contacts) {
    for (const g of reps.values()) {
      const a = classOf(i, g), b = classOf(j, mulElements(group, g, r));
      const w = len / reps.size;
      if (a === b) loopMap.set(a, (loopMap.get(a) || 0) + w);
      else {
        const k = a < b ? a + ',' + b : b + ',' + a;
        edgeMap.set(k, (edgeMap.get(k) || 0) + w);
      }
    }
  }
  const edges = [...edgeMap.entries()].map(([k, w]) => {
    const [a, b] = k.split(',').map(Number);
    return { a, b, w };
  });
  const loops = [...loopMap.entries()].map(([a, w]) => ({ a, w }));

  const swaps = [], fixed = [];
  if (option.kind === 'counterchange') {
    const flip = [...reps.values()].find((el) => option.keyOf(el) !== option.keyOf(id));
    for (let i = 0; i < types.length; i++) {
      const a = classOf(i, id), b = classOf(i, flip);
      if (a === b) fixed.push(a); else swaps.push([a, b]);
    }
  }

  const nodeOf = (pieceIndex, el) => {
    const p = pieces[pieceIndex];
    return classOf(p.type, mulElements(group, el, p.labelInv));
  };
  return { nodes, edges, loops, swaps, fixed, nodeOf, option, cosets: reps.size, reps: [...reps.values()] };
}

// ---- colourings ----

/**
 * A colouring of the classes with as few colours as possible, neighbours different.
 * Loops (a class touching itself) cannot be helped and are ignored here.
 * Returns { colours: number[], count }.
 */
const EXACT_LIMIT = 90;

export function fewestColours(n, edges, budget = 60000) {
  const adj = Array.from({ length: n }, () => new Set());
  for (const { a, b } of edges) { adj[a].add(b); adj[b].add(a); }
  if (n === 0) return { colours: [], count: 0 };

  // Greedy (largest degree first) for an upper bound.
  const orderByDegree = [...adj.keys()].sort((a, b) => adj[b].size - adj[a].size);
  let best = new Array(n).fill(-1);
  for (const v of orderByDegree) {
    const used = new Set();
    for (const w of adj[v]) if (best[w] >= 0) used.add(best[w]);
    let c = 0;
    while (used.has(c)) c++;
    best[v] = c;
  }
  let bestCount = Math.max(...best) + 1;

  // Exact search (DSATUR branch and bound) within a budget of steps, for small graphs.
  if (n > EXACT_LIMIT || bestCount <= 2) return { colours: best, count: bestCount, exact: bestCount <= 2 };
  const colour = new Array(n).fill(-1);
  let steps = 0;
  function search(done, used) {
    if (used >= bestCount || steps++ > budget) return;
    if (done === n) { best = colour.slice(); bestCount = used; return; }
    let pick = -1, pickSat = -1, pickDeg = -1;
    for (let v = 0; v < n; v++) {
      if (colour[v] >= 0) continue;
      const sat = new Set();
      for (const w of adj[v]) if (colour[w] >= 0) sat.add(colour[w]);
      if (sat.size > pickSat || (sat.size === pickSat && adj[v].size > pickDeg)) {
        pick = v; pickSat = sat.size; pickDeg = adj[v].size;
      }
    }
    const forbidden = new Set();
    for (const w of adj[pick]) if (colour[w] >= 0) forbidden.add(colour[w]);
    for (let c = 0; c <= used && c < bestCount - 1; c++) {
      if (forbidden.has(c)) continue;
      colour[pick] = c;
      search(done + 1, Math.max(used, c + 1));
      colour[pick] = -1;
    }
  }
  search(0, 0);
  return { colours: best, count: bestCount, exact: steps <= budget };
}

/**
 * The two-colouring with the least total length of boundary between tiles of the same
 * colour. `swaps` are pairs that must differ (the two halves of a counterchange).
 * Returns { colours, clash } with clash the same-colour boundary length.
 */
export function bestTwoColouring(n, edges, swaps = []) {
  // Variables: one bit per group of nodes tied together by swaps.
  const varOf = new Array(n).fill(-1), parity = new Array(n).fill(0);
  let nvar = 0;
  for (const [a, b] of swaps) {
    if (varOf[a] >= 0 || varOf[b] >= 0) continue;
    varOf[a] = varOf[b] = nvar++;
    parity[b] = 1;
  }
  for (let v = 0; v < n; v++) if (varOf[v] < 0) varOf[v] = nvar++;

  // Each edge either wants its two variables different (cost if equal) or equal.
  const terms = [];
  let constant = 0;
  for (const { a, b, w } of edges) {
    const va = varOf[a], vb = varOf[b], odd = parity[a] ^ parity[b];
    if (va === vb) { if (!odd) constant += w; continue; }
    terms.push({ va, vb, odd, w });
  }
  const cost = (bits) => {
    let c = constant;
    for (const t of terms) if ((bits[t.va] ^ bits[t.vb] ^ t.odd) === 0) c += t.w;
    return c;
  };

  let bits = new Array(nvar).fill(0);
  let bestCost;
  if (nvar <= 16) {
    bestCost = Infinity;
    let bestCode = 0;
    const trial = new Array(nvar).fill(0);
    for (let code = 0; code < 1 << Math.max(0, nvar - 1); code++) {
      for (let k = 1; k < nvar; k++) trial[k] = (code >> (k - 1)) & 1;
      const c = cost(trial);
      if (c < bestCost - 1e-12) { bestCost = c; bestCode = code; }
    }
    for (let k = 1; k < nvar; k++) bits[k] = (bestCode >> (k - 1)) & 1;
  } else {
    // Breadth-first seed, then flip single variables while that helps.
    const nb = Array.from({ length: nvar }, () => []);
    for (const t of terms) { nb[t.va].push([t.vb, t.odd]); nb[t.vb].push([t.va, t.odd]); }
    const set = new Array(nvar).fill(false);
    for (let s = 0; s < nvar; s++) {
      if (set[s]) continue;
      set[s] = true;
      const q = [s];
      while (q.length) {
        const v = q.shift();
        for (const [w, odd] of nb[v]) if (!set[w]) { set[w] = true; bits[w] = bits[v] ^ odd ^ 1; q.push(w); }
      }
    }
    bestCost = cost(bits);
    for (let improved = true, rounds = 0; improved && rounds < 50; rounds++) {
      improved = false;
      for (let v = 1; v < nvar; v++) {
        bits[v] ^= 1;
        const c = cost(bits);
        if (c < bestCost - 1e-12) { bestCost = c; improved = true; } else bits[v] ^= 1;
      }
    }
  }
  const colours = new Array(n);
  for (let v = 0; v < n; v++) colours[v] = bits[varOf[v]] ^ parity[v];
  return { colours, clash: bestCost };
}

/**
 * Everything the menu shows about one option for the current tiling.
 *   classes      number of colour classes
 *   needed       colours needed so that neighbours differ (Infinity when a class touches itself)
 *   proper       colouring with that many colours
 *   two          best two-colouring; two.clash is the same-colour boundary length (0 = proper)
 *   valid        counterchange only: false when some tile is mapped to itself by the swap
 */
export function evaluateOption(analysis, option) {
  const cls = colourClasses(analysis, option);
  const n = cls.nodes.length;
  const loopLength = cls.loops.reduce((s, l) => s + l.w, 0);
  const swapEdges = cls.swaps.map(([a, b]) => ({ a, b, w: 0 }));
  const proper = fewestColours(n, [...cls.edges, ...swapEdges]);
  const two = bestTwoColouring(n, cls.edges, cls.swaps);
  two.clash += loopLength;
  const total = cls.edges.reduce((s, e) => s + e.w, 0) + loopLength;
  return {
    option, classes: cls, classCount: n,
    needed: loopLength > 1e-12 ? Infinity : proper.count,
    proper, two,
    clashShare: total > 0 ? two.clash / total : 0,
    valid: cls.fixed.length === 0,
    fixedTypes: cls.fixed.length,
    boundary: total,
  };
}

const CLASS_BUDGET = 260; // classes an option may make and still be worked out unasked

/**
 * Evaluate the options and rank them: fewest colours first, simplest symmetry first.
 * Options that would make very many classes (fine translations of a busy design) are
 * left as { option, pending: true } unless one is `selected`, or nothing cheaper gives
 * a proper colouring.
 */
export function evaluateAll(analysis, options, selected = null) {
  const types = analysis.types.length;
  const rows = options.map((o) => (
    o.id === selected || o.cosets * types <= CLASS_BUDGET ? evaluateOption(analysis, o) : { option: o, pending: true }
  ));
  const ranked = () => rows.filter((r) => !r.pending).sort((a, b) => score(a) - score(b));
  let best = ranked()[0];
  for (let i = 0; i < rows.length && (!best || best.needed === Infinity); i++) {
    if (!rows[i].pending) continue;
    rows[i] = evaluateOption(analysis, rows[i].option);
    best = ranked()[0];
  }
  return { rows, best };
}

function score(row) {
  const needed = row.needed === Infinity ? 50 : row.needed;
  const invalid = row.option.kind === 'counterchange' && !row.valid ? 5 : 0;
  return (needed + invalid) * 1000 + row.option.order;
}
