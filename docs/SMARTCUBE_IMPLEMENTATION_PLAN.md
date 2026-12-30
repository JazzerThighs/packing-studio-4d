# Smartcube implementation plan

**Option 5 is the first playable layout.** One completed face turn selects a cell. The next whole-cube quarter turn or paired slice makes one move, then the hand is free to inspect the puzzle again. Start with no selection. The other four layouts are design candidates.

## Inputs and coverage

The controller has a gyroscope and six face detectors. Only completed turns register. None of the layouts requires sensing a partial turn, squeezing the cube or holding a face at an angle. Use calibrated U, F and R to name the faces. A prime reverses a rotation. A reported double counts as two completed quarter turns.

| Goal | Coverage |
| --- | --- |
| Turn Inner or Outer | X, Y, Z and their inverses |
| Turn Left, Right, Up, Down, Front and Back | The same six directions on each cell |
| Move a neighbor to Inner | Six existing puzzle regrips, named Gyro-Left through Gyro-Back |
| Move 1C centers | Four middle layers, each with three local axes and two directions |

A **hand rotation** changes the orientation measured by the gyro. A **puzzle regrip** such as `Gyro-Right` moves Right into Inner. These operations have different effects. Option 5 uses the hand rotation for inspection or a single twist. Keep puzzle regrips on the existing controls, including a side grip and Space, until a separate smartcube binding is chosen. Do not assign this operation to the second face turn. That gesture selects Inner.

## Option 5 — select a cell, then rotate the cube

### Selection and inspection

| Starting state | Input | Result |
| --- | --- | --- |
| Inspecting | Rotate the whole smartcube at any speed | Orbit the camera. No puzzle move. |
| Inspecting | Turn the face currently at left, right, top, bottom, front or back in either direction | Select that directional cell and hold the camera still. Gather split Physical cells. |
| Side selected | Same face again, either direction | Select Inner. |
| Inner selected | Third turn of the same face | Select Outer. |
| Outer selected | Fourth turn of the same face | Clear the selection and resume inspection without a move. |
| Any cell selected | Different face | Select its directional cell and restart the count at one. |
| Selected | Tilt or pause partway through a turn | Preview the cell in the hand’s orientation. Keep the board and history unchanged. |
| Selected | One deliberate X, Y, Z or inverse | Attempt one twist on the selected cell. Return to inspection. |
| Selected | M, E, S or inverse | Attempt one middle-layer turn for the selected grip. Return to inspection. |
| Inspecting | Paired slice | Leave the puzzle and selection unchanged. |
| Selected | Escape or tap the badge | Clear the selection without moving. |

Examples assume the front of Inner faces the player and Up is at the top.

| Input | Result |
| --- | --- |
| `R x` | Right X |
| `R R′ y` | Inner Y |
| `R F z′` | Front Z′ |
| `R U U z` | Inner Z |
| `U U U x′` | Outer X′ |
| `U U′ U U′` | Return to inspection without a move |
| `U U U F x` | Front X |
| `R M` | Middle X, turning like local X′ |
| `F F S` | Middle W, turning like local Z |

Selection has no timeout. A valid slice pair, such as R and L′ within 125 ms at the default setting, takes priority over two individual selectors. Show the selected cell with the existing outline and a cancel button on the editable view. A held endpoint never repeats a turn. A rejected gesture clears the selection and leaves the puzzle history untouched. Returning to inspection starts at the hand’s current pose. The swing that made the move should not also rotate the camera.

### Camera and slice directions

At the face report, take the nearest of the 24 proper hand orientations. The calibrated detector now gives a direction in the player's grip. A cube without gyro poses keeps the calibrated assignments. Repeating a detector still cycles through Inner, Outer and cancellation. A slice uses the grip at selection for both reports, even if its core motion arrives first.

Use the inverse of the closest camera orientation to map that direction to a puzzle cell. Use the same camera axes for the preview, twist and middle layer. At the front, x turns like R, y like U and z like F. The cell’s local frame substitutes signed W where appropriate.

| Starting from the home view | Direction on the badge | Cell highlighted and turned |
| --- | --- | --- |
| Inspect upside down around X, then turn the original D face | Up | Down (−Y), now above Inner |
| Complete an x twist with the camera held still, then turn the original F face | Up | Up (+Y) |
| Select the same face twice or three times from any angle | Inner or Outer | Inner or Outer |

