import assert from 'node:assert/strict';
import test from 'node:test';
import { puzzle as e, physical } from '../dist/core/geometry.mjs';
import { turns } from '../dist/core/moves.mjs';
import { shapeOptions, distance2 } from '../dist/core/shapes.mjs';
import { keyboardMove } from '../dist/core/keyboard.mjs';
import { finSetup } from '../dist/core/physical-controls.mjs';
import {
  gameCatalog, queueIds, defaultPool, orderedStart, positionMask,
  resolvedLetter, inventoryFor, matchingPlacements, placementPool,
} from '../dist/core/game/catalog.mjs';
import {
  gameTurns, gameLayerId, gameTurnFromDisplay, gameTurnInFrame, applyGameTurn, gameInput,
} from '../dist/core/game/turns.mjs';

// Independent expected counts from docs/STACK_IT_UP_PLACEMENTS.md.
// Screw hands each own half of every composition. Planar shapes use the full set.
const square = { '0121': 96, '1210': 96 };
const tee = { '0031': 96, '0211': 96, '0310': 96, '2110': 96 };
const hook = { '0022': 48, '0121': 192, '0220': 192, '1210': 192, '2200': 192 };
const branch = { '0031': 64, '0211': 192, '1120': 192, '1300': 64 };
const screw = { '0121': 384, '0220': 384, '1111': 384, '1210': 384 };
const expected = {
  extrinsic: {
    O: square, T: tee, L: hook, S: { '0121': 192, '1210': 192 },
    B: { ...branch, '0112': 96, '0130': 32 }, D: { ...screw, '0022': 192, '0121': 576 },
  },
  intrinsic: {
    O: square, T: { ...tee, '0112': 96 }, L: { ...hook, '0022': 192 }, S: { '0121': 384, '1210': 192 },
    B: { ...branch, '0130': 32 }, D: screw, I: { '0022': 48 },
  },
  unfoldable: {
    O: square, T: { ...tee, '0112': 96, '0130': 32, '1120': 192, '1300': 64 },
    L: { ...hook, '0022': 192, '0121': 384, '0220': 576, '1210': 576 },
    S: { '0121': 384, '1210': 576 }, B: branch, D: screw, I: { '0022': 48, '0220': 192, '2200': 192 },
  },
};
const requests = { L: ['J/L'], S: ['S/Z'], D: ['D', 'F'] };
const ticket = (name, rule) => gameCatalog(rule)[queueIds[name]];
const ids = e.pts.map((_, i) => i);
const centers = ids.filter((i) => e.count[i] === 1);
const field = (active) => ({ board: 0, rotation: 0, active, stack: [], released: [] });

