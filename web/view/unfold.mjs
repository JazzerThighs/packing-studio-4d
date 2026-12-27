// Unfolding is a function of the slider, including when scrubbed backwards.
// First divide each physical slot, then carry its stickers to separate cells.
// Introduce the projective distortion only after the cell lattices are built.
const ramp = (t, a, b) => {
  const x = Math.max(0, Math.min(1, (t - a) / (b - a)));
  return x * x * (3 - 2 * x);
};
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = ([x, y, z], [u, v, w]) => [y * w - z * v, z * u - x * w, x * v - y * u];
const at = (p, axes, [x, y, z]) => p.map((v, i) => v + x * axes[0][i] + y * axes[1][i] + z * axes[2][i]);
const zero = [0, 0, 0];
const lerp = (a, b, t) => a + (b - a) * t;
const between = (a, b, t) => a.map((x, i) => lerp(x, b[i], t));

// Partition the face of one cubie into non-overlapping boxes. The first
// three coordinates are the cut center, the next three its side lengths.
// At full separation the little cubes have a common scale and their
// centroid is exactly the original cubie center.
const cuts = [
  [],
  [[0, 0, 0, 1, 1, 1]],
  [
    [-0.25, 0, 0, 0.5, 1, 1],
    [0.25, 0, 0, 0.5, 1, 1],
  ],
  [
    [0, -0.25, 0, 1, 0.5, 1],
    [-0.25, 0.25, 0, 0.5, 0.5, 1],
    [0.25, 0.25, 0, 0.5, 0.5, 1],
  ],
  [
    [-0.25, -0.25, 0, 0.5, 0.5, 1],
    [0.25, -0.25, 0, 0.5, 0.5, 1],
    [-0.25, 0.25, 0, 0.5, 0.5, 1],
    [0.25, 0.25, 0, 0.5, 0.5, 1],
  ],
];
// Cut across the face most visible from the physical camera. Looking
// along X, for instance, left and right halves would hide one another.
function partitions(camera) {
  const axes = [0, 1, 2].sort((i, j) => Math.abs(camera[i][2]) - Math.abs(camera[j][2]));
  if (Math.abs(camera[axes[0]][0]) < Math.abs(camera[axes[1]][0])) [axes[0], axes[1]] = [axes[1], axes[0]];
  const order = [0, 1, 2].map((i) => axes.indexOf(i));
  return cuts.map((group, n) =>
    group.map(([x, y, z, ...size]) => {
      const center = [x, y, z],
        slot = [x, n === 3 ? (y < 0 ? -0.3 : 0.15) : y, z];
      return {
        cut: order.map((i) => center[i]),
        slot: order.map((i) => slot[i]),
        widths: order.map((i) => size[i]),
      };
    }),
  );
}
const permutations = (a) =>
  a.length ? a.flatMap((i) => permutations(a.filter((j) => j !== i)).map((rest) => [i, ...rest])) : [[]];
const orders = cuts.map((group) => permutations(group.map((_, i) => i)));

// The sign of a projected facet can be reversed. Reflect an axis of the
// starting cube in that case, then rotate the orthonormal frame along the
// short arc. A linear blend of axes can squash a cube through a plane.
function rotation(from, to) {
  const start = from.slice();
  if (dot(cross(to[0], to[1]), to[2]) < 0) start[2] = start[2].map((x) => -x);
  const m = start.map((a) => to.map((b) => dot(a, b)));
  const angle = Math.acos(Math.max(-1, Math.min(1, (m[0][0] + m[1][1] + m[2][2] - 1) / 2)));
  if (angle < 1e-7) return () => to;
  let axis = [m[2][1] - m[1][2], m[0][2] - m[2][0], m[1][0] - m[0][1]];
  if (Math.PI - angle < 1e-6) {
    // At exactly 180 degrees the skew part vanishes. A column of R+I
    // gives the rotation axis, including when a camera is upside down.
    axis = m.map((row, i) => row.map((v, j) => v + Number(i === j))).sort((a, b) => dot(b, b) - dot(a, a))[0];
  }
  const length = Math.hypot(...axis);
  axis = axis.map((v) => v / length);
  const [x, y, z] = axis;
  const skew = [
    [0, z, -y],
    [-z, 0, x],
    [y, -x, 0],
  ];
  return (t) => {
    if (t <= 0) return start;
    if (t >= 1) return to;
    const c = Math.cos(t * angle),
      s = Math.sin(t * angle);
    return start.map((_, i) =>
      at(
        zero,
        start,
        axis.map((v, j) => c * Number(i === j) + (1 - c) * axis[i] * v + s * skew[i][j]),
      ),
    );
  };
}

