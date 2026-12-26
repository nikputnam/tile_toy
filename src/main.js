// The app: canvas, tools, and the colouring menu.

import { apply, inv, det, matKey, closestOnSegment, bezierPolyline, bezierSegmentCount } from './geom.js';
import {
  SYMMETRIES, freeParameters, elementFromWord, locate, elementsWhere, ball,
} from './groups.js';
import {
  newDoc, groupOf, pointById, linkById, linkBezier, isCurved, linkPolylines, addPointAt, addLink,
  removeLink, removePoint, movePoint, straighten, makeCurved, setHandle, bendLink, splitLink,
  setLattice, serialise, parse, sidesAt,
} from './doc.js';
import { analyse, pointInPiece } from './tiles.js';
import { colourOptions, evaluateAll, evaluateOption } from './colour.js';
import { EXAMPLES } from './examples.js';

const $ = (id) => document.getElementById(id);
const canvas = $('canvas');
const ctx = canvas.getContext('2d');

const STORE = 'tile_toy.design';

// Fingers are less exact than a mouse pointer, and cover what they touch.
const TOUCH = window.matchMedia('(pointer: coarse)').matches;
const REACH = TOUCH ? { point: 24, link: 15, handle: 20, snap: 13, handleSize: 7 } : { point: 11, link: 7, handle: 9, snap: 9, handleSize: 4.5 };
const ACCENT = '#d1462f';

const state = {
  doc: null,
  group: null,
  options: [], optionsGroup: null, marks: [],
  linkGeom: [],
  analysis: null,
  rows: null, best: null,     // evaluation of every colour option
  paint: null,                // { analysis, classes, colours, optionId, two, group }
  version: 0,                 // bumps when what is drawn changes
  view: { ox: 0, oy: 0, zoom: 200 },
  tool: 'draw',
  sel: null,                  // { type: 'point' | 'link', id, el }
  hover: null,
  pending: null,              // draw tool: the point instance a link starts from
  cursor: null,               // last pointer position (css px)
  gesture: null,
  space: false,
  show: { domains: true, marks: true, points: true },
  undo: [], redo: [],
  changing: false,
  shelf: {},
  hitPoints: [],
  cache: null,
  error: null,
  size: { w: 100, h: 100, dpr: 1 },
};

// ---------------------------------------------------------------- view

const toScreen = (p) => [state.view.ox + p[0] * state.view.zoom, state.view.oy - p[1] * state.view.zoom];
const toWorld = (s) => [(s[0] - state.view.ox) / state.view.zoom, (state.view.oy - s[1]) / state.view.zoom];
const snapTol = () => REACH.snap / state.view.zoom;

function fitView() {
  const { w, h } = state.size;
  const g = state.group;
  state.view.zoom = Math.min(w, h) / (3.1 * g.scale);
  const c = [(g.e1[0] + g.e2[0]) / 2, (g.e1[1] + g.e2[1]) / 2];
  state.view.ox = w / 2 - c[0] * state.view.zoom;
  state.view.oy = h / 2 + c[1] * state.view.zoom;
  requestRender();
}

function resize() {
  const r = canvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  const first = state.size.w === 100 && state.size.h === 100;
  if (!first) {
    // keep what was in the middle in the middle (a panel opening, the phone turning)
    state.view.ox += (r.width - state.size.w) / 2;
    state.view.oy += (r.height - state.size.h) / 2;
  }
  state.size = { w: r.width, h: r.height, dpr };
  canvas.width = Math.max(1, Math.round(r.width * dpr));
  canvas.height = Math.max(1, Math.round(r.height * dpr));
  if (first && state.group) fitView();
  requestRender();
}

// ---------------------------------------------------------------- model -> analysis

let fullTimer = 0;

/**
 * Recompute everything that follows from the design. `quick` (used while dragging)
 * re-evaluates only the colour option in use and leaves the menu for a moment later.
 */
function recompute(quick = false) {
  const doc = state.doc;
  const group = groupOf(doc);
  state.group = group;
  if (state.optionsGroup !== group) {
    const sameSymmetry = state.optionsGroup && state.optionsGroup.symmetry === group.symmetry;
    state.options = colourOptions(group);
    state.optionsGroup = group;
    state.marks = symmetryMarks(group);
    if (!sameSymmetry) { state.rows = null; state.paint = null; }
  }
  state.linkGeom = doc.links.map((link) => {
    const bez = linkBezier(doc, group, link);
    const curved = isCurved(link);
    const n = curved ? Math.max(12, bezierSegmentCount(bez, 2e-4 * group.scale)) : 1;
    const pts = bezierPolyline(bez, n);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of pts) { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); }
    return { link, bez, curved, pts, box: [x0, y0, x1, y1] };
  });

  let analysis;
  try {
    analysis = analyse(group, linkPolylines(doc, group));
    state.error = null;
  } catch (err) {
    state.error = String(err.message || err);
    console.warn(err);
    state.version++;
    requestRender();
    return;
  }
  state.analysis = analysis;

  const wanted = doc.colouring.option;
  let row;
  clearTimeout(fullTimer);
  if (quick && state.paint && state.rows) {
    const option = state.options.find((o) => o.id === state.paint.optionId) || state.options[0];
    row = evaluateOption(analysis, option);
    fullTimer = setTimeout(() => recompute(false), 140);
  } else {
    const { rows, best } = evaluateAll(analysis, state.options, wanted);
    state.rows = rows;
    state.best = best;
    row = (wanted !== 'auto' && rows.find((r) => r.option.id === wanted && !r.pending)) || best;
  }
  applyColouring(row);
  if (!quick) { renderOptions(); renderTiles(); renderPalette(); }
  state.version++;
  requestRender();
}

