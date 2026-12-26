// The planar arrangement of the folded curves inside the fundamental domain.
//
// Input: straight segments (the folded curve pieces). The sides of the domain are added
// here. Output: the vertices, the edges between them, and the faces the edges cut the
// domain into. Vertices closer than EPS are one vertex, so segments that overlap along a
// line (a curve folded back on itself, a link drawn along a mirror) become shared edges.

import { apply, ringArea, pointInRing } from './geom.js';

/**
 * @param group  from makeGroup
 * @param segs   [{ a, b, link }]  in domain coordinates
 * @returns { verts, edges, faces }
 *   verts[i]  [x, y]
 *   edges[i]  { u, v, curve, side, links, partner, faces: [left of u->v, left of v->u] }
 *             side >= 0 for a piece of that domain side; partner is the edge it is glued to
 *   faces[i]  { rings: [outer, ...holes] as vertex-index lists, area, edges: [{ edge, dir }] }
 */
export function arrange(group, segs) {
  const EPS = 1e-7 * group.scale;
  const verts = [];
  const cell = 2 * EPS;
  const grid = new Map();
  const gkey = (ix, iy) => ix * 67108864 + iy; // unique while |iy| < 2^25

  function vertex(p) {
    const ix = Math.floor(p[0] / cell), iy = Math.floor(p[1] / cell);
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      const list = grid.get(gkey(ix + dx, iy + dy));
      if (!list) continue;
      for (const i of list) {
        const q = verts[i];
        if (Math.abs(q[0] - p[0]) <= EPS && Math.abs(q[1] - p[1]) <= EPS) return i;
      }
    }
    const i = verts.length;
    verts.push([p[0], p[1]]);
    const k = gkey(ix, iy);
    const list = grid.get(k);
    if (list) list.push(i); else grid.set(k, [i]);
    return i;
  }

  // Segments: the domain sides first, then the curves.
  const S = [];
  for (let i = 0; i < group.n; i++) {
    S.push({ a: group.fd[i], b: group.fd[(i + 1) % group.n], side: i, link: -1 });
  }
  for (const s of segs) S.push({ a: s.a, b: s.b, side: -1, link: s.link });
  for (const s of S) { vertex(s.a); vertex(s.b); }

  // Crossings. A coarse grid keeps the pair tests local.
  const coarse = group.scale / 24;
  const buckets = new Map();
  S.forEach((s, si) => {
    const x0 = Math.floor(Math.min(s.a[0], s.b[0]) / coarse), x1 = Math.floor(Math.max(s.a[0], s.b[0]) / coarse);
    const y0 = Math.floor(Math.min(s.a[1], s.b[1]) / coarse), y1 = Math.floor(Math.max(s.a[1], s.b[1]) / coarse);
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
      const k = gkey(x, y);
      const list = buckets.get(k);
      if (list) list.push(si); else buckets.set(k, [si]);
    }
  });
  const tested = new Set();
  for (const list of buckets.values()) {
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
      const si = list[i], sj = list[j];
      const pk = si < sj ? si * 1048576 + sj : sj * 1048576 + si;
      if (tested.has(pk)) continue;
      tested.add(pk);
      const x = crossing(S[si], S[sj], EPS);
      if (x) vertex(x);
    }
  }

  // Every vertex on a side has its image on the partner side, so that glued sides are
  // subdivided alike.
  for (let i = 0; i < verts.length; i++) {
    const p = verts[i];
    for (let s = 0; s < group.n; s++) {
      if (onSegment(p, group.fd[s], group.fd[(s + 1) % group.n], EPS) >= 0) {
        vertex(apply(group.nbInv[s], p)); // appends when new; the loop reaches it later
      }
    }
  }

  // Split each segment at the vertices on it.
  const vbuckets = new Map();
  verts.forEach((p, i) => {
    const k = gkey(Math.floor(p[0] / coarse), Math.floor(p[1] / coarse));
    const list = vbuckets.get(k);
    if (list) list.push(i); else vbuckets.set(k, [i]);
  });
  const edgeIndex = new Map();
  const edges = [];
  for (const s of S) {
    const x0 = Math.floor((Math.min(s.a[0], s.b[0]) - EPS) / coarse), x1 = Math.floor((Math.max(s.a[0], s.b[0]) + EPS) / coarse);
    const y0 = Math.floor((Math.min(s.a[1], s.b[1]) - EPS) / coarse), y1 = Math.floor((Math.max(s.a[1], s.b[1]) + EPS) / coarse);
    const on = [];
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
      const list = vbuckets.get(gkey(x, y));
      if (!list) continue;
      for (const i of list) {
        const t = onSegment(verts[i], s.a, s.b, EPS);
        if (t >= 0) on.push([t, i]);
      }
    }
    on.sort((p, q) => p[0] - q[0]);
    for (let k = 0; k + 1 < on.length; k++) {
      const u = on[k][1], v = on[k + 1][1];
      if (u === v) continue;
      const key = u < v ? u * 4294967296 + v : v * 4294967296 + u;
      let e = edgeIndex.get(key);
      if (e === undefined) {
        e = edges.length;
        edgeIndex.set(key, e);
        edges.push({ u, v, curve: false, side: -1, links: [], partner: -1, faces: [-1, -1] });
      }
      const edge = edges[e];
      if (s.side >= 0) edge.side = s.side;
      else {
        edge.curve = true;
        if (!edge.links.includes(s.link)) edge.links.push(s.link);
      }
    }
  }

  // Glue: each piece of a side to its image on the partner side; a curve along one is a
  // curve along the other.
  for (let ei = 0; ei < edges.length; ei++) {
    const edge = edges[ei];
    if (edge.side < 0 || edge.partner >= 0) continue;
    const m = group.nbInv[edge.side];
    const u = vertex(apply(m, verts[edge.u])), v = vertex(apply(m, verts[edge.v]));
    const key = u < v ? u * 4294967296 + v : v * 4294967296 + u;
    const p = edgeIndex.get(key);
    if (p === undefined) throw new Error('arrangement: a side piece has no partner piece');
    edge.partner = p;
    edges[p].partner = ei;
    if (edge.curve || edges[p].curve) {
      edge.curve = edges[p].curve = true;
      for (const l of edge.links) if (!edges[p].links.includes(l)) edges[p].links.push(l);
      for (const l of edges[p].links) if (!edge.links.includes(l)) edge.links.push(l);
    }
  }

  // Half-edges: 2e is u -> v of edge e, 2e + 1 is v -> u.
  const out = verts.map(() => []);
  edges.forEach((e, i) => { out[e.u].push(2 * i); out[e.v].push(2 * i + 1); });
  const origin = (h) => (h & 1 ? edges[h >> 1].v : edges[h >> 1].u);
  const target = (h) => (h & 1 ? edges[h >> 1].u : edges[h >> 1].v);
  const angle = (h) => {
    const p = verts[origin(h)], q = verts[target(h)];
    return Math.atan2(q[1] - p[1], q[0] - p[0]);
  };
  const position = new Int32Array(2 * edges.length);
  out.forEach((list) => {
    list.sort((g, h) => angle(g) - angle(h));
    list.forEach((h, k) => { position[h] = k; });
  });
  // The face to the left of h continues along the edge just clockwise of h's twin.
  const next = (h) => {
    const twin = h ^ 1;
    const list = out[origin(twin)];
    return list[(position[twin] + list.length - 1) % list.length];
  };

  const cycleOf = new Int32Array(2 * edges.length).fill(-1);
  const cycles = [];
  for (let h0 = 0; h0 < 2 * edges.length; h0++) {
    if (cycleOf[h0] >= 0) continue;
    const hs = [];
    for (let h = h0; cycleOf[h] < 0; h = next(h)) { cycleOf[h] = cycles.length; hs.push(h); }
    const ring = hs.map((h) => origin(h));
    cycles.push({ hs, ring, area: ringArea(ring.map((i) => verts[i])) });
  }

  // Connected components of the graph, to place islands in the face that holds them.
  const comp = new Int32Array(verts.length).fill(-1);
  let ncomp = 0;
  for (let i = 0; i < verts.length; i++) {
    if (comp[i] >= 0 || !out[i].length) continue;
    const stack = [i];
    comp[i] = ncomp;
    while (stack.length) {
      const v = stack.pop();
      for (const h of out[v]) {
        const w = target(h);
        if (comp[w] < 0) { comp[w] = ncomp; stack.push(w); }
      }
    }
    ncomp++;
  }

  const areaEps = 1e-14 * group.scale * group.scale;
  const faceCycles = [];
  const faceOfCycle = new Int32Array(cycles.length).fill(-1);
  cycles.forEach((c, ci) => {
    if (c.area > areaEps) { faceOfCycle[ci] = faceCycles.length; faceCycles.push([ci]); }
  });
  const boundaryComp = comp[vertex(group.fd[0])];
  cycles.forEach((c, ci) => {
    if (c.area > areaEps) return;
    const k = comp[c.ring[0]];
    if (k === boundaryComp) return; // the outside of the domain
    // An island: the smallest face of another component around one of its vertices.
    const p = verts[c.ring[0]];
    let best = -1, bestArea = Infinity;
    cycles.forEach((d, di) => {
      if (d.area <= areaEps || comp[d.ring[0]] === k || d.area >= bestArea) return;
      if (pointInRing(p, d.ring.map((i) => verts[i]))) { best = di; bestArea = d.area; }
    });
    if (best >= 0) { faceCycles[faceOfCycle[best]].push(ci); faceOfCycle[ci] = faceOfCycle[best]; }
  });

  const faces = faceCycles.map((cis) => {
    const face = { rings: [], area: 0, edges: [] };
    for (const ci of cis) {
      const c = cycles[ci];
      face.rings.push(c.ring);
      face.area += c.area;
      for (const h of c.hs) face.edges.push({ edge: h >> 1, dir: h & 1 });
    }
    return face;
  });
  faces.forEach((face, fi) => {
    for (const { edge, dir } of face.edges) edges[edge].faces[dir] = fi;
  });

  return { verts, edges, faces };
}

