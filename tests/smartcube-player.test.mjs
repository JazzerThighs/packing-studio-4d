import assert from 'node:assert/strict';
import test from 'node:test';
import { createCellController } from '../dist/input/cell-controller.mjs';
import { smartcubeTuning } from '../dist/input/smartcube-tuning.mjs';
import { identity, axisAngle, distance, inverse, matrix, multiply } from '../dist/input/cube-math.mjs';
import { gripRotations } from '../dist/input/cube-calibration.mjs';
import { camera, basis, cellGroups, model, physicalPoint, project, stickerScene, sub3 } from '../dist/view/geometry.mjs';
import { cellPreview } from '../dist/view/cell-preview.mjs';
import { shapeExample } from '../dist/core/workspace.mjs';
import { cells, turns } from '../dist/core/moves.mjs';
import { defaults } from '../dist/ui/startup-defaults.mjs';
import { keyboardMove } from '../dist/core/keyboard.mjs';
import { puzzle } from '../dist/core/geometry.mjs';
import { gameInput } from '../dist/core/game/turns.mjs';
import { cameraAxes, cellPose, orbitCamera, smartcubeCell, smartcubeMove } from '../dist/core/smartcube-moves.mjs';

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

function rig(settings, initial = identity, board) {
  let time = 0,
    seq = 0,
    available = true;
  const timers = new Map(),
    selections = [],
    directions = [],
    moves = [],
    previews = [],
    orbits = [];
  const controller = createCellController({
    settings: { smoothing: false, ...settings },
    resolveCell: board && ((direction) => smartcubeCell(board, direction)),
    available: () => available,
    now: () => time,
    requestFrame: null,
    setTimer(fn, ms) {
      timers.set(++seq, { fn, at: time + ms });
      return seq;
    },
    cancelTimer: (key) => timers.delete(key),
    select(cell, direction) {
      selections.push(cell);
      if (cell) directions.push(direction);
    },
    preview: (pose) => previews.push(pose),
    execute: (cmd) => moves.push(cmd),
    orbit(q) {
      orbits.push(q);
      if (board) orbitCamera(board.cam, board.blend, q);
    },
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
    directions,
    moves,
    previews,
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
  assert.deepEqual(t.selections, ['Right', 'Up', 'Inner', 'Back', 'Inner', 'Right', 'Inner', 'Outer']);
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
  const afterX = { L: 'Left', R: 'Right', U: 'Back', D: 'Front', F: 'Up', B: 'Down' };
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
    assert.equal(t.selections.at(-1), afterX[face]);
  }
});

