# Architecture and search

## Ownership

| Location | Responsibility |
| --- | --- |
| `physical-packing/explorer/engine.js`, `physical.js` | Positions, proper rotations, compatibility, physical layouts and settled transitions |
| `tools/build.mjs` | Bind the original sources and the slot and move tables as an ES module, copy browser sources and include attribution |
| `web/core/moves.mjs` | Directed turn IDs, frame conversions, composition and group membership comparisons |
| `web/core/keyboard.mjs`, `web/ui/keyboard.mjs` | Physical and projected keymaps, layer transforms, grip previews, shortcut focus and release |
| `web/core/criteria.mjs` | Recognize pieces, count categories, define presets, check ranges and test mirror symmetry |
| `web/core/bag-feasibility.mjs` | Necessary conditions for one bag or validated shape intervals |
| `web/core/demo.mjs`, `web/demo.worker.mjs`, `web/ui/demo.mjs` | Neighbor search, verified stages and Explorer playback |
| `web/core/physical-controls.mjs`, `web/core/physical-demo.mjs` | Shared fin rules and physical routes for Demo |
| `web/core/generate.mjs`, `web/search.worker.mjs` | Seeded, bounded exact cover and progress reports |
| `web/core/solve.mjs` | Construct and verify position paths |
| `web/core/workspace.mjs` | Mode registry, history, checkpoints, saved-state validation and import |
| `web/view/` | Geometry, independent camera matrices, projection, hit testing and Canvas drawing |
| `web/ui/` | Picker, inspector, settings schema, controls and solver playback |
| `web/app.mjs` | Mode routing, controls, persistence, generation and animation lifecycle |

The browser build is dependency-free. `dist/` is replaceable. Run `npm run build` before importing from `dist/` in tests. The generated geometry file combines the supplied engine, 16 slot layouts and the reference transitions. The first launch runs short, bounded physical searches for a compatible starting pair. Each call to `generate` draws a fresh 32-bit seed with Web Crypto unless the engine caller provides a seed for deterministic tests. Each worker job, including B, draws independently. The app ignores legacy seed counters.

On reload, the active mode uses the worker to generate a fresh puzzle with its saved criteria. A failed startup search falls back to the physical generator. Explicit searches keep the current position on failure. `startSession` saves the previous positions in the 50-entry navigation history and keys a full in-memory checkpoint by that history entry. Loading it restores both boards, including their undo stacks and locks. Manual imports and mode switches skip startup generation.

## Adding another mode

Register the mode in `modes` and give each independent board a named appearance profile. Its `initial` function returns the starting positions. Its `turn` function takes a board state and a legal action and returns the new state. The shell supports single-board modes and paired workspaces with a reference board. Put additional rules in their own module alongside the shared position engine. Keep game-specific UI and actions in a mode controller. Use the solver controller as an example of owning playback separately from rendering.

- Set a short title for compact navigation and a unique route key. Each workspace owns its cameras, selection, filters, working states and checkpoints.
- Initialize any additional game state in `fresh`. Validate it in `restore`. Add a migration if existing saves need new fields. Keep input state and in-progress animations out of persisted data.
- Use `apply` with an original-frame turn ID or a physical action string. Convert displayed plane IDs with `turnFromDisplay`. Commit each complete action through the history owner. Extend history records when game actions also affect a queue, score or other game data.
- Add appearance defaults and a unique ID offset in `web/ui/startup-defaults.mjs`. Keep existing numeric IDs stable. The schema drives both the settings form and restore validation. Profile IDs use offsets 1000, 2000 and 3000. Piece color offsets begin at 100, and cell colors at 200.
- Provide a test for leaving and returning during play, saving and restoring, undo, invalid input and compact layout. Keep game generation independent of any exhaustive packing data.

## What is generated

The 80 nonzero points in {−1,0,1}⁴ use X as the fastest-changing coordinate. A unit with k nonzero coordinates belongs to class kC. There are 16 corners, 32 three-coordinate units, 24 two-coordinate units and 8 centers. The engine grows connected sets of four by lattice adjacency. Only the resulting 4,336 placements and their membership in the physical layouts need indexing.

A 4D shape is classified by its adjacency degrees and the number of axes spanned. A square has four edges. A central degree of three distinguishes the planar T and spatial branch. Paths form J/L, S/Z or a spatial screw. A straight run of four is impossible on one three-position axis. A straight physical row can bend in 4D. Free rotations through the fourth dimension allow mirrored three-dimensional shapes to coincide. Accordingly, the filters combine J/L, S/Z and the two screws. All shape counts describe the 4D grouping.

