import { puzzle, physical, manifest } from './geometry.mjs';
import { cells, turns, turnFromDisplay, apply } from './moves.mjs';

// The two simulators share these physical QWERTY positions. A pair names
// the two local axes of an oriented quarter turn, in source → destination order.
export const gripKeys = {
  KeyW: 'Left',
  KeyE: 'Up',
  KeyR: 'Back',
  KeyS: 'Front',
  KeyD: 'Inner',
  KeyF: 'Right',
  KeyC: 'Down',
  KeyV: 'Outer',
};
export const twistKeys = { KeyI: 'ZY', KeyK: 'YZ', KeyJ: 'XZ', KeyL: 'ZX', KeyO: 'YX', KeyU: 'XY' };
const layerKeys = { Digit1: 1, Digit2: 2, Digit3: 4, ShiftLeft: 3, ShiftRight: 3, AltLeft: 2, AltRight: 2 };
const reversed = { KeyI: 'KeyK', KeyK: 'KeyI', KeyO: 'KeyU', KeyU: 'KeyO', KeyM: 'Period', Period: 'KeyM' };
const slideKeys = { KeyM: 'SlideLeft', Comma: 'Flip', Period: 'SlideRight' };

// Hyperspeedcube 1.0.12 RKT preset. Entries give the grip, twist and optional
// layer mask. Bits 1, 2 and 4 count from the gripped side of a 3x3x3x3.
const rkt = {
  KeyE: ['Left', 'KeyI'],
  KeyD: ['Left', 'KeyK'],
  KeyI: ['Right', 'KeyI'],
  KeyK: ['Right', 'KeyK'],
  KeyR: ['Left', 'KeyI', 2],
  KeyV: ['Left', 'KeyK', 2],
  KeyU: ['Right', 'KeyI', 2],
  KeyM: ['Right', 'KeyK', 2],
  KeyF: ['Up', 'KeyL'],
  KeyJ: ['Up', 'KeyJ'],
  KeyS: ['Down', 'KeyL'],
  KeyL: ['Down', 'KeyJ'],
  KeyG: ['Front', 'KeyU'],
  KeyH: ['Front', 'KeyO'],
  KeyW: ['Back', 'KeyU'],
  KeyO: ['Back', 'KeyO'],
  KeyZ: ['Front', 'KeyU', 2],
  Slash: ['Front', 'KeyO', 2],
  KeyX: ['Down', 'KeyL', 2],
  Period: ['Down', 'KeyJ', 2],
  KeyT: ['Inner', 'KeyI', 7],
  KeyY: ['Inner', 'KeyI', 7],
  KeyB: ['Inner', 'KeyK', 7],
  KeyN: ['Inner', 'KeyK', 7],
  KeyA: ['Inner', 'KeyL', 7],
  Semicolon: ['Inner', 'KeyJ', 7],
  KeyQ: ['Inner', 'KeyU', 7],
  KeyP: ['Inner', 'KeyO', 7],
};

export function layoutFor(setting, w) {
  if (setting !== 'auto') return setting;
  if (w.view === 'grid') return 'hyper';
  if (w.view === 'fold') return 'physical';
  return w.blend >= 0.5 ? 'hyper' : 'physical';
}
export function isGripKey(layout, code) {
  if (layout === 'off') return false;
  if (layout === 'rkt') return code === 'Space' || (code in layerKeys && !code.startsWith('Alt'));
  return code in gripKeys || (layout === 'hyper' && (code === 'KeyX' || code in layerKeys));
}
export function heldGrip(layout, held, flipped = false) {
  let layers = 0;
  const axes = new Set();
  for (const code of held) {
    if (code in layerKeys) layers |= layerKeys[code];
    else if (code === 'KeyX' || code === 'Space') {
      axes.add('Inner');
      layers |= code === 'KeyX' ? 7 : 1;
    } else if (code in gripKeys) axes.add(gripKeys[code]);
  }
  let cell = [...axes].at(-1);
  if (layout === 'physical') {
    // 3to4++ scans held cells in enum order, with the last match winning.
    cell = ['Back', 'Front', 'Down', 'Up', 'Left', 'Right', 'Outer', 'Inner'].find((c) => axes.has(c));
    if (flipped && ['Left', 'Right', 'Front', 'Back'].includes(cell)) cell = cells[cells.indexOf(cell) ^ 1];
  }
  return { cell, layers, ambiguous: layout !== 'physical' && axes.size > 1 };
}

