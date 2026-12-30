# Smartcube controls library

The browser app uses the gesture and motion model from Stack It Up 3D revision `95afc3f`. The input modules have no dependency on the 3D engine, a 4D board, browser storage or UI widgets. The Settings preview describes physical face, slice and wide gestures. [Option 5](SMARTCUBE_IMPLEMENTATION_PLAN.md) consumes the same calibrated reports independently to control the puzzle.

## Live puzzle control

[createCellController](../web/input/cell-controller.mjs) accepts the calibrated stream and callbacks for selection, preview, camera deltas and turns. Call `reset(pose)` at entry and after an interruption. The [player](../web/ui/smartcube-player.mjs) manages this lifecycle. The raw path preserves a selector immediately followed by a fast rotation, even when the diagnostic preview sees a wide turn.

The session removes the physical neutral reference and applies the UFR calibration. The angle edited on the small model sets the resting pose for the diagnostic tracker. Gameplay uses the session's relative motion directly. Given the pose at selection `H`, the nearest signed grip `G` and the latest pose `P`, the preview rotation is `G · inverse(H) · P · inverse(G)` in Studio coordinates. This keeps a turn around a face normal on one axis even when the player starts with a slight tilt.

`resolveCell(direction)` uses the current inverse camera mapping. The controller calls `select(cell, direction)` with the board cell for the highlight, preview and command, and the hand direction for the badge. For example, the original Down cell appears above Inner after an inverted inspection. The upper face selects that cell. The turn and its undo leave the camera in place.

The controller snapshots the hand orientation at the face report. Its `preview(delta, ready)` callback receives a continuous XYZW rotation in viewer axes and a provisional quarter-turn match flag. The [turn adapter](../web/core/smartcube-moves.mjs) applies the same signed camera mapping to this rotation and the final command. `execute(input, endpoint)` runs while the preview is still available. The endpoint is the exact viewer quarter turn for a cell twist and is absent for a paired slice. Only a successful workspace refresh takes over the pose.

The endpoint angle is measured from selection. To pass the speed check the hand must cover at least half the minimum travel at the configured speed over a recent interval. At the default 25° tolerance that means at least 32.5° of progress toward a quarter turn, plus reaching the 65°–115° target zone on the correct axis. The sample gap limit is the greater of 400 ms and the duration of a quarter turn at the configured minimum speed (750 ms by default).

## Choosing an input

| Interface | Use |
| --- | --- |
| `smartcube.watch(fn)` | Current connection and calibration state, then updates. |
| `smartcube.subscribe(fn)` | Individual calibrated MOVE and GYRO reports immediately after setup. Includes device notation and timestamps. |
| `smartcube.controls.subscribe(fn)` | One accepted face, slice or wide gesture at a time. Doubles become two quarters. |
| `smartcube.controls.subscribePose(fn)` | Displayed XYZW quaternion, including correction, landing and easing between reports. |
| `smartcube.controls.diagnostics('U')` | Read-only snapshot for the monitor, with a choice of preview face when idle. |
| `smartcube.controls.configure(patch)` | Adjust tuning in memory. The Settings editor also saves its values locally. |

All subscription methods return a cleanup function. Only the status watcher immediately sends current state. The session already feeds the processor. Feeding those reports into the same processor again would duplicate turns.

### Trying the recognizer without a device

Run this example as an ES module from the repository root after a build. It uses the controller’s monotonic capture clock. The output is a single M slice.

```js
import { createSmartcubeControls } from './dist/input/smartcube-controls.mjs';

const controls = createSmartcubeControls();
const unsubscribe = controls.subscribe(({ kind, move }) => console.log(kind, move));
const t = performance.now();
controls.push({ type: 'MOVE', move: 'R', capturedAt: t - 40, cubeTimestamp: 1000 });
controls.push({ type: 'MOVE', move: "L'", capturedAt: t, cubeTimestamp: 1040 });
unsubscribe();
controls.suspend();
```

