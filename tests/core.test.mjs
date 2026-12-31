import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { gripKeys, twistKeys, localTurn, heldGrip, keyboardMove, isGripKey, finSlide } from '../dist/core/keyboard.mjs';
import { puzzle as e, physical, manifest, canonicalActions } from '../dist/core/geometry.mjs';
import {
  accepts,
  checkCriteria,
  categories,
  cellbound,
  presets,
  shape,
  scores,
  validateRanges,
  symmetric,
} from '../dist/core/criteria.mjs';
import {
  turns,
  cells,
  inFrame,
  turnFromDisplay,
  naturalCell,
  apply,
  matchRotation,
  words,
  inverse,
} from '../dist/core/moves.mjs';
import { evaluateBag } from '../dist/core/bag-feasibility.mjs';
import { generate } from '../dist/core/generate.mjs';
import { finSetup, physicalStep } from '../dist/core/physical-controls.mjs';
import { demoPlayback, physicalStages } from '../dist/core/physical-demo.mjs';
import { demoNeighbor } from '../dist/core/demo.mjs';
import { solve, planStages } from '../dist/core/solve.mjs';
import {
  commit,
  travel,
  fresh,
  restore,
  legacy,
  visit,
  replaceEndpoint,
  startSession,
  demoHistory,
  demoStart,
  loadEntry,
} from '../dist/core/workspace.mjs';
import { model, stickerScene, inferMotion, physicalMotion, cameras, camera, project, physicalPoint, physicalPivot } from '../dist/view/geometry.mjs';
import { defaults } from '../dist/ui/startup-defaults.mjs';

test('bag proofs follow the individual placement bounds, independent of search limits', () => {
  for (const g of e.all) {
    const k = shape(g);
    const balance = g.reduce((total, i) => total + (e.count[i] % 2 ? -1 : 1), 0);
    const coverage = g.filter((i) => [1, 4].includes(e.count[i])).length;
    assert.equal(Math.abs(balance), k === 'T' || k === 'B' ? 2 : 0);
    assert(coverage <= 2);
    if (k === 'O' || k === 'S') assert.equal(coverage, 1);
    if (coverage === 2 && k === 'T') assert.equal(balance, 2);
    if (coverage === 2 && k === 'B') assert.equal(balance, -2);
  }
  for (const bag of [{ O: 19 }, { O: 20, T: -1, L: 1 }, { X: 20 }, { T: 0.5, L: 19.5 }, null])
    assert.equal(evaluateBag(bag).status, 'invalid_bag');
  assert.equal(evaluateBag({ I: 1, L: 19 }).rule, 'length');
  assert.equal(evaluateBag({ O: 20 }).maxCoverage, 20);
  assert.equal(evaluateBag({ L: 19, T: 1 }).rule, 'parity');
  assert.equal(evaluateBag({ O: 16, T: 4 }).maxCoverage, 22);
  assert.equal(evaluateBag({ O: 16, L: 4, T: 0 }).status, 'not_proven_impossible');
  assert.equal(checkCriteria({ T: [1, 1], B: [0, 0] }).rule, 'parity');
  assert.equal(checkCriteria({ O: [16, 20], T: [0, 4] }).status, 'not_proven_impossible');
  assert.equal(checkCriteria({ O: [15, 20], S: [2, 8] }).maxCoverage, 23);
  for (const mode of ['physical', '4d']) {
    const proof = generate({ mode, ranges: { O: [20, 20] } });
    assert.equal(proof.status, 'provably_impossible');
    assert.equal(proof.nodes + proof.attempts, 0);
    const limited = generate({ mode, ranges: { O: [16, 16], L: [4, 4] }, budget: 1 });
    assert.equal(limited.status, 'exhausted');
    assert.equal(limited.nodes, 1);
  }
});

const data = fresh(),
  a = data.explorer.boards[0].current,
  b = data.explorer.pin;

