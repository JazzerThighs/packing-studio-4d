import { apply, turnFromDisplay, turns } from '../core/moves.mjs';
import { preparedTurn } from '../core/physical-controls.mjs';
import { model, physicalMotion, foldedTurnPhase, halfTurnPhase, halfLift, rad, spin, smooth } from './geometry.mjs';
import { dragChoice } from './turn-guides.mjs';

const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

// A projected quarter turn is an arc of an ellipse. The closest point
// on the ellipse can switch sides when a pointer crosses its interior.
// Instead resolve the pointer in the two projected radius directions and
// follow its angle continuously, fading to linear travel near the center.
function quarterOrbit(center, sample) {
  const [cx, cy] = center;
  function radius(degrees) {
    const [x, y] = sample(degrees), [u, v] = sample(degrees + 180);
    const a = Math.hypot(x - cx, y - cy), b = Math.hypot(u - cx, v - cy);
    // Opposite radii have perspective divisors 1 + w and 1 - w.
    // Recover the undivided radius. In Physical and +W, w is zero.
    const w = (b - a) / (a + b || 1);
    return [(x - cx) * (1 + w), (y - cy) * (1 + w), w];
  }
  const [rx, ry, rw] = radius(0), [tx, ty, tw] = radius(90);
  const det = rx * ty - ry * tx;
  if (Math.abs(det) < 1e-7) return null;
  return (dx, dy) => {
    const x = dx - cx, y = dy - cy;
    // Only the forward semicircle is reachable in a single quarter turn.
    const c = Math.max(0, (x * ty - y * tx) / det);
    const s = (rx * y - ry * x) / det;
    const distance = Math.hypot(c, s) + rw * c + tw * s;
    if (distance < 1e-7) return null;
    return {
      angle: Math.atan2(s, c) / rad, weight: smooth(distance),
      x: cx + (rx * c + tx * s) / distance, y: cy + (ry * c + ty * s) / distance,
    };
  };
}

// Capture the orbit once. Coordinates are CSS pixels relative to the
// initial press, independent of the current moving mesh and its hit list.
function track({ frame, local, scale }, { axis, tangent }) {
  const ring = frame.rings.find((r) => r.axis === axis);
  const { i, j, half } = ring;
  const limit = half ? 180 : 90;
  const origin = frame.point(local);
  function offset(point) {
    const [x, y] = frame.point(point);
    return [(x - origin[0]) * scale, (origin[1] - y) * scale];
  }
  // Far fins swing clear of the bulk on either half-turn. Near the pivot
  // that lift can dwarf a twist, so steer those grips by rotation alone.
  const lift = half ? (frame.cell % 2 ? 1 : -1) * smooth(Math.hypot(local[i], local[j]) - 1.75) : 0;
  function sample(degrees) {
    const point = spin(local, i, j, degrees * rad);
    if (lift) point[axis] += lift * halfLift(Math.abs(degrees) * rad);
    return offset(point);
  }
  const pivot = local.slice();
  pivot[i] = pivot[j] = 0;
  const orbit = half ? null : quarterOrbit(offset(pivot), sample);
  const points = half ? Array.from({ length: 181 }, (_, k) => sample(2 * k - 180)) : null;
  const [ax, ay] = sample(2), [bx, by] = sample(-2);
  const length = Math.hypot(ax - bx, ay - by);
  let unit = scale * frame.spacing;
  if (frame.space === 'projection') {
    // Use the local scale of this sticker, including its W depth.
    unit = Math.max(...local.map((_, k) =>
      Math.hypot(...offset(local.map((v, n) => v + (n === k ? 0.001 : 0)))) * 1000));
  }
  const [x, y] = sample(90), [u, v] = sample(-90);
  const width = Math.abs(x * v - y * u) / Math.max(1, Math.hypot(x, y), Math.hypot(u, v));
  // A very small or nearly edge-on orbit cannot be disambiguated by
  // pointer position. Use the 3D game's tangent travel in that case.
  const lever = length / (4 * rad); // Initial screen travel per radian.
  const confidence = smooth(width / (0.1 * unit)) * smooth(lever / (0.45 * unit));
  return { ring, limit, points, orbit, tangent, unit, confidence, previous: 0 };
}

