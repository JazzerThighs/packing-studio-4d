import { capacity } from './lattice.mjs';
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

function select(candidates, method, draw, sizeOfBoard) {
  if (method === 'position') {
    const i = draw(sizeOfBoard);
    return candidates.findIndex((g) => g.positions.includes(i));
  }
  if (method === 'weighted') {
    let cell = draw(candidates.reduce((n, g) => n + g.positions.length, 0));
    return candidates.findIndex((g) => (cell -= g.positions.length) < 0);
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
  if (state.rules.classic) return classicRelease(state, cleared, events);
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
    const index = all ? 0 : select(candidates, releaseMethod, draw, capacity(state.rules));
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

// Classic perks are independent. Each pass removes its selections from
// the working Stack before the next pass can claim a position.
function classicRelease(state, cleared, events) {
  const { rules } = state;
  const piece = !cleared && rules.classicRelease === 'piece' && state.releasedAt !== state.pieces;
  const fragmentTurns = rules.fragments ? state.fragmentTurns + cleared : 0;
  if (!cleared && !piece && !fragmentTurns) return state;
  const draw = random(state.rng);
  let next = { ...state, fragmentTurns, releasedAt: piece ? state.pieces : state.releasedAt };
  const groups = () => eligibleGroups({ ...next, rules: { ...rules, releaseSizes: [1, 2, 3, 4] } });
  function take(candidates, attempts, source, all = false, method = rules.classicSelection) {
    const chosen = [];
    let spent = 0;
    while (candidates.length && (all || spent < attempts)) {
      const index = all ? 0 : select(candidates, method, draw, capacity(rules));
      spent++;
      if (index < 0) continue;
      const group = candidates.splice(index, 1)[0];
      chosen.push({ ...group, source, groupId: next.nextGroup++ });
    }
    if (!spent) return;
    events.push({ type: 'release', attempts: spent, groups: chosen });
    next.stack = removePositions(next.stack, new Set(units(chosen)));
    next.released = [...next.released, ...chosen];
  }
  if (cleared && rules.wholeRebuild !== 'off')
    take(groups().filter((g) => g.positions.length === 4), cleared, 'whole', rules.wholeRebuild === 'all');
  if (piece || (cleared && rules.classicRelease === 'clear'))
    take(groups(), piece ? 1 : cleared, 'group');
  if (fragmentTurns) {
    const broken = new Set(next.stack.filter((p) => p.positions.length < 4).map((p) => p.id));
    take(groups().filter((g) => broken.has(g.id)), 0, 'fragment', true);
  }
  if (cleared && rules.randomSingle) {
    const moving = new Set(units(next.released));
    const singles = next.stack.flatMap((g) => g.positions.flatMap((i) =>
      moving.has(i) ? [] : [{ ...g, positions: [i], shapeAtRelease: '' }]));
    take(singles, cleared, 'single', false, 'group');
  }
  next.rng = draw.snapshot();
  return next;
}