test('Hyperspeedcube grips generate all 48 oriented turns and 7 layer combinations in the displayed frame', () => {
  const rotated = { ...a, rotation: 73 };
  const displayed = model(rotated).T;
  const seen = new Set();
  for (const [gripKey, cell] of Object.entries(gripKeys)) {
    const grip = heldGrip('hyper', new Set([gripKey]));
    assert.equal(grip.cell, cell);
    for (const [key, plane] of Object.entries(twistKeys)) {
      const turn = localTurn(cell, key);
      seen.add(turn.id);
      const physicalKey = cell + '-' + plane;
      if (physical.maps[physicalKey]) assert.deepEqual(turn.map, physical.maps[physicalKey]);
      for (let layers = 1; layers < 8; layers++) {
        const { next } = keyboardMove(rotated, 'hyper', { ...grip, layers }, key);
        const expected = displayed.map((g) =>
          g.map((j) => {
            const p = e.pts[j];
            if (!(layers & (1 << (1 - p[turn.axis] * turn.side)))) return j;
            const q = p.slice(),
              sign = Math.sign(turn.angle);
            q[turn.i] = -sign * p[turn.j];
            q[turn.j] = sign * p[turn.i];
            return e.id(q);
          }),
        );
        assert.deepEqual(model(next).T, expected, cell + ' ' + key + ' ' + layers);
        assert(e.compare(rotated.groups, next.groups, true).ok);
      }
    }
  }
  assert.equal(seen.size, 48);
  const wide = heldGrip('hyper', new Set(['KeyW', 'ShiftLeft']));
  assert.equal(wide.layers, 3);
  assert.equal(heldGrip('hyper', new Set(['KeyF', 'AltLeft'])).layers, 2);
  assert.equal(heldGrip('hyper', new Set(['KeyF', 'Digit1', 'Digit3'])).layers, 5);
  assert.equal(heldGrip('hyper', new Set(['KeyX'])).layers, 7);
  assert.deepEqual(
    keyboardMove(a, 'rkt', {}, 'KeyJ').next,
    keyboardMove(a, 'hyper', { cell: 'Up' }, 'KeyJ').next,
  );
  assert.equal(keyboardMove(a, 'rkt', {}, 'KeyT').next.groups, a.groups);
  assert.deepEqual(keyboardMove(a, 'hyper', { cell: 'Right' }, 'Space').next, apply(a, 'Gyro-Right'));
  assert(keyboardMove(a, 'hyper', {}, 'KeyI').error);
});

test('fin shortcuts follow screen X and all physical labels agree with the displayed scaffold', () => {
  const home = cameras(defaults().explorer).physical;
  const rolled = home.map(([x, y, z]) => [-x, -y, z]);
  for (const [board, layout] of e.boards.entries()) {
    const s = { ...a, board, rotation: board * 7 };
    const centers = {};
    for (const [j, p] of e.pts.entries()) {
      const name = naturalCell(s, j), i = cells.indexOf(name);
      assert.equal(p[i >> 1], i % 2 ? 1 : -1);
      if (e.count[j] !== 1) continue;
      const point = physicalPoint(layout, j);
      centers[name] = project(point, home);
      if (['Inner', 'Outer', 'Left', 'Right'].includes(name)) assert.deepEqual(point, physicalPivot(board, name));
    }
    assert(centers.Left[0] < centers.Inner[0] && centers.Inner[0] < centers.Right[0]);
    assert(centers.Down[1] < centers.Up[1] && centers.Back[2] < centers.Front[2]);
    const fin = e.pts.findIndex((p, j) => p[1] === 1 && e.count[j] === 1);
    for (const cam of [home, camera(180, 0), camera(0, 180), rolled]) {
      const behind = cam[2][2] < 0;
      const key = (code) => keyboardMove(s, 'physical', {}, code, behind, false, cam);
      assert.equal(key('Comma').action, 'Flip');
      for (const left of [true, false]) {
        const slide = finSlide(left, cam), move = key(left ? 'KeyM' : 'Period');
        if (!(slide in physical.states[board])) { assert(move.error); continue; }
        assert.equal(move.action, slide);
        const before = project(physicalPoint(layout, fin), cam);
        const after = project(physicalPoint(e.boards[move.next.board], fin), cam);
        assert.equal(Math.sign(after[0] - before[0]), left ? -1 : 1);
      }
    }
  }
});