test('one ticket per planar family covers each footprint once, including alternate seams', () => {
  assert.deepEqual(queueIds, { O: 1, T: 2, 'J/L': 10, 'S/Z': 11, B: 7, D: 8, F: 9, I: 12 });
  assert.deepEqual(defaultPool, [1, 2, 10, 11, 7, 8, 9]);
  assert.equal(ticket('I'), undefined);
  assert.throws(() => gameCatalog('bad'));
  assert.throws(() => gameCatalog('constructor'));
  let readings = 0;
  for (const [rule, kinds] of Object.entries(expected)) {
    assert.equal(gameCatalog(rule), gameCatalog(rule));
    assert.equal(Object.keys(gameCatalog(rule)).length, rule === 'extrinsic' ? 7 : 8);
    for (const [kind, counts] of Object.entries(kinds)) {
      const letters = requests[kind] ?? [kind];
      const keys = new Set();
      for (const letter of letters) {
        const piece = ticket(letter, rule);
        assert.equal(piece.id, queueIds[letter]);
        assert.equal(piece.request, letter);
        const actual = Object.fromEntries(
          Object.entries(piece.byComposition).map(([score, group]) => [score, group.length * letters.length]),
        );
        assert.deepEqual(actual, counts);
        for (const row of piece.rows) {
          assert.equal(row.kind, kind);
          assert.equal(row.letter, letter);
          assert.equal(row.pieceId, piece.id);
          assert.equal(piece.byKey[e.key(row.positions)], row);
          assert.equal(row.mask, positionMask(row.positions));
          assert.deepEqual(row.counts, e.score(row.positions));
          assert(!keys.has(row.key));
          keys.add(row.key);
          readings++;
        }
      }
      if (kind === 'D') {
        for (const hand of letters) {
          const either = gameCatalog(rule, true)[queueIds[hand]];
          assert.equal(either.id, queueIds[hand]);
          assert.equal(either.request, 'D/F');
          assert.deepEqual(either.inventory, ticket(hand, rule).inventory);
          assert.equal(either.rows.length, keys.size);
          assert.deepEqual(new Set(Object.keys(either.byKey)), keys);
          for (const row of either.rows) assert.equal(row, ticket(row.letter, rule).byKey[row.key]);
        }
      }
    }

    for (const g of e.all) {
      for (const form of shapeOptions(g, rule)) {
        const name = resolvedLetter(form);
        const row = ticket(name, rule).byKey[e.key(g)];
        assert.equal(row.kind, form.kind);
        // Alternative developments inherit their kind from the parent reading.
        for (const alt of form.alternates ?? [])
          assert.equal(resolvedLetter({ kind: form.kind, points: alt.points }), name);
        assert.equal(resolvedLetter({ ...form, points: form.points.slice().reverse() }), name);
      }
    }
  }
  assert.equal(readings, 14992);
});

test('planar mirrors share an identity and screws keep distinct hands regardless of path order', () => {
  const seeds = {
    L: [[0, 0], [0, 1], [0, 2], [1, 2]],
    J: [[1, 0], [1, 1], [1, 2], [0, 2]],
    S: [[1, 0], [2, 0], [0, 1], [1, 1]],
    Z: [[0, 0], [1, 0], [1, 1], [2, 1]],
    D: [[0, 0, 0], [1, 0, 0], [1, 1, 0], [1, 1, 1]],
    F: [[1, 0, 0], [0, 0, 0], [0, 1, 0], [0, 1, 1]],
  };
  for (const [letter, points] of Object.entries(seeds)) {
    const kind = 'JL'.includes(letter) ? 'L' : 'SZ'.includes(letter) ? 'S' : 'D';
    const expected = kind === 'D' ? letter : requests[kind][0];
    assert.equal(resolvedLetter({ kind, points }), expected);
    assert.equal(resolvedLetter({ kind, points: [points[2], points[0], points[3], points[1]] }), expected);
  }
});

test('all twists of a complete cell preserve its screw hand, but a rigid 4D turn can reverse it', () => {
  for (const rule of Object.keys(expected)) {
    const catalog = gameCatalog(rule, true);
    let twists = 0, rigidWide = 0, reversed = 0;
    const screws = catalog[queueIds.D];
    for (const row of screws.rows) {
      if (!row.cells.length) continue;
      for (const t of gameTurns) {
        const inside = row.positions.every((i) => {
          const n = e.pts[i][t.axis];
          return n === t.side || (t.layers === 3 && !n);
        });
        if (!inside) continue;
        const target = screws.byKey[e.key(row.positions.map((i) => t.map[i]))];
        if (t.layers === 1) {
          assert.equal(target.letter, row.letter);
          twists++;
        } else if (t.layers === 3) {
          rigidWide++;
          if (target.letter !== row.letter) reversed++;
        }
      }
    }
    assert.deepEqual([twists, rigidWide, reversed], [9216, 36864, 9216]);
  }
  // This path takes +X, +Y, +Z steps at W=+1. Two XW quarters
  // rotate X and W to their negatives and preserve all six distances.
  const g = [66, 67, 70, 79];
  const t = gameTurns.find((t) => t.name === 'wide +Y XW+');
  const other = g.map((i) => t.map[t.map[i]]);
  assert.equal(ticket('D').byKey[e.key(g)].letter, 'D');
  assert.equal(ticket('F').byKey[e.key(other)].letter, 'F');
  for (const [i, a] of g.entries()) for (const [j, b] of g.entries())
    assert.equal(distance2(e.pts[a], e.pts[b]), distance2(e.pts[other[i]], e.pts[other[j]]));
});

