// Port of Stack It Up's angular-mesh.js. Exact planar CSG of beveled runs.
// Lattice points can span the physical scaffold or one signed 4D cell.
// Preserve per-unit ownership by clipping exterior faces at cell boundaries.
const EPS = 1e-7,
  CELL_INSET = 0.045;
const dot = (a, b) => a.reduce((n, v, k) => n + v * b[k], 0);
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => {
  const n = Math.hypot(...a);
  return a.map((v) => v / n);
};
function clip(poly, plane, inside = true) {
  const out = [],
    sign = inside ? 1 : -1;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i],
      b = poly[(i + 1) % poly.length],
      da = sign * (dot(plane.n, a) - plane.d),
      db = sign * (dot(plane.n, b) - plane.d);
    if (da <= EPS) out.push(a);
    if ((da < -EPS && db > EPS) || (da > EPS && db < -EPS))
      out.push(a.map((v, k) => v + ((b[k] - v) * da) / (da - db)));
  }
  return out;
}
function subtract(poly, planes) {
  let rest = poly;
  const out = [];
  for (const plane of planes) {
    if (rest.length < 3) break;
    const distances = rest.map((p) => dot(plane.n, p) - plane.d);
    if (distances.every((d) => d <= EPS)) continue;
    if (distances.every((d) => d >= -EPS)) {
      out.push(rest);
      return out;
    }
    const outside = clip(rest, plane, false);
    if (outside.length >= 3) out.push(outside);
    rest = clip(rest, plane, true);
  }
  return out;
}

