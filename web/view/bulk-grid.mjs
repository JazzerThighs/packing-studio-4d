import { puzzle } from '../core/geometry.mjs';
import { basis, project } from './geometry.mjs';

const centers = puzzle.pts.flatMap((_, j) => puzzle.count[j] === 1 ? [j] : []);
const near = (a, b) => Math.abs(a - b) < 1e-6;

// Only four of the eight 1Cs lie along the bulk. The two narrow slices
// sit at |x| = 0.5 and 3.5, with the latter on either end after Transfer.
// In Game the first item at each position is always the full scaffold.
export function bulkSections(points) {
  const row = centers.map((j) => points.get(j)).filter((t) => t && near(t.pos[1], 0) && near(t.pos[2], 0));
  const inner = row.find((t) => near(Math.abs(t.pos[0]), 0.5));
  const outer = row.find((t) => near(Math.abs(t.pos[0]), 3.5));
  // During a transfer or side gyro the sections leave the common prism.
  if (!inner || !outer || row.length !== 4) return null;
  const x = inner.pos[0], end = outer.pos[0];
  const cuts = [x - 0.5, x + 0.5, end - 0.5 * Math.sign(end)].sort((a, b) => a - b);
  // A whole roll carries the grid with it. A single cell twist does not.
  const roll = inner.basis && row.every((t) => t.basis && t.motionPart === inner.motionPart);
  return { cuts, axes: roll ? inner.basis : basis };
}

// Project the intersection of a convex face with the segment onto [0, 1].
function covered(a, b, poly) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const cross = (p) => dx * (p[1] - a[1]) - dy * (p[0] - a[0]);
  let p = poly.at(-1), s = cross(p), lo = 1, hi = 0;
  for (const q of poly) {
    const t = cross(q);
    if ((s > 0) !== (t > 0)) {
      const u = ((p[0] - a[0]) * (q[1] - p[1]) - (p[1] - a[1]) * (q[0] - p[0])) / (t - s);
      lo = Math.min(lo, u);
      hi = Math.max(hi, u);
    }
    p = q;
    s = t;
  }
  return lo < hi && lo < 1 && hi > 0 ? [Math.max(lo, 0), Math.min(hi, 1)] : null;
}

function segment(ctx, a, b, foreground) {
  const spans = foreground.map(({ poly }) => covered(a, b, poly)).filter(Boolean).sort((p, q) => p[0] - q[0]);
  const at = (u) => [a[0] + u * (b[0] - a[0]), a[1] + u * (b[1] - a[1])];
  let start = 0;
  for (const [lo, hi] of spans) {
    if (lo > start) {
      ctx.moveTo(...at(start));
      ctx.lineTo(...at(lo));
    }
    start = Math.max(start, hi);
  }
  if (start < 1) {
    ctx.moveTo(...at(start));
    ctx.lineTo(b[0], b[1]);
  }
}

export function paintBulkGrid(ctx, points, hits, cam, screen, spacing, style) {
  const sections = bulkSections(points);
  if (!sections) return;
  const { cuts, axes } = sections;
  const view = axes.map((axis) => project(axis, cam));
  const half = spacing + 0.5;
  ctx.save();
  ctx.strokeStyle = style.bulkGridColor;
  ctx.lineWidth = style.bulkGridWidth;
  ctx.lineCap = 'round';
  ctx.globalAlpha = style.bulkGridOpacity / 100;
  ctx.beginPath();
  for (const axis of [1, 2]) {
    const depth = view[axis][2];
    if (near(depth, 0)) continue;
    const sign = Math.sign(depth);
    // Only near fins can hide the line. X-ray markers also stay in front.
    const foreground = hits.filter(({ t }) =>
      (style.xray && (t.layer === 'active' || t.layer === 'released')) ||
      sign * (t.center[1] * axes[axis][1] + t.center[2] * axes[axis][2]) > half,
    );
    for (const cut of cuts) {
      const edge = (side) => {
        const p = [cut * spacing, side * half, side * half];
        p[axis] = sign * half;
        return screen(project(p, view));
      };
      segment(ctx, edge(-1), edge(1), foreground);
    }
  }
  ctx.stroke();
  ctx.restore();
}
