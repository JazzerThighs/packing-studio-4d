import assert from 'node:assert/strict';
import test from 'node:test';
import { createSmartcubeControls } from '../dist/input/smartcube-controls.mjs';
import { axisAngle, distance, identity, multiply, inverse } from '../dist/input/cube-math.mjs';
import { gripRotations } from '../dist/input/cube-calibration.mjs';
import {
  correctedFace,
  pairedSlice,
  wideFromFace,
  gestureEndpoint,
  sliceReturnAligned,
} from '../dist/input/cube-gestures.mjs';
import { smartcubeTuning } from '../dist/input/smartcube-tuning.mjs';
import { catchUpRate } from '../dist/input/animation-timing.mjs';

const angle = (deg) => axisAngle([1, 0, 0], (deg * Math.PI) / 180);
const near = (a, b) => assert(distance(a, b) < 1e-6);
function rig(settings = {}, { motion = true, frames = false, execute } = {}) {
  const timers = new Map(),
    gestures = [],
    shown = [];
  let id = 0,
    time = 0;
  function setTimer(fn, delay) {
    timers.set(++id, { fn, due: time + delay });
    return id;
  }
  const cancelTimer = (key) => timers.delete(key);
  const controls = createSmartcubeControls({
    settings,
    now: () => time,
    setTimer,
    cancelTimer,
    execute,
    present: (pose) => shown.push(pose),
    requestFrame: frames ? (fn) => setTimer(() => fn(time), 16) : null,
    cancelFrame: cancelTimer,
  });
  controls.subscribe((gesture) => gestures.push(gesture));
  controls.reset({ pose: motion ? identity : null });
  return {
    controls,
    gestures,
    shown,
    timers,
    get moves() {
      return gestures.map((g) => g.move);
    },
    advance(ms) {
      const end = time + ms;
      for (;;) {
        const next = [...timers.entries()].sort(([, a], [, b]) => a.due - b.due)[0];
        if (!next || next[1].due > end) break;
        timers.delete(next[0]);
        time = next[1].due;
        next[1].fn();
      }
      time = end;
    },
    move(move, fields) {
      controls.push({ type: 'MOVE', move, capturedAt: time, ...fields });
    },
    pose(pose, velocity) {
      controls.push({
        type: 'GYRO',
        pose,
        capturedAt: time,
        velocity: velocity == null ? null : { x: velocity, y: 0, z: 0 },
      });
    },
  };
}

test('3D grip conventions for all directions and rigid correction frames', () => {
  for (const [face, other, middle] of [
    ['R', 'L', 'M'],
    ['U', 'D', 'E'],
    ['B', 'F', 'S'],
  ]) {
    for (const prime of [false, true]) {
      const a = face + (prime ? "'" : ''),
        b = other + (prime ? '' : "'");
      const expected = middle + (prime ? "'" : '');
      assert.equal(pairedSlice(a, b).move, expected);
      assert.equal(pairedSlice(b, a).move, expected);
      for (const move of [a, b]) {
        const wide = wideFromFace(move);
        assert.equal(wide.move, (move === a ? other : face).toLowerCase() + move.slice(1));
        assert(!sliceReturnAligned(move, identity, wide.rotation));
        assert(sliceReturnAligned(move, identity, inverse(wide.rotation)));
        for (const q of gripRotations) {
          const corrected = correctedFace(move, q);
          near(multiply(q, wideFromFace(corrected).rotation), multiply(wide.rotation, q));
          assert.equal(correctedFace(corrected, inverse(q)), move);
          assert(sliceReturnAligned(move, q, gestureEndpoint(move, q)));
        }
      }
    }
  }
  assert.equal(pairedSlice('L', 'R'), null);
  assert.equal(pairedSlice('L2', "R'"), null);
  assert.equal(pairedSlice('F', "L'"), null);
});

test('slice precedence, one-use bursts and raw/timed reports remain available', () => {
  const r = rig();
  r.advance(10);
  r.pose(null, 4);
  r.move('R', { serial: 5 });
  r.advance(120);
  assert(r.controls.diagnostics().gesture.pending.burst);
  assert.deepEqual(r.moves, []);
  r.move("L'", { serial: 6 });
  assert.deepEqual(r.moves, ['M']);
  assert.equal(r.gestures[0].confirmed, false, 'a missing gyro endpoint never vetoes a pair');
  assert.deepEqual(
    r.gestures[0].reports.map((e) => e.serial),
    [5, 6],
  );
  r.move('U');
  r.advance(250);
  assert.equal(r.gestures[1].kind, 'face');
  assert.equal(r.moves[1], correctedFace('U', pairedSlice('R', "L'").rotation));
});

