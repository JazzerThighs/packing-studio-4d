import { puzzle as e } from '../core/geometry.mjs';
import { cellName, cells, turns } from '../core/moves.mjs';
import { motifs } from './gameboy.mjs';
import { shape } from '../core/criteria.mjs';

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

export function model(s) {
  const board = e.boards[s.board],
    T = e.remap(s.groups, e.rotations[s.rotation]),
    items = [],
    links = [];
  const kinds = T.map(shape),
    patterns = motifs(kinds),
    split = [];
  T.forEach((g, owner) => {
    if (!board.valid.has(e.key(g))) split.push(owner);
    g.forEach((j, unit) => {
      const [x, y, z] = board.xyz[j];
      items.push({ j, unit, owner, pos: [x - 3.5, y, z], kind: kinds[owner], pattern: patterns[owner] });
      for (const k of g.slice(unit + 1))
        if (e.edges[j].includes(k) && !board.edges[j].includes(k)) links.push([j, k, owner]);
    });
  });
  return { items, links, T, kinds, patterns, split, board };
}
export function reconstruction(group, owner, pattern) {
  const axes = dims.filter((k) => group.some((j) => e.pts[j][k] !== e.pts[group[0]][k]));
  const kind = shape(group);
  if (!kind) return null;
  const center = axes.map((k) => group.reduce((s, j) => s + e.pts[j][k] / 4, 0));
  const items = group.map((j, unit) => ({
    j,
    unit,
    owner,
    kind,
    pattern: pattern || motifs([kind])[0],
    pos: [0, 1, 2].map((k) => (k < axes.length ? e.pts[j][axes[k]] - center[k] : 0)),
  }));
  return { items, axes: axes.map((i) => 'XYZW'[i]).join('') };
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
// Separate each unit into one sticker per incident signed cell, continuously
// interpolating all eight vertices from the folded representation.
export function stickerScene(source, t, cam, style, motion = null, progress = 0) {
  const items = [],
    tray = [],
    mapped = new Map();
  const spacing = 1 + style.gap / 150,
    spread = smooth((t - 0.08) / 0.85),
    peel = smooth(t / 0.29);
  const zoomOut = 1 - 0.17 * Math.sin(t * Math.PI);
  for (const item of source.items) {
    const p = e.pts[item.j],
      active =
        motion &&
        (motion.axis < 0 ||
          (motion.layers
            ? !!(motion.layers & (1 << (1 - p[motion.axis] * motion.side)))
            : p[motion.axis] === motion.side));
    const rotate = (v) => (active ? spin(v, motion.i, motion.j, motion.angle * progress) : v);
    let rank = 0;
    for (const a of dims)
      if (p[a]) {
        const cell = cellName(a, p[a]),
          center = stickerPoint(p, a, style);
        const normal = orient(rotate(dims.map((k) => +(k === a) * p[a])), style);
        const local = [0, 1, 2].map((k) => (k === a ? 3 : k));
        const visible = style.cull ? 1 - smooth((normal[3] - 0.36) / 0.14) : 1;
        if (a === 3 && p[a] > 0) tray.push({ ...item, facet: a, cell, pos: p.slice(0, 3) });
        const first = rank++ === 0;
        const alpha = (first ? 1 : smooth(t / 0.24)) * (1 - (1 - visible) * smooth((t - 0.18) / 0.42));
        if (alpha < 0.001) continue;
        const base = project(mul3(item.pos, spacing), cam.physical);
        const offset = mul3(project(normal.slice(0, 3), cam.hyper), 0.66 * Math.sin(Math.PI * t));
        const radius = mix(0.473, style.size / 200, peel);
        // Camera and puzzle rotations are linear before perspective division.
        // Compute them once per sticker, including its local basis. In particular,
        // a relief vertex never needs a new 4D rotation or trigonometry.
        const lattice = local.map((axis, k) => p[axis] * (k === a ? p[a] : 1));
        function transform(v) {
          const q = orient(rotate(v), style);
          return [...project(q.slice(0, 3), cam.hyper), q[3]];
        }
        const origin = transform(center);
        const [x, y, z] = local.map((axis, k) =>
          transform(dims.map((i) => (i === axis ? (k === a ? p[a] : 1) : 0))),
        );
        function vertex([u, v, w]) {
          const denom = origin[3] + u * x[3] + v * y[3] + w * z[3];
          const factor = style.distance / Math.max(0.1, style.distance - denom);
          const out = [];
          for (let i = 0; i < 3; i++) {
            const end = (origin[i] + x[i] * u + y[i] * v + z[i] * w) * factor;
            const begin = base[i] + cam.physical[0][i] * u + cam.physical[1][i] * v + cam.physical[2][i] * w;
            out.push((mix(begin, end, spread) + offset[i]) * zoomOut);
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
          alpha,
          radius,
          first,
          local,
        };
        items.push(tile);
        mapped.set(item.j + '|' + cell, tile);
      }
  }
  if (!motion && t === 1 && style.merge && style.size === 100) {
    for (const item of items)
      item.joins = item.local.map((axis, k) =>
        [-1, 1].map((s) => {
          const p = e.pts[item.j].slice();
          p[axis] += s * (k === item.facet ? p[item.facet] : 1);
          return mapped.get(e.id(p) + '|' + item.cell)?.owner === item.owner;
        }),
      );
  }
  return { items, tray };
}

export function physicalMotion(old, from, to, action) {
  const [cell, dir] = String(action).split('-');
  const axes =
    dir === '180'
      ? cell === 'Up' || cell === 'Down'
        ? [0, 2]
        : [0, 1]
      : dir && /^[XYZ]{2}$/.test(dir)
        ? dir.split('').map((a) => 'XYZ'.indexOf(a))
        : null;
  const pivot = [(old.board < 8 ? 0.5 : -0.5) + (cell === 'Right' ? 2 : cell === 'Left' ? -2 : 0), 0, 0];
  const arcs = to.items.map((item, i) => {
    const a = from.items[i].pos,
      b = item.pos;
    if (String(a) === String(b)) return () => item;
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
      motionPart: 'lift-' + item.j,
    });
  });
  return (u) => arcs.map((fn) => fn(u));
}