| Hand motion | Front-facing equivalent | Paired slice | Completed face reports in either order | Slice sense |
| --- | --- | --- | --- | --- |
| x / x′ | I / K | M | R and L′ | Like L, x′ |
| y / y′ | J / L | E | U and D′ | Like D, y′ |
| z / z′ | O / U | S | B and F′ | Like F, z |

Reverse both reports for a prime slice. A slice selects layer 2 of the current grip. Opposite grips address the same middle layer, with handedness supplied by the local frame. Each middle quarter turn cycles four 1C positions and carries the other members of that slice.

| Grip | Middle layer |
| --- | --- |
| Left or Right | X = 0 |
| Down or Up | Y = 0 |
| Back or Front | Z = 0 |
| Inner or Outer | W = 0 |

Use the 4D projection or **Allow all 4D turns in Physical** for all 48 directed cell twists and 24 directed middle turns. Restricted Physical retains its available axes, half turns and fin preparation. Outer supports X and X′ in restricted Physical. Refuse an unavailable slice with a hint instead of silently turning the outside layer.

### Recognition and tuning

1. Receive live calibrated moves and poses from the [Bluetooth session](../web/input/bluetooth-cube.mjs). Ignore calibration, recovered history and velocity-only samples for move recognition.
2. Feed face reports to the [slice pairing window](../web/input/slice-pairing.mjs) with wide detection off. Buffer motion during a possible pair. If it resolves to one face, process the motion from the pose at that face. If a pair arrives, use the selection from before the pair. A core rotation can precede the slice reports, so give the pair priority over a provisional gyro turn too.
3. With no selection, use the [gyro tracker](../web/input/gyro-tracker.mjs) to orbit from the neutral-relative sensor readings. While selected, express the raw change from the selector pose in the held axes. Keep the initial alignment fixed throughout the preview and recognition. Check the speed of the approach separately. Slow starts and pauses keep their angle. A stale sample gap starts a fresh measurement.
4. Send one [displayed turn](../web/core/smartcube-moves.mjs) to the active workspace. Preserve its undo, animation, bandaging, placement and validation rules. The game changes the moving field. Solver edits Start A only. Painter edits the draft. Explorer edits the current packing.
5. Cancel pending gestures on workspace changes, dialogs, hidden pages, calibration and disconnect. Keep the Bluetooth session and its independent 3D gesture monitor available through navigation. Disable puzzle control to use diagnostics alone.

### Live cell preview

In Physical, Up, Down, Front and Back gather their strips on selection. Outer gathers its plates in a fixed vertical lane so changing direction does not move the pivot. Left, Right and Inner already occupy complete blocks. The [preview](../web/view/cell-preview.mjs) rotates the block freely, keeping the moving grid and fragments together in Game. In projection the same hand motion rotates the signed local coordinates, including the +W inset. An available ring shows a clear single-axis tilt and marks a provisional match while the slice window closes.

The workspace still owns each move. A successful twist continues from the last preview frame, completes any unfinished Gather and rotation, then seats the destination slots. A restricted half turn finishes its 180° arc and any required fin flip. Cancellation and rejection return the cell to its original slots. A paired slice releases the preview and plays the usual middle-layer command. With animation disabled or reduced motion requested, the grip and landing appear immediately and the hand can still steer the preview.

Open **Settings → Controls & camera → Bluetooth smartcube → Gesture & gyro tuning**. Try a slow inspection and a comfortable quarter turn while watching the live and peak speeds. Settings suspends puzzle control. The defaults below are starting points for device testing.

| Setting | Default | What to adjust |
| --- | --- | --- |
| Control the puzzle with a smartcube (13017) | On | Turn off to use the monitor alone. |
| Minimum gyro move speed (13018) | 120°/s | Raise it if slow regrips trigger moves. Lower it for gentler turns. |
| Gyro quarter-turn tolerance (13019) | 25° | Raise it if the hand stops short. Lower it for stricter axis alignment. |
| Slice pairing window (13002) | 125 ms | Increase for staggered slice reports. Decrease to shorten the wait for a single face or gyro turn. Zero disables pairing. |
| Neutral motion cutoff (13014) | 6°/s | Keep it above resting jitter and below deliberate movement. The camera caps correction at the move threshold. |
| Neutral zone, delay and speed (13013, 13015, 13016) | 10°, 0 ms, 4× | Tune how readily a resting grip realigns. |

