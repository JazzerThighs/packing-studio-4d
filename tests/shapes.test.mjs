import assert from 'node:assert/strict';
import test from 'node:test';
import { puzzle as e } from '../dist/core/geometry.mjs';
import { distance2, latticeShape, pieceGeometry, shapeKeys, shapeOptions } from '../dist/core/shapes.mjs';
import {
  accepts,
  categories,
  cellbound,
  checkCriteria,
  counts,
  shape,
  presetsFor,
} from '../dist/core/criteria.mjs';
import { evaluateBag } from '../dist/core/bag-feasibility.mjs';
import { generate } from '../dist/core/generate.mjs';
import {
  fresh,
  restore,
  setShapeRule,
  shapeExample,
  legacy,
  visit,
  generatedState,
  chooseInterpretation,
} from '../dist/core/workspace.mjs';
import { defaults } from '../dist/ui/startup-defaults.mjs';
import { model, piecePreview, cameras, stickerScene } from '../dist/view/geometry.mjs';
import { physicalFragments } from '../dist/view/physical-joins.mjs';
import { tengenMeshes } from '../dist/view/angular.mjs';

const intrinsic = 'intrinsic';
test('all surface developments preserve local distances, bonds and classification under rotation', () => {
  const changes = {};
  let junctions = 0;
  for (const g of e.all) {
    const { kind, points } = pieceGeometry(g, intrinsic);
    const grid = shape(g);
    if (kind !== grid) {
      assert(!cellbound(g));
      const key = grid + '→' + kind;
      changes[key] = (changes[key] ?? 0) + 1;
    } else if (!cellbound(g)) {
      assert.equal(kind, 'B');
      junctions++;
    }
    for (let i = 0; i < 4; i++)
      for (let j = 0; j < i; j++) {
        const p = e.pts[g[i]],
          q = e.pts[g[j]],
          dist = distance2(points[i], points[j]);
        if (p.some((x, k) => x && x === q[k])) assert.equal(dist, distance2(p, q));
        assert.equal(dist === 1, e.edges[g[i]].includes(g[j]));
      }
    if (!cellbound(g))
      for (const r of e.rotations)
        assert.equal(
          shape(
            g.map((i) => r[i]),
            intrinsic,
          ),
          kind,
        );
    if (kind === 'I') {
      assert.equal(e.score(g).join(''), '0022');
      assert(categories(g, intrinsic).includes('planar'));
    }
    // These are the assumptions behind the intrinsic bag bound.
    const special = g.filter((i) => [1, 4].includes(e.count[i])).length;
    assert(special <= (['B', 'S', 'O'].includes(kind) ? 1 : 2));
    const balance = g.reduce((n, i) => n + (e.count[i] % 2 ? 1 : -1), 0);
    assert.equal(Math.abs(balance), ['T', 'B'].includes(kind) ? 2 : 0);
  }
  assert.equal(junctions, 32);
  assert.deepEqual(changes, { 'L→I': 48, 'B→T': 96, 'D→L': 192, 'D→S': 192 });
});

test('physical folds preserve all distances within Tengen fragments in all 16 layouts', () => {
  const totals = {};
  for (const b of e.boards) {
    b.edges.forEach((neighbors, i) => assert(neighbors.every((j) => e.edges[i].includes(j))));
  }
  for (const rule of ['extrinsic', intrinsic]) {
    let changed = 0,
      splitBends = 0;
    for (const g of e.all) {
      const { points, kind } = pieceGeometry(g, rule);
      for (const b of e.boards) {
        const ids = physicalFragments(g, b, points);
        const xyz = g.map((i) => b.xyz[i]);
        let cut = false;
        for (let u = 0; u < 4; u++)
          for (let v = 0; v < u; v++) {
            const physical = distance2(xyz[u], xyz[v]);
            if (ids[u] === ids[v]) assert.equal(physical, distance2(points[u], points[v]));
            else if (physical === 1) cut = true;
          }
        if (!b.valid.has(e.key(g))) {
          if (cut) splitBends++;
          continue;
        }
        const visible = latticeShape(xyz);
        assert.equal(cut, visible !== kind);
        if (!cut) continue;
        changed++;
        if (rule === 'extrinsic') {
          const key = kind + '→' + visible;
          totals[key] = (totals[key] ?? 0) + 1;
        }
      }
    }
    assert.deepEqual([changed, splitBends], rule === 'extrinsic' ? [7088, 848] : [5136, 544]);
  }
  assert.deepEqual(totals, { 'B→T': 1568, 'D→L': 2848, 'D→S': 1568, 'L→I': 848, 'O→L': 256 });
});