// CSG cuts often split a single flat surface into many triangles. Rejoin
// adjacent faces only when the convex hull covers exactly their combined
// area. This keeps holes open and keeps the outline scan converter convex.
function joinFlatFaces(vertices, faces, normal) {
  if (faces.length === 1) return faces;
  const d = normal.findIndex((v) => Math.abs(v) > EPS);
  const u = (d + 1) % 3,
    v = (d + 2) % 3;
  const sort = (a, b) => vertices[a][u] - vertices[b][u] || vertices[a][v] - vertices[b][v];
  function turn(i, j, k) {
    const a = vertices[i],
      b = vertices[j],
      c = vertices[k];
    return (b[u] - a[u]) * (c[v] - a[v]) - (b[v] - a[v]) * (c[u] - a[u]);
  }
  function halfHull(ids) {
    const row = [];
    for (const id of ids) {
      while (row.length > 1 && turn(row.at(-2), row.at(-1), id) <= 1e-12) row.pop();
      row.push(id);
    }
    row.pop();
    return row;
  }
  function area(poly) {
    let sum = 0;
    for (let i = 2; i < poly.length; i++) sum += turn(poly[0], poly[i - 1], poly[i]);
    return Math.abs(sum);
  }
  for (let i = 0; i < faces.length; i++) {
    for (let j = i + 1; j < faces.length; j++) {
      if (!faces[i].some((id) => faces[j].includes(id))) continue;
      const sorted = [...new Set(faces[i].concat(faces[j]))].sort(sort);
      const hull = halfHull(sorted).concat(halfHull(sorted.reverse()));
      if (hull.length < 3 || Math.abs(area(hull) - area(faces[i]) - area(faces[j])) > 1e-12) continue;
      faces[i] = normal[d] > 0 ? hull : hull.reverse();
      faces.splice(j, 1);
      j = i;
    }
  }
  return faces;
}
function build(cells, scale, style) {
  const occupied = new Set(cells.map(String));
  const runs = [];
  for (const a of cells)
    for (const b of cells) {
      const lo = a,
        hi = b;
      if (lo.some((v, k) => v > hi[k])) continue;
      let valid = true;
      for (let x = lo[0]; x <= hi[0]; x++)
        for (let y = lo[1]; y <= hi[1]; y++)
          for (let z = lo[2]; z <= hi[2]; z++) if (!occupied.has(String([x, y, z]))) valid = false;
      if (valid) runs.push({ lo, hi });
    }
  const maximal = runs.filter(
    (r) => !runs.some((s) => s !== r && r.lo.every((v, k) => s.lo[k] <= v && s.hi[k] >= r.hi[k])),
  );
  let volumes = maximal.map(({ lo, hi }) => ({
    center: lo.map((v, k) => (v + hi[k]) / 2),
    half: lo.map((v, k) => (hi[k] - v) / 2 + (0.5 - CELL_INSET) * scale),
  }));
  if (style.oRing && cells.length === 4) {
    const lo = [0, 1, 2].map((k) => Math.min(...cells.map((i) => i[k]))),
      hi = [0, 1, 2].map((k) => Math.max(...cells.map((i) => i[k])));
    const span = lo.map((v, k) => hi[k] - v),
      axis = span.indexOf(0);
    if (axis >= 0 && span.filter((v) => v === 1).length === 2) {
      const a = (axis + 1) % 3,
        b = (axis + 2) % 3,
        mid = lo.map((v, k) => (v + hi[k]) / 2),
        hole = 0.5 - (0.5 - style.opening / 100) * scale,
        outer = 0.5 + (0.5 - CELL_INSET) * scale;
      volumes = [];
      for (const direction of [a, b])
        for (const side of [-1, 1]) {
          const center = mid.slice(),
            half = Array(3).fill((0.5 - CELL_INSET) * scale);
          center[direction] += (side * (outer + hole)) / 2;
          half[direction] = (outer - hole) / 2;
          half[direction === a ? b : a] = outer;
          volumes.push({ center, half });
        }
    }
  }
  const solids = volumes.map(({ center, half }) => {
    const bevel = Math.min((style.bevel / 100) * scale, Math.min(...half) * 0.9),
      planes = [];
    for (let x = -1; x <= 1; x++)
      for (let y = -1; y <= 1; y++)
        for (let z = -1; z <= 1; z++) {
          const raw = [x, y, z],
            count = raw.filter(Boolean).length;
          if (!count) continue;
          const length = Math.hypot(...raw),
            n = raw.map((v) => v / length);
          planes.push({ n, d: dot(n, center) + (dot(raw.map(Math.abs), half) - (count - 1) * bevel) / length });
        }
    return planes;
  });

  // Weld each coordinate before sorting coplanar points. Rounding a
  // vertex key alone can split a column at a rounding boundary, scrambling
  // the hull or leaving its first three vertices collinear. All units of
  // this component share the same coordinate levels, including at cuts.
  const levels = [[], [], []];
  function coordinate(value, axis) {
    const existing = levels[axis].find((x) => Math.abs(x - value) < EPS);
    if (existing !== undefined) return existing;
    levels[axis].push(value);
    return value;
  }
  const meshes = cells.map(() => ({ vertices: [], index: new Map(), planes: new Map() }));
  function assign(poly, center, mesh, plane) {
    for (let k = 0; k < 3; k++)
      for (const side of [-1, 1]) {
        const n = [0, 0, 0];
        n[k] = side;
        poly = clip(poly, { n, d: side * center[k] + 0.5 });
        if (poly.length < 3) return;
      }
    const face = [];
    for (const point of poly) {
      const xyz = point.map((v, i) => coordinate(v, i) - center[i]);
      const key = xyz.join('/');
      if (!mesh.index.has(key)) mesh.index.set(key, mesh.vertices.push(xyz) - 1);
      const id = mesh.index.get(key);
      if (!face.includes(id)) face.push(id);
    }
    if (face.length < 3) return;
    const [a, b] = face.map((i) => mesh.vertices[i]);
    const tangent = b.map((v, k) => v - a[k]);
    // Measure distance from the first edge. The cross product has units
    // of area, so an absolute length cutoff would erase narrow bevels.
    const areaTolerance = EPS * Math.hypot(...tangent);
    const valid = face.findIndex(
      (id, i) =>
        i >= 2 &&
        Math.hypot(
          ...cross(
            tangent,
            mesh.vertices[id].map((v, k) => v - a[k]),
          ),
        ) > areaTolerance,
    );
    if (valid < 0) return;
    face.splice(1, valid - 2);
    const key = [...plane.n, plane.d].map((x) => Math.round(x / EPS)).join('/');
    if (!mesh.planes.has(key)) mesh.planes.set(key, { normal: plane.n, faces: [] });
    mesh.planes.get(key).faces.push(face);
  }
  solids.forEach((planes, index) =>
    planes.forEach((plane) => {
      const u = unit(cross(plane.n, Math.abs(plane.n[0]) < 0.8 ? [1, 0, 0] : [0, 1, 0])),
        v = cross(plane.n, u),
        { center, half } = volumes[index];
      // Start on the plane above this run's center. The half-diagonal
      // encloses its entire cross section, independent of the board layout.
      const distance = plane.d - dot(plane.n, center),
        r = Math.hypot(...half);
      let poly = [
        [-r, -r],
        [r, -r],
        [r, r],
        [-r, r],
      ].map(([a, b]) => center.map((c, k) => c + plane.n[k] * distance + a * u[k] + b * v[k]));
      for (const bound of planes) poly = clip(poly, bound);
      let parts = poly.length >= 3 ? [poly] : [];
      solids.forEach((other, j) => {
        if (j === index) return;
        // Coincident outward faces belong to one solid, never zero or two.
        if (
          index < j &&
          other.some(
            (p) => Math.abs(p.d - plane.d) < EPS && p.n.every((n, k) => Math.abs(n - plane.n[k]) < EPS),
          )
        )
          return;
        parts = parts.flatMap((p) => subtract(p, other));
      });

      for (const p of parts) cells.forEach((center, i) => assign(p, center, meshes[i], plane));
    }),
  );
  return meshes.map(({ vertices, planes }) => ({
    vertices,
    faces: [...planes.values()].flatMap(({ faces, normal }) => joinFlatFaces(vertices, faces, normal)),
  }));
}