### Bag feasibility

The picker, worker and Demo call `checkCriteria` before constructing search rows. `evaluateBag` accepts counts of O, T, L, S, B and D with missing keys treated as zero. An explicit I cannot fit on a three-position axis. An invalid input, a mathematical rejection and a search that ran out of attempts or nodes have separate outcomes. The two mathematical tests hold even in unrestricted 4D.

1. T and Branch have a checkerboard imbalance of ±2. The board needs 40 positions of each color, so T + Branch must be even.
2. All 24 corners and cell centers must be covered. Each O and S/Z covers one. The others cover at most two. A T and a Branch can reach two only with opposite checkerboard majorities. Balancing the two colors costs at least `abs(T − B) / 2` of those positions. The upper bound is `40 − O − S − abs(T − B) / 2`.

Stars and bars gives 53,130 possible bags. A range request considers at most eleven even values of T + B. With that sum fixed, choose T nearest half the sum and minimize O + S subject to the remaining four ranges. Those choices give the best possible coverage. Only failure of every such completion proves the shape ranges impossible. Geometry, composition, family and locks can still rule out passing bags.

### Search

For **Physical fit**, an attempt searches one settled layout in a proper frame, requiring all 20 sets to fit together. For **All 4D connections**, all connected placements are candidates. The worker chooses the free position with the fewest remaining candidates, randomizes ties and row order, prioritizes deficits and backtracks. It checks each selected maximum, prunes unreachable minima and validates completed family assignments. A requested symmetric search constructs reflection orbits across a random coordinate plane. This samples a subset of all self-symmetric possibilities. A distinct-mirror result is checked against all 192 improper symmetries, ignoring piece names.

A family request records the multiplicities of each inventory and its exact center set. Position locks reserve chosen rows. Shape locks reserve counts within an inventory for specific physical IDs. The final assignment preserves the locks, corrects parity when equivalent free sets can exchange roles, and returns to the original coordinate frame. A repeat up to rotation and relabeling is rejected. The search budget and 64-attempt cap bound retries. Cancellation terminates the worker. Failure to find a result within this budget is inconclusive. Results are not uniformly distributed.

## How A to B works

The supplied engine compares inventories and centers under the 192 proper rotations and checks parity. Within a fixed center frame, legal permutations have even 4C parity and equal 3C and 2C parity. A directed cell turn changes both latter signs. Centers stay fixed even if two belong to the same group.

1. Align B by a proper rotation. Match equivalent groups only when the player allows it. Map same-class units within each group, leaving shared positions fixed where possible. Find allowed exchanges to balance parity.
2. Use a short path when available, including the inverse of a known scramble. Otherwise apply a single quarter-turn if required to make all residual permutations even.
3. For each movable class, verify a short generating word whose only effect is a three-cycle. Rename the word under proper rotations and conjugate it by single legal turns to reach all oriented triples. This table describes single triples, independent of the number of complete packings.
4. Factor the residual permutations into three-cycles and cancel adjacent inverse turns. Replay the result from A and require a match with B before exposing the path. The final display aligns the frame and physical layout with B. Regripping costs no turns.

The exported path includes A, B, the ID matching policy, the matching whole rotation and the list of original-frame IDs and names. IDs are zero-based. Each even index is a positive turn in the engine's insertion order. Its odd neighbor is the inverse.

## Explorer Demo

The worker searches from the current groups, reserving up to half the node budget for exact placement and same-shape preferences on up to two intact anchors each. The rest is available to unrestricted same-family search. All requests keep the active target filters and use fresh seeds. The generator rejects repeats under rotation or relabeling.

`planStages` chooses one labeled assignment, aligns centers and balances parity up front. Each three-cycle settles a destination on the focused piece and uses only unsettled helpers. Reduction is local to a stage. Replaying the reduced turns verifies all cumulative footprints and the final labeled target. The worker chooses the target and produces this plan using the search filters alone.

Playback depends on the displayed model at Demo start. At or above 50% projection, Demo plays the original turn IDs and aligns the displayed frame and layout at completion. Below 50%, [physical-demo.mjs](../web/core/physical-demo.mjs) translates the same plan into individual 3to4++ controls. [physical-controls.mjs](../web/core/physical-controls.mjs) shares the keyboard's fin preparation rules. Every primitive requires an available table transition and the correct fin layout. For example, an Up gyro requires upward fins aligned with the outer slice.