test('ordered, separated deals supply every composition, including reduced inventories in every frame', () => {
  const distances = {
    '1221': [3, 89], '2331': [3, 216], '2222': [2, 160], '1332': [2, 188],
    '1222': [2, 112], '2332': [2, 249], '1331': [3, 160], '0022': [2, 24],
  };
  const checked = new Set();
  for (const rule of Object.keys(expected)) {
    for (const piece of Object.values(gameCatalog(rule))) {
      const active = orderedStart(piece);
      const key = piece.inventory.join('');
      checked.add(key);
      assert.deepEqual(e.score(active), piece.inventory);
      assert.deepEqual(matchingPlacements(piece.rows, positionMask(active)), []);
      const d = active.flatMap((i, n) => active.slice(n + 1).map((j) => distance2(e.pts[i], e.pts[j])));
      assert.deepEqual([Math.min(...d), d.reduce((a, b) => a + b, 0)], distances[key]);
      for (const group of Object.values(piece.byComposition)) {
        const need = group[0].counts;
        const four = orderedStart(piece, need);
        for (let k = 1; k <= 4; k++) {
          const inClass = (i) => e.count[i] === k;
          assert.deepEqual(four.filter(inClass), active.filter(inClass).slice(0, need[4 - k]));
        }
        for (const [r, frame] of e.rotations.entries()) {
          const moved = orderedStart(piece, need, r);
          assert.deepEqual(moved, four.map((i) => frame[i]));
          assert.deepEqual(e.score(moved), need);
        }
      }
    }
  }
  assert.deepEqual(checked, new Set(Object.keys(distances)));
  assert.throws(() => orderedStart(ticket('O'), [2, 2, 2, 2]));
  assert.throws(() => orderedStart(ticket('T'), [1, 1, 1], 0));
  assert.throws(() => orderedStart(ticket('T'), undefined, 192));
});

test('Classic filters geometric fits before assembly and respects all 80 bits of Stack occupancy', () => {
  const all = positionMask(ids);
  assert.equal(all, (1n << 80n) - 1n);
  assert.throws(() => positionMask([0, 80]));
  assert.throws(() => positionMask([-1]));
  assert.throws(() => positionMask([4, 4]));
  const t = ticket('T');
  assert.deepEqual(placementPool(t).inventory, [2, 3, 3, 1]);
  const classic = placementPool(t, 0n, 'classic');
  assert.equal(classic.fits.length, 384);
  assert.equal(classic.eligible.length, 192);
  assert.deepEqual(classic.inventory, [2, 3, 1, 0]);
  assert(classic.eligible.every((r) => r.cells.length === 2));
  assert.equal(placementPool(ticket('B'), 0n, 'classic').eligible.length, 640);
  const hook = ticket('J/L');
  for (const tier of [0, 1, 2]) {
    const row = hook.rows.find((r) => r.classicTier === tier);
    const only = placementPool(hook, all ^ row.mask, 'classic');
    assert.deepEqual(only.fits, [row]);
    assert.deepEqual(only.eligible, [row]);
    assert.deepEqual(only.inventory, row.counts);
  }
  const reduced = t.rows.filter((row) => ['0211', '0031'].includes(row.composition));
  assert.deepEqual(inventoryFor(reduced), [0, 2, 3, 1]);
  const high = t.rows.find((r) => r.positions.includes(79));
  assert.deepEqual(matchingPlacements(t.rows, high.mask, 1n << 79n), []);
  const spare = positionMask([ids.find((i) => !high.positions.includes(i))]);
  assert.deepEqual(matchingPlacements(t.rows, high.mask | spare, spare), [high]);
  assert.deepEqual(placementPool(t, all).fits, []);
  assert.throws(() => placementPool(t, all, 'unknown'));
});

