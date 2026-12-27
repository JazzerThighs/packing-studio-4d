import assert from 'node:assert/strict';
import test from 'node:test';
import { puzzle } from '../dist/core/geometry.mjs';
import { shapeExample } from '../dist/core/workspace.mjs';
import { gameCatalog, queueIds, positionMask } from '../dist/core/game/catalog.mjs';
import { gameCommand, newGame } from '../dist/core/game/commands.mjs';
import { initialState } from '../dist/core/game/state.mjs';
import { gameInput } from '../dist/core/game/turns.mjs';
import { components, occupiedBy, units } from '../dist/core/game/groups.mjs';
import { clearLayers, gravityTarget, resolve, settle } from '../dist/core/game/resolve.mjs';
import { eligibleGroups, releaseGroups } from '../dist/core/game/release.mjs';
import { exactCover, fragmentShape, rebuild } from '../dist/core/game/rebuild.mjs';
import { alternateStarts, available, deal, jointStart, matches } from '../dist/core/game/spawn.mjs';
import { centerAssignments } from '../dist/core/game/centers.mjs';

const at = (...p) => puzzle.id(p);
const layer = (key) => clearLayers.find((l) => l.key === key).positions;
const placed = (positions, id = 1, letter = 'T') => ({
  id, positions, origin: queueIds[letter], pieceId: queueIds[letter], letter,
  kind: gameCatalog()[queueIds[letter]].rows[0].kind,
});
const singles = (positions) => positions.map((p, i) => placed([p], i + 1));
const field = (stack = [], options = {}) => ({
  ...initialState({ seed: 42, ...options }), stack, nextId: stack.length + 1, queue: [2, 7, 1],
});
const cmd = (game, type, action) => gameCommand(game, { type, action, revision: game.revision });
const move = (g, action) => cmd(g, 'turn', action);
const clear = (key, options = {}) => resolve(field(singles(layer(key)), options));

test('rule validation keeps a clear type and one or more release sizes when enabled', () => {
  assert.throws(() => newGame({ outerFull: false, outerShell: false, middleFull: false, middleShell: false }));
  for (const sizes of [[], [0], [1, 1], [5], ['1']]) assert.throws(() => newGame({ releaseSizes: sizes }));
  assert.doesNotThrow(() => newGame({ release: false, releaseSizes: [] }));
  for (const bad of [{ gravity: 1 }, { gravityTiming: 'auto' }, { releaseTiming: 'sometimes' },
    { gravityDirection: 'left' }, { releaseMethod: 'biased' }, { connected: null }]) assert.throws(() => newGame(bad));
});

test('eight cells, four middle slices and shells count once, with no origin', () => {
  assert.deepEqual(clearLayers.map((l) => l.key), ['-Y', '+Z', '+X', '-Z', '-X', '+Y', '-W', '+W', '0X', '0Y', '0Z', '0W']);
  for (const { key, positions, side } of clearLayers) {
    assert.equal(positions.length, side ? 27 : 26);
    assert.equal(clear(key).score, 500);
    const shell = positions.filter((p) => puzzle.count[p] !== 1 || !side);
    assert.equal(shell.length, 26);
    assert.equal(resolve(field(singles(shell))).clears, side ? 0 : 1);
    assert.equal(resolve(field(singles(shell), { outerShell: true })).clears, 1);
    assert.equal(resolve(field(singles(shell.slice(1)), { outerShell: true })).clears, 0);
    if (!side) {
      assert.equal(clear(key, { middleFull: false }).clears, 1);
      assert.equal(clear(key, { middleShell: false }).clears, 1);
      assert.equal(clear(key, { middleFull: false, middleShell: false }).clears, 0);
    } else {
      const all = clear(key, { outerFull: false, outerShell: true });
      assert.equal(all.stack.length, 0);
      assert.equal(all.score, 500);
    }
  }
});

