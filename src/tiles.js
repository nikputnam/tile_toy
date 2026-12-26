// From the arrangement in the domain to the tiles of the plane.
//
// A face of the arrangement is a *piece*: the part of some tile that lies in the domain.
// Piece P in copy g is written (P, g). Across a side piece that carries no curve the tile
// continues: (P, g) and (Q, g * nb[side]) are parts of one tile, where Q is the piece on
// the partner side. Following those gluings:
//
//   - pieces joined by gluings form one *tile type* (an orbit of tiles under the group);
//   - each piece gets a label t(P) with (P, t(P)) in the type's reference tile;
//   - gluings that close a loop give elements that map the reference tile to itself,
//     which generate its stabiliser.
//
// Across an edge that does carry a curve two tiles are neighbours.

import { IDENTITY, matKey, pointInRing } from './geom.js';
import { identityElement, sideElement, mulElements, inverseElement } from './groups.js';
import { foldPolyline } from './fold.js';
import { arrange } from './arrangement.js';

const TILE_CAP = 3000; // pieces explored before a tile is called unbounded

/**
 * @param group     from makeGroup
 * @param polylines [{ link, pts }]  plane polylines starting in the base domain
 */
export function analyse(group, polylines) {
  const segs = [];
  for (const pl of polylines) {
    const { pieces } = foldPolyline(group, pl.pts);
    for (const [a, b] of pieces) segs.push({ a, b, link: pl.link });
  }
  const arr = arrange(group, segs);
  return tilesFromArrangement(group, arr);
}

export function tilesFromArrangement(group, arr) {
  const { verts, edges, faces } = arr;
  const id = identityElement(group);
  const sideEl = group.fd.map((_, i) => sideElement(group, i));

  // Gluings and neighbour relations between pieces.
  const glue = faces.map(() => []);   // glue[P] = [{ to, n }]   (P, g) ~ (to, g * n)
  const touch = [];                   // { P, Q, n, len }        (P, g) | (Q, g * n)
  edges.forEach((e) => {
    const p = verts[e.u], q = verts[e.v];
    const len = Math.hypot(p[0] - q[0], p[1] - q[1]);
    if (e.side < 0) {
      if (e.faces[0] >= 0 && e.faces[1] >= 0) touch.push({ P: e.faces[0], Q: e.faces[1], n: id, len });
      return;
    }
    const P = e.faces[0] >= 0 ? e.faces[0] : e.faces[1];
    const pe = edges[e.partner];
    const Q = pe.faces[0] >= 0 ? pe.faces[0] : pe.faces[1];
    if (P < 0 || Q < 0) return;
    if (e.curve) touch.push({ P, Q, n: sideEl[e.side], len: len / 2 }); // seen from both sides
    else glue[P].push({ to: Q, n: sideEl[e.side] });
  });

  // Tile types: components under gluing, with a label for each piece.
  const order = faces.map((_, i) => i).sort((a, b) => faces[b].area - faces[a].area);
  const typeOf = new Int32Array(faces.length).fill(-1);
  const label = new Array(faces.length);
  const types = [];
  for (const root of order) {
    if (typeOf[root] >= 0) continue;
    const ti = types.length;
    const type = { root, pieces: [root], gens: [], stab: null, bounded: true, area: 0, pieceCount: 0 };
    types.push(type);
    typeOf[root] = ti;
    label[root] = id;
    const queue = [root];
    for (let qi = 0; qi < queue.length; qi++) {
      const P = queue[qi];
      for (const { to, n } of glue[P]) {
        const el = mulElements(group, label[P], n);
        if (typeOf[to] < 0) {
          typeOf[to] = ti;
          label[to] = el;
          type.pieces.push(to);
          queue.push(to);
        } else {
          // (to, el) and (to, label[to]) are in the same tile: el * label[to]^-1 fixes it.
          const s = mulElements(group, el, inverseElement(group, label[to]));
          const k = matKey(s.m);
          if (k !== matKey(IDENTITY) && !type.gens.some((g) => matKey(g.m) === k)) type.gens.push(s);
        }
      }
    }
  }

  // The reference tile of each type, piece by piece, as far as the cap.
  for (const type of types) {
    const seen = new Map();
    const start = { piece: type.root, el: id };
    seen.set(type.root + '|' + matKey(IDENTITY), start);
    const queue = [start];
    const stab = new Map([[matKey(IDENTITY), id]]);
    let area = 0;
    for (let qi = 0; qi < queue.length; qi++) {
      const { piece, el } = queue[qi];
      area += faces[piece].area;
      if (queue.length > TILE_CAP) { type.bounded = false; break; }
      for (const { to, n } of glue[piece]) {
        const next = mulElements(group, el, n);
        const k = to + '|' + matKey(next.m);
        if (seen.has(k)) continue;
        const item = { piece: to, el: next };
        seen.set(k, item);
        queue.push(item);
        if (to === type.root) stab.set(matKey(next.m), next);
      }
    }
    type.stab = stab;
    type.area = type.bounded ? area : Infinity;
    type.pieceCount = queue.length;
    type.parts = type.bounded ? queue : null;
    type.symmetry = type.bounded ? pointGroupName([...stab.values()]) : 'unbounded';
  }

  // Which tiles touch: type i's reference tile and r applied to type j's reference tile.
  const contacts = [];
  for (const { P, Q, n, len } of touch) {
    const i = typeOf[P], j = typeOf[Q];
    const r = mulElements(group, mulElements(group, label[P], n), inverseElement(group, label[Q]));
    if (i === j && types[i].stab.has(matKey(r.m))) continue; // a slit inside one tile
    contacts.push({ i, j, r, len });
  }

  const pieces = faces.map((f, i) => ({
    rings: f.rings.map((ring) => ring.map((v) => verts[v])),
    inner: interiorPoint(f.rings.map((ring) => ring.map((v) => verts[v])), group.scale),
    area: f.area,
    type: typeOf[i],
    label: label[i],
    labelInv: inverseElement(group, label[i]),
  }));

  return { group, arrangement: arr, pieces, types, contacts };
}

