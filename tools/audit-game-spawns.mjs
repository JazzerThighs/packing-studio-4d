// Run npm run build first. This offline experiment never changes a workspace.
// Positions, admissible readings and all tested layer moves come from Studio.
import assert from 'node:assert/strict';
import { puzzle as e, physical } from '../dist/core/geometry.mjs';
import { turnLayers } from '../dist/core/keyboard.mjs';
import { turns } from '../dist/core/moves.mjs';
import { distance2, latticeShape, shapeOptions, shapeRules, shapes } from '../dist/core/shapes.mjs';

const inventoryOf = (rows) => {
  const scores = rows.map(e.score);
  return [0, 1, 2, 3].map((k) => Math.max(...scores.map((s) => s[k])));
};
const signature = (g) => e.score(g).join('');
const opposite = e.pts.map((p) => e.id(p.map((x) => -x)));
const commonCells = (g) =>
  e.pts[g[0]].filter((x, k) => x && g.every((i) => e.pts[i][k] === x)).length;

const dist = e.pts.map((a) => e.pts.map((b) => distance2(a, b)));
const byClass = [4, 3, 2, 1].map((k) => e.count.flatMap((n, i) => n === k ? [i] : []));
const sum = (a) => a.reduce((s, x) => s + x, 0);

// Empty-field version of the 3D separation rule. A rotation can put
// the first center, or a perpendicular pair, in the first one/two slots.
function spread(inventory) {
  assert(inventory[3] === 1 || inventory[3] === 2);
  assert(inventory[2] > 0);
  const start = byClass[3].slice(0, inventory[3]);
  const order = [2, 0, 1].flatMap((k) => Array(inventory[k]).fill(k));
  const weight = sum(inventory.map((n, k) => n * (4 - k)));
  // Sum of squared pair distances = n * weight - squared norm of the vector sum.
  // That norm has the parity of weight, so the bound also works for odd weight.
  const upper = sum(inventory) * weight - (weight % 2);
  // Two perpendicular centers are squared distance 2 apart. With just
  // one center and a 2C, the largest possible such distance is 5.
  for (let min = start.length === 2 ? 2 : 5; min >= 1; min--) {
    let seed;
    let best = -1;
    function visit(depth, slots, total) {
      if (depth === order.length) {
        if (total > best) {
          seed = slots.slice();
          best = total;
        }
        return;
      }
      for (const i of byClass[order[depth]]) {
        if (order[depth - 1] === order[depth] && i <= slots.at(-1)) continue;
        let gain = 0;
        for (const j of slots) {
          if (dist[i][j] < min) {
            gain = -1;
            break;
          }
          gain += dist[i][j];
        }
        if (gain === -1) continue;
        slots.push(i);
        visit(depth + 1, slots, total + gain);
        slots.pop();
        if (best === upper) break;
      }
    }
    visit(0, start.slice(), start.length === 2 ? 2 : 0);
    if (seed) return { seed, min, total: best };
  }
  throw Error('No seed');
}

const centers = byClass[3];
const identity = e.pts.map((_, i) => i);
const moves = [];
for (const layers of [1, 2, 3]) {
  for (const t of turns) {
    if (layers === 2 && t.side > 0) continue;
    const next = turnLayers({ groups: [identity], rotation: 0 }, t, layers);
    // Apply the resulting display transform to Active alone. The existing
    // keyboard handler changes a shared frame in Explorer and Solver.
    const map = next.groups[0].map((i) => e.rotations[next.rotation][i]);
    const name = layers === 1 ? t.name : layers === 2 ? '0' + t.name.slice(1) : 'wide ' + t.name;
    for (const [i, p] of e.pts.entries()) {
      const q = p.slice();
      if ((p[t.axis] === t.side && (layers & 1)) || (p[t.axis] === 0 && (layers & 2))) {
        const sign = Math.sign(t.angle);
        q[t.i] = -sign * p[t.j];
        q[t.j] = sign * p[t.i];
      }
      assert.equal(map[i], e.id(q));
      assert.equal(e.count[i], e.count[map[i]]);
    }
    assert.equal(new Set(map).size, 80);
    if (layers === 1) assert(centers.every((i) => map[i] === i));
    moves.push({ name, map, layers });
  }
}
assert.equal(new Set(moves.map((t) => String(t.map))).size, 120);
const steps = moves.filter((t) => t.layers !== 3);
const apply = (a, t) => a.map((i) => t.map[i]);
assert.equal(steps.length, 72);
for (const [name, map] of Object.entries(physical.maps))
  if (!physical.grips.includes(name)) assert(centers.every((i) => map[i] === i));