test('pairing uses capture time and device intervals, never artificial same-tick or recovered timing', () => {
  for (const [a, b, pair] of [
    [{}, {}, false],
    [{ localTimestamp: null }, { localTimestamp: null }, false],
    [{ capturedAt: 5 }, { capturedAt: 130 }, true],
    [{ capturedAt: 5 }, { capturedAt: 131 }, false],
    [{ cubeTimestamp: 30 }, { cubeTimestamp: 29 }, false],
    [{ cubeTimestamp: 30 }, { cubeTimestamp: 156 }, false],
    [{ cubeTimestamp: 30, localTimestamp: null }, { cubeTimestamp: 155, localTimestamp: null }, true],
    [{ cubeTimestamp: 30, capturedAt: 8 }, { cubeTimestamp: 31, capturedAt: 150 }, false],
  ]) {
    const r = rig({}, { motion: false });
    r.advance(200);
    r.move('U', a);
    r.move("D'", b);
    r.advance(200);
    assert.deepEqual(r.moves, pair ? ['E'] : ['U', "D'"]);
  }
  const r = rig({}, { motion: false });
  r.move('L');
  r.advance(124);
  assert.deepEqual(r.moves, []);
  r.advance(1);
  assert.deepEqual(r.moves, ['L']);
  r.move('B');
  r.move('U2');
  assert.deepEqual(r.moves, ['L', 'B', 'U', 'U']);
  assert.equal(r.timers.size, 0);
});

test('wide turns accept velocity-only or pose acceleration on either side of a live face', () => {
  for (const before of [true, false]) {
    const r = rig({ sliceWindow: 0 });
    r.advance(20);
    if (before) r.pose(null, 4);
    r.move('R');
    if (!before) r.pose(null, 4);
    assert.deepEqual(r.moves, ['l']);
    r.advance(40);
    r.pose(null, 4);
    r.move('R');
    r.advance(250);
    assert.equal(r.gestures[1].kind, 'face', 'sustained speed cannot be reused');
  }
  for (const sensitivity of [1, 2, 3, 4, 5]) {
    const r = rig({ wideSensitivity: sensitivity, sliceWindow: 0 });
    r.advance(75);
    r.move('R');
    r.advance(25);
    r.pose(axisAngle([1, 2, 3], (24 * Math.PI) / 180));
    r.advance(250);
    assert.equal(r.gestures[0].kind, sensitivity >= 4 ? 'wide' : 'face');
  }
  const r = rig({ wideWindow: 20 });
  r.advance(5);
  r.move('F');
  r.advance(5);
  r.pose(null, 4);
  r.advance(120);
  assert.deepEqual(r.moves, ['b'], 'a timely burst survives the longer slice reservation');
  const recovered = rig();
  recovered.pose(null, 5);
  recovered.move('F', { localTimestamp: null });
  assert.deepEqual(recovered.moves, ['F']);
});

test('asynchronous acceptance controls mapping, rejection rolls back preview and releases the queue', async () => {
  for (const accepted of [true, false]) {
    let resolve;
    const pending = new Promise((done) => {
      resolve = done;
    });
    const requests = [];
    const r = rig(
      { wideWindow: 0 },
      {
        execute: (g) => {
          requests.push(g.move);
          return requests.length === 1 ? pending : true;
        },
      },
    );
    r.move('R');
    r.advance(25);
    r.move("L'");
    r.move('U');
    r.advance(130);
    near(r.controls.diagnostics().correction, identity);
    assert.deepEqual(requests, ['M']);
    assert.equal(r.controls.animationBacklog.pending, 1);
    assert.equal(r.controls.animationBacklog.oldestAge, 130);
    assert(r.controls.animationRate(200) > 1);
    resolve(accepted);
    await pending;
    assert.equal(r.controls.animationBacklog.playing, false);
    assert.equal(r.controls.animationRate(200), 0);
    if (accepted) {
      assert.deepEqual(r.moves, ['M', correctedFace('U', wideFromFace('R').rotation)]);
      near(r.controls.diagnostics().correction, wideFromFace('R').rotation);
    } else {
      assert.deepEqual(r.moves, []);
      near(r.controls.diagnostics().displayed, identity);
      assert.match(r.controls.diagnostics().error, /rejected/);
      r.move('U');
      r.advance(125);
      assert.deepEqual(r.moves, ['U']);
    }
  }
  assert.equal(catchUpRate(300, { playing: true, pending: 10, oldestAge: 500 }), 300 / 24);
});

