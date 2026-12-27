import test from 'node:test';
import assert from 'node:assert/strict';
import { puzzle } from '../dist/core/geometry.mjs';
import { shapeExample } from '../dist/core/workspace.mjs';
import { gameCatalog, orderedStart, positionMask, queueIds } from '../dist/core/game/catalog.mjs';
import { gameTurns } from '../dist/core/game/turns.mjs';
import { initialState, refill } from '../dist/core/game/state.mjs';
import { available, deal, matches } from '../dist/core/game/spawn.mjs';
import { newGame, gameCommand } from '../dist/core/game/commands.mjs';

const ids = (...letters) => letters.map((l) => queueIds[l]);
const run = (game, type, extra) => gameCommand(game, { type, revision: game.revision, ...extra });
function replay(game, path) {
  for (const name of path.split(' ')) {
    const move = gameTurns.find((t) => t.name.replaceAll('−', '-').replace(' ', '') === name);
    assert(move, name);
    game = run(game, 'turn', { action: move.id });
  }
  return game;
}
function ordered(request, options) {
  const game = newGame({ seed: 7, pool: ids(request), ...options });
  game.state.active = orderedStart(available(game.state).ticket);
  return game;
}

// Remove whole placements from Studio's known example to exercise late deals.
function late(holes, queue, priority = 'all') {
  const base = initialState({ seed: 41, priority });
  const pieces = 20 - holes.length;
  const stack = shapeExample().groups.filter((_, i) => !holes.includes(i)).map((positions, i) => {
    const key = puzzle.key(positions);
    const row = Object.values(gameCatalog()).find((t) => t.byKey[key]).byKey[key];
    return { id: i + 1, positions, letter: row.letter, kind: row.kind, pieceId: row.pieceId, origin: row.pieceId };
  });
  return { ...base, stack, pieces, nextId: pieces + 1, score: pieces * 100, queue: ids(...queue) };
}

test('seeded whole bags exhaust each selected ticket once and keep at least seven entries', () => {
  const first = newGame({ seed: 25 });
  assert.deepEqual(first, newGame({ seed: 25 }));
  assert.deepEqual(first.state.queue, ids('T', 'S/Z', 'O', 'D', 'J/L', 'F', 'B'));
  assert.equal(first.state.rules.eitherScrew, false);
  assert.doesNotThrow(() => JSON.stringify(first));
  for (const pool of [[1], ids('I', 'F', 'S/Z'), Object.values(queueIds)]) {
    let state = initialState({ pool, shapeRule: 'intrinsic', seed: 0 });
    const drawn = [];
    for (let i = 0; i < pool.length * 5; i++) {
      state = refill(state);
      assert(state.queue.length >= 7);
      drawn.push(state.queue[0]);
      state = { ...state, queue: state.queue.slice(1) };
    }
    while (drawn.length) assert.deepEqual(new Set(drawn.splice(0, pool.length)), new Set(pool));
  }
  for (const pool of [[], ids('I'), [2, 2], [3], [4], [5], [6], [13], ['1']]) assert.throws(() => newGame({ pool }));
  assert.throws(() => newGame({ eitherScrew: 'true' }));
  assert.throws(() => newGame({ seed: -1 }));
  assert.throws(() => newGame({ priority: 'unknown' }));
});

test('reduced, crowded deals remain playable even with a singleton Classic tier', () => {
  for (const priority of ['all', 'classic']) {
    const state = deal(late([0, 2], ['J/L'], priority));
    const pool = available(state);
    assert.equal(pool.fits.length, 3);
    assert.equal(pool.eligible.length, priority === 'classic' ? 1 : 3);
    assert.equal(state.active.length, priority === 'classic' ? 4 : 5);
    assert.deepEqual(puzzle.score(state.active), pool.inventory);
    assert.equal(state.pieces, 18);
    assert(!state.over);
    assert.deepEqual(matches(state), []);
    assert(pool.occupied & positionMask(state.active));
  }
  const state = deal(late(Array.from({ length: 19 }, (_, i) => i), ['T']));
  assert.equal(positionMask(state.active) & available(state).occupied, 0n);
});

