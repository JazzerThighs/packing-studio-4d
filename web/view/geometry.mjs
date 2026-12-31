import { puzzle as e, physical, manifest } from '../core/geometry.mjs';
import { finSetup, physicalStep } from '../core/physical-controls.mjs';
import { cellName, cells, turns } from '../core/moves.mjs';
import { motifs } from './gameboy.mjs';
import { pieceGeometry, defaultShapeRule, distance2 } from '../core/shapes.mjs';
import { physicalFragments } from './physical-joins.mjs';
import { dock, unfold } from './unfold.mjs';
import { pieceStyle } from '../ui/startup-defaults.mjs';

export const add3 = (p, q) => p.map((v, i) => v + q[i]),
  sub3 = (p, q) => p.map((v, i) => v - q[i]),
  mul3 = (p, k) => p.map((v) => v * k);
export function spin(p, i, j, a) {
  const q = p.slice(),
    s = Math.sin(a),
    c = Math.cos(a);
  q[i] = p[i] * c - p[j] * s;
  q[j] = p[i] * s + p[j] * c;
  return q;
}
export const basis = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ],
  rad = Math.PI / 180;
export const camera = (yaw = 31, pitch = 28) =>
  basis.map((p) => spin(spin(p, 0, 2, yaw * rad), 1, 2, pitch * rad));
export const cameras = (style) => ({
  physical: camera(style.yaw, style.pitch),
  hyper: camera(style.hyaw, style.hpitch),
  zoom: style.zoom,
});
export const project = (p, m) => m.reduce((q, u, i) => add3(q, mul3(u, p[i])), [0, 0, 0]);
export const drag = (cam, x, y) => cam.map((p) => spin(spin(p, 0, 2, -x * 0.009), 1, 2, y * 0.009));
// Rotate in screen coordinates, even after a manual orbit. The longer
// canvas dimension stays fixed and the shorter dimension turns in depth.
export const spinAxis = (width, height) => (width >= height ? 0 : 1);
export function spinCamera(cam, width, height, angle) {
  const sweep = 1 - spinAxis(width, height);
  return cam.map((v) => spin(v, sweep, 2, angle));
}
export const mix = (a, b, k) => a + (b - a) * k;
export const mixPoint = (a, b, k) => a.map((v, i) => mix(v, b[i], k));
export function smooth(t) {
  t = Math.max(0, Math.min(1, t));
  return t * t * (3 - 2 * t);
}
const dims = [0, 1, 2, 3];

// Folded units belong to every incident cell in the displayed frame.
// Once unfolded, each sticker represents just one of those memberships.
export function cellGroups(items) {
  const groups = cells.map(() => []);
  for (const item of items) {
    if (item.cell) groups[cells.indexOf(item.cell)].push(item);
    else {
      const p = e.pts[item.j];
      for (const a of dims) if (p[a]) groups[2 * a + Number(p[a] > 0)].push(item);
    }
  }
  return groups;
}

export function physicalPoint(board, j) {
  const [x, y, z] = board.xyz[j];
  return [x - 3.5, y, z];
}

