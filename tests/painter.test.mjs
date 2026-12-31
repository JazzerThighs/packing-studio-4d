import test from 'node:test';
import assert from 'node:assert/strict';
import { puzzle, physical } from '../dist/core/geometry.mjs';
import {
  blankDraft, classFilter, draftFormat, nextPaintId, paintingFile, paintSlot, painterMove, readDraft, recolor,
} from '../dist/core/painter.mjs';
import { apply, cells, turns } from '../dist/core/moves.mjs';
import { keyboardMove } from '../dist/core/keyboard.mjs';
import { legacy, shapeExample } from '../dist/core/workspace.mjs';
import { colorFor, defaults, offset } from '../dist/ui/startup-defaults.mjs';
import { painterDefaults, painterKeys, painterSections } from '../dist/ui/painter-settings.mjs';
import { painterScene, painterStyle, paintedStyle, painterMotion } from '../dist/view/painter-scene.mjs';
import { camera, cameras, physicalPoint, stickerScene } from '../dist/view/geometry.mjs';
import { pickTurn, turnFrame, turnSurfaces } from '../dist/view/turn-guides.mjs';
import { dragTurn, dragMotion } from '../dist/view/turn-drag.mjs';
import { paintFrame, hitAt } from '../dist/view/paint.mjs';
import { pointerControls } from '../dist/view/viewport.mjs';
import { tengenMeshes } from '../dist/view/angular.mjs';

const base = defaults().explorer;
const fresh = () => blankDraft(base.colors);
const assign = (draft, id, ...slots) => slots.reduce((d, slot) => paintSlot(d, slot, id), draft);
const roundTrip = (value) => JSON.parse(JSON.stringify(value));

test('painting transfers a single slot and a rejected fifth unit leaves the old owner intact', () => {
  const empty = fresh();
  const full = assign(empty, 0, 0, 1, 2, 3);
  const draft = paintSlot(full, 4, 1);
  assert.throws(() => paintSlot(draft, 4, 0), /four cubies/);
  assert.deepEqual(draft.groups[1], [4]);
  assert.equal(paintSlot(draft, 1, 0), draft);
  const moved = paintSlot(draft, 2, 1);
  assert.deepEqual(moved.groups.slice(0, 2), [[0, 1, 3], [4, 2]]);
  const erased = paintSlot(moved, 4, null);
  assert.deepEqual(erased.groups[1], [2]);
  assert.equal(paintSlot(erased, 4, null), erased);
  assert.deepEqual(draft.groups[0], [0, 1, 2, 3]);
  assert.deepEqual(empty.groups.flat(), []);
  assert.throws(() => paintSlot(empty, 80, 1));
  assert.throws(() => paintSlot(empty, 2, 20));
});

test('four fragments advance the brush to the next available ID, skipping full pieces and wrapping', () => {
  let draft = assign(fresh(), 0, 0, 1, 2);
  assert.equal(nextPaintId(draft, 0), 0);
  draft = assign(draft, 1, 4, 5, 6, 7);
  draft = assign(draft, 2, 8);
  draft = paintSlot(draft, 3, 0);
  assert.equal(nextPaintId(draft, 0), 2);
  draft = assign(draft, 19, 76, 77, 78, 79);
  assert.equal(nextPaintId(draft, 19), 2);
  for (let j = 9; j < 76; j++) draft = paintSlot(draft, j, Math.floor(j / 4));
  assert.equal(nextPaintId(draft, 18), 18);
  draft = paintSlot(draft, 5, null);
  assert.equal(nextPaintId(draft, 18), 1);
});

