import { puzzle as e } from './geometry.mjs';
import { evaluateShapeRanges, invalidBag } from './bag-feasibility.mjs';
import { shapes, shapeKeys, shape, shapeOptions, cellbound, shapeRules, defaultShapeRule } from './shapes.mjs';
export { shapes, shape, cellbound };

const impossible = (rule, reason) => ({ status: 'provably_impossible', rule, reason });

function straightLimit(ranges, shapeRule, mode) {
  if (shapeRule === 'extrinsic') return;
  const min = (k) => ranges[k]?.[0] ?? 0,
    max = (k) => ranges[k]?.[1] ?? 20;
  const otherMax = shapeKeys().reduce((n, k) => n + max(k), 0);
  const n = Math.max(min('I'), 20 - otherMax);
  if (!n) return;
  const intrinsic = shapeRule === 'intrinsic';
  const physical = mode === 'physical';
  // All 16 physical layouts have nine 0022 straights. No three of
  // them are disjoint. Other I readings use no centers, so at least
  // two pieces must be other shapes to cover the remaining centers.
  if (physical && n > (intrinsic ? 2 : 18))
    return impossible(
      'physicalCenters',
      intrinsic
        ? 'In each physical layout, at most two straight pieces can use centers without overlapping. Choose All 4D connections for up to four.'
        : 'In each physical layout, straight pieces can cover at most four of the eight centers. At least two pieces must be other shapes. Choose All 4D connections to allow 20 I pieces.',
    );
  if (n > Math.min(max('planar'), 20 - min('spatial')))
    return impossible('planar', 'Every I counts as planar. The placement ranges allow too few planar pieces.');
  const acrossLimit = Math.min(max('across'), 20 - min('bound'));
  // Each 0022 straight consumes two centers but counts as only one
  // piece with a center. The same argument applies to 2200 and corners.
  const centers = Math.min(max('0022'), 8 - min('center'));
  if (intrinsic) {
    if (n > acrossLimit)
      return impossible(
        'across',
        'Every intrinsic I spans cells. Allow at least as many across-cell pieces as I pieces.',
      );
    if (n > centers)
      return impossible(
        'centers',
        'Each intrinsic I uses two 2C units and two 1C centers. The composition or center ranges exclude this many I pieces.',
      );
    return;
  }
  // Both cellbound straight readings use two of the 32 3C units.
  const corners = Math.min(8, max('2200'), 16 - min('corner'));
  const bound = Math.min(16, corners + Math.min(12, max('0220')), max('bound'), 20 - min('across'));
  const across = Math.min(physical ? 2 : 4, centers, acrossLimit);
  if (n > across + bound)
    return impossible(
      'straight',
      'These ranges allow at most ' +
        (across + bound) +
        ' straight pieces. An unfolded I needs 2200, 0220 or 0022 in 4C to 1C order.',
    );
}