export function model(s, shapeRule = defaultShapeRule) {
  const board = e.boards[s.board],
    T = e.remap(s.groups, e.rotations[s.rotation]),
    items = [],
    links = [];
  const forms = T.map((g, i) => {
      if (g.length < 4) return { kind: null, points: g.map((j) => e.pts[j]), options: [] };
      const form = pieceGeometry(g, shapeRule, s.interpretations?.[i]);
      // Some tees have three legal crossbars. Use the one that can join
      // on this scaffold if there is an exact match, without changing kind.
      const match = form.alternates?.find(({ points }) =>
        g.every((p, r) =>
          g.every(
            (q, t) => t >= r || distance2(board.xyz[p], board.xyz[q]) === distance2(points[r], points[t]),
          ),
        ),
      );
      return match ? { ...form, ...match } : form;
    }),
    kinds = forms.map((f) => f.kind),
    patterns = motifs(kinds),
    split = [];
  T.forEach((g, owner) => {
    if (!g.length) return;
    if (g.length === 4 && !board.valid.has(e.key(g))) split.push(owner);
    const fragments = physicalFragments(g, board, forms[owner].points);
    g.forEach((j, unit) => {
      items.push({
        j,
        unit,
        owner,
        pos: physicalPoint(board, j),
        kind: kinds[owner],
        pattern: patterns[owner],
        fragment: fragments[unit],
      });
      for (const k of g.slice(unit + 1))
        if (e.edges[j].includes(k) && !board.edges[j].includes(k)) links.push([j, k, owner]);
    });
  });
  return { items, links, T, kinds, forms, patterns, split, board, shapeRule };
}
export function reconstruction(group, owner, pattern, shapeRule, form = pieceGeometry(group, shapeRule)) {
  const { kind, points } = form;
  const axes = dims.filter((k) => points.some((p) => p[k] !== points[0][k]));
  if (!kind) return null;
  const center = axes.map((k) => points.reduce((s, p) => s + p[k] / 4, 0));
  const items = group.map((j, unit) => ({
    j,
    unit,
    owner,
    kind,
    pattern: pattern || motifs([kind])[0],
    pos: [0, 1, 2].map((k) => (k < axes.length ? points[unit][axes[k]] - center[k] : 0)),
  }));
  return { items, axes: axes.map((i) => 'XYZW'[i]).join('') };
}
// A loose set has no single shape to reconstruct. Show its four units in
// their current folded positions, centered without changing their distances.
export function piecePreview(pose, owner) {
  if (pose.kinds[owner])
    return reconstruction(pose.T[owner], owner, pose.patterns[owner], pose.shapeRule, pose.forms[owner]);
  const items = pose.items.filter((item) => item.owner === owner);
  const center = [0, 1, 2].map((k) => {
    const coords = items.map(({ pos }) => pos[k]);
    return (Math.min(...coords) + Math.max(...coords)) / 2;
  });
  return {
    items: items.map(({ j, unit, kind, pattern, pos, fragment }) => ({
      j,
      unit,
      owner,
      fragment,
      kind,
      pattern,
      pos: sub3(pos, center),
    })),
    axes: null,
  };
}
export function orient(v, style) {
  for (const [i, k] of ['xw', 'yw', 'zw'].entries()) if (style[k]) v = spin(v, i, 3, style[k] * rad);
  return v;
}
export function perspective(p, style) {
  const v = orient(p, style);
  return mul3(v.slice(0, 3), style.distance / Math.max(0.1, style.distance - v[3]));
}
export function stickerPoint(p, a, style) {
  const v = p.slice();
  v[a] = Math.sign(v[a]) * style.spread;
  return v;
}
// Turn paths for signed-cell quarter-turns, physical half-turns and regrips.
export function inferMotion(before, after) {
  const perm = [];
  before.items.forEach((item, i) => (perm[item.j] = after.items[i].j));
  const n = perm.filter((j, i) => j !== i).length;
  if (!n) return null;
  for (const t of turns) if (t.map.every((j, i) => j === perm[i])) return t;
  const first = perm.findIndex((v, k) => k !== v);
  const axis =
    n === 72 ? -1 : dims.find((a) => perm.every((v, k) => k === v || e.pts[k][a] === e.pts[first][a]));
  if (axis === undefined) return null;
  const side = e.pts[first][axis];
  for (const i of dims)
    for (const j of dims)
      if (i < j)
        for (const count of n === 72 ? [1, -1, 2] : [2]) {
          const angle = (count * Math.PI) / 2;
          if (
            perm.every(
              (v, k) =>
                v ===
                (axis < 0 || e.pts[k][axis] === side ? e.id(spin(e.pts[k], i, j, angle).map(Math.round)) : k),
            )
          )
            return { axis, side, i, j, angle };
        }
  return null;
}
// Calculate the exact projection first. A partial fold uses the same sticker
// identities and destinations, with one independent frame per signed cell.
export function stickerScene(source, t, cam, style, motion = null, progress = 0) {
  const items = [],
    tray = [],
    pieces = [];
  // A turn through W exchanges stickers with another cell. The fixed +W
  // inset can dissolve between those two sets while the main view turns.
  const incoming = motion && (motion.i === 3 || motion.j === 3) ? [] : null;
  const settled = dock(t) === 1;
  const spacing = 1 + style.gap / 150;
  for (const item of source.items) {
    const model = pieceStyle(style.profiles?.[item.layer] ?? style, item.kind);
    const base = settled ? null : project(mul3(item.pos, spacing), cam.physical);
    const p = e.pts[item.j],
      active =
        motion &&
        (!motion.movingOnly || item.layer === 'active' || item.layer === 'released' ||
          (motion.turnGrid && item.layer === 'grid')) &&
        (motion.axis < 0 ||
          (motion.layers
            ? !!(motion.layers & (1 << (1 - p[motion.axis] * motion.side)))
            : p[motion.axis] === motion.side));
    const rotate = !active ? (v) => v : motion.rotate ?? ((v) => spin(v, motion.i, motion.j, motion.angle * progress));
    if (incoming) {
      const q = active ? spin(p, motion.i, motion.j, motion.angle).map(Math.round) : p;
      if (q[3] === 1) incoming.push({ ...item, facet: 3, cell: 'Outer', pos: q.slice(0, 3) });
    }
    let rank = 0;
    for (const a of dims)
      if (p[a]) {
        const cell = cellName(a, p[a]),
          center = stickerPoint(p, a, style);
        const normal = orient(rotate(dims.map((k) => +(k === a) * p[a])), style);
        const local = [0, 1, 2].map((k) => (k === a ? 3 : k));
        const visible = style.cull ? 1 - smooth((normal[3] - 0.36) / 0.14) : 1;
        if (a === 3 && p[a] > 0) {
          // The +W inset has its own XYZ camera. Rotate both the centers and
          // their local axes, keeping joined surfaces in the source lattice.
          const lattice = p.slice(0, 3);
          const tile = { ...item, facet: a, cell, pos: lattice };
          if (active && (motion.rotateTray || (motion.i !== 3 && motion.j !== 3))) {
            const turn = motion.rotateTray ?? rotate;
            tile.lattice = lattice;
            tile.pos = turn(lattice);
            tile.basis = basis.map(turn);
            tile.motionPart = 'turn';
          }
          tray.push(tile);
        }
        const first = rank++ === 0;
        if (settled && visible < 0.001) continue;
        // Camera and puzzle rotations are linear before perspective division.
        // Compute them once per sticker, including its local basis. In particular,
        // a relief vertex never needs a new 4D rotation or trigonometry.
        const lattice = local.map((axis, k) => p[axis] * (k === a ? p[a] : 1));
        function transform(v, lock = false) {
          const q = orient(lock ? v : rotate(v), style);
          return [...project(q.slice(0, 3), cam.hyper), q[3]];
        }
        const origin = transform(center);
        const frame = (fixed) =>
          local.map((axis, k) =>
            transform(
              dims.map((i) => (i === axis ? (k === a ? p[a] : 1) : 0)),
              fixed,
            ),
          );
        const fixed = active && model.modelShape === 'solids' && model.solidFixed;
        const axes = frame(fixed);
        const movingAxes = fixed ? frame(false) : axes;
        function vertex([u, v, w], [x, y, z] = axes) {
          const denom = origin[3] + u * x[3] + v * y[3] + w * z[3];
          const factor = style.distance / Math.max(0.1, style.distance - denom);
          const out = [];
          for (let i = 0; i < 3; i++) {
            out.push((origin[i] + x[i] * u + y[i] * v + z[i] * w) * factor);
          }
          return out;
        }
        const tile = {
          ...item,
          facet: a,
          cell,
          lattice,
          motionPart: active ? 'turn' : '',
          pos: vertex([0, 0, 0]),
          vertex,
          cellVertex: fixed ? (delta) => vertex(delta, movingAxes) : vertex,
          settled,
          // Perspective denominator relative to the sticker center.
          perspectiveAxis:
            model.modelShape === 'solids'
              ? axes.map((row) => row[3] / Math.max(0.1, style.distance - origin[3]))
              : undefined,
          alpha: visible,
          radius: style.size / 200,
          first,
        };
        items.push(tile);
        if (!settled)
          pieces.push({
            tile,
            base,
            axes,
            origin,
            model: model.modelShape,
            index: 2 * a + Number(p[a] > 0),
            normal: [...project(normal.slice(0, 3), cam.hyper), normal[3]],
            visible,
          });
      }
  }
  if (!settled) {
    unfold(pieces, t, cam, style);
    return { items: items.filter((tile) => tile.alpha >= 0.001), tray };
  }
  return { items, tray, incoming };
}

