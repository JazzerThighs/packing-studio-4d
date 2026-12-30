import { distance } from './cube-math.mjs';
import { pairedSlice, sliceReturnAligned } from './cube-gestures.mjs';

export function createSlicePairing({
  emit,
  windowMs,
  wideWindowMs = () => 0,
  wideSensitivity = () => 3,
  gestureTolerance,
  now: clock = () => performance.now(),
  setTimer = setTimeout,
  cancelTimer = clearTimeout,
}) {
  // Native packets may arrive in a burst. Use the capture clock for recognition
  // during each event, then return to live time for timers and diagnostics.
  let current;
  const now = () => current ?? clock();
  function at(time, fn) {
    current = Number.isFinite(time) ? time : undefined;
    try {
      return fn();
    } finally {
      current = undefined;
    }
  }
  let pending,
    timer,
    lastBurstTime,
    samples = [];
  const burstLevel = () => 6 - wideSensitivity();
  const degreesPerLevel = 100;
  const resetPending = () => {
    cancelTimer(timer);
    timer = undefined;
    pending = undefined;
  };
  const clear = () => {
    resetPending();
    samples = [];
    lastBurstTime = null;
  };
  const consumeGyro = () => {
    samples = samples.slice(-1);
    if (samples.length) samples[0].burst = null;
  };
  // Both gestures rotate the physical core opposite the reported face. Keep
  // samples from before MOVE delivery and use one clock for the whole gesture.
  function match(window) {
    const end = samples.at(-1);
    if (!window || !end || now() - pending.received > window) return;
    return samples.find(
      (start) =>
        start.time <= pending.received &&
        end.time > start.time &&
        now() - start.time <= window &&
        sliceReturnAligned(pending.move, start.q, end.q, gestureTolerance?.()),
    );
  }
  function sliceStart(turn, window = turn.slice) {
    return turn.sliceStart ?? samples.find((s) => s.time <= turn.received && turn.received - s.time <= window);
  }
  function observe() {
    pending.sliceStart ??= match(pending.slice);
    if (pending.wide && now() - pending.received <= pending.wide && !pending.wideStart) {
      const sample = samples.find((s) => s.burst && Math.abs(s.time - pending.received) <= pending.wide);
      pending.wideStart = sample?.burst;
    }
  }
  function flush() {
    const old = pending;
    resetPending();
    consumeGyro();
    if (!old) return;
    if (old.wideStart)
      emit({
        moves: [old.move],
        reports: [old.event],
        received: old.received,
        wide: true,
        start: old.wideStart,
        window: old.wide,
      });
    else emit({ moves: [old.move], reports: [old.event], received: old.received });
  }
  function check() {
    if (!pending) return;
    observe();
    const age = now() - pending.received;
    const deadline = pending.wideStart ? pending.slice : pending.wait;
    if (age >= deadline) {
      flush();
      return;
    }
    cancelTimer(timer);
    timer = setTimer(check, Math.max(1, deadline - age));
  }
  function gyro(q, velocity, freshPose = true) {
    const time = now();
    samples = samples.filter((s) => time - s.time <= 500);
    const previous = samples.at(-1);
    const dt = previous ? time - previous.time : 0;
    const raw =
      velocity && [velocity.x, velocity.y, velocity.z].every(Number.isFinite)
        ? Math.hypot(velocity.x, velocity.y, velocity.z)
        : null;
    // Some devices encode coarse velocity levels without a physical unit. Other cubes
    // only report poses. Compare speeds within each channel, never across units.
    const rate =
      freshPose && previous?.freshPose && dt > 0
        ? (((distance(previous.q, q) * 180) / Math.PI) * 1000) / Math.max(16, dt)
        : null;
    const level = burstLevel();
    const rawRise = raw === null ? null : raw - (previous?.raw ?? 0);
    const rateRise = rate === null ? null : rate - (previous.rate ?? 0);
    const rawChange = rawRise !== null && rawRise >= level;
    const poseChange = rateRise !== null && rateRise >= level * degreesPerLevel;
    const burst = rawChange || poseChange ? (previous?.q ?? q) : null;
    if (burst) lastBurstTime = time;
    samples.push({ q, time, raw, rate, rawRise, rateRise, burst, freshPose });
    if (samples.length > 256) samples.shift();
    if (pending) check();
  }
  function push(moves, event) {
    const received = now(),
      window = Math.max(0, Math.min(150, Number(windowMs()) || 0));
    const wide = event.localTimestamp === null ? 0 : Math.max(0, Math.min(500, Number(wideWindowMs()) || 0));
    const local = event.localTimestamp === null ? null : (event.capturedAt ?? event.localTimestamp);
    const next = {
      event,
      move: moves[0],
      received,
      cube: event.cubeTimestamp,
      local,
      poseAtTurn: samples.at(-1)?.q,
      slice: window,
      wide,
      wait: Math.max(window, wide),
    };
    if (pending && moves.length === 1 && window) {
      // Prefer device intervals, including batched delivery. Missing/recovered
      // timestamps never become an apparent simultaneous pair on arrival.
      const device = Number.isFinite(pending.cube) && Number.isFinite(next.cube);
      const local = pending.local !== null && next.local !== null;
      const dt = device
        ? next.cube - pending.cube
        : local
          ? Number.isFinite(next.local) && Number.isFinite(pending.local)
            ? next.local - pending.local
            : received - pending.received
          : NaN;
      if (
        dt >= 0 &&
        dt <= window &&
        (device || dt > 0) &&
        received >= pending.received &&
        received - pending.received <= window &&
        pairedSlice(pending.move, next.move)
      ) {
        observe();
        const old = pending;
        const start = sliceStart(old, window);
        resetPending();
        consumeGyro();
        emit({
          moves: [old.move, next.move],
          reports: [old.event, event],
          received: old.received,
          start: start?.q,
          window,
          confirmed: !!old.sliceStart,
        });
        return;
      }
    }
    if (pending) flush();
    if (!moves.length) return;
    if (
      !next.wait ||
      moves.length !== 1 ||
      (event.localTimestamp === null && !Number.isFinite(event.cubeTimestamp))
    ) {
      consumeGyro();
      for (const move of moves) emit({ moves: [move], reports: [event], received });
      return;
    }
    pending = next;
    check();
  }
  function diagnostics() {
    const last = samples.at(-1);
    const level = burstLevel();
    return {
      levelThreshold: level,
      rateThreshold: level * degreesPerLevel,
      rate: last?.rate,
      velocityLevel: last?.raw,
      rawRise: last?.rawRise,
      rateRise: last?.rateRise,
      burstAge: lastBurstTime == null ? null : now() - lastBurstTime,
      pending: pending && {
        face: pending.move,
        start: pending.sliceStart?.q ?? pending.wideStart ?? sliceStart(pending)?.q ?? pending.poseAtTurn,
        burst: !!pending.wideStart,
        aligned: !!pending.sliceStart,
        age: now() - pending.received,
        sliceWindow: pending.slice,
        wideWindow: pending.wide,
      },
    };
  }
  return {
    clear,
    diagnostics,
    get pending() {
      return !!pending;
    },
    push: (moves, event) => at(event.capturedAt, () => push(moves, event)),
    gyro: (q, velocity, freshPose, time) => at(time, () => gyro(q, velocity, freshPose)),
  };
}
