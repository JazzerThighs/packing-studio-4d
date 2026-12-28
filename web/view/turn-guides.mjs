import { puzzle } from '../core/geometry.mjs';
import { cells, localPlane, naturalCell, turns } from '../core/moves.mjs';
import { finSetup, physicalTwist } from '../core/physical-controls.mjs';
import { add3, mul3, sub3, spin, project, perspective, physicalPoint, physicalPivot, rad } from './geometry.mjs';

const planes = ['YZ', 'XZ', 'XY'];
const inks = ['#ff9579', '#64ebbd', '#70c4ff'];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unproject = (v, camera) => camera.map((axis) => dot(v, axis));

// A cubie can belong to four cells. Only an explicit grip or a pinned
// label can override the visible physical section, never the last turn.
export function pointingCell(state, tile, space, preferred) {
  if (space !== 'physical') return cells.indexOf(tile.cell);
  if (preferred != null && puzzle.pts[tile.j][preferred >> 1] === (preferred % 2 ? 1 : -1)) return preferred;
  return cells.indexOf(naturalCell(state, tile.j));
}

// Each ring describes both directions of one plane in the displayed
// cell's local XYZ coordinates. The same projection drives hit gestures.
export function turnFrame({ state, cam, style, controls }, cell, space, face = null) {
  const name = cells[cell],
    normal = cell >> 1,
    sign = cell % 2 ? 1 : -1;
  const physical = space === 'physical',
    tray = space === 'tray';
  const pivot = physical ? physicalPivot(state.board, name) : [0, 0, 0];
  const spacing = physical ? 1 + style.gap / 150 : 1;
  const rings = [];
  for (const [axis, plane] of planes.entries()) {
    const [i, j] = [...plane].map((c) => 'XYZ'.indexOf(c));
    const action = (dir) => physical
      ? physicalTwist(name, dir, controls?.unrestrictedTurns)
      : localPlane(name, dir).id;
    const positive = action(plane),
      negative = action(plane[1] + plane[0]);
    if (positive == null || negative == null) continue;
    const half = positive === negative;
    const setup = typeof positive === 'string' ? finSetup(state.board, positive) : [];
    if (!setup || (typeof negative === 'string' && !finSetup(state.board, negative))) continue;
    rings.push({ axis, i, j, positive, negative, half, setup });
  }
  function point(local) {
    if (physical) return project(mul3(add3(pivot, local), spacing), cam.physical);
    if (tray) return project(local, cam.hyper);
    const v = [...local, 0];
    if (normal !== 3) v[3] = sign * local[normal];
    v[normal] = sign * style.spread;
    return project(perspective(v, style), cam.hyper);
  }
  // Keep every legal axis for keyboard/label previews and single-axis
  // physical cells. A face grip excludes the ring about its normal.
  if (rings.length !== 3 || controls?.faceTurns === false) face = null;
  return { cell, space, cam, style, pivot, spacing, face, point,
    rings: face == null ? rings : rings.filter((r) => r.axis !== face) };
}

// The turn target is the closed box around a cell. In Physical, the
// two blocks, two slices and four fin strips each occupy a rectangular
// section of the current layout. The other views show full 3x3x3 cells.
const sections = new Map();
function physicalSections(state) {
  if (!sections.has(state.board)) {
    const groups = cells.map(() => []);
    const board = puzzle.boards[state.board];
    board.xyz.forEach((_, j) => {
      const cell = cells.indexOf(naturalCell(state, j));
      groups[cell].push({ j, pos: physicalPoint(board, j) });
    });
    sections.set(state.board, groups);
  }
  return sections.get(state.board);
}

// Use the published hit list to decide which cells are visible. Project
// eight corners per section, independent of model and sticker shrink.
export function turnSurfaces(view, space, hits, rect) {
  const groups = space === 'physical' ? physicalSections(view.state) : null;
  // The painter reserves space above and below the main puzzle. The
  // inset has its own canvas and remains centered in that rectangle.
  const centerY = space !== 'tray' && view.frame ? view.frame.top + view.frame.height / 2 : rect.height / 2;
  const masked = !!view.scene?.mask;
  const targets = new Map();
  for (const t of new Set(hits.map((hit) => hit.t))) {
    const cell = pointingCell(view.state, t, space);
    // A filtered cell has holes. Enclose only the visible slots so an
    // invisible corner cannot take the grip from a cell behind it.
    const key = masked ? t : cell;
    if (!targets.has(key)) targets.set(key, { cell, t });
  }
  const surfaces = [];
  for (const { cell, t } of targets.values()) {
    const frame = turnFrame(view, cell, space);
    const slots = groups?.[cell];
    const bounds = [0, 1, 2].map((k) => {
      if (masked) {
        const mid = slots ? t.pos[k] - frame.pivot[k] : (t.lattice ?? t.pos)[k];
        return [mid - 0.5, mid + 0.5];
      }
      if (!slots) return [-1.5, 1.5];
      const coords = slots.map(({ pos }) => pos[k] - frame.pivot[k]);
      return [Math.min(...coords) - 0.5, Math.max(...coords) + 0.5];
    });
    const scale = t.screenScale;
    const corners = Array.from({ length: 8 }, (_, index) => {
      const [x, y, z] = frame.point(bounds.map((pair, k) => pair[(index >> k) & 1]));
      return [rect.width / 2 + x * scale, centerY - y * scale, z];
    });
    for (let axis = 0; axis < 3; axis++) {
      const u = 1 << ((axis + 1) % 3), v = 1 << ((axis + 2) % 3);
      for (const i of [0, 1 << axis]) {
        const poly = [corners[i], corners[i | u], corners[i | u | v], corners[i | v]];
        surfaces.push({ axis, poly, t, frame, slots });
      }
    }
  }
  return surfaces;
}