test('the example has an intrinsic I and a fin square, with optional old physical joins', () => {
  const s = shapeExample(),
    style = { ...defaults().explorer, preserveShape: true };
  assert.equal(legacy({ ...s, shapeRule: intrinsic }).shapeRule, intrinsic);
  assert(accepts(s.groups, { mode: 'physical', shapeRule: intrinsic, ranges: { I: [1, 1] } }));
  assert.deepEqual(
    s.groups[0].map((i) => e.pts[i]),
    [
      [0, 0, 0, -1],
      [-1, 0, 0, -1],
      [-1, 0, 0, 0],
      [-1, 0, 0, 1],
    ],
  );
  assert.equal(typeof defaults().explorer.preserveShape, 'boolean');
  const grid = model(s),
    flat = model(s, intrinsic);
  assert.deepEqual(grid.kinds.slice(0, 4), ['L', 'O', 'B', 'D']);
  assert.deepEqual(flat.kinds.slice(0, 4), ['I', 'O', 'T', 'S']);
  assert.equal(flat.patterns[0], 'I');
  assert.equal(latticeShape(piecePreview(flat, 0).items.map((t) => t.pos)), 'I');
  assert.equal(latticeShape(piecePreview(grid, 0).items.map((t) => t.pos)), 'L');
  const parts = (pose, owner, settings) => {
    const units = pose.items.filter((t) => t.owner === owner);
    tengenMeshes(units, settings, true);
    return new Set(units.map((t) => t.surface)).size;
  };
  assert.equal(parts(grid, 0, style), 2);
  assert.equal(parts(flat, 0, style), 1);
  assert.equal(parts(grid, 1, style), 2);
  assert.equal(parts(flat, 1, style), 2);
  assert.equal(parts(grid, 1, { ...style, preserveShape: false }), 1);
  assert.equal(parts(grid, 1, style), 2);
  const projection = stickerScene(grid, 1, cameras(style), { ...style, cull: false });
  const square = projection.items.filter((t) => t.owner === 1);
  const shared = square.filter((t) => square.filter((other) => other.cell === t.cell).length === 4);
  assert.equal(shared.length, 8);
  assert.equal(parts({ items: shared }, 1, style), 2);
});

test('I filters, shape locks and bag bounds use the selected convention', () => {
  const base = shapeExample().groups;
  const totals = counts(base, intrinsic);
  const bag = Object.fromEntries(shapeKeys(intrinsic).map((k) => [k, totals[k]]));
  assert.equal(evaluateBag(bag).rule, 'length');
  assert.equal(evaluateBag(bag, intrinsic).status, 'not_proven_impossible');
  assert.equal(checkCriteria({ I: [5, 20] }, intrinsic).rule, 'centers');
  assert.equal(checkCriteria({ I: [1, 20], bound: [20, 20] }, intrinsic).rule, 'across');
  assert.equal(checkCriteria({ I: [1, 20], spatial: [20, 20] }, intrinsic).rule, 'planar');
  assert.equal(checkCriteria({ I: [1, 20], center: [8, 8] }, intrinsic).rule, 'centers');
  assert.equal(checkCriteria({ B: [18, 20] }, intrinsic).rule, 'coverage');
  assert.equal(checkCriteria({ O: [16, 16], T: [4, 4] }, intrinsic).status, 'not_proven_impossible');
  const ranges = Object.fromEntries(Object.entries(bag).map(([k, n]) => [k, [n, n]]));
  assert.deepEqual(checkCriteria(ranges, intrinsic).bag, bag);
  assert.equal(generate({ ranges: { I: [1, 1] } }).nodes, 0);
  for (const mode of ['physical', '4d']) {
    const request = { mode, ranges: { I: [1, 20] }, shapeRule: intrinsic, budget: 6000, seed: 47 };
    const result = generate(request);
    assert.equal(result.status, 'found');
    assert(accepts(result.groups, request));
    const locked = generate({ ...request, ranges: {}, base, shapeLocks: { 0: 'I' } });
    assert.equal(locked.status, 'found');
    assert.equal(shape(locked.groups[0], intrinsic), 'I');
  }
});

