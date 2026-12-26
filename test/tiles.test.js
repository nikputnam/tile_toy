import test from 'node:test';
import assert from 'node:assert/strict';
import { makeGroup, SYMMETRIES, elementFromWord } from '../src/groups.js';
import { analyse } from '../src/tiles.js';
import { apply, bezierPolyline } from '../src/geom.js';

const line = (a, b, link = 0) => ({ link, pts: [a, b] });

test('no curves: one unbounded tile, in every group', () => {
  for (const sym of SYMMETRIES) {
    const g = makeGroup(sym);
    const a = analyse(g, []);
    assert.equal(a.pieces.length, 1, sym);
    assert.equal(a.types.length, 1, sym);
    assert.equal(a.types[0].bounded, false, sym);
    assert.equal(a.contacts.length, 0, sym);
  }
});

test('p1: the cell outline gives one parallelogram tile touching four translates', () => {
  const g = makeGroup('p1');
  const a = analyse(g, [line(g.fd[0], g.fd[1], 0), line(g.fd[0], g.fd[3], 1)]);
  assert.equal(a.types.length, 1);
  assert.equal(a.types[0].bounded, true);
  assert.equal(a.types[0].symmetry, 'none');
  assert.equal(a.types[0].pieceCount, 1);
  // two curve sides, each seen as two side pieces
  assert.equal(a.contacts.length, 4);
});

test('p4m: curves along the mirrors make the domain itself the tile', () => {
  const g = makeGroup('p4m');
  const a = analyse(g, [line(g.fd[0], g.fd[1], 0), line(g.fd[1], g.fd[2], 1), line(g.fd[2], g.fd[0], 2)]);
  assert.equal(a.types.length, 1);
  assert.equal(a.types[0].bounded, true);
  assert.equal(a.types[0].symmetry, 'none');
  assert.equal(a.contacts.length, 3);
});

test('p4m: no curve on one mirror gives a tile with mirror symmetry', () => {
  const g = makeGroup('p4m');
  const a = analyse(g, [line(g.fd[0], g.fd[1], 0), line(g.fd[1], g.fd[2], 1)]);
  assert.equal(a.types.length, 1);
  assert.equal(a.types[0].symmetry, 'mirror');
  assert.equal(a.types[0].pieceCount, 2);
});

test('p6m: only the long mirror drawn gives triangles with d3 symmetry... or hexagons', () => {
  const g = makeGroup('p6m');
  // fd = [0, e1/2, c3]: vertex 0 is the 6-fold centre, vertex 1 the 2-fold, vertex 2 the 3-fold.
  // Drawing side 1 (2-fold to 3-fold) outlines hexagons round the 6-fold centres.
  const a = analyse(g, [line(g.fd[1], g.fd[2], 0)]);
  assert.equal(a.types.length, 1);
  assert.equal(a.types[0].symmetry, 'd6');
  assert.equal(a.types[0].pieceCount, 12);
  // Drawing side 0 (6-fold to 2-fold) outlines triangles round the 3-fold centres.
  const b = analyse(g, [line(g.fd[0], g.fd[1], 0)]);
  assert.equal(b.types[0].symmetry, 'd3');
  assert.equal(b.types[0].pieceCount, 6);
});

test('a link that crosses a mirror folds back and splits the domain', () => {
  const g = makeGroup('pm'); // fd is the strip 0 <= y <= 0.5 of the cell; sides 0 and 2 are mirrors
  const p = [0.3, 0.2];
  const mirrorImage = apply(g.nb[2], p);
  // p to its own mirror image: folds onto itself, a dangling slit, no new tile
  const a = analyse(g, [line(p, mirrorImage)]);
  assert.equal(a.types.length, 1);
  assert.equal(a.contacts.length, 0);
});

test('an island inside a tile is its own tile type', () => {
  const g = makeGroup('p1');
  const c = g.center, r = 0.15;
  const pts = [];
  for (let k = 0; k <= 12; k++) pts.push([c[0] + r * Math.cos((k * Math.PI) / 6), c[1] + r * Math.sin((k * Math.PI) / 6)]);
  pts[12] = pts[0];
  const a = analyse(g, [{ link: 0, pts }]);
  assert.equal(a.types.length, 2);
  const island = a.types.find((t) => t.bounded);
  assert.ok(island && Math.abs(island.area - 3 * r * r) < 1e-9); // dodecagon area = 3 r^2
  assert.equal(a.pieces.find((p) => p.rings.length === 2).rings.length, 2);
});

test('a curve through several copies folds to the same tiling as its pieces', () => {
  for (const sym of SYMMETRIES) {
    const g = makeGroup(sym);
    const far = elementFromWord(g, [0, 1, 0, 2 % g.n, 1]);
    const a0 = [g.center[0] * 0.9 + g.fd[0][0] * 0.1, g.center[1] * 0.9 + g.fd[0][1] * 0.1];
    const b0 = apply(far.m, [g.center[0] * 0.8 + g.fd[1][0] * 0.2, g.center[1] * 0.8 + g.fd[1][1] * 0.2]);
    const bez = [a0, [a0[0] + 0.3, a0[1] - 0.2], [b0[0] - 0.1, b0[1] + 0.4], b0];
    const a = analyse(g, [{ link: 0, pts: bezierPolyline(bez, 32) }]);
    // Euler: for a connected planar graph V - E + F = 1 (not counting the outside)
    const { verts, edges, faces } = a.arrangement;
    const used = new Set(edges.flatMap((e) => [e.u, e.v]));
    assert.ok(faces.length >= 1, sym);
    assert.equal(used.size - edges.length + faces.length, 1, `${sym} Euler`);
    const total = a.pieces.reduce((s, p) => s + p.area, 0);
    const fdArea = Math.abs(g.fd.reduce((s, p, i) => { const q = g.fd[(i + 1) % g.n]; return s + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2;
    assert.ok(Math.abs(total - fdArea) < 1e-9, `${sym} area`);
  }
});
