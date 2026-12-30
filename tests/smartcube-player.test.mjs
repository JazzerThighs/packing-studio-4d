import assert from 'node:assert/strict';
import test from 'node:test';
import { createCellController } from '../dist/input/cell-controller.mjs';
import { smartcubeTuning } from '../dist/input/smartcube-tuning.mjs';
import { identity, axisAngle, distance, inverse, matrix, multiply } from '../dist/input/cube-math.mjs';
import { gripRotations } from '../dist/input/cube-calibration.mjs';
import { camera, basis } from '../dist/view/geometry.mjs';
import { keyboardMove } from '../dist/core/keyboard.mjs';
import { puzzle } from '../dist/core/geometry.mjs';
import { gameInput } from '../dist/core/game/turns.mjs';
import { cameraAxes, orbitCamera, smartcubeMove } from '../dist/core/smartcube-moves.mjs';

const sensor = (axis, degrees) => axisAngle(basis[axis], ((axis === 1 ? -1 : 1) * degrees * Math.PI) / 180);
const near = (a, b) => assert(distance(a, b) < 1e-6);
const slots = puzzle.pts.map((_, i) => i);
const start = { groups: [slots], rotation: 0, board: 0 };
const view = (state = start, cam = basis, blend = 1, unrestrictedTurns = false) => ({
  state,
  cam: { physical: cam, hyper: cam },
  blend,
  settings: { unrestrictedTurns, keyboard: 'off' },
});
const faces = { L: 'Left', R: 'Right', U: 'Up', D: 'Down', F: 'Front', B: 'Back', RR: 'Inner', RRR: 'Outer' };

function rig(settings, initial = identity, grip) {
  let time = 0,
    seq = 0,
    available = true;
  const timers = new Map(),
    selections = [],
    moves = [],
    orbits = [];
  const controller = createCellController({
    settings: { smoothing: false, ...settings },
    grip,
    available: () => available,
    now: () => time,
    requestFrame: null,
    setTimer(fn, ms) {
      timers.set(++seq, { fn, at: time + ms });
      return seq;
    },
    cancelTimer: (key) => timers.delete(key),
    select: (cell) => selections.push(cell),
    execute: (cmd) => moves.push(cmd),
    orbit: (q) => orbits.push(q),
  });
  controller.reset(initial);
  function advance(ms) {
    const end = time + ms;
    for (;;) {
      const first = [...timers].sort(([, a], [, b]) => a.at - b.at)[0];
      if (!first || first[1].at > end) break;
      timers.delete(first[0]);
      time = first[1].at;
      first[1].fn();
    }
    time = end;
  }
  return {
    controller,
    advance,
    selections,
    moves,
    orbits,
    timers,
    block() {
      available = false;
    },
    face(move, fields) {
      controller.push({ type: 'MOVE', move, capturedAt: time, localTimestamp: time, ...fields });
    },
    pose(pose, ms = 20) {
      advance(ms);
      controller.push({ type: 'GYRO', pose, capturedAt: time });
    },
  };
}

test('inspection only, switching selectors and repeating the current face in either direction', () => {
  const t = rig();
  t.pose(sensor(0, 90));
  assert.equal(t.orbits.length, 1);
  near(t.orbits[0], inverse(sensor(0, 90)));
  t.face('R');
  t.advance(124);
  assert.deepEqual(t.selections, []);
  t.advance(1);
  for (const move of ["F'", 'F', 'U', 'U', 'R2', "R'"]) {
    t.face(move);
    t.advance(150);
  }
  assert.deepEqual(t.selections, ['Right', 'Front', 'Inner', 'Up', 'Inner', 'Right', 'Inner', 'Outer']);
  t.advance(3000);
  assert(t.controller.armed);
  t.pose(sensor(0, 90));
  t.pose(sensor(0, 180), 150);
  t.advance(125);
  assert.deepEqual(t.moves, [{ cell: 'Outer', axis: 0, direction: 1, layers: 1 }]);
  t.pose(sensor(0, 180));
  t.pose(sensor(0, 180).map((v) => -v));
  assert(!t.controller.armed);
  assert.equal(t.orbits.length, 1);
  t.pose(sensor(0, 205));
  assert.equal(t.orbits.length, 2);
  assert.equal(t.moves.length, 1);
});