test('switching faces, completing a move and cancelling all restart the same-face count', () => {
  const t = rig({ sliceWindow: 0 });
  for (const move of ['R2', 'F', 'F2', "U'", 'U2', 'U']) t.face(move);
  assert.deepEqual(t.selections, ['Right', 'Inner', 'Front', 'Inner', 'Outer', 'Up', 'Inner', 'Outer', null]);
  t.face('U2');
  t.pose(sensor(0, 90));
  t.face('U');
  assert.equal(t.selections.at(-1), 'Back');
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
        // After y, F is on the left and R is at the front.
        for (const face of selector) t.face(({ L: 'F', F: 'R', R: 'B', B: 'L' })[face] ?? face);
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

test('consecutive turns keep their full angle through slow starts, dips and a delayed next selector', () => {
  const t = rig();
  let start = identity;
  for (const [i, cell] of ['Front', 'Up', 'Back', 'Down', 'Front'].entries()) {
    t.face('F');
    // A brisk finish after 31 degrees of gradual acceleration. Measuring
    // from the first fast sample alone sees only 59 degrees.
    for (const [angle, ms] of [[4, 50], [13, 90], [23, 90], [31, 75], [45, 35], [65, 40], [82, 40], [90, 35]]) {
      t.pose(multiply(sensor(0, angle), start), ms);
    }
    start = multiply(sensor(0, 90), start);
    // The next face can arrive while the previous slice window is open.
    if (i === 4) t.advance(130);
    near(t.previews.at(-1), inverse(sensor(0, 90)));
    assert.equal(t.selections.filter(Boolean).at(-1), cell);
  }
  assert.deepEqual(t.moves, ['Front', 'Up', 'Back', 'Down', 'Front'].map((cell) =>
    ({ cell, axis: 0, direction: 1, layers: 1 })));
  assert.deepEqual(t.orbits, []);
  assert.equal(t.controller.armed, false);
});

test('detectors and paired slices follow all 24 hand grips, including a core swing before both reports', () => {
  const normals = ['L', 'U', 'B'], opposite = ['R', 'D', 'F'];
  for (const q of gripRotations) {
    const m = matrix(q);
    for (const axis of [0, 1, 2]) {
      const column = m.slice(3 * axis, 3 * axis + 3);
      const held = column.findIndex((v) => Math.abs(v) > 0.5);
      const sign = Math.sign(column[held]);
      for (const side of [1, -1]) {
        const t = rig({}, q);
        const name = (sign * side > 0 ? normals : opposite)[held];
        t.face((side > 0 ? normals : opposite)[axis]);
        t.advance(130);
        assert.deepEqual(t.selections, [faces[name]]);
        t.pose(multiply(sensor(held, 90), q));
        t.face(normals[axis]);
        t.advance(12);
        t.face(opposite[axis] + "'");
        t.advance(250);
        assert.deepEqual(t.moves, [{
          cell: faces[name], axis: held, direction: sign * (held === 1 ? -1 : 1), layers: 2,
        }]);
        assert.deepEqual(t.orbits, []);
      }
    }
  }
});

test('selection previews compound hand motion without orbit, including buffered and provisional motion', () => {
  const t = rig();
  t.face('U');
  const tilt = multiply(sensor(2, 26), sensor(0, 30));
  t.pose(tilt);
  assert.deepEqual(t.previews, []);
  t.advance(120);
  near(t.previews.at(-1), multiply(inverse(sensor(2, 26)), inverse(sensor(0, 30))));
  t.pose(identity);
  t.pose(sensor(1, 70));
  t.pose(sensor(1, 88));
  near(t.previews.at(-1), sensor(1, 88));
  assert.deepEqual(t.moves, []);
  t.controller.reset(sensor(1, 88));
  t.advance(500);
  assert.deepEqual([t.moves, t.orbits], [[], []]);
  assert.deepEqual(t.selections, ['Up', null]);
});

test('a sparse second quarter uses the configured speed and an actual gap rebases without moving', () => {
  for (const speed of [120, 180]) {
    const t = rig({ moveSpeed: speed });
    t.face('R');
    t.pose(sensor(2, 90), 40);
    t.advance(150);
    t.face('R');
    t.pose(sensor(2, 180), 572);
    t.advance(150);
    assert.equal(t.moves.length, speed === 120 ? 2 : 1);
    if (speed === 120) t.face('R');
    t.pose(sensor(2, 270), 1200);
    near(t.previews.at(-1), identity);
    t.pose(sensor(2, 360), 80);
    t.advance(150);
    assert.equal(t.moves.length, speed === 120 ? 3 : 2);
    assert.deepEqual(t.orbits, []);
  }
});

test('a held partial tilt can finish deliberately without a return to neutral', () => {
  const t = rig();
  t.face('B');
  for (let i = 0; i < 20; i++) t.pose(sensor(0, 40), 100);
  near(t.previews.at(-1), inverse(sensor(0, 40)));
  assert.deepEqual(t.moves, []);
  for (const angle of [47, 57, 70, 84, 90]) t.pose(sensor(0, angle), 35);
  t.advance(130);
  assert.deepEqual(t.moves, [{ cell: 'Back', axis: 0, direction: 1, layers: 1 }]);
  assert.deepEqual(t.orbits, []);
});

test('mixed axes stay pure when the hand is tilted after calibration', () => {
  const tilt = sensor(2, 35);
  const t = rig({}, tilt);
  let pose = identity;
  const turn = (face, axis, direction) => {
    t.face(face);
    const change = sensor(axis, direction * 90);
    pose = multiply(change, pose);
    t.pose(multiply(tilt, pose), 60);
    t.advance(140);
    near(t.previews.at(-1), axisAngle(basis[axis], -direction * Math.PI / 2));
  };
  turn('U', 0, 1);
  turn('F', 1, -1);
  turn('D', 2, 1);
  turn('D', 2, -1);
  assert.deepEqual(t.moves, [
    { cell: 'Up', axis: 0, direction: 1, layers: 1 },
    { cell: 'Up', axis: 1, direction: -1, layers: 1 },
    { cell: 'Right', axis: 2, direction: 1, layers: 1 },
    { cell: 'Down', axis: 2, direction: -1, layers: 1 },
  ]);
  assert.deepEqual(t.orbits, []);
});

test('turning the yellow face on top after inspecting upside down selects and turns the uppermost cell', () => {
  for (const blend of [0, 1]) {
    const board = view(start, camera(), blend, true);
    const t = rig({}, identity, board);
    t.pose(sensor(0, 180));
    t.face('D');
    t.advance(130);
    assert.deepEqual(t.directions, ['Up']);
    assert.deepEqual(t.selections, ['Down']); // The board’s −Y now points up.
    const visible = board.cam[blend ? 'hyper' : 'physical'];
    assert(visible[1][1] < 0);
    t.pose(multiply(sensor(1, 90), sensor(0, 180)));
    t.advance(140);
    assert.equal(t.moves.length, 1);
    assert.equal(t.moves[0].cell, 'Down');
    assert.deepEqual(smartcubeMove(board, t.moves[0]),
      smartcubeMove(view(start, basis, blend, true), { cell: 'Down', axis: 1, direction: -1, layers: 1 }));
    assert.equal(board.cam[blend ? 'hyper' : 'physical'], visible);
    t.face('D');
    t.advance(130);
    assert.deepEqual(t.directions, ['Up', 'Up']);
    assert.equal(t.selections.at(-1), 'Down');
  }
});

test('inspection orbits the board with every detector, while committed twists leave the camera behind', () => {
  for (const blend of [0, 1]) for (const pose of gripRotations) {
    const board = view(start, basis, blend, true);
    const t = rig({ sliceWindow: 0 }, identity, board);
    t.pose(pose);
    for (const face of 'ULFDRB') {
      t.face(face);
      assert.equal(t.selections.at(-1), faces[face]);
      const held = t.directions.at(-1);
      const index = cells.indexOf(faces[face]), screen = cells.indexOf(held);
      const v = board.cam[blend ? 'hyper' : 'physical'][index >> 1];
      assert(Math.abs(v[screen >> 1] - (screen % 2 === index % 2 ? 1 : -1)) < 1e-7);
    }
    t.face('B');
    t.face('B');
    assert.deepEqual(t.selections.slice(-2), ['Inner', 'Outer']);
    t.face('F');
    const cameraBefore = board.cam[blend ? 'hyper' : 'physical'];
    t.pose(multiply(sensor(0, 90), pose));
    assert.equal(t.moves[0].cell, 'Front');
    assert.equal(board.cam[blend ? 'hyper' : 'physical'], cameraBefore);
    t.face('F');
    const result = cells.indexOf(t.selections.at(-1));
    const [x, y, z] = cameraBefore[2]; // x quarter sends the former front vector to (x,z,−y).
    const normal = cameraBefore[result >> 1].map(v => (result % 2 ? v : -v));
    assert(Math.hypot(...sub3(normal, [x, z, -y])) < 1e-7);
  }
});

test('a slice after inverted inspection uses the visible cell and maps its axis once', () => {
  const board = view(start, basis);
  const t = rig({}, identity, board);
  t.pose(sensor(0, 180));
  t.face('D');
  t.advance(130);
  t.face('B');
  t.advance(30);
  t.face("F'");
  assert.deepEqual(t.moves, [{ cell: 'Down', axis: 2, direction: -1, layers: 2 }]);
  assert.deepEqual(smartcubeMove(board, t.moves[0]),
    smartcubeMove(view(), { cell: 'Down', axis: 2, direction: 1, layers: 2 }));
});

test('turns-only connections retain the calibrated faces and can still use a slice', () => {
  const t = rig({}, null);
  t.face('F');
  t.advance(140);
  t.face('U');
  t.advance(40);
  t.face("D'");
  assert.deepEqual(t.moves, [{ cell: 'Front', axis: 1, direction: -1, layers: 2 }]);
  assert.deepEqual(t.previews, []);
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
    for (const [screen, { axis, sign }] of axes.entries()) {
      assert(Math.abs(m[axis * 3 + screen] - sign) < 1e-8);
      near(cellPose(axes, axisAngle(basis[screen], 0.64)), axisAngle(basis[axis], sign * 0.64));
    }
  }
  for (const cam of [camera(), camera(40, 32)]) assert.deepEqual(cameraAxes(cam), cameraAxes(basis));
  const input = { cell: 'Right', axis: 0, direction: 1, layers: 1 };
  assert.equal(smartcubeMove(view(start, camera(180, 0), 0), input).action, 'Right-YZ');
  assert.deepEqual(
    smartcubeMove(view(start, camera(90, 0)), input),
    keyboardMove(start, 'hyper', { cell: 'Right' }, 'KeyU'),
  );
  const t = rig({ sliceWindow: 0 }, identity, view(start, basis));
  t.pose(sensor(2, 90));
  t.face('F');
  t.pose(multiply(sensor(0, 90), sensor(2, 90)));
  assert.deepEqual(t.moves, [{ cell: 'Front', axis: 0, direction: 1, layers: 1 }]);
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

const positionsMatch = (items, other) => items.length === other.length &&
  items.every(({ pos }, k) => Math.hypot(...sub3(pos, other[k].pos)) < 1e-7);

test('physical selection gathers 27 units once, follows a free tilt rigidly and cancels from the drawn pose', () => {
  const state = shapeExample(), source = model(state);
  const v = view(state, basis, 0, true);
  for (const [cell, name] of cells.entries()) {
    const preview = cellPreview(v, source, cell, 200);
    const split = !['Left', 'Right', 'Inner'].includes(name);
    const start = preview.live(0);
    assert.equal(start.animating, split);
    assert(positionsMatch(start.motion(), source.items));
    const partial = preview.live(80).motion();
    const undo = preview.finish();
    if (split) {
      assert(!positionsMatch(partial, source.items));
      assert(positionsMatch(undo.sample(0).motion(), partial));
      assert(positionsMatch(undo.sample(1).motion(), source.items));
    } else assert.equal(undo, null);
    const gathered = preview.live(500).motion();
    preview.follow(axisAngle([1, -2, 3], 0.57));
    const tilted = preview.live(540).motion();
    const moving = cellGroups(tilted)[cell];
    const center = moving.find((t) => puzzle.count[t.j] === 1);
    assert.equal(moving.length, 27);
    for (const tile of moving) {
      const relative = sub3(tile.pos, center.pos);
      assert(Math.hypot(...sub3(relative, project(tile.lattice, center.basis))) < 1e-7);
    }
    assert(!positionsMatch(tilted, gathered));
    assert(positionsMatch(preview.finish().sample(0).motion(), tilted));
    assert(positionsMatch(preview.finish().sample(1).motion(), source.items));
    assert(source.items.every((t) => !t.basis));
    const instant = cellPreview(v, source, cell, 0);
    assert(positionsMatch(instant.live(0).motion(), gathered));
    assert.equal(instant.finish(), null);
  }
});

test('fast and held physical previews seat at the commanded slots on all scaffolds, including prepared half turns', () => {
  for (const board of puzzle.boards.keys()) {
    const state = { ...shapeExample(), board, rotation: board * 7 };
    const source = model(state);
    for (const unrestricted of [false, true]) {
      const v = view(state, basis, 0, unrestricted);
      for (const [index, cell] of cells.entries()) for (const axis of [0, 1, 2]) for (const direction of [1, -1]) {
        const command = smartcubeMove(v, { cell, axis, direction, layers: 1 });
        if (command.error) continue;
        const preview = cellPreview(v, source, index, 200);
        const goal = axisAngle(basis[axis], -direction * Math.PI / 2);
        preview.live(0);
        preview.follow(goal);
        // One direction commits during Gather. The other reaches the
        // endpoint in the player's hands and needs no second rotation.
        const frame = preview.live(direction === 1 ? 80 : 500);
        const held = frame.motion();
        const motion = preview.finish(goal, command);
        const next = command.next;
        const target = next.groups.flat().map((j) => ({
          pos: physicalPoint(puzzle.boards[next.board], puzzle.rotations[next.rotation][j]),
        }));
        if (motion) assert(positionsMatch(motion.sample(0).motion(), held), 'seamless handoff for ' + command.name);
        if (direction === -1 && unrestricted)
          assert((motion?.span ?? 0) <= (frame.motion.folded?.gatherSpan ?? 1) + 1e-7);
        assert(positionsMatch(motion ? motion.sample(1).motion() : held, target), command.name + ' on ' + board);
      }
    }
  }
});

test('projected previews match the real 4D turn and +W inset on every signed axis', () => {
  const state = shapeExample(), source = model(state);
  const style = { ...defaults().explorer, cull: false };
  const v = view(state, camera(90, 0));
  for (const [index, cell] of cells.entries()) for (const axis of [0, 1, 2]) for (const direction of [1, -1]) {
    const { action } = smartcubeMove(v, { cell, axis, direction, layers: 1 });
    const preview = cellPreview(v, source, index, 200);
    preview.follow(axisAngle(basis[axis], -direction * Math.PI / 2));
    const { motion, u } = preview.live(0);
    const shown = stickerScene(source, 1, v.cam, style, motion, u);
    const final = stickerScene(source, 1, v.cam, style, turns[action], 1);
    assert(positionsMatch(shown.items, final.items));
    assert(positionsMatch(shown.incoming ?? shown.tray, final.incoming ?? final.tray));
  }
});