// Removing W shortens one direction in the cell. Complete the projected
// basis to an isometry before flight, retaining the final handedness.
function cellFrame(axes, normal, style) {
  const sign = normal[3] * style.distance >= style.spread || normal[3] > 1 - 1e-9 ? 1 : -1;
  const frame = axes.map((row) => row.slice(0, 3).map((v, i) => v - (normal[i] * row[3]) / (sign + normal[3])));
  // A 3×3×3 lattice has no pair of centers separated along a 1:2:4
  // ray (each coordinate can differ by at most two). Choose the signed
  // permutation nearest this camera, then tilt toward it without rolling.
  const order = [0, 1, 2].sort((a, b) => Math.abs(frame[a][2]) - Math.abs(frame[b][2]));
  const depth = frame.map((v, i) => ((v[2] < 0 ? -1 : 1) * 2 ** order.indexOf(i)) / Math.sqrt(21));
  const look = at(zero, frame, depth);
  return frame.map(([x, y, z], i) => {
    const factor = (z + depth[i]) / (1 + look[2]);
    return [x - factor * look[0], y - factor * look[1], depth[i]];
  });
}

const pitch = 0.84;
function staging(cells, style) {
  // Spread cell centers apart in the viewing plane before docking. Keep
  // depth for painting. The culled +W stickers leave toward the tray.
  for (const cell of cells) {
    const n = cell.normal,
      r = Math.hypot(n[0], n[1]);
    const scale = 4.05 / Math.max(0.86, r);
    cell.center = [n[0] * scale, n[1] * scale, 2 * n[2]];
    if (cell.index === 7 && style.tray && cell.visible === 0) cell.center = [4.65, -3.7, 2];
  }
  // An edge-on camera can put six cells on the same line. Break the
  // symmetry of crowded pairs before pushing them apart in the plane.
  const separation = 4 * pitch;
  const nearest = cells.map((a) =>
    Math.min(
      ...cells.map((b) =>
        a === b ? Infinity : Math.hypot(a.center[0] - b.center[0], a.center[1] - b.center[1]),
      ),
    ),
  );
  for (const [i, cell] of cells.entries()) {
    const angle = (((cell.index >> 1) + 0.5) * Math.PI) / 4;
    const side = (cell.index % 2 ? 0.55 : -0.55) * (1 - ramp(nearest[i], 0, separation));
    cell.center[0] += side * Math.cos(angle);
    cell.center[1] += side * Math.sin(angle);
  }
  for (let k = 0; k < 6; k++)
    for (const a of cells)
      for (const b of cells) {
        if (a.index >= b.index) continue;
        let dx = a.center[0] - b.center[0],
          dy = a.center[1] - b.center[1];
        let d = Math.hypot(dx, dy);
        if (d >= separation) continue;
        if (d < 0.001) {
          dx = -0.001;
          dy = 0;
          d = 0.001;
        }
        const push = ((separation - d) * 0.48) / d;
        a.center[0] += dx * push;
        a.center[1] += dy * push;
        b.center[0] -= dx * push;
        b.center[1] -= dy * push;
      }
}

// Use all 1!, 2!, 3! or 4! local assignments. Put the sticker leaving
// to the left on the left of its parent, etc., to avoid crossing siblings.
function assign(group, camera, partitions) {
  const n = group.length;
  const scores = group.map(({ stage, base }) => {
    const delta = [stage[0] - base[0], stage[1] - base[1], 0];
    return partitions[n].map(({ slot }) => dot(delta, at(zero, camera, slot)));
  });
  let best = -Infinity,
    choice;
  for (const order of orders[n]) {
    const score = order.reduce((s, v, i) => s + scores[i][v], 0);
    if (score > best) {
      choice = order;
      best = score;
    }
  }
  group.forEach((s, i) => {
    s.partition = partitions[n][choice[i]];
    s.count = n;
  });
}

