# Packing Studio 4D implementation plan

All four milestones are implemented locally. Implementation checkboxes track source changes. Acceptance checks remain open for the owner's test run. No app run, build, test suite or deployment was performed during implementation.

Keep the browser build self-contained for GitHub Pages. Use Stack It Up as a reference for behavior and geometry. The 4D app continues to generate packings locally without a catalog.

| Milestone | What the player gets | Depends on |
| --- | --- | --- |
| M1 · Bag prover | An immediate explanation when the requested pieces cannot fill the puzzle | Existing shape filters |
| M2 · Transparent pieces | A continuous surface wherever segments of one piece touch | Existing Canvas renderer |
| M3 · Balls & Solids | A configurable solid or sphere for each of 20 piece IDs | M2 surface and picking rules |
| M4 · Explorer Demo | A continuous tour that builds the next same-family packing one piece at a time | M1 search outcomes and the A/B solver |

Implement in this order. M4 planning can proceed independently of the rendering work. Keep [the architecture guide](ARCHITECTURE.md) and [player instructions](../README.md) current as each milestone ships.

## M1 · Prove impossible bags before searching

**Player experience.** Show the result alongside the shape counts in **Choose packing**. Explain the violated rule and the actual counts. Keep the controls editable. A passing bag still needs a geometric search. An exhausted search remains inconclusive.

### Rules for one bag

