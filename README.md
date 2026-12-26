# tile_toy

A browser tool for designing tilings of the plane by hand, in any of the 17 wallpaper
groups. You put points in the fundamental domain and link them with curves; the app
works out the tiles the curves cut the plane into and colours them.

It is a companion to PatternTrove and the LayerGroups package. Those generate random
patterns from curves that start and end on the domain's boundary. Here the curves join
points, inside the domain or on its boundary, and are drawn rather than generated.

**Try it: https://nikputnam.github.io/tile_toy/**

To run it locally:

```sh
npm start        # http://localhost:8090/
npm run start:lan   # the same, and reachable from other devices on the network
npm test         # node --test
```

No build step and no dependencies: plain ES modules. `npm start` runs `serve.mjs`, a
static server that stops the browser caching modules while you edit them. Any static
server will do for just using the app.

## Using it

The screen shows copies of the fundamental domain tiling the plane. The copy outlined in
black is the base domain; every point lives there, and every other copy shows its image.
Mirror sides are blue. Small marks show rotation centres (oval 2, triangle 3, square 4,
hexagon 6).

**Draw** (D)

- Click empty space to place a point. It snaps to sides, corners and half-turn centres.
- Click a point, then another, to link them. The two can be in different copies. Keep
  clicking to carry on from the last point; click it again or press Esc to stop.
- Or drag from one point to another.
- Click a curve to put a point on it (this is how to make a T-junction).

**Edit** (V)

- Drag a point to move it. Carried past a side, it moves into the next copy.
- Drag a link to bend it, which makes it a Bezier; drag its two square handles.
  Double-click a link, or press C, to switch between straight and curved.
- Delete removes the selection.

Drag empty space to pan; scroll or pinch to zoom; 0 fits the view. Undo is Cmd/Ctrl+Z.
The design is kept in the browser between visits. Save writes a JSON file, Open reads
one, SVG and PNG export the view.

### On a phone or tablet

Below 900 px wide the tools move to a bar along the bottom, and its Colours button
opens the tiles and colouring panel under the canvas (beside it when the phone is on
its side). The ☰ button unfolds the lattice sliders, the display checkboxes and the
file buttons. One finger draws or edits, two pan and zoom. A Done button ends a chain
of links, since there is no Esc. `npm run start:lan` serves the app to a phone on the
same network; Add to Home Screen in Safari runs it full screen.

### A link across a side

A link is one curve in the plane. Where it crosses a side of the domain it is cut, and
each piece is carried back into the base domain by the element of the copy it lies in:

- across a **mirror** side the next copy is the reflection, so the folded curve bounces
  off the side, and in the plane the curve and its mirror image cross on the mirror;
- across a **half-turn** side it re-enters through the same side, opposite the side's
  midpoint;
- across any other side (translation, rotation, glide) it re-enters through the partner
  side.

A straight link between two points on the same mirror lies along it; the mirror line is
then an edge of the tiling.

### Colouring

The panel lists colourings and updates as the tiling changes. Each is a colour symmetry:
a subgroup of the wallpaper group whose elements keep every colour, while the rest
permute the colours.

- **Counterchange.** Half the symmetries swap two colours. There is one for each
  homomorphism from the group to Z2. They are named as LayerGroups names them
  (`pmm/cmm`: group / colour-preserving subgroup) with the `dflipFlags` value that
  selects them there.
- **No colour symmetry.** Each kind of tile has one colour.
- **Three-colour symmetry.** Homomorphisms to Z3, where the group has any.
- **By translation.** Tiles share a colour only when a translation by m cells takes one
  to the other. These exist so that a proper colouring can always be found.

*Enough colours* gives each option as many colours as it takes for neighbours to
differ. "One colour meets itself" means two tiles the symmetry forces to match are
neighbours, so no number of colours helps. *Two colours* uses two regardless and
reports how much of the edge length separates tiles of the same colour.

*Automatic* picks the option that needs fewest colours.