// Keep rigid parts together during regrips. The move table supplies the
// exact endpoints, including which side carries the fins across the puzzle.
function carrySlices(from, to) {
  const carried = to.items.map((item, i) => Math.abs(item.pos[0] - from.items[i].pos[0]) > 4);
  const fin = from.items.findIndex(({ pos }) => pos[1] === 2);
  const drop = carried[fin] ? 2.6 : 1.6;
  return (u) => {
    const lift = smooth(4 * Math.min(u, 1 - u));
    const travel = smooth(2 * u - 0.5);
    return from.items.map((item, i) => {
      const a = item.pos,
        pos = mixPoint(a, to.items[i].pos, travel);
      pos[1] += ((carried[i] ? 4.2 : 0) - drop) * lift;
      return { ...item, pos, lattice: a, motionPart: carried[i] ? 'slice' : 'body' };
    });
  };
}

function finMotion(item, b, flip) {
  const a = item.pos;
  // A flip hinges each corner around the outside of the fin. A slide
  // swings each complete strip over to the next magnetic position.
  const axis = Math.abs(a[1]) === 2 ? 1 : 2;
  const plane = flip ? [1, 2] : [0, axis];
  const pivot = mixPoint(a, b, 0.5);
  const sign = flip ? Math.sign(a[1] * a[2]) * (axis === 1 ? 1 : -1) : -Math.sign((b[0] - a[0]) * a[axis]);
  const local = sub3(a, pivot);
  const motionPart = flip ? 'corner/' + a : 'strip/' + axis + '/' + sign;
  return (u) => {
    const angle = sign * Math.PI * u;
    const pos = add3(pivot, spin(local, ...plane, angle));
    return { ...item, pos, basis: basis.map((v) => spin(v, ...plane, angle)), lattice: a, motionPart };
  };
}