/** Parameter of p along a -> b when p lies on the segment (within eps), else -1. */
function onSegment(p, a, b, eps) {
  const vx = b[0] - a[0], vy = b[1] - a[1];
  const l = Math.hypot(vx, vy);
  if (l === 0) return -1;
  const wx = p[0] - a[0], wy = p[1] - a[1];
  if (Math.abs(vx * wy - vy * wx) / l > eps) return -1;
  const t = (wx * vx + wy * vy) / l;
  if (t < -eps || t > l + eps) return -1;
  return Math.max(0, Math.min(1, t / l)); // never negative: -1 means "not on it"
}

/** The point where two segments cross or touch, or null (also null when parallel). */
function crossing(s, r, eps) {
  const ax = s.a[0], ay = s.a[1], bx = s.b[0], by = s.b[1];
  const cx = r.a[0], cy = r.a[1], dx = r.b[0], dy = r.b[1];
  if (Math.max(ax, bx) < Math.min(cx, dx) - eps || Math.max(cx, dx) < Math.min(ax, bx) - eps ||
      Math.max(ay, by) < Math.min(cy, dy) - eps || Math.max(cy, dy) < Math.min(ay, by) - eps) return null;
  const ux = bx - ax, uy = by - ay, vx = dx - cx, vy = dy - cy;
  const den = ux * vy - uy * vx;
  const lu = Math.hypot(ux, uy), lv = Math.hypot(vx, vy);
  if (Math.abs(den) <= 1e-12 * lu * lv) return null;
  const t = ((cx - ax) * vy - (cy - ay) * vx) / den;
  const w = ((cx - ax) * uy - (cy - ay) * ux) / den;
  if (t < -eps / lu || t > 1 + eps / lu || w < -eps / lv || w > 1 + eps / lv) return null;
  return [ax + ux * t, ay + uy * t];
}
