import test from 'node:test';
import assert from 'node:assert/strict';
import { physical, puzzle } from '../dist/core/geometry.mjs';
import { gameInput, gameTurns } from '../dist/core/game/turns.mjs';
import { gameCommand, newGame } from '../dist/core/game/commands.mjs';
import { queueIds, resolvedLetter } from '../dist/core/game/catalog.mjs';
import { previewItems } from '../dist/view/game-map.mjs';
import { gameScene, gameMotion, displayedField, resolutionStages } from '../dist/view/game-scene.mjs';
import { marksFor, physicalGameScale } from '../dist/view/game-grid.mjs';
import { dragMotion } from '../dist/view/turn-drag.mjs';
import { cellPreview } from '../dist/view/cell-preview.mjs';
import { axisAngle } from '../dist/input/cube-math.mjs';
import { camera, cameras, physicalPoint, project, stickerScene } from '../dist/view/geometry.mjs';
import { colorFor, gameCommon, gameDefaults, gameNames, gamePoolId, gameRuleIds, offset } from '../dist/ui/startup-defaults.mjs';
import { maximize, wheel } from '../dist/ui/oklab.mjs';

const style = gameDefaults();
const projection = { ...style.stack, ...style, profiles: style, cull: false };
const cam = cameras(style);
const visible = (items, layer) => items.filter((t) => t.layer === layer);
const locked = { id: 45, positions: [31, 57, 66, 75], letter: 'I', kind: 'I', pieceId: 12 };
const fixture = {
  ...newGame({ shapeRule: 'intrinsic', pool: [12], seed: 307 }).state,
  stack: [locked], active: [31, 2, 4, 23, 72],
  released: [{ id: 21, positions: [13, 28], letter: 'T' }], rotation: 73,
};
function samePoint(a, b, label) {
  assert.ok(Math.hypot(...a.map((v, i) => v - b[i])) < 1e-7, label + ' (' + a + ' vs ' + b + ')');
}

test('smartcube tilts carry the moving field with the grid and leave the Stack in place', () => {
  const source = gameScene(fixture);
  const view = { state: fixture, cam, blend: 0, game: {} };
  for (let cell = 0; cell < 8; cell++) {
    const preview = cellPreview(view, source, cell, 0);
    preview.follow(axisAngle([1, 2, -3], 0.67));
    const items = preview.live(0).motion();
    const grid = new Map(visible(items, 'grid').map((tile) => [tile.j, tile.pos]));
    for (const [k, tile] of items.entries()) {
      if (tile.layer === 'stack') samePoint(tile.pos, source.items[k].pos, 'Stack');
      if (tile.layer === 'active' || tile.layer === 'released') samePoint(tile.pos, grid.get(tile.j), tile.layer);
    }
  }
});

test('the default zoom fits even the outside corners of every physical layout in portrait and landscape', () => {
  for (const view of [cam.physical, camera(0, 0), camera(24, 68), camera(-125, 15)]) {
    for (const spacing of [1, 1.3]) {
      const corners = [0, 1].map((axis) => view.reduce((sum, v) => sum + Math.abs(v[axis]) / 2, 0));
      for (const [w, h] of [[320, 410], [1051, 810], [816, 172]]) {
        const scale = physicalGameScale(view, w, h, spacing);
        for (const board of puzzle.boards) for (const j of puzzle.pts.keys()) {
          const p = project(physicalPoint(board, j), view);
          for (const [i, size] of [w, h].entries())
            assert.ok((Math.abs(p[i]) * spacing + corners[i]) * scale < size / 2);
        }
      }
    }
  }
});

test('split and combined fields preserve independent owners at one position across the fold and +W', () => {
  const pose = gameScene(fixture);
  assert.equal(visible(pose.items, 'grid').length, 80);
  const units = pose.items.filter((i) => i.token);
  assert.equal(new Set(units.map((i) => i.token)).size, 11);
  assert.deepEqual(units.filter((t) => t.collision).map((t) => t.owner), ['stack/45', 'active/0']);
  assert.ok(visible(units, 'stack').every((t) => t.styleIndex === 7 && t.kind === 'I'));
  const split = ['active', 'stack'].flatMap((field) => gameScene(fixture, field).items.filter((i) => i.token));
  assert.deepEqual(split.map((i) => i.token).sort(), units.map((i) => i.token).sort());
  for (const t of [0.04, 0.31, 0.53, 0.85, 1]) {
    const { items, tray } = stickerScene(pose, t, cam, projection);
    assert.equal(visible(tray, 'grid').length, 27);
    for (const unit of units) {
      const stickers = items.filter((s) => s.token === unit.token);
      assert.equal(stickers.length, puzzle.count[unit.j]);
      assert.equal(tray.filter((s) => s.token === unit.token).length, Number(puzzle.pts[unit.j][3] === 1));
      for (const s of stickers) {
        const slot = items.find((tile) => tile.layer === 'grid' && tile.j === unit.j && tile.cell === s.cell);
        samePoint(s.pos, slot.pos, 'overlap at ' + t);
      }
    }
  }
});

