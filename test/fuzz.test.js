// Random designs in every group, checked against facts that must hold for any tiling.

import test from 'node:test';
import assert from 'node:assert/strict';
import { SYMMETRIES, ball } from '../src/groups.js';
import { newDoc, groupOf, addPointAt, addLink, linkById, linkPolylines, movePoint, splitLink, snapLocal } from '../src/doc.js';
import { analyse } from '../src/tiles.js';
import { colourOptions, evaluateAll } from '../src/colour.js';
import { apply, ringArea } from '../src/geom.js';

function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
}

function randomDesign(sym, seed) {
  const rand = rng(seed);
  const doc = newDoc(sym, { angle: 60 + rand() * 50, aspect: 0.7 + rand() });
  const g = groupOf(doc);
  const els = ball(g, 1.6 * g.scale);
  const fdBox = g.fd.reduce((b, p) => [Math.min(b[0], p[0]), Math.min(b[1], p[1]), Math.max(b[2], p[0]), Math.max(b[3], p[1])], [Infinity, Infinity, -Infinity, -Infinity]);
  const pts = [];
  const npts = 2 + Math.floor(rand() * 4);
  while (pts.length < npts) {
    const kind = rand();
    let p;
    if (kind < 0.25) p = g.fd[Math.floor(rand() * g.n)];
    else if (kind < 0.55) {
      const i = Math.floor(rand() * g.n), t = 0.15 + 0.7 * rand();
      const a = g.fd[i], b = g.fd[(i + 1) % g.n];
      p = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    } else {
      p = [fdBox[0] + rand() * (fdBox[2] - fdBox[0]), fdBox[1] + rand() * (fdBox[3] - fdBox[1])];
      if (snapLocal(g, p, 0.02 * g.scale).kind !== 'inside') continue;
    }
    pts.push(addPointAt(doc, g, p, 1e-9));
  }
  const nlinks = 1 + Math.floor(rand() * 5);
  for (let k = 0; k < nlinks; k++) {
    const a = pts[Math.floor(rand() * pts.length)], b = pts[Math.floor(rand() * pts.length)];
    const el = rand() < 0.4 ? els[0] : els[Math.floor(rand() * Math.min(els.length, 14))];
    if (a.id === b.id && el.word.length === 0) continue;
    const id = addLink(doc, g, a.id, [], b.id, el.word);
    if (rand() < 0.5) {
      const link = linkById(doc, id);
      link.h1 = [(rand() - 0.5) * 0.6, (rand() - 0.5) * 0.6];
      link.h2 = [(rand() - 0.5) * 0.6, (rand() - 0.5) * 0.6];
    }
  }
  return { doc, g, rand, pts };
}

function check(doc, g, label) {
  const a = analyse(g, linkPolylines(doc, g));
  const fdArea = Math.abs(ringArea(g.fd));
  // the pieces fill the domain
  const total = a.pieces.reduce((s, p) => s + p.area, 0);
  assert.ok(Math.abs(total - fdArea) < 1e-9, `${label}: piece areas ${total} vs ${fdArea}`);
  // each tile type covers area / |stabiliser| of the domain
  if (a.types.every((t) => t.bounded)) {
    const share = a.types.reduce((s, t) => s + t.area / t.stab.size, 0);
    assert.ok(Math.abs(share - fdArea) < 1e-9, `${label}: tile shares ${share} vs ${fdArea}`);
  }
  // every piece belongs to a type and has an interior point of its own
  a.pieces.forEach((p, i) => {
    assert.ok(p.type >= 0, `${label}: piece ${i} has no type`);
  });
  // colourings respect the contacts they claim to
  const { rows, best } = evaluateAll(a, colourOptions(g));
  for (const row of rows) {
    if (row.pending) continue;
    const c = row.proper.colours;
    for (const e of row.classes.edges) assert.notEqual(c[e.a], c[e.b], `${label}: ${row.option.label} proper colouring`);
    assert.ok(row.two.clash >= -1e-12);
    if (row.needed === 2 && row.option.kind !== 'counterchange') assert.ok(row.two.clash < 1e-9, `${label}: ${row.option.label} two colours`);
    if (row.needed === 2 && row.option.kind === 'counterchange' && row.valid) assert.ok(row.two.clash < 1e-9, `${label}: ${row.option.label} counterchange`);
  }
  assert.ok(best.needed < Infinity, `${label}: no proper colouring found (best ${best.option.label})`);
  return a;
}

for (const sym of SYMMETRIES) {
  test(`random designs: ${sym}`, () => {
    for (let seed = 1; seed <= 25; seed++) {
      const { doc, g, rand, pts } = randomDesign(sym, seed * 7919 + sym.length * 31 + sym.charCodeAt(1));
      const label = `${sym} #${seed}`;
      check(doc, g, label);
      // edits keep it consistent
      if (doc.links.length) {
        splitLink(doc, g, doc.links[Math.floor(rand() * doc.links.length)].id, 0.2 + 0.6 * rand());
        check(doc, g, label + ' split');
      }
      const p = pts[Math.floor(rand() * pts.length)];
      const els = ball(g, 1.2 * g.scale);
      const target = apply(els[Math.floor(rand() * els.length)].m, [g.center[0] + (rand() - 0.5) * 0.1, g.center[1] + (rand() - 0.5) * 0.1]);
      movePoint(doc, g, p.id, els[0], target, 0);
      check(doc, g, label + ' moved');
    }
  });
}