const cache = new Map();
function lookup(points, scale, style) {
  const key = [points.join('|'), scale, style.bevel, style.oRing, style.opening].join(';');
  if (cache.has(key)) return cache.get(key);
  const value = build(points, scale, style);
  if (cache.size >= 384) cache.delete(cache.keys().next().value);
  cache.set(key, value);
  return value;
}
// A physical split can put a set's units seven columns apart. Build and
// cache each face-connected component in its own local lattice. A distant
// cubie must not introduce cuts into another component's bevels.
function takeComponent(pending) {
  const component = [pending.pop()];
  for (const { xyz } of component) {
    for (let i = pending.length - 1; i >= 0; i--) {
      const p = pending[i].xyz;
      if (Math.abs(xyz[0] - p[0]) + Math.abs(xyz[1] - p[1]) + Math.abs(xyz[2] - p[2]) === 1) {
        component.push(pending.splice(i, 1)[0]);
      }
    }
  }
  return component;
}
export function tengenMeshes(items, style, join) {
  const groups = new Map();
  for (const item of items) {
    // During a turn only units that share a rigid transform can stay joined.
    const key = join ? [item.owner, item.cell, item.motionPart].join('/') : item;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }
  for (const group of groups.values()) {
    const point = (t) => t.lattice || t.pos;
    const origin = point(group[0]);
    const scale = (style.cubieScale / 100) * (group[0].radius !== undefined ? group[0].radius * 2 : 1);
    const pending = group.map((item) => ({ item, xyz: point(item).map((v, i) => Math.round(v - origin[i])) }));
    while (pending.length) {
      const sorted = takeComponent(pending).sort(
        (a, b) => a.xyz[0] - b.xyz[0] || a.xyz[1] - b.xyz[1] || a.xyz[2] - b.xyz[2],
      );
      const points = sorted.map((a) => a.xyz.map((v, i) => v - sorted[0].xyz[i]));
      const single = points.length === 1;
      const meshes = lookup(points, single ? 1 : scale, style);
      sorted.forEach(({ item }, i) => {
        item.mesh = meshes[i];
        item.meshScale = single ? scale : 1;
      });
    }
  }
}