test('simultaneous intersections share their removal and select the last eligible plane', () => {
  const positions = [...new Set([...layer('-Y'), ...layer('+Z')])];
  const events = [];
  const result = resolve(field(singles(positions)), events);
  assert.equal(result.clears, 2);
  assert.equal(result.score, 1000);
  assert.equal(result.gravityPlane, '+Z');
  assert.equal(events[0].removed.length, 45);
  assert.equal(events.length, 1);
  const extra = [...new Set([...positions, ...layer('0W')])];
  for (const sliceGravity of [false, true]) {
    const combined = resolve(field(singles(extra), { sliceGravity }));
    assert.equal(combined.clears, 3);
    assert.equal(combined.gravityPlane, sliceGravity ? '0W' : '+Z');
  }
  const other = at(1, 1, 0, 0);
  const slice = { ...field(singles([...layer('0X'), other]), { release: false }), gravityPlane: '-Y' };
  assert.equal(resolve(slice).gravityPlane, '-Y');
  assert.deepEqual(units(resolve(slice).stack), [other]);
});

test('whole layers carry gaps, obey the missing center and never step twice in one event', () => {
  const a = at(-1, 1, 0, 0), b = at(1, 1, 0, 0);
  const down = (positions, options) => settle(field(singles(positions), { gravityDirection: 'down', ...options }));
  assert.deepEqual(units(down([a, b]).stack), [at(-1, 0, 0, 0), at(1, 0, 0, 0)]);
  assert.deepEqual(units(down([a, b], { oneStep: false }).stack), [at(-1, -1, 0, 0), at(1, -1, 0, 0)]);
  const center = at(0, 1, 0, 0);
  assert.deepEqual(units(down([a, center]).stack), [a, center]);
  assert.deepEqual(units(down([a, center], { wholeLayers: false }).stack), [at(-1, 0, 0, 0), center]);
  const barrier = at(1, 0, 1, 0), floor = at(-1, -1, 0, 0);
  assert.deepEqual(units(down([a, barrier, floor]).stack), [a, barrier, floor]);
  const blocked = field([placed([center, b])], { wholeLayers: false, gravityDirection: 'down' });
  assert.equal(settle(blocked), blocked);
  assert.equal(settle(field(singles([a]))).stack[0].positions[0], a);
});

test('away, inward, random and disabled directions preserve the correct plane across turns', () => {
  const start = at(1, 0, 0, 1);
  const state = { ...field(singles([at(0, 0, 0, 1)]), { gravityDirection: 'away' }), gravityPlane: '-X' };
  assert.deepEqual(units(settle(state).stack), [start]);
  const middle = { ...state, gravityPlane: '0X', stack: singles([start]) };
  assert.equal(settle(middle), middle); // Already at the outer boundary.
  const toward = { ...middle, rules: { ...middle.rules, gravityDirection: 'toward' } };
  assert.deepEqual(units(settle(toward).stack), [at(0, 0, 0, 1)]);
  assert.equal(gravityTarget(clear('-Y', { gravity: false })), null);
  const startGame = newGame({ gravityDirection: 'random', seed: 37 });
  const held = cmd(startGame, 'hold');
  assert.equal(held.state.randomPlane, startGame.state.randomPlane);
  assert.notEqual(gravityTarget(held.state).side, 0);
  assert.deepEqual(cmd(held, 'undo').state, startGame.state);
  assert.deepEqual(cmd(cmd(held, 'undo'), 'hold').state, held.state);
});

test('a cascade spends both release credits once after all gravity steps', () => {
  const bottom = layer('-Y');
  const shell = bottom.filter((p) => puzzle.count[p] > 1);
  const column = (i, y) => { const p = puzzle.pts[i].slice(); p[1] = y; return at(...p); };
  const survivors = [0, 2, 4].map((k) => column(shell[k], 1));
  const positions = [...bottom, ...shell.map((i, k) => column(i, k % 2)), ...survivors];
  const start = field(singles(positions), { outerShell: true, wholeLayers: false, oneStep: false });
  const events = [];
  const done = resolve(start, events);
  assert.equal(done.clears, 2);
  assert.equal(done.score, 1000);
  assert.equal(done.stack.length, 1);
  assert.equal(done.released.length, 2);
  assert.equal(events.filter((e) => e.type === 'release').length, 1);
  assert.equal(events.at(-1).attempts, 2);
  assert.deepEqual(events.filter((e) => e.type === 'clear').map((e) => e.removed.length), [27, 26]);
  assert.equal(new Set(units([...done.stack, ...done.released])).size, 3);
  assert.deepEqual(resolve(start), done);
  assert.equal(start.stack.length, positions.length);
});