export function checkCriteria(ranges = {}, shapeRule = defaultShapeRule, mode = '4d') {
  try {
    validateRanges(ranges, shapeRule);
    const bag = evaluateShapeRanges(ranges, shapeRule);
    if (bag.status !== 'not_proven_impossible') return bag;
    return straightLimit(ranges, shapeRule, mode) ?? bag;
  } catch (err) {
    return invalidBag(err.message);
  }
}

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
  mixed: ['All six shapes', Object.fromEntries(shapeKeys().map((k) => [k, [1, 20]]))],
  spatial: ['Mostly spatial', { spatial: [12, 20] }],
  cell: ['Cellbound', { bound: [20, 20] }],
  squares: ['At least 4 squares', { O: [4, 20] }],
};
export function presetsFor(rule) {
  if (rule !== 'intrinsic' && rule !== 'unfoldable') return presets;
  const options = { ...presets, mixed: ['All seven shapes', { ...presets.mixed[1], I: [1, 20] }] };
  if (rule === 'unfoldable') options.straight = ['All 20 straight', { I: [20, 20] }];
  return options;
}
export const readingDependent = (k) => Object.hasOwn(shapes, k) || k === 'planar' || k === 'spatial';
const dimension = (kind) => (kind === 'B' || kind === 'D' ? 'spatial' : 'planar');
export function categories(g, shapeRule, preferred) {
  return placementCategories(g, shape(g, shapeRule, preferred));
}
export function placementCategories(g, kind) {
  // Turns can break a group without changing its inventory.
  if (!kind)
    return [
      scoreKey(g),
      ...(g.some((i) => e.count[i] === 1) ? ['center'] : []),
      ...(g.some((i) => e.count[i] === 4) ? ['corner'] : []),
    ];
  const items = [kind, dimension(kind), cellbound(g) ? 'bound' : 'across', scoreKey(g)];
  if (g.some((i) => e.count[i] === 1)) items.push('center');
  if (g.some((i) => e.count[i] === 4)) items.push('corner');
  return items;
}
export function counts(groups, shapeRule, interpretations) {
  const totals = Object.fromEntries(Object.keys(filters).map((k) => [k, 0]));
  groups.forEach((g, i) => {
    for (const key of categories(g, shapeRule, interpretations?.[i])) totals[key] = (totals[key] || 0) + 1;
  });
  return totals;
}
const reflection = e.pts.map(([x, y, z, w]) => e.id([-x, y, z, w]));
export function symmetric(groups) {
  const keys = new Set(groups.map(e.key));
  return e.rotations.some((r) => groups.every((g) => keys.has(e.key(g.map((j) => r[reflection[j]])))));
}
export function validateRanges(ranges, shapeRule = defaultShapeRule) {
  if (!Object.hasOwn(shapeRules, shapeRule)) throw Error('Unknown shape rule.');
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
  for (const keys of [shapeKeys(shapeRule), scores, ['planar', 'spatial'], ['bound', 'across']]) {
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
// Checking a bare packing is existential. An explicit assignment (for
// example, the one returned by a search) is checked exactly as displayed.
// Only shape and planarity depend on the choice of a seam.
function canAssign(groups, ranges, shapeLocks) {
  const rules = Object.entries(ranges).filter(([k]) => readingDependent(k));
  if (!rules.length && !Object.keys(shapeLocks).length) return true;
  const choices = groups
    .map((g, i) =>
      shapeOptions(g, 'unfoldable')
        .filter(({ kind }) => !shapeLocks[i] || kind === shapeLocks[i])
        .map(({ kind }) => rules.map(([key]) => Number(key === kind || key === dimension(kind)))),
    )
    .sort((a, b) => a.length - b.length);
  const totals = rules.map(() => 0),
    seen = new Set();
  function visit(i) {
    if (rules.some(([, [lo, hi]], j) => totals[j] > hi || totals[j] + groups.length - i < lo)) return false;
    if (i === groups.length) return true;
    const state = i + '/' + totals.join(',');
    if (seen.has(state)) return false;
    seen.add(state);
    for (const option of choices[i]) {
      option.forEach((v, j) => (totals[j] += v));
      if (visit(i + 1)) return true;
      option.forEach((v, j) => (totals[j] -= v));
    }
    return false;
  }
  return visit(0);
}
export function accepts(
  groups,
  { ranges = {}, symmetry = 'any', mode = '4d', shapeRule, interpretations, shapeLocks = {} },
) {
  if (!groups.every((g) => e.connected(g, e.edges))) return false;
  if (Object.keys(shapeLocks).some((i) => !groups[i])) return false;
  if (
    shapeRule === 'unfoldable' &&
    interpretations &&
    (!Array.isArray(interpretations) ||
      interpretations.length !== groups.length ||
      interpretations.some((k, i) => k != null && shape(groups[i], shapeRule, k) !== k))
  )
    return false;
  const totals = counts(groups, shapeRule, interpretations);
  const flexible = shapeRule === 'unfoldable' && !interpretations;
  for (const [k, [min, max]] of Object.entries(ranges)) {
    if (flexible && readingDependent(k)) continue;
    if (totals[k] < min || totals[k] > max) return false;
  }
  if (flexible) {
    if (!canAssign(groups, ranges, shapeLocks)) return false;
  } else if (
    Object.entries(shapeLocks).some(([i, k]) => shape(groups[i], shapeRule, interpretations?.[i]) !== k)
  )
    return false;
  if (symmetry !== 'any' && symmetric(groups) !== (symmetry === 'self')) return false;
  return mode !== 'physical' || e.display(groups).fits > 0;
}
