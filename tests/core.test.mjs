import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { gripKeys, twistKeys, localTurn, heldGrip, keyboardMove } from '../dist/core/keyboard.mjs';
import { puzzle as e, physical, manifest } from '../dist/core/geometry.mjs';
import {
  accepts,
  categories,
  presets,
  shape,
  scores,
  validateRanges,
  symmetric,
} from '../dist/core/criteria.mjs';
import { turns, inFrame, turnFromDisplay, apply, matchRotation, words, inverse } from '../dist/core/moves.mjs';
import { generate } from '../dist/core/generate.mjs';
import { solve } from '../dist/core/solve.mjs';
import {
  commit,
  travel,
  fresh,
  restore,
  legacy,
  visit,
  replaceEndpoint,
  startSession,
  loadEntry,
} from '../dist/core/workspace.mjs';
import { model, stickerScene, inferMotion, cameras } from '../dist/view/geometry.mjs';
import { defaults } from '../dist/ui/startup-defaults.mjs';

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
      Inner: 'IK',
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
