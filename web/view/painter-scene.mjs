import { puzzle } from '../core/geometry.mjs';
import { turns } from '../core/moves.mjs';
import { painterMove } from '../core/painter.mjs';
import { cellPalette } from '../ui/startup-defaults.mjs';
import { model, physicalPoint, physicalMotion, inferMotion } from './geometry.mjs';

// Keep a unique mesh owner for each blank. Sticker copies, including +W,
// inherit the source slot so no reverse lookup by color or face is needed.
export function painterScene(draft, mask) {
  const pose = model(draft);
  const slots = [];
  for (const item of pose.items) slots[item.j] = item;
  puzzle.rotations[draft.rotation].forEach((j, source) => {
    if (!slots[j]) {
      const blank = {
        j, pos: physicalPoint(pose.board, j), owner: 20 + j, styleIndex: 0,
        unit: 0, kind: null, pattern: 'loose', blank: true,
      };
      pose.items.push(blank);
      slots[j] = blank;
    }
    const tile = slots[j];
    tile.layer = tile.blank ? 'empty' : tile.kind ? 'completed' : 'incomplete';
    tile.source = source;
    tile.count = puzzle.count[j];
    tile.ghost = !!mask && !(mask & (1 << tile.count));
  });
  pose.links = pose.links.filter(([a, b]) => !slots[a].ghost && !slots[b].ghost);
  return { ...pose, slots, mask };
}

// A new draft enumerates blank slots in coordinate order, which changes
// after a twist. Move all 80 source slots together for the animation so
// each blank follows the same path as a painted cubie at that position.
export function painterMotion(state, source, action, blend, _turnGrid, cam) {
  if (blend && typeof action === 'number') return turns[action];
  if (blend && action.layers) return action;
  const next = painterMove({ ...state, groups: [source.items.map((t) => t.source)] }, action);
  if (!next) return null;
  const board = puzzle.boards[next.board], frame = puzzle.rotations[next.rotation];
  const items = next.groups[0].map((i) => ({ j: frame[i], pos: physicalPoint(board, frame[i]) }));
  const target = { board, items };
  return blend ? inferMotion(source, target) : physicalMotion(state, source, target, action, cam);
}

export function painterStyle(settings, draft) {
  const { completed, incomplete, empty, ...view } = settings;
  const material = (s) => ({
    ...s, palette: 'custom', colors: draft.pieceColors, solidMode: 'piece',
    loose: s.intact, outlineFragments: s.outlineWhole, outlineOpacityFragments: s.outlineOpacityWhole,
  });
  return {
    ...view, focus: 'solid', cells: cellPalette,
    profiles: {
      completed: material(completed),
      incomplete: material(incomplete),
      empty: material({ ...empty, colorBy: 'uniform', merge: false, solids: [empty.emptySolid] }),
    },
  };
}

// Embedded palettes follow the painted position through turns and history.
// Displaying them never overwrites the user's regular Explorer or solver palette.
export function paintedStyle(style, state) {
  if (!state?.pieceColors) return style;
  return {
    ...style, palette: 'custom', colorBy: 'piece', colors: state.pieceColors, solidMode: 'piece',
    looseStyle: style.looseStyle && { ...style.looseStyle, solidMode: 'piece' },
  };
}
