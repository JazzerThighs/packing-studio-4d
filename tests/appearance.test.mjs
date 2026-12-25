import test from 'node:test';
import assert from 'node:assert/strict';
import {
  defaults,
  palettes,
  colorFor,
  cleanSettings,
  pieceStyle,
  copyPieceStyle,
  models,
  projection,
} from '../dist/ui/startup-defaults.mjs';
import { closest, lab, maximize, studioWheel, swatch, wheel } from '../dist/ui/oklab.mjs';
import { fresh, restore } from '../dist/core/workspace.mjs';
import { puzzle } from '../dist/core/geometry.mjs';
import { cells, turns, apply } from '../dist/core/moves.mjs';
import {
  cellGroups,
  model,
  cameras,
  reconstruction,
  piecePreview,
  stickerScene,
  spinCamera,
  camera,
} from '../dist/view/geometry.mjs';
import { motifs, relief, motifNames } from '../dist/view/gameboy.mjs';
import { solidDefaults, solidMesh, solids } from '../dist/view/solids.mjs';
import { blockSurfaces } from '../dist/view/surfaces.mjs';
import { tengenMeshes } from '../dist/view/angular.mjs';
import { enabled, merges } from '../dist/view/outlines.mjs';
import { hitAt } from '../dist/view/paint.mjs';

test('all 32 identity models are closed, outward and normalized, with polar duals', () => {
  const expected = {
    tetrahedron: 4,
    cube: 6,
    octahedron: 8,
    dodecahedron: 12,
    icosahedron: 20,
    sphere: 80,
    'truncated-tetrahedron': 8,
    cuboctahedron: 14,
    'truncated-cube': 14,
    'truncated-octahedron': 14,
    rhombicuboctahedron: 26,
    'snub-cube': 38,
    icosidodecahedron: 32,
    'truncated-cuboctahedron': 26,
    'truncated-dodecahedron': 32,
    'truncated-icosahedron': 32,
    rhombicosidodecahedron: 62,
    'truncated-icosidodecahedron': 62,
    'snub-dodecahedron': 92,
  };
  assert.equal(Object.keys(solids).length, 32);
  assert.equal(new Set(solidDefaults).size, 20);
  for (const { id, dualOf } of Object.values(solids)) {
    const mesh = solidMesh(id);
    const { vertices, faces, normals } = mesh;
    assert.equal(mesh, solidMesh(id));
    assert.equal(faces.length, dualOf ? solidMesh(dualOf).vertices.length : expected[id], id);
    if (dualOf) assert.equal(vertices.length, solidMesh(dualOf).faces.length);
    assert(Math.max(...vertices.flat().map(Math.abs)) <= 0.455001);
    const edges = new Set();
    faces.forEach((f, i) => {
      const a = vertices[f[0]],
        u = vertices[f[1]].map((v, k) => v - a[k]),
        v = vertices[f[2]].map((v, k) => v - a[k]);
      const cross = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      for (const p of [a, normals[i]]) assert(cross.reduce((s, x, j) => s + x * p[j], 0) > 0, id);
      f.forEach((x, k) => {
        const key = [x, f[(k + 1) % f.length]].join('/');
        assert(!edges.has(key), id);
        edges.add(key);
      });
    });
    for (const edge of edges) assert(edges.has(edge.split('/').reverse().join('/')), id);
    assert.equal(vertices.length - edges.size / 2 + faces.length, 2, id);
  }
});

test('solid assignments support repeats, independent profiles and slot repair', () => {
  const settings = defaults();
  settings.explorer.solids.fill('sphere');
  settings.start.solids[3] = 'snub-dodecahedron';
  settings.start.solids[5] = 'invalid';
  delete settings.target.solids;
  const clean = cleanSettings(settings);
  assert(clean.explorer.solids.every((x) => x === 'sphere'));
  assert.equal(clean.start.solids[3], 'snub-dodecahedron');
  assert.equal(clean.start.solids[5], solidDefaults[5]);
  assert.deepEqual(clean.target.solids, solidDefaults);
});

