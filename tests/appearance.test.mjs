import test from 'node:test';
import assert from 'node:assert/strict';
import {
  defaults,
  palettes,
  shapePalette,
  gameDefaults,
  gameLetters,
  colorFor,
  cleanSettings,
  pieceStyle,
  copyPieceStyle,
  models,
  projection,
} from '../dist/ui/startup-defaults.mjs';
import { closest, lab, maximize, studioWheel, swatch, wheel } from '../dist/ui/oklab.mjs';
import { fresh, restore, shapeExample } from '../dist/core/workspace.mjs';
import { puzzle, physical, manifest } from '../dist/core/geometry.mjs';
import { preparedTurn } from '../dist/core/physical-controls.mjs';
import { cells, turns, apply, localPlane, naturalCell } from '../dist/core/moves.mjs';
import {
  basis,
  cellGroups,
  model,
  cameras,
  mul3,
  project,
  sub3,
  reconstruction,
  piecePreview,
  physicalMotion,
  physicalCell,
  turnPlayback,
  stickerScene,
  spinCamera,
  spin,
  rad,
  foldedTurnPhase,
  halfTurnPhase,
  camera,
} from '../dist/view/geometry.mjs';
import { motifs, relief, motifNames } from '../dist/view/gameboy.mjs';
import { solidDefaults, solidMesh, solids } from '../dist/view/solids.mjs';
import { blockSurfaces } from '../dist/view/surfaces.mjs';
import { tengenMeshes } from '../dist/view/angular.mjs';
import { enabled, merges } from '../dist/view/outlines.mjs';
import { foldedTurnView, hitAt } from '../dist/view/paint.mjs';
import { physicalGameScale } from '../dist/view/game-grid.mjs';
import { bulkSections, paintBulkGrid } from '../dist/view/bulk-grid.mjs';
import { pointingCell, turnSurfaces, pickTurn, turnFrame, grabPoint, dragChoice } from '../dist/view/turn-guides.mjs';
import { dragMotion, dragTurn } from '../dist/view/turn-drag.mjs';

test('standard shape colors match the 3D reference and keep screw hands distinct', () => {
  assert.deepEqual(shapePalette, {
    O: '#ffd35c', T: '#bd8cff', J: '#649aff', L: '#ffab5c', S: '#62d9ad', Z: '#ff718d',
    B: '#996633', D: '#505050', F: '#c8c8c8', I: '#26eeee',
  });
  const settings = gameDefaults();
  const expected = ['#ffd35c', '#bd8cff', '#ffab5c', '#62d9ad', '#996633', '#505050', '#c8c8c8', '#26eeee'];
  assert.deepEqual(gameLetters, ['O', 'T', 'J/L', 'S/Z', 'B', 'D', 'F', 'I']);
  for (const profile of [settings.active, settings.stack, settings.released]) {
    if (profile !== settings.released) assert.deepEqual(profile.colors, expected);
    profile.colorBy = 'shape';
    for (const [i, kind] of ['O','T','L','S','B','D','D','I'].entries()) {
      assert.equal(colorFor(profile, i, kind), expected[i]);
      assert.equal(colorFor(profile, i, null, 2), expected[i]);
    }
  }
  const profile = { ...defaults().explorer, colorBy: 'shape' };
  const kinds = ['L','L','S','S','D','D'];
  const letters = motifs(kinds);
  assert.deepEqual(letters, ['J','L','S','Z','F','D']);
  for (const [i, kind] of kinds.entries()) {
    assert.equal(colorFor(profile, i, kind, 3, letters[i]), shapePalette[letters[i]]);
    assert.equal(colorFor(profile, i, null, 3), profile.colors[i]);
  }
});

test('game palette migration preserves edited and locked colors and the released palette', () => {
  const settings = gameDefaults();
  const old = ['#f6d36e','#c898fa','#ffad70','#79d89a','#55dcca','#fc99c9','#a9a0ff','#61d4fd'];
  settings.stack.colors = old.slice();
  settings.active.colors = old.slice();
  settings.active.colors[5] = '#123456';
  const clean = cleanSettings(settings, true);
  assert.deepEqual(clean.stack.colors, gameDefaults().stack.colors);
  assert.deepEqual(clean.active.colors, settings.active.colors);
  assert.deepEqual(clean.released.colors, settings.released.colors);
  settings.stack.keepColors[4] = true;
  assert.deepEqual(cleanSettings(settings, true).stack.colors, old);
});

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

test('bulk boundaries match the physical turn regions in every layout and follow rolls and transfers', () => {
  const sections = (items) => bulkSections(new Map(items.map((t) => [t.j, t])));
  const sample = shapeExample();
  for (const [board, { xyz }] of puzzle.boards.entries()) {
    const state = { ...sample, board, rotation: 73 };
    const row = xyz.flatMap(([x, y, z], j) => !y && !z ? [{ x, cell: naturalCell(state, j) }] : []);
    row.sort((a, b) => a.x - b.x);
    const cuts = row.slice(1).filter(({ cell }, i) => cell !== row[i].cell).map(({ x }) => x - 4);
    const pose = model(state);
    assert.equal(cuts.length, 3);
    assert.deepEqual(sections(pose.items), { cuts, axes: basis });
    const roll = physicalMotion(state, pose, model(apply(state, 'Roll-YZ')), 'Roll-YZ')(0.5);
    assert.notDeepEqual(roll[0].basis, basis);
    assert.deepEqual(sections(roll), { cuts, axes: roll[0].basis });
    const target = model(apply(state, 'Transfer'));
    const transfer = physicalMotion(state, pose, target, 'Transfer');
    assert.equal(sections(transfer(0.5)), null);
    assert.deepEqual(sections(transfer(1)), sections(target.items));
    assert.notDeepEqual(sections(target.items).cuts, cuts);
  }
});