For gyro replay, call `controls.reset({ pose: [0, 0, 0, 1], at: t })` at neutral. Send GYRO reports containing `pose` relative to neutral, optional `sensorPose`, optional `velocity` as an XYZ object, and `capturedAt` in milliseconds. A velocity-only sample has a null pose. The live session initializes this automatically. See [calibrated reports](ARCHITECTURE.md#bluetooth-smartcube-input).

### Connecting a future command handler

[createSmartcubeControls](../web/input/smartcube-controls.mjs) accepts an `execute(gesture)` callback returning a boolean or a promise of one. To make acceptance depend on a future controller, pass that configured processor as the third argument of `createBluetoothCube(provider, now, controls)` at the app's composition point. Use the same monotonic clock in both. Leave the default handler in place to exercise diagnostics alone.

| Gesture field | Meaning |
| --- | --- |
| `kind` | `face`, `slice` or `wide` |
| `move` | Standard notation in the current corrected grip. Uppercase URFDLB, MES or lowercase wide turns, with an optional apostrophe. |
| `faces` | One or two face turns corrected using the most recently accepted grip. |
| `reports` | Original calibrated input reports with device notation, serial and available timestamps. |
| `received` | Capture time of the first report. |
| `confirmed` | For slices, whether motion also matched the expected endpoint at classification. Timing alone can qualify a pair. |

The [gesture transforms](../web/input/cube-gestures.mjs) use +X toward L, +Y toward U and +Z toward B. R with L′ gives M, U with D′ gives E, and B with F′ gives S. Reversing both directions inverts the slice. A wide gesture uses the opposite outer face, so an R report with a burst becomes lowercase l. All examples start with an uncorrected grip. No W axis has been assigned.

The queue serializes the handler. The preview predicts a new grip immediately. Only a successful result commits that correction before the next gesture is mapped. Rejection or a thrown error drops the waiting commands and restores the committed frame. The queue holds up to 64 waiting commands. Overflow clears waiting input and retains the in-flight result. A destination change calls `smartcube.suspend()` to cancel pending timers, queued input and visual motion and ignore late results. It cannot undo work already performed by the handler.

`controls.animationBacklog` reports playback state, waiting count and oldest age. `controls.animationRate(durationMs)` returns zero when idle or a playback multiplier for catching up. [The scheduling helper](../web/input/animation-timing.mjs) accelerates presentation without dropping logical turns. A renderer can choose its base duration independently.

## Recognition and presentation

The sensor uses left, up and back as its positive directions. The calibration cube, live cube, gyro layers and puzzle use Studio signs. At rest, Right is +X, Up is +Y, and Front is +Z. The opposite faces are Left (−X), Down (−Y) and Back (−Z). The monitor converts each pose and cursor before applying its inspection camera. Raw device quaternion readings retain their original components. Choose **Axis labels** to label one visible layer. Solid dots mark positive ends, hollow dots mark negative ends, and dashed lines recede from the viewer.

[Pairing](../web/input/slice-pairing.mjs) compares device timestamps first. It otherwise requires positive local capture intervals. The capture window also bounds batched reports. Recovered reports with null local timestamps need device timing for slices and cannot start wide gestures. A duplicate delivery time alone cannot establish a pair.

A rise in device velocity level or angular speed estimated from successive fresh poses may precede or follow a live face report. Each burst is consumed once. Slice priority lasts through the slice window even when the wide signal arrives first. A single face may wait for the longer enabled window. A double or unrelated face flushes a waiting face. A turn-only connection never waits for a wide gesture. Set both windows to zero for separate face reports in the corrected grip.

[The tracker](../web/input/gyro-tracker.mjs) keeps continuous drift correction separate from discrete grip correction. The recognizer always uses the unfiltered relative pose. The tracker can keep a landing steady and cancel momentum from a late report. A [damped angular spring](../web/input/gyro-smoothing.mjs) limits acceleration and speed. Gesture returns follow the shortest arc with independent tightness. An optional `present(pose)` callback or a pose subscription receives display frames.

[Neutral correction](../web/input/gyro-neutral.mjs) searches all 24 rotations of the chosen resting angle, including roll. The nearest target must stay inside the zone and below the motion cutoff for the requested dwell. A target change, rapid movement or sample gap over 250 ms restarts the dwell. Disabling correction preserves the learned offset. Gyro reset preserves accepted grip corrections. UFR reset changes the face basis and clears discrete corrections. Full calibration and disconnect start fresh.

## Shared tuning

The [schema](../web/input/smartcube-tuning.mjs) carries the 3D startup values and slider limits. Studio saves only this tuning under `packing-studio-4d.bluetooth.controls.v1`. Pairing, poses, queues, the inspection angle and visible layers are transient.

| ID | Key | Default | Range |
| --- | --- | --- | --- |
| 13002 | sliceWindow | 125 ms | 0–150 ms |
| 13003 | wideWindow | 250 ms | 0–500 ms |
| 13004 | wideSensitivity | 3 | 1–5 |
| 13005 | gestureTolerance | 25° | 1–45° |
| 13006 | smoothing | On | On / off |
| 13007 | tightness | 4× | 1–8× |
| 13008 | returnTightness | 4× | 1–8× |
| 13009 | response | 180 ms | 10–500 ms |
| 13010 | speed | 250°/s | 30–720°/s |
| 13011 | acceleration | 2,000°/s² | 100–6,000°/s² |
| 13012 | autocompensate | On | On / off |
| 13013 | neutralTolerance | 10° | 0–30° |
| 13014 | neutralCutoff | 6°/s | 1–90°/s |
| 13015 | neutralDelay | 0 ms | 0–1,000 ms |
| 13016 | neutralSpeed | 4× | 0.25–20× |
| 13017 | controlPuzzle | On | On / off |
| 13018 | moveSpeed | 120°/s | 30–720°/s |
| 13019 | moveTolerance | 25° | 5–40° |

Each sensitivity level lowers the required rise by one device level or 100°/s. At level 3 the thresholds are 3 levels and 300°/s. Slice return tolerance affects the preview only. The common autocompensation switch applies to both inspection and the diagnostic grip. Only a selected cell can turn. The minimum move speed uses unsmoothed pose changes, independently of the display speed limit.

## Verification

Run `npm test` for the device, gesture, queue and motion suites. Run `npm run test:browser` after building for the simulated Bluetooth notifications, monitor controls, mobile layout and workspace changes. On physical hardware, compare single and rapid turns in both directions, regrips without turns, opposite-face pairs, stationary drift, resets and reconnects. The [monitor](../web/ui/gyro-monitor.mjs) shows the same thresholds and orientations used by the processor.