Use a pure `evaluateBag(counts, shapeRule)` in `web/core/bag-feasibility.mjs`. Accept `O, T, L, S, B, D` for square, tee, J/L, S/Z, branch and screw. Missing counts are zero for an exact bag. Reject unknown keys, negative or fractional counts and totals other than 20 as invalid input. Under the original extrinsic rule a positive I count is impossible. The [Intrinsic and Unfoldable rules](ARCHITECTURE.md#shape-rules) enable I and use a separate coverage bound. Unfoldable assigns one of the possible readings to each piece during search. The original six-shape calculation follows.

The 80 noncentral positions comprise 16 corners, 32 three-color units, 24 two-color units and 8 cell centers. The 4,336 individual placements give two necessary tests.

| Test | Reason for rejection |
| --- | --- |
| `(T + B) % 2 !== 0` | Only T and Branch cover the two checkerboard colors unequally, by ±2 each. The board needs 40 of each color. |
| `2 * (O + S) + abs(T - B) > 32` | The bag cannot cover all 24 corners and cell centers. Each O or S/Z covers one. Other pieces cover at most two. T and Branch reach two on opposite checkerboard majorities, so balancing costs at least `abs(T - B) / 2` positions. |

After the parity check, report the coverage upper bound `40 - (O + S) - abs(T - B) / 2` against the required 24. Keep the reason code separate from the explanation. Stars and bars gives `C(25, 5) = 53,130` six-shape bags, but these rules use only `O + S` and `abs(T - B)`. Evaluate the request directly. Keep the actual six counts distinct for placement and shape locks.

### Implementation

- [x] Adapt the min/max filters in [criteria.mjs](../web/core/criteria.mjs) and [picker.mjs](../web/ui/picker.mjs). Omitted ranges allow 0–20. Infer forced counts from the total, so setting only the O minimum to 20 triggers the proof. Never interpret the displayed **Now** column as the requested bag.
- [x] For partial ranges, reject only when every completion fails. Check the eleven even totals `h = T + B` from 0 to 20. For each, intersect the T interval with `h - B` and the O + S interval with `20 - h - (L + D)`, using interval arithmetic. Skip empty intersections. The smallest allowed O + S and the feasible T nearest `h / 2` minimize the coverage cost. One passing choice keeps search available. Other filters and locks still run through their existing checks.
- [x] Share the check between picker feedback and [generate.mjs](../web/core/generate.mjs). Run it before building candidate rows. Propagate structured outcomes through [search.worker.mjs](../web/search.worker.mjs), the picker and [app.mjs](../web/app.mjs). A proof returns zero nodes and attempts. Distinguish invalid input, proof, no match within limits, cancellation and worker error. Preserve the current puzzle on failed explicit requests and both endpoints on a failed pair.
- [x] Cover Explorer, either solver endpoint, New pair, saved startup criteria and Demo. Preserve the existing fresh-launch fallback and previous-session recovery. Explain when startup bypasses impossible saved filters.

### Acceptance checks

- [ ] In [core tests](../tests/core.test.mjs), check the invariants against individual placements. Verify 20 O fails with capacity 20, 19 J/L + 1 T fails parity, 16 O + 4 T fails with capacity 22, and 16 O + 4 J/L proceeds to search. Exercise invalid totals, positive I, zero counts and mixed ranges with a surviving completion.
- [ ] In [browser tests](../tests/browser.mjs), verify impossible requests require no worker search, widening a range clears the warning, and a deliberately tiny search budget never produces a mathematical rejection.

## M2 · Remove internal faces from transparent pieces

**Player experience.** At partial opacity, a connected segment should look like one shaped object. A split piece can have several such segments. Every surface exposed by a real gap, a split or a turn must remain visible.

### Implementation

- [x] First isolate the source of each seam. [paint.mjs](../web/view/paint.mjs) skips some shared block faces but also strokes filled polygons. [angular.mjs](../web/view/angular.mjs) already builds a Tengen union, then divides its exterior by unit for picking. Inspect both buried geometry and repeated alpha blending along those cuts.
- [x] Determine contact in local model coordinates before perspective projection. Group by board, piece ID, signed cell or physical view, and shared motion transform. Split into face-connected components. A screen overlap, shared color, edge contact or corner contact cannot merge two solids. Keep the +W tray independent.
- [x] In [geometry.mjs](../web/view/geometry.mjs) and the model builders, account for actual cubie scale, gap, sticker size, bevel and merge settings. Suppress both sides of a shared face, or just the covered area for partial contact. Preserve Tengen bevels, O-ring openings and exposed Gameboy relief. Keep intentional gaps. During turns, retain joins only for segments that still move together.
- [x] Draw continuous coplanar patches without strokes or duplicate fills along internal cuts. If a patch needs multiple polygons, composite its coverage once at the intended opacity. Keep separate unit hit regions for picking and drag turns. Preserve the independent outline, wireframe, cell highlight and selection controls in [outlines.mjs](../web/view/outlines.mjs).
- [x] Cache local surfaces by component layout and geometry settings. Camera movement, palette edits and opacity changes should reuse them. Keep caches bounded for long demos.

### Acceptance checks

- [ ] Add geometry checks in [appearance tests](../tests/appearance.test.mjs) for a two-unit join, a bent run, an O ring, a partly split piece and adjacent pieces of the same color. Assert no shared interior area and no missing exterior faces.
- [ ] Compare a transparent straight join with a single continuous reference surface. Check 0%, partial and 100% opacity, X-ray, Glass, zero and positive gaps, selection and outline-only rendering. Rotate the view to expose seams from either side.
- [ ] Exercise Explorer, both solver boards, physical and projected views, the +W tray, Explode and previews. Check a turn and the fold transition. Confirm every exposed unit is still pickable and disconnected ends stay capped.

## M3 · Balls & Solids for all 20 pieces

**Player experience.** Add **Balls & Solids** under **Models** for Explorer, Start A and Target B. The four units of each piece share one visual identity, including loose units and repeated projected stickers. Keep Angular (Tengen) as the existing startup style.

### Default assignment

Keep the order in Stack It Up’s `web/render/identity-solids.js` for slots 01–06. Use seven Archimedean solids and their seven Catalan duals for 07–20. These are starting choices. Every slot can use any entry in the catalog, including repeated choices.

| Piece | Model | Piece | Model |
| --- | --- | --- | --- |
| 01 | Tetrahedron | 02 | Cube |
| 03 | Octahedron | 04 | Dodecahedron |
| 05 | Icosahedron | 06 | Sphere |
| 07 | Truncated tetrahedron | 08 | Triakis tetrahedron |
| 09 | Cuboctahedron | 10 | Rhombic dodecahedron |
| 11 | Truncated cube | 12 | Triakis octahedron |
| 13 | Truncated octahedron | 14 | Tetrakis hexahedron |
| 15 | Rhombicuboctahedron | 16 | Deltoidal icositetrahedron |
| 17 | Snub cube | 18 | Pentagonal icositetrahedron |
| 19 | Icosidodecahedron | 20 | Rhombic triacontahedron |

### Implementation

- [x] Provide all **32 choices** in a local registry with stable names and IDs. Include the five Platonic solids, all thirteen Archimedean solids, all thirteen Catalan solids and a sphere. Use the [Archimedean and Catalan dual table](https://mathworld.wolfram.com/CatalanSolid.html) to check the complete catalog. Use one consistent handedness for chiral models.
- [x] Adapt the Stack It Up geometry and appearance options from `web/render/identity-solids.js` and `web/ui/view-appearance.js` to the 4D Canvas renderer. Precompute or lazily cache normalized vertex, face and normal data once per model. Generate Catalan meshes from the corresponding duals before rescaling. Use bounded sphere detail. Do not substitute the reference app’s extra bipyramids for slots 07–20.
- [x] Add a 20-slot preview grid and a grouped shape picker in [settings.mjs](../web/ui/settings.mjs). Allow individual assignment, applying a choice to all slots, copying between profiles and resetting the assignments. Include piece colors, grayscale and uniform color, fixed versus rotating orientation, and the existing size control.
- [x] Define defaults and validation in [startup-defaults.mjs](../web/ui/startup-defaults.mjs). Save independent arrays of 20 stable IDs per profile. Give old saves the defaults, repair invalid slots individually, keep setting IDs stable and include mappings in workspace backups.
- [x] Resolve the model using the piece owner ID, never the current detected shape, color, draw order or slot modulo six. Feed the same geometry into drawing, picking, outlines and previews. Apply M2 only to genuinely shared surfaces. Spheres touching at a point stay separate.

### Acceptance checks

- [ ] Validate closed polyhedra, outward winding, expected face counts, dual relationships, normalized bounds and 20 distinct defaults. Try a mixed assignment and all spheres. Exercise each catalog entry in the preview.
- [ ] Verify identity through splits, turns, undo, regrips, projection, Explode, the +W tray, Demo and solver playback. Confirm profile independence, save/restore, reset and compact controls at 320 px. Changing the model must leave packing data and legal turns unchanged.

## M4 · Same-family Demo in Packing Explorer

**Player experience.** Start **Demo** from the current packing. The explorer finds a different packing in the same family, highlights the next hypertetracube, and uses legal turns to build the target through 20 checkpoints. Once complete, it pauses briefly and continues from that packing. Keep the A/B solver’s **Demonstrate** action independent.

Use Stack It Up’s `web/explorer/spatial-family-controller.js` and `web/explorer/explode/constraints.js` as references for neighbor selection, progressive construction and playback. Generate targets on demand in 4D.

### Implementation

- [x] Add an Explorer-only controller and HUD with **Demo**, **Pause/Resume**, **Stop**, focused piece ID, target shape and progress such as **7/20 placed**. Offer a toggle to highlight the active piece and use the Explorer whole and loose appearance settings throughout playback. Restore the player’s focus and camera preferences when playback ends.
- [x] Snapshot the source, reset position, pin, filters, locks and selection. Temporarily suspend user locks during Demo, following the reference behavior while preserving them for restoration. Use the current board as the family source, independent of the pin. Honor physical versus unrestricted 4D search and the chosen target filters. If the starting board is loose, first find a compatible complete target and build toward it.
- [x] Use the worker with `base: current.groups`, fresh seeds and a bounded retry budget. Prefer keeping one intact piece at its exact placement, then its shape on the same ID. Try other anchors before relaxing that preference. Reject repeats under rotation or relabeling. Verify inventory, center ownership and legal permutation parity with piece IDs preserved. Distinguish an impossible bag from an unsuccessful neighbor search.
- [x] Extend [solve.mjs](../web/core/solve.mjs) with a staged planner. Align the target once in the source frame and select a legal full assignment before planning individual pieces. Choose the anchor first, then prioritize pieces with fewer misplaced units. Keep the same target frame and IDs for all stages.
- [x] Adapt the existing parity correction and three-cycle construction to settle the focused piece’s remaining units first. Use unresolved units as temporary helpers. Plan the remaining cycles together when the last pieces are coupled. Earlier pieces may move during a sequence, but **every completed piece must be back on its target footprint at each checkpoint**. Count already-correct pieces without manufacturing turns.
- [x] Reduce moves within each stage only. Replay from the actual source using [moves.mjs](../web/core/moves.mjs), check the cumulative target footprints at every boundary, and verify the final labeled match before playback. If verification fails, discard the plan. Never substitute a direct board replacement or a visual reveal.
- [x] Select playback by the displayed view independently of the search filters. Translate the verified plan into legal 3to4++ twists, gyros, rolls and fin adjustments for Physical. Show and record every operation, including the final regrips. Keep direct turns in 4D projection.
- [x] Keep planning cancellable. Guard worker replies, timers and animation callbacks with a run ID. Stop or pause cleanly on manual takeover, navigation, a hidden tab, replacement search or import. Leave the board at the last committed legal turn. Save only committed state, keep history bounded and checkpoint completed targets. Preserve access to the original packing through history.
- [x] Add Demo-specific turn duration and camera spin settings. Start with Stack It Up’s 100–2,000 ms per turn and 0–360°/s ranges, defaulting to 100 ms and 6°/s. Zero spin keeps the camera still. Respect reduced motion and allow manual inspection without interfering with the planned turns.

### Acceptance checks

- [ ] Replay known same-family pairs, rotated targets, loose starts, identical inventories on different IDs and parity-sensitive final pieces. Confirm legal moves, cumulative placement at all 20 checkpoints, final target agreement and a distinct next target.
- [ ] Cross both search spaces with both views. Check that Physical uses only prepared moves from every fin layout, reproduces all 48 directed turns and reaches the final pose without a jump. Allow split pieces when a 4D packing has no physical fit.
- [ ] Test cancellation during generation, planning, animation and the pause between targets. Check exhausted searches, impossible filters, returning to Explorer, undo/reset, saved sessions and restoration of the player’s locks and pin. No stale callback may advance another board.
- [ ] Exercise physical and projected playback with transparent Tengen and customized Balls & Solids. Confirm cell labels, orbit, zoom, compact HUD and the existing A/B demonstration still work. Check repeated cycles for growing memory or accumulating timers.

## Delivery checks

The implementation review covered source, formatting and diff whitespace only. Regression cases are included in the core, appearance and browser suites. Run `npm run check` from the repository root when ready. It rebuilds `dist/` first. Verify the visual and playback items above before publishing. Keep generated files and the supplied `physical-packing/` reference package out of source edits.