test('Studio is a constant-chroma, 18-degree OKLab wheel after sRGB quantization', () => {
  const red = lab('#ff0000');
  for (const [i, n] of [0.62795536, 0.22486306, 0.1258463].entries()) assert(Math.abs(red[i] - n) < 1e-7);
  const colors = wheel();
  assert.deepEqual(palettes.studio, colors);
  assert.equal(new Set(colors).size, 20);
  for (const [i, c] of colors.entries()) {
    const [l, a, b] = lab(c),
      h = (Math.atan2(b, a) * 180) / Math.PI;
    assert(Math.abs(l - 0.74) < 0.002);
    assert(Math.abs(Math.hypot(a, b) - 0.115) < 0.002);
    assert(Math.abs(((h - studioWheel.hue - 18 * i + 900) % 360) - 180) < 0.65);
    assert.equal(swatch(l, Math.hypot(a, b), h), c);
    assert.equal(colorFor(defaults().start, i), c);
  }
});

test('maximize the worst OKLab separation, preserving kept colors and the original preset', () => {
  const colors = wheel(),
    optimized = maximize(colors);
  assert(closest(optimized).distance > 0.17);
  assert(closest(maximize(optimized)).distance >= closest(optimized).distance);
  assert(closest(optimized).distance > 4 * closest(colors).distance);
  assert.deepEqual(colors, wheel());
  const locks = colors.map((_, i) => i === 0 || i === 10);
  colors[0] = '#4455ee';
  const locked = maximize(colors, locks);
  assert.equal(locked[0], colors[0]);
  assert.equal(locked[10], colors[10]);
  assert.equal(new Set(locked).size, 20);
  assert.deepEqual(
    maximize(
      colors,
      colors.map(() => true),
    ),
    colors,
  );
  const repeats = Array(20).fill('#404040');
  assert.equal(new Set(maximize(repeats, locks)).size, 19);
  assert.deepEqual(closest(repeats).pair, [0, 1]);
  const narrow = maximize(colors, [], { ...studioWheel, lightness: 48, spread: 0 });
  assert(narrow.every((c) => Math.abs(lab(c)[0] - 0.48) < 0.003));
});

test('Gameboy pairs alternate independently in piece order, with distinct 3D motifs', () => {
  const kinds = Array(5).fill(['S', 'L', 'D', 'O']).flat();
  const assigned = motifs(kinds);
  assert.equal(assigned.join(''), 'SJFOZLDOSJFOZLDOSJFO');
  assert.deepEqual(motifs([null, 'T', 'B', 'D', null, 'D']), ['loose', 'T', 'B', 'F', 'loose', 'D']);
  assert.equal(motifNames.F, 'Left screw');
  assert.equal(motifNames.D, 'Right screw');
  const meshes = Object.keys(motifNames).map((k) => relief(k));
  assert.equal(new Set(meshes.map((m) => JSON.stringify(m))).size, meshes.length);
  for (const m of meshes) {
    assert(m.verts.some((v) => v[2] > 1));
    assert(m.faces.some((f) => f.tone === 0.75));
    assert(m.faces.every((f) => f.ids.every((i) => m.verts[i]?.every(Number.isFinite))));
  }
});

test('physical units, repeated 4D stickers, the +W tray and reconstructions share the motif', () => {
  const style = defaults().explorer,
    position = fresh().explorer.boards[0].current;
  const pose = model(position);
  assert.deepEqual(model({ ...position, rotation: 73 }).patterns, pose.patterns);
  const { items, tray } = stickerScene(pose, 1, cameras(style), style);
  const mini = pose.T.flatMap((g, i) => reconstruction(g, i, pose.patterns[i]).items);
  for (const item of [...items, ...tray, ...pose.items, ...mini]) {
    assert(item.pattern);
    assert.equal(item.pattern, pose.patterns[item.owner]);
  }
});