test('120 directed turn maps preserve classes, invert in pairs and conjugate under all 192 frames', () => {
  assert.equal(gameTurns.length, 120);
  assert.equal(new Set(gameTurns.map((t) => String(t.map))).size, 120);
  assert.deepEqual([1, 2, 3].map((k) => gameTurns.filter((t) => t.layers === k).length), [48, 24, 48]);
  for (const t of gameTurns) {
    assert.deepEqual(t.map.slice().sort((a, b) => a - b), ids);
    if (t.layers === 1) assert.deepEqual(t.map, turns[t.id].map);
    const inverse = gameTurns[t.id ^ 1];
    for (const [index, p] of e.pts.entries()) {
      const q = p.slice();
      if (p[t.axis] === t.side || (t.layers === 3 && p[t.axis] === 0)) {
        const sign = Math.sign(t.angle);
        q[t.i] = -sign * p[t.j];
        q[t.j] = sign * p[t.i];
      }
      assert.equal(t.map[index], e.id(q));
      assert.equal(e.count[t.map[index]], e.count[index]);
      assert.equal(inverse.map[t.map[index]], index);
    }
    for (const [rotation, frame] of e.rotations.entries()) {
      const id = gameTurnFromDisplay({ rotation }, t.id);
      assert.equal(gameTurnInFrame(id, rotation), t.id);
      const original = gameTurns[id];
      assert(ids.every((i) => frame[original.map[i]] === t.map[frame[i]]));
    }
  }
  assert.throws(() => gameLayerId(48, 2));
  assert.throws(() => gameLayerId(0, 0));
  assert.throws(() => applyGameTurn(field([]), 120));
});

test('middle rotations reach every center and perpendicular pair while preserving opposition', () => {
  function orbit(start, layers) {
    const seen = new Set([e.key(start)]), queue = [start];
    for (const a of queue) {
      for (const t of gameTurns) {
        if (t.layers !== layers) continue;
        const next = a.map((i) => t.map[i]);
        if (seen.has(e.key(next))) continue;
        seen.add(e.key(next));
        queue.push(next);
      }
    }
    return queue;
  }
  assert.equal(orbit(centers, 1).length, 1);
  for (const i of centers) {
    assert.equal(orbit([i], 1).length, 1);
    assert.equal(orbit([i], 2).length, 8);
  }
  for (const layers of [2, 3]) {
    for (const [pair, count] of [[[13, 31], 24], [[13, 66], 4]]) {
      const orbitPairs = orbit(pair, layers);
      assert.equal(orbitPairs.length, count);
      for (const [i, j] of orbitPairs)
        assert.equal(distance2(e.pts[i], e.pts[j]), count === 4 ? 4 : 2);
    }
  }
});

test('displayed gestures move Active and released units together, keeping Stack fixed in all layer modes', () => {
  const start = {
    ...field([13, 31, 45, 69]), rotation: 73, stack: [1, 2, 3, 4],
    released: [{ id: 42, positions: [7, 10, 11] }, { id: 57, positions: [79, 66] }],
  };
  const saved = structuredClone(start);
  const groups = [start.active, ...start.released.map((g) => g.positions)];
  const frame = e.rotations[start.rotation];
  for (const layers of [1, 2, 3, 4, 5, 6, 7]) {
    for (const cell of ['Left', 'Right', 'Up', 'Down', 'Front', 'Back', 'Inner', 'Outer']) {
      for (const key of ['KeyI', 'KeyK', 'KeyJ', 'KeyL', 'KeyO', 'KeyU']) {
        const { action, next } = keyboardMove({ ...start, groups }, 'hyper', { cell, layers }, key);
        const { field: result, isTurn } = gameInput(start, action);
        assert.equal(result.stack, start.stack);
        assert.deepEqual(result.released.map((g) => g.id), [42, 57]);
        assert.equal(isTurn, layers !== 7);
        if (layers === 7) {
          assert.equal(result.rotation, next.rotation);
          assert.equal(result.active, start.active);
          assert.equal(result.released, start.released);
        } else {
          assert.equal(result.rotation, start.rotation);
          const moved = [result.active, ...result.released.map((g) => g.positions)];
          assert.deepEqual(e.remap(moved, frame), e.remap(next.groups, e.rotations[next.rotation]));
        }
      }
    }
  }
  assert.deepEqual(start, saved);
});