// For a prepared Y or Z gyro, the three-layer and five-layer sections
// counter-rotate. Seat the four edge strips around the corners afterwards.
function sideGyro(item, b, side, cell) {
  const a = item.pos;
  const axis = cell === 'Up' || cell === 'Down' ? 1 : 2;
  const part = a[0] * side < -1 ? -1 : 1;
  const center = [side * (part < 0 ? -2.5 : 1.5), 0, 0];
  const angle = (part * side * (cell === 'Up' || cell === 'Front' ? 1 : -1) * Math.PI) / 2;
  const local = sub3(a, center);
  const arc = (t) => add3(center, spin(local, 0, axis, angle * t));
  const end = arc(1).map((v, i) => (i ? Math.round(v) : Math.round(2 * v) / 2));
  const motionPart = 'gyro/' + part + '/' + sub3(b, end);
  return (u) => {
    const t = smooth(u / 0.6);
    const pos = arc(t);
    pos[0] += part * side * 2 * t * (1 - t);
    if (u > 0.6) {
      pos[0] = mix(end[0], b[0], smooth((u - 0.6) / 0.2));
      for (const i of [1, 2]) pos[i] = mix(end[i], b[i], smooth((u - 0.8) / 0.2));
    }
    return { ...item, pos, basis: basis.map((v) => spin(v, 0, axis, angle * t)), lattice: a, motionPart };
  };
}

export const finPrepTime = 0.3;
const swingTime = 0.6;
export const halfLift = (angle) => 0.65 * Math.sin(angle);

// Translate a hand-controlled angle to the same animation clock used by
// physicalMotion. A small lead-in flips the fins if needed. Seating the
// outside strip is the last part of the snap, after the pointer is up.
export function halfTurnPhase(degrees, flip) {
  if (!degrees) return { degrees: 0, u: 0 };
  const prep = flip ? finPrepTime : 0;
  if (flip && degrees < 6) return { degrees: 0, u: prep * degrees / 6 };
  if (flip && degrees < 12) degrees = (degrees - 6) * 2;
  const inverseSmooth = 0.5 - Math.sin(Math.asin(1 - degrees / 90) / 3);
  return { degrees, u: prep + (1 - prep) * swingTime * inverseSmooth };
}

// The long side of a half turn swings about the inner slice. The outer
// strip and any off-center fin then travel back to their mounting points.
function halfTurn(item, b, pivot, axes, normal, sign, direction) {
  const a = item.pos;
  const local = sub3(a, pivot);
  const shift = b[0] - (pivot[0] - local[0]);
  return (u) => {
    const angle = Math.PI * smooth(u / swingTime);
    const pos = add3(pivot, spin(local, ...axes, angle * direction));
    const seat = smooth((u - swingTime) / (1 - swingTime));
    pos[0] += shift * seat;
    pos[normal] += sign * (halfLift(angle) + Math.abs(shift) * 0.25 * Math.sin(Math.PI * seat));
    return {
      ...item,
      pos,
      basis: basis.map((v) => spin(v, ...axes, angle * direction)),
      lattice: a,
      motionPart: 'half/' + shift,
    };
  };
}

// Both pointing and animation use the displayed scaffold, including after
// the outer slice changes sides. A half turn swings about the inner slice.
export function physicalPivot(board, cell) {
  const { outer } = manifest.raw_configurations[board];
  const x = -outer / 2;
  if (cell === 'Outer') return [outer * 3.5, 0, 0];
  if (cell === 'Left' || cell === 'Right') return [x + (cell === 'Left' ? -2 : 2), 0, 0];
  const index = cells.indexOf(cell);
  const pivot = [x, 0, 0];
  if (index >= 2 && index < 6) pivot[index >> 1] = index % 2 ? 1 : -1;
  return pivot;
}