test('each face cycles through its own cell, Inner, Outer and free inspection', () => {
  for (const face of 'LRUDFB') {
    const t = rig();
    for (const move of [face, face + "'", face]) {
      t.face(move);
      t.advance(150);
    }
    assert.deepEqual(t.selections, [faces[face], 'Inner', 'Outer']);
    t.face(face + "'");
    t.pose(sensor(0, 90));
    t.advance(250);
    assert.equal(t.selections.at(-1), null);
    assert.equal(t.controller.armed, false);
    assert.deepEqual(t.moves, []);
    assert.equal(t.orbits.length, 1);
    t.face(face);
    t.advance(150);
    assert.equal(t.selections.at(-1), faces[face]);
  }
});

test('switching faces, completing a move and cancelling all restart the same-face count', () => {
  const t = rig({ sliceWindow: 0 });
  for (const move of ['R2', 'F', 'F2', "U'", 'U2', 'U']) t.face(move);
  assert.deepEqual(t.selections, ['Right', 'Inner', 'Front', 'Inner', 'Outer', 'Up', 'Inner', 'Outer', null]);
  t.face('U2');
  t.pose(sensor(0, 90));
  t.face('U');
  assert.equal(t.selections.at(-1), 'Up');
  t.face('U2');
  t.controller.reset(identity);
  t.face('U');
  assert.equal(t.selections.at(-1), 'Up');
  assert.deepEqual(t.moves, [{ cell: 'Inner', axis: 0, direction: 1, layers: 1 }]);
});

test('all 48 cell twists work during the pairing window, including after a physical regrip', () => {
  const initial = sensor(1, 90);
  const ids = new Set();
  for (const [selector, cell] of Object.entries(faces))
    for (const axis of [0, 1, 2])
      for (const direction of [1, -1]) {
        const t = rig({}, initial);
        for (const face of selector) t.face(face);
        t.pose(multiply(sensor(axis, direction * 45), initial), 35);
        t.pose(multiply(sensor(axis, direction * 90), initial), 35);
        t.advance(125);
        assert.deepEqual(t.moves, [{ cell, axis, direction, layers: 1 }]);
        assert.equal(t.orbits.length, 0);
        const cmd = smartcubeMove(view(), t.moves[0]);
        const code = (direction > 0 ? ['KeyI', 'KeyJ', 'KeyO'] : ['KeyK', 'KeyL', 'KeyU'])[axis];
        assert.deepEqual(cmd, keyboardMove(start, 'hyper', { cell, layers: 1 }, code));
        ids.add(cmd.action);
        assert.deepEqual(smartcubeMove(view(cmd.next), { ...t.moves[0], direction: -direction }).next, start);
      }
  assert.equal(ids.size, 48);
});

test('M E S and inverses address all 24 middle permutations, move four 1Cs and leave Stack fixed', () => {
  const maps = new Set();
  for (const [selector, cell] of Object.entries(faces))
    for (const [axis, [a, b]] of ['RL', 'UD', 'BF'].entries())
      for (const reverse of [false, true]) {
        const t = rig();
        for (const face of selector) t.face(face);
        t.advance(140);
        const pair = reverse ? [b, a + "'"] : [a, b + "'"];
        if (cell === 'Left') pair.reverse();
        t.face(pair[0]);
        t.advance(40);
        t.face(pair[1]);
        t.advance(200);
        const direction = (reverse ? -1 : 1) * (axis === 2 ? 1 : -1);
        assert.deepEqual(t.moves, [{ cell, axis, direction, layers: 2 }]);
        assert.equal(t.selections.at(-1), null);
        const { next, action } = smartcubeMove(view(), t.moves[0]);
        const map = next.groups[0].map((i) => puzzle.rotations[next.rotation][i]);
        assert.equal(action.layers, 2);
        assert.equal(
          action.axis,
          ['LR', 'DU', 'BF', 'W'].findIndex((pair) => pair.includes(selector.length > 1 ? 'W' : selector)),
        );
        assert.equal(slots.filter((i) => puzzle.count[i] === 1 && map[i] !== i).length, 4);
        assert(slots.every((i) => !puzzle.pts[i][action.axis] || i === map[i]));
        maps.add(map.join(','));
        assert.deepEqual(smartcubeMove(view(next), { ...t.moves[0], direction: -direction }).next, start);
        const field = { active: slots, released: [], board: 0, rotation: 0, stack: [{ positions: [3] }] };
        const moved = gameInput(field, action);
        assert.deepEqual(moved.field.active, map);
        assert.equal(moved.field.stack, field.stack);
      }
  assert.equal(maps.size, 24);
});