test('bulk lines follow the visible faces and spacing, behind near fins and X-ray markers', () => {
  const points = new Map(model({ ...shapeExample(), board: 0 }).items.map((t) => [t.j, t]));
  const style = defaults().explorer;
  function draw(cam, hits = []) {
    const lines = [];
    const ctx = {
      save() {}, restore() {}, beginPath() {}, stroke() {},
      moveTo(x, y) { lines.push([[x, y]]); },
      lineTo(x, y) { lines.at(-1).push([x, y]); },
    };
    paintBulkGrid(ctx, points, hits, cam, (p) => p, 1.25, style);
    assert.equal(ctx.lineWidth, 1.5);
    assert.equal(ctx.strokeStyle, '#000000');
    assert.equal(ctx.globalAlpha, 1);
    return lines;
  }
  assert.equal(draw(camera(31, 28)).length, 6);
  assert.equal(draw(camera(90, 0)).length, 0);
  const lines = draw(basis);
  assert.deepEqual(lines, [-3.75, 0, 1.25].map((x) => [[x, -1.75], [x, 1.75]]));
  const face = (z, layer) => ({
    t: { center: [0, 0, z], layer },
    poly: [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]],
  });
  assert.deepEqual(draw(basis, [face(-2), face(0, 'active')]), lines);
  const clipped = draw(basis, [face(2)]);
  assert.deepEqual(clipped.slice(1, -1), [[[0, -1.75], [0, -0.5]], [[0, 0.5], [0, 1.75]]]);
  style.xray = true;
  assert.deepEqual(draw(basis, [face(0, 'active'), face(0, 'released')]), clipped);
});

test('turns keep source models through landing and rotate cubies on the cell axis', () => {
  const start = shapeExample();
  const source = model(start);
  for (const action of ['Outer-ZY', 'Left-XZ', 'Roll-YZ', 'Up-180', 'Gyro-Up', 'Transfer']) {
    for (const next of [apply(start, action), preparedTurn(start, action)]) {
      const target = model(next);
      const motion = physicalMotion(start, source, target, action);
      for (const u of [0, 0.2, 0.5, 0.85, 1]) {
        const frame = motion(u);
        for (const [i, item] of frame.entries()) {
          const original = source.items[i];
          for (const key of ['j', 'kind', 'pattern', 'fragment', 'owner', 'unit'])
            assert.equal(item[key], original[key], action + ' changed ' + key);
          assert(!String(item.motionPart).startsWith('lift/'), action);
          if (u === 0 || u === 1)
            assert(Math.hypot(...sub3(item.pos, (u ? target : source).items[i].pos)) < 1e-7, action);
        }
        if (action === 'Outer-ZY' || action === 'Left-XZ') {
          const cell = cells.indexOf(action.split('-')[0]);
          const group = cellGroups(frame)[cell];
          assert.equal(group.length, 27);
          assert(group.every((item) => item.basis && item.motionPart === group[0].motionPart));
        }
      }
    }
  }
});

test('multi-step gyros restore the fins at the landing slots without position jumps', () => {
  // These layouts require a flip followed by a slide or outer transfer.
  for (const board of [0, 8]) {
    const source = { ...shapeExample(), board };
    const before = model(source);
    const motion = physicalMotion(source, before, model(apply(source, 'Gyro-Up')), 'Gyro-Up');
    let last = before.items;
    for (let i = 1; i <= 256; i++) {
      const frame = motion(i / 256);
      assert(
        frame.every((t, j) => Math.hypot(...sub3(t.pos, last[j].pos)) < 1),
        'Jump at frame ' + i,
      );
      last = frame;
    }
  }
});

