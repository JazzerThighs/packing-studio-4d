import { axisAngle, distance, identity, inverse, multiply } from './cube-math.mjs';
import { gripRotations } from './cube-calibration.mjs';
import { correctedFace, faceMoves, pairedSlice } from './cube-gestures.mjs';
import { createSlicePairing } from './slice-pairing.mjs';
import { createGyroTracker } from './gyro-tracker.mjs';
import { smartcubeTuning } from './smartcube-tuning.mjs';

const cells = { L: 'Left', R: 'Right', U: 'Up', D: 'Down', F: 'Front', B: 'Back' };
const rad = Math.PI / 180;
// A quiet device can send a whole, still-fast-enough quarter in one
// report. Keep the normal packet allowance even at high speed settings.
const sampleGap = (speed) => Math.max(400, 90000 / speed);
// The sensor's positive axes point left, up and back. Studio uses right,
// up and front. A clockwise x, y or z is a negative right-handed rotation.
const viewer = ([x, y, z, w]) => [-x, y, -z, w];
const relative = (pose, start) => multiply(pose, inverse(start));
const quarters = [0, 1, 2].flatMap((axis) =>
  [1, -1].map((direction) => ({
    axis,
    direction,
    pose: axisAngle(
      [0, 1, 2].map((i) => Number(i === axis)),
      (-direction * Math.PI) / 2,
    ),
  })),
);

// The calibrated pose maps detector normals into the player's current grip.
// Snap the entire frame at the face report, never each normal independently.
// correctedFace takes the inverse transform in the sensor convention.
function faceFrame(pose) {
  if (!pose) return identity;
  const sensor = viewer(pose);
  let best = identity, error = distance(sensor, identity);
  for (const q of gripRotations) {
    const angle = distance(sensor, q);
    if (angle < error - 1e-9) {
      best = q;
      error = angle;
    }
  }
  return inverse(best);
}

function angularSpeed(a, b, elapsed) {
  return ((distance(a, b) / rad) * 1000) / Math.max(16, elapsed);
}

// Accumulate high-frequency samples over at least one frame. Timing every
// 5 ms report as a separate 16 ms motion would understate the player's speed.
// A whole quarter delivered in a single Bluetooth batch still registers.
export function motionSample(last, pose, at, moveSpeed = 120) {
  const dt = at - last?.at;
  if (!(dt >= 0 && dt <= sampleGap(moveSpeed))) return { reference: { pose, at }, speed: null };
  return { reference: dt < 16 ? last : { pose, at }, speed: angularSpeed(last.pose, pose, dt) };
}