test('Hold draws or swaps once, and undo restores the exact bag, RNG and active units', () => {
  const game = newGame({ seed: 25 });
  const before = structuredClone(game);
  const held = run(game, 'hold');
  assert.deepEqual(game, before);
  assert.equal(held.state.held, game.state.queue[0]);
  const tail = game.state.queue.slice(1);
  assert.deepEqual(held.state.queue.slice(0, tail.length), tail);
  assert.deepEqual(new Set(held.state.queue.slice(tail.length)), new Set(game.state.rules.pool));
  assert.equal(run(held, 'hold'), held);
  const undo = run(held, 'undo');
  assert.deepEqual(undo.state, game.state);
  assert.deepEqual(run(undo, 'hold').state, held.state);
  const full = { ...game, state: { ...game.state, held: queueIds.B } };
  const swapped = run(full, 'hold');
  assert.deepEqual(swapped.state.queue, [queueIds.B, ...game.state.queue.slice(1)]);
  assert.equal(swapped.state.held, game.state.queue[0]);
});

test('a unique Intrinsic I locks four, scores once and ends the placement undo window', () => {
  const game = newGame({ shapeRule: 'intrinsic', pool: ids('I'), seed: 307 });
  const ready = replay(game, '-YZW+ 0YZW-');
  assert.equal(ready.history.length, 2);
  const done = replay(ready, '+WYZ+');
  assert.deepEqual(done.state.stack, [{
    id: 1, positions: [31, 57, 66, 75], letter: 'I', kind: 'I', origin: 12, pieceId: 12,
  }]);
  assert.equal(done.state.score, 100);
  assert.equal(done.state.moves, 3);
  assert.equal(done.state.queue.length, 7);
  assert.equal(run(done, 'undo'), done);
  assert(!done.state.holdUsed);
  assert.deepEqual(matches(done.state), []);
});

const teePath = '+XZW+ -WXZ+ -ZXY- 0YZW+ +ZXW+';
const branchPath = '-WXY+ +WXZ+ -XYW- -WXZ+';
test('a blocked T alternative leaves a spare on Stack and the other four lock normally', () => {
  const game = ordered('T');
  const holes = Array.from({ length: 20 }, (_, i) => i).filter((i) => i !== 10);
  const { stack } = late(holes, ['T']);
  assert(stack[0].positions.includes(71));
  game.state = { ...game.state, stack, pieces: 1, nextId: 2, score: 100 };
  const done = replay(game, teePath);
  assert.equal(done.state.score, 200);
  assert.equal(done.state.stack[0], stack[0]);
  assert.deepEqual(done.state.stack[1].positions, [62, 65, 68, 74]);
  assert.equal(done.pending, null);
  assert.equal(done.history.length, 0);
});

test('a T tie can separate either way or end in a confirmed exact choice', () => {
  const tee = ordered('T');
  const tied = replay(tee, teePath);
  assert.equal(tied.state.score, 0);
  assert.equal(tied.state.queue, tee.state.queue);
  assert.equal(tied.pending, null);
  const rows = matches(tied.state);
  assert.equal(rows.length, 2);
  const resolved = ['0ZXW-', '0YXW- +ZXW+'].map((path) => replay(tied, path).state.stack[0].positions);
  assert.deepEqual(new Set(resolved.map(puzzle.key)), new Set(rows.map((r) => r.key)));
  const chooser = run(tied, 'choose');
  assert.equal(run(chooser, 'hold'), chooser);
  assert.equal(run(chooser, 'turn', { action: 3 }), chooser);
  assert.equal(run(chooser, 'preview', { key: 'not-a-footprint' }), chooser);
  assert.equal(run(chooser, 'cancel').state, tied.state);
  const key = rows[1].key;
  const preview = run(chooser, 'preview', { key });
  assert.equal(run(preview, 'confirm', { key: rows[0].key }), preview);
  assert.equal(run(preview, 'confirm', { key, revision: chooser.revision }), preview);
  const done = run(preview, 'confirm', { key });
  assert.deepEqual(done.state.stack[0].positions, rows[1].positions);
  assert.equal(done.state.score, 100);
  assert.equal(done.pending, null);
});

