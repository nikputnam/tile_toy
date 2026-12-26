import test from 'node:test';
import assert from 'node:assert/strict';
import { SYMMETRIES, elementFromWord, identityElement, locate } from '../src/groups.js';
import {
  newDoc, groupOf, addPointAt, addLink, linkBezier, movePoint, splitLink, bendLink, setLattice,
  linkPolylines, serialise, parse, linkById, pointById, snapLocal,
} from '../src/doc.js';
import { analyse } from '../src/tiles.js';
import { apply, inv, dist, bezierPoint } from '../src/geom.js';

const near = (p, q, eps = 1e-9) => assert.ok(dist(p, q) < eps, `${p} vs ${q}`);
const typeAreas = (doc) => analyse(groupOf(doc), linkPolylines(doc, groupOf(doc))).types
  .map((t) => (t.bounded ? t.area : -1)).sort((a, b) => a - b);

function sample(sym) {
  const doc = newDoc(sym);
  const g = groupOf(doc);
  const c = g.center;
  const a = addPointAt(doc, g, [c[0] * 0.7 + g.fd[0][0] * 0.3, c[1] * 0.7 + g.fd[0][1] * 0.3]);
  const far = elementFromWord(g, [0, 1, 2 % g.n]);
  const b = addPointAt(doc, g, apply(far.m, [c[0] * 0.6 + g.fd[1][0] * 0.4, c[1] * 0.6 + g.fd[1][1] * 0.4]));
  const d = addPointAt(doc, g, g.fd[2]);
  const l1 = addLink(doc, g, a.id, a.el.word, b.id, b.el.word);
  const l2 = addLink(doc, g, b.id, [], d.id, d.el.word);
  const l3 = addLink(doc, g, d.id, [], a.id, [1]);
  return { doc, g, a, b, d, l1, l2, l3 };
}

test('a link runs between the instances it was drawn between', () => {
  for (const sym of SYMMETRIES) {
    const { doc, g, a, b, l1 } = sample(sym);
    const bez = linkBezier(doc, g, linkById(doc, l1));
    near(bez[0], pointById(doc, a.id).p);
    // a was placed in copy a.el, b in copy b.el; in a's frame b is at a.el^-1 * b.el * p
    near(bez[3], apply(inv(a.el.m), apply(b.el.m, pointById(doc, b.id).p)));
  }
});

test('dragging a point past a side renames it without moving anything else', () => {
  for (const sym of SYMMETRIES) {
    const { doc, g, a, b, l1, l2 } = sample(sym);
    const before1 = linkBezier(doc, g, linkById(doc, l1));
    const before2 = linkBezier(doc, g, linkById(doc, l2));
    // drag b's base instance to a spot two copies away
    const away = elementFromWord(g, [1, 0]);
    const target = apply(away.m, [g.center[0] * 0.9 + g.fd[0][0] * 0.1, g.center[1] * 0.9 + g.fd[0][1] * 0.1]);
    const el = movePoint(doc, g, b.id, identityElement(g), target);
    near(apply(el.m, pointById(doc, b.id).p), target);
    // l2 starts at b: its frame moved with the point
    const after2 = linkBezier(doc, g, linkById(doc, l2)).map((p) => apply(el.m, p));
    near(after2[0], target);
    near(after2[3], before2[3]);
    // l1 ends at b: start unchanged, end displaced like the base instance, seen from l1's end copy
    const after1 = linkBezier(doc, g, linkById(doc, l1));
    near(after1[0], before1[0]);
    const endCopy = elementFromWord(g, [...[], ...linkById(doc, l1).word]);
    near(after1[3], apply(endCopy.m, pointById(doc, b.id).p));
    assert.equal(locate(g, after1[3]).m.length, 6);
  }
});

test('splitting a link leaves the tiling as it was', () => {
  for (const sym of SYMMETRIES) {
    const { doc, g, l1 } = sample(sym);
    bendLink(doc, g, linkById(doc, l1), 0.4, [0.21, 0.37]);
    const curve = linkBezier(doc, g, linkById(doc, l1));
    const mid = bezierPoint(curve, 0.6);
    const before = typeAreas(doc);
    const r = splitLink(doc, g, l1, 0.6);
    near(apply(elementFromWord(g, r.word).m, pointById(doc, r.id).p), mid);
    const [first, second] = r.links.map((id) => linkById(doc, id));
    near(linkBezier(doc, g, first)[3], mid);
    const h = elementFromWord(g, r.word);
    near(apply(h.m, linkBezier(doc, g, second)[3]), curve[3]);
    near(apply(h.m, bezierPoint(linkBezier(doc, g, second), 0.5)), bezierPoint(curve, 0.8), 1e-9);
    const after = typeAreas(doc);
    assert.equal(after.length, before.length, sym);
    after.forEach((x, i) => assert.ok(Math.abs(x - before[i]) < 2e-3, `${sym} areas ${before} -> ${after}`));
  }
});

test('bending puts the curve through the target', () => {
  const { doc, g, l1 } = sample('p4');
  const link = linkById(doc, l1);
  bendLink(doc, g, link, 0.3, [0.11, 0.42]);
  near(bezierPoint(linkBezier(doc, g, link), 0.3), [0.11, 0.42]);
});

test('changing the lattice keeps the topology; files round-trip', () => {
  for (const sym of ['p1', 'p2', 'pm', 'pg', 'cm', 'pmm', 'pmg', 'pgg', 'cmm']) {
    const { doc, g, l1 } = sample(sym);
    bendLink(doc, g, linkById(doc, l1), 0.5, [0.3, 0.3]);
    const n = typeAreas(doc).length;
    setLattice(doc, { angle: 82, aspect: 0.8 });
    assert.equal(typeAreas(doc).length, n, sym);
    const back = parse(serialise(doc));
    assert.deepEqual(typeAreas(back).map((x) => x.toFixed(6)), typeAreas(doc).map((x) => x.toFixed(6)));
  }
});

test('snapping', () => {
  const g = groupOf(newDoc('p4m'));
  assert.equal(snapLocal(g, [0.001, 0.001], 0.01).kind, 'vertex');
  assert.equal(snapLocal(g, [0.25, 0.004], 0.01).kind, 'side');
  assert.equal(snapLocal(g, [0.3, 0.1], 0.01).kind, 'inside');
  assert.equal(snapLocal(g, [0.3, -0.1], 0.01).kind, 'outside');
  const p2 = groupOf(newDoc('p2'));
  const mid = [(p2.fd[1][0] + p2.fd[2][0]) / 2 + 0.002, (p2.fd[1][1] + p2.fd[2][1]) / 2];
  assert.equal(snapLocal(p2, mid, 0.01).kind, 'centre');
});