// Count distinct unordered pairs that can coexist within a full inventory.
// This is a geometry test, independent of how the player reaches the pair.
function pairs(rows, inventory) {
  let total = 0;
  for (const [i, g] of rows.entries()) {
    const spare = e.score(g).map((n, k) => inventory[k] - n);
    other: for (let j = 0; j < i; j++) {
      const left = spare.slice();
      for (const x of rows[j]) {
        if (g.includes(x)) continue;
        const k = 4 - e.count[x];
        if (--left[k] < 0 || (k === 3 && g.includes(opposite[x]))) continue other;
      }
      total++;
    }
  }
  return total;
}

// Classify the path in its varying axes, ordered X, Y, Z, W in the
// original Stack frame. Check screw handedness independently via axis parity.
function letter({ kind, points }) {
  if (kind === 'L') return 'J/L';
  if (kind === 'S') return 'S/Z';
  if (kind !== 'D') return kind;
  const adj = points.map((p) => points.filter((q) => distance2(p, q) === 1));
  const path = [points[adj.findIndex((a) => a.length === 1)]];
  while (path.length < 4) {
    const next = adj[points.indexOf(path.at(-1))].find((p) => !path.includes(p));
    assert(next);
    path.push(next);
  }
  const edges = path.slice(1).map((p, i) => {
    const k = p.findIndex((x, j) => x !== path[i][j]);
    return (k + 1) * (p[k] - path[i][k]);
  });
  let sign = 1;
  for (const [i, x] of edges.entries()) {
    sign *= Math.sign(x);
    for (const y of edges.slice(i + 1)) if (Math.abs(x) > Math.abs(y)) sign *= -1;
  }
  return sign > 0 ? 'D' : 'F';
}

function checkScrews(rule) {
  const counts = {};
  for (const g of e.all) {
    for (const form of shapeOptions(g, rule)) {
      if (form.kind !== 'D') continue;
      const name = letter(form);
      for (const alt of form.alternates ?? []) assert.equal(letter({ kind: form.kind, points: alt.points }), name);
      assert.equal(letter({ ...form, points: form.points.slice().reverse() }), name);
      const scores = counts[name] ??= {};
      const score = signature(g);
      scores[score] = (scores[score] ?? 0) + 1;
    }
  }
  assert.deepEqual(counts.D, counts.F);
  console.log(rule, 'D and F', sum(Object.values(counts.D)), 'each');
}

// Integer set key for four distinct indices below 80. Sort two pairs and merge.
function key4(a, b, c, d) {
  const i = Math.min(a, b), j = Math.max(a, b), k = Math.min(c, d), l = Math.max(c, d);
  const lo = Math.max(i, k), hi = Math.min(j, l);
  return ((Math.min(i, k) * 80 + Math.min(lo, hi)) * 80 + Math.max(lo, hi)) * 80 + Math.max(j, l);
}

// Compress the search by keeping one full, still playable example per
// four-unit position. Extras travel with it. Pruning can miss paths, so
// require an actual independently replayed witness for every target.
function paths(rows, seed, onRoute) {
  const byFirst = identity.map(() => []);
  for (const g of rows) byFirst[g[0]].push(g);
  function matches(a) {
    const hits = [];
    for (const i of a)
      for (const g of byFirst[i])
        if (a.includes(g[1]) && a.includes(g[2]) && a.includes(g[3])) hits.push(g);
    return hits;
  }
  assert.equal(matches(seed).length, 0);
  const pathTo = (node, step) => {
    const path = [step];
    for (; node.step; node = node.parent) path.push(node.step);
    return path.reverse();
  };
  let longest = 0;
  const directHits = (a) => rows.filter((g) => g.every((i) => a.includes(i)));
  for (const [type, subset] of Map.groupBy(rows, signature)) {
    // Always choose the first requested number of each class so that
    // deleting surplus units from the end of a class preserves the proof.
    const left = [...type].map(Number);
    const chosen = seed.filter((i) => left[4 - e.count[i]]-- > 0);
    const targets = new Map(subset.map((g) => [key4(...g), g]));
    const seen = new Set([key4(...chosen)]);
    const queue = [{ a: seed, group: chosen }];
    search: for (const node of queue) {
      const [i, j, k, l] = node.group;
      for (const step of steps) {
        const m = step.map;
        const key = key4(m[i], m[j], m[k], m[l]);
        if (seen.has(key)) continue;
        const a = apply(node.a, step), hits = matches(a);
        if (!hits.length) {
          seen.add(key);
          queue.push({ a, group: [m[i], m[j], m[k], m[l]], parent: node, step });
        } else if (hits.length === 1 && targets.has(key)) {
          const g = targets.get(key);
          const path = pathTo(node, step);
          let all = seed, four = chosen;
          for (const t of path) {
            assert.equal(directHits(all).length, 0);
            all = apply(all, t);
            four = apply(four, t);
          }
          assert.equal(e.key(four), e.key(g));
          assert.deepEqual(directHits(all), [g]);
          onRoute?.(g, path);
          longest = Math.max(longest, path.length);
          seen.add(key);
          targets.delete(key);
          if (targets.size === 0) break search;
        }
      }
    }
    assert.equal(targets.size, 0, 'Missing route for composition ' + type);
  }
  return longest;
}