// Left, Right and Inner each turn a 3×3×3 block. Check X first so a
// neighboring section carries its fins with it. Fins mounted on the
// turning block itself slide radially. Only the two axes in the turn
// plane need the extra half-width of the rotating square.
function blockClearance(item, pivot, axes) {
  const a = item.pos;
  const axis = a.findIndex((v, k) => Math.abs(v - pivot[k]) >= 2);
  if (!axes.includes(axis)) return () => ({ ...item });
  const sign = Math.sign(a[axis] - pivot[axis]);
  const motionPart = 'clear/' + axis + '/' + sign;
  return (u, fin = u) => {
    const angle = (axis === 0 ? u : fin) * Math.PI / 2;
    const pos = a.slice();
    pos[axis] += sign * 1.5 * (Math.cos(angle) + Math.sin(angle) - 1);
    return { ...item, pos, lattice: a, motionPart };
  };
}

// A manual quarter turn spends the first 30° gathering. Scrub the
// eased rotation over the remaining 60° and leave seating for release.
// The ring and snap threshold still measure the full gesture.
export function foldedTurnPhase(degrees) {
  const gather = 30;
  if (degrees < gather) return degrees / (3 * gather);
  return (1 + (degrees - gather) / (90 - gather)) / 3;
}

// Use the same per-frame sampler as a smartcube handoff. A live grip
// bypasses playback, so even a very fast drag can cross every phase.
export function turnPlayback(motion, start = 0, end = 1) {
  if (motion?.clearFins && start === 0 && end === 1) {
    // A side block is already assembled. Open its fins before rotating,
    // hold their maximum clearance, then close them after the turn.
    const span = 1 + 2 * finPrepTime;
    return {
      span,
      sample(t) {
        const u = smooth(t * span - finPrepTime);
        const fin = 0.5 * smooth(Math.min(t, 1 - t) * span / finPrepTime);
        return { motion: () => motion(u, fin), u };
      },
    };
  }
  if (!motion?.folded) return motion;
  // Geometry uses thirds. Assembly and seating each take gatherSpan
  // turn durations. The middle third always takes one, even on release.
  const gather = motion.folded.gatherSpan;
  function clock(u) {
    const twist = Math.max(0, Math.min(1, 3 * u - 1));
    return (3 * u - twist) * gather + twist;
  }
  const from = clock(start), to = clock(end);
  return {
    span: Math.abs(to - from),
    sample(t) {
      const time = mix(from, to, t);
      const twist = Math.max(0, Math.min(1, time - gather));
      return { motion, u: ((time - twist) / gather + twist) / 3 };
    },
  };
}

const plateStops = [0.21, 0.43, 0.8];
const stroke = (t, start, end) => smooth((t - start) / (end - start));

// Up/Down and Front/Back have eight straight strips and a ninth on the
// fins. Center the fin first, then lift the strips into three W layers.
// The lone end strip needs one extra lane to pass over its neighbor.
function gatherStrips(t, pivot, normal, sign, [aligned, raised, closed]) {
  const center = aligned ? stroke(t, 0, aligned) : 1;
  const lift = stroke(t, aligned, raised);
  const close = stroke(t, raised, closed);
  const seat = stroke(t, closed, 1);
  const along = 3 - normal;
  return ({ pos, local }) => {
    const fin = !local[0] && !local[normal];
    const end = !local[0] && local[normal] === sign;
    const p = pos.slice();
    p[0] = mix(pos[0], pivot[0] + local[0], fin ? center : close);
    p[normal] = mix(pos[normal], pivot[normal] + local[normal], lift);
    if (end) p[normal] += sign * (lift - seat);
    // On the transverse fin the two corners start one step too far out.
    if (fin) p[along] = mix(pos[along], local[along], close);
    return p;
  };
}

// Outer consists of three YZ plates. Its middle plate starts beyond one
// of the other two. Clear the fin frame if attached, carry the middle
// plate over the body, then bring both end plates in together.
function gatherPlates(t, pivot, normal, outer, trapped) {
  const [free, raised, level] = plateStops;
  const out = trapped ? stroke(t, 0, free) * outer : 0;
  const lift = stroke(t, trapped ? free : 0, raised);
  const cross = stroke(t, raised, 0.67);
  // Start the pair once the passing plate is clear of the nearer end.
  const raise = stroke(t, 0.58, level);
  const close = stroke(t, level, 1);
  return ({ pos, local }) => {
    const p = pos.slice();
    const middle = !local[0];
    p[0] = mix(pos[0] + (middle ? out : 0), pivot[0] + local[0], middle ? cross : close);
    p[normal] += pivot[normal] * (middle ? lift : raise);
    return p;
  };
}