test('class keys combine, release independently and restore the pinned classes', () => {
  const filter = classFilter();
  const draft = fresh();
  const counts = () => {
    const visible = painterScene(draft, filter.mask).items.filter((t) => !t.ghost);
    return [1, 2, 3, 4].map((n) => visible.filter((t) => t.count === n).length);
  };
  assert.deepEqual(counts(), [8, 24, 32, 16]);
  filter.pin(2);
  filter.pin(3);
  assert.deepEqual(counts(), [0, 24, 32, 0]);
  assert(!filter.press('Digit5'));
  filter.press('Digit1');
  filter.press('Digit1');
  filter.press('Numpad1');
  filter.press('4');
  filter.release('Digit1');
  assert.deepEqual(counts(), [8, 0, 0, 16]);
  filter.release('4');
  assert.deepEqual(counts(), [8, 0, 0, 0]);
  filter.clear();
  assert.deepEqual(counts(), [0, 24, 32, 0]);
  filter.pin(0);
  assert.equal(filter.mask, 0);
});

test('Tengen joins by ID across partial runs, caps ghost boundaries and keeps blank owners separate', () => {
  const a = assign(fresh(), 0, 12, 13);
  const b = assign(recolor(a, 1, a.pieceColors[0]), 1, 14, 40);
  const style = painterStyle(painterDefaults(), b).profiles.incomplete;
  assert.equal(colorFor(style, 0), colorFor(style, 1));
  function meshed(mask) {
    const { items, slots } = painterScene(b, mask);
    tengenMeshes(items, style, true);
    return slots;
  }
  const all = meshed(0);
  assert.equal(all[12].surface, all[13].surface);
  assert.equal(all[14].surface, all[40].surface);
  assert.notEqual(all[13].surface, all[14].surface);
  assert.notEqual(all[0].surface, all[1].surface);
  const filtered = meshed(1 << 1);
  assert.equal(filtered[12].ghost, true);
  assert.equal(filtered[13].ghost, false);
  assert.notEqual(filtered[12].surface, filtered[13].surface);
  assert.equal(filtered[13].mesh.faces.length, 26);
  const both = meshed((1 << 1) | (1 << 2));
  assert.equal(both[12].surface, both[13].surface);
  const newColor = recolor(b, 1, '#aaccff');
  assert.equal(newColor.groups, b.groups);
  assert.equal(newColor.pieceColors[0], b.pieceColors[0]);
  assert.notEqual(newColor.pieceColors[1], b.pieceColors[1]);
});

test('a click passes through the ghost at the front of a joined piece', () => {
  // Look straight down X. Both units cover the center pixel. Use real
  // projected face polygons with a no-op drawing surface for the ink.
  const draft = assign(fresh(), 0, 12, 13);
  const style = painterStyle(painterDefaults(null, 'blocks'), draft);
  style.profiles.incomplete.shader = 'wire';
  const strokes = [];
  const context = {
    resetTransform() {}, clearRect() {}, setTransform() {}, beginPath() {},
    moveTo() {}, lineTo() {}, closePath() {}, stroke() { strokes.push(this.globalAlpha); },
  };
  const canvas = { getContext: () => context };
  function picked(mask) {
    const { slots } = painterScene(draft, mask);
    const hits = paintFrame(canvas, camera(90, 0), [slots[12], slots[13]], [], {
      style, rect: { width: 300, height: 300 }, tray: true,
    });
    assert(hits.every(({ t }) => !t.ghost));
    return hitAt(hits, 150, 150)?.t.source;
  }
  assert.equal(picked(0), 13);
  assert.equal(picked(1 << 2), 12);
  assert(!strokes.some((alpha) => alpha < 1));
  strokes.length = 0;
  assert.equal(picked(1 << 4), undefined);
  assert.deepEqual(strokes, []);
  assert.equal(picked((1 << 1) | (1 << 2)), 13);
});