function halfOrbit({ points, previous }, dx, dy, along) {
  // The two lifted half-turn arcs can cross. Stay on the chosen side
  // until the player brings the cell back near its starting point.
  const side = Math.sign(Math.abs(previous) > 10 ? previous : along);
  let error = Infinity, closest = null;
  for (let k = 1; k < points.length; k++) {
    if ((k - 0.5 - 90) * side < 0) continue;
    const [x, y] = points[k - 1], [x1, y1] = points[k];
    const vx = x1 - x, vy = y1 - y;
    const t = clamp(((dx - x) * vx + (dy - y) * vy) / (vx * vx + vy * vy || 1), 0, 1);
    const d = Math.hypot(x + t * vx - dx, y + t * vy - dy);
    const angle = 2 * (k - 1 + t) - 180;
    if (!closest || d < error - 0.001 || (Math.abs(d - error) <= 0.001 &&
        Math.abs(angle - previous) < Math.abs(closest.angle - previous))) {
      error = d;
      closest = { angle, weight: 1, x: x + t * vx, y: y + t * vy };
    }
  }
  return closest;
}

function signedAngle(path, dx, dy) {
  const { limit, tangent, unit, confidence } = path;
  const along = dx * tangent[0] + dy * tangent[1];
  const perPixel = 90 / (1.7 * unit);
  if (!dx && !dy) return 0;
  const arc = path.ring.half ? halfOrbit(path, dx, dy, along) : path.orbit?.(dx, dy);
  if (!arc || !confidence) return clamp(along * perPixel, -limit, limit);
  const weight = confidence * arc.weight;
  const projected = arc.x * tangent[0] + arc.y * tangent[1];
  // Use the same tangent that selected the ring for the part of a
  // straight swipe beyond the arc. A lifting fin also travels outwards.
  const residual = (along - projected) * (path.ring.half ?
    smooth(Math.hypot(arc.x - dx, arc.y - dy) / (0.35 * unit)) : 1);
  const result = weight * (arc.angle + residual * perPixel) + (1 - weight) * along * perPixel;
  return clamp(result, -limit, limit);
}

// Lock the plane, but allow the player to back out or reverse direction
// on the same ring. The release decision uses the last angle, not peak travel.
export function dragTurn(grab, dx, dy) {
  const { frame, local, controls } = grab;
  if (!grab.path) {
    const choice = dragChoice(frame, local, dx, dy);
    if (!choice) return null;
    grab.path = track(grab, choice);
  }
  const path = grab.path, { ring } = path;
  const angle = signedAngle(path, dx, dy);
  const direction = Math.sign(angle) || Math.sign(path.previous) || 1;
  path.previous = angle;
  const amount = Math.abs(angle);
  const folded = frame.space === 'physical' && typeof ring.positive === 'number';
  const { degrees, u } = ring.half ? halfTurnPhase(amount, ring.setup.length > 0)
    : { degrees: amount, u: folded ? foldedTurnPhase(amount) : amount / 90 };
  const threshold = ring.half ? controls.halfSnapAngle : controls.snapAngle;
  return {
    axis: ring.axis, cell: frame.cell, direction, action: direction > 0 ? ring.positive : ring.negative,
    degrees, u, ready: degrees + 1e-6 >= threshold, setup: ring.setup.length > 0,
  };
}

// Build a display path only. No history, rule evaluation, deals or
// workspace mutations are allowed until the pointer releases a valid turn.
export function dragMotion({ state, game, blend, shapeRule, motion, cam }, source, choice, turnGrid = true) {
  const { action, direction } = choice;
  const command = typeof action === 'number' ? action : { physical: action, direction };
  if (game) return game.motion(state, source, command, blend, turnGrid, cam?.physical);
  if (motion) return motion(state, source, command, blend, turnGrid, cam?.physical);
  if (blend) return turns[action]; // Already in the displayed frame.
  const next = typeof action === 'number'
    ? apply(state, turnFromDisplay(state, action))
    : preparedTurn(state, action);
  return next && physicalMotion(state, source, model(next, shapeRule), command, cam?.physical);
}