/** Choose the colours of the classes, keeping them where they were on screen if possible. */
function applyColouring(row) {
  const two = !!state.doc.colouring.two;
  let colours = (two ? row.two.colours : row.proper.colours).slice();
  const count = two ? 2 : Math.max(1, row.proper.count);
  const prev = state.paint;
  const next = { analysis: state.analysis, classes: row.classes, colours, optionId: row.option.id, two, group: state.group, row, count };
  if (prev && prev.group === state.group && prev.two === two) {
    // Compare with the previous colouring at one point inside each new piece.
    const weight = new Map();
    for (let pi = 0; pi < next.analysis.pieces.length; pi++) {
      const piece = next.analysis.pieces[pi];
      for (const g of next.classes.reps) {
        const now = colours[next.classes.nodeOf(pi, g)];
        const was = colourAt(prev, apply(g.m, piece.inner));
        if (was < 0 || was >= count) continue;
        const k = now * 64 + was;
        weight.set(k, (weight.get(k) || 0) + piece.area);
      }
    }
    const pairs = [...weight.entries()].sort((a, b) => b[1] - a[1]);
    const perm = new Array(count).fill(-1), taken = new Array(count).fill(false);
    for (const [k] of pairs) {
      const now = Math.floor(k / 64), was = k % 64;
      if (perm[now] < 0 && !taken[was]) { perm[now] = was; taken[was] = true; }
    }
    for (let c = 0, free = 0; c < count; c++) {
      if (perm[c] >= 0) continue;
      while (taken[free]) free++;
      perm[c] = free; taken[free] = true;
    }
    colours = colours.map((c) => perm[c]);
    next.colours = colours;
  }
  state.paint = next;
}

/** The colour index a painting gives to a plane point, or -1. */
function colourAt(paint, p) {
  const el = locate(paint.group, p);
  const local = apply(inv(el.m), p);
  const pieces = paint.analysis.pieces;
  for (let pi = 0; pi < pieces.length; pi++) {
    if (pointInPiece(local, pieces[pi].rings)) return paint.colours[paint.classes.nodeOf(pi, el)];
  }
  return -1;
}

/** Rotation centres on the boundary of the domain: [{ p, order }]. */
function symmetryMarks(group) {
  const candidates = group.fd.map((p) => p.slice());
  for (let i = 0; i < group.n; i++) {
    if (group.kind[i] !== 'halfturn') continue;
    const a = group.fd[i], b = group.fd[(i + 1) % group.n];
    candidates.push([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
  }
  const els = ball(group, 2.2 * group.scale);
  const marks = [];
  for (const p of candidates) {
    let order = 1;
    for (const el of els) {
      if (det(el.m) < 0 || matKey(el.m) === matKey([1, 0, 0, 1, 0, 0])) continue;
      const q = apply(el.m, p);
      if (Math.hypot(q[0] - p[0], q[1] - p[1]) < 1e-7) order++;
    }
    if (order > 1) marks.push({ p, order });
  }
  return marks;
}

// ---------------------------------------------------------------- editing helpers

function beginChange() {
  if (state.changing) return;
  state.changing = true;
  state.undo.push(serialise(state.doc));
  if (state.undo.length > 300) state.undo.shift();
  state.redo.length = 0;
}

function endChange() {
  if (!state.changing) return;
  state.changing = false;
  save();
  updateButtons();
}

function save() {
  try { localStorage.setItem(STORE, serialise(state.doc)); } catch { /* private mode */ }
}

function setDoc(doc, { fit = false } = {}) {
  state.doc = doc;
  state.sel = null; state.pending = null; state.hover = null;
  state.paint = state.paint && state.paint.group === groupOf(doc) ? state.paint : null;
  recompute();
  syncControls();
  if (fit) fitView();
}

function restore(text) {
  const keep = state.view;
  setDoc(parse(text));
  state.view = keep;
  save();
  updateButtons();
}

function undo() {
  if (!state.undo.length) return;
  state.redo.push(serialise(state.doc));
  restore(state.undo.pop());
}

function redo() {
  if (!state.redo.length) return;
  state.undo.push(serialise(state.doc));
  restore(state.redo.pop());
}

const sameInstance = (a, b) => a && b && a.id === b.id && matKey(a.el.m) === matKey(b.el.m);

// ---------------------------------------------------------------- drawing

let renderQueued = false;
function requestRender() {
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(() => { renderQueued = false; render(); });
}

function viewRect(margin = 0) {
  const a = toWorld([0, 0]), b = toWorld([state.size.w, state.size.h]);
  return [Math.min(a[0], b[0]) - margin, Math.min(a[1], b[1]) - margin, Math.max(a[0], b[0]) + margin, Math.max(a[1], b[1]) + margin];
}

/** How far a link reaches from the base domain, so its far copies are still drawn. */
function reach() {
  const c = state.group.center;
  let r = 0;
  for (const g of state.linkGeom) {
    r = Math.max(r, Math.hypot(g.box[0] - c[0], g.box[1] - c[1]), Math.hypot(g.box[2] - c[0], g.box[3] - c[1]),
      Math.hypot(g.box[0] - c[0], g.box[3] - c[1]), Math.hypot(g.box[2] - c[0], g.box[1] - c[1]));
  }
  return Math.min(r, 4 * state.group.scale);
}

const domMatrix = (m) => new DOMMatrix([m[0], m[2], m[1], m[3], m[4], m[5]]);

/** Paths for everything that depends only on the design and on which copies are in view. */
function buildCache() {
  const group = state.group;
  const need = viewRect(reach() + 0.05 * group.scale);
  const c = state.cache;
  if (c && c.version === state.version && need[0] >= c.rect[0] && need[1] >= c.rect[1] &&
      need[2] <= c.rect[2] && need[3] <= c.rect[3] &&
      (c.rect[2] - c.rect[0]) * (c.rect[3] - c.rect[1]) < 9 * (need[2] - need[0]) * (need[3] - need[1])) return c;

  const pad = 0.3 * Math.max(need[2] - need[0], need[3] - need[1]);
  const rect = [need[0] - pad, need[1] - pad, need[2] + pad, need[3] + pad];
  const centre = toWorld([state.size.w / 2, state.size.h / 2]);
  const start = locate(group, centre);
  const keep = (m) => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const v of group.fd) {
      const p = apply(m, v);
      x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]);
    }
    return x1 >= rect[0] && x0 <= rect[2] && y1 >= rect[1] && y0 <= rect[3];
  };
  const LIMIT = 5000;
  const copies = elementsWhere(group, keep, start, LIMIT);
  for (const el of copies) { el.inv = inv(el.m); el.dom = domMatrix(el.m); }

  const cache = { version: state.version, rect, copies, truncated: copies.length >= LIMIT, fills: [], curves: null, outlines: null, mirrors: null };

  // Tiles, one path per colour.
  const paint = state.paint;
  if (paint && state.analysis) {
    const pieces = state.analysis.pieces;
    const piecePaths = pieces.map((piece) => {
      const path = new Path2D();
      for (const ring of piece.rings) {
        ring.forEach((p, i) => (i ? path.lineTo(p[0], p[1]) : path.moveTo(p[0], p[1])));
        path.closePath();
      }
      return path;
    });
    const lookup = new Map();
    const keyOf = paint.classes.option.keyOf;
    for (const el of copies) {
      const coset = keyOf(el);
      for (let pi = 0; pi < pieces.length; pi++) {
        const k = pi + '|' + coset;
        let colour = lookup.get(k);
        if (colour === undefined) { colour = paint.colours[paint.classes.nodeOf(pi, el)]; lookup.set(k, colour); }
        (cache.fills[colour] || (cache.fills[colour] = new Path2D())).addPath(piecePaths[pi], el.dom);
      }
    }
  }

  // Curves.
  const base = new Path2D();
  for (const g of state.linkGeom) {
    const b = g.bez;
    base.moveTo(b[0][0], b[0][1]);
    if (g.curved) base.bezierCurveTo(b[1][0], b[1][1], b[2][0], b[2][1], b[3][0], b[3][1]);
    else base.lineTo(b[3][0], b[3][1]);
  }
  cache.curves = new Path2D();
  for (const el of copies) cache.curves.addPath(base, el.dom);

  // Domain outlines; mirror sides apart.
  cache.outlines = new Path2D();
  cache.mirrors = new Path2D();
  for (const el of copies) {
    for (let i = 0; i < group.n; i++) {
      const a = apply(el.m, group.fd[i]), b = apply(el.m, group.fd[(i + 1) % group.n]);
      const path = group.kind[i] === 'mirror' ? cache.mirrors : cache.outlines;
      path.moveTo(a[0], a[1]); path.lineTo(b[0], b[1]);
    }
  }
  state.cache = cache;
  return cache;
}