// Compare the projected Outer cube with the remaining slots. The edges of
// both silhouettes run along the three projected axes. Perpendicular to
// any one edge, two cubie widths separate a 3-wide cube and a single slot.
function outerLane(board, pivot, cam) {
  const normals = [];
  for (const [x, y] of cam) {
    const n = cam.map(([a, b]) => a * y - b * x);
    const width = Math.abs(n[0]) + Math.abs(n[1]) + Math.abs(n[2]);
    if (width > 1e-8) normals.push(mul3(n, 1 / width));
  }
  const body = e.pts.flatMap((p, j) => p[3] === 1 ? [] : [physicalPoint(e.boards[board], j)]);
  let best;
  for (const normal of [1, 2]) for (const sign of [1, -1]) {
    const center = pivot.slice();
    center[normal] = sign * 4.15;
    let overlap = 0;
    for (const pos of body) {
      const [x, y, z] = sub3(pos, center);
      const separation = Math.max(...normals.map(([a, b, c]) => Math.abs(a * x + b * y + c * z)));
      overlap += Math.max(0, 2 - separation);
    }
    // Break ties by screen separation, then prefer the nearer side.
    const depth = sign * cam[normal][2];
    if (!best || overlap < best.overlap - 1e-8 ||
        (Math.abs(overlap - best.overlap) < 1e-8 &&
          (Math.abs(depth) < Math.abs(best.depth) || (Math.abs(depth) === Math.abs(best.depth) && depth > best.depth))))
      best = { normal, center, overlap, depth };
  }
  return best;
}

// The approach to an assembled cell is independent of the eventual
// turn. Bluetooth can start it before the player has chosen an axis.
function assembly(board, from, axis, side, cam) {
  const { outer, middle } = manifest.raw_configurations[board];
  const plates = axis === 3;
  const trapped = plates && Math.abs(middle) === 2;
  const inner = physicalPivot(board, 'Inner');
  const { normal, center: pivot } = plates ? outerLane(board, inner, cam) : { normal: axis, center: inner };
  if (!plates) pivot[normal] = side * 2.15;
  // Give each two-slot slide its own time before the usual lift, close
  // and seat. Centered fins start lifting immediately.
  const slide = plates ? 0 : 0.45 * Math.abs(middle);
  const gatherSpan = 1 + slide;
  const stops = plates ? plateStops : [0, 0.38, 0.8].map((t) => (slide + t) / gatherSpan);
  function slot({ j, pos }) {
    const p = e.pts[j];
    const local = p.slice(0, 3);
    if (!plates) local[axis] = side * p[3];
    return { pos, local, part: 'fold/' + sub3(pos, local) };
  }
  const slots = from.items.map((item) => e.pts[item.j][axis] === side ? slot(item) : null);
  const assemble = (t) =>
    plates ? gatherPlates(t, pivot, normal, outer, trapped) : gatherStrips(t, pivot, normal, side, stops);
  const points = from.items.map((item) => item.pos);
  for (const t of stops) {
    const gather = assemble(t);
    for (const strip of slots) if (strip) points.push(gather(strip));
  }
  const ready = trapped ? 0.28 : Math.min(0.53, stops[1]);
  return { slot, slots, assemble, bounds: { points, pivot, normal, gatherSpan, ready } };
}

// Assemble, turn as a single cube, then run the same assembly backwards
// from the destination slots. A returning row can be a departing column.
// Only the displayed permutation changes which units share the return trip.
function foldedQuarter(board, from, to, turn, cam) {
  const { axis, side, i } = turn;
  const j = turn.j === 3 ? axis : turn.j;
  const angle = turn.j === 3 ? side * turn.angle : turn.angle;
  const { slot, slots, assemble, bounds } = assembly(board, from, axis, side, cam);
  const { pivot, normal } = bounds;
  const paths = slots.map((start, k) => start && [start, slot(to.items[k])]);
  const lift = i === normal || j === normal ? Math.sign(pivot[normal]) * 1.5 : 0;
  const motion = (u) => {
    const t = 3 * Math.min(u, 1 - u);
    const a = angle * smooth(3 * u - 1);
    const axes = basis.map((v) => spin(v, i, j, a));
    const gather = t < 1 ? assemble(t) : null;
    const center = pivot.slice();
    center[normal] += lift * (Math.cos(a) + Math.abs(Math.sin(a)) - 1);
    return from.items.map((item, k) => {
      if (!paths[k]) return { ...item };
      const lattice = paths[k][0].local;
      const strip = paths[k][u < 0.5 ? 0 : 1];
      const pos = gather ? gather(strip) : add3(center, spin(lattice, i, j, a));
      return { ...item, pos, lattice, basis: axes, motionPart: gather ? strip.part : 'fold' };
    });
  };
  // The extrema of each straight slide and the swept circle of the
  // rotating square give one stable framing target for the whole turn.
  motion.folded = { ...bounds, i, j, lift };
  return motion;
}