// Intersect both triangles of the projected face. Interpolate depth at
// the cursor so overlapping sections are ordered correctly along edges.
function surfaceDepth(poly, x, y) {
  const a = poly[0];
  for (let k = 2; k < poly.length; k++) {
    const b = poly[k - 1], c = poly[k];
    const ux = b[0] - a[0], uy = b[1] - a[1], vx = c[0] - a[0], vy = c[1] - a[1];
    const det = ux * vy - uy * vx;
    if (Math.abs(det) < 1e-6) continue;
    const s = ((x - a[0]) * vy - (y - a[1]) * vx) / det;
    const r = ((y - a[1]) * ux - (x - a[0]) * uy) / det;
    if (s >= -1e-8 && r >= -1e-8 && s + r <= 1 + 1e-8)
      return a[2] + s * (b[2] - a[2]) + r * (c[2] - a[2]);
  }
  return -Infinity;
}

export function grabPoint(frame, { t, poly }, x, y, depth = surfaceDepth(poly, x, y)) {
  const { cell, space, pivot, cam, style, spacing } = frame;
  const [sx, sy, sz] = t.screen;
  const delta = [(x - sx) / t.screenScale, (sy - y) / t.screenScale, depth - sz];
  if (space === 'physical')
    return add3(sub3(t.pos, pivot), mul3(unproject(delta, cam.physical), 1 / spacing));
  if (space === 'tray') return add3(t.pos, unproject(delta, cam.hyper));
  // Back-project the hit along the 4D perspective ray to its signed cell.
  const normal = cell >> 1,
    sign = cell % 2 ? 1 : -1;
  function inverse(v) {
    for (const [axis, key] of [
      [2, 'zw'],
      [1, 'yw'],
      [0, 'xw'],
    ])
      if (style[key]) v = spin(v, axis, 3, -style[key] * rad);
    return v;
  }
  const eye = inverse([0, 0, 0, style.distance]);
  const target = inverse([...unproject(add3(t.pos, delta), cam.hyper), 0]);
  const denom = target[normal] - eye[normal];
  if (Math.abs(denom) < 1e-7) return t.lattice;
  const k = (sign * style.spread - eye[normal]) / denom;
  const p = eye.map((a, i) => a + k * (target[i] - a));
  if (normal !== 3) p[normal] = sign * p[3];
  return p.slice(0, 3);
}

// The nearest enclosing face supplies both the turn axis and its lever
// arm. A shared physical grip still refers to the slot under that face.
export function pickTurn(view, surfaces, x, y, preferred = null) {
  let hit, depth = -Infinity;
  for (const surface of surfaces) {
    const z = surfaceDepth(surface.poly, x, y);
    if (z > depth) {
      hit = surface;
      depth = z;
    }
  }
  if (!hit) return null;
  const { frame, slots, axis, t } = hit;
  const local = grabPoint(frame, hit, x, y, depth);
  let cell = frame.cell;
  if (slots && preferred != null && preferred !== cell) {
    const point = add3(local, frame.pivot);
    const slot = slots.find(({ pos }) => pos.every((v, k) => Math.abs(v - point[k]) <= 0.500001));
    if (slot) cell = pointingCell(view.state, slot, frame.space, preferred);
    if (cell !== frame.cell)
      return { cell, face: null, local: sub3(point, physicalPivot(view.state.board, cells[cell])), scale: t.screenScale };
  }
  const face = view.controls?.faceTurns !== false && frame.rings.length === 3 ? axis : null;
  return { cell, face, local, scale: t.screenScale };
}