The interval between the two speed thresholds leaves room to move slowly without a twist or new drift correction. The maximum display speed (13010) limits only the eased camera. The [controls library](SMARTCUBE_CONTROLS.md) lists the remaining smoothing, diagnostic and wide-turn settings.

## Other layouts to evaluate

### Option 1 — tilt selects the cell

| Pose | Cell |
| --- | --- |
| Neutral | Inner |
| Yaw left / right | Left / Right |
| Pitch up / down | Up / Down |
| Roll clockwise / counterclockwise | Front / Back |

Use R/L for the X directions, U/D for Y and F/B for Z. A prime reverses the direction. M/E/S turn the selected middle layer. A matching wide turn promotes its side to Inner. Several twists on one cell are inexpensive, but holding a tilt can tire the wrist and uses the same motion as inspection.

### Option 2 — tilt selects the axis

| Pose | Completed face turn |
| --- | --- |
| Neutral | R/L, U/D and F/B turn Inner about X, Y and Z in opposite directions. |
| Pitch forward | Turn the named cell about local X. |
| Yaw right | Turn the named cell about local Y. |
| Roll clockwise | Turn the named cell about local Z. |
| Roll counterclockwise | Regrip the named cell into Inner. |

Primes reverse twists. In neutral, M/E/S address Middle W about X/Y/Z. In an X, Y or Z pose, M/E/S address Middle X/Y/Z respectively, about the chosen axis. This covers all twelve middle combinations before inversion. Reserve pitch back and yaw left for future bindings. The layout gives quick direct turns but leaves less room for a free camera.

For either tilt layout, start experiments with a neutral range of 0–12°, activation at 20–35°, release below 12° and a stable pose for 50–80 ms. Show the pending selection and use the pose just before the face report so a wrist flick during the turn does not change it. These are proposed tilt settings only.

### Option 3 — wide turns select the next command

Ordinary turns control Inner. A clockwise wide turn selects its cell for one command. A prime wide turn brings the side into Inner. Consider an optional persistent selection for long sequences.

| Sequence | Result |
| --- | --- |
| `Rw U` | Right Y |
| `Fw R` | Front X |
| `Dw F′` | Down Z′ |
| `Rw M` | Middle X about X, in the M direction |
| `Rw′` | Bring Right into Inner |

This keeps the camera free between commands. It depends on the cube reporting a reliable burst near the face event. Evaluate the wide window and sensitivity on each device before choosing this layout.

### Option 4 — deterministic face prefixes

| Prefix | Selection |
| --- | --- |
| L / L′ | Left / Right |
| D / D′ | Down / Up |
| B / B′ | Back / Front |
| L2 / D2 / B2 | Middle X / Y / Z |
| L D | Middle W |

R, U and F apply X, Y and Z, with primes for inverse turns. Without a prefix they act on Inner. A selector followed by its inverse brings the selected cell into Inner, for example `L L′` for Left, `L′ L` for Right and `D′ D` for Up. Resolve prefixes by sequence, independent of timing. This gives the gyro entirely to the camera and also suits a turns-only device. The tradeoff is memorizing prefixes and making more turns.

## Delivery and verification

| Stage | Work | Exit check |
| --- | --- | --- |
| Shared foundation | Bluetooth, calibration, drift, timing and diagnostic models | Replay face, gyro, slice and wide reports independently of the puzzle. |
| First playable layout | Option 5 recognizer, camera, selector, tuning and workspace adapters | Exercise all cells and signed axes, all middle permutations and inverses, camera-only motion and single-step undo. |
| Device validation | Compare slow and fast turns, repeated selectors, weak signals, rapid slices, returning hands and different grips | Record misses, accidental actions and delay. Adjust defaults only after hardware trials. |
| Later layouts | Evaluate Options 1–4 and a separate neighbor-to-Inner binding | Compare input count, comfort, accuracy, camera freedom and timing dependence with the same solve sequences. |

Run `npm test` for deterministic replay and permutation coverage. Run `npm run test:browser` after building for the simulated Bluetooth connection, settings, workspace changes and undo. Repeat with an actual cube before treating the thresholds as calibrated for a particular model.