test('physical regrips change pose only, and prepared twists and half turns respect the same frame', () => {
  for (const board of e.boards.keys()) {
    const start = { ...field([13, 31, 45, 69]), board, rotation: 73, stack: [77],
      released: [{ id: 22, positions: [0, 48, 79] }] };
    for (const name of Object.keys(physical.maps)) {
      const setup = finSetup(board, name);
      const result = gameInput(start, name);
      assert.deepEqual(gameInput(start, { physical: name, direction: -1 }), result);
      if (!setup) {
        assert.equal(result, null);
        continue;
      }
      const reference = [...setup, name].reduce(physical.step, {
        board, rotation: 73, groups: [start.active, start.released[0].positions],
      });
      const next = result.field;
      assert.equal(next.board, reference.board);
      assert.equal(next.rotation, reference.rotation);
      assert.equal(next.stack, start.stack);
      assert.equal(result.isTurn, !physical.grips.includes(name));
      assert.deepEqual(next.active, reference.groups[0]);
      assert.deepEqual(next.released[0], { id: 22, positions: reference.groups[1] });
      if (!result.isTurn) {
        assert.equal(next.active, start.active);
        assert.equal(next.released, start.released);
      }
    }
    assert.equal(gameInput(start, 'invalid'), null);
  }
});

function replay(piece, from, path, expected) {
  const names = path.split(' ');
  const matches = (s) => matchingPlacements(piece.rows, positionMask(s.active)).map((r) => r.key).sort();
  let state = from;
  for (const [step, name] of names.entries()) {
    const t = gameTurns.find((move) => move.name.replaceAll('−', '-').replace(' ', '') === name);
    assert(t, name);
    state = applyGameTurn(state, t.id);
    if (step < names.length - 1) assert.deepEqual(matches(state), []);
  }
  assert.deepEqual(matches(state), expected.sort());
  return state;
}

test('the Intrinsic I starts separated and matches across a seam after relative center movement', () => {
  const piece = ticket('I', 'intrinsic');
  const end = replay(piece, field(orderedStart(piece)), '-YZW+ 0YZW- +WYZ+', ['31,57,66,75']);
  assert.deepEqual(end.active, [31, 66, 57, 75]);
  const row = piece.byKey['31,57,66,75'];
  assert.equal(row.cells.length, 0);
  assert.equal(ticket('J/L').byKey[row.key].mask, row.mask);
  const dual = ticket('I', 'unfoldable').rows.find((r) => r.cells.length === 2);
  for (const request of ['I', 'J/L']) {
    const both = ticket(request, 'unfoldable');
    assert.deepEqual(matchingPlacements(both.rows, dual.mask), [both.byKey[dual.key]]);
  }
});

test('both T and Branch ties can be resolved to either footprint by further turns', () => {
  const t = ticket('T'), b = ticket('B');
  const teeTie = replay(t, field(orderedStart(t)), '+XZW+ -WXZ+ -ZXY- 0YZW+ +ZXW+', ['62,65,68,74', '65,71,74,77']);
  replay(t, teeTie, '0ZXW-', ['65,71,74,77']);
  replay(t, teeTie, '0YXW- +ZXW+', ['62,65,68,74']);
  const branchTie = replay(b, field(orderedStart(b)), '-WXY+ +WXZ+ -XYW- -WXZ+', ['4,7,13,31', '1,4,13,31']);
  replay(b, branchTie, '+YXZ+', ['1,4,13,31']);
  replay(b, branchTie, '-YXZ+', ['4,7,13,31']);
});
