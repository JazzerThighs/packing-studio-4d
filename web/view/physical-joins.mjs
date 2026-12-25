import { puzzle } from '../core/geometry.mjs';
import { distance2 } from '../core/shapes.mjs';

// All 15 partitions of four units, starting with a single rigid piece.
function partitions(ids = [0], count = 1) {
  if (ids.length === 4) return [{ ids, count }];
  const result = [];
  for (let i = 0; i <= count; i++) result.push(...partitions([...ids, i], Math.max(count, i + 1)));
  return result;
}
const choices = partitions();

// Adjacent units can form a corner that the physical fold straightens.
// Even checking all three-unit bends can turn a Screw into an S. Compare
// all six distances and retain as many undistorted contacts as possible.
export function physicalFragments(group, board, points) {
  const order = [0, 1, 2, 3].sort((i, j) => group[i] - group[j]);
  const pairs = [];
  for (let i = 0; i < 4; i++)
    for (let j = i + 1; j < 4; j++) {
      const u = order[i],
        v = order[j],
        a = group[u],
        b = group[v];
      const folded = distance2(board.xyz[a], board.xyz[b]);
      const bond = folded === 1;
      const matches = folded === distance2(points[u], points[v]) && (!bond || puzzle.edges[a].includes(b));
      // Break ties in favor of contacts in the same block, then the same
      // physical slice. One additional bond always outweighs all tie breaks.
      const sameBlock = puzzle.pts[a][0] === puzzle.pts[b][0];
      const sameSlice = board.xyz[a][0] === board.xyz[b][0];
      pairs.push({ i, j, matches, bond, weight: 16 + 2 * Number(sameBlock) + Number(sameSlice) });
    }
  let best,
    score = -1;
  candidates: for (const { ids, count } of choices) {
    let value = 0,
      bonds = 0;
    for (const pair of pairs) {
      if (ids[pair.i] !== ids[pair.j]) continue;
      if (!pair.matches) continue candidates;
      if (pair.bond) {
        value += pair.weight;
        bonds++;
      }
    }
    // With at most four lattice points the only possible cycle is a
    // complete square. All other connected fragments are trees.
    if (bonds < 4 - count || value <= score) continue;
    best = ids;
    score = value;
    if (count === 1) break;
  }
  const parts = [];
  order.forEach((unit, i) => (parts[unit] = best[i]));
  return parts;
}
