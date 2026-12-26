import test from 'node:test';
import assert from 'node:assert/strict';
import { makeGroup, SYMMETRIES, ball, crossSide } from '../src/groups.js';
import { analyse } from '../src/tiles.js';
import {
  homomorphisms, homValue, colourOptions, LIBRARY, evaluateAll, evaluateOption, classify,
  fewestColours, bestTwoColouring,
} from '../src/colour.js';
import { matKey } from '../src/geom.js';

const line = (a, b, link = 0) => ({ link, pts: [a, b] });

test('homomorphisms to Z2: the right number, and well defined on elements', () => {
  const expect = { p1: 4, p2: 8, pm: 8, pg: 4, cm: 4, pmm: 16, pmg: 8, pgg: 4, cmm: 8, p4: 4, p4m: 8, p4g: 4, p3: 1, p3m1: 2, p31m: 2, p6: 2, p6m: 4 };
  for (const sym of SYMMETRIES) {
    const g = makeGroup(sym);
    const homs = homomorphisms(g, 2);
    assert.equal(homs.length, expect[sym], sym);
    // the value depends on the element only, not on the word that reached it
    const els = ball(g, 3);
    const byKey = new Map(els.map((el) => [matKey(el.m), el]));
    for (const v of homs) {
      for (const el of els) {
        for (let side = 0; side < g.n; side++) {
          const next = crossSide(g, el, side);
          const known = byKey.get(matKey(next.m));
          if (known) assert.equal(homValue(g, v, 2, next), homValue(g, v, 2, known), `${sym} ${v}`);
        }
      }
    }
  }
});

test('every LayerGroups counterchange flag is one of the Z2 homomorphisms, with its library name', () => {
  for (const sym of SYMMETRIES) {
    const g = makeGroup(sym);
    const opts = colourOptions(g);
    const cc = opts.filter((o) => o.kind === 'counterchange');
    for (const [mask, flags, state] of LIBRARY[sym]) {
      if (mask === 0) continue;
      const o = cc.find((x) => x.mask === mask);
      assert.ok(o, `${sym} flags ${flags} (sides ${mask})`);
      assert.equal(o.flags, flags);
      assert.equal(o.label, state);
      // the recognition chart agrees with the library's name for the kernel
      assert.equal(`${sym}/${o.kernel}`, state.replace(' (a)', ''), `${sym} flags ${flags}`);
    }
    // only cmm has swaps the library's flags cannot express
    const extra = cc.filter((o) => o.flags === null);
    assert.equal(extra.length, sym === 'cmm' ? 4 : 0, sym);
  }
});

test('classify recognises each group from its own elements', () => {
  for (const sym of SYMMETRIES) {
    const g = makeGroup(sym);
    assert.equal(classify(g, ball(g, 3.2 * g.scale)), sym);
  }
});

test('p1 squares: no symmetry colouring fails, the checkerboard counterchange works', () => {
  const g = makeGroup('p1');
  const a = analyse(g, [line(g.fd[0], g.fd[1], 0), line(g.fd[0], g.fd[3], 1)]);
  const { rows, best } = evaluateAll(a, colourOptions(g));
  const none = rows.find((r) => r.option.id === 'none');
  assert.equal(none.needed, Infinity);
  assert.ok(none.two.clash > 0);
  const checker = rows.find((r) => r.option.id === 'z2:15');
  assert.equal(checker.needed, 2);
  assert.equal(checker.two.clash, 0);
  const stripes = rows.find((r) => r.option.id === 'z2:10');
  assert.equal(stripes.needed, Infinity);
  assert.ok(Math.abs(stripes.clashShare - 0.5) < 0.2);
  assert.equal(best.option.id, 'z2:15');
});

test('p4m triangles: swapping across every mirror gives a proper two-colouring', () => {
  const g = makeGroup('p4m');
  const a = analyse(g, [line(g.fd[0], g.fd[1], 0), line(g.fd[1], g.fd[2], 1), line(g.fd[2], g.fd[0], 2)]);
  const { rows, best } = evaluateAll(a, colourOptions(g));
  const all = rows.find((r) => r.option.label === 'p4m/p4');
  assert.equal(all.needed, 2);
  assert.equal(all.two.clash, 0);
  assert.equal(best.needed, 2);
  // with one mirror undrawn the tile is mapped to itself by that mirror: p4m/p4 is not valid
  const b = analyse(g, [line(g.fd[0], g.fd[1], 0), line(g.fd[1], g.fd[2], 1)]);
  const row = evaluateOption(b, colourOptions(g).find((o) => o.label === 'p4m/p4'));
  assert.equal(row.valid, false);
});

test('p6m hexagons need three colours, found through the translations', () => {
  const g = makeGroup('p6m');
  const a = analyse(g, [line(g.fd[1], g.fd[2], 0)]);
  const { rows, best } = evaluateAll(a, colourOptions(g));
  assert.equal(best.needed, 3);
  assert.equal(best.option.id, 'lat:3');
  assert.equal(rows.find((r) => r.option.id === 'lat:2').needed, 4);
  // triangles round the 3-fold centres two-colour by counterchange
  const b = analyse(g, [line(g.fd[0], g.fd[1], 0)]);
  assert.equal(evaluateAll(b, colourOptions(g)).best.needed, 2);
});

test('graph colouring helpers', () => {
  const tri = [{ a: 0, b: 1, w: 1 }, { a: 1, b: 2, w: 1 }, { a: 0, b: 2, w: 1 }];
  assert.equal(fewestColours(3, tri).count, 3);
  assert.equal(bestTwoColouring(3, tri).clash, 1);
  const path = [{ a: 0, b: 1, w: 1 }, { a: 1, b: 2, w: 1 }];
  assert.equal(fewestColours(3, path).count, 2);
  assert.equal(bestTwoColouring(3, path).clash, 0);
  assert.equal(bestTwoColouring(2, [{ a: 0, b: 1, w: 2 }], [[0, 1]]).clash, 0);
});