test('touch taps paint once, while orbiting and pinching do not paint', () => {
  const canvas = {
    setPointerCapture() {},
    getBoundingClientRect: () => ({ left: 0, top: 54, width: 390, height: 790 }),
  };
  const actions = [];
  pointerControls(canvas, {
    pickAt: (x, y) => ({ hit: { x, y } }),
    onTap: (hit, ev) => actions.push(['paint', hit.x, hit.y, ev.button]),
    onDrag: (dx, dy) => actions.push(['orbit', dx, dy]),
    onZoom: (scale) => actions.push(['zoom', scale]),
  });
  const touch = (event, pointerId, clientX) =>
    canvas['onpointer' + event]({ pointerType: 'touch', pointerId, clientX, clientY: 254, button: 0 });
  touch('down', 1, 100);
  touch('up', 1, 100);
  touch('down', 2, 100);
  touch('move', 2, 135);
  touch('up', 2, 135);
  touch('down', 3, 100);
  touch('down', 4, 200);
  touch('move', 4, 250);
  touch('up', 4, 250);
  touch('up', 3, 100);
  assert.deepEqual(actions, [['paint', 100, 200, 0], ['orbit', 35, 0], ['zoom', 1.5]]);
});

test('all 216 sticker copies and the +W inset resolve to the original slot in a rotated frame', () => {
  const draft = { ...fresh(), rotation: 73, board: 9 };
  const style = painterStyle(painterDefaults(), draft);
  const cam = cameras(style);
  const slot = puzzle.rotations[draft.rotation].indexOf(puzzle.id([1, 1, 1, 1]));
  const painted = paintSlot(draft, slot, 17);
  const scene = painterScene(painted, 1 << 4);
  const { items, tray } = stickerScene(scene, 1, cam, style);
  const copies = [...items, ...tray];
  assert.equal(copies.length, 216);
  assert.equal(tray.length, 27);
  for (const t of scene.slots) {
    const matching = copies.filter((item) => item.source === t.source);
    assert.equal(matching.length, t.count);
    assert(matching.every((item) => item.j === t.j && item.ghost === (t.count !== 4)));
    assert(matching.every((item) => t.source === slot ? item.owner === 17 : item.blank));
  }
  const outer = tray.find((t) => t.owner === 17);
  assert.equal(outer.source, slot);
  const erased = paintSlot(painted, outer.source, null);
  assert.deepEqual(erased, draft);
});

test('painter material follows 4D connectivity across edits, class masks and sticker copies', () => {
  const prefs = painterDefaults();
  prefs.completed.modelShape = 'gameboy';
  prefs.completed.colorBy = 'shape';
  prefs.incomplete.intact = 57;
  prefs.empty.modelShape = 'blocks';
  const square = [[0,0,0,1],[1,0,0,1],[1,1,0,1],[0,1,0,1]].map(puzzle.id);
  const draft = assign(fresh(), 0, ...square);
  const partial = paintSlot(draft, square[3], null);
  const loose = paintSlot(partial, puzzle.id([-1,-1,-1,-1]), 0);
  const style = painterStyle(prefs, draft);
  const { completed, incomplete, empty } = style.profiles;
  assert.equal(completed.modelShape, 'gameboy');
  assert.equal(incomplete.modelShape, 'angular');
  assert.equal(incomplete.loose, 57);
  assert.equal(empty.modelShape, 'blocks');
  assert.equal(colorFor(empty, 0, null), '#ffffff');
  assert.equal(colorFor(incomplete, 0, null), draft.pieceColors[0]);
  assert.equal(painterScene(partial).slots[square[3]].layer, 'empty');
  assert.equal(painterScene(partial).slots[square[0]].layer, 'incomplete');
  assert.equal(painterScene(loose).slots[square[0]].layer, 'incomplete');
  const scene = painterScene(draft, 1 << 1);
  assert(square.every((j) => scene.slots[j].layer === 'completed'));
  assert.equal(colorFor(completed, 0, scene.kinds[0]), '#ffd35c');
  const { items, tray } = stickerScene(scene, 1, cameras(style), style);
  assert([...items, ...tray].every((t) => t.layer === scene.slots[t.j].layer && t.ghost === (t.count !== 1)));
  assert.deepEqual(draft.pieceColors, fresh().pieceColors);
});