test('every-turn gravity passes through Active, checks for releases and replays exactly after undo', () => {
  const game = newGame({ seed: 7, gravityDirection: 'down', gravityTiming: 'turn', wholeLayers: false });
  const active = at(1, 0, 0, 1), above = at(1, 1, 0, 1);
  game.state = { ...game.state, active: [active], stack: singles([above]) };
  const next = move(game, 0);
  assert.deepEqual(units(next.state.stack), [active]);
  assert.equal(next.state.released.length, 0);
  assert.deepEqual(next.events.map((e) => e.type), ['turn', 'gravity']);
  assert.deepEqual(available(next.state).inventory, available(next.state).ticket.inventory);
  const pose = move(game, 'Gyro-Right');
  assert.equal(pose.state.stack, game.state.stack);
  const dirty = { ...game, state: { ...game.state, stack: singles([...layer('-Y'), above]) } };
  const dealt = move(dirty, 0);
  assert.deepEqual(dealt.events.map((e) => e.type), ['turn', 'clear', 'gravity', 'release', 'spawn']);
  assert.deepEqual(units(dealt.state.released), [active]);
  assert(!dealt.state.active.includes(active));
  assert.equal(dealt.state.queue[0], dirty.state.queue[0]);
  assert.equal(dealt.state.pieces, 0);
  const back = cmd(dealt, 'undo');
  assert.deepEqual(back.state, dirty.state);
  assert.deepEqual(move(back, 0).state, dealt.state);
});

const released = (positions, id = 1, letter = 'T') => ({
  ...placed(positions, id, letter), groupId: id,
  shapeAtRelease: positions.length < 4 ? fragmentShape(positions) : letter,
});
const floating = (groups, options) => ({
  ...field([], options), released: groups, nextId: groups.length + 1, nextGroup: groups.length + 1,
});
const mixed = [placed([0]), placed([3, 4], 2), placed([6, 7, 8], 3), placed([9, 10, 12, 13], 4, 'O')];

test('release uses connected components of one placement, valid shapes and individual size switches', () => {
  const broken = [placed([0, 1, 78, 79]), placed([2], 2)];
  assert.deepEqual(components(broken).map((g) => [g.id, g.positions]), [[1, [0, 1]], [2, [2]], [1, [78, 79]]]);
  const all = releaseGroups(field(broken, { releaseTiming: 'all' }), 1);
  assert.deepEqual(all.released.map((g) => g.groupId), [1, 2, 3]);
  assert.equal(all.stack.length, 0);
  for (let size = 1; size <= 4; size++) {
    const s = field(mixed, { releaseSizes: [size] });
    assert.deepEqual(eligibleGroups(s).map((g) => g.positions), [mixed[size - 1].positions]);
    const next = releaseGroups(s, 4);
    assert.equal(next.released.length, 1);
    assert.equal(next.stack.length, 3);
    assert.equal(occupiedBy([...next.stack, ...next.released]), occupiedBy(mixed));
  }
  const bent = placed([31, 57, 66, 75], 1, 'O');
  assert.equal(eligibleGroups(field([bent]))[0].letter, 'J/L');
  assert.equal(eligibleGroups(field([bent], { shapeRule: 'intrinsic' }))[0].letter, 'I');
  const disabled = field(mixed, { release: false });
  assert.equal(releaseGroups(disabled, 2), disabled);
});

test('gravity onto a released group keeps the landing fixed until the earlier group moves clear', () => {
  const atRest = at(1, 0, 0, 1), above = at(1, 1, 0, 1);
  const state = { ...field(singles([...layer('-Y'), above]), {
    gravityTiming: 'turn', wholeLayers: false, releaseTiming: 'all',
  }), released: [released([atRest], 29)], nextId: 30, nextGroup: 30 };
  const events = [];
  const done = resolve(state, events);
  assert.deepEqual(events.map((e) => e.type), ['clear', 'gravity']);
  assert.deepEqual(units(done.stack), [atRest]);
  assert.equal(done.released, state.released);
  assert.equal(available(done).settlement.blocked[0].reason, 'overlap');
  const clear = gameInput(done, 8).field;
  assert.equal(eligibleGroups(clear).length, 1);
  assert(available(clear).settlement.ready);
});