// Blend a local affine frame into the final projective frame. One shared
// perspective denominator keeps each face planar, even under a 4D orbit.
function place(p, split, land, style) {
  const { tile, cell, partition, model, origin, axes } = p;
  const solid = model === 'solids' || model === 'gameboy';
  const { widths } = partition;
  const rigid = cell.basis.map((row, i) => {
    const size = lerp(solid ? Math.min(...widths) : widths[i], p.size, split);
    return row.map((v) => v * size);
  });
  const final = tile.pos;
  const center = between(p.center, final, land);
  tile.pos = center;
  tile.radius = lerp(model === 'blocks' ? 0.473 : 0.5, tile.radius, land);
  tile.parent = p.base;
  if (!land) {
    tile.cellVertex = tile.vertex = (delta) => at(center, rigid, delta);
    tile.perspectiveAxis = undefined;
    return;
  }
  const depth = Math.max(0.1, style.distance - origin[3]);
  const perspective = axes.map((row) => (row[3] * land) / depth);
  const frame = rigid.map((row, i) =>
    row.map((v, k) => lerp(v, (style.distance * axes[i][k] + final[k] * axes[i][3]) / depth, land)),
  );
  tile.cellVertex = tile.vertex = (delta) => {
    const denominator = Math.max(0.1 / depth, 1 - dot(perspective, delta));
    const offset = at(zero, frame, delta);
    return center.map((x, i) => x + offset[i] / denominator);
  };
  if (model === 'solids') tile.perspectiveAxis = perspective;
}

// Keep stage changes in one place. The physical camera and zoom stay
// completely still while a cubie comes apart. Both endpoints stay exact.
const open = 0.075,
  seated = 0.95;
export const departure = (t) => ramp(t, 0.25, 0.5);
export const dock = (t) => ramp(t, 0.78, seated);
export const physicalSkin = (t) => 1 - ramp(t, 0, open);
export const joinStickers = (t) => ramp(t, seated, 1);
export const trayOpacity = (t) => ramp(t, 0.58, 0.78);

export function unfold(pieces, t, cam, style) {
  const cells = new Map(),
    groups = new Map();
  for (const p of pieces) {
    const { index, normal, axes, visible, tile } = p;
    if (!cells.has(index)) {
      const frame = cellFrame(axes, normal, style);
      cells.set(index, { index, normal, visible, frame, turn: rotation(cam.physical, frame) });
    }
    p.cell = cells.get(index);
    const id = tile.token ?? tile.j;
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id).push(p);
  }
  staging(
    [...cells.values()].sort((a, b) => a.index - b.index),
    style,
  );
  for (const p of pieces) {
    const { tile, cell } = p;
    p.stage = at(
      cell.center,
      cell.frame,
      tile.lattice.map((x) => x * pitch),
    );
  }
  const parts = partitions(cam.physical);
  for (const group of groups.values()) assign(group, cam.physical, parts);
  const split = ramp(t, open, 0.24),
    land = dock(t);
  for (const cell of cells.values()) {
    // Stagger opposite pairs. Cover most of the distance early, then
    // ease the last tenth into the lattice as the tray comes into view.
    const delay = 0.015 * (cell.index >> 1);
    cell.move = lerp(departure(t - delay), ramp(t, 0.25 + delay, 0.78), 0.1);
    cell.basis = cell.turn(cell.move);
  }
  for (const p of pieces) {
    const { tile, cell, base, partition, count } = p;
    const start = at(base, cam.physical, between(partition.cut, partition.slot, split));
    const move = cell.move;
    // A crossing only changes depth order. Neighbors never steer a sticker.
    p.center = between(start, p.stage, move);
    const flight = 4 * move * (1 - move);
    p.size = lerp(count === 1 ? 0.55 : 0.36, 0.44, move) - 0.065 * flight;
    tile.alpha = lerp(1, cell.visible, ramp(t, 0.5, 0.75));
    tile.move = move;
    place(p, split, land, style);
  }
}