function worldTransform(target = ctx, scale = state.size.dpr) {
  const { ox, oy, zoom } = state.view;
  target.setTransform(scale * zoom, 0, 0, -scale * zoom, scale * ox, scale * oy);
}

function render(clean = false) {
  if (!state.group) return;
  const { w, h, dpr } = state.size;
  const { zoom } = state.view;
  const doc = state.doc, group = state.group;
  const cache = buildCache();
  const palette = doc.palette;

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = palette[0];
  ctx.fillRect(0, 0, w, h);

  worldTransform();
  cache.fills.forEach((path, colour) => {
    if (!path) return;
    ctx.fillStyle = palette[colour % palette.length];
    ctx.fill(path, 'nonzero');
  });

  if (doc.stroke.width > 0) {
    ctx.lineWidth = doc.stroke.width / zoom;
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.strokeStyle = doc.stroke.colour;
    ctx.stroke(cache.curves);
  }
  if (clean) return;

  if (state.show.domains) {
    ctx.lineCap = 'butt';
    ctx.lineWidth = 1 / zoom;
    ctx.strokeStyle = 'rgba(40, 40, 40, 0.28)';
    ctx.setLineDash([4 / zoom, 4 / zoom]);
    ctx.stroke(cache.outlines);
    ctx.setLineDash([]);
    ctx.strokeStyle = 'rgba(38, 110, 214, 0.75)';
    ctx.lineWidth = 1.25 / zoom;
    ctx.stroke(cache.mirrors);
    // the base domain, where the points live
    ctx.beginPath();
    group.fd.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
    ctx.closePath();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
    ctx.lineWidth = 4.5 / zoom;
    ctx.stroke();
    ctx.strokeStyle = '#111';
    ctx.lineWidth = 1.75 / zoom;
    ctx.stroke();
  }

  // Hovered and selected links, in the copy they were picked in.
  const outlineLink = (item, colour, width) => {
    const g = state.linkGeom[doc.links.findIndex((l) => l.id === item.id)];
    if (!g) return;
    const m = item.el.m;
    const b = g.bez.map((p) => apply(m, p));
    ctx.beginPath();
    ctx.moveTo(b[0][0], b[0][1]);
    ctx.bezierCurveTo(b[1][0], b[1][1], b[2][0], b[2][1], b[3][0], b[3][1]);
    ctx.strokeStyle = colour; ctx.lineWidth = width / zoom; ctx.lineCap = 'round';
    ctx.stroke();
    return b;
  };
  if (state.hover && state.hover.type === 'link' && !(state.sel && state.sel.type === 'link' && state.sel.id === state.hover.id)) {
    outlineLink(state.hover, 'rgba(209, 70, 47, 0.55)', Math.max(4, doc.stroke.width + 2.5));
  }
  let selBez = null;
  if (state.sel && state.sel.type === 'link') selBez = outlineLink(state.sel, ACCENT, Math.max(3, doc.stroke.width + 1.5));

  // Screen-space overlays.
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  if (state.show.marks && zoom > 60) drawMarks(cache);

  state.hitPoints = [];
  if (state.show.points || state.tool === 'draw') {
    const fill = new Path2D(), baseFill = new Path2D();
    const idKey = matKey([1, 0, 0, 1, 0, 0]);
    for (const el of cache.copies) {
      const isBase = matKey(el.m) === idKey;
      for (const pt of doc.points) {
        const s = toScreen(apply(el.m, pt.p));
        if (s[0] < -12 || s[1] < -12 || s[0] > w + 12 || s[1] > h + 12) continue;
        state.hitPoints.push({ id: pt.id, el, sx: s[0], sy: s[1] });
        const path = isBase ? baseFill : fill;
        const r = isBase ? 4.2 : 2.6;
        path.moveTo(s[0] + r, s[1]);
        path.arc(s[0], s[1], r, 0, Math.PI * 2);
      }
    }
    ctx.fillStyle = 'rgba(255,255,255,0.9)'; ctx.strokeStyle = 'rgba(20,20,20,0.75)'; ctx.lineWidth = 1;
    ctx.fill(fill); ctx.stroke(fill);
    ctx.fillStyle = '#111'; ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5;
    ctx.fill(baseFill); ctx.stroke(baseFill);
  }

  const ring = (p, r, colour, width = 2) => {
    ctx.beginPath(); ctx.arc(p[0], p[1], r, 0, Math.PI * 2);
    ctx.strokeStyle = colour; ctx.lineWidth = width; ctx.stroke();
  };
  const instancePos = (item) => {
    const pt = pointById(doc, item.id);
    return pt ? toScreen(apply(item.el.m, pt.p)) : null;
  };

  if (selBez && isCurved(linkById(doc, state.sel.id))) {
    const s = selBez.map(toScreen);
    ctx.strokeStyle = ACCENT; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(s[0][0], s[0][1]); ctx.lineTo(s[1][0], s[1][1]);
    ctx.moveTo(s[3][0], s[3][1]); ctx.lineTo(s[2][0], s[2][1]); ctx.stroke();
    for (const k of [1, 2]) {
      ctx.fillStyle = '#fff'; ctx.strokeStyle = ACCENT; ctx.lineWidth = 1.5;
      const hs = REACH.handleSize;
      ctx.beginPath(); ctx.rect(s[k][0] - hs, s[k][1] - hs, 2 * hs, 2 * hs); ctx.fill(); ctx.stroke();
    }
  }
  if (state.hover && state.hover.type === 'point') { const p = instancePos(state.hover); if (p) ring(p, 8, 'rgba(209, 70, 47, 0.6)'); }
  if (state.sel && state.sel.type === 'point') { const p = instancePos(state.sel); if (p) ring(p, 8, ACCENT, 2.5); }
  if (state.pending) {
    const p = instancePos(state.pending);
    if (p) {
      ring(p, 8, ACCENT, 2.5);
      if (state.cursor && state.tool === 'draw') {
        const target = state.hover && state.hover.type === 'point' ? instancePos(state.hover) : state.cursor;
        ctx.setLineDash([6, 5]);
        ctx.strokeStyle = ACCENT; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(p[0], p[1]); ctx.lineTo(target[0], target[1]); ctx.stroke();
        ctx.setLineDash([]);
      }
    }
  }
  updateHint(cache);
}