// Exhaust the reachable component, stopping each path at its first I.
function exploreI(rows, seed, actions) {
  const goals = new Set(rows.map(e.key));
  const seen = new Set([e.key(seed)]), queue = [seed];
  let separated = 0, reached = 0;
  for (const a of queue) {
    if (a.every((i) => a.every((j) => dist[i][j] !== 1))) separated++;
    for (const t of actions) {
      const b = apply(a, t), key = e.key(b);
      if (seen.has(key)) continue;
      seen.add(key);
      if (goals.has(key)) reached++;
      else queue.push(b);
    }
  }
  return [seen.size, queue.length, separated, reached];
}

// Check the examples in the plan against every candidate of the requested
// kind. Keep turning on a tie. A sole match must end the sequence.
function examples(rule, kind, rows, seed) {
  const hits = (a) => rows.filter((g) => g.every((i) => a.includes(i))).map(e.key).sort();
  function replay(start, names, expected) {
    let a = start;
    const path = names.split(' ');
    for (const [index, name] of path.entries()) {
      assert.notEqual(hits(a).length, 1);
      const t = moves.find((m) => m.name.replaceAll('−', '-').replace(' ', '') === name);
      assert(t, name);
      a = apply(a, t);
      if (index < path.length - 1) assert.deepEqual(hits(a), []);
    }
    assert.deepEqual(hits(a), expected.sort());
    return a;
  }
  if (rule === 'intrinsic' && kind === 'I') {
    const outer = exploreI(rows, seed, turns), withMiddle = exploreI(rows, seed, steps);
    assert.deepEqual(outer, [276, 274, 78, 2]);
    assert.deepEqual(withMiddle, [6624, 6576, 1872, 48]);
    console.log('  I states / non-matches / contact-free / goals', { outer, withMiddle });
    replay(seed, '-YZW+ 0YZW- +WYZ+', ['31,57,66,75']);
  }
  if (rule === 'extrinsic' && kind === 'T') {
    const a = replay(seed, '+XZW+ -WXZ+ -ZXY- 0YZW+ +ZXW+', ['62,65,68,74', '65,71,74,77']);
    replay(a, '0ZXW-', ['65,71,74,77']);
    assert(!moves.some((t) => hits(apply(a, t)).join('|') === '62,65,68,74'));
    replay(a, '0YXW- +ZXW+', ['62,65,68,74']);
  }
  if (rule === 'extrinsic' && kind === 'B') {
    const a = replay(seed, '-WXY+ +WXZ+ -XYW- -WXZ+', ['4,7,13,31', '1,4,13,31']);
    replay(a, '+YXZ+', ['1,4,13,31']);
    replay(a, '-YXZ+', ['4,7,13,31']);
  }
}

// A possible 3D-style core fallback is a separate hypothesis. Measure it
// on a local copy of the lattice. Never supply a 0C index to the engine.
function coreCounts() {
  const points = [...e.pts, [0, 0, 0, 0]];
  const neighbors = points.map((p) => points.flatMap((q, i) => distance2(p, q) === 1 ? [i] : []));
  let rows = [[80]];
  for (let n = 1; n < 4; n++) {
    const next = new Map();
    for (const g of rows)
      for (const i of g)
        for (const j of neighbors[i])
          if (!g.includes(j)) next.set(e.key([...g, j]), [...g, j]);
    rows = [...next.values()];
  }
  const counts = {};
  for (const g of rows) {
    const k = latticeShape(g.map((i) => points[i]));
    counts[k] = (counts[k] ?? 0) + 1;
  }
  assert.equal(rows.length, 680);
  return counts;
}