test('block surfaces remove only the covered area and separate motion, owner and cell', () => {
  const items = [
    [0, 0, 0],
    [1, 0, 0],
    [1, 1, 0],
    [4, 0, 0],
  ].map((pos) => ({ pos, owner: 1 }));
  const [left, right, up, far] = items;
  blockSurfaces(items, 0.4, true);
  assert.equal(left.surface, up.surface);
  assert.notEqual(left.surface, far.surface);
  assert.equal(far.faces.length, 6);
  assert(!left.faces.some((f) => f.a === 0 && f.sign === 1));
  const strip = right.faces.find((f) => f.a === 0 && f.sign === -1);
  assert.deepEqual(
    strip.corners.map((p) => p[1]),
    [0.4, 0.5, 0.5, 0.4],
  );
  blockSurfaces(items, 0.5, true);
  assert.equal(right.faces.length, 4);
  for (const key of ['owner', 'motionPart', 'cell']) {
    const pair = [left, right].map((item, i) => ({ ...item, [key]: i }));
    blockSurfaces(pair, 0.5, true);
    assert(pair.every((t) => t.faces.length === 6));
  }
  blockSurfaces(items, 0.4, false);
  assert(items.every((t) => t.faces.length === 6));
});

test('Tengen bevels, size, ring openings and separate controls for projected cells', () => {
  const style = defaults().explorer;
  const items = [
    [0, 0, 0],
    [1, 0, 0],
    [0, 1, 0],
    [1, 1, 0],
  ].map((pos) => ({ pos, owner: 0 }));
  function minHole() {
    return Math.min(
      ...items.flatMap((t) =>
        t.mesh.faces.flatMap((face) =>
          face.map((id) => {
            const [x, y] = t.mesh.vertices[id];
            return Math.max(Math.abs(x + t.pos[0] - 0.5), Math.abs(y + t.pos[1] - 0.5));
          }),
        ),
      ),
    );
  }
  for (const opening of [0, 4, 23, 35, 48]) {
    tengenMeshes(items, { ...style, opening, oRing: !!opening }, true);
    assert(Math.abs(minHole() - opening / 100) < 1e-6);
    for (const t of items)
      for (const f of t.mesh.faces) {
        assert(
          f.length >= 3 &&
            f.every((i) => t.mesh.vertices[i].every((v) => Number.isFinite(v) && Math.abs(v) <= 0.500001)),
        );
      }
  }
  tengenMeshes(items, style, false);
  assert.equal(items[0].mesh.faces.length, 26);
  const first = items[0].mesh;
  tengenMeshes(items, { ...style, bevel: 31, cubieScale: 70 }, false);
  assert.notDeepEqual(items[0].mesh.vertices, first.vertices);
  assert.equal(items[0].meshScale, 0.7);
  const split = items.slice(0, 2).map((t, i) => ({ ...t, lattice: t.pos, cell: i ? '+X' : '-X' }));
  tengenMeshes(split, style, true);
  assert(split.every((t) => t.mesh === first));
  split[1].cell = split[0].cell;
  tengenMeshes(split, style, true);
  assert(split.every((t) => t.mesh.faces.length < 26));
  split[0].motionPart = 'turn';
  tengenMeshes(split, style, true);
  assert(split.every((t) => t.mesh === first));
  split[1].motionPart = 'turn';
  tengenMeshes(split, style, true);
  assert(split.every((t) => t.mesh.faces.length < 26));
  // Bevels are triangles and clipped surfaces can have more than four vertices.
  const hit = {
      poly: [
        [0, 0],
        [5, 0],
        [0, 5],
      ],
    },
    other = {
      poly: [
        [0, 0],
        [5, 0],
        [5, 5],
        [0, 5],
        [-2, 2],
      ],
    };
  assert.equal(hitAt([hit], 1, 1), hit);
  assert.equal(hitAt([hit], 4, 4), undefined);
  assert.equal(hitAt([other], -1, 2), other);
});