test('rule switching preserves independent ranges and locks, including old backups', () => {
  const data = fresh(),
    w = data.explorer;
  w.shapeLocks = { 0: 'L' };
  w.filter.ranges = { L: [1, 5], planar: [7, 20], across: [1, 20] };
  setShapeRule(w, intrinsic);
  assert.deepEqual(w.filter.ranges, { across: [1, 20] });
  w.filter.ranges.I = [1, 4];
  w.shapeLocks = { 0: 'I' };
  const saved = restore(JSON.parse(JSON.stringify(data)));
  assert.deepEqual(saved.explorer.filter, w.filter);
  setShapeRule(saved.explorer, 'extrinsic');
  assert.deepEqual(saved.explorer.filter.ranges, { L: [1, 5], planar: [7, 20], across: [1, 20] });
  assert.deepEqual(saved.explorer.shapeLocks, { 0: 'L' });
  setShapeRule(saved.explorer, intrinsic);
  assert.deepEqual(saved.explorer.shapeLocks, { 0: 'I' });
  assert.deepEqual(saved.explorer.filter, w.filter);
  delete data.solver.filter.shapeRule;
  delete data.solver.filter.otherRanges;
  delete data.solver.otherShapeLocks;
  assert.equal(restore(data).solver.filter.shapeRule, 'extrinsic');
});

const unfoldable = 'unfoldable';
test('every one-cell or two-cell reading retains exactly the 4D bonds and the same shape set under rotation', () => {
  const histogram = {},
    totals = {},
    straight = {},
    index = new Map();
  let multipleTees = 0;
  for (const g of e.all) {
    const readings = shapeOptions(g, unfoldable);
    assert(readings.length >= 1);
    const kinds = readings.map((f) => f.kind);
    const key = kinds.slice().sort().join('');
    histogram[key] = (histogram[key] || 0) + 1;
    index.set(e.key(g), kinds.join(''));
    assert.deepEqual(
      shapeOptions(g.slice().reverse(), unfoldable).map((f) => f.kind),
      kinds,
    );
    for (const form of readings) {
      const { kind } = form;
      totals[kind] = (totals[kind] || 0) + 1;
      for (const { points, cells } of [form, ...(form.alternates ?? [])]) {
        assert.equal(latticeShape(points), kind);
        if (!cells.length) assert(cellbound(g));
        else {
          assert.equal(cells.length, 2);
          assert(g.every((j) => cells.some((c) => e.pts[j][c >> 1] === (c % 2 ? 1 : -1))));
        }
        for (let a = 0; a < 4; a++)
          for (let b = 0; b < a; b++)
            assert.equal(distance2(points[a], points[b]) === 1, e.edges[g[a]].includes(g[b]));
      }
      if (form.alternates) {
        assert.equal(kind, 'T');
        assert.equal(form.alternates.length, 2);
        multipleTees++;
      }
      if (kind === 'I') {
        const score = e.score(g).join('');
        straight[score] = (straight[score] || 0) + 1;
        assert.equal(cellbound(g), score !== '0022');
        assert.equal(kinds[0], 'I');
      }
      const special = g.filter((i) => [1, 4].includes(e.count[i])).length;
      assert(special <= (['O', 'B', 'S'].includes(kind) ? 1 : 2));
      const balance = g.reduce((n, i) => n + (e.count[i] % 2 ? 1 : -1), 0);
      assert.equal(Math.abs(balance), ['T', 'B'].includes(kind) ? 2 : 0);
    }
  }
  assert.deepEqual(histogram, {
    O: 192,
    T: 512,
    L: 576,
    S: 384,
    B: 256,
    D: 768,
    I: 48,
    BT: 256,
    IL: 384,
    DLS: 384,
    DL: 384,
    LS: 192,
  });
  assert.deepEqual(totals, { B: 512, T: 768, I: 432, L: 1920, O: 192, D: 1536, S: 960 });
  assert.deepEqual(straight, { '0022': 48, '0220': 192, 2200: 192 });
  assert.equal(multipleTees, 96);
  for (const g of e.all) {
    const options = index.get(e.key(g));
    for (const rotation of e.rotations) assert.equal(index.get(e.key(g.map((i) => rotation[i]))), options);
  }
});