function drawMarks(cache) {
  const { w, h } = state.size;
  const seen = new Set();
  ctx.lineWidth = 1.25;
  for (const el of cache.copies) {
    for (const mark of state.marks) {
      const p = apply(el.m, mark.p);
      const s = toScreen(p);
      if (s[0] < -10 || s[1] < -10 || s[0] > w + 10 || s[1] > h + 10) continue;
      const k = Math.round(s[0] * 2) + ',' + Math.round(s[1] * 2);
      if (seen.has(k)) continue;
      seen.add(k);
      // orientation of the mark follows the copy, so that it turns with the pattern
      const turn = Math.atan2(-el.m[2], el.m[0]);
      const n = mark.order, r = n === 2 ? 5 : 5.5;
      ctx.beginPath();
      if (n === 2) {
        ctx.ellipse(s[0], s[1], 5.5, 2.6, turn, 0, Math.PI * 2);
      } else {
        for (let k2 = 0; k2 < n; k2++) {
          const a = turn + (k2 * 2 * Math.PI) / n + Math.PI / 2;
          const x = s[0] + r * Math.cos(a), y = s[1] - r * Math.sin(a);
          if (k2) ctx.lineTo(x, y); else ctx.moveTo(x, y);
        }
        ctx.closePath();
      }
      ctx.fillStyle = 'rgba(255, 255, 255, 0.92)'; ctx.strokeStyle = 'rgba(20, 20, 20, 0.85)';
      ctx.fill(); ctx.stroke();
    }
  }
}

function updateHint(cache) {
  let text;
  if (state.error) text = 'Could not work out the tiles for this arrangement: ' + state.error;
  else if (cache.truncated) text = 'Zoom in to see the whole view filled.';
  else if (state.tool === 'draw') {
    text = state.pending
      ? 'Click another point, a curve, or empty space to link to it. Click the ringed point again, or press Esc, to stop.'
      : 'Click to place a point (it snaps to sides, corners and rotation centres); click a point to start a link, or drag from one point to another.';
  } else if (state.sel && state.sel.type === 'link') {
    text = 'Drag the link to bend it, or its square handles. Double-click to straighten. Delete removes it.';
  } else if (state.sel && state.sel.type === 'point') {
    text = 'Drag to move. Delete removes the point and its links.';
  } else text = 'Click a point or link to select it; drag points to move them, links to bend them. Drag empty space to pan.';
  if (TOUCH) {
    text = text.replace(/\bClick\b/g, 'Tap').replace(/\bclick\b/g, 'tap').replace('Double-tap to straighten. Delete removes it.', '')
      .replace(', or press Esc,', '').replace('Delete removes the point and its links.', '');
  }
  if ($('hint').textContent !== text) $('hint').textContent = text;
}

// ---------------------------------------------------------------- picking

function pick(s, { handles = true, points = true, links = true } = {}) {
  const doc = state.doc;
  if (handles && state.sel && state.sel.type === 'link') {
    const link = linkById(doc, state.sel.id);
    if (link && isCurved(link)) {
      const b = linkBezier(doc, state.group, link).map((p) => toScreen(apply(state.sel.el.m, p)));
      for (const which of [1, 2]) {
        if (Math.hypot(b[which][0] - s[0], b[which][1] - s[1]) <= REACH.handle) return { type: 'handle', which, id: link.id, el: state.sel.el };
      }
    }
  }
  if (points) {
    let best = null, bestD = REACH.point;
    for (const hp of state.hitPoints) {
      const d = Math.hypot(hp.sx - s[0], hp.sy - s[1]);
      if (d < bestD) { bestD = d; best = hp; }
    }
    if (best) return { type: 'point', id: best.id, el: best.el };
  }
  if (links && state.cache) {
    const world = toWorld(s);
    const tol = REACH.link / state.view.zoom;
    let best = null, bestD = tol;
    for (const el of state.cache.copies) {
      const p = apply(el.inv, world);
      for (const g of state.linkGeom) {
        if (p[0] < g.box[0] - tol || p[1] < g.box[1] - tol || p[0] > g.box[2] + tol || p[1] > g.box[3] + tol) continue;
        const n = g.pts.length - 1;
        for (let i = 0; i < n; i++) {
          const c = closestOnSegment(p, g.pts[i], g.pts[i + 1]);
          if (c.d < bestD) { bestD = c.d; best = { type: 'link', id: g.link.id, el, t: (i + c.t) / n }; }
        }
      }
    }
    if (best) return best;
  }
  return null;
}

// ---------------------------------------------------------------- pointer

const pointers = new Map();

function eventPos(e) {
  const r = canvas.getBoundingClientRect();
  return [e.clientX - r.left, e.clientY - r.top];
}