// Check the assembled surface in lattice space. The clipping stage can
// subdivide the two sides of a seam differently, so a long edge may have
// two shorter neighbors. Along each line every start needs a matching end.
function checkSurface(items) {
  const joints = [];
  const near = (a, b) =>
    Math.abs(a[0] - b[0]) < 1e-7 && Math.abs(a[1] - b[1]) < 1e-7 && Math.abs(a[2] - b[2]) < 1e-7;
  function joint(p) {
    const found = joints.find((j) => near(j.p, p));
    if (found) return found;
    const j = { p, ends: [] };
    joints.push(j);
    return j;
  }
  function record(j, direction, start) {
    const k = j.ends.findIndex((e) => e.start !== start && near(e.direction, direction));
    if (k < 0) j.ends.push({ direction, start });
    else j.ends.splice(k, 1);
  }
  const diff = (a, b) => a.map((n, i) => n - b[i]);
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  for (const { pos, mesh, meshScale } of items) {
    assert(mesh.faces.length > 0, 'empty unit');
    const vertices = mesh.vertices.map((p) => joint(p.map((v, k) => pos[k] + meshScale * v)));
    for (const face of mesh.faces) {
      const corners = face.map((id) => vertices[id]);
      const [a, b, c] = corners;
      // paint.normalOf takes its normal from the first three points.
      const normal = cross(diff(b.p, a.p), diff(c.p, a.p));
      assert(Math.hypot(...normal) > 1e-10, 'face lost during backface culling');
      for (let i = 0; i < corners.length; i++) {
        const a = corners[i],
          b = corners[(i + 1) % corners.length];
        const edge = diff(b.p, a.p),
          length = Math.hypot(...edge);
        assert(length > 1e-7, 'collapsed edge');
        const sign = Math.sign(edge.find((v) => Math.abs(v) > 1e-7));
        const direction = edge.map((v) => (sign * v) / length);
        record(a, direction, true);
        record(b, direction, false);
      }
    }
  }
  const gap = joints.find((j) => j.ends.length);
  assert(!gap, 'unpaired surface edge at ' + gap?.p);
}

test('Tengen surfaces close across physical splits, solid shapes and small projected bevels', () => {
  const style = defaults().explorer;
  const seen = new Set();
  function verify(points, settings = style, size = 100) {
    const origin = points.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2])[0];
    const coordinates = points
      .map((p) => p.map((v, i) => v - origin[i]).join(','))
      .sort()
      .join('|');
    const key = [coordinates, settings.bevel, settings.cubieScale, size].join('/');
    if (seen.has(key)) return;
    seen.add(key);
    const items = points.map((pos) => ({ pos, owner: 0, radius: size / 200 }));
    tengenMeshes(items, settings, true);
    try {
      checkSurface(items);
    } catch (e) {
      e.message += ' in ' + key;
      throw e;
    }
  }
  // Every placement in each of the sixteen physical layouts. Deduplicate
  // translations and permutations, but keep orientations and distant splits.
  for (const g of puzzle.all) {
    for (const board of puzzle.boards) verify(g.map((id) => board.xyz[id]));
    verify(reconstruction(g, 0).items.map((t) => t.pos));
  }
  const zigzag = [
    [0, 0, 0],
    [0, 0, 1],
    [1, 0, 1],
    [1, 0, 2],
  ];
  verify(zigzag, { ...style, bevel: 41, cubieScale: 73 }, 79);
  const screw = [
    [0, 0, 0],
    [0, 0, 1],
    [0, 1, 1],
    [1, 0, 0],
  ];
  verify(screw, { ...style, bevel: 41, cubieScale: 65 }, 99);
  // At this bevel a corner at the junction is just 0.0002 units wide.
  verify(
    [
      [0, 0, 0],
      [0, 1, 0],
      [1, 0, 0],
      [1, 0, 1],
    ],
    { ...style, bevel: 30, cubieScale: 73 },
  );
});

test('cell labels use the 27 displayed units of each signed cell, including shared and split units', () => {
  const position = fresh().explorer.boards[0].current;
  for (const board of puzzle.boards.keys()) {
    const pose = model({ ...position, board, rotation: 73 });
    const groups = cellGroups(pose.items);
    assert.equal(groups.length, 8);
    for (const [i, group] of groups.entries()) {
      assert.equal(new Set(group.map((t) => t.j)).size, 27);
      assert(group.every((t) => puzzle.pts[t.j][i >> 1] === (i % 2 ? 1 : -1)));
      assert.equal(group.filter((t) => puzzle.count[t.j] === 1).length, 1);
    }
    for (const t of pose.items)
      assert.equal(groups.filter((group) => group.includes(t)).length, puzzle.count[t.j]);
  }
  const pose = model(position);
  const style = { ...defaults().target, cull: false, xw: 27, yw: -82, zw: 35 };
  const scene = stickerScene(pose, 1, cameras(style), style);
  for (const [i, group] of cellGroups(scene.items).entries()) {
    assert.equal(group.length, 27);
    assert(group.every((t) => t.cell === cells[i]));
    assert.deepEqual(
      group.map((t) => t.j),
      cellGroups(pose.items)[i].map((t) => t.j),
    );
  }
  assert.deepEqual(
    cellGroups(scene.tray).map((group) => group.length),
    [0, 0, 0, 0, 0, 0, 0, 27],
  );
});

