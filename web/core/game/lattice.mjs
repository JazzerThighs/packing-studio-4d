import { puzzle } from '../geometry.mjs';

// Only Game can address the origin. No Studio permutation, geometry
// table or rendered sticker ever receives this additional index.
export const core = puzzle.pts.length;
export const points = [...puzzle.pts, [0, 0, 0, 0]];
export const edges = puzzle.edges.map((list, i) =>
  puzzle.count[i] === 1 ? [...list, core] : list);
edges.push(puzzle.pts.flatMap((_, i) => puzzle.count[i] === 1 ? [i] : []));
export const capacity = (rules) => core + Number(!!rules.virtualCore);
export const mapped = (map, i) => i === core ? core : map[i];
export const keyOf = (positions) => positions.slice().sort((a, b) => a - b).join(',');