The physical planner caches legal regrips over 16 layouts × 192 proper rotations. It matches each physical twist's original-frame permutation to a quarter turn or a pair of identical turns within one stage. A backwards pass minimizes the number of actions for the fixed sequence, including regrips to reach the requested final frame and layout. The worker replays every action, checks each ordered unit at each checkpoint and verifies the final pose. Playback checks each action again, records it for undo and changes only the packing name at completion. A failed route stops Demo. The tables represent settled positions and control availability. They do not model continuous mechanical collisions.

Each run owns a temporary camera and focus, a worker, a timer and a generation ID. Pause during planning terminates the worker and Resume restarts the search. Pause during playback preserves the cursor. A manual turn, replacement or navigation invalidates pending work. History protects the starting entry during a tour and checkpoints completed targets. Only the positions and committed undo records persist across reloads.

## Appearance

The renderer uses the current 4D shape to classify every copy of a unit. A null shape means the owner is loose. A split in the folded layout or the absence of a common signed cell does not change a connected piece’s style. Whole and loose opacity use profile IDs 11 and 12. Enabling 27 initializes `looseStyle` from the current model and outline controls, with independent solid assignments and a local ID offset of 300. Disabling it preserves the copy. Mesh generation runs per style, followed by one shared depth order for shading, picking and outlines.

Demo reads the Explorer style and adds optional emphasis (118) to the active piece. Each spin step reads the current canvas dimensions, preserving the longer screen axis and rotating the shorter one into depth. The fit calculation reserves room for this sweep. Keep in view (119) makes Explorer’s stage sticky when the controls stack below the puzzle.

Add the profile offset to these local setting IDs. Models use 18–22 and 24–26, with slots 70–89 for the solid assignments. Outlines use 40–46, merging 47–50 and the palette generator 60–63. Saved settings from older versions retain valid custom colors and acquire defaults for new fields. The per-piece keep flags live alongside the 20 custom swatches.

- `web/ui/oklab.mjs` converts sRGB swatches to OKLab. The wheel varies polar hue and reduces chroma at the sRGB boundary. The contrast search uses several farthest-point starts, single-color replacements and local refinement, all scored on the final eight-bit swatches. Locked pairs stay in the reported distance but are constant during optimization. This is a heuristic with no global optimality guarantee.
- `web/view/angular.mjs` adapts Stack It Up's Tengen geometry. It combines beveled rectangular runs, clips exterior surfaces to each unit for picking and caches normalized meshes. A signed cell or a different motion transform starts a separate group. The physical gap and merge settings control physical joins.
- `web/view/gameboy.mjs` adapts Stack It Up's eight-by-eight height patterns. The counters for S/Z, J/L and left/right screws (F/D) run once per current 4D grouping in piece ID order. Reclassifying a changed packing can change assignments. Camera motion and repeated projected copies cannot advance the counters. No pattern feeds back into the solver, shape locks or generator.
- `web/view/outlines.mjs` draws visible silhouettes using the same depth order and surface polygons as hit testing. It rasterizes ownership into a reusable mask, then traces boundaries with per-category pens. Whole pieces, sets, different sets and different projected cells have independent merge rules. Separate canvases such as the +W tray and solver boards never share masks.
- `web/view/surfaces.mjs` partitions a lattice by piece, signed cell and rigid motion. Blocks retain the exposed parts of unequal contacting faces. Tengen meshes share the same component rules. `composite.mjs` shades translucent units on a reusable canvas, clips sibling coverage to its frontmost owner and applies opacity once. Picking and explicit outlines retain per-unit polygons.
- `web/view/solids.mjs` defines stable model IDs and the 20 defaults. It reflects vertices in three mirrors, retains even reflections for the snub forms and builds the Catalan duals from supporting planes. A shared icosphere supplies wire geometry. Filled spheres use a sampled projected rim. The editor, previews, tray and both main renderers resolve the model by owner ID.

## Rendering limits

The physical and projected views share one position model. The renderer interpolates sticker vertices between representations. The transition is a visualization. Legal moves are separate permutations. At nonzero visual XW, YW or ZW angles the near-cell culling rule may hide a different group of stickers. The +W tray remains fixed to the signed +W cell. Canvas uses depth sorting, so transparent or intersecting objects can have ordering artifacts. Use Isolate, Explode or the layer maps to inspect hidden units.