test('floating cell label visibility is independent for Explorer, Start A and Target B', () => {
  const settings = defaults();
  assert.equal(typeof settings.explorer.cellLabels, 'boolean');
  assert.equal(settings.start.cellLabels, settings.explorer.cellLabels);
  const restored = cleanSettings({
    explorer: { cellLabels: false },
    start: { cellLabels: false },
    target: { cellLabels: true },
  });
  assert.equal(restored.explorer.cellLabels, false);
  assert.equal(restored.target.cellLabels, true);
  assert.equal(restored.start.cellLabels, false);
  assert.equal(
    cleanSettings({ explorer: { cellLabels: 'false' } }).explorer.cellLabels,
    settings.explorer.cellLabels,
  );
});

test('outline categories and the four merging options retain their separate scopes', () => {
  const s = defaults().explorer;
  const whole = { owner: 1, kind: 'S' },
    loose = { owner: 2, kind: null },
    other = { owner: 3, kind: 'T' };
  assert(!enabled(whole, s) && !enabled(loose, s));
  s.outlineWhole = true;
  assert(enabled(whole, s) && !enabled(loose, s));
  s.outlineFragments = true;
  assert(enabled(loose, s));
  assert(!merges(whole, { ...whole }, s));
  s.wireMergeWhole = true;
  assert(merges(whole, { ...whole }, s));
  assert(!merges(loose, { ...loose }, s));
  s.wireMergeAcross = true;
  assert(!merges(other, whole, s));
  s.wireMergeSet = true;
  assert(merges(loose, { ...loose }, s) && merges(other, whole, s));
  const projected = { ...other, cell: '+Y' };
  assert(!merges(projected, { ...whole, cell: '-Z' }, s));
  s.wireMergeLayers = true;
  assert(merges(projected, { ...whole, cell: '-Z' }, s));
});

test('new Explorer and solver boards use the configured model, projection and cameras', () => {
  const data = fresh();
  for (const [mode, profiles] of [
    ['explorer', ['explorer']],
    ['solver', ['start', 'target']],
  ]) {
    assert.equal(data[mode].blend, Number(data.settings.startView === 'projection'));
    profiles.forEach((key, i) => {
      const style = data.settings[key];
      for (const [, field, , value] of [...models, ...projection]) {
        assert.equal(style[field], value, key + '.' + field);
      }
      assert.deepEqual(data[mode].cameras[i], cameras(style));
    });
  }
});

test('loose piece styles follow each view until separated and survive turning them off', () => {
  const data = defaults();
  for (const [i, key] of ['explorer', 'start', 'target'].entries()) {
    const style = data[key];
    assert.equal(pieceStyle(style, null), style);
    style.intact = 99 - i;
    style.loose = 34 + i;
    style.separateLoose = true;
    style.looseStyle = copyPieceStyle(style);
    Object.assign(style.looseStyle, {
      modelShape: 'solids',
      solidColor: '#aabbcc',
      solidMode: 'uniform',
      shader: 'glass',
      outlineWidth: 2 + i,
    });
    style.looseStyle.solids[3] = 'sphere';
    assert.notEqual(style.solids[3], style.looseStyle.solids[3]);
    assert.equal(pieceStyle(style, 'L'), style);
    assert.equal(pieceStyle(style, null), style.looseStyle);
    assert.equal(colorFor(style, 0, null), '#aabbcc');
    assert.notEqual(colorFor(style, 0, 'L'), '#aabbcc');
  }
  data.demoHighlight = false;
  data.keepView = true;
  data.target.separateLoose = false;
  const restored = cleanSettings(JSON.parse(JSON.stringify(data)));
  assert.deepEqual(restored, data);
  assert.equal(pieceStyle(restored.target, null), restored.target);
  restored.target.separateLoose = true;
  assert.equal(pieceStyle(restored.target, null).shader, 'glass');
  const invalid = cleanSettings({
    explorer: {
      modelShape: 'blocks',
      separateLoose: true,
      looseStyle: { modelShape: 'invalid', cubieScale: -5, solids: ['fake'] },
    },
  });
  assert.deepEqual(invalid.explorer.looseStyle, copyPieceStyle(invalid.explorer));
});