test('20 straight pieces tile the virtual puzzle, physical layouts leave at least four centers uncovered by straights', () => {
  const ranges = presetsFor(unfoldable).straight[1];
  const input = { shapeRule: unfoldable, mode: '4d', ranges, seed: 47, budget: 2500 };
  assert.equal(evaluateBag({ I: 20 }, unfoldable).status, 'not_proven_impossible');
  const result = generate(input);
  e.validate(result.groups);
  assert.deepEqual(result.interpretations, Array(20).fill('I'));
  assert(accepts(result.groups, { ...input, interpretations: result.interpretations }));
  assert.equal(e.display(result.groups).fits, 0);
  const totals = counts(result.groups, unfoldable, result.interpretations);
  assert.deepEqual([totals['2200'], totals['0220'], totals['0022'], totals.bound], [8, 8, 4, 16]);
  for (const board of e.boards) {
    const rows = board.rows.filter((g) => g.some((j) => e.count[j] === 1) && shape(g, unfoldable) === 'I');
    assert.equal(rows.length, 9);
    let pair = false;
    for (const a of rows)
      for (const b of rows) {
        if (a.some((i) => b.includes(i))) continue;
        pair = true;
        assert(rows.every((c) => c.some((i) => a.includes(i) || b.includes(i))));
      }
    assert(pair);
  }
  const blocked = generate({ ...input, mode: 'physical' });
  assert.equal(blocked.nodes, 0);
  assert.equal(blocked.rule, 'physicalCenters');
  assert.equal(checkCriteria({ I: [3, 20] }, intrinsic, 'physical').rule, 'physicalCenters');
  assert.equal(checkCriteria({ I: [5, 20], bound: [0, 0] }, unfoldable).rule, 'straight');
  assert.equal(checkCriteria({ I: [5, 20], bound: [20, 20] }, unfoldable).status, 'not_proven_impossible');
  assert.equal(checkCriteria({ I: [1, 20], planar: [0, 0] }, unfoldable).rule, 'planar');
  assert.equal(evaluateBag({ B: 20 }, unfoldable).rule, 'coverage');
});