/** A point strictly inside a piece (outer ring counter-clockwise, then holes). */
function interiorPoint(rings, scale) {
  const outer = rings[0];
  const sides = outer.map((p, i) => {
    const q = outer[(i + 1) % outer.length];
    return { p, q, l: Math.hypot(q[0] - p[0], q[1] - p[1]) };
  }).sort((a, b) => b.l - a.l).slice(0, 12);
  for (const step of [3e-2, 1e-2, 3e-3, 1e-3, 1e-4, 1e-5]) {
    for (const { p, q, l } of sides) {
      if (l === 0) continue;
      const d = step * scale;
      const x = [(p[0] + q[0]) / 2 - ((q[1] - p[1]) / l) * d, (p[1] + q[1]) / 2 + ((q[0] - p[0]) / l) * d];
      if (pointInPiece(x, rings)) return x;
    }
  }
  return outer[0];
}

export function pointInPiece(x, rings) {
  if (!pointInRing(x, rings[0])) return false;
  for (let k = 1; k < rings.length; k++) if (pointInRing(x, rings[k])) return false;
  return true;
}

function pointGroupName(els) {
  const n = els.length;
  const reflections = els.filter((e) => e.m[0] * e.m[3] - e.m[1] * e.m[2] < 0).length;
  if (reflections) return n === 2 ? 'mirror' : `d${n / 2}`;
  return n === 1 ? 'none' : `c${n}`;
}

/** The outline(s) of a bounded type's reference tile: its pieces placed in the plane. */
export function tileParts(analysis, typeIndex) {
  const type = analysis.types[typeIndex];
  if (!type.parts) return null;
  return type.parts.map(({ piece, el }) => ({ piece, m: el.m }));
}

/** A short description of the topology, equal for equal tilings up to relabelling noise. */
export function topologySignature(analysis) {
  const t = analysis.types.map((ty) => `${ty.symmetry}:${ty.bounded ? ty.pieceCount : 'inf'}:${ty.gens.length}`).sort();
  const c = new Map();
  for (const k of analysis.contacts) {
    const key = k.i <= k.j ? `${k.i}-${k.j}` : `${k.j}-${k.i}`;
    c.set(key, (c.get(key) || 0) + 1);
  }
  return t.join(',') + '|' + [...c.entries()].map(([k, v]) => k + 'x' + v).sort().join(',');
}