test('loose previews preserve the four physical positions and use the same style as projected stickers', () => {
  const position = fresh().explorer.boards[0].current;
  let pose;
  for (const turn of turns) {
    pose = model(apply(position, turn.id));
    if (pose.kinds.includes(null)) break;
  }
  const owner = pose.kinds.indexOf(null);
  assert(owner >= 0);
  const preview = piecePreview(pose, owner);
  assert.equal(preview.axes, null);
  const relative = (items) => items.map(({ pos }) => pos.map((x, i) => x - items[0].pos[i]));
  assert.deepEqual(relative(preview.items), relative(pose.items.filter((t) => t.owner === owner)));
  assert.deepEqual(
    preview.items.map((t) => t.j),
    pose.T[owner],
  );
  const style = defaults().explorer;
  style.separateLoose = true;
  style.modelShape = 'angular';
  style.looseStyle = { ...copyPieceStyle(style), modelShape: 'solids' };
  const scene = stickerScene(pose, 1, cameras(style), style);
  for (const t of [...scene.items, ...scene.tray, ...preview.items]) {
    const loose = pose.kinds[t.owner] === null;
    assert.equal(pieceStyle(style, t.kind).modelShape, loose ? 'solids' : 'angular');
    if (t.vertex) assert.equal(!!t.perspectiveAxis, loose);
  }
});

test('Demo spins around the longer screen axis after an orbit or resize', () => {
  let view = camera(37, 25);
  for (const [width, height, axis] of [
    [800, 440, 0],
    [330, 620, 1],
    [400, 400, 0],
  ]) {
    const next = spinCamera(view, width, height, Math.PI / 3);
    assert.deepEqual(
      next.map((v) => v[axis]),
      view.map((v) => v[axis]),
    );
    assert.notDeepEqual(
      next.map((v) => v[1 - axis]),
      view.map((v) => v[1 - axis]),
    );
    assert(next.every((v) => Math.abs(Math.hypot(...v) - 1) < 1e-10));
    view = next;
  }
});

test('appearance settings round-trip independently, legacy colors survive and invalid values fall back', () => {
  const data = fresh();
  const style = data.settings.explorer;
  Object.assign(style, {
    palette: 'custom',
    modelShape: 'blocks',
    opening: 29,
    bevel: 11,
    wireMergeAcross: true,
    wireMergeSet: true,
    outlineWhole: true,
    chroma: 120,
  });
  style.colors[4] = '#cc33ab';
  style.keepColors[4] = true;
  data.settings.target.modelShape = 'gameboy';
  const reloaded = restore(JSON.parse(JSON.stringify(data))).settings;
  assert.deepEqual(reloaded, data.settings);
  assert.deepEqual(reloaded.start, defaults().start);
  const legacy = cleanSettings({
    explorer: {
      palette: 'custom',
      colors: ['#123456'],
      wireMergeAcross: true,
      modelShape: 'invalid',
      bevel: -10,
      opening: 60,
    },
  });
  assert.equal(colorFor(legacy.explorer, 0), '#123456');
  assert(!legacy.explorer.wireMergeAcross);
  const initial = defaults().explorer;
  assert.equal(legacy.explorer.modelShape, initial.modelShape);
  assert.equal(legacy.explorer.opening, initial.opening);
  assert.equal(legacy.explorer.bevel, initial.bevel);
});
