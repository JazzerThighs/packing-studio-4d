import { identity, multiply, distance } from './cube-math.mjs';
import { pairedSlice, wideFromFace, correctedFace, faceMoves, gestureEndpoint } from './cube-gestures.mjs';
import { createSlicePairing } from './slice-pairing.mjs';
import { createGyroTracker } from './gyro-tracker.mjs';
import { smartcubeTuning } from './smartcube-tuning.mjs';
import { catchUpRate } from './animation-timing.mjs';

const queueLimit = 64;

// Accept calibrated MOVE and GYRO reports. The optional execute hook owns
// acceptance, never the recognizer. By default only a diagnostic grip advances.
export function createSmartcubeControls({
  settings: initial,
  execute = () => true,
  now = () => performance.now(),
  present,
  ...options
} = {}) {
  const settings = smartcubeTuning(initial);
  const poses = new Set(present ? [present] : []);
  const tracker = createGyroTracker({
    ...options,
    settings,
    now,
    present(pose) {
      for (const fn of poses) fn(pose);
    },
  });
  const observers = new Set(),
    queue = [];
  let correction = identity,
    inFlight,
    lastTurn,
    error;
  const pairing = createSlicePairing({
    ...options,
    now,
    emit: enqueue,
    windowMs: () => settings.sliceWindow,
    wideWindowMs: () => (tracker.sample ? settings.wideWindow : 0),
    wideSensitivity: () => settings.wideSensitivity,
    gestureTolerance: () => settings.gestureTolerance,
  });

  function backlog() {
    return {
      playing: !!inFlight,
      pending: queue.length,
      oldestAge: queue.length ? Math.max(0, now() - queue[0].received) : 0,
    };
  }
  function clear() {
    queue.length = 0;
    pairing.clear();
    tracker.suspend(inFlight?.after ?? correction);
  }
  function suspend() {
    // A destination or session change invalidates a late async result.
    inFlight = lastTurn = error = null;
    clear();
  }
  function reset({ kind = 'full', at = now(), ...rest } = {}) {
    suspend();
    if (kind !== 'gyro') correction = identity;
    tracker.reset({ ...rest, kind, at }, correction);
    if (tracker.sample) pairing.gyro(tracker.sample, undefined, true, at);
  }

  function enqueue(command) {
    if (queue.length >= queueLimit) {
      clear();
      lastTurn = null;
      error = 'Turn queue full. Pending turns cleared.';
      tracker.update();
      return;
    }
    error = null;
    const kind = command.wide ? 'wide' : command.moves.length === 2 ? 'slice' : 'face';
    lastTurn = {
      kind,
      received: command.received,
      face: command.moves[0],
      start: command.start ?? tracker.sample,
      correction: tracker.visual,
      status: 'queued',
    };
    // Show the physical landing immediately, even while an earlier command
    // is running. Only accepted gestures can change subsequent logical turns.
    if (kind !== 'face') tracker.predict(command);
    queue.push({ ...command, turn: lastTurn });
    drain();
  }

  function complete(job, accepted, failure) {
    if (inFlight !== job) return;
    inFlight = null;
    job.turn.status = accepted ? 'accepted' : 'rejected';
    if (!accepted) {
      clear();
      lastTurn = job.turn;
      error = failure?.message || 'Turn rejected. Pending turns cleared.';
      tracker.update();
      return;
    }
    correction = job.after;
    for (const fn of observers) fn(job.gesture);
    drain();
  }

  function drain() {
    if (inFlight || !queue.length) return;
    const { moves, reports, received, turn, confirmed } = queue.shift();
    const faces = moves.map((face) => correctedFace(face, correction));
    const change =
      turn.kind === 'slice' ? pairedSlice(...faces) : turn.kind === 'wide' ? wideFromFace(faces[0]) : null;
    const move = change?.move ?? faces[0];
    turn.mapped = move;
    turn.status = 'playing';
    const gesture = { kind: turn.kind, move, faces, reports, received, confirmed };
    const after = change ? multiply(correction, change.rotation) : correction;
    const job = (inFlight = { turn, gesture, after });
    let result;
    try {
      result = execute(gesture);
    } catch (failure) {
      complete(job, false, failure);
      return;
    }
    if (result?.then)
      result.then(
        (ok) => complete(job, ok),
        (failure) => complete(job, false, failure),
      );
    else complete(job, result);
  }

  function push(event) {
    if (event.type === 'MOVE') {
      const moves = faceMoves(event.move);
      if (moves.length) pairing.push(moves, event);
    } else if (event.type === 'GYRO') {
      // Gyro recognition always runs on the unfiltered calibrated pose.
      // Velocity-only packets can prove a burst but cannot estimate speed.
      if (event.pose) tracker.measure(event);
      if (tracker.sample) pairing.gyro(tracker.sample, event.velocity, !!event.pose, event.capturedAt);
      if (event.pose) tracker.update(true);
    }
  }
  function configure(values) {
    const next = smartcubeTuning({ ...settings, ...values });
    if (['sliceWindow', 'wideWindow', 'wideSensitivity'].some((key) => next[key] !== settings[key]))
      pairing.clear();
    Object.assign(settings, next);
    tracker.update();
  }

  function diagnostics(previewFace = 'U') {
    const motion = tracker.diagnostics(),
      gesture = pairing.diagnostics();
    const age = lastTurn && Math.max(0, now() - lastTurn.received);
    const recent = lastTurn && age <= 2000 ? lastTurn : null;
    const turn = gesture.pending ?? recent;
    const start = turn?.start ?? identity;
    const face = turn?.face ?? previewFace;
    const endpoint = gestureEndpoint(face, start);
    const toDisplay = (q) => tracker.inFrame(q, turn?.correction ?? tracker.visual);
    return {
      ...motion,
      error,
      backlog: backlog(),
      correction: correction.slice(),
      gesture: {
        ...gesture,
        face,
        source: gesture.pending ? 'Pending face' : recent ? 'Last ' + recent.kind : 'Grip preview',
        endpoint: toDisplay(endpoint),
        cursor: tracker.sample && toDisplay(tracker.sample),
        error: tracker.sample ? (distance(tracker.sample, endpoint) * 180) / Math.PI : null,
        landing: motion.landing,
        settling: motion.settling,
      },
      lastTurn: lastTurn && {
        kind: lastTurn.kind,
        face: lastTurn.face,
        mapped: lastTurn.mapped,
        status: lastTurn.status,
        age,
      },
    };
  }

  return {
    push,
    suspend,
    reset,
    configure,
    diagnostics,
    get settings() {
      return { ...settings };
    },
    get animationBacklog() {
      return backlog();
    },
    animationRate: (duration) => catchUpRate(duration, backlog()),
    subscribe(fn) {
      observers.add(fn);
      return () => observers.delete(fn);
    },
    subscribePose(fn) {
      poses.add(fn);
      return () => poses.delete(fn);
    },
  };
}
