import { puzzle as e } from './geometry.mjs';
import { evaluateShapeRanges, invalidBag } from './bag-feasibility.mjs';

export function checkCriteria(ranges = {}) {
  try {
    validateRanges(ranges);
    return evaluateShapeRanges(ranges);
  } catch (err) {
    return invalidBag(err.message);
  }
}

export const shapes = { O: 'O · Square', T: 'T · Tee', L: 'J / L', S: 'S / Z', B: 'Branch', D: 'Screw' };
export const classes = {
  planar: 'Planar',
  spatial: 'Spatial',
  bound: 'In one cell',
  across: 'Across cells',
  center: 'With a 1C center',
  corner: 'With a 4C corner',
};
export const scoreKey = (g) => e.score(g).join('');
export const scores = [...new Set(e.all.map(scoreKey))].sort();
export const filters = {
  ...shapes,
  ...classes,
  ...Object.fromEntries(scores.map((key) => [key, key.split('').join(' · ')])),
};
export const presets = {
  any: ['Any shape', {}],
  planar: ['All planar', { planar: [20, 20] }],
  mixed: ['All six shapes', Object.fromEntries(Object.keys(shapes).map((k) => [k, [1, 20]]))],
  spatial: ['Mostly spatial', { spatial: [12, 20] }],
  cell: ['Cellbound', { bound: [20, 20] }],
  squares: ['At least 4 squares', { O: [4, 20] }],
};
export function shape(g) {
  if (!e.connected(g, e.edges)) return null;
  const points = g.map((i) => e.pts[i]);
  const spans = [0, 1, 2, 3].map((k) => new Set(points.map((p) => p[k])).size);
  const spatial = spans.filter((n) => n > 1).length === 3;
  const degrees = g.map((i) => e.edges[i].filter((j) => g.includes(j)).length);
  if (degrees.includes(3)) return spatial ? 'B' : 'T';
  if (spatial) return 'D';
  if (!degrees.includes(1)) return 'O';
  // A 3 × 2 bounding box has a 3+1 row split for L and a 2+2 split for S.
  const short = spans.indexOf(2);
  const size = points.filter((p) => p[short] === points[0][short]).length;
  return size === 2 ? 'S' : 'L';
}
// A shared cell must be on the boundary. A coordinate fixed at zero is a
// middle slice and does not give the four units a common signed cell.
export function cellbound(g) {
  return [0, 1, 2, 3].some((k) => e.pts[g[0]][k] && g.every((i) => e.pts[i][k] === e.pts[g[0]][k]));
}
export function categories(g) {
  const kind = shape(g);
  // Turns can break a group without changing its inventory.
  if (!kind)
    return [
      scoreKey(g),
      ...(g.some((i) => e.count[i] === 1) ? ['center'] : []),
      ...(g.some((i) => e.count[i] === 4) ? ['corner'] : []),
    ];
  const items = [
    kind,
    kind === 'B' || kind === 'D' ? 'spatial' : 'planar',
    cellbound(g) ? 'bound' : 'across',
    scoreKey(g),
  ];
  if (g.some((i) => e.count[i] === 1)) items.push('center');
  if (g.some((i) => e.count[i] === 4)) items.push('corner');
  return items;
}
export function counts(groups) {
  const totals = Object.fromEntries(Object.keys(filters).map((k) => [k, 0]));
  for (const g of groups) for (const key of categories(g)) totals[key] = (totals[key] || 0) + 1;
  return totals;
}
const reflection = e.pts.map(([x, y, z, w]) => e.id([-x, y, z, w]));
export function symmetric(groups) {
  const keys = new Set(groups.map(e.key));
  return e.rotations.some((r) => groups.every((g) => keys.has(e.key(g.map((j) => r[reflection[j]])))));
}
export function validateRanges(ranges) {
  for (const [key, r] of Object.entries(ranges)) {
    if (
      !Object.hasOwn(filters, key) ||
      !Array.isArray(r) ||
      r.length !== 2 ||
      !r.every((n) => Number.isInteger(n) && n >= 0 && n <= 20) ||
      r[0] > r[1]
    )
      throw Error('Enter min and max counts from 0 to 20 in ascending order.');
  }
  for (const keys of [Object.keys(shapes), scores, ['planar', 'spatial'], ['bound', 'across']]) {
    const sum = (index) => keys.reduce((n, k) => n + (ranges[k] ?? [0, 20])[index], 0);
    if (sum(0) > 20 || sum(1) < 20) throw Error('The ranges must allow exactly 20 pieces in total.');
  }
  for (const [k, lo, hi] of [
    ['center', 4, 8],
    ['corner', 8, 16],
  ]) {
    if (ranges[k] && (ranges[k][0] > hi || ranges[k][1] < lo))
      throw Error(filters[k] + ' requires a range intersecting ' + lo + '–' + hi + '.');
  }
}
export function accepts(groups, { ranges = {}, symmetry = 'any', mode = '4d' }) {
  const totals = counts(groups);
  if (!groups.every((g) => e.connected(g, e.edges))) return false;
  if (Object.entries(ranges).some(([k, [min, max]]) => totals[k] < min || totals[k] > max)) return false;
  if (symmetry !== 'any' && symmetric(groups) !== (symmetry === 'self')) return false;
  return mode !== 'physical' || e.display(groups).fits > 0;
}