test('slices have priority even if the core swing arrives before the faces', () => {
  for (const lead of ['early', 'between', 'late']) {
    const t = rig();
    t.face('F');
    t.advance(130);
    if (lead === 'early') t.pose(sensor(0, -90));
    t.face('R');
    if (lead === 'between') t.pose(sensor(0, -90));
    t.advance(lead === 'between' ? 90 : 110);
    t.face("L'");
    if (lead === 'late') t.pose(sensor(0, -90));
    t.advance(300);
    assert.deepEqual(t.moves, [{ cell: 'Front', axis: 0, direction: -1, layers: 2 }]);
    assert.deepEqual(t.selections, ['Front', null]);
    assert.deepEqual(t.orbits, []);
  }
  const idle = rig();
  idle.face('R');
  idle.advance(25);
  idle.face("L'");
  assert.deepEqual(idle.selections, []);
  assert.deepEqual(idle.moves, []);
});

test('only timely opposing inverse faces pair, with doubles and recovered reports handled separately', () => {
  const t = rig();
  t.face("U'", { localTimestamp: null });
  t.face('R', { cubeTimestamp: 1 });
  t.advance(20);
  t.face("L'", { cubeTimestamp: 140 });
  t.advance(130);
  t.face('B');
  t.advance(10);
  t.face('F');
  t.advance(130);
  assert.deepEqual(t.selections, ['Right', 'Left', 'Back', 'Front']);
  assert.deepEqual(t.moves, []);
  const noPair = rig({ sliceWindow: 0 });
  noPair.face('U');
  noPair.face("D'");
  noPair.pose(sensor(2, -90));
  assert.deepEqual(noPair.moves, [{ cell: 'Down', axis: 2, direction: -1, layers: 1 }]);
});

test('speed and endpoint tolerance reject drift, partial and diagonal strokes, then allow a deliberate turn', () => {
  const t = rig({ moveSpeed: 200, moveTolerance: 10, sliceWindow: 0 });
  t.face('B');
  for (let i = 1; i <= 9; i++) t.pose(sensor(0, i * 10), 100);
  t.pose(sensor(0, 92), 20);
  t.pose(identity, 500);
  t.pose(axisAngle([1, 1, 0], Math.PI / 2));
  t.pose(identity, 500);
  t.pose(sensor(1, 72), 150);
  assert.equal(t.moves.length, 0);
  assert.equal(t.orbits.length, 0);
  t.pose(sensor(1, 85), 30);
  assert.deepEqual(t.moves, [{ cell: 'Back', axis: 1, direction: 1, layers: 1 }]);
  assert.equal(smartcubeTuning({ moveSpeed: 0 }).moveSpeed, 30);
  assert.equal(smartcubeTuning({ moveTolerance: 100 }).moveTolerance, 40);
  assert.equal(smartcubeTuning({ controlPuzzle: 'false' }).controlPuzzle, true);
});