test('3to4++ key directions, gyro preparation and scaffold controls on every physical layout', () => {
  for (const board of e.boards.keys()) {
    const s = { ...a, board };
    for (const [code, action] of Object.entries({
      KeyI: 'Roll-ZY',
      KeyK: 'Roll-YZ',
      Space: 'Transfer',
      KeyM: 'SlideLeft',
      Comma: 'Flip',
      Period: 'SlideRight',
    })) {
      const move = keyboardMove(s, 'physical', {}, code);
      if (action in physical.states[board]) assert.deepEqual(move.next, apply(s, action));
      else assert(move.error);
    }
    for (const [cell, keys] of Object.entries({
      Left: 'IKJLOU',
      Right: 'IKJLOU',
      Inner: 'IKJLOU',
      Outer: 'IK',
      Up: 'JL',
      Down: 'JL',
      Front: 'OU',
      Back: 'OU',
    })) {
      for (const code of Object.keys(twistKeys)) {
        const cmd = keyboardMove(s, 'physical', { cell }, code);
        if (!keys.includes(code.at(-1))) {
          assert(cmd.error);
          continue;
        }
        const dir = ['Up', 'Down', 'Front', 'Back'].includes(cell) ? '180' : twistKeys[code];
        const action = cell + '-' + dir;
        assert.equal(cmd.action, action);
        assert.deepEqual(cmd.next.groups, apply(s, action).groups);
      }
      if (cell === 'Outer' || cell === 'Inner') continue;
      const { next } = keyboardMove(s, 'physical', { cell }, 'Space');
      const config = manifest.raw_configurations[next.board];
      if (!['Left', 'Right'].includes(cell)) {
        assert.equal(config.direction, ['Up', 'Down'].includes(cell) ? 'UP' : 'FRONT');
        assert.equal(config.middle, config.outer);
      }
      assert.equal(next.groups, s.groups);
    }
  }
  const flip = heldGrip('physical', new Set(['KeyW']), true);
  assert.equal(flip.cell, 'Right');
  assert.equal(keyboardMove(a, 'physical', flip, 'KeyI', true).action, 'Right-YZ');
});

test('a physical roll and two counter turns give a middle X turn with the fins rolled', () => {
  for (const board of e.boards.keys()) {
    const state = { ...a, board, rotation: 73 };
    for (const [near, far] of [['Left', 'Right'], ['Inner', 'Outer']]) {
      const middle = keyboardMove(state, 'hyper', { cell: near, layers: 2 }, 'KeyK').next;
      const rolled = ['Roll-YZ', near + '-ZY', far + '-ZY'].reduce(physicalStep, state);
      assert.deepEqual(rolled, physicalStep(middle, 'Flip'));
    }
  }
});

test('unrestricted physical grips match all 48 displayed twists and layer masks after a regrip', () => {
  const state = { ...a, board: 11, rotation: 73 };
  for (const code of ['KeyX', 'Digit1', 'Digit2', 'Digit3', 'ShiftLeft', 'AltRight']) {
    assert.equal(isGripKey('physical', code), false);
    assert.equal(isGripKey('physical', code, true), true);
  }
  for (const cell of cells)
    for (const code of Object.keys(twistKeys))
      for (let layers = 0; layers < 8; layers++) {
        const grip = { cell, layers };
        const cmd = keyboardMove(state, 'physical', grip, code, false, true);
        assert.deepEqual(cmd.next, keyboardMove(state, 'hyper', grip, code).next);
      }
  assert.equal(keyboardMove(state, 'physical', { cell: 'Outer' }, 'KeyJ').next, undefined);
  assert.equal(keyboardMove(state, 'physical', { cell: 'Up' }, 'KeyJ').action, 'Up-180');
  assert.equal(keyboardMove(state, 'physical', {}, 'Space', false, true).action, 'Transfer');
});