// Option 5 consumes the calibrated stream before the diagnostic processor's
// wide-turn classifier and grip correction. A fast rotation after R belongs
// to the selected cell, even when a 3D processor would call it a wide turn.
export function createCellController({
  settings: initial,
  grip = identity,
  select,
  preview = () => {},
  execute,
  orbit,
  available = () => true,
  now = () => performance.now(),
  setTimer = setTimeout,
  cancelTimer = clearTimeout,
  ...options
}) {
  const settings = smartcubeTuning(initial);
  const anchor = viewer(grip);
  const gap = sampleGap(settings.moveSpeed);
  const minTravel = (90 - settings.moveTolerance) / 2;
  // Even when the two sliders overlap, move-speed motion cannot teach drift.
  settings.neutralCutoff = Math.min(settings.neutralCutoff, settings.moveSpeed);
  let cell = null,
    selector = null,
    landing,
    latest,
    origin,
    displayed,
    frame,
    home,
    travel,
    lastAt,
    candidate,
    timer;
  let buffered = [];
  const camera = createGyroTracker({
    ...options,
    settings,
    now,
    setTimer,
    cancelTimer,
    present(pose) {
      if (displayed && distance(pose, displayed) > 1e-7 && available()) orbit(relative(pose, displayed));
      displayed = pose;
    },
  });
  const pairing = createSlicePairing({
    now,
    setTimer,
    cancelTimer,
    windowMs: () => settings.sliceWindow,
    emit: resolve,
  });

  function clearMotion() {
    landing = undefined;
    cancelTimer(timer);
    candidate = timer = home = travel = lastAt = undefined;
    camera.suspend(identity);
  }
  function inspect(start = latest) {
    clearMotion();
    origin = start;
    displayed = undefined;
    camera.reset({ kind: 'full', pose: identity, grip: anchor }, identity);
    if (cell) select(null);
    selector = cell = frame = null;
  }
  function look(pose, at) {
    origin ??= pose;
    camera.measure({ pose: relative(pose, origin), sensorPose: pose, capturedAt: at });
    camera.update(true);
  }
  function reset(pose) {
    pairing.clear();
    buffered = [];
    latest = pose && viewer(pose);
    inspect();
  }
  function commit({ axis, direction, pose }, layers) {
    if (!available()) return reset();
    const target = cell;
    const endpoint = pose && multiply(multiply(inverse(anchor), pose), multiply(anchor, home));
    // The viewport can finish from the last published preview while the
    // workspace still owns the selected cell. Rejection simply unwinds it.
    if (target) execute({ cell: target, axis, direction, layers }, pose);
    inspect();
    // A slice's final pose can trail both reports. A quarter may also
    // finish after crossing the tolerance boundary, especially when the
    // pairing window is short. Consume only motion toward that endpoint.
    const tail =
      layers === 2 ? settings.sliceWindow : Math.min(500, (1000 * settings.moveTolerance) / settings.moveSpeed);
    landing = { endpoint, until: now() + tail };
  }

  function resolve({ moves, reports, received }) {
    if (!available()) return reset();
    const waiting = buffered;
    buffered = [];
    if (moves.length === 2) {
      // A real slice also rotates the core. Consume both reports and any
      // provisional gyro turn as a single middle-layer operation.
      // The core may have moved by the time either detector fires. Both
      // sides of a slice belong to the grip that armed the selection.
      const { move } = pairedSlice(...moves.map((m) => correctedFace(m, frame ?? identity)));
      const axis = 'MES'.indexOf(move[0]);
      const direction = (axis === 2 ? 1 : -1) * (move.endsWith("'") ? -1 : 1);
      return commit({ axis, direction }, 2);
    }
    if (candidate) {
      commit(candidate, 1);
      if (!available()) return reset();
    }
    // Inner and Outer keep the face that started this sequence. A turn
    // of any other face starts a fresh sequence in either direction.
    const face = moves[0][0];
    if (face === selector && cell === 'Outer') {
      inspect(reports[0].poseAtFace);
      for (const { pose, at } of waiting) look(pose, at);
      return;
    }
    clearMotion();
    const pose = reports[0].poseAtFace;
    frame = faceFrame(pose && multiply(anchor, pose));
    if (face !== selector) cell = cells[correctedFace(face, frame)];
    else cell = cell === 'Inner' ? 'Outer' : 'Inner';
    selector = face;
    select(cell);
    rebase(pose, received);
    // The hand may already be rotating while the detector waits for an
    // opposite face. Replay this interval only for a confirmed selector.
    for (const sample of waiting) if (cell) measure(sample);
  }

  function rebase(pose, at) {
    home = pose;
    travel = [{ angle: 0, at }];
    lastAt = at;
  }

  function measure({ pose, at }) {
    if (at < lastAt) return;
    if (!candidate && (!home || at - lastAt > gap)) rebase(pose, at);
    lastAt = at;
    const delta = multiply(multiply(anchor, relative(pose, home)), inverse(anchor));
    if (candidate) return preview(delta, true);
    // Always show and test the angle from selection. Time the approach
    // separately: require sustained speed over at least half the minimum
    // travel. A pause can leave the time window without losing its angle,
    // and a small final twitch cannot promote a slow regrip.
    const angle = distance(home, pose) / rad;
    while (travel.length && at - travel[0].at > gap) travel.shift();
    const turn = quarters.find((q) => distance(delta, q.pose) <= settings.moveTolerance * rad + 1e-9);
    const fast = turn && travel.some((start) => {
      const gain = angle - start.angle;
      return gain >= minTravel - 1e-8 && gain * 1000 >= settings.moveSpeed * Math.max(16, at - start.at) - 1e-6;
    });
    preview(delta, !!fast);
    if (!fast) {
      if (!travel.length || at - travel.at(-1).at >= 16) travel.push({ angle, at });
      return;
    }
    candidate = turn;
    // Some cubes deliver the last core sample before either slice face.
    // A pending pair owns the decision until its second report or expiry.
    const delay = at + settings.sliceWindow - now();
    if (delay <= 0) return commit(turn, 1);
    timer = setTimer(() => {
      if (!pairing.pending && candidate) commit(candidate, 1);
    }, delay);
  }

  function push(event) {
    if (!settings.controlPuzzle || !available()) return reset();
    const at = event.capturedAt ?? now();
    if (event.type === 'MOVE') {
      // Recovered history has no trustworthy position in the gyro stream.
      if (event.localTimestamp === null) return;
      const moves = faceMoves(event.move);
      if (!moves.length) return;
      camera.suspend(identity);
      pairing.push(moves, { ...event, poseAtFace: latest });
      return;
    }
    if (event.type !== 'GYRO' || !event.pose) return;
    latest = viewer(event.pose);
    if (pairing.pending) {
      if (buffered.length < 128) buffered.push({ pose: latest, at });
    } else if (cell) {
      measure({ pose: latest, at });
    } else if (
      landing &&
      at <= landing.until &&
      (!landing.endpoint || distance(latest, landing.endpoint) <= distance(origin, landing.endpoint))
    ) {
      origin = latest;
    } else {
      landing = undefined;
      look(latest, at);
    }
  }
  return {
    push,
    reset,
    get armed() {
      return !!cell || pairing.pending;
    },
  };
}