A counterchange can map a tile to itself while swapping its colour (the tile straddles a
colour-swapping mirror, say). Such a tile gets a single colour and the option says so.

## How it works

| File | What it does |
| --- | --- |
| `src/geom.js` | Affine maps, points, cubic Beziers. |
| `src/groups.js` | The 17 groups: domain, the neighbour across each side, elements as words. |
| `src/doc.js` | The design (points, links) and the edits on it; files. |
| `src/fold.js` | Cuts a curve at the sides it crosses and carries the pieces into the domain. |
| `src/arrangement.js` | The planar arrangement of the folded pieces: vertices, edges, faces. |
| `src/tiles.js` | From faces in the domain to tiles of the plane: types, stabilisers, contacts. |
| `src/colour.js` | Colour symmetries, colour classes, and graph colouring. |
| `src/main.js` | Canvas, tools, panels. |
| `src/examples.js` | Starter designs. |

**The design.** A point is a position in the closed base domain. A link is
`{ a, b, word, h1, h2 }`: a cubic from point `a` in the base copy to point `b` in the
copy reached by crossing the sides listed in `word`. `h1` and `h2` are the control
handles relative to the two ends, or null for a straight line. The pattern is every
image of every link.

**Folding and the arrangement.** Each link is flattened to a polyline (one segment when
straight) and folded. The folded segments and the domain's sides are intersected; points
closer than 1e-7 of a cell are one vertex, so segments that overlap (a curve folded back
on itself, a link along a mirror) become shared edges. Every vertex on a side is copied
to the partner side, so glued sides are subdivided alike. Faces are traced with islands
placed in the face that contains them.

**Tiles.** A face of the arrangement is a *piece* of a tile. Across a side piece with no
curve on it the tile continues into the neighbouring copy. Following those gluings gives
the tile types (one per orbit of tiles), a group element for each piece placing it in
its type's reference tile, and the stabiliser of that tile (generated by the gluings
that close a loop). Across an edge with a curve on it two tiles touch.

**Colours.** For a colour symmetry K, the tiles in one K-orbit are a class. The classes
and which of them touch form a small graph. It is coloured exactly (DSATUR with a
budget) when it has at most 90 classes, greedily beyond that. For two colours the app
searches for the assignment with least same-colour edge length. When the tiling changes
the new colouring is matched to the previous one by sampling, so colours stay put on
screen while you drag.

## Relation to LayerGroups

`src/groups.js` is a port of `LayerGroup.init`: the same domains, the same side
numbering, the same neighbour transforms. `test/groups.test.js` checks it against
`test/fixtures/library_elements.json`, which is the output of
`swift run listsym --elements` (copied from `LayerGroups/Wander/`). If the Swift
domains change, regenerate that file and the test will show what moved.

The counterchange options are computed from the group's presentation rather than from
flip bits. `LIBRARY` in `src/colour.js` (from `LayerGroups/Wander/library_states.json`)
maps each to its `dflipFlags` and state name; `test/colour.test.js` checks that every
library flag is found and that the kernel is recognised as the type the library names.
cmm has four counterchanges the flags cannot express (those where the half-turn swaps
colours); they are listed without a flags value.

A saved file carries a `layerGroups` entry: the `LGSpec` for the design's group and
lattice, with `dflipFlags` set when the colouring in use is one of the library's.
Exporting the curves themselves as an LGSpec pattern is not done.

## Limits

- Curves are tested as polylines (tolerance 2e-4 of a cell), so two curves that only
  just touch may or may not count as crossing.
- A tile is called unbounded when its reference tile has more than 3000 pieces. For
  such tiles the test for "the same tile on both sides of this edge" only sees that far.
- Words are shortened but not canonical; two links can be the same curve under
  different names. Nothing merges them, and nothing is harmed.
- No per-tile painting: colours are chosen per class by the colouring, and you choose
  the palette.
- The colour symmetries offered all have an abelian quotient or are translation
  subgroups. Other perfect colourings (a three-colouring of hexagons that keeps the full
  p6m symmetry, for example) are reached only through "by translation".
