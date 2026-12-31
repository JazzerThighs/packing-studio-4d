import { puzzle } from './geometry.mjs';
import { physicalTwist, preparedTurn } from './physical-controls.mjs';
import { cells, turns, turnFromDisplay, apply, localPlane } from './moves.mjs';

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
const reversed = { KeyI: 'KeyK', KeyK: 'KeyI', KeyO: 'KeyU', KeyU: 'KeyO' };

// Sliding follows the screen projection of the long axis. Looking from
// behind and rolling the camera upside down can reverse it independently.
export function finSlide(left, cam, flipped = false) {
  const reverse = cam ? cam[0][0] < -1e-8 : flipped;
  return left !== reverse ? 'SlideLeft' : 'SlideRight';
}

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
export function supportsLayers(layout, unrestricted = false) {
  return layout === 'hyper' || layout === 'rkt' || (layout === 'physical' && unrestricted);
}
export function isGripKey(layout, code, unrestricted = false) {
  if (layout === 'off') return false;
  if (layout === 'rkt') return code === 'Space' || (code in layerKeys && !code.startsWith('Alt'));
  return code in gripKeys || (supportsLayers(layout, unrestricted) && (code === 'KeyX' || code in layerKeys));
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

export function localTurn(cell, code) {
  return localPlane(cell, twistKeys[code]);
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
function physicalTurn(state, cell, code, unrestricted, layers, action) {
  const dir = twistKeys[code];
  if (code === 'Comma') action = 'Flip';
  if (code === 'Space') action = cell ? 'Gyro-' + cell : 'Transfer';
  if (dir && cell) {
    if (unrestricted && layers) return layerTurn(state, cell, localTurn(cell, code), layers);
    action = physicalTwist(cell, dir, unrestricted);
    if (action == null) return { error: 'Enable “Allow all 4D turns in Physical” in Settings for this turn.' };
    if (typeof action === 'number') return layerTurn(state, cell, turns[action], 1);
  }
  if (dir && !cell) action = 'Roll-' + dir;
  if (!action) return;
  const next = preparedTurn(state, action);
  if (!next) return { error: 'This move is unavailable in the current layout.' };
  return { next, name: action, action, cell };
}

export function keyboardMove(state, layout, grip, code, flipped = false, unrestricted = false, cam) {
  let { cell, layers } = grip;
  if (layout === 'physical') {
    if (flipped) code = reversed[code] ?? code;
    const slide = code === 'KeyM' || code === 'Period' ? finSlide(code === 'KeyM', cam, flipped) : undefined;
    return physicalTurn(state, cell, code, unrestricted, layers, slide);
  }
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
  return layerTurn(state, cell, localTurn(cell, code), layers || 1);
}

function layerTurn(state, cell, turn, layers) {
  const suffix = layers === 1 ? '' : ' [' + [1, 2, 3].filter((n) => layers & (1 << (n - 1))).join(',') + ']';
  const action = layers === 1 ? turn.id : { ...turn, layers };
  return { next: turnLayers(state, turn, layers), name: turn.name + suffix, action, cell };
}