// Hyperspeedcube uses local XYZ on every cell. On an X, Y or Z cell its
// normal axis is replaced with signed W, exactly as for projected stickers.
export function localTurn(cell, code) {
  const index = cells.indexOf(cell);
  const normal = index >> 1;
  let [i, j] = [...twistKeys[code]].map((c) => 'XYZ'.indexOf(c));
  if (i === normal || j === normal) {
    if (i === normal) i = 3;
    else j = 3;
    if (!(index & 1)) [i, j] = [j, i];
  }
  const angle = i < j ? Math.PI / 2 : -Math.PI / 2;
  return turns.find(
    (t) => t.cell === index && t.i === Math.min(i, j) && t.j === Math.max(i, j) && t.angle === angle,
  );
}

export function turnLayers(state, turn, layers) {
  // A middle turn is a whole-frame change with the omitted outside layers
  // turned back. This preserves the solver's fixed centers and piece IDs.
  const middle = !!(layers & 2);
  let next = state;
  if (middle) {
    const { i, j } = turn;
    const dir = Math.sign(turn.angle);
    const rotation = puzzle.rotations[state.rotation].map((k) => {
      const p = puzzle.pts[k],
        q = p.slice();
      q[i] = -dir * p[j];
      q[j] = dir * p[i];
      return puzzle.id(q);
    });
    next = { ...state, rotation: puzzle.rotations.findIndex((r) => r.every((v, k) => v === rotation[k])) };
  }
  for (const side of [1, 4]) {
    if (!!(layers & side) === middle) continue;
    const t = turns.find(
      (t) =>
        t.axis === turn.axis &&
        t.side === (side === 1 ? turn.side : -turn.side) &&
        t.i === turn.i &&
        t.j === turn.j &&
        t.angle === (middle ? -turn.angle : turn.angle),
    );
    next = apply(next, turnFromDisplay(next, t.id));
  }
  return next;
}

// The physical controller lines the fins up before U/D and F/B operations.
// Each preparatory motion changes the scaffold only. Commit them together
// with the requested turn so a single Undo restores the complete position.
function physicalTurn(state, cell, code, flipped) {
  if (flipped) code = reversed[code] ?? code;
  const dir = twistKeys[code];
  let action = slideKeys[code];
  if (code === 'Space') action = cell ? 'Gyro-' + cell : 'Transfer';
  if (dir) {
    const half =
      (['Up', 'Down'].includes(cell) && dir.includes('Z') && dir.includes('X')) ||
      (['Front', 'Back'].includes(cell) && dir.includes('X') && dir.includes('Y'));
    action = (cell ?? 'Roll') + '-' + (half ? '180' : dir);
  }
  if (!action) return;
  let { board } = state;
  if (!(action in physical.states[board]))
    return {
      error:
        cell && dir
          ? 'That turn is unavailable on the physical puzzle. Switch to 4D projection for all six directions.'
          : 'This move is unavailable in the current layout.',
    };
  if ((dir || code === 'Space') && ['Up', 'Down', 'Front', 'Back'].includes(cell)) {
    const { outer, middle, direction } = manifest.raw_configurations[board];
    if ((direction === 'UP') !== (cell === 'Up' || cell === 'Down')) board = physical.states[board].Flip;
    if (code === 'Space') {
      if (middle === -outer) board = physical.states[board].Transfer;
      else if (middle !== outer) board = physical.states[board][middle < outer ? 'SlideRight' : 'SlideLeft'];
    }
  }
  return { next: apply({ ...state, board }, action), name: action, action, cell };
}

export function keyboardMove(state, layout, grip, code, flipped = false) {
  let { cell, layers } = grip;
  if (layout === 'physical') return physicalTurn(state, cell, code, flipped);
  if (layout === 'off') return;
  if (layout === 'rkt') {
    if (cell && twistKeys[code]) layers ||= 1;
    else {
      if (!(code in rkt)) return;
      const [face, key, mask = 1] = rkt[code];
      cell = face;
      code = key;
      layers ||= mask;
    }
  }
  if (!(code in twistKeys) && code !== 'Space') return;
  if (!cell || grip.ambiguous)
    return { error: 'Hold one cell key (W E R, S D F, C V) while pressing a twist key.' };
  if (code === 'Space') {
    if (cell === 'Inner' || cell === 'Outer')
      return { error: 'Recenter a side cell with W, E, R, S, F or C and Space.' };
    const action = 'Gyro-' + cell;
    return { next: apply(state, action), name: action, action, cell };
  }
  const turn = localTurn(cell, code);
  layers ||= 1;
  const suffix = layers === 1 ? '' : ' [' + [1, 2, 3].filter((n) => layers & (1 << (n - 1))).join(',') + ']';
  const action = layers === 1 ? turn.id : { ...turn, layers };
  return { next: turnLayers(state, turn, layers), name: turn.name + suffix, action, cell };
}