test('automatic Branch chooser can undo its triggering turn or cancel and continue', () => {
  const game = ordered('B', { autoChoose: true });
  const tied = replay(game, branchPath);
  assert(tied.pending);
  assert.equal(matches(tied.state).length, 2);
  const undo = run(tied, 'undo');
  assert.equal(undo.pending, null);
  assert.deepEqual(undo.state, replay(game, '-WXY+ +WXZ+ -XYW-').state);
  const back = run(tied, 'cancel');
  assert.deepEqual(replay(back, '+YXZ+').state.stack[0].positions, [1, 4, 13, 31]);
  assert.deepEqual(replay(back, '-YXZ+').state.stack[0].positions, [4, 7, 13, 31]);
});

test('the seed 15 hook locks in the screw crook without the extra cell twist', () => {
  const game = newGame({ seed: 15, pool: ids('J/L', 'D') });
  const screw = replay(game, '+XYW- -WXY+ 0ZYW+');
  assert.deepEqual(screw.state.stack[0].positions, [7, 13, 14, 16]);
  const done = replay(screw, '-YXZ+ +XYZ+ 0XZW+');
  assert.equal(done.state.score, 200);
  assert.deepEqual(done.state.stack[1], {
    id: 2, origin: 10, letter: 'J/L', kind: 'L', pieceId: 10, positions: [0, 3, 4, 5],
  });
});

test('allowing either screw hand preserves the draw and records the actual hand through regrips', () => {
  const options = { seed: 15, pool: ids('J/L', 'F') };
  const strict = newGame(options);
  const either = newGame({ ...options, eitherScrew: true });
  assert.deepEqual(either.state.queue, strict.state.queue);
  assert.deepEqual(either.state.active, strict.state.active);
  const path = '+XYW- -WXY+ 0ZYW+';
  assert.equal(replay(strict, path).state.pieces, 0);
  const done = replay(either, path);
  assert.deepEqual(done.state.stack[0], {
    id: 1, origin: 9, letter: 'D', kind: 'D', pieceId: 8, positions: [7, 13, 14, 16],
  });
  const regripped = run(done, 'turn', { action: 'Gyro-Right' });
  assert.notEqual(regripped.state.rotation, done.state.rotation);
  assert.equal(regripped.state.stack, done.state.stack);
  const held = run(either, 'hold');
  assert.equal(held.state.held, queueIds.F);
  assert.deepEqual(run(held, 'undo').state, either.state);
});

test('either hand affects top-out, forced fits and the available inventory before the deal', () => {
  const opposite = late([7], ['D', 'O']);
  const relaxed = (state) => ({ ...state, rules: { ...state.rules, eitherScrew: true } });
  assert.equal(deal(opposite).pieces, 19);
  assert(deal(opposite).over);
  const events = [];
  const done = deal(relaxed(opposite), null, events);
  assert.equal(done.pieces, 20);
  assert.equal(events[0].placement.letter, 'F');
  assert.equal(events[0].placement.origin, queueIds.D);
  assert.equal(events[1].removed.length, 80);
  assert.equal(done.clears, 12);
  assert.equal(done.score, 8000);
  assert.equal(done.stack.length, 0);
  assert(!done.over);
  const lastTwo = late([3, 7], ['D', 'O']);
  assert.equal(available(lastTwo).fits.length, 1);
  const playable = deal(relaxed(lastTwo));
  assert.equal(playable.pieces, 18);
  assert.deepEqual(new Set(available(playable).fits.map((r) => r.letter)), new Set(['D', 'F']));
  assert.deepEqual(puzzle.score(playable.active), available(playable).inventory);
});

