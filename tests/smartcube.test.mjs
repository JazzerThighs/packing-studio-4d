import assert from 'node:assert/strict';
import test from 'node:test';
import { createBluetoothCube } from '../dist/input/bluetooth-cube.mjs';
import { createCubeProvider } from '../dist/input/smartcube.mjs';
import { cubeReport, validCubeState, turnVerification } from '../dist/input/cube-reports.mjs';
import { calibrationFrame, gyroDelta } from '../dist/input/cube-calibration.mjs';
import { createCellController } from '../dist/input/cell-controller.mjs';
import { axisAngle, inverse, multiply } from '../dist/input/cube-math.mjs';
import { getRegisteredProtocols } from '../dist/vendor/smartcube/smartcube.mjs';

const mac = '01:23:45:67:89:AB';
const axes = 'URFDLB';
const solved = (n) => Array.from(axes, (face) => face.repeat(n)).join('');
const tick = () => new Promise((resolve) => setImmediate(resolve));
const identity = [0, 0, 0, 1];
const near = (a, b) => assert(a.every((v, i) => Math.abs(v - b[i]) < 1e-8), a + ' != ' + b);

function radio(properties = {}) {
  const listeners = new Set();
  return {
    deviceMAC: mac, capabilities: { gyroscope: true },
    closes: 0, listeners,
    events$: {
      subscribe(observer) {
        listeners.add(observer);
        return { unsubscribe: () => listeners.delete(observer) };
      },
    },
    send(event) { listeners.forEach((observer) => observer.next(event)); },
    move(move, extra) { this.send({ type: 'MOVE', move, ...extra }); },
    pair(face) { this.move(face); this.move(face + "'"); },
    faces(grip = 'UFR') { for (const face of grip) this.pair(face); },
    pose(x = 0, y = 0, z = 0, w = 1) { this.send({ type: 'GYRO', quaternion: { x, y, z, w } }); },
    async disconnect() { this.closes++; },
    ...properties,
  };
}

async function fixture(connectSmartCube, now = () => 0) {
  const calls = [], events = [];
  const provider = createCubeProvider({
    environment: { isSecureContext: true, navigator: { bluetooth: { requestDevice() {} } } },
    library: async () => ({
      connectSmartCube(options) {
        calls.push(options);
        return connectSmartCube(options);
      },
    }),
  });
  const cube = createBluetoothCube(provider, now);
  cube.subscribe((event) => events.push(event));
  await cube.load();
  return { cube, events, calls };
}

test('same six adapters, normalized notation, finite poses and capture timestamps', () => {
  assert.equal(getRegisteredProtocols().length, 6);
  assert.equal(cubeReport({ type: 'MOVE', face: 2, direction: 2 }).move, 'F2');
  assert.equal(cubeReport({ type: 'MOVE', move: ' R′ ', timestamp: 23 }, 22).move, "R'");
  assert.equal(cubeReport({ type: 'MOVE', move: 'R', timestamp: 23 }, 22).capturedAt, 22);
  assert.equal(cubeReport({ type: 'MOVE', move: 'R', timestamp: 21, localTimestamp: 8 }, 22).capturedAt, 8);
  assert.equal(cubeReport({ type: 'MOVE', move: 'M' }), null);
  assert.equal(cubeReport({ type: 'MOVE', face: 99, direction: 0 }), null);
  assert.equal(cubeReport({ type: 'GYRO', quaternion: { x: 0, y: 0, z: NaN, w: 1 } }), null);
  assert.equal(cubeReport({ type: 'GYRO', quaternion: { x: 0, y: 0, z: 0, w: 0 } }), null);
  near(cubeReport({ type: 'GYRO', quaternion: { x: 2, y: 1, z: 2, w: 0 } }).pose, [-2/3, 2/3, 1/3, 0]);
  assert(validCubeState(solved(4)) && validCubeState(solved(9)));
  assert(!validCubeState('U'.repeat(54)));
  const verify = turnVerification(() => {});
  assert(!verify({ type: 'MOVE', move: 'F' }));
  assert(!verify({ type: 'MOVE', move: "F'", localTimestamp: null }));
  assert(!verify({ type: 'MOVE', move: 'U2' }));
  assert(verify({ type: 'MOVE', move: "F'" }));
});

