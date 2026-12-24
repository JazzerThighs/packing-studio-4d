// Stable IDs are saved per piece. The first seven uniform/dual pairs
// fill the remaining slots after Stack It Up's original six identities.
const platonic = [
  ['tetrahedron', 3, '100'],
  ['cube', 4, '100'],
  ['octahedron', 4, '001'],
  ['dodecahedron', 5, '100'],
  ['icosahedron', 5, '001'],
];
const pairs = [
  ['truncated-tetrahedron', 'triakis-tetrahedron', 3, '110'],
  ['cuboctahedron', 'rhombic-dodecahedron', 4, '010'],
  ['truncated-cube', 'triakis-octahedron', 4, '110'],
  ['truncated-octahedron', 'tetrakis-hexahedron', 4, '011'],
  ['rhombicuboctahedron', 'deltoidal-icositetrahedron', 4, '101'],
  ['snub-cube', 'pentagonal-icositetrahedron', 4, 'snub'],
  ['icosidodecahedron', 'rhombic-triacontahedron', 5, '010'],
  ['truncated-cuboctahedron', 'disdyakis-dodecahedron', 4, '111'],
  ['truncated-dodecahedron', 'triakis-icosahedron', 5, '110'],
  ['truncated-icosahedron', 'pentakis-dodecahedron', 5, '011'],
  ['rhombicosidodecahedron', 'deltoidal-hexecontahedron', 5, '101'],
  ['truncated-icosidodecahedron', 'disdyakis-triacontahedron', 5, '111'],
  ['snub-dodecahedron', 'pentagonal-hexecontahedron', 5, 'snub'],
];
export const solids = Object.create(null);
function register(id, group, spec) {
  solids[id] = { id, group, name: id[0].toUpperCase() + id.slice(1).replaceAll('-', ' '), ...spec };
}
for (const [id, p, seed] of platonic) register(id, 'Platonic', { p, seed });
register('sphere', 'Round', {});
for (const [id, dual, p, seed] of pairs) {
  register(id, 'Archimedean', { p, seed });
  register(dual, 'Catalan', { dualOf: id });
}
export const solidDefaults = Object.freeze([
  ...platonic.map(([id]) => id),
  'sphere',
  ...pairs.slice(0, 7).flatMap(([a, b]) => [a, b]),
]);

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a, b) => a.map((x, i) => x - b[i]);
const mul = (p, s) => p.map((v) => v * s);
const unit = (p) => mul(p, 1 / Math.hypot(...p));
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const eps = 1e-7;

// Reflect a vertex in the three mirrors of [p,3]. A 1 in the
// Wythoff symbol gives the same distance to each active mirror.
function orbit(p, seed) {
  const c = Math.cos(Math.PI / p),
    s = Math.sqrt(0.75 - c * c);
  const mirrors = [
    [1, 0, 0],
    [-c, s, -0.5],
    [0, 0, 1],
  ];
  let x, y, z;
  if (seed === 'snub') {
    // Keep even reflections only. Make all three two-reflection
    // edge lengths equal for the chiral orbit, with y fixed to 1.
    let lo = 1,
      hi = 2.5;
    for (let i = 0; i < 55; i++) {
      const a = (lo + hi) / 2;
      if ((a * a - 1) ** 2 < 1 + 2 * c * a) lo = a;
      else hi = a;
    }
    x = lo;
    y = 1;
    z = x * x - 1;
  } else [x, y, z] = [...seed].map(Number);
  const points = [unit([x, (y + c * x + 0.5 * z) / s, z])],
    odd = [false];
  for (let i = 0; i < points.length; i++)
    for (const mirror of mirrors) {
      const v = sub(points[i], mul(mirror, 2 * dot(points[i], mirror)));
      if (points.some((q) => dot(q, v) > 1 - 1e-11)) continue;
      if (points.length >= 120) throw Error('Unexpected solid orbit.');
      points.push(v);
      odd.push(!odd[i]);
    }
  const vertices = points.filter((_, i) => seed !== 'snub' || !odd[i]);
  // Put the cube's face normals on the local axes.
  return p === 4 ? vertices.map(([x, y, z]) => [x, (y - z) * Math.SQRT1_2, (y + z) * Math.SQRT1_2]) : vertices;
}

function order(vertices, ids, normal) {
  const center = [0, 1, 2].map((k) => ids.reduce((n, i) => n + vertices[i][k], 0) / ids.length);
  const u = unit(sub(vertices[ids[0]], center)),
    v = cross(normal, u);
  const angle = (i) => {
    const p = sub(vertices[i], center);
    return Math.atan2(dot(p, v), dot(p, u));
  };
  return ids.sort((a, b) => angle(a) - angle(b));
}