test('a new session keeps previous moves, locks and undo history available and drops legacy seed counters', () => {
  const next = structuredClone(data),
    w = next.explorer;
  const start = w.boards[0].current;
  w.locked = [4];
  commit(w.boards[0], apply(start, 0), 'turn');
  const checkpoint = structuredClone(w.boards[0]);
  startSession(w, [b]);
  assert.equal(w.boards[0].current, b);
  assert.equal(w.boards[0].moves, 0);
  assert.deepEqual(w.locked, []);
  loadEntry(w, w.index - 1);
  assert.deepEqual(w.boards[0], checkpoint);
  assert.deepEqual(w.locked, [4]);
  travel(w.boards[0], true);
  assert.deepEqual(w.boards[0].current, start);
  w.filter.seed = 123;
  assert(!('seed' in restore(next).explorer.filter));
});

test('each unseeded search draws an independent unsigned seed and explicit zero still replays', (t) => {
  const values = [0xffffffff, 0, 0x12345678];
  const mock = t.mock.method(globalThis.crypto, 'getRandomValues', (array) => {
    assert(array instanceof Uint32Array);
    array[0] = values.shift();
    return array;
  });
  for (const seed of [...values]) {
    const packing = generate({});
    assert.equal(packing.seed, seed);
    assert.deepEqual(generate({ seed }), packing);
  }
  assert.equal(mock.mock.callCount(), 3);
});

test('each first launch draws an independent seed for A and B', (t) => {
  const draws = [3, 4, 5, 6];
  t.mock.method(globalThis.crypto, 'getRandomValues', (array) => {
    assert(draws.length, 'unexpected extra draw');
    array[0] = draws.shift();
    return array;
  });
  const first = fresh(),
    second = fresh();
  const names = (data) => data.solver.boards.map((b) => b.current.name);
  assert.deepEqual(names(first), ['Physical #3', 'Physical #4']);
  assert.deepEqual(names(second), ['Physical #5', 'Physical #6']);
  assert.notDeepEqual(first.explorer.boards[0].current.groups, second.explorer.boards[0].current.groups);
  assert.equal(draws.length, 0);
});

