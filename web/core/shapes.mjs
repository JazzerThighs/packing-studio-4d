import { puzzle as e } from './geometry.mjs';

export const shapeRules = {
  extrinsic: 'Extrinsic · 4D grid',
  intrinsic: 'Intrinsic · surface',
  unfoldable: 'Unfoldable · any seam',
};
export const defaultShapeRule = 'extrinsic';
export const shapes = {
  O: 'O · Square',
  T: 'T · Tee',
  L: 'J / L',
  S: 'S / Z',
  B: 'Branch',
  D: 'Screw',
  I: 'I · Straight',
};
export const shapeKeys = (rule) =>
  Object.keys(shapes).filter((k) => k !== 'I' || rule === 'intrinsic' || rule === 'unfoldable');

const axes = [0, 1, 2, 3];
export const distance2 = (p, q) => p.reduce((sum, x, i) => sum + (x - q[i]) ** 2, 0);
const shareCell = (p, q) => p.some((x, i) => x !== 0 && x === q[i]);

// Zero is a middle slice. Only a shared signed boundary coordinate gives
// the four units a common cell.
export function cellbound(g) {
  return axes.some((k) => e.pts[g[0]][k] && g.every((i) => e.pts[i][k] === e.pts[g[0]][k]));
}

// Classify a connected set of four lattice points. This also works on the
// actual three-dimensional positions of the folded puzzle.
export function latticeShape(points) {
  const spans = points[0].map((_, i) => new Set(points.map((p) => p[i])).size);
  if (spans.includes(4)) return 'I';
  const spatial = spans.filter((n) => n > 1).length === 3;
  const degrees = points.map((p) => points.filter((q) => distance2(p, q) === 1).length);
  if (degrees.includes(3)) return spatial ? 'B' : 'T';
  if (spatial) return 'D';
  if (!degrees.includes(1)) return 'O';
  const short = spans.indexOf(2);
  return points.filter((p) => p[short] === points[0][short]).length === 2 ? 'S' : 'L';
}

// A neighboring pair is useful only if each cell contributes a unit
// outside their common face. Keep that face fixed and rotate the second
// cell into the first. Cross-face distances may change, but the 4D bonds
// cannot change: units strictly on opposite sides stay >= 2 steps apart.
function* developments(points) {
  for (const i of axes)
    for (const j of axes) {
      if (j <= i) continue;
      for (const a of [-1, 1])
        for (const b of [-1, 1]) {
          if (
            !points.every((p) => p[i] === a || p[j] === b) ||
            points.every((p) => p[i] === a) ||
            points.every((p) => p[j] === b)
          )
            continue;
          const flat = points.map((p) => {
            if (p[i] === a) return p;
            const q = p.slice();
            q[i] = a;
            q[j] = b * (2 - a * p[i]);
            return q;
          });
          yield { points: flat, cells: [2 * i + Number(a > 0), 2 * j + Number(b > 0)] };
        }
    }
}

function preservesLocalDistances(points, flat) {
  return points.every((p, r) =>
    points.every((q, s) => s <= r || !shareCell(p, q) || distance2(p, q) === distance2(flat[r], flat[s])),
  );
}

// Keep each distinct shape once, even when several seams yield the same
// label. A T at a corner can have three possible crossbars. Retain all
// witnesses so the folded view can use one that matches the actual layout.
export function shapeOptions(g, rule = defaultShapeRule) {
  if (!e.connected(g, e.edges)) return [];
  const points = g.map((i) => e.pts[i]);
  const grid = { kind: latticeShape(points), points, cells: [] };
  if (rule !== 'intrinsic' && rule !== 'unfoldable') return [grid];
  const bound = cellbound(g);
  if (rule === 'intrinsic') {
    if (!bound)
      for (const flat of developments(points))
        if (preservesLocalDistances(points, flat.points)) return [{ ...flat, kind: latticeShape(flat.points) }];
    // At a three-cell Branch each pair of arms is perpendicular in a
    // different cell. There is no undistorted two-cell development.
    return [grid];
  }

  let preferred = bound ? grid.kind : null;
  const forms = new Map();
  if (bound) forms.set(grid.kind, grid);
  for (const flat of developments(points)) {
    const kind = latticeShape(flat.points);
    if (!preferred && preservesLocalDistances(points, flat.points)) preferred = kind;
    if (forms.has(kind)) (forms.get(kind).alternates ??= []).push(flat);
    else forms.set(kind, { ...flat, kind });
  }
  // Straight whenever possible. Otherwise keep the intrinsic reading
  // when available. The result is independent of cell numbering.
  if (forms.has('I')) preferred = 'I';
  return [...forms.values()].sort(
    (a, b) => Number(b.kind === preferred) - Number(a.kind === preferred) || a.kind.localeCompare(b.kind),
  );
}

export function pieceGeometry(g, rule, preferred) {
  const options = shapeOptions(g, rule);
  const selected = options.find((f) => f.kind === preferred) ??
    options[0] ?? { kind: null, points: g.map((i) => e.pts[i]), cells: [] };
  return { ...selected, options };
}
export function shape(g, rule, preferred) {
  return pieceGeometry(g, rule, preferred).kind;
}