// Optional cross-check. Keep the reference search, its seeds and direct
// replay independent of the game. Pass only successful routes to the game.
async function gameVerifier() {
  const { gameCatalog, queueIds, orderedStart } = await import('../dist/core/game/catalog.mjs');
  const { gameTurns } = await import('../dist/core/game/turns.mjs');
  const { gameCommand, newGame } = await import('../dist/core/game/commands.mjs');
  const moveIds = new Map(gameTurns.map((t) => [t.name, t.id]));
  for (const t of moves) assert.deepEqual(gameTurns[moveIds.get(t.name)].map, t.map);
  return (rule, kind, seed) => {
    const starts = new Map();
    return (g, path) => {
      const form = shapeOptions(g, rule).find((f) => f.kind === kind);
      const resolved = letter(form);
      // Replay each screw again from the opposite request with either hand allowed.
      for (const eitherScrew of kind === 'D' ? [false, true] : [false]) {
        const request = eitherScrew ? (resolved === 'D' ? 'F' : 'D') : resolved;
        const ticket = gameCatalog(rule, eitherScrew)[queueIds[request]];
        const key = request + '/' + eitherScrew;
        if (!starts.has(key)) {
          const start = newGame({ shapeRule: rule, pool: [ticket.id], eitherScrew, autoChoose: true, seed: 0 });
          start.state.active = orderedStart(ticket);
          assert.deepEqual(start.state.active, seed);
          starts.set(key, start);
        }
        let session = starts.get(key);
        for (const t of path) {
          assert.equal(session.state.pieces, 0);
          assert.equal(session.pending, null, 'earlier tie');
          session = gameCommand(session, { type: 'turn', action: moveIds.get(t.name) });
        }
        assert.equal(session.state.score, 100);
        const [piece] = session.state.stack;
        assert.deepEqual([e.key(piece.positions), piece.letter, piece.pieceId, piece.origin],
          [e.key(g), resolved, queueIds[resolved], ticket.id]);
      }
    };
  };
}

const verify = process.argv.includes('--verify-game') ? await gameVerifier() : null;
assert.equal(e.all.length, 4336);
assert.equal(new Set(e.all.map(e.key)).size, e.all.length);
for (const g of e.all) {
  const c = g.filter((i) => e.count[i] === 1);
  assert(c.length <= 2 && !c.some((i) => c.includes(opposite[i])));
}
console.log('Hypothetical extrinsic core fits', coreCounts());
let total = 0;
for (const rule of Object.keys(shapeRules)) {
  checkScrews(rule);
  const catalog = Object.fromEntries(Object.keys(shapes).map((k) => [k, []]));
  for (const g of e.all) {
    const kinds = new Set(shapeOptions(g, rule).map((f) => f.kind));
    for (const k of kinds) catalog[k].push(g);
  }
  for (const [kind, rows] of Object.entries(catalog)) {
    if (!rows.length) {
      assert(rule === 'extrinsic' && kind === 'I');
      continue;
    }
    const inventory = inventoryOf(rows);
    const { seed, min, total: separation } = spread(inventory);
    assert(min > 1);
    assert.deepEqual(e.score(seed), inventory);
    const counts = Array.from(Map.groupBy(rows, signature), ([score, gs]) => score + '×' + gs.length);
    const [face, other, across] = [2, 1, 0].map((n) => rows.filter((g) => commonCells(g) === n));
    const tiers = [face.length, other.length, across.length];
    assert.equal(sum(tiers), rows.length);
    const restricted = [face, face.concat(other), across].map((groups) =>
      groups.length ? inventoryOf(groups).join('') : '-',
    );
    examples(rule, kind, rows, seed);
    const longest = paths(rows, seed, verify?.(rule, kind, seed));
    assert(longest <= 6);
    total += rows.length;
    console.log(
      rule, kind, rows.length, counts.sort().join(' '),
      '| shared 2/1/0', tiers.join('/'),
      '| min', inventory.join(''), '=', sum(inventory),
      '| pairs', pairs(rows, inventory),
      '| seed', seed.join(','),
      '| separation', min, separation,
      '| max replay', longest,
      '| face/cell/across', restricted.join('/'),
    );
  }
}
assert.equal(total, 14992);
console.log('Verified', total, 'unique first matches across all rules.');
if (verify) console.log('Game replay passed for every target and for either-hand screws.');
