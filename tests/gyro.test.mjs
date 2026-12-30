// Behavioral checks ported from Stack It Up 3D's gyro-neutral and gyro-smoothing suites.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGyroNeutral } from '../dist/input/gyro-neutral.mjs';
import { createGyroSmoothing } from '../dist/input/gyro-smoothing.mjs';
import { axisAngle, distance, identity, inverse, multiply } from '../dist/input/cube-math.mjs';
import { gripRotations } from '../dist/input/cube-calibration.mjs';
import { correctedFace } from '../dist/input/cube-gestures.mjs';
import { sphereFrame } from '../dist/ui/gyro-spheres.mjs';

test('all six Studio diagnostic poles follow the physical face in every sensor orientation', () => {
  const faces = 'LRDUBF';
  for (const pose of gripRotations) {
    const m = sphereFrame(identity, pose);
    for (const [i, face] of [...faces].entries()) {
      const expected = faces.indexOf(correctedFace(face, inverse(pose)));
      const direction = m.slice(3 * (i >> 1), 3 * (i >> 1) + 3).map(v => (i % 2 ? v : -v));
      assert(Math.abs(direction[expected >> 1] - (expected % 2 ? 1 : -1)) < 1e-7);
    }
  }
  // Orbit the diagram without changing the sensor orientation. The
  // front pole now projects to screen right, the back pole to the left.
  const yaw = axisAngle([0, 1, 0], Math.PI / 2);
  assert(Math.abs(sphereFrame(yaw, identity)[6] - 1) < 1e-7);
});

test('Drift correction respects all 24 grips, dwell, cutoff, tilt and sensor timing', () => {
  const rad = Math.PI / 180,
    id = [0, 0, 0, 1],
    pose = (d) => axisAngle([0, 1, 0], d * rad);
  let tolerance = 10;
  const c = createGyroNeutral({ tolerance: () => tolerance, delay: () => 250, speed: () => 1 });
  c.reset(id);
  let q;
  for (let t = 0; t <= 200; t += 20) q = c.apply(pose(8), pose(8), t);
  assert(distance(q, pose(8)) < 1e-7, 'no pull before settling');
  q = c.apply(pose(8), pose(8), 280);
  assert(distance(q, id) < 8 * rad && distance(q, id) > 7 * rad, 'bounded smooth onset');
  for (let t = 300; t <= 3000; t += 20) q = c.apply(pose(8), pose(8), t);
  assert(distance(q, id) < 0.1 * rad, 'steady neutral drift converges');
  const offset = c.orient(id);
  q = c.apply(pose(40), pose(40), 3020);
  assert(distance(q, multiply(offset, pose(40))) < 1e-7, 'fast motion keeps full response');
  for (let t = 3040; t <= 4000; t += 20) q = c.apply(pose(40), pose(40), t);
  assert(distance(q, multiply(offset, pose(40))) < 1e-7, 'outside zone does not pull');
  tolerance = 0;
  for (let t = 4020; t <= 5000; t += 20) q = c.apply(pose(10), pose(10), t);
  assert(distance(q, multiply(offset, pose(10))) < 1e-7, 'disable preserves alignment');
  tolerance = 10;
  c.reset(pose(30));
  for (let t = 0; t <= 3000; t += 20) q = c.apply(pose(35), pose(5), t);
  assert(distance(q, pose(30)) < 0.1 * rad, 'arbitrary neutral pose');
  c.pause();
  const held = c.orient(pose(36));
  q = c.apply(pose(36), pose(6), 10000);
  assert(distance(q, held) < 1e-7, 'resume cannot integrate stale elapsed time');
  c.reset(id);
  assert(distance(c.orient(pose(8)), pose(8)) < 1e-7, 'reset clears offset');
  // Same elapsed time at different sensor rates produces comparable convergence.
  function run(step) {
    const n = createGyroNeutral({ delay: () => 250, speed: () => 1 });
    n.reset(id);
    let out;
    for (let t = 0; t <= 1500; t += step) out = n.apply(pose(8), pose(8), t);
    return out;
  }
  assert(distance(run(10), run(50)) < 0.15 * rad);

  // Use a tilted, rolled natural grip so an incorrect multiplication order cannot
  // pass simply because neutral is identity. Every face arrangement must settle
  // to its own nearby target, never back to the originally calibrated U/F/R pose.
  const grip = multiply(axisAngle([1, 0, 0], 0.43), axisAngle([0, 0, 1], -0.29));
  assert.equal(gripRotations.length, 24);
  for (const rotation of gripRotations) {
    const target = multiply(grip, rotation);
    const drift = multiply(axisAngle([1, 2, 3], 7 * rad), target);
    const n = createGyroNeutral({ delay: () => 250, speed: () => 1 });
    n.reset(grip);
    let result;
    for (let t = 0; t <= 3000; t += 20) result = n.apply(drift, drift, t);
    assert(distance(result, target) < 0.1 * rad, 'each of 24 neutral grips converges locally');
    n.reset(grip);
    for (let t = 0; t <= 1000; t += 20) result = n.apply(target, target, t);
    assert(distance(result, target) < 1e-7, 'exact alternate neutral does not rotate back to UFR');
    const outside = multiply(axisAngle([1, 0, 0], 20 * rad), target);
    n.reset(grip);
    for (let t = 0; t <= 1000; t += 20) result = n.apply(outside, outside, t);
    assert(distance(result, outside) < 1e-7, 'outside every neutral zone remains untouched');
  }

  // Delay and speed are independent, live controls. Doubling speed halves the
  // settling time once the dwell period ends (both cap and convergence scale).
  function timed(delay, speed, duration, step = 10) {
    const n = createGyroNeutral({ delay: () => delay, speed: () => speed });
    n.reset(id);
    let out;
    for (let t = 0; t <= duration; t += step) out = n.apply(pose(8), pose(8), t);
    return out;
  }
  assert(distance(timed(500, 2.5, 500), pose(8)) < 1e-7);
  assert(distance(timed(0, 2.5, 20), id) < 8 * rad);
  assert(distance(timed(100, 2.5, 300, 4), timed(100, 1, 600, 10)) < 1e-6);
  let liveDelay = 1000,
    liveSpeed = 1;
  const live = createGyroNeutral({ delay: () => liveDelay, speed: () => liveSpeed });
  live.reset(id);
  for (let t = 0; t <= 200; t += 20) live.apply(pose(8), pose(8), t);
  liveDelay = 0;
  liveSpeed = 4;
  assert(distance(live.apply(pose(8), pose(8), 220), id) < 8 * rad);

  // Sensor speed is independent of displayed correction. A lower cutoff blocks
  // a moving hold, a higher cutoff permits it, and crossing it restarts dwell.
  let cutoff = 5;
  const gate = createGyroNeutral({ cutoff: () => cutoff, delay: () => 100, speed: () => 1 });
  gate.reset(id);
  let out;
  for (let t = 0; t <= 200; t += 20) out = gate.apply(pose(8), pose(t * 0.01), t);
  assert(distance(out, pose(8)) < 1e-7, '10 degrees/s exceeds a 5 degrees/s cutoff');
  cutoff = 20;
  for (let t = 220; t <= 500; t += 20) out = gate.apply(pose(8), pose(t * 0.01), t);
  assert(distance(out, id) < 8 * rad, 'live cutoff permits correction below threshold');
  cutoff = 5;
  const stopped = gate.orient(pose(8));
  out = gate.apply(pose(8), pose(5.2), 520);
  assert(distance(out, stopped) < 1e-7, 'raising physical speed stops correction');
  for (let t = 540; t <= 600; t += 20) out = gate.apply(pose(8), pose(5.2), t);
  assert(distance(out, stopped) < 1e-7, 'a steady hold must satisfy the delay again');
});

