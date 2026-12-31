# Architecture and search

## Ownership

| Location | Responsibility |
| --- | --- |
| `physical-packing/explorer/engine.js`, `physical.js` | Positions, proper rotations, compatibility, physical layouts and settled transitions |
| `tools/build.mjs` | Bind the original sources and the slot and move tables as an ES module, copy browser sources and include attribution |
| `web/core/moves.mjs` | Directed turn IDs, frame conversions, composition and group membership comparisons |
| `web/core/keyboard.mjs`, `web/ui/keyboard.mjs` | Physical and projected keymaps, layer transforms, grip previews, shortcut focus and release |
| `web/input/`, `web/ui/smartcube-page.mjs` | Smartcube pairing, link verification, calibration and an independent input monitor |
| `web/core/criteria.mjs` | Recognize pieces, count categories, define presets, check ranges and test mirror symmetry |
| `web/core/bag-feasibility.mjs` | Necessary conditions for one bag or validated shape intervals |
| `web/core/demo.mjs`, `web/demo.worker.mjs`, `web/ui/demo.mjs` | Neighbor search, verified stages and Explorer playback |
| `web/core/physical-controls.mjs`, `web/core/physical-demo.mjs` | Shared fin rules and physical routes for Demo |
| `web/core/painter.mjs`, `web/view/painter-scene.mjs` | Sparse drafts, ownership, class masks, per-slot targets and embedded palettes |
| `web/ui/painter.mjs`, `web/ui/paint-tools.mjs`, `web/ui/painter-settings.mjs` | Painter controls, editing history, palette, appearance profiles, layer map and files |
| `web/core/game/catalog.mjs` | Stack It Up queue identities, indices of four-position placements, inventories and dispersed starts |
| `web/core/game/turns.mjs` | Active and released unit permutations, relative middle turns and game input conversion |
| `web/core/game/state.mjs`, `spawn.mjs`, `commands.mjs` | Shuffled bags, sparse field, forced placements, command history, resolution events and choices |
| `web/core/game/rules.mjs`, `resolve.mjs`, `groups.mjs` | Rule defaults and validation, layer masks, simultaneous clears, components and gravity |
| `web/core/game/release.mjs`, `rebuild.mjs`, `centers.mjs` | Fragment selection, shared 1C frames and exact reconstruction |
| `web/core/random.mjs` | Seeded draws shared by game deals and packing searches |
| `web/view/game-map.mjs`, `web/ui/game.mjs`, `web/ui/game-setup.mjs` | Layer map, piece previews, game controls and draft rules |
| `web/core/generate.mjs`, `web/search.worker.mjs` | Seeded, bounded exact cover and progress reports |
| `web/core/solve.mjs` | Construct and verify position paths |
| `web/core/workspace.mjs` | Mode registry, history, checkpoints, saved-state validation and import |
| `web/view/` | Geometry, independent camera matrices, projection, hit testing and Canvas drawing |
| `web/ui/` | Picker, inspector, settings schema, controls and solver playback |
| `web/app.mjs` | Mode routing, controls, persistence, generation and animation lifecycle |

The browser build requires no installed packages. An optional, locally bundled Bluetooth adapter ships with its licenses. `dist/` is replaceable. Run `npm run build` before importing from `dist/` in tests. The generated geometry file combines the supplied engine, 16 slot layouts and the reference transitions. The first visit to a packing mode runs short, bounded physical searches for a compatible starting pair when there is no workspace to restore. Each call to `generate` draws a fresh 32-bit seed with Web Crypto unless the engine caller provides a seed for deterministic tests. Each worker job, including B, draws independently. The app ignores legacy seed counters.

On reload, the first packing mode opened uses the worker to generate a fresh puzzle with its saved criteria. A failed startup search falls back to the physical generator. Explicit searches keep the current position on failure. `startSession` saves the previous positions in the 50-entry navigation history and keys a full in-memory checkpoint by that history entry. Loading it restores both boards, including their undo stacks and locks. Manual imports and subsequent mode switches skip startup generation.

## Adding another mode

Register complete-packing modes in `packingModes` and give each independent board a named appearance profile. The `initial` function returns the starting positions. The `turn` function takes a board state and a legal action and returns the new state. The shell supports single-board modes and paired workspaces with a reference board. Register a sparse field in `modes` with its own controller and data model. Put additional rules in their own module alongside the shared position engine. Use the solver controller as an example of owning playback separately from rendering.

- Set a short title for compact navigation and a unique route key. Each workspace owns its cameras, selection, filters, working states and checkpoints.
- Initialize additional packing state in `fresh` and validate it in `restore`. Add a migration if existing saves need new fields. Keep input state and in-progress animations out of persisted data.
- Use `apply` with an original-frame turn ID or a physical action string. Convert displayed plane IDs with `turnFromDisplay`. Commit each complete action through the history owner. Extend history records when game actions also affect a queue, score or other game data.
- Add appearance defaults and a unique ID offset in `web/ui/startup-defaults.mjs`. Keep existing numeric IDs stable. The schema drives both the settings form and restore validation. Profile IDs use offsets 1000, 2000 and 3000. Piece color offsets begin at 100, and cell colors at 200.
- Provide a test for leaving and returning during play, saving and restoring, undo, invalid input and compact layout. Keep game generation independent of any exhaustive packing data.

## Packing Painter

