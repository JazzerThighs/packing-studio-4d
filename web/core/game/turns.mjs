import { puzzle, physical } from '../geometry.mjs';
import { cells, turns, turnFromDisplay, inFrame } from '../moves.mjs';
import { core, points, mapped } from './lattice.mjs';
import { banded } from './rules.mjs';
import { turnLayers } from '../keyboard.mjs';
import { preparedTurn } from '../physical-controls.mjs';

// IDs 0..47 are Studio's outer turns, 48..71 the four distinct middle
// slices, 72..119 the wide turns. Adjacent even/odd IDs are inverses.
const identity = puzzle.pts.map((_, i) => i);
const moves = [];
const ids = new Map();
const layerKey = (t, layers) => [layers, t.axis, layers === 2 ? 0 : t.side, t.i, t.j, t.angle].join('/');

for (const layers of [1, 2, 3]) {
  for (const t of turns) {
    if (layers === 2 && t.side > 0) continue;
    // Studio implements a middle layer as a regrip and compensating turns.
    // Bake the resulting frame into this permutation, leaving Stack fixed.
    const next = turnLayers({ groups: [identity], rotation: 0 }, t, layers);
    const map = next.groups[0].map((i) => puzzle.rotations[next.rotation][i]);
    const id = moves.length;
    const name = layers === 1 ? t.name : layers === 2 ? '0' + t.name.slice(1) : 'wide ' + t.name;
    ids.set(layerKey(t, layers), id);
    moves.push(Object.freeze({
      id, name, layers, outerId: t.id, axis: t.axis, side: layers === 2 ? 0 : t.side,
      i: t.i, j: t.j, angle: t.angle, map: Object.freeze(map),
    }));
  }
}
export const gameTurns = Object.freeze(moves);

function turnAt(list, id) {
  if (!Number.isInteger(id) || !list[id]) throw RangeError('Invalid turn ID');
  return list[id];
}

// Layer bits count from the gripped side. Either grip gives the same
// middle permutation. Far and far-wide use the opposite outer layer.
export function gameLayerId(outerId, layers = 1) {
  let t = turnAt(turns, outerId);
  if (layers === 4 || layers === 6) {
    t = { ...t, side: -t.side };
    layers -= 3;
  }
  const id = ids.get(layerKey(t, layers));
  if (!Number.isInteger(layers) || id === undefined) throw RangeError('Invalid game layer selection');
  return id;
}

export function gameTurnFromDisplay(pose, id) {
  const t = turnAt(gameTurns, id);
  return gameLayerId(turnFromDisplay(pose, t.outerId), t.layers);
}

export function gameTurnInFrame(id, rotation) {
  const t = turnAt(gameTurns, id);
  return gameLayerId(inFrame(t.outerId, rotation), t.layers);
}

// A game field owns active indices and released records with ordered
// positions. Preserve unit order, placement identities and all fixed data.
function movingGroups(field) {
  return [field.active, ...field.released.map((g) => g.positions.filter((i) => i !== core))];
}

function withGroups(field, groups) {
  return {
    ...field,
    active: groups[0],
    released: field.released.map((g, i) => {
      const positions = groups[i + 1].slice();
      if (g.positions.includes(core)) positions.splice(g.positions.indexOf(core), 0, core);
      return { ...g, positions };
    }),
  };
}

// Replay and search use original-frame IDs. A wide turn produces one result.
export function applyGameTurn(field, id) {
  return withGroups(field, puzzle.remap(movingGroups(field), turnAt(gameTurns, id).map));
}

// Count membership in the actual turned layer, including stationary
// points on its axis. A regrip always carries both fields together.
export function splitsBand(field, action) {
  if (!field.rules?.classic || !field.released.length) return false;
  const name = typeof action === 'string' ? action : action?.physical;
  let axis, side, layers;
  if (name) {
    if (physical.grips.includes(name)) return false;
    const cell = cells.indexOf(name.split('-')[0]);
    if (cell < 0) return false;
    axis = cell >> 1;
    side = cell % 2 ? 1 : -1;
    layers = 1;
  } else {
    const t = typeof action === 'number' ? turnAt(gameTurns, action) : turnAt(turns, action.id);
    axis = t.axis;
    side = t.side || 1;
    layers = action.layers ?? t.layers ?? 1;
  }
  const frame = puzzle.rotations[field.rotation];
  const selected = (i) => !!(layers & (1 << (1 - side * points[mapped(frame, i)][axis])));
  return field.released.some((g) => banded(field.rules, g) &&
    g.positions.some(selected) && !g.positions.every(selected));
}

// Input uses displayed IDs, Studio keyboard layer actions or a physical
// command from the keyboard or pointer. Shared regrips skip matching and gravity.
export function gameInput(field, action) {
  if (splitsBand(field, action)) return null;
  const { board, rotation } = field;
  const name = typeof action === 'string' ? action : action?.physical;
  if (typeof name === 'string') {
    const next = preparedTurn({ board, rotation, groups: movingGroups(field) }, name);
    if (!next) return null;
    const posed = { ...field, board: next.board, rotation: next.rotation };
    if (physical.grips.includes(name)) return { field: posed, isTurn: false };
    return { field: withGroups(posed, next.groups), isTurn: true };
  }

  let displayedId = action;
  if (typeof action === 'object' && action !== null) {
    const { id, layers } = action;
    // Both outer layers together and whole regrips are keyboard gestures
    // outside the 120 canonical single and wide quarter turns.
    if (layers === 5 || layers === 7) {
      const pose = { board, rotation, groups: movingGroups(field) };
      const next = turnLayers(pose, turnAt(turns, id), layers);
      if (layers === 7) return { field: { ...field, rotation: next.rotation }, isTurn: false };
      return { field: withGroups(field, next.groups), isTurn: true };
    }
    displayedId = gameLayerId(id, layers);
  }
  const id = gameTurnFromDisplay(field, displayedId);
  return { field: applyGameTurn(field, id), isTurn: true };
}
