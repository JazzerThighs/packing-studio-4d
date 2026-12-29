# Stack It Up 4D implementation plan

**Status** · [M6](#m6--rules-and-recovery) and [M7](#m7--assistance-and-release) are implemented locally for [Stack It Up](../README.md#play-stack-it-up). Deployment verification is pending. Queue forecasting and replay of forecast routes are deferred by request. The five previews stay visible and placement hints cover one turn.

[Gameplay flow](#gameplay-flow) · [Rule and option transfer](#rule-and-option-transfer) · [Milestones](#implementation-sequence) · [Placement study](STACK_IT_UP_PLACEMENTS.md)

Build **Stack It Up** as a third, independent workspace in Packing Studio 4D. The player turns a dispersed set of Active hypercubies until four form the requested piece in free positions on the Stack. The Stack stays fixed during turns. Released pieces turn alongside Active and have to settle at the same time. Both Physical and 4D projection show the same game.

## Decisions for the first playable version

- **Use Studio's 80 positions and Extrinsic geometry by default.** Include Intrinsic and Unfoldable as new-game choices. Offer I under those two rules, initially off. Keep the two existing packing modes and their preferences independent.
- **Treat J/L as one piece and S/Z as one piece.** A 3D cell has room to turn either planar shape over. Keep the two screw hands distinct by default and offer [either hand](STACK_IT_UP_PLACEMENTS.md#planar-pairs-and-screw-handedness) as a new-game rule.
- **Allow every 4D footprint of the requested piece.** Keep a selectable 3D-style placement priority as well. Use the smallest inventory that still gives the player all the applicable choices. Leave the choice of four to the player's turns.
- **Make middle and wide turns relative to the Stack.** Outer turns alone leave every 1C fixed. Reorienting the camera or regripping both fields together must never place anything.
- **Keep turning through ties by default.** One legal footprint locks automatically. Show all alternatives when two or more fit and let the player separate them with another turn. Offer the 3D chooser on demand and a setting that opens it automatically.

The [placement study](STACK_IT_UP_PLACEMENTS.md) lists every composition, handed variant, placement count and reproducible start. From one dispersed start per inventory, **all 14,992 rule, shape and footprint combinations** have a route ending in exactly one match within six turns on a stationary field without released groups. T and Branch can also tie. No move limit follows from this experiment.

| Queue request | Extrinsic minimum | Intrinsic minimum | Unfoldable minimum |
| --- | ---: | ---: | ---: |
| O | 6 | 6 | 6 |
| T | 9 | 10 | 10 |
| J/L | 8 | 8 | 8 |
| S/Z | 6 | 6 | 6 |
| Branch | 9 | 8 | 8 |
| Screw (specific or either hand) | 7 | 6 | 6 |
| I | Cannot fit | 4 | 8 |

These are empty-board counts for **all** placements from one deal. Any one composition needs only four. For example, Intrinsic I uses two perpendicular centers and two 2C units. It has 1,872 starts with no touching pair. Relative middle turns expand the destinations from two to all 48.

## Gameplay flow

```mermaid
flowchart TD
  Start["Start game or finish a placement"] --> Deal["Refill bag and apply any per-piece release once"]
  Deal --> Fits{"Distinct geometric fits?"}
  Fits -->|None and Stack stable| End["Top out"]
  Fits -->|One and ready| Lock["Settle released groups and lock four"]
  Fits -->|Otherwise| Spawn["Deal separated Active units or enter fallback"]
  Spawn --> Input{"Player action"}
  Input -->|Hold once| Swap["Swap request and retain released groups"]
  Swap --> Fits
  Input -->|Turn| Turn["Permute Active and released units"]
  Turn --> Settle["Resolve any every-turn gravity and clears"]
  Settle -->|Released into Active| Fits
  Settle -->|No possible fit and Stack stable| End
  Settle --> Count{"Legal footprints now?"}
  Count -->|Zero| Input
  Count -->|One| Lock
  Count -->|Several| Tie["Highlight alternatives"]
  Tie -->|Keep turning| Input
  Tie -->|Choose| Pick["Preview and confirm one footprint"]
  Input -->|Fallback preview| Pick
  Pick -->|Valid confirmation| Lock
  Pick -->|Cancel| Input
  Lock --> Score["Discard spares and score 100"]
  Score --> Clear["Remove simultaneous clears and settle"]
  Clear -->|More clears| Clear
  Clear -->|Stable| Release["Score 500 per clear and release eligible groups"]
  Release --> Start
```

Treat a command, its clears and any forced placements as one authoritative transaction. Emit ordered presentation events for the turn, reconstruction, lock, removal, gravity steps, release and spawn. Each forced lock consumes a real queued piece, scores and resets Hold. Continue until input or top-out. Yield between animation frames if needed. Never truncate an automatic chain silently.

### Match and spawn contract

1. **Find fits.** Index [`puzzle.all`](../physical-packing/explorer/engine.js) by rule, queue request, composition and sorted four-position key. Use [`shapeOptions`](../web/core/shapes.mjs), including alternate readings. Filter against fixed Stack occupancy. Collapse repeated cell memberships, seams and projected sticker copies into one footprint. Determine screw handedness in the original Stack frame.
2. **Separate geometric availability from readiness.** A legal lock needs four Active units on the target, no Stack collision, no overlap with released units and a valid simultaneous reconstruction. Check the last three conditions for forced fits even before dealing Active. If one geometric fit is blocked by movable groups, keep them playable. Top out on a proven absence of possible placements. A failed randomized spawn attempt, a worker timeout or a temporarily split group is insufficient evidence.
3. **Select allowed placements.** In All 4D, keep the full set. In Classic priority, first allow planar shapes on a 3×3 face shared by two cells and spatial shapes anywhere on the surface. If no preferred fit exists, try other cellbound placements, then across-cell placements. An I always follows its rule's actual readings. Count forced fits over distinct available footprints before applying preferences. Expose remaining fallback choices when preference cannot supply a playable turn.
4. **Size and spread.** Use the class maxima across eligible fits when Stack is stationary. For every-turn gravity, retain the full inventory so a newly opened composition remains available. Use the [ordered seeds](STACK_IT_UP_PLACEMENTS.md#how-to-generate-the-starts), trim by class and test their 192 rotations. Prefer no Stack overlap, maximize minimum squared distance, then total squared distance and break ties with the saved random stream. Permit temporary Stack overlap on crowded boards. Never spawn into released units or a ready assembly.
5. **Handle exceptional starts.** With released units, test compatible center positions jointly. If the rotated seeds fail, search alternative separated starts, then less separated starts. Validate any claimed route through the real move and lock logic. If only crowded fallback fits remain, show the pale preview, cycle distinct masks and confirm with **Place here** once reconstruction is ready. Keep turns available while reconstruction is pending. Re-evaluate if gravity moves Stack or releases new groups into Active. Preserve the request, score, Hold and release counter during re-deals.
6. **Resolve turns.** Spares may overlap Stack. Only the chosen four and all settling groups must be clear. A tie leaves the queue, score and Stack unchanged by placement. Highlight the differing units, offer one-turn separation hints and let a turn break all matches. A modal choice freezes ordinary commands until confirmation, cancel or undo. Preview on hover, focus or tap. Confirm against the current revision and exact footprint. Never pick the first array entry or use a shared cell name as an ambiguous shortcut.

### Board, input and identity

Use X, Y, Z, W coordinates in {−1, 0, +1}. The 16 / 32 / 24 / 8 positions of classes 4C / 3C / 2C / 1C carry 216 stickers. A sticker is a view of one position. A signed cell has 27 positions. The four middle slices each have 26 playable positions on the normal board.

- **Outer, middle, wide.** Supply 48 directed outer, 24 distinct middle and 48 wide quarter turns. A wide turn is one atomic permutation of the outer and middle layers. Test a lock only at its end. In the original Stack frame, rotate only the selected positions of Active and released units. Use [moves](../web/core/moves.mjs) and [keyboard](../web/core/keyboard.mjs) to convert displayed actions. Extract the actual permutation including the middle-turn frame change. Keep the public Explorer and Solver turn contracts intact.
- **Physical.** Use [prepared physical controls](../web/core/physical-controls.mjs) for twists, fin setup and half turns. Keep shared rolls, gyros, transfer and slides as pose operations. Provide explicit game layer controls for middle and wide actions in either view, marked as virtual when unavailable on the physical puzzle. Do not imply the hardware has those twists. A player using physical twists alone cannot reach all center assignments.
- **Representation.** A physical split, seam unfolding or extra +W sticker cannot change a match. Preserve all four positions and the chosen interpretation. Track request ID, resolved letter, permanent placement ID and current fragment membership separately from palette and model. ID allocation continues past 20 when clears make room.

## Rule and option transfer

The reference is the **main** game in the sibling `stack-it-up-3d` checkout at `95afc3f`. Read `docs/GAMEPLAY_RULES.md`, `docs/3d-implementation.md`, `data/game-contract.json` and `web/ui/startup-defaults.js` together. The controlling code is in `crates/puzzle-core/src/engine/`. The source setting IDs below are a checklist. Allocate independent 4D IDs. Leave Free Placement's pose controls, randomizer menu and automatic Hold rescue in that mode.

### Setup and turn controls

| Source | 4D behavior and fresh defaults |
| --- | --- |
| Queue 8002–8003, 8008–8012, 8105 | Shuffle one of each enabled piece. The default seven are O, T, J/L, S/Z, Branch, right screw D and left screw F. Offer I under Intrinsic and Unfoldable. Require a nonempty pool and remember compatible drafts by rule. |
| Queue identity | Use one ID, color and model for J/L and one for S/Z. Retire the separate planar IDs 3–6. An Unfoldable ticket selects the requested reading even if Studio would display another. |
| Allow either screw hand 8106 | Off by default. With it on, each enabled screw contributes one draw that accepts either hand. Use the full set of fits for forced placement and top-out. Record the [hand built](STACK_IT_UP_PLACEMENTS.md#planar-pairs-and-screw-handedness) and preserve its original draw separately through clears and reconstruction. |
| Bag and Hold | Refill to at least seven entries including current. Show Build, Hold, five previews and remaining class counts. Empty Hold draws the next request. Otherwise swap with the held ticket. Redo spawn checks including forced chains. Permit Hold once per placement, never in a pending chooser or after top-out. No duplicate release on Hold. |
| New game | Open a draft under Settings → Game rules → New game. Cancel preserves the running session and random stream. Start applies the pool and rules and resets counters. Queue, geometry and board choices affect the next game. Other rules are live when idle. Disable dependent controls without losing stored preferences. |
| Undo and For Science 8013–8014, 8063–8064 | Up to 100 pre-command snapshots. Normally undo within this placement only. For Science starts off, allows undo across locks, current replacement, held replacement or emptying and optional choose-next, also off. Current replacement reruns spawn. A pending chooser can undo its triggering turn. |
| Score and end | Track score, pieces, cleared layers, capacity, active inventory and released groups. Award 100 per piece plus 500 per distinct cleared layer. Show the cause of top-out, allowed Undo and Restart with current rules. Keep the ended position available. |

### Clears, gravity and reconstruction

| Source | 4D behavior and fresh defaults |
| --- | --- |
| Clear types 8015–8018 | Outer full on, outer shell off, middle full and shell on. Full needs all playable positions. Shell is the 26-position boundary of a 3×3×3 layer. Remove the entire layer, including its occupied center. Require at least one effective clear type. |
| Gravity 8019–8021 | Enabled. Move whole layers on. A layer keeps its gaps and requires an empty adjacent destination. Off moves connected fragments of the same placement independently. Slice-triggered gravity off. A slice still clears and scores. |
| Direction 8022–8025 | Toward the last eligible clear by default. Alternatives are away, Down (−Y) and one random signed cell per placement. Remember the direction between turns. Plane-relative gravity waits for its first eligible clear. Away from a middle slice pushes the two sides outward. |
| Timing and distance 8026–8028 | After clears by default, or after each turn and placement. One position per group or layer per event on. Off settles until blocked. Each cascade clear is another event. |
| Release 8029–8033 | Enabled. Independently allow connected sizes 1, 2, 3 and 4, all on. Require at least one size while enabled. A four-unit group must have an admissible shape. Derive components from 4D adjacency and placement identity. |
| Timing 8037–8039 | One attempt per cleared layer across the completed cascade. Alternatives are one attempt per new piece or all eligible groups after a clear. Latch the per-piece event to the placement counter. |
| Selection 8040–8043 | Equal chances per eligible group. Alternatives are one uniform playable position with empty or ineligible positions counting as misses, largest first or smallest first. Randomize size ties. Remove selected groups from the candidate list. Free-all ignores selection. |
| Reconstruction 8034–8036 | Require connected groups on, use queue-enabled shapes on, keep original shape choices off. Combine both restrictions by intersection. Disabling connectivity permits scattered settlements and disables shape restrictions. All modes require collision-free settlement. |

**Resolve a clear batch** against one Stack snapshot. The proposed order preserves the named 3D sequence Down, Front, Right, Back, Left, Up, then adds Inner, Outer and middle X, Y, Z, W. Use Studio's signed axes. Count each satisfied layer once, remove the union once and use the last gravity-eligible layer. For example, two intersecting full outer cells remove 45 positions, score 1,000 and give two release attempts under defaults. Settle and check again. In every-turn mode, when no layer initially clears, try gravity once and recheck. Only settled Stack units participate.

**Respect the missing origin.** On the 80-position board middle full and shell are the same 26-position test. Show one effective control and preserve both preferences. Never score twice. Reject gravity steps that would land a unit at the origin or outside the board. A whole-layer step fails as a unit. In particular an occupied outer center can block a slide into an otherwise empty middle. Recompute classes after gravity. Only turns conserve class inventory.

**Reconstruct before locking.** Let released groups split on turns. Track original group, shape at release, screw hand and original draw. For sizes 1–3 enforce connectivity when requested and preserve bar versus elbow under the original-shape rule. For compatible whole groups use exact cover over the released units with the same origin restrictions. Reserve each unit once, preserve the number of groups, prefer the prior valid reading and use stable tie breaks. Show which groups block lock. Validate first, then write the reconstruction and new four together. A rejected command consumes no randomness.

### Compatibility choices

- **Crowded core.** The standard game uses only Studio's visible hypercubies. Carry over the 3D core selector as the explicit crowded fallback. For direct 3D parity, offer a separate **Virtual core** option, off by default, for Extrinsic only. Index the [680 additional footprints](STACK_IT_UP_PLACEMENTS.md#if-the-3d-core-is-retained) separately, considered only after ordinary fits fail. Give 0C a visible inset, one fixed index and its own save flag. Use 81 capacity, full middle 27 and shell 26 in that variant. A sole ready fit may force. Several require preview and confirmation. Do not pass this extension to Studio's 80-position packing engine.
- **Older rules.** The current 3D rule editor disables the legacy systems in `modes.rs` and `release.rs`. Keep their options in an isolated Classic rules section, off by default. Include post-clear fragment movement for one placement per clear, movement bandages for fragments or released groups, early white-group locking without a clear until the normal lock, one random cubie per clear, whole-piece rebuilding off/all/one per clear, off/per-clear/per-piece group release, cubie-weighted selection, scattered settlement and the old facebound reconstruction restriction mapped to a shared cell. Reject a move that splits a band. Apply whole rebuilds before broken fragments and singles, without releasing a unit twice. Switching to modern rules adopts existing floating units, removes bands and disables early locking. Map retired slice and gravity controls to the live equivalents. No 3D binary save import.

### Display, input and assistance

| 3D controls | 4D implementation |
| --- | --- |
| Combined / Split Stack, compact HUD, maps and top-out shortcut (8001, 8061–8062) | Combined and top-out Restart shortcut on. Allow split synchronized fields, collapsible HUD and optional in-stage maps, initially off. Map all eight cells and four slices as three 3×3 sheets apiece, with selectable depth, adjustable size and overlap thickness. Mark collisions in pink and by pattern. |
| Appearance (1001, 1002, 1006, 3001–4034, 5004–5007, 8046–8053) | Separate Active, Released and Stack profiles. Start with solid markers for dispersed Active, identity-preserving released fragments and retained Stack shapes. Use Studio's Angular, Gameboy, Blocks and Balls & Solids. Preserve color edits, per-class colors, shape and solid assignment, fixed or grayscale solids, scale, lighting, wrong-shape display, opacity for units, centers, whole and loose groups, joins, outlines and wireframes. Use Studio's Canvas equivalents for applicable 3D effects. Keep retired IDs reserved. |
| Visibility and layers (2001, 8054–8060) | Active, Stack and combined grids, rear-only grids and X-ray on. Active outlines and custom order off. Allow reordering hints, highlighted choices, recent locks, collisions, outlines, guides, grids, centers, released groups, Active and Stack. Keep pointer targets aligned with the drawn frame. |
| Input and camera (6001, 6012–6021, 7000–7023) | Retain turn speed, reduced motion, hover rings, ring labels, cell outlines and IDs, arrows and guides, optional classic buttons and wide toggle. Support turn/orbit, left/right/both bindings, free or constrained mouse and touch orbit, projection, snap, axis locks, diagonal roll, axis overlays, drag guide, dead zone, sensitivity, smoothing, settling and reset angles. Keep Studio's layer keys and physical, Hyperspeedcube and RKT layouts. Use a dedicated Hold shortcut because C already grips Down. Keep Ctrl/Cmd+Z for Undo. |
| Placement hints (8044) | Placement glow on. Derive winning buttons, counts, source units and destination ghosts by simulating one command including gravity and reconstruction. Give turns that separate a tie priority. Queue forecasting (8045) is deferred. |

### State and delivery boundaries

Follow [Adding another mode](ARCHITECTURE.md#adding-another-mode). Use a pure JavaScript reducer under `web/core/game/` and a game controller under `web/ui/`. Share game rules with the hint worker, undo and import validation. Keep Studio's local, dependency-free Pages build. The main game needs neither a complete packing nor a catalog, native host or Bluetooth service.

- Store fixed occupancy, owner IDs, Active units, released units and origins, queue, held ticket and use flag, random state, counters, rule version, remembered gravity, release latch, pending choice and fallback selection. Use position lists or 80-bit masks internally. Serialize masks as validated hex or index lists. JavaScript number bitwise operators truncate above 32 bits. Keep hit tests, animations and worker handles out of saves.
- Give Game a versioned save and share format separate from `packing-studio-4d/1` and the 3D word format. Keep its last committed session resumable. Preserve Explorer and Solver's fresh launch and Previous behavior. Validate before replacement, protect future versions, recover a previous good copy and show save failures. A share import can be undone. Reload starts a fresh game undo history. Persist preferences separately.
- Track a revision per command. Save the committed result before animation. On leave, undo, restore or restart, cancel stale input, animations and searches. Keep the last complete canvas, +W tray and hit regions until their replacements are ready. Switching representations never mutates a game.

## Implementation sequence

The testing order is **M1 → M2 → M5 → M3 → M4 → M6 → M7**. Keeping the original milestone numbers lets us test the rendered game on M2's stationary Stack before adding clear and release events. Check off implementation and verification separately. Keep Explorer and Solver tests passing at each step. The module names are proposals under `web/core/game/` unless a different location is shown.

### M1 · Positions and moves

- [x] Build [catalog.mjs](../web/core/game/catalog.mjs) and [turns.mjs](../web/core/game/turns.mjs) from Studio geometry and layer transforms. Add rule-specific footprint indexes, the screw hand test, merged planar pairs, class maxima and ordered seeds. Keep the [offline audit](../tools/audit-game-spawns.mjs) as an independent comparison.
- [x] Add [game-catalog.test.mjs](../tests/game-catalog.test.mjs) to [the test command](../package.json). Compare all composition and letter counts. Check the 120 permutations, inverses and center orbits, including after a frame change. Replay the I, T and Branch examples with the game functions. Verify regrip invariance.

**Verification on December 26, 2026** · `npm test` passed the engine checks and all 70 tests, including ten new game tests. `node tools/audit-game-spawns.mjs --verify-game` replayed all 14,992 targets through the [game core](ARCHITECTURE.md#stack-it-up-game-core) and checked the applicable free tickets. The Windows test environment blocked normal Chrome GPU startup during `npm run check`. The existing browser assertions passed separately with a disposable headless profile, local test pipe and Chrome's sandbox disabled for that run only. The repository's browser defaults remain unchanged.

### M2 · Playable turn loop

- [x] Add [state.mjs](../web/core/game/state.mjs), [spawn.mjs](../web/core/game/spawn.mjs) and [commands.mjs](../web/core/game/commands.mjs). Register Game in [workspace](../web/core/workspace.mjs), give it a [sparse scene](../web/view/game-map.mjs) and provide [controls](../web/ui/game.mjs) for Build, Hold, Next and score. Start with stationary Stack and ordinary locks. Skip startup packing generation and the 20-group validator for Game.
- [x] Add deterministic fixtures in [game.test.mjs](../tests/game.test.mjs). Check seeded bags, partial inventories, ties, chooser fallback, sole fits, automatic chains, no-fit top-out, Hold once and undo. Replay every audited target with the production matcher.

**Playable now** · Open `#game`. The [new-game draft](../web/ui/game-setup.mjs) offers the three shape rules, all compatible tickets, Classic priority, an automatic chooser, optional seeds and I practice. The standard layer map shows 80 distinct positions, the selected layer, turn previews, spares on Stack and possible targets. A guide can preview a fit without committing to it. Reloading restores the last saved game with a fresh Undo history.

**Verification on December 26, 2026** · `npm test` passed the reference engine checks and 81 tests. `node tools/audit-game-spawns.mjs --verify-game` replayed all 14,992 targets and applicable free tickets through the command loop. The [browser checks](../tests/browser.mjs) covered all 120 turn buttons, compact layout, Hold and undo, a T choice across mode changes and four Intrinsic I locks. At 400 points no fifth I could fit because all eight 1C positions were occupied. The full browser suite passed with the same local headless workaround as M1 after normal Chrome GPU startup failed on Windows. No launch flags were changed in the repository.

### M3 · Clears and gravity

- [x] Add [resolve.mjs](../web/core/game/resolve.mjs) and ordered events. Implement full and shell masks, simultaneous batches, cascades and all gravity options. Show intermediate clear, landing and release poses in Physical and 4D.
- [x] Verify 27/26 thresholds, the 45-unit intersection, remembered direction order, excluded slices, one-step limits, gaps, blocked center, every-turn overlaps and repeatability after undo.

**Verification on December 27, 2026** · The [resolution tests](../tests/game-resolution.test.mjs) include a gravity cascade that clears 27 units, then 26, and spends both release attempts after the second clear. A full board clears all 12 layers and removes 80 units once. The [turn tests](../tests/game.test.mjs) include two consecutive forced locks followed by a +Y clear and release.

### M4 · Release and reconstruction

- [x] Add [release.mjs](../web/core/game/release.mjs) and [rebuild.mjs](../web/core/game/rebuild.mjs). Test [center assignments](../web/core/game/centers.mjs) under a **single** proper rotation of the moving field. Use placement identities, exact cover and real turns to validate joint settlements. Handle crowded starts and interruptions.
- [x] Check all sizes and methods, random misses, the Hold release latch, tied sizes, split and rejoin, a greedy cover failure, either-hand screw origins, bar versus elbow, blocked sole fit and no duplicate units or credits. Exercise search limits without false top-out.

**Verification on December 27, 2026** · The [browser tests](../tests/browser.mjs) play through a whole-I release, split and undo, then eight J/L placements including a +W clear and reconstruction. The [view tests](../tests/game-view.test.mjs) verify intermediate poses independently of the next deal. The [audit](../tools/audit-game-spawns.mjs) replayed all 14,992 stationary targets and the additional either-hand screw cases. For deals with released groups, the game checks all 192 center frames. It searches alternative starts with a work limit and can verify a one-turn joint settlement. It makes no general reachability claim for released groups.

**Test run** · `npm test` passed both reference engine checks and all 115 tests. The full Game, Explorer and Solver browser suite passed using a disposable offline Chrome profile, local test pipe and the browser sandbox disabled for that run. Standard headless Chrome failed during GPU startup on this Windows host. The repository keeps the standard launch flags. The label check now waits for the board resize after switching mobile Solver tabs.

#### Reproduce a clear in the rendered game

Use **Extrinsic**, **All 4D**, only **J/L**, seed **307** and the default clear, gravity and release settings. Use the virtual buttons. Turn **Wide** on only for moves marked Wide. A zero prefix means **Middle**.

| Lock | Turns in order | Score |
| --- | --- | ---: |
| 1 | Wide −W XY+, Wide −Z XW+, +Y XZ+, Wide −X YW+ | 100 |
| 2 | +Y XZ+, Wide +X YW−, 0Z XW+, +X YZ− | 200 |
| 3 | +W XY−, Wide +Y XW−, −X YZ−, 0Y XW−, +X YZ− | 300 |
| 4 | −X YZ−, Wide +Z XW−, Wide −X ZW−, 0Y ZW−, 0X YZ+ | 400 |
| 5 | −X YZ+, −X YZ+, Wide −X ZW+, 0W XY+, −X YZ− | 500 |
| 6 | −X YW+, Wide +Y ZW+, +X YW+, +X YZ+ | 600 |
| 7 | −Y XZ−, +Y XW−, Wide −X ZW+, −X YZ− | 1,200 |
| 8 | −X YZ+, Wide −W XZ+, 0W XY+, −Y XW− | 1,300 |

Lock 7 completes +W. The one surviving unit from placement 5 falls from position 33 to 59 and releases as R1. Lock 8 returns it to the Stack at 77 alongside the new four. Five units remain on the Stack.

### M5 · Both views and controls

- [x] Extend the [scene adapter](../web/view/game-scene.mjs), [game UI](../web/ui/game-views.mjs) and [settings schema](../web/ui/startup-defaults.mjs). Allocate independent profile offsets 4000, 5000 and 6000 and stable game rule IDs. Make IDs searchable with (?) hints. Provide controls for the geometry, tie and priority choices above.
- [x] Extend [browser tests](../tests/browser.mjs). Check agreement across Physical, projection, intermediate folds and +W. Exercise all layer modes, regrips, pointer, touch, keyboard focus, shape previews, retained meshes, independent profiles, split view and 320 px width. Test interrupted animation and failed frame replacement.
- [x] Give the puzzle the full remaining browser area. Keep Build, Hold, five previews and Score together in full and compact HUDs. Keep placement choices available when the turn controls are hidden. Move controls below the puzzle on narrow screens and fit the physical camera to all 16 layouts.

**Testing the game** · Open [Stack It Up](http://127.0.0.1:4174/#game) after `npm start`. Choose Settings → Game rules → New game → Geometry and bag → Set up I practice → Start. Turn −Y ZW+, middle Y ZW−, then +W YZ+. Check the locked I and the next Active markers together, then enable Split Active and Stack (7006) and scrub the fold. Try a regrip to see both fields move together. The [rendering notes](ARCHITECTURE.md#game-rendering) describe the shared positions and independent owners.

| Search in Game settings | Controls |
| --- | --- |
| 4018 / 5018 / 6018 | Active, Released and Stack models |
| 4002 / 5002 / 6002 | Color by piece, shape, projected cell or class |
| 7001 / 7003 / 7006 | Grid opacity, X-ray and Split |
| 7012 / 7018 / 7115 | Map plane, turn button and keyboard layout |
| 8002–8003 / 8008–8012 / 8105 | Bag entries including optional I |
| 8101–8104 | Geometry, priority, automatic chooser and seed |
| 8106 | Allow either screw hand |
| 8110–8112 | Full outer cells, outer shells and middle slices |
| 8120–8125 | Gravity, whole layers, slice triggers, direction, timing and step limit |
| 8130–8136 | Release, sizes, timing and selection |
| 8140–8142 | Connectivity, queue shapes and original shapes |

**Sequencing** · M5 first ran on the M2 turn loop. It now displays live M3 and M4 events. M6 persists the committed session and display profiles separately.

**Verification on December 26, 2026** · `npm test` passed both reference engine checks and 93 tests. The [view tests](../tests/game-view.test.mjs) checked 120 turns in a rotated frame, all 16 physical layouts, overlapping units across the fold, +W, merged planar pieces, screw preview handedness and the transition from Active to a locked I. The [placement audit](STACK_IT_UP_PLACEMENTS.md) passed all 14,992 targets and 4,992 additional screw replays with the opposite draw.

The full Pages browser suite passed for Game, Explorer and Solver. The [seed 15 example](../README.md#play-stack-it-up) locked a right screw from a left draw with either hand enabled, then locked J/L in its crook on turn six. Other checks covered the seven-piece bag, Hold, the 320 px layout, a Physical mouse drag and +W touch gesture, every map plane, a T choice across views and recovery from a forced drawing failure. Normal headless Chrome failed during GPU startup on this Windows host. The successful run used a temporary offline profile with the browser sandbox disabled and local resources served through the test pipe. The repository launch flags are unchanged.

**HUD verification on December 26, 2026** · All 94 tests and the full browser suite passed with the same local browser setup. The browser tests check the queue and turn buttons at 568 × 320 and 320 × 568, the compact desktop title bar, Hold and Undo, all eight labels in both short split fields, the placement chooser and top-out. The 1440 × 900 reference viewport now gives the puzzle 1051 × 798 pixels in full HUD and 1440 × 773 in compact HUD.

### M6 · Rules and recovery

- [x] Add live rules and separate new-game drafts, For Science, Classic releases, bandages and early locks. See [game setup](../web/ui/game-setup.mjs) and [commands](../web/core/game/commands.mjs).
- [x] Isolate the optional Extrinsic 0C in the [game lattice](../web/core/game/lattice.mjs) and add core placement previews, separate middle clear controls, capacity and gravity.
- [x] Add [versioned game files](../web/core/game/session.mjs), [sharing](../web/ui/game-session.mjs), [autosave and recovery](../web/ui/game-storage.mjs) and separate preferences in the [shell](../web/app.mjs).
- [ ] Cancel a draft, edit live rules, reload a tie or top-out, switch workspaces mid-cascade, recover corrupt data and reject incompatible dimensions. Check legacy band locks, all 680 core fits, a blocked core confirmation and reloading a selected preview. Preserve existing saves and profiles.

### M7 · Assistance and release

- [x] Add [one-turn placement hints](../web/core/game/hints.mjs), button highlights, source and destination previews, [player help](../web/index.html) and [mode documentation](../README.md#find-a-placement). Supersede old [worker jobs](../web/hints.worker.mjs) when a turn, game or rule changes and stop the worker on workspace exit.
- [ ] At deployment, verify hints against actual locks, ties, band restrictions, reconstruction and gravity in every view. Check cancellation, disabled hints, large inventories and repeated clears. Run the audit and `npm run check`, including the Pages subpath browser test. Record actual results before marking the game complete.

**Deferred** · Searching the next five queue entries and replaying forecast routes are outside this release.

Run `npm run build` before standalone tests that import `dist/`. Keep the full audit separate from game startup and the short regression suite.

## Reference map

The sibling paths below are relative to `stack-it-up-3d`. They identify behavior to port and do not add build dependencies.

| Behavior | Main game sources |
| --- | --- |
| Placement priority, spawn, Hold, choices, scoring and undo | `crates/puzzle-core/src/engine/{tables,state,game}.rs` |
| Rule validation, clear order, gravity, freedom and reconstruction | `crates/puzzle-core/src/engine/{rules,coordinates,gravity,release,modes}.rs` |
| Queue aliases, setup, live dependencies, HUD and recovery | `web/engine/queue-pieces.js`, `web/ui/{gameplay-settings,session,game-hud}.js`, `web/game/{controller,checkpoint,session}.js` |
| Forecast and regression examples | `web/engine/forecast-search.js`, `tests/{spatial_queue,core_choices,free_queue_planes,gameplay_rules,reconstruction_shapes}.rs` |