canvas.addEventListener('contextmenu', (e) => e.preventDefault());

canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId);
  const s = eventPos(e);
  pointers.set(e.pointerId, s);
  state.cursor = s;
  if (pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    cancelGesture();
    state.gesture = { type: 'pinch', d: Math.hypot(a[0] - b[0], a[1] - b[1]), mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], moved: true };
    return;
  }
  if (pointers.size > 2) return;

  if (e.button === 1 || e.button === 2 || state.space) {
    state.gesture = { type: 'pan', start: s, last: s, moved: true };
    return;
  }
  const hit = pick(s, { handles: state.tool === 'edit' });
  if (state.tool === 'edit') {
    if (hit && hit.type === 'handle') {
      state.gesture = { type: 'handle', which: hit.which, id: hit.id, el: hit.el, start: s, moved: false };
    } else if (hit && hit.type === 'point') {
      state.sel = { type: 'point', id: hit.id, el: hit.el };
      state.gesture = { type: 'movePoint', id: hit.id, el: hit.el, start: s, moved: false };
    } else if (hit && hit.type === 'link') {
      state.sel = { type: 'link', id: hit.id, el: hit.el };
      state.gesture = { type: 'bend', id: hit.id, el: hit.el, t: hit.t, start: s, moved: false };
    } else {
      state.gesture = { type: 'pan', start: s, last: s, moved: false, hit: null };
    }
    renderInspector();
  } else if (hit && hit.type === 'point') {
    state.gesture = { type: 'linkdrag', from: { id: hit.id, el: hit.el }, start: s, moved: false, hit };
  } else {
    state.gesture = { type: 'pan', start: s, last: s, moved: false, hit };
  }
  requestRender();
});

canvas.addEventListener('pointermove', (e) => {
  const s = eventPos(e);
  if (pointers.has(e.pointerId)) pointers.set(e.pointerId, s);
  state.cursor = s;
  const g = state.gesture;
  if (!g) {
    const hit = pick(s, { handles: state.tool === 'edit' });
    state.hover = hit && hit.type !== 'handle' ? hit : null;
    canvas.style.cursor = hit ? 'pointer' : (state.tool === 'draw' ? 'crosshair' : 'default');
    requestRender();
    return;
  }
  if (g.type === 'pinch') {
    if (pointers.size < 2) return;
    const [a, b] = [...pointers.values()];
    const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
    const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    zoomAbout(g.mid, d / g.d);
    state.view.ox += mid[0] - g.mid[0];
    state.view.oy += mid[1] - g.mid[1];
    g.d = d; g.mid = mid;
    requestRender();
    return;
  }
  if (!g.moved) {
    if (Math.hypot(s[0] - g.start[0], s[1] - g.start[1]) < 4) return;
    g.moved = true;
    if (g.type === 'pan') g.last = g.start;
  }
  const group = state.group, doc = state.doc;
  const world = toWorld(s);
  switch (g.type) {
    case 'pan':
      state.view.ox += s[0] - g.last[0];
      state.view.oy += s[1] - g.last[1];
      g.last = s;
      canvas.style.cursor = 'grabbing';
      break;
    case 'movePoint':
      beginChange();
      g.el = movePoint(doc, group, g.id, g.el, world, snapTol());
      state.sel = { type: 'point', id: g.id, el: g.el };
      recompute(true);
      break;
    case 'bend':
      beginChange();
      bendLink(doc, group, linkById(doc, g.id), g.t, apply(inv(g.el.m), world));
      recompute(true);
      break;
    case 'handle':
      beginChange();
      setHandle(doc, group, linkById(doc, g.id), g.which, apply(inv(g.el.m), world));
      recompute(true);
      break;
    case 'linkdrag': {
      state.pending = g.from;
      const hit = pick(s, { handles: false });
      state.hover = hit;
      break;
    }
  }
  requestRender();
});

function finishPointer(e) {
  const s = eventPos(e);
  pointers.delete(e.pointerId);
  const g = state.gesture;
  if (!g) return;
  if (g.type === 'pinch') { if (pointers.size < 2) state.gesture = null; return; }
  state.gesture = null;
  canvas.style.cursor = state.tool === 'draw' ? 'crosshair' : 'default';
  const world = toWorld(s);

  if (g.type === 'pan') {
    if (!g.moved) {
      if (state.tool === 'edit') { state.sel = null; renderInspector(); }
      else drawClick(g.hit, world);
    }
  } else if (g.type === 'linkdrag') {
    if (g.moved) {
      const hit = pick(s, { handles: false });
      const target = resolveTarget(hit, world);
      if (target && !sameInstance(target, g.from)) {
        beginChange();
        addLink(state.doc, state.group, g.from.id, g.from.el.word, target.id, target.el.word);
      }
      state.pending = null;
      finishEdit();
    } else {
      drawClick(g.hit, world);
    }
  } else if (g.moved) {
    finishEdit();
  }
  requestRender();
}
canvas.addEventListener('pointerup', finishPointer);
canvas.addEventListener('pointercancel', finishPointer);
canvas.addEventListener('pointerleave', () => { if (!state.gesture) { state.hover = null; state.cursor = null; requestRender(); } });

function cancelGesture() {
  const g = state.gesture;
  state.gesture = null;
  if (g && state.changing) finishEdit();
}

/** After a change to the design: recompute fully, save, refresh the panels. */
function finishEdit() {
  if (state.sel) {
    const exists = state.sel.type === 'point' ? pointById(state.doc, state.sel.id) : linkById(state.doc, state.sel.id);
    if (!exists) state.sel = null;
  }
  if (state.pending && !pointById(state.doc, state.pending.id)) state.pending = null;
  recompute();
  endChange();
  renderInspector();
}

/** Turn whatever was clicked into a point instance, making a point if need be. */
function resolveTarget(hit, world) {
  const doc = state.doc, group = state.group;
  if (hit && hit.type === 'point') return { id: hit.id, el: hit.el };
  if (hit && hit.type === 'link') {
    beginChange();
    const t = Math.max(0.02, Math.min(0.98, hit.t));
    const r = splitLink(doc, group, hit.id, t);
    return { id: r.id, el: elementFromWord(group, [...hit.el.word, ...r.word]) };
  }
  beginChange();
  const r = addPointAt(doc, group, world, snapTol());
  return { id: r.id, el: r.el };
}