test('all placements have exactly one 4D shape and one composition', () => {
  assert.equal(e.all.length, 4336);
  assert.equal(scores.length, 14);
  const totals = {};
  for (const g of e.all) {
    const k = shape(g);
    totals[k] = (totals[k] || 0) + 1;
    assert.deepEqual(categories(g), categories(g.slice().reverse()));
    assert.equal(shape(e.remap([g], e.rotations[73])[0]), k);
  }
  assert.deepEqual(totals, { B: 640, T: 384, O: 192, D: 1920, L: 816, S: 384 });
});
test('pieces across cells can be whole and an extrinsic I never fits', async () => {
  const example = [
    [1, 0, 0, 0],
    [1, 1, 0, 0],
    [0, 1, 0, 0],
    [-1, 1, 0, 0],
  ].map(e.id);
  assert.equal(shape(example), 'L');
  assert.equal(cellbound(example), false);
  assert(categories(example).includes('across'));
  const across = {};
  for (const g of e.all) {
    const varying = [0, 1, 2, 3].filter((k) => g.some((j) => e.pts[j][k] !== e.pts[g[0]][k]));
    assert(varying.length >= 2);
    if (!cellbound(g)) {
      const type = shape(g);
      across[type] = (across[type] ?? 0) + 1;
    }
  }
  assert.deepEqual(across, { L: 48, B: 128, D: 384 });
  // Both examples coexist in a complete packing that fits the folded puzzle.
  const raw = JSON.parse(
    await readFile(new URL('../physical-packing/examples/first.json', import.meta.url), 'utf8'),
  );
  const { groups } = legacy(raw).pos;
  assert(accepts(groups, { mode: 'physical', ranges: { across: [2, 2] } }));
  assert.deepEqual(
    groups
      .filter((g) => !cellbound(g))
      .map(shape)
      .sort(),
    ['B', 'L'],
  );
});
test('unrotated projection with culling has the same 80 owners/units in 189 + 27 stickers', () => {
  const source = model(a),
    style = { ...defaults().explorer, xw: 0, yw: 0, zw: 0, cull: true, tray: true };
  const { items, tray } = stickerScene(source, 1, cameras(style), style);
  assert.equal(items.length, 189);
  assert.equal(tray.length, 27);
  for (const tile of [...items, ...tray]) {
    assert.equal(source.T[tile.owner][tile.unit], tile.j);
  }
  for (const j of e.rotations[0]) assert.equal([...items, ...tray].filter((t) => t.j === j).length, e.count[j]);
  for (const f of [0, 0.2, 0.5, 1]) {
    const s = { ...style, xw: 47, yw: 28, zw: -40, distance: 6, spread: 6 };
    for (const t of stickerScene(source, f, cameras(s), s).items)
      assert(t.vertex([0.5, 0.5, 0.5]).every(Number.isFinite));
  }
});
test('every displayed plane turn round-trips through every proper frame', () => {
  for (const [rotation, r] of e.rotations.entries())
    for (const { id, map } of turns) {
      const t = turnFromDisplay({ rotation }, id);
      assert.equal(inFrame(t, rotation), id);
      assert(turns[t].map.every((k, i) => r[k] === map[r[i]]));
    }
  for (const action of Object.keys(physical.states[a.board])) {
    const m = model(a),
      n = model(apply(a, action));
    const op = inferMotion(m, n);
    if (m.items.some((t, i) => t.j !== n.items[i].j)) assert(op, action);
  }
});
test('repeatable constrained covers in both search spaces, with shape, placement and symmetry filters', () => {
  for (const mode of ['physical', '4d']) {
    const opts = { mode, seed: 2 };
    for (const [, ranges] of Object.values(presets)) {
      const input = { ...opts, ranges };
      const r = generate(input);
      assert(r.groups, JSON.stringify(input));
      e.validate(r.groups);
      assert(accepts(r.groups, input));
    }
    const x = generate({ ...opts, symmetry: 'self' });
    assert(x.groups);
    assert(symmetric(x.groups));
    assert.deepEqual(generate({ ...opts, symmetry: 'self' }), x);
    const y = generate({ ...opts, symmetry: 'distinct' });
    assert(y.groups);
    assert(!symmetric(y.groups));
    const exact = { ...opts, ranges: { O: [0, 0], D: [1, 12], 2200: [1, 8] } };
    const z = generate(exact);
    assert(accepts(z.groups, exact));
  }
});
test('same-family generation retains positions and rejects conflicting constraints', () => {
  const base = generate({ seed: 1 }).groups;
  const spec = { seed: 2, mode: 'physical', base, locked: [0, 1] };
  for (const mode of ['physical', '4d']) {
    const held = generate({ ...spec, mode, shapeLocks: { 2: shape(base[2]) } });
    assert(held.groups);
    assert.equal(shape(held.groups[2]), shape(base[2]));
  }
  const r = generate(spec);
  assert(r.groups);
  assert(e.compare(base, r.groups, true).ok);
  assert.equal(matchRotation(base, r.groups, false), -1);
  for (const i of spec.locked) assert.equal(e.key(base[i]), e.key(r.groups[i]));
  assert.equal(e.display(r.groups).best, 0);
  assert.throws(() => generate({ ...spec, ranges: { 1210: [0, 0] } }), /family/);
  assert.throws(() => validateRanges({ O: [10, 12], L: [15, 20] }));
  assert.throws(() => validateRanges({ S: [2, 1] }));
  assert.equal(generate({ budget: 1 }).groups, null);
});
test('construct and replay a verified path between independent connected positions and loose states', () => {
  const path = solve(a.groups, b.groups).path;
  assert(path.length > 0);
  assert(matchRotation(words(a.groups, path), b.groups) >= 0);
  for (let seed = 1; seed <= 20; seed++) {
    const start = e.sample({ seed }).groups;
    const target = e.sample({ seed, base: start }).groups || start;
    const scramble = Array.from({ length: 10 + seed }, (_, i) => (seed * 3 + i * i + 7 * i) % 48);
    const loose = words(start, scramble);
    const rotated = e.remap(target, e.rotations[(seed * 19) % 192]);
    for (const labels of [true, false]) {
      const dest = labels ? rotated : rotated.slice().reverse();
      const { path } = solve(loose, dest, { labels });
      assert(path.every((n) => turns[n]));
      assert(matchRotation(words(loose, path), dest, labels) >= 0);
    }
  }
  assert.throws(() => solve(a.groups, e.sample({ seed: 502 }).groups), /Comparison only/);
  for (const ids of [[1], [0, 6], [4, 28, 12, 9, 14]]) {
    const s = words(a.groups, ids);
    const r = solve(s, a.groups, { known: inverse(ids) });
    assert.equal(r.path.length, ids.length);
  }
});
test('Demo replays all labeled checkpoints in one frame from intact and loose sources', () => {
  const start = generate({ seed: 1 }).groups;
  const target = generate({ seed: 2, mode: 'physical', base: start, locked: [0, 1] }).groups;
  assert(target);
  const rotated = e.remap(target, e.rotations[73]);
  const already = planStages(target, rotated);
  assert(already.stages.every((stage) => !stage.path.length));
  for (const source of [start, words(start, [1]), words(start, [6, 9, 14, 35])]) {
    const { stages, rotation } = planStages(source, rotated, 1);
    assert.equal(stages.length, 20);
    assert.equal(stages[0].owner, 1);
    const goal = e.remap(rotated, e.rotations[rotation]),
      placed = new Set();
    let replay = source;
    for (const { path, owner } of stages) {
      assert(path.every((id) => turns[id]));
      replay = words(replay, path);
      placed.add(owner);
      for (const i of placed) assert.equal(e.key(replay[i]), e.key(goal[i]));
    }
    assert.equal(placed.size, 20);
    assert(matchRotation(replay, target, true) >= 0);
  }
  for (const [ranges, status] of [
    [{ O: [20, 20] }, 'provably_impossible'],
    [{}, 'exhausted'],
  ]) {
    const outcome = demoNeighbor({ base: start, filter: { ranges, mode: '4d', symmetry: 'any' }, budget: 1 });
    assert.equal(outcome.status, status);
    assert(outcome.nodes <= 1);
  }
});

