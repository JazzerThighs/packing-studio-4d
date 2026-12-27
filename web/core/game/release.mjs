import { puzzle } from '../geometry.mjs';
import { random } from '../random.mjs';
import { components, removePositions, units } from './groups.mjs';
import { fragmentShape, readings } from './rebuild.mjs';

export function eligibleGroups(state) {
  const { releaseSizes, shapeRule } = state.rules;
  const moving = new Set(units(state.released));
  return components(state.stack).flatMap((g) => {
    if (!releaseSizes.includes(g.positions.length)) return [];
    // Every-turn gravity can leave Stack on top of a released unit.
    // Releasing both there would bind them to the same slot forever.
    if (g.positions.some((i) => moving.has(i))) return [];
    if (g.positions.length < 4) return [{ ...g, shapeAtRelease: fragmentShape(g.positions) }];
    const options = readings(g.positions, shapeRule);
    const row = options.find((r) => r.pieceId === g.pieceId) ?? options[0];
    if (!row) return [];
    return [{ ...g, letter: row.letter, pieceId: row.pieceId, kind: row.kind, shapeAtRelease: row.letter }];
  });
}

function select(candidates, method, draw) {
  if (method === 'position') {
    const i = draw(puzzle.pts.length);
    return candidates.findIndex((g) => g.positions.includes(i));
  }
  if (method === 'group') return draw(candidates.length);
  const sizes = candidates.map((g) => g.positions.length);
  const size = method === 'largest' ? Math.max(...sizes) : Math.min(...sizes);
  const tied = sizes.flatMap((n, i) => n === size ? [i] : []);
  return tied[draw(tied.length)];
}

// Per-clear credits are spent only after the entire cascade. The per-piece
// latch also records misses, so a Hold or a re-deal cannot repeat a draw.
export function releaseGroups(state, cleared, events = []) {
  const { release, releaseTiming, releaseMethod } = state.rules;
  const piece = releaseTiming === 'piece', all = releaseTiming === 'all';
  if (!release || (piece ? cleared !== 0 || state.releasedAt === state.pieces : !cleared)) return state;
  const candidates = eligibleGroups(state);
  const draw = random(state.rng);
  const selected = [];
  let nextGroup = state.nextGroup;
  const attempts = piece ? 1 : all ? candidates.length : cleared;
  let spent = 0;
  while (spent < attempts && candidates.length) {
    const index = all ? 0 : select(candidates, releaseMethod, draw);
    spent++;
    if (index < 0) continue;
    const group = candidates.splice(index, 1)[0];
    selected.push({ ...group, groupId: nextGroup++ });
  }
  if (spent) events.push({ type: 'release', attempts: spent, groups: selected });
  return {
    ...state, rng: draw.snapshot(), nextGroup, releasedAt: piece ? state.pieces : state.releasedAt,
    stack: selected.length ? removePositions(state.stack, new Set(units(selected))) : state.stack,
    released: selected.length ? [...state.released, ...selected] : state.released,
  };
}