function drawClick(hit, world) {
  const target = resolveTarget(hit, world);
  if (state.pending) {
    if (sameInstance(state.pending, target)) state.pending = null;
    else {
      beginChange();
      addLink(state.doc, state.group, state.pending.id, state.pending.el.word, target.id, target.el.word);
      state.pending = target;
    }
  } else state.pending = target;
  if (state.changing) finishEdit(); else renderInspector();
}

canvas.addEventListener('dblclick', (e) => {
  if (state.tool !== 'edit') return;
  const hit = pick(eventPos(e), { handles: false, points: false });
  if (!hit) return;
  const link = linkById(state.doc, hit.id);
  beginChange();
  if (isCurved(link)) straighten(link); else makeCurved(state.doc, state.group, link);
  state.sel = { type: 'link', id: hit.id, el: hit.el };
  finishEdit();
});

function zoomAbout(s, factor) {
  const v = state.view;
  const z = Math.max(8, Math.min(20000, v.zoom * factor));
  const k = z / v.zoom;
  v.ox = s[0] - (s[0] - v.ox) * k;
  v.oy = s[1] - (s[1] - v.oy) * k;
  v.zoom = z;
}

canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  const s = eventPos(e);
  const mouseWheel = e.deltaMode !== 0 || (e.deltaX === 0 && Math.abs(e.deltaY) >= 40 && Number.isInteger(e.deltaY));
  if (e.ctrlKey || e.metaKey || mouseWheel) {
    zoomAbout(s, Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0018) * (e.deltaMode ? 20 : 1)));
  } else {
    state.view.ox -= e.deltaX;
    state.view.oy -= e.deltaY;
  }
  requestRender();
}, { passive: false });

// ---------------------------------------------------------------- keys

function deleteSelection() {
  if (!state.sel) return;
  beginChange();
  if (state.sel.type === 'point') removePoint(state.doc, state.sel.id);
  else removeLink(state.doc, state.sel.id);
  state.sel = null;
  finishEdit();
}

function toggleCurve() {
  if (!state.sel || state.sel.type !== 'link') return;
  const link = linkById(state.doc, state.sel.id);
  beginChange();
  if (isCurved(link)) straighten(link); else makeCurved(state.doc, state.group, link);
  finishEdit();
}

function setTool(tool) {
  state.tool = tool;
  state.pending = null;
  if (tool === 'draw') state.sel = null;
  for (const b of document.querySelectorAll('#tools [data-tool]')) b.classList.toggle('on', b.dataset.tool === tool);
  canvas.style.cursor = tool === 'draw' ? 'crosshair' : 'default';
  renderInspector();
  requestRender();
}

window.addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement && e.target.type !== 'range' && e.target.type !== 'checkbox') return;
  if (e.target instanceof HTMLSelectElement) return;
  const mod = e.metaKey || e.ctrlKey;
  if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
  if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); return; }
  if (mod) return;
  switch (e.key) {
    case ' ': state.space = true; e.preventDefault(); break;
    case 'Escape': state.pending = null; state.sel = null; renderInspector(); requestRender(); break;
    case 'Delete': case 'Backspace': e.preventDefault(); deleteSelection(); break;
    case 'd': case 'D': setTool('draw'); break;
    case 'v': case 'V': case 'e': case 'E': setTool('edit'); break;
    case 'c': case 'C': toggleCurve(); break;
    case '0': fitView(); break;
  }
});
window.addEventListener('keyup', (e) => { if (e.key === ' ') state.space = false; });

// ---------------------------------------------------------------- panels

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') node.className = v;
    else if (k === 'style') node.style.cssText = v;
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else if (v !== null && v !== undefined && v !== false) node.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children) if (c !== null && c !== undefined) node.append(c);
  return node;
}

function status(row, two) {
  if (two) {
    if (row.two.clash < 1e-9) return { text: 'proper', cls: 'good' };
    const pct = Math.max(1, Math.round(100 * row.clashShare));
    return { text: `${pct}% of edges clash`, cls: pct > 25 ? 'bad' : 'warn' };
  }
  if (row.needed === Infinity) return { text: 'one colour meets itself', cls: 'bad' };
  return { text: `${row.needed} colour${row.needed === 1 ? '' : 's'}`, cls: row.needed <= 2 ? 'good' : '' };
}

function chips(n) {
  const wrap = el('span', { class: 'chips' });
  const palette = state.doc.palette;
  for (let i = 0; i < Math.min(n, 3); i++) wrap.append(el('span', { class: 'chip', style: `background:${palette[i % palette.length]}` }));
  return wrap;
}

function renderOptions() {
  const box = $('options');
  box.textContent = '';
  if (!state.rows) return;
  const doc = state.doc;
  const two = !!doc.colouring.two;
  for (const b of document.querySelectorAll('#mode button')) b.classList.toggle('on', (b.dataset.two === '1') === two);

  const choose = (id) => () => {
    beginChange();
    doc.colouring.option = id;
    recompute();
    endChange();
  };
  const rowButton = (row, { auto = false } = {}) => {
    const o = row.option;
    if (row.pending) {
      return el('button', { class: 'opt', onclick: choose(o.id), title: 'Click to work this one out' },
        chips(0), el('span', { class: 'name' }, o.label), el('span', { class: 'status' }, 'not worked out'),
        el('span', { class: 'detail' }, `${o.detail} · many colour classes; click to try it`));
    }
    const st = status(row, two);
    const on = auto ? doc.colouring.option === 'auto' : doc.colouring.option === o.id;
    const count = two ? 2 : (row.needed === Infinity ? row.proper.count : row.needed);
    const name = el('span', { class: 'name' }, auto ? 'Automatic' : o.label);
    if (!auto && o.flags !== null && o.kind === 'counterchange') name.append(el('small', {}, `flags ${o.flags}`));
    let detail = auto ? `the option that needs fewest colours: ${o.label}` : o.detail;
    if (!auto && o.kind === 'counterchange' && !row.valid) {
      detail += row.fixedTypes === 1 ? ' · 1 kind of tile is its own swap' : ` · ${row.fixedTypes} kinds of tile are their own swap`;
    }
    return el('button', { class: 'opt' + (on ? ' on' : '') + (auto ? ' auto' : ''), onclick: choose(auto ? 'auto' : o.id), title: detail },
      chips(count), name, el('span', { class: 'status ' + st.cls }, st.text), el('span', { class: 'detail' }, detail));
  };

  box.append(rowButton(state.best, { auto: true }));
  const sections = [
    ['Counterchange', 'counterchange'],
    ['No colour symmetry', 'none'],
    ['Three-colour symmetry', 'three'],
    ['By translation', 'translations'],
  ];
  const rank = (r) => (r.pending ? 1e9 : (two ? r.two.clash * 1000 : (r.needed === Infinity ? 99 : r.needed) * 1000) + (r.valid ? 0 : 500)) + r.option.order;
  for (const [title, kind] of sections) {
    const rows = state.rows.filter((r) => r.option.kind === kind).sort((a, b) => rank(a) - rank(b));
    if (!rows.length) continue;
    box.append(el('h3', {}, title));
    for (const row of rows) box.append(rowButton(row));
  }
}

