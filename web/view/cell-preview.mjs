import { identity, distance, matrix, multiply, slerp } from '../input/cube-math.mjs';
import { cameraAxes, cellPose } from '../core/smartcube-moves.mjs';
import { physicalCell, project, smooth, spin } from './geometry.mjs';

const quarter = Math.PI / 2;
const clamp = (t) => Math.max(0, Math.min(1, t));
function basisFor(q) {
  const m = matrix(q);
  return [m.slice(0, 3), m.slice(3, 6), m.slice(6)];
}

// Embed a rigid local rotation in the selected cell's three tangent axes.
// Its normal stays fixed, including when transforming a sticker's basis.
function projection(cell, q, axes, game) {
  const axis = cell >> 1, side = cell % 2 ? 1 : -1;
  function rotate(v) {
    const local = v.slice(0, 3);
    if (axis !== 3) local[axis] = side * v[3];
    const out = project(local, axes);
    if (v.length === 4) {
      out[3] = axis === 3 ? v[3] : side * out[axis];
      out[axis] = v[axis];
    }
    return out;
  }
  const motion = { axis, side, rotate, movingOnly: game, turnGrid: true };
  if (axis === 3) return { motion, u: 0 };

  // The inset has no W dimension. Show the in-plane twist there and
  // dissolve toward the incoming +W slots as the hand turns through W.
  const a = (axis + 1) % 3, b = (axis + 2) % 3;
  const angle = 2 * Math.atan2(q[axis], q[3]);
  motion.rotateTray = (v) => spin(v, a, b, angle);
  const normal = axes[axis];
  const u = clamp(1 - normal[axis]);
  if (u > 1e-7) {
    const i = Math.abs(normal[a]) > Math.abs(normal[b]) ? a : b;
    Object.assign(motion, { i, j: 3, angle: -side * Math.sign(normal[i]) * quarter });
  }
  return { motion, u };
}

// This object owns display poses only. The workspace still decides if a
// command is legal and commits the board, history and any game events.
export function cellPreview({ state, cam, blend, game }, source, cell, duration) {
  const axes = cameraAxes(blend ? cam.hyper : cam.physical);
  const path = blend ? null : physicalCell(state.board, source, cell, cam.physical);
  const folded = !!path?.folded;
  const gatherSpan = path?.folded?.gatherSpan ?? 1;
  const gatherMs = duration * gatherSpan;
  let started, desired = identity, shown = identity, depth = folded ? 0 : 1, ready = false;

  function frame(q, progress, destination, turn) {
    const basis = basisFor(q);
    if (blend) return projection(cell, q, basis, !!game);
    const motion = () => path.frame(basis, progress, destination, turn);
    motion.folded = path.folded;
    return { motion, u: progress / 3 };
  }

  return {
    source, blend, duration,
    follow(pose, matched = false) {
      const next = cellPose(axes, pose);
      if (ready === matched && distance(next, desired) < 1e-6) return false;
      ready = matched;
      desired = next;
      return true;
    },
    // Use the existing pointer ring readout for a clear single-axis tilt.
    // The hint never constrains the motion or decides whether to commit.
    guide(rings) {
      const [x, y, z, w] = shown;
      const twist = [x, -y, z]; // Ring planes are YZ, XZ and XY.
      const size = Math.hypot(x, y, z);
      if (size < Math.sin(Math.PI / 72)) return;
      const ring = rings.find(({ axis }) => Math.abs(twist[axis]) > size * 0.85);
      if (!ring) return;
      const angle = 2 * Math.atan2(twist[ring.axis] * (w < 0 ? -1 : 1), Math.abs(w));
      const direction = Math.sign(angle);
      return {
        axis: ring.axis, direction, action: direction > 0 ? ring.positive : ring.negative,
        degrees: Math.abs(angle) * 180 / Math.PI, ready,
      };
    },
    live(now) {
      started ??= now;
      const elapsed = now - started;
      depth = folded && duration ? clamp(elapsed / gatherMs) : 1;
      // Finish assembling before applying any tilt buffered during Gather.
      // Once caught up, the cell follows the hand one-to-one.
      const weight = folded && duration ? smooth((elapsed - gatherMs) / Math.min(80, duration / 3)) : 1;
      shown = weight < 1 ? slerp(identity, desired, weight) : desired;
      return { ...frame(shown, depth), animating: depth < 1 || (weight < 1 && distance(shown, desired) > 1e-6) };
    },
    finish(endpoint, command) {
      if (!duration) return null;
      const accepted = !!endpoint;
      let target = accepted ? cellPose(axes, endpoint) : identity;
      if (typeof command?.action === 'string' && command.action.endsWith('-180')) target = multiply(target, target);
      const landing = accepted && path ? path.landing(basisFor(target), command.next.board) : null;
      const gather = accepted && folded ? (1 - depth) * gatherSpan : 0;
      const twist = distance(shown, target) / quarter;
      const seat = folded ? (accepted ? 1 : depth) * gatherSpan : 0;
      const span = gather + twist + seat;
      if (span < 1e-7) return null;
      // Continue from the last drawn frame. A fast move may still need
      // part of Gather, while a completed quarter needs only seating.
      return {
        span,
        sample(u) {
          const t = u * span;
          if (t < gather) return frame(identity, depth + t / gatherSpan);
          if (t < gather + twist) {
            const f = smooth((t - gather) / twist);
            return frame(slerp(shown, target, f), 1, landing, f);
          }
          return frame(target, clamp((span - t) / gatherSpan), landing, 1);
        },
      };
    },
  };
}