test('bounded backlog, exceptions and a stale acceptance after reset are contained', async () => {
  let resolve;
  const pending = new Promise((done) => {
    resolve = done;
  });
  const r = rig({ sliceWindow: 0 }, { execute: () => pending });
  r.pose(null, 5);
  r.move('F');
  for (let i = 0; i < 64; i++) r.move('U', { localTimestamp: null });
  assert.equal(r.controls.animationBacklog.pending, 64);
  r.move('U', { localTimestamp: null });
  assert.equal(r.controls.animationBacklog.pending, 0);
  assert.match(r.controls.diagnostics().error, /queue full/);
  r.controls.reset();
  resolve(true);
  await pending;
  near(r.controls.diagnostics().correction, identity);
  assert.deepEqual(r.moves, []);
  const failing = rig(
    { sliceWindow: 0, wideWindow: 0 },
    {
      execute() {
        throw Error('Busy');
      },
    },
  );
  failing.move('B');
  assert.equal(failing.controls.diagnostics().error, 'Busy');
  assert.equal(failing.controls.animationBacklog.playing, false);
});

test('return and neutral correction never feed the detector, gyro reset retains only committed corrections', () => {
  const r = rig({ smoothing: false, wideWindow: 0 });
  r.advance(20);
  r.move('R');
  r.advance(16);
  r.pose(angle(-90));
  r.move("L'");
  assert.deepEqual(r.moves, ['M']);
  assert(r.gestures[0].confirmed);
  assert(r.controls.diagnostics().gesture.landing);
  r.advance(140);
  r.pose(angle(-82));
  near(r.controls.diagnostics().calibrated, angle(8));
  for (let i = 0; i < 200; i++) {
    r.advance(10);
    r.pose(angle(-82));
  }
  const s = r.controls.diagnostics();
  near(s.calibrated, angle(8));
  assert(distance(s.displayed, identity) < 0.001);
  assert.equal(s.gesture.rate, 0);
  assert(s.neutral.correcting);
  r.controls.configure({ autocompensate: false });
  r.advance(10);
  r.pose(angle(-82));
  near(s.displayed, r.controls.diagnostics().displayed);
  r.controls.reset({ kind: 'gyro', pose: identity });
  near(r.controls.diagnostics().correction, angle(90));
  near(r.controls.diagnostics().displayed, identity);
  r.controls.reset({ kind: 'ufr', pose: identity });
  near(r.controls.diagnostics().correction, identity);
  assert.equal(r.timers.size, 0);
});

test('the spring continues across frames and discards turn momentum on landing and suspension', () => {
  const r = rig({ autocompensate: false }, { frames: true });
  r.advance(20);
  r.pose(angle(-90));
  r.advance(48);
  const partial = r.controls.diagnostics().displayed;
  assert(distance(partial, identity) > 0 && distance(partial, angle(-90)) > 0);
  r.move('R');
  r.advance(10);
  r.move("L'");
  const turn = r.controls.diagnostics();
  assert(turn.gesture.settling);
  near(turn.target, identity);
  r.advance(32);
  assert(distance(r.controls.diagnostics().displayed, identity) < distance(partial, identity));
  r.controls.suspend();
  const count = r.shown.length;
  r.advance(1000);
  assert.equal(r.shown.length, count);
  assert.equal(r.timers.size, 0);
  r.controls.configure({ smoothing: false });
  r.pose(angle(-58));
  near(r.controls.diagnostics().displayed, angle(32));
  r.controls.configure({ smoothing: true });
  r.advance(16);
  near(r.controls.diagnostics().displayed, angle(32));
});

test('zero windows disable recognition and suspension drops pending, stale and consumed motion', () => {
  const r = rig();
  r.move('D');
  r.advance(10);
  r.pose(null, 5);
  r.controls.suspend();
  r.advance(1000);
  assert.deepEqual(r.moves, []);
  assert.equal(r.timers.size, 0);
  r.move('U');
  r.advance(250);
  assert.deepEqual(r.moves, ['U']);
  r.controls.configure({ sliceWindow: 0, wideWindow: 0 });
  r.pose(null, 6);
  r.move('D');
  r.advance(1);
  r.move("U'");
  assert.deepEqual(r.moves, ['U', 'D', "U'"]);
  assert.equal(r.timers.size, 0);
  assert.equal(smartcubeTuning({ wideWindow: 550 }).wideWindow, 500);
  assert.equal(smartcubeTuning({ sliceWindow: 56 }).sliceWindow, 55);
  assert.equal(smartcubeTuning({ smoothing: 'false' }).smoothing, true);
  assert.equal(smartcubeTuning({ neutralSpeed: NaN }).neutralSpeed, 4);
});