test('two forced locks consume two tickets before a +Y clear, gravity and release', () => {
  const base = late([0, 5], ['O', 'J/L', 'T']);
  const gaps = new Set([0, 1, 2, 3, 6, 9, 18, 27, 53]);
  const stack = base.stack.map((g) => ({ ...g, positions: g.positions.filter((p) => !gaps.has(p)) }))
    .filter((g) => g.positions.length);
  const events = [];
  const done = deal({ ...base, stack, holdUsed: true }, null, events);
  assert.deepEqual(events.map((e) => e.type), ['lock', 'lock', 'clear', 'gravity', 'release', 'spawn']);
  assert.deepEqual(events.slice(0, 2).map(({ placement: p }) => [p.id, p.letter]), [[19, 'O'], [20, 'J/L']]);
  assert.deepEqual(events[2].layers, ['+Y']);
  assert.equal(done.pieces, 20);
  assert.equal(done.score, 2500);
  assert.equal(done.nextId, 21);
  assert.equal(done.queue[0], queueIds.T);
  assert.equal(done.holdUsed, false);
  assert.equal(done.released.length, 1);
});

test('a forced J/L clears before the next O is checked and ends the forced chain', () => {
  const base = late([0, 1], ['J/L', 'O', 'T']);
  const events = [];
  const done = deal({ ...base, holdUsed: true, held: queueIds['S/Z'] }, null, events);
  assert.deepEqual(events.map((e) => e.type), ['lock', 'clear', 'spawn']);
  const { id, origin, letter } = events[0].placement;
  assert.deepEqual([id, origin, letter], [19, 10, 'J/L']);
  assert.equal(done.pieces, 19);
  assert.equal(done.clears, 6);
  assert.equal(done.score, 4900);
  assert.equal(done.queue[0], queueIds.O);
  assert.equal(done.held, queueIds['S/Z']);
  assert.equal(done.holdUsed, false);
  assert(!done.over);
  assert(done.active.length);
  assert.equal(events[1].removed.length, 76);
  assert.equal(done.stack.length, 0);
  const partial = deal(late([0, 1, 2], ['J/L', 'O']));
  assert.equal(partial.pieces, 17);
  assert(!partial.over);
  assert(partial.active.length > 0);
});

test('no-fit top-out keeps Stack and queue intact without automatic Hold rescue', () => {
  const base = late([0, 2], ['J/L', 'T']);
  const playable = { ...newGame({ seed: 1 }), state: deal(base) };
  const failed = run(playable, 'hold');
  assert(failed.state.over);
  assert.equal(failed.state.stack, base.stack);
  assert.equal(failed.state.held, queueIds['J/L']);
  assert.equal(failed.state.queue[0], queueIds.T);
  assert.equal(run(failed, 'hold'), failed);
  assert.equal(run(failed, 'turn', { action: 0 }), failed);
  assert.equal(run(failed, 'undo').state, playable.state);
  const over = deal({ ...late([1], ['T']), held: queueIds.O });
  assert(over.over);
  assert.equal(over.held, queueIds.O);
});

test('a forced placement caused by Hold re-enables it and clears that undo entry', () => {
  const state = deal(late([0, 2, 3], ['J/L', 'T', 'B']));
  const game = { ...newGame({ seed: 42 }), state };
  const next = run(game, 'hold');
  assert(!next.state.over);
  assert.equal(next.events[0].placement.letter, 'T');
  assert.equal(next.state.clears, 3);
  assert.equal(next.state.released.length, 3);
  assert.equal(next.state.held, queueIds['J/L']);
  assert.equal(next.state.queue[0], queueIds.B);
  assert.equal(next.state.holdUsed, false);
  assert.equal(run(next, 'undo'), next);
});

test('a regrip does not lock, and history retains only the last 100 snapshots', () => {
  const game = ordered('T');
  const tied = replay(game, teePath);
  const pose = run(tied, 'turn', { action: { id: 0, layers: 7 } });
  assert.equal(pose.state.moves, tied.state.moves);
  assert.equal(pose.state.active, tied.state.active);
  assert.notEqual(pose.state.rotation, tied.state.rotation);
  assert.equal(pose.pending, null);
  let current = game;
  for (let i = 0; i < 55; i++) current = replay(current, '+XZW+ +XZW-');
  assert.equal(current.history.length, 100);
  for (let i = 0; i < 100; i++) current = run(current, 'undo');
  assert.equal(current.state.moves, 10);
  assert.equal(run(current, 'undo'), current);
});