test('physical Demo exposes the same fin moves bundled by 3to4++ shortcuts', () => {
  for (const board of e.boards.keys()) {
    const state = { ...a, board };
    for (const cell of ['Up', 'Down', 'Front', 'Back']) {
      for (const code of ['Space', cell === 'Up' || cell === 'Down' ? 'KeyJ' : 'KeyO']) {
        const command = keyboardMove(state, 'physical', { cell }, code);
        const setup = finSetup(board, command.action);
        if (setup.length) assert.throws(() => physicalStep(state, command.action), /fin layout/);
        const ready = setup.reduce(physicalStep, state);
        assert.equal(ready.groups, state.groups);
        const layout = manifest.raw_configurations[ready.board];
        assert.equal(layout.direction, ['Up', 'Down'].includes(cell) ? 'UP' : 'FRONT');
        if (code === 'Space') assert.equal(layout.outer, layout.middle);
        assert.deepEqual(physicalStep(ready, command.action), command.next);
      }
    }
    assert.throws(() => physicalStep(state, 0), /unavailable/);
    assert.throws(() => physicalStep(state, 'Up-XZ'), /unavailable/);
  }
});

test('prepared physical animations start and finish on the reference slots', () => {
  for (const board of e.boards.keys()) {
    const source = { ...a, board, rotation: 73 };
    const from = model(source);
    for (const action of Object.keys(physical.states[board])) {
      if (finSetup(board, action).length) continue;
      const to = model(physical.step(source, action));
      const motion = physicalMotion(source, from, to, action);
      for (const [u, pose] of [
        [0, from],
        [1, to],
      ]) {
        const frame = motion(u);
        assert(
          frame.every(({ pos }, i) => pos.every((v, k) => Math.abs(v - pose.items[i].pos[k]) < 1e-8)),
          action + ' on layout ' + board + ' at ' + u,
        );
      }
      if (action === 'Transfer' || action === 'Gyro-Left' || action === 'Gyro-Right') {
        const frame = motion(0.5);
        const heights = (part) => frame.filter((t) => t.motionPart === part).map((t) => t.pos[1]);
        const slice = heights('slice'),
          body = heights('body');
        assert(slice.length && body.length && Math.min(...slice) - Math.max(...body) >= 1);
      }
    }
  }
});