function renderTiles() {
  const box = $('tiles');
  box.textContent = '';
  const a = state.analysis, paint = state.paint;
  if (!a || !paint) return;
  const n = a.types.length;
  const palette = state.doc.palette;
  box.append(el('div', {}, el('b', {}, String(n)), ` kind${n === 1 ? '' : 's'} of tile, `,
    el('b', {}, String(paint.classes.nodes.length)), ` colour class${paint.classes.nodes.length === 1 ? '' : 'es'}`));
  const list = el('ul');
  a.types.forEach((type, i) => {
    const used = [...new Set(paint.classes.nodes.map((node, k) => (node.type === i ? paint.colours[k] : -1)).filter((c) => c >= 0))];
    const li = el('li');
    used.slice(0, 4).forEach((c, k) => li.append(el('span', { class: 'sw' + (k ? ' half' : ''), style: `background:${palette[c % palette.length]}` })));
    const sym = { none: 'no symmetry', mirror: 'mirror symmetry', unbounded: 'unbounded' }[type.symmetry] || `${type.symmetry} symmetry`;
    li.append(el('span', {}, sym));
    list.append(li);
  });
  box.append(list);
}

function renderPalette() {
  const box = $('palette');
  const doc = state.doc;
  const used = state.paint ? state.paint.count : 2;
  box.textContent = '';
  doc.palette.forEach((colour, i) => {
    box.append(el('input', {
      type: 'color', value: colour, class: i < used ? '' : 'unused', title: `Colour ${i + 1}`,
      oninput: (e) => { doc.palette[i] = e.target.value; state.version++; requestRender(); },
      onchange: () => { save(); renderOptions(); renderTiles(); },
    }));
  });
  $('strokeColour').value = doc.stroke.colour;
  $('strokeWidth').value = doc.stroke.width;
}

function renderInspector() {
  const box = $('inspector');
  box.textContent = '';
  const sel = state.sel;
  if (!sel && state.pending && state.tool === 'draw') {
    box.hidden = false;
    box.append(
      el('span', { class: 'what' }, 'Linking from the ringed point'),
      el('button', { onclick: () => { state.pending = null; renderInspector(); requestRender(); } }, 'Done'),
    );
    return;
  }
  if (!sel) { box.hidden = true; return; }
  box.hidden = false;
  const doc = state.doc, group = state.group;
  if (sel.type === 'link') {
    const link = linkById(doc, sel.id);
    if (!link) { box.hidden = true; return; }
    const crossings = link.word.length;
    box.append(
      el('span', { class: 'what' }, `Link${crossings ? ` across ${crossings} side${crossings === 1 ? '' : 's'}` : ' inside the domain'}`),
      el('button', { onclick: toggleCurve, title: 'C' }, isCurved(link) ? 'Straighten' : 'Make curved'),
      el('button', { onclick: deleteSelection }, 'Delete'),
    );
  } else {
    const pt = pointById(doc, sel.id);
    if (!pt) { box.hidden = true; return; }
    const sides = sidesAt(group, pt.p);
    let where = 'inside the domain';
    if (sides.length > 1) where = 'at a corner';
    else if (sides.length === 1) where = `on a ${group.kind[sides[0]] === 'halfturn' ? 'half-turn' : group.kind[sides[0]]} side`;
    const links = doc.links.filter((l) => l.a === pt.id || l.b === pt.id).length;
    box.append(
      el('span', { class: 'what' }, `Point ${where}, ${links} link${links === 1 ? '' : 's'}`),
      el('button', { onclick: deleteSelection }, 'Delete'),
    );
  }
}

function updateButtons() {
  $('undo').disabled = !state.undo.length;
  $('redo').disabled = !state.redo.length;
}

function syncControls() {
  const doc = state.doc;
  $('symmetry').value = doc.symmetry;
  const free = freeParameters(doc.symmetry);
  $('angleField').hidden = !free.angle;
  $('aspectField').hidden = !free.aspect;
  $('angleField').style.display = free.angle ? '' : 'none';
  $('aspectField').style.display = free.aspect ? '' : 'none';
  $('angle').value = doc.lattice.angle;
  $('aspect').value = doc.lattice.aspect;
  $('angleOut').textContent = `${Math.round(doc.lattice.angle)}°`;
  $('aspectOut').textContent = Number(doc.lattice.aspect).toFixed(2);
  updateButtons();
  renderInspector();
}

// ---------------------------------------------------------------- files

