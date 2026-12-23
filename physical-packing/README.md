# Packing Studio 4D

Open **PackingStudio4D.html** locally. The entire interactive app is in
that file, with no network, server or installation requirement.

## Follow one unit between views

1. The demo opens on piece 02. Press **Unfold** or **3⁴ projection**.
   Watch A, B, C and D separate into sticker copies. The letters and
   piece ownership stay fixed. Pause and drag the slider, or press
   **Physical** to play in reverse. H toggles endpoints with page focus.
   Animation duration is adjustable. The Animate checkbox and the browser's
   reduced motion setting disable automatic transitions. Scrubbing still works.
2. Choose **Cell colors**, **Solid** and uncheck **Merge** to approximate
   the conventional seven-cell view. The selected piece retains its own
   color. Piece colors instead show the packing in every cell. X-ray
   keeps the selected piece visible through the others. Isolate shows only
   its stickers. The small reconstruction shows each of its units once.
3. **Show +W** adds an interactive view of the otherwise culled outer cell
   at the projection endpoint. Its center is the only unit with no other
   sticker. A gyro can also bring the outer cell into the main projection.
4. In **Turn** mode swipe a noncentral sticker to turn its incident cell.
   The closest projected tangent chooses the turn. For precise control, use
   **Projected cell turns**. Each of eight signed cells offers six directed
   quarter-turns. XY+ sends (X,Y) to (−Y,X) in the displayed frame.
   The older abstract turns use the original frame. Tap any sticker to
   select its whole piece and set the cell controls. Orbit, zoom, spacing,
   opacity, merging, undo, redo and reset are shared across both views.
5. The **Physical cell turns**, rolls, gyros and magnetic controls remain
   available. Moving fins or transferring the outer slice only changes
   the physical display. Look in the physical view to see these changes.
   Dashed links, split counts and the regrip route refer to the physical
   layout throughout. In the projection, a link is drawn on a shared
   visible cell when one exists. Loose still means disconnected in 4D.

## Geometry and scope

