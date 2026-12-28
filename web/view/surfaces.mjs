// A physical split can put a set's units seven columns apart. Build and
// cache each face-connected component in its own local lattice. A distant
// cubie must not introduce cuts into another component's bevels.
function takeComponent(pending) {
  const component = [pending.pop()];
  for (const { xyz } of component) {
    for (let i = pending.length - 1; i >= 0; i--) {
      const p = pending[i].xyz;
      if (xyz.some((v, k) => Math.abs(v - p[k]) === 1 && xyz.every((n, j) => k === j || n === p[j]))) {
        component.push(pending.splice(i, 1)[0]);
      }
    }
  }
  return component;
}
export function* components(items, join, preserveShape = false) {
  const groups = new Map();
  for (const item of items) {
    // During a turn only units that share a rigid transform can stay joined.
    const part = preserveShape && !item.cell ? item.fragment : undefined;
    // Cap both sides where a class filter cuts a joined piece. The exposed
    // face must be a real surface for picking through the ghost.
    const key = join ? [item.owner, item.cell, item.motionPart, part, item.ghost].join('/') : item;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }
  for (const group of groups.values()) {
    const point = (t) => t.lattice || t.pos;
    const origin = point(group[0]);
    const pending = group.map((item) => ({
      item,
      xyz: point(item).map((v, i) => Math.round((v - origin[i]) * 1e6) / 1e6),
    }));
    while (pending.length) {
      const sorted = takeComponent(pending).sort(
        (a, b) => a.xyz[0] - b.xyz[0] || a.xyz[1] - b.xyz[1] || a.xyz[2] - b.xyz[2],
      );
      const points = sorted.map((a) => a.xyz.map((v, i) => v - sorted[0].xyz[i]));
      yield { units: sorted.map((x) => x.item), points };
    }
  }
}

// Blocks extend to the midpoint only on joined sides. At a bend the
// neighbor's cross-section can differ, leaving a narrow exposed strip.
const cache = new Map();
function blockMesh(points, radius) {
  const key = radius + '|' + points.join('|');
  if (cache.has(key)) return cache.get(key);
  const axes = [0, 1, 2],
    signs = [-1, 1];
  const adjacent = points.map((p) =>
    axes.map((k) =>
      signs.map((s) => points.findIndex((q) => q.every((x, j) => x === p[j] + (k === j ? s : 0)))),
    ),
  );
  const limits = adjacent.map((row) =>
    row.map((sides) => sides.map((j, i) => signs[i] * (j < 0 ? radius : 0.5))),
  );
  const meshes = points.map((_, i) => {
    const faces = [];
    for (const a of axes)
      for (const [index, sign] of signs.entries()) {
        const u = (a + 1) % 3,
          v = (a + 2) % 3,
          x = limits[i][u],
          y = limits[i][v];
        function put(l, r, b, t) {
          if (r - l < 1e-8 || t - b < 1e-8) return;
          const corners = [
            [l, b],
            [r, b],
            [r, t],
            [l, t],
          ].map(([s, h]) => {
            const point = [];
            point[a] = limits[i][a][index];
            point[u] = s;
            point[v] = h;
            return point;
          });
          const edges = [
            b === y[0] && adjacent[i][v][0] < 0,
            r === x[1] && adjacent[i][u][1] < 0,
            t === y[1] && adjacent[i][v][1] < 0,
            l === x[0] && adjacent[i][u][0] < 0,
          ];
          faces.push({ a, sign, u, v, corners, edges });
        }
        const j = adjacent[i][a][index];
        if (j < 0) put(...x, ...y);
        else {
          const l = Math.max(x[0], limits[j][u][0]),
            r = Math.min(x[1], limits[j][u][1]);
          put(x[0], l, ...y);
          put(r, x[1], ...y);
          put(l, r, y[0], Math.max(y[0], limits[j][v][0]));
          put(l, r, Math.min(y[1], limits[j][v][1]), y[1]);
        }
      }
    return faces;
  });
  if (cache.size >= 256) cache.delete(cache.keys().next().value);
  cache.set(key, meshes);
  return meshes;
}

export function blockSurfaces(items, radius, join) {
  for (const { units, points } of components(items, join)) {
    const meshes = blockMesh(points, radius);
    const surface = {};
    units.forEach((item, i) => {
      item.surface = surface;
      item.faces = meshes[i];
    });
  }
}
