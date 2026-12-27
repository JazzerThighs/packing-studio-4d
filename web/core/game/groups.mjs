import { puzzle } from '../geometry.mjs';
import { positionMask } from './catalog.mjs';

export const units = (groups) => groups.flatMap((g) => g.positions);
export const occupiedBy = (groups) => positionMask(units(groups));

// A placement can have more than one component after a cut. The layer
// or color on its own never joins units belonging to different locks.
export function components(stack) {
  const result = [];
  for (const owner of stack) {
    const left = new Set(owner.positions);
    while (left.size) {
      const first = left.values().next().value;
      const positions = [first];
      left.delete(first);
      for (const i of positions) {
        for (const j of puzzle.edges[i]) if (left.delete(j)) positions.push(j);
      }
      result.push({ ...owner, positions: positions.sort((a, b) => a - b) });
    }
  }
  return result.sort((a, b) => a.positions[0] - b.positions[0]);
}

export function removePositions(stack, removed) {
  return stack.flatMap((piece) => {
    const positions = piece.positions.filter((i) => !removed.has(i));
    if (positions.length === piece.positions.length) return [piece];
    return positions.length ? [{ ...piece, positions }] : [];
  });
}

// Rejoin fragments of the same permanent placement without duplicating
// either their cells or their score. Only released records have a group key.
export function settleGroups(stack, groups) {
  const combined = new Map(stack.map((p) => [p.id, p]));
  for (const group of groups) {
    const { id, origin, letter, kind, pieceId, positions } = group;
    const prior = combined.get(id);
    combined.set(id, prior
      ? { ...prior, positions: [...prior.positions, ...positions].sort((a, b) => a - b) }
      : { id, origin, letter, kind, pieceId, positions: positions.slice() });
  }
  return [...combined.values()];
}