test('a grip is one of 24 proper rotations, including all three opposite faces', () => {
  const mapped = new Set();
  for (const U of axes) for (const F of axes) for (const R of axes) {
    const frame = calibrationFrame({ U, F, R });
    if (!frame) continue;
    const { mapping } = frame;
    assert.equal(mapping[U] + mapping[F] + mapping[R], 'UFR');
    const opposite = (face) => axes[(axes.indexOf(face) + 3) % 6];
    assert.equal(mapping[opposite(U)] + mapping[opposite(F)] + mapping[opposite(R)], 'DBL');
    mapped.add(Object.keys(mapping).sort().map((f) => mapping[f]).join(''));
    near(gyroDelta(frame, frame.rotation, frame.rotation), identity);
  }
  assert.equal(mapped.size, 24);
  assert(!calibrationFrame({ U: 'U', F: 'D' }));
  assert(!calibrationFrame({ U: 'U', F: 'F', R: 'L' }));
});

test('unavailable browsers never load the decoder, permission and selection failures can retry', async () => {
  let imported = false;
  const disabled = createCubeProvider({ environment: {}, library() { imported = true; } });
  await assert.rejects(disabled.load(), /Web Bluetooth/);
  assert(!imported);
  const { cube, calls } = await fixture(({ onStatus, deviceSelection }) => {
    onStatus('Select your cube…');
    throw new DOMException('picker', deviceSelection === 'any' ? 'SecurityError' : 'NotFoundError');
  });
  assert.equal(calls.length, 0);
  const pending = cube.connect();
  assert.equal(calls[0].deviceSelection, 'filtered', 'request starts on the click stack');
  await pending;
  assert.match(cube.read().message, /No cube selected/);
  await cube.connect({ all: true });
  assert.match(cube.read().message, /permission denied/);
  assert.equal(cube.read().phase, 'idle');
});

test('an address prompt is recoverable and only a confirmed supplied address is returned', async () => {
  const link = radio({ deviceMAC: mac.toLowerCase() });
  const { cube } = await fixture(async (options) => {
    const address = await options.macAddressProvider({}, true);
    if (!address) throw Error('address missing');
    return link;
  });
  assert.equal(await cube.connect(), undefined);
  assert(cube.read().addressRequired);
  assert.equal(await cube.connect({ manualMac: mac }), mac);
  assert(!cube.read().addressRequired);
  await cube.disconnect();
  assert.equal(await cube.connect({ manualMac: '01:23:45:67:89:00' }), null);
  await cube.disconnect();
  assert.equal(link.closes, 2);
});

test('facelet verification waits for live valid data and tears down a failed link', async () => {
  const link = radio({ deviceMAC: '', protocol: { id: 'gocube' }, capabilities: { facelets: true } });
  const subscribe = link.events$.subscribe;
  link.events$.subscribe = (observer) => {
    observer.next({ type: 'FACELETS', facelets: solved(9) });
    return subscribe(observer);
  };
  let command;
  link.sendCommand = async (value) => { command = value.type; };
  const { cube } = await fixture(() => link);
  const pending = cube.connect();
  await tick();
  assert.equal(command, 'REQUEST_FACELETS');
  link.send({ type: 'FACELETS', facelets: 'invalid' });
  await tick();
  assert.equal(cube.read().phase, 'connecting');
  link.send({ type: 'FACELETS', facelets: solved(9) });
  await pending;
  assert.equal(cube.read().phase, 'faces');
  assert.equal(link.listeners.size, 1);
  await cube.disconnect();
  link.sendCommand = async () => { throw new DOMException('Lost', 'NetworkError'); };
  await cube.connect();
  assert.equal(cube.read().phase, 'idle');
  assert.equal(link.closes, 2);
  assert.equal(link.listeners.size, 0);
});