The `#paint` controller stores twenty ordered groups of zero to four original-frame slots and a separate color per ID under `packing-studio-4d.paint.v1`. Each displayed slot carries its source through the cell projection and +W inset. Blank slots have distinct mesh owners. Class filters preserve camera framing and remove hidden slots from the mesh, outlines, hit lists and Layers targets. Releasing a filter key recomputes the target under a stationary pointer.

Painting the fourth slot advances to the next ID with room. The edit records both the draft and the brush selection. Painter saves the fractional Physical–4D position separately from undo history. The transition reuses the same scene until it lands. Cell turns require a settled endpoint.

The local draft also stores three appearance profiles. The renderer assigns four connected units to Completed (9000), other painted units to Incomplete (10000) and blank slots to Empty (11000). Shared camera and projection settings use the 12000 range. The shape palette follows the same mirror motifs as the models in packing views and the resolved piece letters in the game. Profile edits leave the draft's piece IDs, colors and undo history intact.

Turn uses the shared viewport, grip keyboard and physical preparation steps. The cursor targets the framed puzzle center, with separate coordinates for the +W inset. A class filter limits the turn surfaces to visible slots. `painterMotion` applies the move to all 80 source slots in their original draw order, so blank slots have continuous paths during a drag. The controller commits the sparse draft on release and records a turn and its preparations as one edit.

The `packing-studio-4d/paint-1` draft reader permits holes and rejects duplicate owners. Complete paintings go through the usual position validator and export as `fold-1` with optional `pieceColors`. The renderer can apply this palette without changing the user's saved appearance profiles.

## Stack It Up game core