function download(name, type, data) {
  const url = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type }));
  const a = el('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/** The design, plus the matching LayerGroups spec when the colouring is one of its flags. */
function fileText() {
  const doc = state.doc;
  const option = state.paint ? state.paint.classes.option : null;
  const extra = {
    layerGroups: {
      symmetry: doc.symmetry, e1: [1, 0, 0], angle: doc.lattice.angle, aspect: doc.lattice.aspect,
      flipFlags: 0, dflipFlags: option && option.flags !== null && option.flags !== undefined ? option.flags : 0,
    },
    colouringUsed: option ? option.label : null,
  };
  return serialise(doc, extra);
}

function buildSVG() {
  const { w, h } = state.size;
  const cache = buildCache();
  const doc = state.doc, paint = state.paint;
  const f = (x) => (Math.round(x * 100) / 100).toString();
  const parts = [`<svg xmlns="http://www.w3.org/2000/svg" width="${f(w)}" height="${f(h)}" viewBox="0 0 ${f(w)} ${f(h)}">`,
    `<rect width="100%" height="100%" fill="${doc.palette[0]}"/>`];
  const inView = (pts) => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of pts) { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); }
    return x1 >= 0 && y1 >= 0 && x0 <= w && y0 <= h;
  };
  if (paint) {
    const d = [];
    const pieces = state.analysis.pieces;
    for (const copy of cache.copies) {
      pieces.forEach((piece, pi) => {
        const rings = piece.rings.map((ring) => ring.map((p) => toScreen(apply(copy.m, p))));
        if (!inView(rings[0])) return;
        const colour = paint.colours[paint.classes.nodeOf(pi, copy)];
        (d[colour] || (d[colour] = [])).push(rings.map((ring) => 'M' + ring.map((p) => f(p[0]) + ' ' + f(p[1])).join('L') + 'Z').join(''));
      });
    }
    d.forEach((list, colour) => {
      if (list) parts.push(`<path fill="${doc.palette[colour % doc.palette.length]}" fill-rule="nonzero" d="${list.join('')}"/>`);
    });
  }
  if (doc.stroke.width > 0) {
    const d = [];
    for (const copy of cache.copies) {
      for (const g of state.linkGeom) {
        const b = g.bez.map((p) => toScreen(apply(copy.m, p)));
        if (!inView(b)) continue;
        const pt = (p) => f(p[0]) + ' ' + f(p[1]);
        d.push(g.curved ? `M${pt(b[0])}C${pt(b[1])} ${pt(b[2])} ${pt(b[3])}` : `M${pt(b[0])}L${pt(b[3])}`);
      }
    }
    parts.push(`<path fill="none" stroke="${doc.stroke.colour}" stroke-width="${doc.stroke.width}" stroke-linecap="round" stroke-linejoin="round" d="${d.join('')}"/>`);
  }
  parts.push('</svg>');
  return parts.join('\n');
}

function exportSVG() {
  download(`${state.doc.symmetry}-tiling.svg`, 'image/svg+xml', buildSVG());
}

function exportPNG() {
  render(true);
  canvas.toBlob((blob) => {
    if (blob) download(`${state.doc.symmetry}-tiling.png`, 'image/png', blob);
    requestRender();
  });
}

// ---------------------------------------------------------------- wiring

function init() {
  for (const s of SYMMETRIES) $('symmetry').append(el('option', { value: s }, s));
  EXAMPLES.forEach((ex, i) => $('examples').append(el('option', { value: String(i) }, ex.name)));

  let doc = null;
  try {
    const saved = localStorage.getItem(STORE);
    if (saved) doc = parse(saved);
  } catch { doc = null; }
  if (!doc) doc = parse(EXAMPLES[0].design);

  for (const b of document.querySelectorAll('#tools [data-tool]')) b.addEventListener('click', () => setTool(b.dataset.tool));
  $('fit').addEventListener('click', fitView);
  const toggle = (button, cls) => $(button).addEventListener('click', () => {
    const on = document.body.classList.toggle(cls);
    $(button).setAttribute('aria-expanded', String(on));
  });
  toggle('menu', 'menu-open');
  toggle('sheet', 'sheet-open');
  // Safari's own pinch would zoom the whole page.
  for (const type of ['gesturestart', 'gesturechange']) document.addEventListener(type, (e) => e.preventDefault());
  $('undo').addEventListener('click', undo);
  $('redo').addEventListener('click', redo);

  $('symmetry').addEventListener('change', (e) => {
    const next = e.target.value;
    if (next === state.doc.symmetry) return;
    beginChange();
    state.shelf[state.doc.symmetry] = serialise(state.doc);
    const shelved = state.shelf[next];
    const fresh = shelved ? parse(shelved) : newDoc(next);
    if (!shelved) { fresh.palette = state.doc.palette.slice(); fresh.stroke = { ...state.doc.stroke }; }
    setDoc(fresh, { fit: true });
    endChange();
    e.target.blur();
  });

  const lattice = (key, id) => {
    $(id).addEventListener('input', (e) => {
      beginChange();
      setLattice(state.doc, { [key]: Number(e.target.value) });
      state.sel = null; state.pending = null;
      recompute(true);
      syncControls();
    });
    $(id).addEventListener('change', () => { recompute(); endChange(); });
  };
  lattice('angle', 'angle');
  lattice('aspect', 'aspect');

  for (const [id, key] of [['showDomains', 'domains'], ['showMarks', 'marks'], ['showPoints', 'points']]) {
    $(id).addEventListener('change', (e) => { state.show[key] = e.target.checked; requestRender(); });
  }

  for (const b of document.querySelectorAll('#mode button')) {
    b.addEventListener('click', () => {
      beginChange();
      state.doc.colouring.two = b.dataset.two === '1';
      recompute();
      endChange();
    });
  }

  $('strokeColour').addEventListener('input', (e) => { state.doc.stroke.colour = e.target.value; requestRender(); });
  $('strokeColour').addEventListener('change', save);
  $('strokeWidth').addEventListener('input', (e) => { state.doc.stroke.width = Number(e.target.value); requestRender(); });
  $('strokeWidth').addEventListener('change', save);

  $('examples').addEventListener('change', (e) => {
    const ex = EXAMPLES[Number(e.target.value)];
    e.target.value = '';
    e.target.blur();
    if (!ex) return;
    beginChange();
    setDoc(parse(ex.design), { fit: true });
    endChange();
  });
  $('clear').addEventListener('click', () => {
    if (!state.doc.points.length) return;
    beginChange();
    state.doc.points = []; state.doc.links = [];
    state.sel = null; state.pending = null;
    finishEdit();
  });
  $('save').addEventListener('click', () => download(`${state.doc.symmetry}-tiling.json`, 'application/json', fileText()));
  $('open').addEventListener('click', () => $('file').click());
  $('file').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try {
      const doc2 = parse(await file.text());
      beginChange();
      setDoc(doc2, { fit: true });
      endChange();
    } catch (err) {
      state.error = 'that file is not a tile_toy design';
      requestRender();
      console.warn(err);
    }
  });
  $('svg').addEventListener('click', exportSVG);
  $('png').addEventListener('click', exportPNG);

  new ResizeObserver(resize).observe(canvas);
  state.doc = doc;
  recompute();
  syncControls();
  setTool('draw');
  resize();
}

// For tests and for poking at the app from the console.
window.tileToy = { state, recompute, fitView, setTool, toScreen, toWorld, pick, setDoc, parse, serialise, buildSVG, fileText };

init();