test('turn verification, cancellation and a late chooser result cannot leak into a new session', async () => {
  const delayed = radio(), verifying = radio({ deviceMAC: '', capabilities: { facelets: false } }), current = radio();
  let resolve;
  const first = new Promise((done) => { resolve = done; });
  const queue = [first, verifying, current];
  const { cube, calls, events } = await fixture(() => queue.shift());
  const original = cube.connect();
  await cube.connect();
  assert.equal(calls.length, 1, 'double click ignored');
  await cube.disconnect();
  assert(calls[0].signal.aborted);
  const pending = cube.connect();
  await tick();
  verifying.send({ type: 'FACELETS', facelets: solved(9) });
  verifying.move('R');
  assert.equal(cube.read().phase, 'connecting');
  await cube.disconnect();
  await pending;
  assert.equal(verifying.listeners.size, 0);
  assert.equal(verifying.closes, 1);
  await cube.connect();
  calls[0].onStatus('Connecting…');
  resolve(delayed);
  await original;
  assert.equal(delayed.closes, 1);
  assert.equal(current.listeners.size, 1);
  assert.equal(cube.read().phase, 'faces');
  assert.deepEqual(events, []);
  await cube.disconnect();
});

test('setup consumes UFR pairs, rejects impossible assignments and supports turn-only grips', async () => {
  const link = radio({ capabilities: { gyroscope: false } });
  const { cube, events } = await fixture(() => link);
  await cube.connect();
  link.pose();
  link.move('R', { localTimestamp: null });
  link.move('L2');
  assert.deepEqual(cube.read().faces, {});
  link.move('U');
  link.move("L'");
  assert.equal(cube.read().undo, true);
  link.move("U'");
  link.pair('D');
  assert.deepEqual(cube.read().faces, { U: 'U' });
  link.pair('R');
  link.pair('F'); // Mirrored.
  assert.equal(cube.read().step, 2);
  link.pair('B');
  assert.equal(cube.read().phase, 'ready');
  assert.equal(cube.read().gyro, false);
  assert.deepEqual(events, []);
  link.move('R′');
  link.move('L2');
  link.move('F', { localTimestamp: null, serial: 43, cubeTimestamp: 250 });
  assert.deepEqual(events.map((e) => e.move), ["F'", 'B2', 'L']);
  assert.equal(events[2].deviceMove, 'F');
  assert.equal(events[2].cubeTimestamp, 250);
  assert.equal(events[2].localTimestamp, null);
  assert.equal(events[2].serial, 43);
  cube.calibrate('gyro');
  assert.equal(cube.read().phase, 'ready');
  cube.calibrate('ufr');
  link.faces();
  link.move('U');
  assert.deepEqual(cube.read().recent, ['U']);
  assert.equal(events.length, 4);
  await cube.disconnect();
});

test('gyro neutral requires a fresh reading, supports independent resets and gates calibration', async () => {
  const link = radio();
  let time = 0;
  const { cube, events } = await fixture(() => link, () => time);
  await cube.connect();
  link.pose();
  link.faces();
  assert.equal(cube.read().phase, 'neutral');
  link.move('D');
  cube.confirmNeutral();
  assert.equal(cube.read().phase, 'neutral');
  // Age this sample on the fixture clock, independent of Node startup time.
  link.send({ type: 'GYRO', capturedAt: time, quaternion: { x: 0, y: 0, z: 0, w: 1 } });
  time = 2000;
  cube.confirmNeutral();
  assert.equal(cube.read().phase, 'neutral');
  time = 0;
  link.pose();
  cube.confirmNeutral();
  assert.equal(cube.read().phase, 'ready');
  near(cube.read().pose, identity);
  assert.deepEqual(events, []);
  link.pose(0, 1, 0);
  near(events[0].pose, [0, 0, Math.SQRT1_2, Math.SQRT1_2]);
  cube.calibrate('gyro');
  link.pose(0, 1, 0);
  cube.confirmNeutral();
  near(cube.read().pose, identity);
  cube.calibrate('ufr');
  // The new UFR calibration is performed in a different physical grip.
  link.pose();
  link.faces('URB');
  near(cube.read().pose, identity);
  link.move('R');
  assert.equal(events[1].move, 'F');
  cube.calibrate();
  link.pose();
  link.faces();
  cube.turnsOnly();
  link.pose(0, 1);
  assert.equal(cube.read().phase, 'ready');
  assert.equal(cube.read().pose, null);
  assert.equal(events.length, 2);
  await cube.disconnect();
});