test('release methods spend distinct credits, randomize ties and allow genuine position misses', () => {
  for (const [releaseMethod, order] of [['largest', [4, 3, 2]], ['smallest', [1, 2, 3]]]) {
    const next = releaseGroups(field(mixed, { releaseMethod }), 3);
    assert.deepEqual(next.released.map((g) => g.positions.length), order);
  }
  for (const releaseMethod of ['largest', 'smallest', 'group', 'position']) {
    const ids = new Set();
    for (let seed = 1; seed <= 256; seed++) {
      const events = [], start = field(singles([0, 1]), { seed, releaseMethod });
      const next = releaseGroups(start, 1, events);
      assert.equal(events[0].attempts, 1);
      assert.deepEqual(releaseGroups(start, 1), next);
      ids.add(next.released[0]?.id);
    }
    assert.deepEqual(ids, new Set(releaseMethod === 'position' ? [1, 2, undefined] : [1, 2]));
    const all = field(mixed, { releaseTiming: 'all', releaseMethod });
    const result = releaseGroups(all, 1);
    assert.deepEqual(result.released.map((g) => g.id), [1, 2, 3, 4]);
    assert.equal(result.rng, all.rng);
  }
});

test('a per-piece release survives Hold, undo and a split and rejoin using real turns', () => {
  const start = newGame({ seed: 307, pool: [12], shapeRule: 'intrinsic', releaseTiming: 'piece' });
  const after = [16, 59, 46].reduce(move, start);
  assert.deepEqual(after.events.map((e) => e.type), ['turn', 'lock', 'release', 'spawn']);
  assert.equal(after.state.releasedAt, 1);
  assert.equal(after.state.score, 100);
  assert.equal(after.state.stack.length, 0);
  assert.deepEqual(units(after.state.released), [31, 57, 66, 75]);
  const held = cmd(after, 'hold');
  assert.deepEqual(held.events.map((e) => e.type), ['spawn']);
  assert.deepEqual(held.state.released, after.state.released);
  assert.equal(held.state.nextGroup, 2);
  assert.deepEqual(cmd(held, 'undo').state, after.state);
  const split = move(after, 26);
  assert.equal(rebuild(split.state).ready, false);
  assert.deepEqual(matches(split.state), []);
  assert.deepEqual(move(split, 27).state.released, after.state.released);
  const initial = field(singles([0]), { releaseTiming: 'piece', releaseMethod: 'position' });
  const miss = releaseGroups(initial, 0);
  assert.equal(miss.released.length, 0);
  assert.equal(releaseGroups(miss, 0), miss);
  assert.equal(releaseGroups(initial, 1), initial);
});

test('scattered pieces still respect all collisions and original triples distinguish bars from elbows', () => {
  const bar = released([0, 1, 2]);
  const elbow = { ...bar, positions: [0, 1, 4] };
  assert(rebuild(floating([elbow])).ready);
  assert.equal(rebuild(floating([elbow], { originalShape: true })).blocked[0].reason, 'restore bar or elbow');
  assert(rebuild(floating([{ ...bar, positions: [0, 3, 6] }], { originalShape: true })).ready);
  const split = { ...bar, positions: [0, 1, 79] };
  assert.equal(rebuild(floating([split])).blocked[0].reason, 'split');
  const loose = floating([split], { connected: false, originalShape: true });
  assert(rebuild(loose).ready);
  assert(!rebuild(loose, positionMask([1])).ready);
  assert(!rebuild({ ...loose, stack: [placed([79], 2)] }).ready);
  assert(!rebuild({ ...loose, released: [split, released([1], 2)] }).ready);
  assert(!rebuild({ ...loose, stack: [placed([4], 2)] }, positionMask([4])).ready);
});

