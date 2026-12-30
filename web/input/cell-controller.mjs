import { axisAngle, distance, identity, inverse, multiply } from './cube-math.mjs';
import { faceMoves, pairedSlice } from './cube-gestures.mjs';
import { createSlicePairing } from './slice-pairing.mjs';
import { createGyroTracker } from './gyro-tracker.mjs';
import { smartcubeTuning } from './smartcube-tuning.mjs';

const cells = { L: 'Left', R: 'Right', U: 'Up', D: 'Down', F: 'Front', B: 'Back' };
const rad = Math.PI / 180;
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

function angularSpeed(a, b, elapsed) {
  return ((distance(a, b) / rad) * 1000) / Math.max(16, elapsed);
}

// Accumulate high-frequency samples over at least one frame. Timing every
// 5 ms report as a separate 16 ms motion would understate the player's speed.
// A whole quarter delivered in a single Bluetooth batch still registers.
export function motionSample(last, pose, at) {
  const dt = at - last?.at;
  if (!(dt >= 0 && dt <= 400)) return { reference: { pose, at }, speed: null };
  return { reference: dt < 16 ? last : { pose, at }, speed: angularSpeed(last.pose, pose, dt) };
}

// Option 5 consumes the calibrated stream before the diagnostic processor's
// wide-turn classifier and grip correction. A fast rotation after R belongs
// to the selected cell, even when a 3D processor would call it a wide turn.
export function createCellController({
  settings: initial,
  grip = identity,
  select,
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
  // Even when the two sliders overlap, move-speed motion cannot teach drift.
  settings.neutralCutoff = Math.min(settings.neutralCutoff, settings.moveSpeed);
  let cell = null,
    selector = null,
    landing,
    latest,
    origin,
    displayed,
    previous,
    stroke,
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
    candidate = timer = stroke = previous = undefined;
    camera.suspend(identity);
  }
  function inspect(start = latest) {
    clearMotion();
    origin = start;
    displayed = undefined;
    camera.reset({ kind: 'full', pose: identity, grip: anchor }, identity);
    if (cell) select(null);
    selector = cell = null;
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
    const endpoint = pose && multiply(multiply(inverse(anchor), pose), multiply(anchor, stroke.pose));
    inspect();
    // A slice's final pose can trail both reports. A quarter may also
    // finish after crossing the tolerance boundary, especially when the
    // pairing window is short. Consume only motion toward that endpoint.
    const tail =
      layers === 2 ? settings.sliceWindow : Math.min(500, (1000 * settings.moveTolerance) / settings.moveSpeed);
    landing = { endpoint, until: now() + tail };
    if (target) execute({ cell: target, axis, direction, layers });
  }

  function resolve({ moves, reports, received }) {
    if (!available()) return reset();
    const waiting = buffered;
    buffered = [];
    if (moves.length === 2) {
      // A real slice also rotates the core. Consume both reports and any
      // provisional gyro turn as a single middle-layer operation.
      const { move } = pairedSlice(...moves);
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
    if (face !== selector) cell = cells[face];
    else cell = cell === 'Inner' ? 'Outer' : 'Inner';
    selector = face;
    select(cell);
    previous = reports[0].poseAtFace && { pose: reports[0].poseAtFace, at: received };
    // The hand may already be rotating while the detector waits for an
    // opposite face. Replay this interval only for a confirmed selector.
    for (const sample of waiting) if (cell && !candidate) measure(sample);
  }

  function measure(sample) {
    const { pose, at } = sample;
    const last = previous;
    const { reference, speed } = motionSample(last, pose, at);
    previous = reference;
    if (speed === null) {
      stroke = undefined;
      return;
    }
    if (speed >= settings.moveSpeed) stroke ??= last;
    if (!stroke) return;
    // Require a sufficiently fast stroke as a whole. A spike at the end
    // of a slow regrip cannot convert accumulated drift into a move.
    if (angularSpeed(stroke.pose, pose, at - stroke.at) < settings.moveSpeed) {
      stroke = undefined;
      return;
    }
    const delta = multiply(multiply(anchor, relative(pose, stroke.pose)), inverse(anchor));
    const turn = quarters.find((q) => distance(delta, q.pose) <= settings.moveTolerance * rad + 1e-9);
    if (!turn) return;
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
      if (!candidate) measure({ pose: latest, at });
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