test('map, ghosts, shared units and choices use displayed coordinates without changing the footprint key', () => {
  const choices = [[2, 4, 23, 72], [31, 4, 23, 72]].map((positions) => ({ positions, key: positions.join() }));
  const view = displayedField({ state: fixture, focus: choices[0], choices, preview: gameTurns[6] });
  const marks = marksFor(view);
  const frame = puzzle.rotations[fixture.rotation];
  assert.equal(view.focus.key, choices[0].key);
  assert.deepEqual([...marks.shared], [4, 23, 72].map((j) => frame[j]));
  assert.deepEqual([...marks.target], choices[0].positions.map((j) => frame[j]));
  assert.deepEqual(view.state.active, visible(gameScene(fixture).items, 'active').map((t) => t.j));
  const moving = (s) => [...s.active, ...s.released.flatMap((piece) => piece.positions)];
  const after = moving(gameInput(fixture, 6).field).map((j) => frame[j]);
  assert.deepEqual([...marks.ghost], after.filter((j) => !moving(view.state).includes(j)));
});

function physicalLanding(state, pose, action) {
  const { field } = gameInput(state, action);
  const landing = gameScene(field);
  const path = gameMotion(state, pose, action, 0);
  const drawn = path(1);
  assert.equal(drawn.length, landing.items.length);
  for (const [i, unit] of drawn.entries()) {
    samePoint(unit.pos, landing.items[i].pos, [state.board, action, unit.layer, unit.j].join('/'));
  }
  return landing;
}
test('scrubbing a sparse field rotates the Active scaffold and moving owners without moving Stack', () => {
  const source = gameScene(fixture);
  const before = structuredClone(fixture);
  const view = { state: fixture, game: { motion: gameMotion } };
  const changes = (from, to, layer) => from.some((t, i) =>
    t.layer === layer && Math.hypot(...t.pos.map((v, k) => v - to[i].pos[k])) > 1e-6);
  const layers = ['grid', 'active', 'released', 'stack'];
  for (const blend of [0, 1]) {
    const seen = new Set();
    const start = blend ? stickerScene(source, 1, cam, projection).items : source.items;
    for (const action of blend ? gameTurns.slice(0, 48).map((t) => t.id) :
      ['Left-XY', 'Right-YZ', 'Inner-YZ', 'Outer-ZY']) {
      const motion = dragMotion({ ...view, blend }, source, { action, direction: 1 });
      const partial = blend ? stickerScene(source, 1, cam, projection, motion, 0.4).items : motion(0.4);
      assert.ok(changes(start, partial, 'grid'));
      for (const layer of layers) if (changes(start, partial, layer)) seen.add(layer);
    }
    assert.deepEqual(seen, new Set(['grid', 'active', 'released']));
  }
  assert.deepEqual(fixture, before);
});

test('all 120 permutations land on matching Physical, projected and outer tray slots in a rotated frame', () => {
  const pose = gameScene(fixture);
  for (const { id } of gameTurns) {
    const landing = physicalLanding(fixture, pose, id);
    const motion = gameMotion(fixture, pose, id, 1);
    const drawn = stickerScene(pose, 1, cam, projection, motion, 1);
    const end = stickerScene(landing, 1, cam, projection);
    for (const { token, pos } of drawn.items.filter((item) => item.token))
      assert.ok(end.items.some((s) => s.token === token && Math.hypot(...s.pos.map((v, i) => v - pos[i])) < 1e-7),
        'projected turn ' + id + ' on ' + token);
    const outer = drawn.incoming || drawn.tray;
    for (const { token, pos } of end.tray.filter((item) => item.token))
      samePoint(outer.find((s) => s.token === token).pos, pos, '+W turn ' + id);
  }
});

test('prepared physical twists, regrips and slides land on the same scaffold for both fields', () => {
  for (const [board, commands] of physical.states.entries()) {
    const state = { ...fixture, board };
    const pose = gameScene(state);
    for (const action of Object.keys(commands)) physicalLanding(state, pose, action);
  }
});