test('Angular damping limits, frame-rate consistency, reversals and gesture return', () => {
  const rad = Math.PI / 180,
    id = [0, 0, 0, 1],
    target = axisAngle([0, 1, 0], 120 * rad);
  function run(hz) {
    const s = createGyroSmoothing({ response: () => 180, speed: () => 180, acceleration: () => 1200 });
    s.reset(id);
    s.target(target);
    let previous = id,
      previousSpeed = 0,
      result,
      atOne;
    for (let i = 0; i < hz * 5; i++) {
      result = s.step(1 / hz);
      const speed = (distance(result.pose, previous) * hz) / rad;
      assert(speed <= 180.001, 'rotation speed stays capped');
      assert(Math.abs(speed - previousSpeed) <= 1200 / hz + 0.2, 'angular acceleration stays capped');
      previousSpeed = speed;
      previous = result.pose;
      if (i === hz - 1) atOne = result.pose;
    }
    assert(result.done);
    assert(distance(result.pose, target) < 1e-7);
    return atOne;
  }
  assert(distance(run(60), run(120)) < 0.5 * rad);
  const s = createGyroSmoothing();
  s.reset(id);
  s.target(target);
  const first = s.step(1 / 60).pose;
  assert(distance(first, id) < 1 * rad, 'large packet starts gently');
  for (let i = 0; i < 10; i++) s.step(1 / 60);
  s.target(axisAngle([0, 1, 0], -80 * rad));
  for (let i = 0; i < 600; i++) {
    const r = s.step(1 / 120);
    assert(r.pose.every(Number.isFinite));
  }
  assert(s.step(1 / 60).done, 'reversal settles without endless animation');
  s.reset(id);
  assert.deepEqual(s.step(1).pose, id, 'reset removes old target and velocity');
  // Quaternion sign changes describe the same pose and must not create a spin.
  s.reset(target);
  s.target(target.map((x) => -x));
  assert(s.step(1 / 60).done);
  const remaining = [];
  for (const tightness of [1, 2, 8]) {
    const spring = createGyroSmoothing();
    spring.reset(id);
    spring.target(target);
    let error = distance(id, target);
    for (let frame = 0; frame < 6; frame++) {
      const next = distance(spring.settle(1 / 60, tightness).pose, target);
      assert(next < error, 'gesture return approaches without overshoot');
      error = next;
    }
    remaining.push(error);
  }
  assert(remaining[2] < remaining[1] && remaining[1] < remaining[0], 'tightening shortens the return');

  function ordinaryError(tightness, response) {
    const spring = createGyroSmoothing({ tightness: () => tightness, response: () => response });
    spring.reset(id);
    const smallTurn = axisAngle([0, 1, 0], 5 * rad);
    spring.target(smallTurn);
    let result;
    for (let i = 0; i < 6; i++) result = spring.step(1 / 120);
    const error = distance(result.pose, smallTurn);
    for (let i = 0; i < 600 && !result.done; i++) result = spring.step(1 / 120);
    assert(result.done, 'ordinary gyro settles even at maximum tightness and minimum easing time');
    return error;
  }
  assert(ordinaryError(8, 500) < ordinaryError(1, 500), 'regular tightness speeds up tracking');
  ordinaryError(8, 10);
});