test('physical Demo defaults to direct turns and presents the physical fit, canonical uses the reference only', () => {
  const source = { ...a, board: 10, rotation: 73 };
  const plan = { stages: turns.map(({ id }) => ({ owner: id % 20, path: [id] })), rotation: 0 };
  const target = { board: 0, rotation: 0 };
  const settings = defaults();
  assert.equal(settings.demoMoves, 'unrestricted');
  assert.equal(settings.demoTargets, 'search');
  assert.equal(settings.unrestrictedTurns, false);
  assert.deepEqual(demoPlayback(source, plan, target, settings.demoMoves), { ...target, stages: plan.stages });
  assert.deepEqual(demoPlayback(source, plan, target, 'projection'), { ...target, stages: plan.stages });
  for (const key of ['KeyJ', 'KeyU', 'KeyL', 'KeyO', 'KeyI', 'KeyK']) {
    const stages = [{ owner: 0, path: [turnFromDisplay(source, localTurn('Inner', key).id)] }];
    const result = demoPlayback(source, { stages, rotation: 0 }, source, 'canonical');
    const path = result.stages[0].path;
    assert(path.every((name) => canonicalActions.includes(name)));
    if (['KeyI', 'KeyK'].includes(key)) assert.deepEqual(path, ['Inner-' + twistKeys[key]]);
    else assert(path.length > 1);
  }
});

test('unrestricted Demo reaches a whole physical fit even when the target uses another layout', () => {
  const start = generate({ seed: 1, mode: 'physical' });
  const target = generate({ seed: 2, mode: 'physical', base: start.groups, locked: [0, 1] });
  const plan = planStages(start.groups, target.groups);
  const { stages, board, rotation } = demoPlayback(start, plan, target, 'unrestricted');
  const path = stages.flatMap((stage) => stage.path);
  assert(path.length && path.every((action) => Number.isInteger(action) && turns[action]));
  const groups = words(start.groups, path);
  assert.deepEqual(model({ board, rotation, groups }).split, []);
});

test('physical Demo reproduces every directed 4D twist and finishes using only visible controls', () => {
  const source = { ...a, groups: words(a.groups, [6, 8, 25]), rotation: 73 };
  const finish = { board: (source.board + 7) % 16, rotation: 160 };
  const plan = turns.map((t) => ({ owner: t.id % 20, path: [t.id] }));
  const stages = physicalStages(source, plan, finish);
  let state = source,
    expected = source.groups;
  assert.equal(stages.length, plan.length);
  assert(stages.some((s) => s.path.some((name) => name.startsWith('Gyro-'))));
  for (const [i, stage] of stages.entries()) {
    assert.equal(stage.owner, plan[i].owner);
    for (const action of stage.path) {
      assert.equal(typeof action, 'string');
      assert(canonicalActions.includes(action));
      assert(Object.hasOwn(physical.states[state.board], action));
      assert.deepEqual(finSetup(state.board, action), []);
      state = physical.step(state, action);
    }
    expected = words(expected, plan[i].path);
    assert.deepEqual(state.groups, expected);
  }
  assert.equal(state.rotation, finish.rotation);
  assert.equal(state.board, finish.board);
});