// Adjacent pairs of equal-length edges span every face of a convex
// uniform solid. Retain each supporting plane once as a convex polygon.
function uniform(vertices) {
  const faces = [],
    normals = [],
    seen = new Set();
  const edge = Math.min(...vertices.slice(1).map((p) => Math.hypot(...sub(p, vertices[0]))));
  vertices.forEach((p, i) => {
    const near = vertices.filter((q) => Math.abs(Math.hypot(...sub(q, p)) - edge) < eps);
    for (let a = 0; a < near.length; a++)
      for (let b = 0; b < a; b++) {
        let n = unit(cross(sub(near[a], p), sub(near[b], p)));
        if (dot(n, p) < 0) n = mul(n, -1);
        const d = dot(n, p);
        const ids = [];
        for (let k = 0; k < vertices.length; k++) {
          const diff = dot(n, vertices[k]) - d;
          if (diff > eps) {
            ids.length = 0;
            break;
          }
          if (Math.abs(diff) < eps) ids.push(k);
        }
        if (ids.length < 3 || ids[0] !== i || seen.has(String(ids))) continue;
        seen.add(String(ids));
        faces.push(order(vertices, ids, n));
        normals.push(n);
      }
  });
  return { vertices, faces, normals };
}
function dual(source) {
  const vertices = source.faces.map(([id], i) => {
    const n = source.normals[i];
    return mul(n, 1 / dot(n, source.vertices[id]));
  });
  const normals = source.vertices.map(unit);
  const faces = normals.map((n, i) =>
    order(
      vertices,
      source.faces.flatMap((f, k) => (f.includes(i) ? [k] : [])),
      n,
    ),
  );
  return { vertices, faces, normals };
}

// A fixed, shared icosphere. The filled renderer uses the projected
// silhouette for smooth lighting and the actual triangles in wireframe.
function sphere(ico) {
  const vertices = ico.vertices.map(unit),
    faces = [],
    midpoints = new Map();
  const mid = (i, j) => {
    const key = Math.min(i, j) + '/' + Math.max(i, j);
    if (!midpoints.has(key))
      midpoints.set(key, vertices.push(unit(vertices[i].map((v, k) => v + vertices[j][k]))) - 1);
    return midpoints.get(key);
  };
  for (const [a, b, c] of ico.faces) {
    const u = mid(a, b),
      v = mid(b, c),
      w = mid(c, a);
    faces.push([a, u, w], [u, b, v], [w, v, c], [u, v, w]);
  }
  const normals = faces.map(([i, j, k]) =>
    unit(cross(sub(vertices[j], vertices[i]), sub(vertices[k], vertices[i]))),
  );
  return { vertices, faces, normals };
}
const cache = new Map();
export function solidMesh(id) {
  if (cache.has(id)) return cache.get(id);
  const spec = solids[id];
  if (!spec) throw Error('Unknown solid.');
  const raw =
    id === 'sphere'
      ? sphere(solidMesh('icosahedron'))
      : spec.dualOf
        ? dual(solidMesh(spec.dualOf))
        : uniform(orbit(spec.p, spec.seed));
  const extent = id === 'sphere' ? 1 : Math.max(...raw.vertices.flat().map(Math.abs));
  const mesh = { ...raw, vertices: raw.vertices.map((p) => mul(p, 0.455 / extent)) };
  cache.set(id, mesh);
  return mesh;
}

// For a perspective sticker the apparent rim lies on a small circle.
// The kernel of the two image axes gives its normal. With an orthographic
// camera the circle is simply a great circle through the center.
export function sphereRim(center, point, radius, perspectiveAxis) {
  const axes = [0, 1, 2].map((k) => {
    const v = [0, 0, 0];
    v[k] = 0.25;
    return mul(sub(point(v), center), 4 * (1 - 0.25 * (perspectiveAxis?.[k] ?? 0)));
  });
  const x = axes.map((a) => a[0]),
    y = axes.map((a) => a[1]);
  const axis = cross(x, y);
  if (Math.hypot(...axis) < 1e-8) return [];
  const n = unit(axis),
    u = unit(x),
    v = cross(n, u);
  const offset = perspectiveAxis ? radius * radius * dot(n, perspectiveAxis) : 0;
  const r = Math.sqrt(Math.max(0, radius * radius - offset * offset));
  return Array.from({ length: 32 }, (_, i) => {
    const a = (Math.PI * i) / 16;
    return point(n.map((d, k) => offset * d + r * (u[k] * Math.cos(a) + v[k] * Math.sin(a))));
  });
}
