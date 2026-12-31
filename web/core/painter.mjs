import { puzzle } from './geometry.mjs';
import { turns } from './moves.mjs';
import { turnLayers } from './keyboard.mjs';
import { preparedTurn } from './physical-controls.mjs';

export const draftFormat = 'packing-studio-4d/paint-1';
export const paintKey = 'packing-studio-4d.paint.v1';
const validId = (i) => Number.isInteger(i) && i >= 0 && i < 20;
const validSlot = (j) => Number.isInteger(j) && j >= 0 && j < puzzle.pts.length;
export const validColor = (color) => typeof color === 'string' && /^#[\da-f]{6}$/i.test(color);
export function readPieceColors(colors) {
  if (!Array.isArray(colors) || colors.length !== 20 || !colors.every(validColor))
    throw Error('Expected a six-digit hex color for each of the 20 piece IDs.');
  return colors.slice();
}

export function blankDraft(colors) {
  return {
    groups: Array.from({ length: 20 }, () => []),
    pieceColors: readPieceColors(colors),
    board: 0,
    rotation: 0,
  };
}

// A draft can have holes, but ownership must be unique even across IDs
// with identical colors. Keep A-D order and the original coordinate frame.
export function readDraft({ groups, pieceColors, board, rotation }) {
  if (!Array.isArray(groups) || groups.length !== 20 ||
      groups.some((g) => !Array.isArray(g) || g.length > 4 || !g.every(validSlot)))
    throw Error('Expected 20 piece IDs with up to four positions each.');
  const slots = groups.flat();
  if (new Set(slots).size !== slots.length) throw Error('A hypercubie belongs to multiple pieces.');
  if (!Number.isInteger(board) || !puzzle.boards[board] ||
      !Number.isInteger(rotation) || !puzzle.rotations[rotation])
    throw Error('Unknown physical layout or rotation.');
  return { board, rotation, groups: groups.map((g) => g.slice()), pieceColors: readPieceColors(pieceColors) };
}

export function paintSlot(draft, slot, owner) {
  if (!validSlot(slot) || (owner !== null && !validId(owner))) throw Error('Unknown hypercubie or piece.');
  const from = draft.groups.findIndex((g) => g.includes(slot));
  if (from === (owner ?? -1)) return draft;
  // Check before removing paint so a rejected fifth unit never steals a cubie.
  if (owner !== null && draft.groups[owner].length === 4)
    throw Error('This piece already has four cubies. Choose another ID or erase a cubie.');
  const groups = draft.groups.slice();
  if (from >= 0) groups[from] = groups[from].filter((i) => i !== slot);
  if (owner !== null) groups[owner] = [...groups[owner], slot];
  return { ...draft, groups };
}

// Count assigned slots, including disconnected ones. A full ID cannot
// accept more paint even if its four fragments do not yet form a piece.
export function nextPaintId({ groups }, selected) {
  if (groups[selected].length < 4) return selected;
  for (let step = 1; step < groups.length; step++) {
    const id = (selected + step) % groups.length;
    if (groups[id].length < 4) return id;
  }
  return selected;
}

export function recolor(draft, owner, value) {
  if (!validId(owner) || !validColor(value)) throw Error('Invalid piece color.');
  if (draft.pieceColors[owner] === value) return draft;
  const pieceColors = draft.pieceColors.slice();
  pieceColors[owner] = value;
  return { ...draft, pieceColors };
}

// Mouse turns and keyboard commands use the displayed frame, including
// after a regrip. Only the occupied slots belong in a saved draft.
export function painterMove(draft, action) {
  if (typeof action === 'number') return turnLayers(draft, turns[action], 1);
  if (action.layers) return turnLayers(draft, action, action.layers);
  return preparedTurn(draft, action.physical ?? action);
}

export function paintingFile(draft, selected, projection) {
  const complete = draft.groups.every((g) => g.length === 4);
  return {
    format: complete ? 'fold-1' : draftFormat,
    name: 'Painted packing', ...draft, selected, projection,
  };
}

// Class keys may overlap, even when the same digit is held on both keypads.
// Screen buttons pin a filter, momentary keys override it until released.
export function classFilter() {
  const held = new Map();
  let pinned = 0;
  return {
    get mask() {
      if (!held.size) return pinned;
      let mask = 0;
      for (const bit of held.values()) mask |= bit;
      return mask;
    },
    press(code) {
      const match = /^(?:Digit|Numpad)?([1-4])$/.exec(code);
      if (!match) return false;
      held.set(code, 1 << Number(match[1]));
      return true;
    },
    release(code) { held.delete(code); },
    pin(count) { pinned = count ? pinned ^ (1 << count) : 0; },
    clear() { held.clear(); },
  };
}