test('exact reconstruction finds the disjoint cover a greedy hook misses and preserves origins', () => {
  const catalog = gameCatalog()[10].byKey;
  const greedy = catalog['0,3,4,5'], a = catalog['0,1,2,3'], b = catalog['4,5,13,22'];
  const mask = a.mask | b.mask;
  assert.equal(exactCover(mask, [greedy, b]), null);
  assert.deepEqual(exactCover(mask, [greedy, a, b]), [a, b]);
  const groups = [released(greedy.positions, 1, 'J/L'), released([1, 2, 13, 22], 2, 'J/L')];
  const start = floating(groups, { originalShape: true, pool: [10] });
  const result = rebuild(start);
  assert(result.ready);
  assert.equal(occupiedBy(result.groups), mask);
  assert.deepEqual(result.groups.map((g) => g.id), [1, 2]);
  assert(result.groups.every((g) => g.origin === 10 && catalog[puzzle.key(g.positions)]));
  assert.deepEqual(rebuild(start), result);
  assert.equal(start.released[0].positions, greedy.positions);
  const unrelated = [groups[0], { ...groups[1], origin: queueIds.O }];
  assert(!rebuild(floating(unrelated)).ready);
  const hook = [{ ...groups[0], origin: queueIds.O }];
  assert(rebuild(floating(hook, { pool: [10] })).ready);
  assert(!rebuild(floating(hook, { pool: [10], originalShape: true })).ready);
  assert(!rebuild(floating(hook, { pool: [1] })).ready);
  assert(rebuild(floating(hook, { pool: [1], queueShapes: false })).ready);
});

test('either-hand screws retain the queue origin and the actual reading at reconstruction', () => {
  const right = { ...released([4, 5, 14, 40], 1, 'D'), origin: queueIds.F };
  const left = { ...released([34, 59, 60, 68], 2, 'F'), origin: queueIds.D };
  const strict = { pool: [queueIds.F], originalShape: true };
  assert(!rebuild(floating([right], strict)).ready);
  const s = floating([right, left], { ...strict, eitherScrew: true });
  assert.deepEqual(rebuild(s).groups.map((g) => [g.origin, g.letter]), [[9, 'D'], [8, 'F']]);
  assert.deepEqual(eligibleGroups(field([right, left])).map((g) => [g.origin, g.letter]), [[9, 'D'], [8, 'F']]);
});

const centers = puzzle.pts.flatMap((p, i) => puzzle.count[i] === 1 ? [i] : []);
const centerGaps = (...gaps) => positionMask(centers.filter((i) => !gaps.includes(i)));

test('one shared center frame must accommodate all released groups and the Active target together', () => {
  const pair = [released([13]), released([66], 2)];
  const corner = [gameCatalog()[10].byKey['0,1,2,3']];
  const adjacent = centerGaps(13, 31);
  assert.equal(centerAssignments(pair, adjacent, corner).frames, 0);
  assert.equal(centerAssignments(pair, adjacent, corner).fits.length, 0);
  assert.equal(centerAssignments(pair, centerGaps(13, 66), corner).fits.length, 1);
  // The only pair of opposite vacancies has to receive the two released centers.
  // With the target occupying 13 this is impossible, despite sufficient class capacity.
  const target = [gameCatalog()[2].byKey['1,4,7,13']];
  assert.equal(centerAssignments(pair, centerGaps(13, 66, 31), target).fits.length, 0);
  const joint = centerAssignments(pair, centerGaps(13, 31, 48), target);
  assert.equal(joint.fits.length, 1);
  const check = joint.forRows(joint.fits);
  assert.equal(check([37]).count, 1);
  assert.equal(check([13]).count, 0);
  assert.equal(check([0, 1, 2]).count, 0);
  const perpendicular = [released([13]), released([31], 2)];
  const shared = centerAssignments(perpendicular, centerGaps(13, 31, 48), target);
  assert.equal(shared.fits.length, 0);
});

test('the fit guide excludes center targets incompatible with this specific deal', () => {
  const fixed = centers.filter((i) => ![13, 31, 66].includes(i));
  const state = { ...field(singles(fixed)), released: [released([13], 6)], active: [66, 1, 4, 7] };
  const pool = available(state);
  // The two movers are opposite. Mapping Active to 31 forces the released
  // center onto 48, while an Active center at 13 leaves 66 available.
  assert(pool.fits.some((r) => r.positions.includes(31)));
  assert(!pool.eligible.some((r) => r.positions.includes(31)));
  assert(pool.eligible.some((r) => r.positions.includes(13)));
});