test('saved painter settings validate independently and restore the old shared model', () => {
  const previous = painterDefaults(undefined, 'solids');
  for (const key of painterKeys) assert.equal(previous[key].modelShape, 'solids');
  previous.empty.color = '#111abc';
  previous.completed.solids[2] = 'sphere';
  previous.incomplete.modelShape = 'blocks';
  previous.incomplete.outlineWhole = true;
  previous.spread = 5;
  previous.keyboard = 'rkt';
  assert.equal(previous.unrestrictedTurns, false);
  assert.equal(previous.foldMs, 1500);
  previous.foldMs = 700;
  previous.unrestrictedTurns = true;
  previous.hoverRings = false;
  previous.snapAngle = 34;
  assert.deepEqual(painterDefaults(roundTrip(previous)), previous);
  assert.equal(painterDefaults({ empty: { color: 'bad' } }).empty.color, '#ffffff');
  assert.equal(painterDefaults({ incomplete: { intact: 101 } }).incomplete.intact, 100);
  assert.equal(painterDefaults({ completed: { modelShape: 'bad' } }).completed.modelShape, 'angular');
  const ids = ['general', ...painterKeys].flatMap((key) => painterSections(key)
    .flatMap(([, rows]) => rows.map(([n]) => (offset[key] || 0) + n)));
  assert.equal(new Set(ids).size, ids.length);
});

test('physical drags, fin preparations and regrips move all 80 slots of a sparse painting', () => {
  const draft = { ...assign(fresh(), 5, 12, 13, 79), rotation: 73 };
  const source = painterScene(draft, 1 << 4);
  for (const name of ['Right-ZY', 'Inner-XZ', 'Inner-YX', 'Up-180', 'Front-180', 'Transfer', 'Gyro-Up', 'SlideRight']) {
    const action = { physical: name, direction: -1 };
    const next = painterMove(draft, action);
    const view = { state: draft, motion: painterMotion, blend: 0 };
    const preview = dragMotion(view, source, { action: name, direction: -1 });
    const frame = preview(1);
    assert.equal(frame.length, 80);
    assert.equal(frame.filter((t) => !t.blank).length, 3);
    assert.equal(frame.filter((t) => !t.ghost).length, 16);
    for (const [i, t] of frame.entries()) {
      const dest = physical.maps[name][source.items[i].j];
      const target = physicalPoint(puzzle.boards[next.board], dest);
      assert(t.pos.every((v, k) => Math.abs(v - target[k]) < 1e-7), name + ' slot ' + t.j);
      if (!t.blank) assert.equal(puzzle.rotations[next.rotation][next.groups[t.owner][t.unit]], dest);
    }
    assert.deepEqual(readDraft(next), next);
  }
  assert.equal(painterMove(draft, 'SlideLeft'), null);
  assert.deepEqual(draft.groups[5], [12, 13, 79]);
});

test('painted IDs and repeated colors follow keyboard grips, layers and projected turns after a regrip', () => {
  const first = assign(fresh(), 0, 79, 40, 17, 64);
  const pair = assign(recolor(first, 1, first.pieceColors[0]), 1, 13, 14);
  const draft = painterMove(pair, 'Gyro-Right');
  const source = painterScene(draft);
  const grip = { cell: 'Right' };
  const physicalKey = keyboardMove(draft, 'physical', grip, 'KeyI');
  assert.deepEqual(physicalKey.next, painterMove(draft, { physical: 'Right-ZY', direction: 1 }));
  for (const layers of [1, 2, 3, 7]) {
    const { action, next } = keyboardMove(draft, 'hyper', { ...grip, layers }, 'KeyI');
    assert.deepEqual(painterMove(draft, action), next);
    const motion = painterMotion(draft, source, action, 1);
    assert.equal(motion.layers ?? 1, layers);
    const back = keyboardMove(next, 'hyper', { ...grip, layers }, 'KeyK').next;
    assert.deepEqual(back, draft);
    assert.equal(next.pieceColors, pair.pieceColors);
    assert.deepEqual(next.groups.map((g) => g.length), pair.groups.map((g) => g.length));
  }
  const { action, next } = keyboardMove(draft, 'rkt', {}, 'KeyI');
  assert.equal(painterMotion(draft, source, action, 1), turns[action]);
  const target = painterScene(next);
  for (const t of source.items) {
    const moved = target.slots[turns[action].map[t.j]];
    if (t.blank) assert(moved.blank);
    else assert.equal(moved.owner, t.owner);
  }
});

