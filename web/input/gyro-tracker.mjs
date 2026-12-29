import { identity, inverse, multiply } from './cube-math.mjs';
import { sliceReturnAligned, wideFromFace } from './cube-gestures.mjs';
import { createGyroNeutral } from './gyro-neutral.mjs';
import { createGyroSmoothing } from './gyro-smoothing.mjs';

// The tracker is presentation-only. Inputs are poses relative to the saved
// grip, before any discrete turns, drift compensation or visual easing.
export function createGyroTracker({
  settings,
  now,
  present = () => {},
  requestFrame = globalThis.requestAnimationFrame?.bind(globalThis),
  cancelFrame = globalThis.cancelAnimationFrame?.bind(globalThis),
  setTimer = setTimeout,
  cancelTimer = clearTimeout,
}) {
  const neutral = createGyroNeutral({
    tolerance: () => settings.neutralTolerance,
    cutoff: () => settings.neutralCutoff,
    delay: () => settings.neutralDelay,
    speed: () => settings.neutralSpeed,
  });
  const spring = createGyroSmoothing({
    tightness: () => settings.tightness,
    response: () => settings.response,
    speed: () => settings.speed,
    acceleration: () => settings.acceleration,
  });
  let base = identity,
    visual = identity,
    anchor = identity;
  let sample, raw, packet, capturedAt, displayed, target;
  let frame,
    previousTime,
    landing,
    release,
    settleUntil = 0;

  function show(q) {
    displayed = q;
    present(q);
  }
  function stop() {
    if (frame != null) cancelFrame?.(frame);
    frame = previousTime = null;
    if (displayed) spring.reset(displayed);
    settleUntil = 0;
  }
  function animate(time) {
    frame = null;
    if (!settings.smoothing) {
      show(target);
      stop();
      return;
    }
    const dt = Math.max(0, (time - previousTime) / 1000);
    previousTime = time;
    const next = now() < settleUntil ? spring.settle(dt, settings.returnTightness) : spring.step(dt);
    show(next.pose);
    if (!next.done) frame = requestFrame(animate);
  }
  function follow(q) {
    target = q;
    if (!settings.smoothing || !requestFrame) {
      show(target);
      stop();
      return;
    }
    spring.target(target);
    if (frame == null) {
      previousTime = now();
      frame = requestFrame(animate);
    }
  }

  const inFrame = (q, correction = visual) => multiply(multiply(base, q), correction);
  function endLanding() {
    if (release != null) cancelTimer(release);
    landing = release = null;
  }
  function update(measured = false) {
    if (!sample) return;
    let pose = inFrame(sample);
    if (landing) {
      const arrived =
        landing.wide || sliceReturnAligned(landing.face, landing.start, sample, settings.gestureTolerance);
      if (arrived) landing.waiting = false;
      if (landing.waiting || arrived) pose = landing.pose;
      else endLanding();
    }
    if (!settings.autocompensate) neutral.pause();
    follow(measured && settings.autocompensate ? neutral.apply(pose, raw, capturedAt) : neutral.orient(pose));
  }

  function suspend(correction) {
    stop();
    endLanding();
    neutral.pause();
    visual = correction;
    target = displayed;
  }
  function reset({ pose, sensorPose, quaternion, at, grip, kind }, correction) {
    suspend(correction);
    sample = pose;
    raw = sensorPose ?? pose;
    packet = quaternion;
    capturedAt = at;
    if (grip || kind === 'full') anchor = grip ?? identity;
    // UFR reassigns the grip at the visible pose. Gyro reset keeps the
    // committed logical frame and reanchors only the presentation.
    base =
      kind === 'ufr' && displayed && pose
        ? multiply(displayed, inverse(pose))
        : multiply(anchor, inverse(correction));
    neutral.reset(anchor);
    displayed = target = pose ? inFrame(pose) : null;
    if (displayed) {
      spring.reset(displayed);
      present(displayed);
    }
  }
  function measure(event) {
    sample = event.pose;
    raw = event.sensorPose ?? sample;
    packet = event.quaternion;
    capturedAt = event.capturedAt;
  }

  function predict(command) {
    const face = command.moves[0],
      start = command.start ?? sample;
    const pose = start && inFrame(start);
    visual = multiply(wideFromFace(face).rotation, visual);
    if (!sample) return;
    // A late face can arrive after the spring has already begun chasing
    // the turning core. Discard that momentum before returning to the grip.
    endLanding();
    stop();
    neutral.pause();
    landing = { face, start, pose, wide: command.wide, waiting: command.confirmed === false };
    settleUntil = now() + command.window + 600 / settings.returnTightness;
    release = setTimer(() => {
      endLanding();
      update();
    }, command.window);
    update();
  }

  return {
    reset,
    suspend,
    measure,
    update,
    predict,
    inFrame,
    get sample() {
      return sample;
    },
    get visual() {
      return visual;
    },
    diagnostics() {
      const calibrated = sample && inFrame(sample);
      return {
        raw,
        packet,
        sampleAge: raw ? Math.max(0, now() - capturedAt) : null,
        calibrated,
        neutral: neutral.diagnostics(),
        aligned: calibrated && neutral.orient(calibrated),
        target,
        displayed,
        landing: !!landing,
        settling: settings.smoothing && now() < settleUntil,
      };
    },
  };
}