test('planar mirrors have one style, and class colors follow the same unit through regrips', () => {
  const settings = gameDefaults();
  settings.active.colorBy = 'class';
  for (const [id, letter] of [[10, 'L'], [11, 'S']]) {
    const state = newGame({ seed: 19, pool: [id] }).state;
    const current = visible(gameScene(state).items, 'active');
    const rotated = visible(gameScene(gameInput(state, 'Gyro-Right').field).items, 'active');
    assert.deepEqual([...new Set(current.map((t) => t.pattern))], [letter]);
    assert.equal(new Set(current.map((t) => t.styleIndex)).size, 1);
    for (const [i, tile] of rotated.entries()) {
      assert.equal(tile.count, puzzle.count[tile.j]);
      assert.equal(tile.pattern, current[i].pattern);
      assert.equal(colorFor(settings.active, tile.styleIndex, tile.kind, tile.count),
        settings.active['class' + current[i].count]);
    }
  }
});

test('Build, Hold and Next preview the right screw hand and one material per planar pair', () => {
  for (const letter of ['D', 'F']) {
    const items = previewItems(letter);
    assert.equal(resolvedLetter({ kind: 'D', points: items.map((t) => t.pos) }), letter);
    assert.ok(items.every((t) => t.pattern === letter));
    const either = newGame({ pool: [queueIds[letter]], eitherScrew: true, seed: 5 }).state;
    const markers = visible(gameScene(either).items, 'active');
    assert.deepEqual(new Set(markers.map((t) => t.pattern)), new Set(['D', 'F']));
  }
  for (const [a, b] of [['J', 'L'], ['S', 'Z']]) {
    const [one, two] = [previewItems(a), previewItems(b)];
    assert.equal(one[0].owner, two[0].owner);
    assert.equal(one[0].pattern, two[0].pattern);
    assert.notDeepEqual(one.map((t) => t.pos), two.map((t) => t.pos));
  }
});

test('the last turn retains the old Active units until the new I mesh is ready', () => {
  let session = newGame({ shapeRule: 'intrinsic', pool: [12], seed: 307 });
  for (const action of [16, 59]) session = gameCommand(session, { type: 'turn', action });
  const { state } = session;
  const pose = gameScene(state);
  const motion = gameMotion(state, pose, 46, 0);
  const next = gameCommand(session, { type: 'turn', action: 46 }).state;
  assert.deepEqual(next.stack[0].positions, locked.positions);
  const units = visible(motion(1), 'active');
  const stack = visible(gameScene(next).items, 'stack');
  assert.equal(stack.length, 4);
  for (const tile of stack) assert.ok(units.some((t) => t.pos.every((v, i) => Math.abs(v - tile.pos[i]) < 1e-7)));
  assert.deepEqual(pose, gameScene(state));
});

test('resolution playback keeps the landing and release poses independent of the next deal', () => {
  let session = newGame({ pool: [10], seed: 307 });
  for (const action of [108, 98, 18, 74, 18, 81, 62, 7, 43, 93, 1, 57, 7, 1, 105, 77, 59, 48,
    0, 0, 76, 66, 1, 2, 94, 8, 6, 13, 21, 76]) session = gameCommand(session, { type: 'turn', action });
  const before = structuredClone(session.state);
  const next = gameCommand(session, { type: 'turn', action: 1 });
  const stages = resolutionStages(session.state, next.events);
  assert.deepEqual(stages.map((s) => s.type), ['clear', 'gravity', 'release']);
  const [full, landed, freed] = stages.map((s) => gameScene(s.state));
  assert.equal(visible(full.items, 'stack').length, 28);
  assert.equal(stages[0].positions.size, 27);
  assert.deepEqual(visible(landed.items, 'stack').map((t) => t.source), [59]);
  assert.deepEqual(visible(freed.items, 'released').map((t) => t.source), [59]);
  assert.deepEqual(stages[2].state.released, next.state.released);
  assert.equal(visible(freed.items, 'active').length, 0);
  assert(next.state.active.length);
  assert.deepEqual(before, session.state);
});

test('game profile ranges, camera controls, bag and setup IDs are independent', () => {
  assert.deepEqual(Object.keys(gameNames).map((key) => offset[key]), [4000, 5000, 6000]);
  const ids = [...gameCommon, ...Object.values(gameRuleIds)].map(([id]) => id);
  ids.push(...Object.values(queueIds).map(gamePoolId));
  assert.equal(new Set(ids).size, ids.length);
  const copy = gameDefaults();
  copy.active.colors[0] = '#000000';
  copy.stack.solids[1] = 'sphere';
  assert.deepEqual(copy.released, style.released);
  assert.notEqual(copy.active.colors[0], copy.stack.colors[0]);
  assert.notEqual(copy.active.colors[0], style.active.colors[0]);
  const colors = wheel(undefined, copy.stack.colors.length);
  assert.equal(colors.length, 8);
  assert.equal(maximize(colors).length, 8);
});
