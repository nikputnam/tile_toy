import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  SYMMETRIES, makeGroup, ball, crossSide, identityElement, elementFromWord, inverseWord,
  locate, worstSide,
} from '../src/groups.js';
import { apply, inv, mul, almostEqualMat, IDENTITY, matKey } from '../src/geom.js';

const fixture = JSON.parse(readFileSync(new URL('./fixtures/library_elements.json', import.meta.url)));

test('domains and neighbours match LayerGroups (listsym --elements)', () => {
  for (const sym of SYMMETRIES) {
    const want = fixture.find((e) => e.symmetry === sym && e.flags === 0);
    const g = makeGroup(sym);
    assert.equal(g.fd.length, want.fundamental.length, sym);
    g.fd.forEach((p, i) => {
      assert.ok(Math.hypot(p[0] - want.fundamental[i][0], p[1] - want.fundamental[i][1]) < 1e-9, `${sym} vertex ${i}`);
    });
    g.nb.forEach((m, i) => {
      const [[a, b, tx], [c, d, ty]] = want.neighbors[i].m;
      assert.ok(almostEqualMat(m, [a, b, c, d, tx, ty], 1e-9), `${sym} neighbour ${i}: ${m} vs ${[a, b, c, d, tx, ty]}`);
    });
    g.kind.forEach((k, i) => assert.equal(k === 'mirror', want.mirrorSides[i], `${sym} mirror side ${i}`));
  }
});

test('neighbours are inverse in pairs, and copies across a side share it', () => {
  for (const sym of SYMMETRIES) {
    const g = makeGroup(sym, { angle: 77, aspect: 1.4 });
    for (let i = 0; i < g.n; i++) {
      assert.ok(almostEqualMat(mul(g.nb[i], g.nb[g.nbSide[i]]), IDENTITY, 1e-9), `${sym} side ${i}`);
      // the midpoint of side i is on the boundary of the neighbour too
      const a = g.fd[i], b = g.fd[(i + 1) % g.n];
      const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      assert.equal(worstSide(g, apply(g.nbInv[i], mid), 1e-9), -1, `${sym} side ${i} midpoint`);
      // and a point just outside side i is inside the neighbour
      const c = g.center;
      const out = [mid[0] + (mid[0] - c[0]) * 1e-3, mid[1] + (mid[1] - c[1]) * 1e-3];
      assert.equal(worstSide(g, apply(g.nbInv[i], out), 0), -1, `${sym} side ${i} outside point`);
    }
  }
});

test('relations multiply to the identity; words invert', () => {
  for (const sym of SYMMETRIES) {
    const g = makeGroup(sym);
    assert.equal(g.relations.length, 2 * g.n);
    for (const w of g.relations) {
      assert.ok(almostEqualMat(elementFromWord(g, w).m, IDENTITY, 1e-9) ||
        almostEqualMat(w.reduce((m, s) => mul(m, g.nb[s]), IDENTITY), IDENTITY, 1e-9), `${sym} ${w}`);
    }
    for (const el of ball(g, 2.5)) {
      const back = elementFromWord(g, [...el.word, ...inverseWord(g, el.word)]);
      assert.ok(almostEqualMat(back.m, IDENTITY, 1e-9));
      assert.ok(almostEqualMat(elementFromWord(g, el.word).m, el.m, 1e-9));
    }
  }
});

test('copies tile the plane: each point is in exactly one copy', () => {
  for (const sym of SYMMETRIES) {
    const g = makeGroup(sym);
    const els = ball(g, 4);
    assert.equal(new Set(els.map((e) => matKey(e.m))).size, els.length);
    let rng = 12345;
    const rand = () => ((rng = (rng * 1103515245 + 12345) % 2147483648) / 2147483648);
    for (let k = 0; k < 40; k++) {
      const p = [rand() * 3 - 1.5, rand() * 3 - 1.5];
      const holders = els.filter((e) => worstSide(g, apply(inv(e.m), p), -1e-9) < 0);
      assert.equal(holders.length, 1, `${sym} point ${p}`);
      assert.equal(matKey(locate(g, p).m), matKey(holders[0].m), `${sym} locate`);
    }
  }
});

test('shortWord names the same element in no more letters', async () => {
  const { shortWord } = await import('../src/groups.js');
  for (const sym of SYMMETRIES) {
    const g = makeGroup(sym);
    for (const el of ball(g, 2.5)) {
      const long = [...el.word, 0, g.nbSide[0] === 0 ? 0 : 1 % g.n, 1 % g.n];
      const want = elementFromWord(g, long);
      const short = shortWord(g, long);
      assert.ok(almostEqualMat(elementFromWord(g, short).m, want.m, 1e-9), `${sym} ${long} -> ${short}`);
      assert.ok(short.length <= want.word.length);
    }
  }
});