// A free rotation can sweep all three axes. The support of an oriented
// 3×3×3 block along a world axis gives the exact extra clearance there.
export function physicalCell(board, source, cell, cam = basis) {
  const axis = cell >> 1, side = cell % 2 ? 1 : -1;
  const block = axis === 0 || cells[cell] === 'Inner';
  const fold = block ? null : assembly(board, source, axis, side, cam);
  const normal = fold?.bounds.normal;
  const pivot = fold?.bounds.pivot ?? physicalPivot(board, cells[cell]);
  const outward = fold && Math.sign(pivot[normal]);
  const slots = source.items.map((item, k) => {
    if (item.layer === 'stack' || e.pts[item.j][axis] !== side) return null;
    return fold ? fold.slots[k] : { local: sub3(item.pos, pivot) };
  });
  // Dock by displayed slot, independent of the destination's piece order.
  // Painter can reorder blanks and Game can deal a new ticket on this move.
  function landing(axes, targetBoard) {
    const target = e.boards[targetBoard];
    const end = slots.map((slot) => {
      if (!slot || !fold) return null;
      const p = project(slot.local, axes).map(Math.round);
      p[3] = axis === 3 ? side : side * p[axis];
      p[axis] = side;
      const j = e.id(p);
      return fold.slot({ j, pos: physicalPoint(target, j) });
    });
    // A restricted half turn can also flip the remaining fins.
    const flip = targetBoard !== board && source.items.map((item, k) => {
      if (slots[k]) return null;
      const pos = physicalPoint(target, item.j);
      return distance2(item.pos, pos) && finMotion(item, pos, true);
    });
    return { end, flip };
  }
  function frame(axes, depth, destination, turn = 0) {
    const extra = basis.map((_, i) => 1.5 * (axes.reduce((s, v) => s + Math.abs(v[i]), 0) - 1));
    const center = pivot.slice();
    if (fold) center[normal] += outward * extra[normal];
    const gather = fold && depth < 1 && fold.assemble(depth);
    return source.items.map((item, k) => {
      const slot = slots[k];
      if (!slot) {
        const flip = destination?.flip?.[k];
        if (flip) return flip(turn);
        if (!block || item.layer === 'stack') return { ...item };
        const d = item.pos.findIndex((v, i) => Math.abs(v - pivot[i]) >= 2);
        if (d < 0 || extra[d] < 1e-9) return { ...item };
        const sign = Math.sign(item.pos[d] - pivot[d]), pos = item.pos.slice();
        pos[d] += sign * extra[d];
        return { ...item, pos, lattice: item.pos, motionPart: 'clear/' + d + '/' + sign };
      }
      const lattice = slot.local;
      const strip = destination?.end[k] ?? slot;
      const pos = gather ? gather(strip) : add3(center, project(lattice, axes));
      return { ...item, pos, lattice, basis: axes, motionPart: gather ? strip.part : 'fold' };
    });
  }
  return { frame, landing, folded: fold && { ...fold.bounds, free: true, lift: outward * 1.5 } };
}