test('the turn cursor uses the framed canvas center, passes through masked slots and respects +W', () => {
  const state = fresh(), controls = painterDefaults(), style = painterStyle(controls, state);
  const cam = { physical: camera(0, 0), hyper: camera(0, 0) };
  const rect = { width: 900, height: 600 }, frame = { top: 25, height: 330 };
  const view = { state, controls, cam, frame, style, scene: painterScene(state) };
  const scale = 60;
  function hits(tiles, yCenter) {
    return tiles.filter((t) => !t.ghost).map((t) => {
      const [x, y, z] = t.pos;
      return { t: { ...t, screen: [450 + x * scale, yCenter - y * scale, z], screenScale: scale } };
    });
  }
  const surfaces = () => turnSurfaces(view, 'physical', hits(view.scene.items, 190), rect);
  const target = pickTurn(view, surfaces(), 600, 190);
  assert.equal(cells[target.cell], 'Right');
  assert.deepEqual(target.local, [0, 0, 1.5]);
  const grip = { ...target, frame: turnFrame(view, target.cell, 'physical', target.face), controls };
  assert(dragTurn(grip, 0, 100).ready);
  view.scene = painterScene(state, 1 << 1);
  assert.equal(pickTurn(view, surfaces(), 660, 130), null);
  assert.equal(pickTurn(view, surfaces(), 600, 190).cell, target.cell);
  const { tray } = stickerScene(view.scene, 1, cam, style);
  const outer = turnSurfaces(view, 'tray', hits(tray, 300), rect);
  assert.equal(cells[pickTurn(view, outer, 450, 300).cell], 'Outer');
  assert.equal(pickTurn(view, outer, 450, 190), null);
});

test('sparse files stay separate, complete files carry repeated colors through Explorer and turns', () => {
  const d = assign(fresh(), 3, 20, 21);
  const sparse = roundTrip(paintingFile(d, 3, 0));
  assert.equal(sparse.format, draftFormat);
  assert.deepEqual(readDraft(sparse), d);
  assert.throws(() => legacy(sparse));
  assert.throws(() => readDraft({ ...sparse, rotation: -1 }));
  assert.throws(() => readDraft({ ...sparse, pieceColors: Array(20).fill('bad') }));
  const dup = roundTrip(sparse);
  dup.groups[2].push(20);
  assert.throws(() => readDraft(dup), /multiple pieces/);
  const full = { ...shapeExample(), pieceColors: Array(20).fill('#ccaa55') };
  const file = roundTrip(paintingFile(full, 3, 1));
  assert.equal(file.format, 'fold-1');
  const { pos, selected, blend } = legacy(file);
  assert.equal(selected, 3);
  assert.equal(blend, 1);
  assert.deepEqual(pos.groups, full.groups);
  assert.equal(painterScene(pos, 0).kinds.filter(Boolean).length, 20);
  assert.deepEqual(apply(pos, 4).pieceColors, full.pieceColors);
  assert.deepEqual(paintedStyle(base, pos).colors, full.pieceColors);
  assert.notDeepEqual(base.colors, full.pieceColors);
  assert.equal(paintedStyle(base, shapeExample()), base);
});
