# Stack It Up 4D placement study

[Implementation plan](STACK_IT_UP_PLAN.md) · [Reproduce the experiment](../tools/audit-game-spawns.mjs) · [Studio shape rules](ARCHITECTURE.md#shape-rules)

**A player can make every tested placement the only match on its finishing turn.** For each piece and rule, the experiment starts every route from the same dispersed inventory. T and Branch also have routes that finish with two matches. Let the player keep turning in that situation. There is no need to interrupt every tie with a mandatory picker.

The result covers a fixed Stack with temporary overlap allowed, no released groups and Active-only outer and middle turns. It is constructive. The script found and replayed a route for **every target**, with at most six quarter turns in the routes it found. Six is an upper bound from these starts. The search does not establish shortest paths.

## What the minimum means

A **footprint** is a set of four different positions, even when those positions appear on several projected cells. A **composition** counts positions in Studio order **4C, 3C, 2C, 1C**. For example, `0211` needs two 3C, one 2C and one 1C. A **spawn** can supply more than four. It loses its unused units at lock.

- **One preselected composition** always needs four. The player would have to choose a composition up front or accept a smaller set of possible placements.
- **All placements from one deal** require the maximum of each column across the allowed footprints. Each layer rotation preserves the count of nonzero coordinates of every unit. Losing even one unit from that vector excludes at least one footprint. The route checks below establish sufficiency as well as this lower bound.
- **A partly filled static Stack** can use the same calculation on the remaining geometric fits. For example, if only `0211` and `0031` T placements remain, `0231` supplies both with six units. If only `0211` remains, use four. A single remaining *footprint* is a separate forced-lock case. Many different footprints can share a composition.

### All 80 playable positions

Each count after × is a number of distinct footprints. **Shared** splits each row by the number of signed boundary cells common to all four positions, in order **two / one / none**. Two means a 3×3 square at the intersection of two cells, one means elsewhere within a cell and none means across cells. Classify this on the original grid, even when a seam changes the shape name. The last column is the longest verified route from the listed inventory.

| Rule | Shape | Fits | Compositions × fits | Shared | Minimum active | Turns ≤ |
| --- | --- | ---: | --- | --- | --- | ---: |
| Extrinsic | O | 192 | 0121×96, 1210×96 | 96/96/0 | `1221` = 6 | 6 |
| Extrinsic | T | 384 | 0031×96, 0211×96, 0310×96, 2110×96 | 192/192/0 | `2331` = 9 | 5 |
| Extrinsic | J/L | 816 | 0022×48, 0121×192, 0220×192, 1210×192, 2200×192 | 384/384/48 | `2222` = 8 | 6 |
| Extrinsic | S/Z | 384 | 0121×192, 1210×192 | 192/192/0 | `1221` = 6 | 6 |
| Extrinsic | Branch | 640 | 0031×64, 0112×96, 0130×32, 0211×192, 1120×192, 1300×64 | 0/512/128 | `1332` = 9 | 6 |
| Extrinsic | Screw | 1,920 | 0022×192, 0121×576, 0220×384, 1111×384, 1210×384 | 0/1,536/384 | `1222` = 7 | 6 |
| Extrinsic | I | 0 | No axis has four positions | — | Unavailable | — |
| Intrinsic | O | 192 | 0121×96, 1210×96 | 96/96/0 | `1221` = 6 | 6 |
| Intrinsic | T | 480 | 0031×96, 0112×96, 0211×96, 0310×96, 2110×96 | 192/192/96 | `2332` = 10 | 6 |
| Intrinsic | J/L | 960 | 0022×192, 0121×192, 0220×192, 1210×192, 2200×192 | 384/384/192 | `2222` = 8 | 6 |
| Intrinsic | S/Z | 576 | 0121×384, 1210×192 | 192/192/192 | `1221` = 6 | 6 |
| Intrinsic | Branch | 544 | 0031×64, 0130×32, 0211×192, 1120×192, 1300×64 | 0/512/32 | `1331` = 8 | 6 |
| Intrinsic | Screw | 1,536 | 0121×384, 0220×384, 1111×384, 1210×384 | 0/1,536/0 | `1221` = 6 | 6 |
| Intrinsic | I | 48 | 0022×48 | 0/0/48 | `0022` = 4 | 4 |
| Unfoldable | O | 192 | 0121×96, 1210×96 | 96/96/0 | `1221` = 6 | 6 |
| Unfoldable | T | 768 | 0031×96, 0112×96, 0130×32, 0211×96, 0310×96, 1120×192, 1300×64, 2110×96 | 192/448/128 | `2332` = 10 | 6 |
| Unfoldable | J/L | 1,920 | 0022×192, 0121×384, 0220×576, 1210×576, 2200×192 | 384/1,152/384 | `2222` = 8 | 6 |
| Unfoldable | S/Z | 960 | 0121×384, 1210×576 | 192/576/192 | `1221` = 6 | 6 |
| Unfoldable | Branch | 512 | 0031×64, 0211×192, 1120×192, 1300×64 | 0/512/0 | `1331` = 8 | 6 |
| Unfoldable | Screw | 1,536 | 0121×384, 0220×384, 1111×384, 1210×384 | 0/1,536/0 | `1221` = 6 | 6 |
| Unfoldable | I | 432 | 0022×48, 0220×192, 2200×192 | 192/192/48 | `2222` = 8 | 6 |

[`shapeOptions`](../web/core/shapes.mjs) gives 4,336 readings for Extrinsic, 4,336 for Intrinsic and 6,320 for Unfoldable. These are **14,992 rule, shape and footprint combinations on the same 4,336 physical sets**. An Unfoldable footprint can qualify for more than one queue request. Count it once for the requested shape, including when several seams give that reading.

### Smaller inventories for restricted placements

These counts use the same maxima after filtering by shared cell membership. They show the tradeoff behind Classic priority. For example, six units supply every T on a 3×3 face. A player who can also build T through the middle of a cell needs three more.

| Request | On 3×3 faces only | Anywhere within one cell | Across cells only, Extrinsic / Intrinsic / Unfoldable |
| --- | --- | --- | --- |
| O | `1210` = 4 | `1221` = 6 | — / — / — |
| T | `2310` = 6 | `2331` = 9 | — / `0112` = 4 / `0132` = 6 |
| J/L | `2210` = 5 | `2221` = 7 | `0022` = 4 / `0022` = 4 / `0122` = 5 |
| S/Z | `1210` = 4 | `1221` = 6 | — / `0121` = 4 / `0121` = 4 |
| Branch | — | `1331` = 8 | `0132` = 6 / `0130` = 4 / — |
| Screw | — | `1221` = 6 | `0122` = 5 / — / — |
| I | `2200` = 4, Unfoldable only | `2220` = 6, Unfoldable only | — / `0022` = 4 / `0022` = 4 |

Within one cell includes the 3×3 faces. A dash means there is no such footprint. Classic priority keeps all surface placements for Branch and Screw, so those two requests still use the full inventory unless the Stack rules out a composition.

### Planar pairs and screw handedness

A half-turn around a line in a planar piece's plane can turn it over inside one 3D cell. J/L and S/Z therefore each have one bag entry, one appearance and one set of legal placements. The player can lock either orientation directly.

| Request | Extrinsic fits | Intrinsic fits | Unfoldable fits |
| --- | ---: | ---: | ---: |
| J/L | 816 | 960 | 1,920 |
| S/Z | 384 | 576 | 960 |
| Right screw (D) | 960 | 768 | 768 |
| Left screw (F) | 960 | 768 | 768 |
| Either screw hand | 1,920 | 1,536 | 1,536 |

A screw spans three axes. The game reads its three consecutive steps in the original Stack frame, retaining the varying axes in X, Y, Z, W order. The determinant of the steps is positive for right and negative for left. Starting at the opposite end reverses both the order and the sign of all three steps, leaving the result unchanged. Each hand accounts for half of every screw composition, so allowing either hand requires the same inventory.

**Within one cell**, a rigid twist preserves the hand. **Through the fourth dimension**, an intact screw can turn over. Take a screw in +W starting at (0, 0, 0, 1) with steps +X, +Y, +Z. Two `wide +Y XW+` quarter-turns carry all four units together. The half-turn negates X and W, moving the screw to −W with steps −X, +Y, +Z. All six distances stay the same while the sign changes. This example transforms the geometry of a screw. Once it locks, the Stack keeps its recorded hand through Active turns, camera changes and regrips.

The [turn tests](../tests/game-catalog.test.mjs) cover all 1,536 single-cell screws under each geometry. All 9,216 ordinary cell twists preserved the hand. Of the 36,864 wide turns carrying a complete single-cell screw, 9,216 reversed the sign in the Stack frame. These counts are per geometry.

**Allow either screw hand** (8106) is off by default. With it on, each checked screw still contributes one draw to the bag. Both draws accept the union of the two hands for spawning, forced placements, matching and top-out. The Stack records the hand built and retains the original draw separately.

## Why the centers matter

An outer cell turn fixes its own 1C at the axis of rotation. All other centers lie outside that cell. All 48 such turns and every physical twist in Studio fix all eight centers in the original frame. [`turnLayers`](../web/core/keyboard.mjs) handles a middle turn by rotating the display frame and undoing the omitted outer layers. Sharing that frame with Stack would erase the relative center movement.

For the game, apply that resulting transform to **Active and released units only**. A middle turn normal to Y in the ZW plane can then move the ±Z and ±W centers while the Stack stays put. The 24 directed middle turns generate signed quarter rotations on the centers. A center can reach all eight locations. Two centers move as a rigid pair, so perpendicular pairs can reach all 24 perpendicular pairs and can never become opposite. No noncentral connected four-set contains opposite centers or more than two centers. The audit checks this across every footprint.

### The straight I

For Intrinsic I, choose a perpendicular pair of 1C units and two of the 24 2C units. That gives `24 × C(24,2) = 6,624` unordered states. Exactly 48 are already straight. The audit explores from one separated start, stopping expansion on the first I along each path.

| Actions | States reached | Unassembled | No touching pair | Different I finishes |
| --- | ---: | ---: | ---: | ---: |
| Outer turns, fixed center pair | 276 | 274 | 78 | 2 |
| Outer and relative middle turns | 6,624 | 6,576 | 1,872 | 48 |

**Separation is possible even with fixed centers.** Moving the centers is what gives one deal every destination. The full search also reaches every unassembled state without passing through an I. Since moves are reversible, any of those starts can reach all 48 targets. Unfoldable adds two more compositions and needs eight units for full choice. Extrinsic cannot fit a straight I, even with the core.

In the examples below positions are zero-based `puzzle.pts` indices. The first two characters of a move specify its layer. `0Y` means Y = 0. The next two specify the rotation plane and the last sign gives its direction. A positive XY turn sends (x, y) to (−y, x).

| Step | Active indices in unit order | Result |
| --- | --- | --- |
| Spawn | 13, 31, 45, 69 | Centers −W, −Z and two isolated 2C units |
| `-Y ZW+` | 13, 31, 63, 69 | No I |
| `0Y ZW-` | 31, 66, 63, 69 | Centers now −Z, +W. No I |
| `+W YZ+` | 31, 66, 57, 75 | Sole Intrinsic I across the seam |

## Two valid T or Branch placements

Different interpretations of one footprint should never trigger a picker. Two *different* footprints can still fit. The audit tests every unordered pair for whether its union fits the inventory, excluding opposite centers. These are counts of compatible pairs. They do not measure how often a player sees a tie.

| Piece | Extrinsic | Intrinsic | Unfoldable |
| --- | ---: | ---: | ---: |
| T | 13,344 | 27,936 | 82,272 |
| Branch | 72,496 | 45,376 | 44,224 |
| I | Unavailable | 0 | 9,216 |

Here are two actual first-match ties from the Extrinsic starts below. Every earlier position has zero matches. Each continuation leaves exactly the indicated footprint. The code replays both continuations independently.

| Piece | Turns to the tie | Desired four | Continue with |
| --- | --- | --- | --- |
| T | `+X ZW+`, `-W XZ+`, `-Z XY-`, `0Y ZW+`, `+Z XW+` | 65, 71, 74, 77 | `0Z XW-` |
| T | Same tie | 62, 65, 68, 74 | `0Y XW-`, `+Z XW+` |
| Branch | `-W XY+`, `+W XZ+`, `-X YW-`, `-W XZ+` | 1, 4, 13, 31 | `+Y XZ+` |
| Branch | Same tie | 4, 7, 13, 31 | `-Y XZ+` |

In the second T case, **none of the 120 directed outer, middle or wide quarter turns** leaves just the desired footprint in one move. The first continuation turn temporarily breaks both. On a static field a player who reaches a tie without locking can always reverse the moves to the spawn, then use a verified route to the desired four. Preserve the ability to undo or keep turning, even when no single-turn hint succeeds.

## How to generate the starts

The search maximizes the minimum squared 4D distance between any two active units, then the sum of all squared pair distances, following the 3D game's priority. It fixes the first center or perpendicular pair by rotational symmetry. On the 80-position board these are the only eight full inventories needed.

| Inventory | Ordered seed positions | Min distance² | Sum of distance² |
| --- | --- | ---: | ---: |
| `0022` | 13, 31, 45, 69 | 2 | 24 |
| `1221` | 13, 28, 34, 18, 58, 78 | 3 | 89 |
| `1222` | 13, 31, 36, 38, 6, 76, 78 | 2 | 112 |
| `1331` | 13, 28, 34, 45, 24, 52, 56, 64 | 3 | 160 |
| `1332` | 13, 31, 36, 38, 41, 0, 17, 76, 78 | 2 | 188 |
| `2222` | 13, 31, 36, 38, 0, 77, 52, 70 | 2 | 160 |
| `2331` | 13, 28, 34, 47, 20, 26, 58, 62, 68 | 3 | 216 |
| `2332` | 13, 31, 36, 38, 41, 0, 8, 52, 72, 78 | 2 | 249 |

1. For each target composition, designate the **first** required units of each class in the ordered seed. Search with outer and middle moves. Move the entire inventory and test every possible four-unit match, including spares. Stop branches that lock too early.
2. To keep the search small, expand one surviving full example per position of the designated four. This pruning could miss paths. For each target the script requires success, replays the path from scratch, scans the full catalog at every step, and verifies that the designated four make the only final match. No inference from a search timeout is needed.
3. **Trim a spawn safely.** Take maxima over surviving targets and keep that many units from the beginning of each class. Every retained target still has its designated four. Removing extras cannot create a new four-unit subset. A fixed Stack can only disqualify matches if temporary overlap is allowed. An unblocked target thus retains its route, even when some unused units overlap Stack at lock.
4. **Vary the deal.** Rotate the ordered seed by any of Studio's 192 proper rotations before trimming. The full geometric families are closed under these rotations and the turns transform with them. For a specific screw hand, use the route for the inverse-rotated target in the combined family, then rotate it back. Restricting the final hand cannot introduce an earlier match.

The proof covers these seeds and their ordered reductions. Arbitrary shuffles, released-group constraints, bandages, a moving Stack, extra physical-fit requirements or restricted inputs need separate validation. In particular, a released 1C pair shares the same center rotation as Active. Treating these centers as independently movable can produce an impossible joint target.

### If the 3D core is retained

The normal Studio lattice omits the origin. The optional [Virtual core](../web/core/game/lattice.mjs) adds a fixed 0C and grows only the connected four-sets that contain it. The 680 extra Extrinsic footprints divide into 24 O, 48 T, 48 J/L, 48 S/Z, 128 Branch and 384 Screw. Every layer turn fixes the 0C, which has no sticker. Some of these sets need three centers or an opposite pair. Game offers a separate fallback with previews when ordinary fits run out. The ordinary seed proof and surface interpretations do not extend to those sets.

## Reproduce

From the repository root with Node 22 or newer, run

```powershell
npm run build
node tools/audit-game-spawns.mjs
```

The script uses the built geometry, shape classifier and keyboard layer transforms. It checks every map against direct coordinate rotation, counts the inventories, tests both center action sets, verifies the example ties and replays all 14,992 finishes. It never searches complete 20-piece packings. Keep it offline and run it when placement rules change.

Use `node tools/audit-game-spawns.mjs --verify-game` to compare the [game core](ARCHITECTURE.md#stack-it-up-game-core) with this study. The search generates every route independently. The extra check compares all 120 permutations and the ordered starts, then replays all 14,992 targets through the game commands. It repeats the 4,992 screw routes with the opposite draw and either hand allowed. Each replay must avoid any earlier lock or tie and end in one 100-point lock with the exact final positions, piece and draw origin.
