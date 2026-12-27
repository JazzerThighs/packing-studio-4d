import { puzzle } from '../core/geometry.mjs';
import { cells, localPlane, naturalCell, turns } from '../core/moves.mjs';
import { finSetup } from '../core/physical-controls.mjs';
import { add3, mul3, sub3, spin, project, perspective, physicalPivot, rad } from './geometry.mjs';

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
    const half = physical && (normal === 1 || normal === 2);
    if (half && axis !== normal) continue;
    const action = (dir) => (physical ? name + '-' + (half ? '180' : dir) : localPlane(name, dir).id);
    const positive = action(plane),
      negative = action(plane[1] + plane[0]);
    const setup = physical ? finSetup(state.board, positive) : [];
    if (!setup || (physical && !finSetup(state.board, negative))) continue;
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

// Intersect the pointer ray with the actual painted face. Polygon depth
// is in model units, whereas the two canvas coordinates are CSS pixels.
function surfacePoint({ poly, t, sphere }, x, y) {
  const [sx, sy, sz] = t.screen,
    scale = t.screenScale;
  const dx = (x - sx) / scale,
    dy = (sy - y) / scale;
  let z = sz;
  if (sphere) {
    z += Math.sqrt(Math.max(0, (0.455 * t.meshScale) ** 2 - dx * dx - dy * dy));
  } else {
    const a = poly[0];
    for (let k = 2; k < poly.length; k++) {
      const u = sub3(poly[k - 1], a),
        v = sub3(poly[k], a);
      const det = u[0] * v[1] - u[1] * v[0];
      if (Math.abs(det) < 1e-6) continue;
      const s = ((x - a[0]) * v[1] - (y - a[1]) * v[0]) / det;
      const r = ((y - a[1]) * u[0] - (x - a[0]) * u[1]) / det;
      z = a[2] + s * u[2] + r * v[2];
      break;
    }
  }
  return [dx, dy, z - sz];
}

export function grabPoint(frame, hit, x, y) {
  const { cell, space, pivot, cam, style, spacing } = frame,
    { t } = hit;
  const delta = surfacePoint(hit, x, y);
  if (space === 'physical') {
    if (t.vertex) return sub3(mul3(unproject(t.parent, cam.physical), 1 / spacing), pivot);
    return add3(sub3(t.pos, pivot), mul3(unproject(delta, cam.physical), 1 / spacing));
  }
  if (space === 'tray') return add3(t.pos, unproject(delta, cam.hyper));
  if (!t.settled) return t.lattice;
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

// Grid, block and relief hits already identify their local face. A flat
// Tengen surface can extend beyond a unit, so use the mesh plane itself.
// Bevels and round markers use the nearest face of their own local cube.
export function pointingFace(view, cell, space, hit, x, y) {
  if (view.controls?.faceTurns === false || (space === 'physical' && cell > 1)) return null;
  if (hit.axis != null) return hit.axis;
  const { meshFace, t } = hit;
  if (meshFace) {
    const { vertices } = t.mesh;
    const first = vertices[meshFace[0]];
    for (let k = 0; k < 3; k++)
      if (meshFace.every((id) => Math.abs(vertices[id][k] - first[k]) < 1e-7)) return k;
  }
  const frame = turnFrame(view, cell, space);
  const center = space === 'projection' ? t.lattice : sub3(t.pos, frame.pivot);
  const delta = sub3(grabPoint(frame, hit, x, y), center).map(Math.abs);
  return delta.indexOf(Math.max(...delta));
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