test('a sole geometric fit blocked by a released group stays playable', () => {
  const stack = shapeExample().groups.slice(2).map((positions, i) => {
    const key = puzzle.key(positions);
    const row = Object.values(gameCatalog()).find((t) => t.byKey[key]).byKey[key];
    return placed(positions, i + 1, row.letter);
  });
  const blocked = { ...field(stack), pieces: 19, score: 1900, nextId: 20, nextGroup: 2,
    queue: [10], released: [released([27, 12, 53, 54], 19, 'O')] };
  const pool = available(blocked);
  assert.equal(pool.fits.length, 1);
  assert(pool.fits[0].mask & pool.loose);
  assert(!pool.settlement.ready);
  const live = deal(blocked);
  assert.equal(live.over, false);
  assert.equal(live.pieces, blocked.pieces);
  assert(live.active.length && !matches(live).length);
  assert.equal(positionMask(live.active) & pool.loose, 0n);
  // A single released unit is ready, but it occupies one of the four
  // destinations. The surviving portion of its O stays on the Stack.
  const partial = { ...blocked, stack: [...stack, placed([27, 53, 54], 19, 'O')],
    released: [released([12], 19, 'O')] };
  assert(available(partial).settlement.ready);
  assert.equal(available(partial).fits.length, 1);
  assert.equal(deal(partial).pieces, 19);
  const rejoined = [];
  const restoredSingle = deal({ ...partial, released: [released([28], 19, 'O')] }, null, rejoined);
  assert.equal(restoredSingle.score, 8000);
  assert.equal(new Set(rejoined[2].removed).size, 80);
  const restored = { ...blocked, released: [released([27, 28, 53, 54], 19, 'O')] };
  const events = [];
  const done = deal(restored, null, events);
  assert.equal(done.score, 8000);
  assert.deepEqual(events.map((e) => e.type), ['rebuild', 'lock', 'clear', 'spawn']);
  assert.equal(events[2].removed.length, 80);
  assert.equal(done.pieces, 20);
});

test('alternate starts and a one-turn reconstruction witness replay through the command loop', () => {
  const state = floating([released([27, 28, 53, 54], 1, 'O')]);
  const pool = available(state);
  assert.deepEqual(alternateStarts(pool, 0), []);
  assert.equal(jointStart(state, pool, 0), null);
  const starts = alternateStarts(pool, 250);
  assert(starts.length);
  for (const active of starts) {
    assert.deepEqual(puzzle.score(active), pool.inventory);
    assert.equal(positionMask(active) & pool.loose, 0n);
    assert.deepEqual(matches({ ...state, active }), []);
  }
  const { active, action, key } = jointStart(state, pool);
  const start = { ...state, active };
  assert.equal(matches(start).length, 0);
  assert(matches(gameInput(start, action).field).some((r) => r.key === key));
  const after = move({ state: start, history: [], revision: 0 }, action);
  assert.equal(after.state.score, 100);
  assert.deepEqual(after.events.map((e) => e.type), ['turn', 'rebuild', 'lock', 'spawn']);
  assert.equal(puzzle.key(after.events[2].placement.positions), key);
  assert.equal(new Set(units(after.state.stack)).size, 8);
  assert.deepEqual(after.state.stack.map((g) => g.id), [1, 2]);
});

test('a crowded moving board can explicitly confirm a fit even when no full inventory fits', () => {
  const start = floating(centers.map((p, i) => released([p], i + 1)), { gravityTiming: 'turn' });
  const state = deal(start, null, [], 0);
  assert.equal(state.over, false);
  assert(state.fallback);
  assert.equal(state.active.length, 0);
  const choices = matches(state);
  assert(choices.length > 1);
  assert.equal(new Set(choices.map((r) => r.key)).size, choices.length);
  const game = { state, revision: 0, history: [], pending: null };
  const choose = cmd(game, 'choose');
  const key = choices[1].key;
  const preview = gameCommand(choose, { type: 'preview', key, revision: choose.revision });
  assert.equal(gameCommand(preview, { type: 'confirm', key, revision: choose.revision }), preview);
  assert.equal(gameCommand(preview, { type: 'confirm', key: choices[0].key, revision: preview.revision }), preview);
  const after = gameCommand(preview, { type: 'confirm', key, revision: preview.revision });
  assert.equal(after.state.score, 100);
  assert.equal(after.state.pieces, 1);
  assert.equal(after.state.fallback, false);
  assert.equal(after.state.released.length, 0);
  assert.equal(new Set(units(after.state.stack)).size, 12);
  assert.equal(puzzle.key(after.events[1].placement.positions), key);
});