// On a face, compare the swipe to the two directions along the surface
// just as in 3D. The full projected arc still drives the motion itself.
export function dragChoice(frame, local, dx, dy) {
  const distance = Math.hypot(dx, dy);
  if (distance < (frame.style?.deadZone ?? 7)) return null;
  const onFace = frame.face != null && Math.abs(local[frame.face]) >= 0.15;
  let best = 0.5,
    choice = null;
  for (const ring of frame.rings) {
    const { i, j, positive, negative, axis } = ring;
    const delta = 0.001;
    const start = spin(local, i, j, -delta), end = spin(local, i, j, delta);
    if (onFace) start[frame.face] = end[frame.face] = local[frame.face];
    const a = frame.point(start), b = frame.point(end);
    const tx = (b[0] - a[0]) / (2 * delta),
      ty = (a[1] - b[1]) / (2 * delta);
    // Compare directions on a face even if perspective foreshortens one.
    // Without a surface direction, downweight nearly stationary contacts.
    const length = Math.hypot(tx, ty);
    if (length < 1e-6) continue;
    const score = (tx * dx + ty * dy) / (distance * (onFace ? length : Math.max(0.15, length)));
    if (Math.abs(score) > best) {
      best = Math.abs(score);
      choice = {
        axis, cell: frame.cell, action: score > 0 ? positive : negative,
        direction: Math.sign(score), tangent: [tx / length, ty / length],
      };
    }
  }
  return choice;
}

// Paint after the puzzle so the far half stays readable through opaque
// models. The guides never enter the list of pickable puzzle faces.
export function drawRings(ctx, screen, frame, choice, width, height) {
  const center = screen(frame.point([0, 0, 0]));
  const radius = frame.space === 'tray' ? 1.95 : 2.14;
  const unit = Math.min(1, Math.max(0.64, Math.min(width, height) / 340));
  ctx.save();
  ctx.lineCap = ctx.lineJoin = 'round';
  for (const ring of frame.rings) {
    const { axis, i, j, half, setup } = ring;
    if (choice && choice.axis !== axis) continue;
    const active = choice?.axis === axis;
    const ink = active ? (choice.ready ? '#80f2ba' : '#ffe083') : inks[axis];
    function point(angle) {
      const local = [0, 0, 0];
      local[i] = radius * Math.cos(angle);
      local[j] = radius * Math.sin(angle);
      return screen(frame.point(local));
    }
    const path = [new Path2D(), new Path2D()];
    let front = 0,
      deepest = -Infinity,
      prev = point(0),
      lastSide = -1;
    for (let k = 1; k <= 96; k++) {
      const angle = (k * Math.PI) / 48,
        p = point(angle);
      if (p[2] > deepest) {
        front = angle;
        deepest = p[2];
      }
      const side = Number((prev[2] + p[2]) / 2 >= center[2] - 1e-6);
      if (side !== lastSide) path[side].moveTo(prev[0], prev[1]);
      path[side].lineTo(p[0], p[1]);
      lastSide = side;
      prev = p;
    }
    for (const [side, arc] of path.entries()) {
      ctx.globalAlpha = side ? 1 : 0.52;
      ctx.setLineDash(side ? [] : [4 * unit, 4 * unit]);
      ctx.strokeStyle = '#08111c';
      ctx.lineWidth = (active ? 5.6 : 4.1) * unit;
      ctx.stroke(arc);
      ctx.strokeStyle = ink;
      ctx.lineWidth = (active ? 3 : 1.85) * unit;
      ctx.stroke(arc);
    }
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
    for (const sign of [-1, 1]) {
      if (active && sign !== choice.direction) continue;
      const angle = front + sign * 0.62;
      const [x, y] = point(angle),
        [x1, y1] = point(angle - sign * 0.03);
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(Math.atan2(y - y1, x - x1));
      ctx.scale(unit, unit);
      ctx.beginPath();
      ctx.moveTo(6, 0);
      ctx.lineTo(-4, -5);
      ctx.lineTo(-4, 5);
      ctx.closePath();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#08111c';
      ctx.stroke();
      ctx.fillStyle = ink;
      ctx.fill();
      ctx.restore();
    }
    if (half || active) {
      const name = half
        ? setup.length
          ? 'Flip + 180°'
          : '180°'
        : typeof choice.action === 'number'
          ? turns[choice.action].name.slice(3)
          : choice.action.split('-')[1];
      const text = active && choice.degrees != null
        ? name + ' · ' + Math.floor(choice.degrees + 1e-6) + '°' + (choice.ready ? ' ✓' : '')
        : name;
      ctx.font = 'bold 12px system-ui';
      const w = ctx.measureText(text).width + 14;
      const pos = point(front);
      const x = Math.max(w / 2 + 2, Math.min(width - w / 2 - 2, pos[0])),
        y = Math.max(12, Math.min(height - 12, pos[1]));
      ctx.beginPath();
      ctx.roundRect(x - w / 2, y - 10, w, 20, 6);
      ctx.fillStyle = '#0b1929';
      ctx.fill();
      ctx.strokeStyle = ink;
      ctx.lineWidth = 1.25;
      ctx.stroke();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = ink;
      ctx.fillText(text, x, y + 0.5);
    }
  }
  ctx.restore();
}