export function physicalMotion(old, from, to, action, cam = basis) {
  // A solver or projection control may request the same turn by its 4D
  // index. Layer 3 alone also turns a single cell, opposite the grip.
  // Use the physical arc whenever the displayed permutation agrees.
  if (typeof action === 'number' || action?.layers === 4) {
    const match = Object.keys(physical.states[old.board]).find((name) =>
      from.items.every((t, i) => physical.maps[name][t.j] === to.items[i].j),
    );
    if (match) action = match;
    else {
      // Callers use both original and displayed IDs. Resolve the actual
      // displayed plane from the complete before/after permutation.
      const turn = inferMotion(from, to);
      if (turn?.map) return foldedQuarter(old.board, from, to, turn, cam);
    }
  }
  const direction = action?.direction ?? 1;
  const command = action;
  action = action?.physical ?? action;
  const [cell, dir] = String(action).split('-');
  const { outer, middle } = manifest.raw_configurations[old.board];
  if (action === 'Transfer' || action === 'Gyro-Left' || action === 'Gyro-Right') return carrySlices(from, to);
  const setup = finSetup(old.board, action);
  if (setup?.length) {
    // Align the fins before a half-turn or side gyro. Direct table commands
    // keep the original scaffold, so reverse the setup on the landing slots.
    // Prepared grips already include the new scaffold in their result.
    const prepare = [],
      restore = [];
    let aligned = old,
      entry = from,
      exit = to;
    for (const step of setup) {
      const next = physicalStep(aligned, step);
      const board = e.boards[next.board];
      const onBoard = (slots) => ({
        board,
        items: from.items.map((item, i) => ({ ...item, pos: physicalPoint(board, slots.items[i].j) })),
      });
      const start = onBoard(from);
      prepare.push(physicalMotion(aligned, entry, start, step));
      if (from.board === to.board) {
        const end = onBoard(to);
        const inverse = { SlideLeft: 'SlideRight', SlideRight: 'SlideLeft' }[step] ?? step;
        restore.unshift(physicalMotion(next, end, exit, inverse));
        exit = end;
      }
      aligned = next;
      entry = start;
    }
    const turn = physicalMotion(aligned, entry, exit, command);
    const pad = restore.length ? 0.25 : finPrepTime;
    const end = restore.length ? 1 - pad : 1;
    function sequence(parts, u) {
      const t = u * parts.length;
      const i = Math.min(Math.floor(t), parts.length - 1);
      return parts[i](t - i);
    }
    return (u) => {
      if (u < pad) return sequence(prepare, u / pad);
      if (restore.length && u > end) return sequence(restore, (u - end) / pad);
      return turn((u - pad) / (end - pad));
    };
  }
  const ready = setup?.length === 0;
  const half = dir === '180' && ready ? cells.indexOf(cell) : -1;
  const axes =
    dir === '180'
      ? cell === 'Up' || cell === 'Down'
        ? [0, 2]
        : [0, 1]
      : dir && /^[XYZ]{2}$/.test(dir)
        ? dir.split('').map((a) => 'XYZ'.indexOf(a))
        : null;
  const pivot = physicalPivot(old.board, cell);
  const block = cell === 'Left' || cell === 'Right' || cell === 'Inner';
  // Only borrow positions from the destination. A joined piece can become
  // loose (or change motif, opacity or model) on landing, including units
  // that never move. Keep every unit in its source style until then.
  const index = cells.indexOf(cell);
  const arcs = from.items.map((item, i) => {
    const a = item.pos,
      b = to.items[i].pos;
    if (cell === 'Gyro' && ready) return sideGyro(item, b, outer, dir);
    if (half >= 0) {
      const normal = half >> 1,
        sign = half % 2 ? 1 : -1;
      if (e.pts[item.j][normal] === sign) return halfTurn(item, b, pivot, axes, normal, sign, direction);
    }
    // A cubie on the rotation axis stays in place but turns with its
    // neighbors. Splitting it off breaks the merged mesh during the turn.
    const rotates =
      axes && (cell === 'Roll' || (index >= 0 && e.pts[item.j][index >> 1] === (index % 2 ? 1 : -1)));
    if (!rotates && block && axes) return blockClearance(item, pivot, axes);
    if (!rotates && a.every((v, k) => v === b[k])) return () => ({ ...item });
    if (action === 'Flip' || action === 'SlideLeft' || action === 'SlideRight')
      return finMotion(item, b, action === 'Flip');
    if (axes) {
      const local = sub3(a, pivot);
      for (const angle of dir === '180' ? [Math.PI] : [Math.PI / 2, -Math.PI / 2]) {
        const arc = (u) => add3(pivot, spin(local, ...axes, angle * u));
        if (Math.hypot(...sub3(arc(1), b)) < 0.001)
          return (u) => ({
            ...item,
            pos: arc(u),
            basis: basis.map((v) => spin(v, ...axes, angle * u)),
            lattice: a,
            motionPart: angle,
          });
      }
    }
    const lift = Math.min(1.6, Math.hypot(...sub3(b, a)) * 0.28) * (a[1] < 0 ? -1 : 1);
    return (u) => ({
      ...item,
      pos: add3(mixPoint(a, b, u), [0, Math.sin(Math.PI * u) * lift, 0]),
      lattice: a,
      motionPart: 'lift/' + [...sub3(b, a), lift].join('/'),
    });
  });
  const motion = (u, fin) => arcs.map((fn) => fn(u, fin));
  motion.clearFins = (cell === 'Left' && middle === -1) || (cell === 'Right' && middle === 1);
  return motion;
}