test('the +W inset follows every projected turn, including exchanges through W', () => {
  const state = shapeExample();
  const source = model(state);
  const style = defaults().explorer;
  const cam = cameras(style);
  for (const turn of turns) {
    const { tray, incoming } = stickerScene(source, 1, cam, style, turn, 1);
    const actual = incoming ?? tray;
    const expected = stickerScene(model(apply(state, turn.id)), 1, cam, style).tray;
    assert.equal(actual.length, 27);
    for (const [i, item] of actual.entries()) {
      assert.equal(item.owner, expected[i].owner);
      assert.equal(item.unit, expected[i].unit);
      assert(Math.hypot(...sub3(item.pos, expected[i].pos)) < 1e-7, turn.name);
    }
    if (turn.cell === cells.indexOf('Outer')) {
      const halfway = stickerScene(source, 1, cam, style, turn, 0.5).tray;
      assert.equal(halfway.filter((t) => Math.hypot(...sub3(t.pos, t.lattice)) > 1e-7).length, 24);
      assert(halfway.every((t) => t.basis));
    }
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

const dot = (a, b) => a.reduce((sum, x, i) => sum + x * b[i], 0);

test('unfolding divides the 80 fixed physical slots into 216 stickers, including the fins', () => {
  const style = { ...defaults().explorer, gap: 30 };
  const position = shapeExample();
  const views = [camera(90, 0), camera(0, 90), camera(0, 0), camera(31, 28)];
  for (const board of puzzle.boards.keys()) {
    const pose = model({ ...position, board });
    const cam = { ...cameras(style), physical: views[board % views.length] };
    for (const t of [0.08, 0.17, 0.24]) {
      const { items } = stickerScene(pose, t, cam, style);
      assert.equal(items.length, 216);
      const groups = Map.groupBy(items, (tile) => tile.j);
      for (const unit of pose.items) {
        const siblings = groups.get(unit.j);
        assert.equal(new Set(siblings.map((tile) => tile.cell)).size, puzzle.count[unit.j]);
        const center = project(mul3(unit.pos, 1 + style.gap / 150), cam.physical);
        for (const tile of siblings) {
          assert.equal(tile.owner, unit.owner);
          assert.equal(tile.unit, unit.unit);
          assert.deepEqual(tile.parent, center);
          // The whole box, not just its center, must fit inside the original cubie.
          for (let k = 0; k < 8; k++) {
            const corner = tile.vertex([k & 1 ? 0.5 : -0.5, k & 2 ? 0.5 : -0.5, k & 4 ? 0.5 : -0.5]);
            const delta = sub3(corner, center);
            assert(cam.physical.every((axis) => Math.abs(dot(delta, axis)) <= 0.50000001));
          }
        }
        if (t === 0.24) {
          for (const [k, x] of center.entries()) {
            const mean = siblings.reduce((sum, tile) => sum + tile.pos[k], 0) / siblings.length;
            assert(Math.abs(mean - x) < 1e-9);
          }
          for (const a of siblings)
            for (const b of siblings) {
              if (a !== b) assert(Math.hypot(a.pos[0] - b.pos[0], a.pos[1] - b.pos[1]) > 0.28);
            }
        }
      }
    }
  }
});

test('unfolding keeps the flying stickers rigid and docks into the exact configured projection', () => {
  const pose = model(shapeExample());
  for (const settings of [
    { modelShape: 'angular', cull: true },
    { modelShape: 'gameboy', hyaw: 180, hpitch: 0, xw: 90, cull: false },
    {
      modelShape: 'solids',
      hyaw: 211,
      hpitch: -30,
      xw: 47,
      yw: 28,
      zw: -40,
      distance: 7,
      spread: 6,
      cull: false,
    },
  ]) {
    const style = { ...defaults().target, ...settings };
    const cam = cameras(style);
    for (const t of [0.25, 0.36, 0.5, 0.66, 0.78]) {
      for (const tile of stickerScene(pose, t, cam, style).items) {
        const axes = basis.map((u) => sub3(tile.vertex(u), tile.pos));
        const size = Math.hypot(...axes[0]);
        assert(size > 0.25 && size < 0.6);
        for (const [k, axis] of axes.entries()) {
          assert(Math.abs(Math.hypot(...axis) - size) < 1e-8);
          assert(Math.abs(dot(axis, axes[(k + 1) % 3])) < 1e-8);
        }
      }
    }
    const approach = stickerScene(pose, 0.95 - 1e-7, cam, style).items;
    const end = stickerScene(pose, 1, cam, style).items;
    assert.equal(approach.length, end.length);
    for (const [i, tile] of end.entries()) {
      const prev = approach[i];
      assert.equal(prev.j, tile.j);
      assert.equal(prev.cell, tile.cell);
      for (const delta of [
        [0, 0, 0],
        [0.5, -0.5, 0.5],
        [-0.5, 0.5, -0.5],
      ]) {
        assert(Math.hypot(...sub3(tile.vertex(delta), prev.vertex(delta))) < 1e-6);
      }
    }
  }
});

test('unfolding keeps each sticker on its own straight path through crossings', () => {
  const pose = model(shapeExample());
  const style = { ...defaults().explorer, cull: false };
  for (const physical of [camera(31, 28), camera(90, 0)]) {
    const cam = { ...cameras(style), physical };
    const sample = (t) => stickerScene(pose, t, cam, style).items;
    const start = sample(0.25);
    const end = sample(0.78);
    let previous = start;
    for (const t of [0.3, 0.35, 0.4, 0.45, 0.5, 0.6, 0.7, 0.78]) {
      const items = sample(t);
      assert.equal(items.length, 216);
      for (const [i, tile] of items.entries()) {
        assert(tile.move >= previous[i].move && tile.move <= 1);
        const expected = start[i].pos.map((x, k) => x + (end[i].pos[k] - x) * tile.move);
        assert(Math.hypot(...sub3(tile.pos, expected)) < 1e-9, `${tile.j} ${tile.cell} at ${t}`);
      }
      previous = items;
    }
  }
});

test('unfolding separates projected centers at halfway and retraces the same path when scrubbed', () => {
  const pose = model(shapeExample());
  const style = {
    ...defaults().explorer,
    gap: 0,
    xw: 0,
    yw: 0,
    zw: 0,
    distance: 10,
    spread: 4.2,
    tray: true,
    cull: true,
  };
  const cam = { physical: camera(31, 28), hyper: camera(40, 32) };
  const sample = (t) => stickerScene(pose, t, cam, style).items.map((tile) => tile.pos);
  const mid = sample(0.5);
  assert.equal(mid.length, 216);
  for (const [i, a] of mid.entries())
    for (const b of mid.slice(0, i)) {
      assert(Math.hypot(a[0] - b[0], a[1] - b[1]) > 0.15);
    }
  assert.equal(sample(1).length, 189);
  assert.deepEqual(sample(0.5), mid);
});

test('unfolding shows all three depth layers before docking, even with a level camera', () => {
  const pose = model(shapeExample());
  const style = { ...defaults().explorer, xw: 0, yw: 0, zw: 0, cull: false };
  for (const hyper of [camera(0, 0), camera(22, 0), camera(90, 90)]) {
    const cam = { ...cameras(style), hyper };
    const groups = cellGroups(stickerScene(pose, 0.78, cam, style).items);
    for (const group of groups) {
      assert.equal(group.length, 27);
      for (const [i, a] of group.entries())
        for (const b of group.slice(0, i)) {
          const [x, y] = sub3(a.pos, b.pos);
          assert(Math.hypot(x, y) > 0.4);
        }
    }
  }
});

test('pointer guides default on and follow each view independently of the labels', () => {
  const settings = cleanSettings({
    explorer: { cellLabels: false, hoverRings: false },
    start: { hoverOutline: false },
  });
  assert.equal(settings.explorer.hoverOutline, true);
  assert.equal(settings.explorer.hoverRings, false);
  assert.equal(settings.start.hoverOutline, false);
  assert.equal(settings.start.hoverRings, true);
  assert.equal(settings.target.hoverOutline, true);
  assert.deepEqual(cleanSettings(settings), settings);
});

test('physical pointer grips follow the actual fin strips and all legal turn planes on every layout', () => {
  const style = defaults().explorer,
    example = shapeExample();
  for (const [board, layout] of puzzle.boards.entries()) {
    const state = { ...example, board, rotation: board };
    const cam = cameras(style);
    const pose = model(state);
    for (const t of pose.items) {
      const cell = pointingCell(state, t, 'physical');
      const [, y, z] = layout.xyz[t.j];
      if (Math.abs(y) === 2) assert.equal(cells[cell], y > 0 ? 'Up' : 'Down');
      if (Math.abs(z) === 2) assert.equal(cells[cell], z > 0 ? 'Front' : 'Back');
      assert.equal(puzzle.pts[t.j][cell >> 1], cell % 2 ? 1 : -1);
      for (const [k, n] of puzzle.pts[t.j].entries()) {
        const pin = k * 2 + Number(n > 0);
        assert.equal(pointingCell(state, t, 'physical', pin), n ? pin : cell);
      }
    }
    for (const [cell, name] of cells.entries()) {
      const frame = turnFrame({ state, cam, style }, cell, 'physical');
      const available = Object.keys(physical.states[board]).filter((a) => a.startsWith(name + '-'));
      const offered = new Set(frame.rings.flatMap((r) => [r.positive, r.negative]));
      assert.deepEqual(offered, new Set(available));
      for (const ring of frame.rings) {
        for (const direction of [-1, 1]) {
          const action = direction > 0 ? ring.positive : ring.negative;
          const next = preparedTurn(state, action);
          if (ring.half) {
            const to = model(next);
            const move = physicalMotion(state, pose, to, { physical: action, direction });
            for (const [t, expected] of [
              [0, pose],
              [1, to],
            ]) {
              for (const [k, item] of move(t).entries())
                assert(Math.hypot(...sub3(item.pos, expected.items[k].pos)) < 1e-7);
            }
          } else {
            // A 90-degree turn must send every unit to its table destination.
            for (const item of cellGroups(pose.items)[cell]) {
              const p = sub3(item.pos, frame.pivot);
              const { i, j } = ring;
              [p[i], p[j]] = [-direction * p[j], direction * p[i]];
              const [x, y, z] = layout.xyz[physical.maps[action][item.j]];
              assert.deepEqual(
                p.map((v, k) => v + frame.pivot[k]),
                [x - 3.5, y, z],
              );
            }
          }
        }
      }
    }
  }
});

test('Left, Right and Inner turns clear adjacent blocks and fins on all 16 layouts', () => {
  const source = { ...shapeExample(), rotation: 73 };
  for (const board of puzzle.boards.keys()) {
    const state = { ...source, board }, pose = model(state);
    const groups = cellGroups(pose.items);
    for (const cell of ['Left', 'Right', 'Inner']) {
      const block = groups[cells.indexOf(cell)];
      const pivot = block.find((t) => puzzle.count[t.j] === 1).pos;
      for (const plane of ['XZ', 'ZX', 'XY', 'YX', 'YZ', 'ZY']) {
        const action = cell + '-' + plane;
        const next = preparedTurn(state, action);
        assert.equal(next.board, board);
        assert.equal(next.rotation, state.rotation);
        assert.deepEqual(physical.maps[action], localPlane(cell, plane).map);
        const motion = physicalMotion(state, pose, model(next), action);
        const [i, j] = [...plane].map((c) => 'XYZ'.indexOf(c));
        for (const u of [0.25, 0.5, 0.75]) {
          const angle = u * Math.PI / 2;
          const extent = 1.5 * (Math.sin(angle) + Math.cos(angle));
          for (const [k, tile] of motion(u).entries()) {
            const original = pose.items[k];
            const p = sub3(tile.pos, pivot);
            if (block.includes(original)) {
              const expected = spin(sub3(original.pos, pivot), i, j, angle);
              assert(Math.hypot(...sub3(p, expected)) < 1e-7);
              continue;
            }
            const label = action + ' on layout ' + board + ' at ' + u;
            assert(p.some((v, axis) => Math.abs(v) - 0.5 >= (axis === i || axis === j ? extent : 1.5) - 1e-7), label);
            const travel = Math.hypot(...sub3(tile.pos, original.pos));
            assert(travel <= extent - 1.5 + 1e-7, label);
            if (Math.abs(original.pos[0] - pivot[0]) >= 2)
              assert(Math.abs(travel - (plane.includes('X') ? extent - 1.5 : 0)) < 1e-7, label);
          }
        }
      }
    }
  }
});

test('unrestricted physical drag previews land on the same slots as the projected quarter turns', () => {
  for (const gaming of [false, true]) {
    assert.equal(cleanSettings({}, gaming).unrestrictedTurns, false);
    assert.equal(cleanSettings({ unrestrictedTurns: true }, gaming).unrestrictedTurns, true);
  }
  const state = { ...shapeExample(), rotation: 73, board: 5 }, pose = model(state);
  const controls = { ...defaults(), unrestrictedTurns: true }, style = controls.explorer;
  const view = { state, controls, style, cam: cameras(style), blend: 0 };
  for (const cell of cells.keys()) {
    const frame = turnFrame(view, cell, 'physical');
    const projected = turnFrame(view, cell, 'projection');
    assert.equal(frame.rings.length, 3);
    for (const ring of frame.rings) {
      assert.equal(ring.half, false);
      assert.deepEqual(ring.setup, []);
      for (const direction of [1, -1]) {
        const key = direction > 0 ? 'positive' : 'negative';
        const action = ring[key], target = turns[projected.rings[ring.axis][key]];
        const preview = dragMotion(view, pose, { action, direction });
        const middle = preview(0.5);
        assert(middle.every((t) => t.pos.every(Number.isFinite)));
        const rotated = basis.map((v) => spin(v, ring.i, ring.j, direction * Math.PI / 4));
        for (const tile of cellGroups(middle)[cell])
          assert(tile.basis.every((v, k) => Math.hypot(...sub3(v, rotated[k])) < 1e-7));
        for (const tile of preview(1)) {
          const [x, y, z] = pose.board.xyz[target.map[tile.j]];
          assert(Math.hypot(...sub3(tile.pos, [x - 3.5, y, z])) < 1e-7, target.name);
        }
      }
    }
  }
});

test('Outer gathers beside the body for either turn plane and the same smartcube grip', () => {
  const source = shapeExample();
  for (const board of puzzle.boards.keys()) {
    const state = { ...source, board, rotation: 0 }, from = model(state);
    for (const [cam, expected] of [[camera(0, 0), 1], [camera(180, 0), 1], [camera(0, 90), 2],
      [camera(0, -90), 2], [camera(0, -15), 1], [camera(0, 105), 2]]) {
      const preview = physicalCell(board, from, 7, cam).folded;
      assert.equal(preview.normal, expected);
      assert(Math.abs(project(preview.pivot, cam)[1]) > 4);
      for (const plane of ['XY', 'YX', 'XZ', 'ZX']) {
        const action = localPlane('Outer', plane).id;
        const motion = physicalMotion(state, from, model(apply(state, action)), action, cam);
        assert.deepEqual(motion.folded.pivot, preview.pivot);
        const center = motion(0.5).find((t) => t.basis && puzzle.count[t.j] === 1);
        assert(Math.abs(center.pos[expected]) >= 4.15);
      }
    }
  }
});

test('displaced fins get a separate slide or clearance without shortening the turn', () => {
  const source = shapeExample();
  for (const [board, { middle }] of manifest.raw_configurations.entries()) {
    const state = { ...source, board, rotation: 0 }, from = model(state);
    const path = (action) => physicalMotion(state, from, model(apply(state, action)), action);
    for (const name of ['Up', 'Down', 'Front', 'Back']) {
      const action = localPlane(name, 'XY').id;
      const motion = path(action), { span, sample } = turnPlayback(motion);
      const gather = 1 + 0.45 * Math.abs(middle);
      assert.equal(span, 2 * gather + 1);
      assert(Math.abs(sample(gather / span).u - 1 / 3) < 1e-7);
      assert(Math.abs(sample((gather + 1) / span).u - 2 / 3) < 1e-7);
      const partial = turnPlayback(motion, 1 / 6, 0);
      assert(Math.abs(partial.span - gather / 2) < 1e-7);
      assert(Math.abs(partial.sample(0).u - 1 / 6) < 1e-7);
      assert.equal(partial.sample(1).u, 0);
      const early = motion(sample(0.2 / span).u);
      const changed = early.filter((t, k) => sub3(t.pos, from.items[k].pos).some((x) => Math.abs(x) > 1e-7));
      if (middle) {
        assert.equal(changed.length, 3);
        assert(changed.every((t) => t.pos[0] !== t.lattice[0] + motion.folded.pivot[0]));
      } else assert(changed.length > 3);
    }
    for (const name of ['Left', 'Right']) {
      const direct = path(name + '-YZ'), motion = turnPlayback(direct);
      const mounted = middle === (name === 'Left' ? -1 : 1);
      if (!mounted) { assert.equal(motion, direct); continue; }
      assert.equal(motion.span, 1.6);
      assert.equal(turnPlayback(direct, 0.25, 1), direct);
      const opening = motion.sample(0.1).motion();
      assert.deepEqual(cellGroups(opening)[cells.indexOf(name)].map(t => t.pos),
        cellGroups(from.items)[cells.indexOf(name)].map(t => t.pos));
      assert(opening.some((t, k) => Math.hypot(...sub3(t.pos, from.items[k].pos)) > 0.01));
    }
  }
});

test('unlocked quarters gather rigid strips, turn together and retrace every layout on undo', () => {
  const source = shapeExample();
  const close = (a, b) => Math.abs(a - b) < 1e-7;
  // One direction per plane. Sample its inverse from the landing pose.
  const extra = turns.filter((t) => !(t.id % 2) &&
    ((t.axis === 1 || t.axis === 2) || (t.cell === 7 && t.i === 0)));
  assert.equal(extra.length, 14);
  for (const board of puzzle.boards.keys()) {
    const state = { ...source, board, rotation: 0 }, from = model(state);
    for (const turn of extra) {
      const next = apply(state, turn.id), to = model(next);
      const forward = physicalMotion(state, from, to, turn.id);
      const reverse = physicalMotion(next, to, from, turn.id ^ 1);
      const moving = cellGroups(from.items)[turn.cell].map((tile) => from.items.indexOf(tile));
      assert.equal(moving.length, 27);
      const fixed = from.items.filter((_, k) => !moving.includes(k));
      const { normal, pivot } = forward.folded;
      const sign = Math.sign(pivot[normal]);
      const edge = Math.max(...fixed.map((tile) => sign * tile.pos[normal])) + 0.5;
      const center = moving.find((k) => puzzle.count[from.items[k].j] === 1);
      for (let step = 0; step <= 30; step++) {
        const u = step / 30, frame = forward(u), back = reverse(1 - u);
        const label = turn.name + ' on layout ' + board + ' at ' + u;
        const home = u < 0.5 ? from : to;
        const strips = new Map();
        for (const [k, tile] of frame.entries()) {
          const p = tile.pos;
          assert(p.every((v, d) => close(v, back[k].pos[d])), label);
          if (!step || step === 30 || !moving.includes(k))
            assert(p.every((v, d) => close(v, home.items[k].pos[d])), label);
          if (!tile.basis) continue;
          if (step >= 10 && step <= 20) {
            // Every center follows the same rigid rotation, with clearance
            // for the full oriented unit cube above the stationary body.
            const local = puzzle.pts[tile.j].slice(0, 3);
            if (turn.axis !== 3) local[normal] = turn.side * puzzle.pts[tile.j][3];
            const delta = project(local, frame[center].basis);
            assert(p.every((v, d) => close(v - frame[center].pos[d], delta[d])), label);
            const half = tile.basis.reduce((r, axis) => r + 0.5 * Math.abs(axis[normal]), 0);
            assert(sign * p[normal] - half >= edge - 1e-7, label);
          } else {
            // During straight slides, no pair of unit boxes may intersect.
            for (const other of frame) {
              if (other === tile) continue;
              const q = other.pos;
              assert(Math.max(Math.abs(p[0] - q[0]), Math.abs(p[1] - q[1]), Math.abs(p[2] - q[2])) >= 1 - 1e-7, label);
            }
            const slot = home.items[k], [x, , , w] = puzzle.pts[slot.j];
            if (!x && !w) continue; // The two transverse fin corners dock separately.
            const key = x + '/' + w;
            const shift = sub3(p, slot.pos);
            if (!strips.has(key)) strips.set(key, shift);
            assert(shift.every((v, d) => close(v, strips.get(key)[d])), label);
          }
        }
      }
    }
  }
});

test('folded grips gather for 30 degrees, then complete the quarter turn in the remaining travel', () => {
  const state = { ...shapeExample(), rotation: 0, board: 0 };
  const from = model(state);
  assert.equal(foldedTurnPhase(0), 0);
  assert.equal(foldedTurnPhase(15), 1 / 6);
  assert.equal(foldedTurnPhase(30), 1 / 3);
  assert.equal(foldedTurnPhase(90), 2 / 3);
  for (const cell of ['Front', 'Up', 'Outer']) {
    const { id } = localPlane(cell, 'XZ');
    const to = model(apply(state, id)), motion = physicalMotion(state, from, to, id);
    for (const [grip, rotation] of [[12, 0], [28, 0], [30, 0], [45, 14.0625], [60, 45], [75, 75.9375], [90, 90]]) {
      const items = motion(foldedTurnPhase(grip));
      const expected = spin(basis[0], 0, 2, rotation * rad);
      for (const tile of cellGroups(items)[cells.indexOf(cell)])
        assert(Math.hypot(...sub3(tile.basis[0], expected)) < 1e-7);
    }
    for (const cam of [camera(), camera(180, 30)]) {
      const base = Math.min(450 / 9.35, 400 / 7.45, physicalGameScale(cam, 450, 400, 1));
      const fit = (u) => foldedTurnView(motion.folded, u, cam, 450, 400, 1, base);
      assert.equal(fit(0).scale, base);
      assert.deepEqual(fit(0), fit(1));
      assert.deepEqual(fit(0.2), fit(0.8));
      assert.deepEqual(fit(0.2), fit(0.5));
      for (let step = 0; step <= 60; step++) {
        const u = step / 60, { scale, offset } = fit(u);
        for (const item of motion(u)) {
          const p = project(item.pos, cam);
          const axes = (item.basis ?? basis).map((v) => project(v, cam));
          for (const d of [0, 1]) {
            const half = axes.reduce((r, v) => r + 0.5 * Math.abs(v[d]), 0);
            assert(Math.abs(p[d] * scale - offset[d]) + half * scale <= (d ? 200 : 225), cell + ' at ' + u);
          }
        }
      }
    }
  }
});

test('folded drags use the latest angle across fast sweeps, reversals and the snap threshold', () => {
  const controls = { ...defaults(), unrestrictedTurns: true };
  const view = { state: shapeExample(), style: controls.explorer, controls, cam: { physical: camera(0, 0) } };
  const frame = turnFrame(view, cells.indexOf('Up'), 'physical');
  const grab = { frame, controls, scale: 100, local: [1.5, 0, 0] };
  for (const d of [90, 15, -60, -27, -28, 0, 30, 90]) {
    const choice = dragTurn(grab, 150 * (Math.cos(d * rad) - 1), -150 * Math.sin(d * rad));
    assert(Math.abs(choice.u - foldedTurnPhase(Math.abs(d))) < 1e-7);
    assert.equal(choice.ready, Math.abs(d) >= controls.snapAngle);
    if (d) assert.equal(choice.direction, Math.sign(d));
  }
});

test('pointer drags follow the local tangent through camera rolls, opposite views and the +W tray', () => {
  const state = shapeExample(),
    style = { ...defaults().explorer, xw: 23, yw: -30, zw: 12, gap: 25 };
  for (const cameraBasis of [camera(31, 28), spinCamera(camera(-152, 24), 640, 420, 1.2)]) {
    const cam = { physical: cameraBasis, hyper: cameraBasis };
    for (const [cell] of cells.entries())
      for (const space of ['physical', 'projection', 'tray']) {
        if (space === 'tray' && cell !== 7) continue;
        const frame = turnFrame({ state, style, cam }, cell, space);
        const p = [0.87, 0.68, 1.26];
        if (space === 'projection')
          assert.deepEqual(
            new Set(frame.rings.flatMap((r) => [r.positive, r.negative])),
            new Set(turns.filter((t) => t.cell === cell).map((t) => t.id)),
          );
        assert.equal(dragChoice(frame, p, 3, 2), null);
        assert.equal(dragChoice(frame, [0, 0, 0], 40, 20), null);
        for (const ring of frame.rings) {
          const { i, j } = ring;
          const q = p.slice();
          q[i] -= p[j] * 1e-5;
          q[j] += p[i] * 1e-5;
          const [x, y] = sub3(frame.point(q), frame.point(p));
          const forward = dragChoice(frame, p, x * 1e7, -y * 1e7);
          const reverse = dragChoice(frame, p, -x * 1e7, y * 1e7);
          assert.equal(forward?.action, ring.positive, space + ' ' + ring.positive);
          assert.equal(reverse?.action, ring.negative, space + ' ' + ring.negative);
          assert.equal(forward.direction, 1);
          assert.equal(reverse.direction, -1);
        }
      }
  }
});

test('the clicked face offers two in-plane axes and the first clear swipe locks one until release', () => {
  const controls = defaults(), state = { ...shapeExample(), board: 0 };
  const style = { ...controls.explorer, gap: 0, xw: 25, yw: -17, zw: 12 };
  const cam = { physical: camera(31, 28), hyper: camera(-152, 24) };
  const view = { state, style, cam, controls };
  const unrestricted = { ...view, controls: { ...controls, faceTurns: false } };
  for (const space of ['physical', 'projection', 'tray']) {
    for (const [cell] of cells.entries()) {
      if (space === 'tray' && cell !== 7) continue;
      const all = turnFrame(view, cell, space).rings;
      for (const face of [0, 1, 2]) {
        const frame = turnFrame(view, cell, space, face);
        assert.deepEqual(turnFrame(unrestricted, cell, space, face).rings, all);
        if (all.length === 1) {
          assert.deepEqual(frame.rings, all);
          continue;
        }
        assert.equal(frame.face, face);
        assert.deepEqual(frame.rings, all.filter((r) => r.axis !== face));
        const local = [0.8, 0.62, 1.32];
        local[face] = 1.44;
        for (const { axis, i, j, positive, negative } of frame.rings) {
          const q = spin(local, i, j, 0.0001);
          q[face] = local[face]; // Swipe along the painted surface.
          const [x, y] = sub3(frame.point(q), frame.point(local));
          const s = 10 / Math.hypot(x, y);
          const grab = { frame, local, scale: 90, controls };
          assert.equal(dragTurn(grab, x * s, -y * s)?.action, positive);
          assert.equal(dragTurn(grab, 8 * y * s, 8 * x * s).axis, axis);
          assert.equal(dragTurn(grab, 0, 0).degrees, 0);
          assert.equal(dragTurn(grab, -x * s, y * s).action, negative);
        }
      }
    }
  }
});

test('turns contact the front of each complete cell across physical layouts, projection and +W', () => {
  const controls = defaults(), state = { ...shapeExample(), board: 0 };
  const style = { ...controls.explorer, gap: 23, cull: false, xw: 25, yw: -17, zw: 12 };
  const cam = { physical: camera(31, 28), hyper: spinCamera(camera(-152, 24), 620, 440, 0.3) };
  const rect = { width: 900, height: 600 }, scale = 60;
  const screen = ([x, y, z]) => [450 + x * scale, 300 - y * scale, z];
  for (const [space, unrestrictedTurns] of [
    ['physical', false], ['physical', true], ['projection', false], ['tray', false],
  ]) {
    const view = { state, style, cam, controls: { ...controls, unrestrictedTurns } };
    const layouts = space === 'physical' ? puzzle.boards.length : 1;
    for (let board = 0; board < layouts; board++) {
      state.board = board;
      const pose = model(state), scene = space === 'physical' ? null : stickerScene(pose, 1, cam, style);
      const tiles = !scene ? pose.items : space === 'tray' ? scene.tray : scene.items;
      for (const [cell, group] of Map.groupBy(tiles, (t) => pointingCell(state, t, space))) {
        const frame = turnFrame(view, cell, space);
        const hits = group.map((t) => {
          const local = space === 'projection' ? t.lattice : sub3(t.pos, frame.pivot);
          return { t: { ...t, screenScale: scale, screen: screen(frame.point(local)) } };
        });
        const surfaces = turnSurfaces(view, space, hits, rect);
        assert.equal(surfaces.length, 6);
        for (const { t } of hits) {
          const [x, y, z] = t.screen;
          const result = pickTurn(view, surfaces, x, y);
          assert.equal(result.cell, cell);
          const [u, v, depth] = screen(frame.point(result.local));
          assert(Math.hypot(u - x, v - y) < 1e-7 && depth > z);
          const { face, local } = result;
          if (frame.rings.length === 1) {
            assert.equal(face, null);
          } else if (space === 'physical') {
            // Three turn axes are also available on thin slices and fin strips.
            // Find the camera-facing edge of the visible slots on the picked axis.
            assert.notEqual(face, null);
            const centers = group.map((tile) => tile.pos[face] - frame.pivot[face]);
            const front = cam.physical[face][2] > 0 ? Math.max(...centers) + 0.5 : Math.min(...centers) - 0.5;
            assert(Math.abs(local[face] - front) < 1e-7,
              `${cells[cell]} layout ${board} on ${'XYZ'[face]} expected ${front}, got ${local[face]}`);
          } else {
            assert(Math.abs(Math.abs(local[face]) - 1.5) < 1e-7);
          }
        }
      }
    }
  }
});

test('turn picking uses the nearest section, retains shared grips and respects the three-axis option', () => {
  const controls = defaults(), state = { ...shapeExample(), board: 0 };
  const view = { controls, state, style: { ...controls.explorer, gap: 0 }, cam: { physical: camera(0, 0) } };
  const hits = model(state).items.map((t) => {
    const [x, y, z] = t.pos;
    return { t: { ...t, screen: [450 + x * 80, 300 - y * 80, z], screenScale: 80 } };
  });
  const surfaces = turnSurfaces(view, 'physical', hits, { width: 900, height: 600 });
  const pick = (x, y, pin) => pickTurn(view, surfaces, 450 + x * 80, 300 - y * 80, pin);
  assert.equal(pick(-3.5, 0).cell, cells.indexOf('Front')); // Fin covers the Outer slice.
  assert.equal(pick(0.5, 0).cell, cells.indexOf('Inner'));
  assert.equal(pick(2.5, 0, cells.indexOf('Front')).cell, cells.indexOf('Front'));
  assert.equal(pick(2.5, 0, cells.indexOf('Back')).cell, cells.indexOf('Right'));
  assert.equal(pick(2.5, 0).face, 2);
  assert.equal(pick(4.01, 0), null);
  controls.faceTurns = false;
  assert.equal(pick(2.5, 0).face, null);
  assert.deepEqual(pick(2.5, 0).local, [0, 0, 1.5]);
});

test('a Right cell grip cannot jump between sides of the same projected ring', () => {
  const state = { ...shapeExample(), board: 0 }, cam = { physical: camera(31, 28) };
  for (const faceTurns of [true, false]) {
    const controls = { ...defaults(), faceTurns }, style = { ...controls.explorer, gap: 0 };
    const frame = turnFrame({ state, cam, style, controls }, 1, 'physical', 1);
    const grab = { frame, local: [0.9, 1.45, -1.3], scale: 90, controls };
    if (faceTurns) assert.equal(dragTurn(grab, -10, 8).axis, 0);
    // Sweep through the ellipse interior one pixel at a time. The previous
    // closest-segment fit changed by 77 degrees between steps 215 and 216.
    let previous;
    for (let k = 0; k <= 300; k++) {
      const turn = dragTurn(grab, -75.85 + 0.070847 * k, -57.2 + 0.997487 * k);
      assert.equal(turn.axis, 0);
      const angle = turn.direction * turn.degrees;
      if (k) assert(Math.abs(angle - previous) < 2, 'discontinuous angle at pixel ' + k);
      previous = angle;
    }
  }
});

test('a captured contact tracks the same arc across zoom, camera roll and 4D perspective', () => {
  const state = { ...shapeExample(), rotation: 73 };
  const controls = defaults();
  const style = { ...controls.explorer, gap: 32, xw: 25, yw: -17, zw: 12 };
  const cam = { physical: spinCamera(camera(), 700, 400, 0.22), hyper: camera(-152, 24) };
  for (const space of ['physical', 'projection', 'tray']) {
    const cell = space === 'tray' ? 7 : 1;
    const frame = turnFrame({ state, cam, style }, cell, space);
    const local = [1.2, -0.85, 1.33];
    for (const scale of [36, 120]) {
      const grab = { frame, local, scale, controls };
      const ring = frame.rings.find((r) => r.axis === 2);
      const at = (d) => {
        const [x, y] = sub3(frame.point(spin(local, ring.i, ring.j, d * rad)), frame.point(local));
        return dragTurn(grab, x * scale, -y * scale);
      };
      assert.equal(at(0), null);
      const [x, y] = sub3(frame.point(spin(local, ring.i, ring.j, 0.001)), frame.point(local));
      const s = 10 / Math.hypot(x, y);
      assert.equal(dragTurn(grab, x * s, -y * s).axis, ring.axis);
      for (const degrees of [20, 28, 66, 80, 27.5, 4, 0, -20, -46, -89]) {
        const choice = at(degrees);
        assert.equal(choice.axis, ring.axis);
        if (degrees) assert.equal(choice.action, degrees > 0 ? ring.positive : ring.negative);
        assert.ok(Math.abs(choice.degrees - Math.abs(degrees)) < 0.05, space + ' at ' + degrees);
        assert.equal(choice.ready, Math.abs(degrees) >= 28);
      }
      // An off-axis detour cannot switch to a different twist.
      assert.equal(dragTurn(grab, y * s * 3, x * s * 3).axis, ring.axis);
    }
  }
});

test('straight swipes stay monotone on oblique cells and use pixel travel when the ring is edge-on', () => {
  const controls = defaults(), style = controls.explorer;
  const state = shapeExample(), local = [0, 0, 0.5];
  const frame = turnFrame({ state, style, cam: { physical: camera(0, 0) } }, 1, 'physical');
  const grab = { frame, local, scale: 100, controls };
  const first = dragTurn(grab, 85, 0);
  assert.equal(first.degrees, 45);
  assert.equal(dragTurn(grab, -85, 0).direction, -first.direction);
  assert.equal(dragTurn(grab, 500, 0).degrees, 90);
  const cam = { hyper: camera(31, 28) };
  for (const [cell] of cells.entries()) {
    const frame = turnFrame({ state, style, cam }, cell, 'projection');
    for (const [dx, dy] of [[1, 0], [0.6, 0.8], [0, -1], [-0.8, 0.6]]) {
      const grab = { frame, local: [0.22, 0.31, 0.44], scale: 80, controls };
      let last = 0;
      for (let r = 8; r <= 180; r += 4) {
        const choice = dragTurn(grab, dx * r, dy * r);
        if (!choice) continue;
        assert.ok(choice.degrees >= last - 0.01);
        last = choice.degrees;
      }
    }
  }
});

test('both directions of a fin drag show the requested angle and land on the prepared board', () => {
  const controls = defaults(), style = controls.explorer, cam = cameras(style);
  for (const board of [0, 8]) {
    const state = { ...shapeExample(), board, rotation: 73 };
    const pose = model(state);
    for (const cell of [2, 3, 4, 5]) {
      const frame = turnFrame({ state, style, cam }, cell, 'physical');
      const { i, j, setup, positive } = frame.rings[0];
      const index = pose.items.findIndex(({ j }) => puzzle.pts[j][cell >> 1] === (cell % 2 ? 1 : -1));
      for (const direction of [1, -1]) {
        const motion = dragMotion({ state, blend: 0 }, pose, { action: positive, direction });
        for (const degrees of [12, 28, 80, 145, 180]) {
          const { u } = halfTurnPhase(degrees, !!setup.length);
          const item = motion(u)[index];
          const expected = spin(basis[i], i, j, degrees * rad * direction);
          assert.ok(Math.hypot(...sub3(item.basis[i], expected)) < 1e-7);
        }
        const target = model(preparedTurn(state, positive));
        for (const [k, item] of motion(1).entries())
          assert.ok(Math.hypot(...sub3(item.pos, target.items[k].pos)) < 1e-7);
      }
    }
  }
});

test('pointer contact returns to the same local point on each projected cell after a 4D orbit', () => {
  const state = shapeExample();
  const style = { ...defaults().target, xw: 25, yw: -71, zw: 48, cull: false, distance: 10, spread: 4.2 };
  const cam = cameras(style);
  const screen = ([x, y, z]) => [350 + 40 * x, 240 - 40 * y, z];
  const delta = [0.3, 0.17, 0.08];
  for (const t of stickerScene(model(state), 1, cam, style).items) {
    const frame = turnFrame({ state, style, cam }, cells.indexOf(t.cell), 'projection');
    t.screen = screen(t.pos);
    t.screenScale = 40;
    const poly = [
      [0.3, -0.4, -0.3],
      [0.3, 0.4, -0.3],
      [0.3, 0.4, 0.3],
      [0.3, -0.4, 0.3],
    ].map((p) => screen(t.vertex(p)));
    const [x, y] = screen(t.vertex(delta));
    const local = grabPoint(frame, { t, poly }, x, y);
    const expected = t.lattice.map((v, k) => v + delta[k]);
    assert(Math.hypot(...sub3(local, expected)) < 1e-7);
  }
});

test('a physical grab uses the contacted surface even at the center of a cubie', () => {
  const style = defaults().explorer,
    state = shapeExample(),
    cam = { physical: camera(0, 0) };
  const frame = turnFrame({ state, cam, style }, 1, 'physical');
  const hit = {
    t: { screen: [100, 100, 0], screenScale: 80, pos: frame.pivot },
    poly: [
      [60, 60, 0.5],
      [140, 60, 0.5],
      [140, 140, 0.5],
      [60, 140, 0.5],
    ],
  };
  const spot = grabPoint(frame, hit, 100, 100);
  assert(spot[2] > 0);
  assert.equal(dragChoice(frame, spot, 35, 0).action, 'Right-ZX');
  assert.equal(dragChoice(frame, spot, 0, -35).action, 'Right-ZY');
  assert.equal(dragChoice(frame, spot, -35, 0).action, 'Right-XZ');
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
  data.settings.snapAngle = 45;
  data.settings.halfSnapAngle = 90;
  data.settings.faceTurns = false;
  const style = data.settings.explorer;
  Object.assign(style, {
    palette: 'custom',
    modelShape: 'blocks',
    opening: 29,
    bevel: 11,
    wireMergeAcross: true,
    wireMergeSet: true,
    outlineWhole: true,
    bulkGrid: false,
    bulkGridWidth: 2.75,
    bulkGridColor: '#aabbee',
    bulkGridOpacity: 69,
    chroma: 120,
  });
  style.colors[4] = '#cc33ab';
  style.keepColors[4] = true;
  data.settings.target.modelShape = 'gameboy';
  const reloaded = restore(JSON.parse(JSON.stringify(data))).settings;
  assert.deepEqual(reloaded, data.settings);
  assert.deepEqual(reloaded.start, defaults().start);
  assert.equal(reloaded.target.bulkGrid, true);
  const legacy = cleanSettings({
    snapAngle: 91, halfSnapAngle: 180,
    explorer: {
      palette: 'custom',
      colors: ['#123456'],
      wireMergeAcross: true,
      modelShape: 'invalid',
      bulkGridColor: 'not-a-color',
      bulkGridWidth: -5,
      bevel: -10,
      opening: 60,
    },
  });
  assert.equal(colorFor(legacy.explorer, 0), '#123456');
  assert.equal(legacy.snapAngle, 28);
  assert.equal(legacy.halfSnapAngle, 28);
  assert.equal(legacy.faceTurns, true);
  assert(!legacy.explorer.wireMergeAcross);
  const initial = defaults().explorer;
  assert.equal(legacy.explorer.modelShape, initial.modelShape);
  assert.equal(legacy.explorer.opening, initial.opening);
  assert.equal(legacy.explorer.bevel, initial.bevel);
  assert.equal(legacy.explorer.bulkGridColor, initial.bulkGridColor);
  assert.equal(legacy.explorer.bulkGridWidth, initial.bulkGridWidth);
});