test('physical Demo uses direct half turns only inside a stage and can finish with just a fin flip', () => {
  const board = manifest.raw_configurations.findIndex((c) => c.direction === 'UP' && c.middle === c.outer);
  const source = { ...a, board, rotation: 0 };
  const up = turns.find((t) => cells[t.cell] === 'Up' && t.i === 0 && t.j === 2).id;
  const stage = (path) => ({ owner: 0, path });
  const direct = physicalStages(source, [stage([up, up])], source);
  assert.deepEqual(direct[0].path, ['Up-180']);
  const separate = physicalStages(source, [stage([up]), stage([up])], source);
  assert(separate[0].path.some((action) => action.startsWith('Gyro-')));
  assert(separate.every((s) => !s.path.includes('Up-180')));
  const end = physicalStep(source, 'Flip');
  assert.deepEqual(physicalStages(source, [stage([])], end)[0].path, ['Flip']);
});

test('Demo history keeps the original reset, locks and undo even after 50 targets', () => {
  const w = structuredClone(data.explorer),
    b = w.boards[0];
  w.locked = [1];
  w.shapeLocks = { 2: shape(b.current.groups[2]) };
  commit(b, apply(b.current, 0), 'start');
  const original = structuredClone(b);
  const origin = demoHistory(w);
  for (let i = 0; i < 55; i++) {
    commit(b, apply(b.current, i % 48), 'checkpoint');
    demoHistory(w, origin);
  }
  assert.equal(w.recent.length, 50);
  assert(demoStart(w.recent[0]));
  loadEntry(w, 0);
  assert.deepEqual(w.boards[0], original);
  assert.deepEqual(w.locked, [1]);
  assert.equal(w.shapeLocks[2], shape(original.initial.groups[2]));
});

test('loading B retains the A checkpoint and undo history', () => {
  const w = structuredClone(data.solver),
    x = w.boards[0];
  commit(x, apply(x.current, 3), 'projected turn');
  replaceEndpoint(w, 1, b);
  assert.equal(w.boards[0], x);
  assert.equal(x.moves, 1);
  assert.deepEqual(w.recent.at(-1)[0], x.current);
  travel(x, true);
  assert.deepEqual(x.current, a);
});

test('independent mode histories, navigation and appearance survive backup and restore', async () => {
  const original = fresh(),
    w = original.explorer,
    x = w.boards[0];
  commit(x, apply(x.current, 5), 'turn');
  travel(x, true);
  assert.equal(x.current, x.initial);
  assert.equal(x.redo.length, 1);
  original.settings.target.colors[0] = '#101010';
  original.settings.explorer.xw = 35;
  const next = restore(JSON.parse(JSON.stringify(original)));
  assert.deepEqual(next, original);
  travel(next.explorer.boards[0], false);
  assert.equal(next.explorer.boards[0].moves, 1);
  assert.equal(next.solver.boards[0].moves, 0);
  assert.notEqual(next.settings.start.colors[0], next.settings.target.colors[0]);
  const raw = JSON.parse(
    await readFile(new URL('../physical-packing/examples/first.json', import.meta.url), 'utf8'),
  );
  const imported = legacy(raw);
  assert(accepts(imported.pos.groups, { mode: 'physical' }));
  assert.equal(imported.pos.rotation, 0);
  assert.equal(e.boards[imported.pos.board].name, raw.configuration);
  for (let i = 0; i < 55; i++) visit(w, [imported.pos]);
  assert.equal(w.recent.length, 50);
  const bad = structuredClone(next);
  bad.solver.boards[0].current.groups[0][0] = -1;
  assert.throws(() => restore(bad));
  assert.throws(() => legacy({ groups: [] }));
});