The [playable game](STACK_IT_UP_PLAN.md#m2--playable-turn-loop) operates on a partial field. Opening `#game` defers `loadPackings`, including both startup generation and restoration of 20-set boards, until a packing workspace opens. The shell keeps the last packing selection in `data.mode`. Game has its own controller, file format and browser storage keys.

### Session and display

1. [`newGame(options)`](../web/core/game/commands.mjs) validates the geometry, unique nonempty ticket pool, priority and tie preference. The [setup dialog](../web/ui/game-setup.mjs) keeps edits separate until Start. A supplied unsigned 32-bit seed reproduces both bags and starts. Each command resumes the random stream from the saved integer.
2. [`refill`](../web/core/game/state.mjs) adds complete shuffled bags. [`deal`](../web/core/game/spawn.mjs) checks distinct fits before applying priority. A sole fit can force a lock only if all released groups can settle with it. Each lock resolves completely before the next ticket is checked. Every-turn gravity uses the full inventory. A stationary Stack permits a reduced inventory.
3. `gameCommand(session, command)` returns the new session, or the input session for an ignored action. Undo retains up to 100 snapshots. A lock scores 100, records the resolved identity and ticket origin, resets Hold, discards spares and ends that undo window unless For Science is enabled. Undo after a failed Hold can still reach the prior deal if nothing locked. Preview and confirmation require the current revision and footprint key. Undo in the chooser returns to the state before the triggering turn.
4. The [controller](../web/ui/game.mjs) derives choices and optional fit guides from that session. It passes the same displayed coordinates to the [layer map and queue](../web/view/game-map.mjs) and the [rendered views](../web/ui/game-views.mjs). Selecting a guide leaves the matcher unchanged. Only the reducer accepts turns and locks.

### Live edits, persistence and hints

- [Game rules](../web/ui/game-setup.mjs) mounts one page of a [rule draft](../web/ui/game-rule-draft.mjs) in the shared Settings browser. The draft owns its geometry, per-geometry bags, seed text and rule values. Navigation and search leave the committed game and random stream untouched. Changing scope or leaving a modified draft requires confirmation. Only Start stores the remembered bags. Restart uses the committed rules with a fresh seed.
- Apply and the For Science Set buttons check session revision, pending placement, turn activity and top-out before dispatch. A replacement checks the committed science permissions and the previous value of its slot. The reducer keeps geometry, bag, screw policy and virtual core fixed. Priority and every-turn gravity changes can require a new Active inventory. Hold, Build replacement and rule changes preserve the per-piece release latch. For Science enables editing Build, Hold and optionally the first preview.
- [Game files](../web/core/game/session.mjs) use `stack-it-up-4d/1` with explicit dimensions, rule version, capacity, state and pending preview key. The reader rebuilds rule defaults and validates the queue, ownership, positions, active inventory, counters, pose, top-out and chooser before replacement. File and text imports add an Undo snapshot including the previous chooser. Only the live tab keeps history.
- [Game storage](../web/ui/game-storage.mjs) saves the committed state before animation under `stack-it-up-4d.game`. Only a known good primary can replace `.game.previous`. A damaged primary can recover from that copy. Incompatible formats and concurrent writes pause autosave. `stack-it-up-4d.preferences` holds the appearance profiles, camera, compact HUD, map, fold position and per-geometry bags.
- The [hint worker](../web/hints.worker.mjs) evaluates the 120 virtual quarter turns in short batches. [Each simulation](../web/core/game/hints.mjs) starts with a private state and empty history, runs the actual turn command and reports its locks or changed placement choices. The controller maps sources and destinations into the displayed frame. Session identity, revision and job number guard the result. Leaving Game terminates the worker.

### Clear and release transactions

Each command returns an ordered `events` array alongside the authoritative state. A turn can produce a reconstruction, lock, clear, gravity steps, another clear, release and another deal. Only a new lock earns 100 points. Undo restores the random stream, gravity planes, group IDs and the per-piece release latch along with the board. Chooser changes and rejected commands consume no randomness.

- [Resolution](../web/core/game/resolve.mjs) checks all twelve layer masks against one Stack snapshot. Each hit earns 500 points. Removal uses the union of complete layers, including occupied shell centers. The last eligible layer sets the remembered gravity plane. On the standard board a middle layer has only 26 positions, so its two flags share a test and a control.
- The [game lattice](../web/core/game/lattice.mjs) adds index 80 for the optional Extrinsic origin. Layer turns and regrips fix this position. Gravity can move units through it. Full middle layers need 27 units and shells need 26. Connected four-sets containing the origin form a separate fallback pool. The map and inset show 0C while the shared Studio renderer and permutation tables keep their 80 original indices.
- Classic rules use a separate release pass. Whole-piece rebuilding, group draws, broken fragments and single units each consume positions before the next pass. A band must be entirely inside or outside a turn's selected layers, including stationary axis points. An early band lock defers clears and gravity until a normal placement. Turning Classic off keeps the moving units.
- Whole layers require a completely empty neighboring layer. Independent fragments follow [4D connected components](../web/core/game/groups.mjs) of one permanent placement. A missing or occupied destination rejects the whole step. Each cascade batch starts a new one-step allowance. Class counts are recomputed from the resulting coordinates.
- [Release](../web/core/game/release.mjs) selects surviving components after the cascade. Each released record carries its own `groupId`, permanent placement `id`, original draw, resolved reading and shape at release. A per-piece attempt, including a position miss, is latched to `pieces`. Hold and re-dealing after an overlap preserve the latch.
- [Reconstruction](../web/core/game/rebuild.mjs) reserves Stack and the selected footprint before admitting released units. Small groups keep their identities. Whole groups with compatible origins can exchange units through a disjoint exact cover. Existing valid readings win ties. The final write merges partial records by placement ID, clears the released list and adds the new four atomically.
- [Center assignments](../web/core/game/centers.mjs) check fixed occupancy and the class budget, then test all released 1C units under each of the 192 proper rotations. The fit guide checks the actual Active centers against these same frames. Rotated starts avoid released units and prefer open slots. A bounded alternative search and a one-turn witness check use the same move and settlement rules. Exhaustion offers manual placement once reconstruction succeeds. No search limit proves top-out.

### Game rendering

The [game layout](../web/game.css) fills the available browser height. Build, Hold, five Next previews and Score share a single queue outside the scrollable controls. Wide screens place the controls to the right. Phones keep the queue above the stage and the view selector below it. [Game views](../web/ui/game-views.mjs) switches the visible tools without reparenting preview canvases. Compact HUD keeps the queue, view selector, Undo, placement chooser and status available. A workspace switch preserves the selected tool and HUD size for the session.

The physical camera fits the projected corners of all 16 layouts at the default zoom. [The scale calculation](../web/view/game-grid.mjs) uses the outermost possible fins for the current camera angle and grid gap. Turning a fin therefore keeps the camera steady. Both split fields use the same bounds, including on an empty Stack. The layer map sizes itself against the shorter dimension of the stage.

The [scene adapter](../web/view/game-scene.mjs) emits a scaffold of 80 grid slots and a separate record per visible unit. Each record keeps its Stack coordinate (`source`), displayed position (`j`), layer, placement owner and ordered unit. During unfolding, a unit token distinguishes overlapping owners that share a position. The main projection and +W inset use the same sticker projection as Explorer. A position can appear in multiple cells without creating extra game units.

- In combined mode, [paint](../web/view/paint.mjs) prepares models by profile. It uses the resolved letter for color and model selection and the placement owner for joining and picking. Independent IDs allow repeated letters and placement numbers above 20. The [grid and guides](../web/view/game-grid.mjs) use the same projected centers as the models. Split mode sends one scene per field through synchronized viewports. Released fragments live with Active.
- The turn animation obtains the displayed permutation by replaying the accepted input on all 80 indices. This works for sparse boards, including a turn that leaves only one visibly moving marker. A twist moves Active and Released. A regrip carries both fields. A preparatory fin change moves the scaffold before the twist. The moving mesh uses the old ticket through the last turn frame, even if the reducer has already scored a lock and dealt again.
- [Viewport](../web/view/viewport.mjs) stages the main image, tray and picking data before publishing them. The game scene reconstructs intermediate clear, landing and release poses from command events for Physical and 4D. These stages share the interruptible turn queue. A paint failure offers a retry. Undo, restart, a representation change or leaving Game stops obsolete animations. The [settings schema](../web/ui/startup-defaults.mjs) uses offsets 4000, 5000 and 6000 for Active, Released and Stack. Shared view controls use the 7000 range. Setup and bag IDs use the 8000 range.

### Queue requests and matches

[`gameCatalog(rule, eitherScrew)`](../web/core/game/catalog.mjs) builds read-only indexes once per geometry. The [4D bag](../web/core/game/pieces.mjs) uses O (1), T (2), J/L (10), S/Z (11), Branch (7), right screw (8) and left screw (9). The optional I (12) requires Intrinsic or Unfoldable geometry. IDs 3–6 are retired. Both orientations of each planar family share the same request, placement identity, palette entry, solid and Gameboy pattern. Next shows one silhouette for each planar piece. Build and Hold show both orientations.

A ticket indexes rows by `composition` and sorted `puzzle.key`. Each row keeps its geometric `kind`, resolved `letter` and `pieceId`, signed cells and four original positions. With `eitherScrew` enabled, both screw draws reference the union of the two hands before occupancy, forced placement, spawning and matching. A lock always keeps the draw as `origin` and takes the piece ID and hand from the matched row. The queue and Hold still contain the original draw IDs. See [screw handedness](STACK_IT_UP_PLACEMENTS.md#planar-pairs-and-screw-handedness) for the orientation convention.

`positionMask` converts distinct indices 0–79 to a BigInt. Keep these masks local to the engine and save index lists. `placementPool` filters by fixed occupancy. Count its `fits` for a forced placement before using `eligible` for Classic priority. The result's `inventory` is the maximum required in each class over eligible placements. `orderedStart(ticket, inventory, rotation)` preserves the [verified order within each class](STACK_IT_UP_PLACEMENTS.md#how-to-generate-the-starts). `matchingPlacements(rows, activeMask, blockedMask)` returns every four-unit subset clear of blockers. The caller decides whether released groups are ready and whether a match should lock.

### Stack-relative turns

[`gameTurns`](../web/core/game/turns.mjs) numbers outer turns 0–47, middle turns 48–71 and wide turns 72–119. Toggle the low bit to invert. `applyGameTurn(field, id)` uses an original-frame ID. It remaps `field.active` and each `field.released[i].positions` in order, keeping placement metadata and Stack untouched. Middle and wide permutations include the frame change from `turnLayers`, so the moving field's centers can travel relative to Stack.

`gameInput(field, action)` accepts a displayed ID, a keyboard action or a physical gesture. Pass the action itself, since the keyboard's packing result would remap the wrong units. It returns `null` for an unavailable physical command or `{ field, isTurn }` for a completed gesture. A shared regrip changes only the pose. Test for matches and run gravity only when `isTurn` is true. One wide turn or physically prepared half turn produces one result.

Run `npm test` for the [catalog and move tests](../tests/game-catalog.test.mjs), [turn loop fixtures](../tests/game.test.mjs), [clear and reconstruction tests](../tests/game-resolution.test.mjs), [scene and motion tests](../tests/game-view.test.mjs) and existing regressions. The [browser checks](../tests/browser.mjs) exercise game input on the Pages route, including a real touch gesture on +W, a deliberate frame failure, a split I and a +W clear followed by reconstruction. After a build, `node tools/audit-game-spawns.mjs --verify-game` replays the offline search results through `gameCommand` with automatic choice enabled to detect any earlier tie. Each route must finish with one scored lock at the intended positions and the correct letter and origin.

## What is generated

The 80 nonzero points in {−1,0,1}⁴ use X as the fastest-changing coordinate. A unit with k nonzero coordinates belongs to class kC. There are 16 corners, 32 three-coordinate units, 24 two-coordinate units and 8 centers. The engine grows connected sets of four by lattice adjacency. Only the resulting 4,336 placements and their membership in the physical layouts need indexing.

### Shape rules

[shapes.mjs](../web/core/shapes.mjs) checks 4D connectivity before classifying a placement by its degrees and axis spans. Extrinsic uses the four grid coordinates. Intrinsic keeps cellbound pieces unchanged and tries each pair of intersecting signed cells covering a cross-cell piece. To unfold the cell at coordinate `j = b` into the plane `i = a`, points on the latter stay fixed. The remaining points move to `i = a`, `j = b × (2 − a × i_old)`. Here a and b are signs. Shared units occur only once.

Intrinsic rejects a development if it changes the distance between any two units sharing any signed cell. This convention makes the result independent of the order of the units and the chosen physical layout. Of 560 cross-cell placements, 528 have an undistorted two-cell development. The 32 remaining placements are Branches around a 3C unit. Each pair of arms is perpendicular in a different cell, so the spatial Branch is retained. The [shape tests](../tests/shapes.test.mjs) check every cross-cell placement under all 192 proper rotations.

Unfoldable uses the same coordinate transform and keeps every bond. A candidate is either a common signed cell or two neighboring signed cells that cover the group, with at least one unit unique to each side. Each half stays rigid. Off-face units on opposite sides are at least two steps apart both before and after development. The seam can change a nonbond distance measured through a third cell. This accounts for the extra 384 I readings on cellbound J/L placements.

The following disjoint sets exhaust the 4,336 placements. Columns distinguish the fixed grid classification from the set of available surface readings.

| Grid shape | Unfoldable choices | Placements |
| --- | --- | ---: |
| O | O | 192 |
| T | T | 384 |
| J/L | J/L | 384 |
| J/L | I | 48 |
| J/L | I, J/L | 384 |
| S/Z | S/Z | 384 |
| Branch | Branch | 256 |
| Branch | T | 128 |
| Branch | Branch, T | 256 |
| Screw | Screw | 768 |
| Screw | J/L | 192 |
| Screw | J/L, S/Z | 192 |
| Screw | J/L, Screw | 384 |
| Screw | J/L, S/Z, Screw | 384 |

The 32 junctions that stay Branch under Intrinsic always unfold to T. For 96 other placements three seams give different T crossbars. They give one T option, with the physically matching crossbar used when available. A physical fold that loses an edge of a square cannot supply a J/L option.

Across all groups the numbers admitting a given shape are O 192, T 768, J/L 1,920, S/Z 960, Branch 512, Screw 1,536 and I 432. These totals overlap. The 48 straight readings with score 0022 span cells. The 192 with 0220 and 192 with 2200 are cellbound. On each of the 16 physical layouts, only nine 0022 straight placements are connected and at most two are disjoint. They can cover at most four centers. Covering the other four requires at least two non-I pieces. The virtual all-I cover instead has four 0022, eight 0220 and eight 2200 placements.

The active rule travels with the search filter. The placement cache is keyed by rule. Current counts, the shape preset, shape locks, worker results, Demo stages, color-by-shape, Gameboy motifs and reconstructed previews use that same rule. Geometric rotations, cell membership, inventory, legal moves and family signatures always use the original positions.

### Bag feasibility

The picker, worker and Demo call `checkCriteria` before constructing search rows. `evaluateBag(counts, shapeRule)` treats missing counts as zero. An explicit I is impossible under the extrinsic rule. An intrinsic I always uses two centers, limiting the count to four. An invalid input, a mathematical rejection and a search that ran out of attempts or nodes have separate outcomes.

1. T and Branch have a checkerboard imbalance of ±2. The board needs 40 positions of each color, so T + Branch must be even.
2. All 24 corners and cell centers must be covered. Each O and S/Z covers one. The others cover at most two. Extrinsic T and Branch placements can reach two only with opposite checkerboard majorities. The upper bound is `40 − O − S − abs(T − B) / 2`.
3. Under both surface rules the two-center Branches become T pieces. Every remaining Branch covers at most one corner or center. A T can reach two with either checkerboard majority. Their upper bound is `40 − O − S − B`.

Stars and bars gives 53,130 six-shape bags or 230,230 seven-shape bags before feasibility checks. A range request considers at most eleven even values of T + B. With that sum fixed, minimize O + S subject to the remaining ranges. Choose T nearest half the sum for extrinsic, or maximize T for either surface rule. These choices maximize the respective upper bounds. Geometry, composition, family and locks can still rule out passing bags.

### Search

For **Physical fit**, an attempt searches one settled layout in a proper frame, requiring all 20 sets to fit together. For **All 4D connections**, all connected placements are candidates. The worker chooses the free position with the fewest remaining candidates, randomizes ties and row order, prioritizes deficits and backtracks. It checks each selected maximum, prunes unreachable minima and validates completed family assignments. A requested symmetric search constructs reflection orbits across a random coordinate plane. This samples a subset of all self-symmetric possibilities. A distinct-mirror result is checked against all 192 improper symmetries, ignoring piece names.

For Unfoldable, a placement carries distinct shape and planarity choices. If two choices have identical effects on all active ranges and locks, only the preferred one enters the search. Every surviving choice covers the same four units, so choosing it excludes the others. A mirror orbit pairs positions and permits independent readings. Final assignment and parity correction move each reading with its group. The returned `interpretations` array is indexed by owner. The inspector, preview, Demo, workspace backups and packing exports retain these choices.

A family request records the multiplicities of each inventory and its exact center set. Position locks reserve chosen rows. Shape locks reserve counts within an inventory for specific physical IDs. The final assignment preserves the locks, corrects parity when equivalent free sets can exchange roles, and returns to the original coordinate frame. A repeat up to rotation and relabeling is rejected. The search budget and 64-attempt cap bound retries. Cancellation terminates the worker. Failure to find a result within this budget is inconclusive. Results are not uniformly distributed.

## How A to B works

The supplied engine compares inventories and centers under the 192 proper rotations and checks parity. Within a fixed center frame, legal permutations have even 4C parity and equal 3C and 2C parity. A directed cell turn changes both latter signs. Centers stay fixed even if two belong to the same group.

1. Align B by a proper rotation. Match equivalent groups only when the player allows it. Map same-class units within each group, leaving shared positions fixed where possible. Find allowed exchanges to balance parity.
2. Use a short path when available, including the inverse of a known scramble. Otherwise apply a single quarter-turn if required to make all residual permutations even.
3. For each movable class, verify a short generating word whose only effect is a three-cycle. Rename the word under proper rotations and conjugate it by single legal turns to reach all oriented triples. This table describes single triples, independent of the number of complete packings.
4. Factor the residual permutations into three-cycles and cancel adjacent inverse turns. Replay the result from A and require a match with B before exposing the path. The final display aligns the frame and physical layout with B. Regripping costs no turns.

The exported path includes A, B, the ID matching policy, the matching whole rotation and the list of original-frame IDs and names. IDs are zero-based. Each even index is a positive turn in the engine's insertion order. Its odd neighbor is the inverse.

## Explorer Demo

Demo copies the packing filters at launch. Setting 125 can override the copy's search space for both criteria validation and generation, independently of the playback controls. The worker searches from the current groups, reserving up to half the node budget for exact placement and same-shape preferences on up to two intact anchors each. The rest is available to same-family search. All requests use fresh seeds. The generator rejects repeats under rotation or relabeling.

`planStages` chooses one labeled assignment, aligns centers and balances parity up front. Each three-cycle settles a destination on the focused piece and uses only unsettled helpers. Reduction is local to a stage. Replaying the reduced turns verifies all cumulative footprints and the final labeled target. The worker chooses the target and produces this plan using the search filters alone.

Playback depends on the displayed model at Demo start. At or above 50% projection, Demo plays the original turn IDs and aligns the displayed frame and layout at completion. Below 50%, setting 124 selects the playback mode. Unrestricted playback uses those same IDs and the physical renderer. It displays a physical target in its verified final layout and leaves the current layout in place for a 4D target.

Canonical playback uses [physical-demo.mjs](../web/core/physical-demo.mjs) to translate the same plan into individual physical controls. The build saves the original action names before extending the table for manual play. [Physical controls](../web/core/physical-controls.mjs) shares the keyboard's fin preparation rules. Every primitive requires an available reference transition and the correct fin layout.

[The build](../tools/build.mjs) extends the in-memory reference table with both directions of Inner XY and XZ. In all 16 layouts the Inner slice and its two neighboring layers form a 3×3×3 block. The slot permutation completely describes a turn of monochrome cubies. The frame, fin layout and piece IDs stay intact. The unrestricted manual setting supplies additional displayed 4D turn IDs directly to the input handlers, keeping them out of the physical graph.

Left, Right and Inner use the same clearance animation. During Y and Z turns the neighboring sections slide along X, carrying their fins. On all three axes, fins mounted on the turning block move radially outward if they lie in the turning plane. The extra half-width of the rotating square peaks at 1.5(√2 − 1) cubie widths. A physical mechanism would need to allow this separation.

For a single-cell quarter turn without a matching physical action, [geometry.mjs](../web/view/geometry.mjs) assembles the 27 displayed slots into the cell's local XYZ lattice. Up, Down, Front and Back center the fin strip and stack three W layers. Outer lifts the middle plate clear before the other two plates close around it. The assembled cell turns as one rigid block. Each unit then follows its destination strip's assembly path backwards. Grouping by the current rigid motion keeps the joined meshes intact as rows become columns.

The camera at the start of an Outer turn determines which of the four transverse directions has the least overlap with stationary slots. The chosen direction stays fixed through seating. Automatic assembly, rotation and seating each take one turn duration, with another 0.45 durations per fin slide on assembly and return. Left and Right spend 0.3 durations opening attached fins and the same closing them. The viewport uses the slide endpoints and the sweep of the rotating block to hold a steady framing. Assembly and seating affect only the animation.

For these extra physical turns, the first 30° of a drag control assembly and the remaining 60° scrub the full rotation. The ring follows the cell center and reports the original grip angle for snapping. The latest pointer angle directly sets the preview, including when a fast swipe crosses both stages in one frame. Release or cancellation starts from that same angle.

The physical planner caches legal regrips over 16 layouts × 192 proper rotations. It matches each physical twist's original-frame permutation to a quarter turn or a pair of identical turns within one stage. A backwards pass minimizes the number of actions for the fixed sequence, including regrips to reach the requested final frame and layout. The worker replays every action, checks each ordered unit at each checkpoint and verifies the final pose. Playback checks each action again, records it for undo and changes only the packing name at completion. A failed route stops Demo. The tables represent settled positions and control availability. They do not model continuous mechanical collisions.

Each run owns a temporary camera and focus, a worker, a timer and a generation ID. Pause during planning terminates the worker and Resume restarts the search. Pause during playback preserves the cursor. A manual turn, replacement or navigation invalidates pending work. History protects the starting entry during a tour and checkpoints completed targets. Only the positions and committed undo records persist across reloads.

## Appearance

### Frame presentation and turns

The viewport keeps its last complete image on the visible canvas. It prepares the next scene, any folded or projected surface blend, and the +W inset on reusable canvases. Once both drawings are ready it copies them to the screen and publishes their hit regions together. A missing layout size defers the frame until resize. A drawing error leaves the previous image in place and offers a retry.

The [physical bulk grid](../web/view/bulk-grid.mjs) locates the Inner and Outer slices from the four 1C units along the long axis of the 8 × 3 × 3 prism. Game supplies those positions through the scaffold even on an empty Stack. The renderer draws three boundaries on the visible faces, clips them behind protruding fins and X-ray markers, and leaves hit regions unchanged. During a transfer the lines disappear while the prism is apart and return at the new boundaries.

History records moves immediately. The viewport plays consecutive turns in order, using the original piece models, motifs and opacity through the end of each motion. It then displays the settled geometry with any new joins and whole or loose classifications. A turn through W exchanges stickers in the fixed +W inset with a crossfade. Other projected turns rotate the affected units in the inset alongside the main view.

Camera and pointer changes share one pending animation frame. Demo and solver playback wait for both the configured interval and the displayed turn to finish. Pause, undo and navigation discard pending animation work. Disabling animations or requesting reduced motion still uses the same staged drawing path.

### Tengen physical joins

All 4,336 placements were checked on all 16 physical layouts. This covers every rotated placement because the set of placements is closed under rotation. Every 3D face contact in these layouts is a genuine 4D edge. Folding can still change angles or hide an edge of a cycle. Among physically connected sets, the following counts measure changes between the selected shape and the raw 3D arrangement. The unit is one placement on one layout.

| Selected shape → physical layout | Extrinsic | Intrinsic |
| --- | ---: | ---: |
| Branch → T | 1,568 | 1,136 |
| Screw → S/Z | 1,568 | 880 |
| Screw → J/L | 2,848 | 1,648 |
| J/L → I | 848 | 704 |
| O → J/L | 256 | 256 |
| S/Z → J/L | 0 | 512 |
| Total | 7,088 | 5,136 |

[physical-joins.mjs](../web/view/physical-joins.mjs) checks the 15 partitions of four units when building the pose. Each fragment must be face-connected and preserve all pairwise distances in the selected geometry. Prefer the most bonds and break ties by block and slice. This also catches bends within an already split set, in 848 extrinsic and 544 intrinsic cases. Tengen uses the partition before constructing beveled runs, so each cut receives closed ends. Setting 28 disables or enables the rule for the current style. Projected stickers and the +W tray keep their own per-cell joins.

### Settings navigation and saves

`web/ui/settings-routes.mjs` builds a searchable inventory from the existing schemas and generated slots. Each page has a stable path. Each preference identifies its owner and, when applicable, a profile and slot. Filters stay with the picker and inspector. `settings-browser.mjs` owns the modal dialog, navigation history, search and desktop placement. `settings.mjs` mounts one editor at a time and routes changes to the appropriate workspace. The dialog keeps puzzle shortcuts inactive and leaves the canvas visible for immediate feedback.

`settings-sources.mjs` delegates visible edits to each workspace’s existing redraw and save logic. For an inactive workspace it reads the preference fields without initializing a puzzle, checks the saved version and patches changed fields only. When no record exists, edits use the owner’s storage key with a `.settings.v1` suffix until the first successful full save. A conflicting write pauses saving for that owner. Game preferences and compact mode remain separate from gameplay and recovery. Painter document colors use the draft’s normal undo path.

### Appearance settings

The renderer uses the current 4D shape to classify every copy of a unit. A null shape means the owner is loose. A split in the folded layout or the absence of a common signed cell does not change a connected piece’s style. Whole and loose opacity use profile IDs 11 and 12. Enabling 27 initializes `looseStyle` from the current model and outline controls, with independent solid assignments and a local ID offset of 300. Disabling it preserves the copy. Mesh generation runs per style, followed by one shared depth order for shading, picking and outlines.

Demo reads the Explorer style and adds optional emphasis (118) to the active piece. Each spin step reads the current canvas dimensions, preserving the longer screen axis and rotating the shorter one into depth. The fit calculation reserves room for this sweep. Keep in view (119) makes Explorer’s stage sticky when the controls stack below the puzzle.

Add the profile offset to these local setting IDs. Models use 18–22 and 24–26, with slots 70–89 for the solid assignments. Outlines use 40–46, merging 47–50 and the palette generator 60–63. Saved settings from older versions retain valid custom colors and acquire defaults for new fields. The per-piece keep flags live alongside the 20 custom swatches.

- `web/ui/oklab.mjs` converts sRGB swatches to OKLab. The wheel varies polar hue and reduces chroma at the sRGB boundary. The contrast search uses several farthest-point starts, single-color replacements and local refinement, all scored on the final eight-bit swatches. Locked pairs stay in the reported distance but are constant during optimization. This is a heuristic with no global optimality guarantee.
- `web/view/angular.mjs` adapts Stack It Up's Tengen geometry. It combines beveled rectangular runs, clips exterior surfaces to each unit for picking and caches normalized meshes. A signed cell or a different motion transform starts a separate group. The physical gap and merge settings control physical joins.
- `web/view/gameboy.mjs` adapts Stack It Up's eight-by-eight height patterns. The counters for S/Z, J/L and left/right screws (F/D) run once per current 4D grouping in piece ID order. Reclassifying a changed packing can change assignments. Camera motion and repeated projected copies cannot advance the counters. No pattern feeds back into the solver, shape locks or generator.
- `web/view/outlines.mjs` draws visible silhouettes using the same depth order and surface polygons as hit testing. It rasterizes ownership into a reusable mask, then traces boundaries with per-category pens. Whole pieces, sets, different sets and different projected cells have independent merge rules. Separate canvases such as the +W tray and solver boards never share masks.
- `web/view/surfaces.mjs` partitions a lattice by piece, signed cell and rigid motion. Blocks retain the exposed parts of unequal contacting faces. Tengen meshes share the same component rules. `composite.mjs` shades translucent units on a reusable canvas, clips sibling coverage to its frontmost owner and applies opacity once. Picking and explicit outlines retain per-unit polygons.
- `web/view/solids.mjs` defines stable model IDs and the 20 defaults. It reflects vertices in three mirrors, retains even reflections for the snub forms and builds the Catalan duals from supporting planes. A shared icosphere supplies wire geometry. Filled spheres use a sampled projected rim. The editor, previews, tray and both main renderers resolve the model by owner ID.

## Bluetooth smartcube input

`web/app.mjs` owns a single `createBluetoothCube()` for the lifetime of the page. The Settings page at `controls/smartcube` subscribes only while mounted. Leaving Settings or changing workspaces preserves the connection. A hidden document suspends delivery, and `pagehide` cancels pairing or disconnects. Discovery is filtered by default. Setting 13001 applies for this visit only.

The browser provider in `web/input/smartcube.mjs` loads [the Stack It Up 3D decoder](../web/vendor/smartcube/SOURCE.txt) on demand before enabling Connect. The click starts the chooser synchronously. Address-dependent adapters perform their own verification. Other adapters must return valid facelets or produce a quarter turn and its inverse. An abort signal cancels verification, and a session token rejects stale completion, error and notification callbacks. The manual address list uses `packing-studio-4d.bluetooth.macHistory` outside workspace saves. The adapter maintains its own per-device cache.

The [smartcube controls library](SMARTCUBE_CONTROLS.md) exposes immediate calibrated reports through `smartcube.subscribe(listener)`, accepted gestures through `smartcube.controls.subscribe(listener)` and display poses through `smartcube.controls.subscribePose(listener)`. Each returns an unsubscribe function. The streams exclude setup turns. Use `smartcube.watch(listener)` for connection and calibration state, including disconnects.

| Report | Payload |
| --- | --- |
| `MOVE` | `move` in the calibrated UFR grip, `deviceMove` in decoder notation, `serial`, `capturedAt`, `localTimestamp` and `cubeTimestamp` where available. A null local timestamp indicates a recovered move. |
| `GYRO` | `pose` relative to neutral in the calibrated grip, `sensorPose` before calibration, optional sensor `velocity` and `capturedAt`. Velocity-only samples have no pose. Quaternions use XYZW order with R along −X, U along +Y and F along −Z. |

`cube-calibration.mjs` accepts the 24 proper rotations of a physical controller. Those axes describe the hand-held cube only. The gesture queue advances an isolated diagnostic grip. A separate [Option 5 controller](SMARTCUBE_IMPLEMENTATION_PLAN.md) reads calibrated events before the wide recognizer. It uses slice pairing and a dedicated camera tracker. The [workspace adapter](../web/ui/smartcube-player.mjs) routes one command through the same edit or game action used by the keyboard. Opening a dialog suspends puzzle control while diagnostics continue. Workspace changes discard pending input while keeping the connection and committed grip. The optional visual autocompensation learns its own alignment across the 24 grips.

## Pointer controls

[turn-guides.mjs](../web/view/turn-guides.mjs) builds a closed box for each visible cell in the published frame. The physical layout supplies the bounds of each block, slice and fin strip. Projected cells and the +W inset use a full 3×3×3 box. The viewport caches the projected faces until the next frame. Hover and drag use the nearest surface at the pointer, so seams, bevels and sticker size cannot change the axis or the contact depth. Taps still hit the painted polygons for piece inspection.

A pinned label or keyboard grip can select a shared physical cell at the surface slot. For three-axis cells the hover guides and drag candidates exclude the axis perpendicular to the clicked face by default (General 122, Game 7122). Single-axis physical turns and keyboard commands keep their full move sets.

On press the viewport captures the face, contact point, camera, scale and board pose. The first clear displacement past the drag threshold selects a ring by comparing the swipe to the projected directions along the surface. Only that ring stays visible. Its axis stays fixed through a reversal or a return to the starting point, even with the face limit disabled.

[turn-drag.mjs](../web/view/turn-drag.mjs) projects two pairs of opposite radii once per quarter-turn grip. They define a local coordinate system that accounts for 4D perspective. Resolving the pointer in this frame keeps the angle continuous when the pointer crosses the interior of the projected ellipse. Near the center, on edge-on rings and for travel beyond the arc, the controller uses the 3D game's linear travel along the initial tangent of 1.7 projected units per quarter turn. Physical half-turns follow a sampled lifted path that accounts for fin alignment, swing and seating.

The viewport renders the held angle through the same motion and mesh components as playback. Pieces split at moving boundaries and keep their source appearance until landing. Game rotates the Active scaffold even for an empty cell. Stack only follows a required fin flip. The gesture runs no gameplay commands until release. An accepted command hands the cached path and current progress to the animation queue. A cancelled drag retraces the path without recording a move. The quarter-turn and half-turn snap angles default to 28° (General 120/121, Game 7120/7121).

Guides are canvas overlays outside the picking list. The cell outline (profile setting 51) and turn rings (52) are independent of floating labels. Read-only views omit the turn rings. A physical half-turn can request a preparatory fin flip. The pointer and keyboard commit the prepared state in one undo entry, while Demo continues to step through each primitive.

## Physical to 4D transition

The physical and projected views share one position model. [geometry.mjs](../web/view/geometry.mjs) calculates each sticker's signed cell, unit, final position and local basis. [unfold.mjs](../web/view/unfold.mjs) evaluates the intermediate geometry directly from the slider and cameras. Playing in reverse and scrubbing use the same paths. The transition never makes a puzzle move.

- **0–25%**. Keep the physical camera scale and cubie centers fixed. Cut each slot across its most visible face into one, two, three or four regions. Try up to 24 assignments to put each sticker on the side closest to its destination. Shrink the regions into small cubes centered as a group on their original unit.
- **25–78%**. Space the eight destination lattices in the viewing plane. Opposite cells leave in staggered pairs. Each sticker follows a straight segment from its slot to its destination, rotating and scaling uniformly. When two paths cross on screen, depth determines which sticker is visible. The +W tray fades in as near-cell culling takes effect.
- **78–100%**. Apply the configured 4D perspective using one projective transform per sticker so its flat faces remain planar. Once the stickers reach the final coordinates, blend in the joined surfaces. The initial split and final join blend canvas layers with premultiplied alpha to preserve the chosen transparency.

## Rendering limits

Spacing reduces occlusion during travel. Stickers can still line up along a viewing ray, especially at the final perspective. At nonzero visual XW, YW or ZW angles the near-cell culling rule may hide a different group of stickers. The +W tray remains fixed to the signed +W cell. Canvas uses depth sorting, so transparent or intersecting objects can have ordering artifacts. Use Isolate, Explode or the layer maps to inspect hidden units.