test('the saved neutral angle stays on the monitor while gameplay sees a pure quarter in each hand axis', async () => {
  const link = radio();
  const { cube } = await fixture(() => link);
  const send = ([x, y, z, w]) => link.send({
    type: 'GYRO', capturedAt: 0, quaternion: { x: -x, y: z, z: y, w },
  });
  const frame = calibrationFrame({ U: 'U', F: 'R', R: 'B' });
  const basis = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  const moves = [], previews = [], orbits = [];
  const controller = createCellController({
    settings: { smoothing: false, sliceWindow: 0 },
    now: () => 0,
    select() {},
    execute: (move) => moves.push(move),
    preview: (q) => previews.push(q),
    orbit: (q) => orbits.push(q),
  });
  await cube.connect();
  cube.controls.configure({ smoothing: false, sliceWindow: 0, wideWindow: 0 });
  cube.subscribe(controller.push);
  send(identity);
  link.faces('URB');
  for (const degrees of [0, 15, 30, 45, 70, 90]) {
    if (degrees) cube.calibrate('gyro');
    const grip = axisAngle([1, -2, 3], degrees * Math.PI / 180);
    const ref = multiply(grip, inverse(frame.rotation));
    const report = (change) =>
      send(multiply(ref, multiply(frame.rotation, multiply(change, inverse(frame.rotation)))));
    send(ref);
    cube.confirmNeutral(grip);
    near(cube.read().pose, identity);
    near(cube.controls.diagnostics().displayed, grip);
    for (const axis of [0, 1, 2]) for (const direction of [-1, 1]) {
      controller.reset(identity);
      const change = (angle) => axisAngle(basis[axis], (axis === 1 ? -1 : 1) * direction * angle);
      const expected = (angle) => axisAngle(basis[axis], -direction * angle);
      report(change(0.4));
      near(orbits.at(-1), expected(0.4));
      report(identity);
      link.move('R', { capturedAt: 0 }); // Maps to F in this UFR calibration.
      report(change(0.5));
      near(previews.at(-1), expected(0.5));
      report(change(Math.PI / 2));
      near(previews.at(-1), expected(Math.PI / 2));
      near(cube.controls.diagnostics().displayed, multiply(grip, change(Math.PI / 2)));
      assert.deepEqual(moves.at(-1), { cell: 'Front', axis, direction, layers: 1 });
    }
  }
  assert.equal(moves.length, 36);
  await cube.disconnect();
});

test('late gyro can be enabled without repeating six turns, visibility and link loss drop stale data', async () => {
  const a = radio(), b = radio();
  const links = [a, b];
  let time = 0;
  const { cube, events } = await fixture(() => links.shift(), () => time);
  const reports = [];
  const remove = cube.subscribe((event) => reports.push(event));
  await cube.connect();
  a.faces();
  assert.equal(cube.read().phase, 'ready', 'missing motion does not block a family advertising a gyro');
  a.pose();
  cube.calibrate('gyro');
  assert.equal(cube.read().phase, 'neutral');
  cube.turnsOnly();
  cube.setActive(false);
  a.move('U');
  time = 5;
  cube.setActive(true);
  a.move('L', { capturedAt: 4 });
  a.move('B', { capturedAt: 6 });
  assert.deepEqual(reports.map((e) => e.move), ['B']);
  remove();
  const old = [...a.listeners][0];
  a.send({ type: 'DISCONNECT' });
  assert.equal(cube.read().phase, 'idle');
  assert.equal(a.closes, 1);
  assert.equal(a.listeners.size, 0);
  await cube.connect();
  b.faces();
  old.next({ type: 'MOVE', move: 'F' });
  old.complete();
  b.move('R');
  assert.deepEqual(events.map((e) => e.move), ['B', 'R']);
  assert.equal(reports.length, 1);
  assert.equal(cube.read().phase, 'ready');
  [...b.listeners][0].error(Error('Connection lost'));
  assert.equal(b.closes, 1);
  assert.equal(cube.read().phase, 'idle');
  assert.equal(cube.read().count, 0);
});