The projection follows the visual arrangement of
[Hyperspeedcube](https://hypercubing.xyz/hyperspeedcube/).
The reversible separation is inspired by
[Melinda's physical 2⁴ animation](https://assets.hypercubing.xyz/img/phys/melinda_2x2x2x2_anim1.gif).
This is an independent renderer for the 3⁴ packing model.

A nonzero coordinate gives one sticker on the corresponding signed cell.
The 80 units carry 216 stickers. Seven cells contribute 189 to the primary
projection and +W supplies 27 to the optional tray. Each sticker is a
three-dimensional block in a hyperplane. Its vertices project to XYZ with
scale 10/(10−W), followed by a camera orbit. The transition interpolates
these vertices from physical positions. It is a visualization, not a legal
turn sequence. Projected turns rotate the affected coordinates in a 4D
plane. The tray shows the settled cell during a turn.

Cell colors identify current locations. The model tracks position and
piece membership only. It does not simulate individually oriented facelets.
Drawing uses depth-sorted polygons and transparency, so overlapping units
may occasionally draw out of order. Isolate and orbit help separate them.
Save JSON preserves the transition fraction along with the packing and
selection. Camera angles, colors and undo history are session-only.


## First experiment

The example starts on piece 02, a YW square displayed as two dominoes.
A–C and B–D are its hidden bonds. Drag the model, then press **Next regrip**.
One Gyro Down brings all four units together. Undo to see the split again.
The overall packing still has no fully intact view. **Swap with pin** loads a
different packing from the same family that can be displayed intact.

## Controls

- Generate defaults to **Physical fit**. Choose **All 4D connections** to
  include packings that may have no intact display. Use Pin current and
  Generate in pinned family to compare endpoints.
- Drag in Orbit mode to spin the camera. Scroll or pinch to zoom. Tap a unit
  to select its group and its physical cell. The score table and ‹ › controls
  can also select buried pieces. Drag the reconstruction independently.
- In Turn mode, swipe an off-axis unit. The selected cell takes priority
  where possible, then the natural cell and projected swipe direction.
  Right-drag or drag empty space to orbit. Use the cell menu and direction
  buttons for unambiguous turns. The direction labels follow 3to4++ enums.
- Left and Right support the six directed quarter-turns. Inner and Outer
  support YZ and ZY. Up, Down, Front and Back each support a half-turn.
  Gyro, Roll and magnetic controls change the representation. The arrows
  move the protrusions, Flip fins changes their arrangement, and Move outer
  transfers the outer slice to the opposite end.
- Next regrip searches by breadth first traversal for the shortest route
  to any intact view of the selected group. Each button costs one. The
  search uses only representation changes. It never changes the packing.
  A disconnected 4D group requires turns. Best fit instead minimizes the
  overall number of split groups and jumps to that view.
- Solid uses depth ordering. X-ray draws the selected group over a
  translucent scaffold. Isolate hides the other groups. The opacity slider
  affects X-ray. Merging removes shared faces when spacing is zero.
  A–D markers and dashed links are overlays visible through the model.
  All links shows hidden 4D bonds for all groups. The inset drops constant
  axes, preserving every adjacency and distance of a connected group. It
  disappears when the group is disconnected in 4D.
- Keyboard shortcuts with the page focused are T for mode, Z/Y for undo
  and redo, brackets for selection and left/right arrows for the fins.
- Reset puzzle restores the generated or opened position. Recenter resets
  the cameras and zoom. Save JSON records the groups, pin, current frame,
  scaffold and selection. History, camera and display preferences are
  session-only. Save before generating or swapping if you need the history's
  current endpoint.

## Implementation and checks

The 3D model uses a projected orthographic canvas with grouped unit surfaces.
The 32 named operations and 504 legal transitions come from the bundled
3to4++ C++ logic, reduced to cubie positions. Sticker twists, original
keyboard bindings, exact animation paths and hardware collisions are outside
this model. The app uses packing colors and its own interaction scheme.
The abstract 4D controls are also available and use the original coordinate
frame. Direct layout and rotation menus are view shortcuts outside move
history.

Run the following at the package root with Node 20+, Python 3.10+ and g++
for the reference checks. The generated reference table is included, so a
compiler is unnecessary for normal use.

```
python scripts/audit_reference.py
python explorer/reference.py
python explorer/build.py
node explorer/test.js
node explorer/physical-test.js
node explorer/smoke.js
```

The physical test checks all permitted transitions and inverses, a mixed
1,000-move sequence, reachability of all 3,072 views and routes for every
individual placement from the example frame. The smoke test uses a DOM
and canvas double. It exercises interaction logic without a browser.


## Start with the example pair

The pin is Physical #1. The current result is Family #1 generated from it.
Both contain 20 connected groups with identical per-ID scores and centers.
Swap with pin to compare them. The pin has eight intact views. The other
has none. Its best view cuts pieces 02, 03, 07 and 19. Other views can cut
different pieces. Select **02** and switch between 4D layers and physical
layers. In rotation 0 on op_m0_front the four coordinates are

| Unit | XYZW | Physical xyz | Stickers |
|---|---|---|---|
| A | 0 −1 1 0 | 3 −1 2 | 2 |
| B | 0 0 1 0 | 3 0 2 | 1 |
| C | 0 −1 1 1 | 7 −1 1 | 3 |
| D | 0 0 1 1 | 7 0 1 | 2 |

AB and CD survive. AC and BD run along W and disappear in this view.
A hidden bond need not disconnect a piece if another path survives. The
split counter measures disconnected groups, counting each group once.

## Explore

1. Choose physical fit or all 4D connections. Generate uses the displayed
   seed then increments it. Pin a result and generate in its family. A
   family result may change shape. The piece IDs follow the matched groups.
2. Best fit checks every display independently. Change the rotation or
   scaffold to inspect a worse view. Selecting a piece shows all its bonds.
3. Try turns. A loose group is allowed in transit. Save JSON preserves
   current groups and the pin, including loose states. Open JSON also reads
   a single original Rust record with configuration and piece masks. For
   a large JSONL stream extract one line first. IDs follow array order.
4. Match piece IDs affects comparison. Family generation always preserves
   IDs. Use unlabeled comparison if imported group ordering is arbitrary.

Optional Node 20+ commands, from the package directory (PowerShell 7+ for
UTF-8 redirection, or pipe through Set-Content -Encoding utf8 on Windows PowerShell 5).

```
node explorer/generate.js 1 physical > pin.json
node explorer/generate.js 1 4d pin.json > split.json
node explorer/test.js
node explorer/smoke.js
node explorer/survey.js 1000
python scripts/check_group.py
python explorer/build.py
```

Only check_group.py needs SymPy. Build uses Python 3.10+ and regenerates
the standalone page. The smoke test uses a DOM double without rendering.
Both example JSON files are included under examples. Internal group indices
and split arrays start at 0. The UI displays group numbers starting at 1.

## Geometry and scoring

Enumerate the 80 nonzero points in {−1,0,1}⁴, X fastest then Y, Z and W.
A kC position has k nonzero coordinates. An edge changes one coordinate
by one step. Growing connected subsets to size four gives 4,336 distinct
placements in fixed coordinates and 14 score vectors. The allowed objects
are connected groups. A physical straight I necessarily bends in these 4D
coordinates because every axis has length three. No rigid 4D shape or
wooden handedness is imposed across moves.

The coordinate map follows resetPuzzle and initCell in upstream/puzzle.cpp.
Left and right have X = −1 and +1. Local horizontal u maps to W = −u
on the left and W = u on the right. Inner and outer have X = 0 and W = −1
and +1. The remaining eight positions have X = W = 0. Y points up and
Z toward front. The 16 slot maps come from examples/catalog/manifest.json.
Every physical adjacency is a 4D adjacency, checked in test.js. All 4,336
single placements have an intact view. With 20 groups the same view must
work for all of them. The 3,072 frame/layout combinations include duplicates.
This is a geometric fit test under free reorientation. It does not simulate
insertion, magnetic collisions or a path through intermediate hardware poses.

## Exact position families

Choose one of eight signed outer cells, then a coordinate plane among the
three remaining axes. This gives 24 basic positive quarter-turns, plus their
inverses. Powers and products generate the other rotations of each cell.
A middle slice rotation is a whole rotation compensated on the two outer
cells. Whole rotations are free here. There are 4! × 2³ = 192 proper signed
axis permutations. Reflections are excluded.

A quarter-turn has two 4-cycles on 4C, three on 3C and one on 2C.
It fixes all eight 1C positions. Its sign vector in 4C,3C,2C order is
even, odd, odd. Thus only EEE and EOO occur in a fixed center frame.
The independently generated permutation group in scripts/check_group.py
has order 16! × 32! × 24! / 4. This equals the size of the entire subgroup
allowed by those two parity equations, proving sufficiency on positions.
For background see [MC4D parity discussion](https://superliminal.com/cube/pages/562.html)
and [Grant's physical model](https://hypercubing.xyz/puzzles/physical/3x3x3x3/).

To compare, rotate the target as a whole until scores and actual center
sets agree for every corresponding group. Opposite centers must remain
opposite. Assign same-class units in sorted order, then test possible sign
changes. Two units of the same class within one group can swap assignments.
In unlabeled mode two groups with identical scores and centers can exchange
all their assignments, toggling each class parity by that class count mod 2.
These exchanges generate all matching choices. This tests existence without
finding a move sequence. Sticker directions and marked cubie identities
within a group are ignored. Bandaging or requiring connectivity after each
turn would require a different reachability test.

There is a simplification for complete connected packings. Among 32 3C
units in 20 groups, at least one group has two, so 3C parity can always
be adjusted. Only 4C parity can still obstruct fixed IDs. If a group has two
4C units it can also be adjusted. Otherwise 16 groups each have one 4C.
At least eight of those contain no center, and their only possible scores
are 1300, 1210 and 1120. Two share a score. In unlabeled mode they can
exchange roles to correct 4C parity. Thus for unlabeled connected packings
the remaining test is matching scores and center assignments up to one
proper rotation. The engine keeps the general parity test for loose states.

## Sampling limits

Randomized exact cover chooses a most-constrained free position, randomizes
ties and candidate order, and stops at the first solution or 12,000 nodes.
Family generation restricts rows by remaining score and center multiplicities
and checks the final assignment. Physical family attempts screen up to 128
random frames for individually viable center groups before searching one.
A failed attempt proves nothing about impossibility. Repeats and rotated
duplicates are possible. No library of complete solutions is retained.

For unrestricted 4D seeds 1–1000 the minimum numbers of split groups were
1 (2 samples), 2 (43), 3 (321), 4 (578), 5 (56). See explorer/survey.txt.
Seed 52 witnesses a minimum of five. This is a lower bound on the worst
case, not a proven maximum or an estimate of uniform probabilities.