test('a 200 Hz quarter turn clears the same speed gate without leaking its last 25 degrees into orbit', () => {
  const t = rig({ sliceWindow: 0, moveSpeed: 180 });
  t.face('L');
  for (let degrees = 1; degrees <= 90; degrees++) t.pose(sensor(2, degrees), 5);
  assert.deepEqual(t.moves, [{ cell: 'Left', axis: 2, direction: 1, layers: 1 }]);
  assert.deepEqual(t.orbits, []);
  t.pose(sensor(2, 100));
  assert.equal(t.orbits.length, 1);
  const slow = rig({ sliceWindow: 0, moveSpeed: 210 });
  slow.face('L');
  for (let degrees = 1; degrees <= 90; degrees++) slow.pose(sensor(2, degrees), 5);
  assert.deepEqual(slow.moves, []);
});

test('slow inspection inside the neutral zone corrects drift without arming a move', () => {
  const drift = (neutralCutoff, autocompensate = true) => {
    const t = rig({ neutralCutoff, autocompensate });
    t.pose(identity);
    for (let i = 1; i <= 20; i++) t.pose(sensor(0, i * 0.2), 50);
    assert.deepEqual(t.moves, []);
    assert.equal(t.controller.armed, false);
    return distance(
      identity,
      t.orbits.reduce((q, delta) => multiply(delta, q), identity),
    );
  };
  assert(drift(6) < drift(2));
  assert(Math.abs(drift(6, false) - drift(2)) < 1e-6);
});

test('camera orientation is a signed permutation in all 24 grips, including rolled and rear views', () => {
  for (const q of gripRotations) {
    const cam = { physical: basis, hyper: basis };
    orbitCamera(cam, 1, q);
    assert.equal(cam.physical, basis);
    const m = matrix(q);
    const axes = cameraAxes(cam.hyper);
    assert.equal(new Set(axes.map((x) => x.axis)).size, 3);
    for (const [screen, { axis, sign }] of axes.entries()) assert(Math.abs(m[axis * 3 + screen] - sign) < 1e-8);
  }
  for (const cam of [camera(), camera(40, 32)]) assert.deepEqual(cameraAxes(cam), cameraAxes(basis));
  const input = { cell: 'Right', axis: 0, direction: 1, layers: 1 };
  assert.equal(smartcubeMove(view(start, camera(180, 0), 0), input).action, 'Right-YZ');
  assert.deepEqual(
    smartcubeMove(view(start, camera(90, 0)), input),
    keyboardMove(start, 'hyper', { cell: 'Right' }, 'KeyU'),
  );
  const grip = sensor(2, 90);
  const t = rig({ sliceWindow: 0 }, identity, grip);
  t.face('F');
  t.pose(sensor(0, 90));
  assert.deepEqual(t.moves, [{ cell: 'Front', axis: 1, direction: -1, layers: 1 }]);
});

test('restricted Physical respects unavailable axes and never downgrades a middle slice into an outside turn', () => {
  const input = { cell: 'Up', axis: 0, direction: 1, layers: 1 };
  const restricted = view(start, basis, 0);
  assert.match(smartcubeMove(restricted, input).error, /Physical/);
  assert.equal(smartcubeMove(restricted, { ...input, axis: 1 }).action, 'Up-180');
  assert.match(smartcubeMove(restricted, { ...input, layers: 2 }).error, /middle slices/);
  const unlocked = view(start, basis, 0, true);
  for (const layers of [1, 2])
    assert.deepEqual(smartcubeMove(unlocked, { ...input, layers }), smartcubeMove(view(), { ...input, layers }));
});

test('interruptions cancel pending selectors and pending turns, with no delayed move into another workspace', () => {
  const t = rig();
  t.face('F');
  t.controller.reset(identity);
  t.advance(250);
  assert.deepEqual(t.selections, []);
  t.face('L');
  t.advance(145);
  t.pose(sensor(2, 90));
  t.block();
  t.advance(200);
  assert.equal(t.controller.armed, false);
  assert.equal(t.timers.size, 0);
  assert.deepEqual(t.moves, []);
  const off = rig({ controlPuzzle: false });
  off.face('U');
  off.pose(sensor(0, 90));
  off.advance(200);
  assert.deepEqual([off.moves, off.selections, off.orbits], [[], [], []]);
});