test('one reading per placement satisfies the bag, including symmetry and both kinds of lock', () => {
  const base = shapeExample().groups;
  const request = { shapeRule: unfoldable, seed: 47, budget: 7500 };
  const fits = (ranges) => accepts(base, { ...request, ranges });
  assert(fits({ I: [4, 4] }));
  assert(fits({ L: [10, 10] }));
  assert(!fits({ I: [4, 4], L: [10, 10] }));
  assert(fits({ I: [4, 4], L: [7, 7] }));
  assert(!fits({ I: [4, 4], L: [7, 7], spatial: [6, 20] }));
  for (const mode of ['physical', '4d']) {
    for (const opts of [
      { base, locked: [5], shapeLocks: { 5: 'L' } },
      { base, shapeLocks: { 4: 'S', 5: 'L' } },
      { symmetry: 'self', ranges: { I: [0, 0], D: [0, 0] } },
      { ranges: { I: [6, 20] } },
    ]) {
      const input = { ...request, mode, ...opts };
      const result = generate(input);
      assert.equal(result.status, 'found');
      const { groups, interpretations } = result;
      assert(accepts(groups, input));
      assert(accepts(groups, { ...input, interpretations }));
      if (opts.locked) assert.equal(e.key(groups[5]), e.key(base[5]));
      for (const [i, k] of Object.entries(opts.shapeLocks ?? {})) assert.equal(interpretations[i], k);
      const pos = generatedState(result, mode);
      assert.deepEqual(model(pos, unfoldable).kinds, interpretations);
      const totals = counts(groups, unfoldable, interpretations);
      assert.equal(
        shapeKeys(unfoldable).reduce((n, k) => n + totals[k], 0),
        20,
      );
      assert.equal(totals.planar + totals.spatial, 20);
    }
  }
  assert.throws(() => generate({ ...request, base, locked: [5], shapeLocks: { 5: 'O' } }), /conflict/);
});

test('preview, planarity, preferences, saved positions and inactive rules follow the chosen shape', () => {
  const data = fresh(),
    w = data.explorer;
  visit(w, [shapeExample()]);
  w.shapeLocks = { 1: 'O' };
  w.filter.ranges = { L: [1, 7], across: [1, 20] };
  setShapeRule(w, intrinsic);
  w.shapeLocks = { 0: 'I' };
  w.filter.ranges.I = [1, 4];
  setShapeRule(w, unfoldable);
  w.filter.ranges.planar = [10, 20];
  w.shapeLocks = { 4: 'S' };
  w.selected = 4;
  const b = w.boards[0],
    groups = b.current.groups;
  for (const k of ['D', 'L', 'S']) {
    chooseInterpretation(w, k);
    const pose = model(b.current, unfoldable);
    assert.equal(pose.kinds[4], k);
    assert.equal(latticeShape(piecePreview(pose, 4).items.map((t) => t.pos)), k);
    assert.equal(counts(groups, unfoldable, b.current.interpretations).planar, k === 'D' ? 13 : 14);
    assert.equal(model({ ...b.current, rotation: 67 }, unfoldable).kinds[4], k);
  }
  assert.throws(() => chooseInterpretation(w, 'O'), /cannot unfold/);
  assert.equal(b.moves, 0);
  assert.equal(b.current.groups, groups);
  assert.equal(model(b.current, intrinsic).kinds[4], 'D');
  assert.equal(model(legacy({ ...b.current, shapeRule: unfoldable }).pos, unfoldable).kinds[4], 'S');
  const restored = restore(JSON.parse(JSON.stringify(data))).explorer;
  for (const s of [restored.boards[0].current, restored.boards[0].initial, restored.recent[restored.index][0]])
    assert.equal(model(s, unfoldable).kinds[4], 'S');
  setShapeRule(restored, 'extrinsic');
  assert.deepEqual(restored.shapeLocks, { 1: 'O' });
  assert.deepEqual(restored.filter.ranges, { L: [1, 7], across: [1, 20] });
  setShapeRule(restored, intrinsic);
  assert.deepEqual(restored.shapeLocks, { 0: 'I' });
  assert.deepEqual(restored.filter.ranges, { I: [1, 4], across: [1, 20] });
  setShapeRule(restored, unfoldable);
  assert.deepEqual(restored.shapeLocks, { 4: 'S' });
  assert.deepEqual(restored.filter.ranges, { planar: [10, 20], across: [1, 20] });
  const old = data.solver;
  delete old.filter.rangesByRule;
  delete old.locksByRule;
  old.filter.otherRanges = { I: [2, 3] };
  old.otherShapeLocks = { 0: 'I' };
  const migrated = restore(data).solver;
  setShapeRule(migrated, intrinsic);
  assert.deepEqual(migrated.filter.ranges, { I: [2, 3] });
  assert.deepEqual(migrated.shapeLocks, { 0: 'I' });
});
