import { puzzle as e } from './geometry.mjs';
import { turns, inFrame, inverse, words, matchRotation, signature } from './moves.mjs';

const identity = e.rotations[0];
const swap = (p, i, j) => {
  [p[i], p[j]] = [p[j], p[i]];
};
const parity = (arr) => arr.reduce((p, x, i) => p ^ (arr.slice(i + 1).filter((y) => y < x).length & 1), 0);
function signs(p) {
  return [4, 3, 2].map((k) => parity(p.filter((_, i) => e.count[i] === k)));
}
const classOf = (g, k) => g.filter((i) => e.count[i] === k);
const tag = (g) => e.score(g).join('') + '/' + e.key(classOf(g, 1));

// Construct the assignment witnessed by the engine's score/center/parity test.
// Units within a piece and class are interchangeable. In unlabeled mode,
// equivalent entire pieces are interchangeable too.
function assignment(a, b, labels, staged = false) {
  const exchanges = [];
  const p = [],
    options = new Map([[0, []]]);
  function allow(mask, pairs) {
    for (const [key, list] of [...options])
      if (!options.has(key ^ mask)) options.set(key ^ mask, list.concat(pairs));
  }
  for (const [i, g] of a.entries()) {
    const h = b[i],
      similar = labels ? -1 : a.findIndex((f) => tag(f) === tag(g)),
      exchange = [];
    for (const k of [1, 2, 3, 4]) {
      const src = classOf(g, k),
        dst = classOf(h, k);
      const free = dst.filter((j) => !src.includes(j));
      for (const j of src) p[j] = dst.includes(j) ? j : free.pop();
      if (k !== 1 && src.length > 1) {
        const mask = k === 4 ? 2 : 1;
        if (staged) {
          // Prefer parity corrections on units that have to move anyway.
          const fixed = (j) => Number(p[j] === j);
          const pair = src.sort((a, b) => fixed(a) - fixed(b)).slice(0, 2);
          exchanges.push({ mask, pair, k, cost: pair.map(fixed).reduce((n, x) => n + x, 0) });
        } else allow(mask, [[src[0], src[1]]]);
      }
      if (similar >= 0 && similar < i) src.forEach((v, j) => exchange.push([v, classOf(a[similar], k)[j]]));
    }
    if (exchange.length) {
      const [x, y, z] = e.score(g);
      allow(2 * (x & 1) + ((y + z) & 1), exchange);
    }
  }
  const [x, y, z] = signs(p);
  const odd = (k) => (k === 3 ? y : k === 2 ? z : x);
  exchanges.sort((a, b) => a.cost - b.cost || odd(b.k) - odd(a.k));
  for (const { mask, pair } of exchanges) allow(mask, [pair]);
  const fix = options.get(2 * x + (y ^ z));
  if (!fix) throw Error('No legal parity assignment.');
  for (const pair of fix) swap(p, ...pair);
  return p;
}

// The seeds below are small commutator words in the 24 positive generators.
// Negative entries are bitwise complements of inverse generator indices.
// Each word moves exactly one triple. Verify that property on first use.
const seeds = {
  2: Array(4).fill([0, 9, ~0, ~9, 14]).flat(),
  3: [4, 9, ~4, 0, 1, 13, ~1, ~13, ~0, 4, ~9, ~4, 0, 13, 1, ~13, ~1, ~0],
  4: [0, 6, ~0, 5, 10, ~5, ~10, 0, ~6, ~0, 10, 5, ~10, ~5],
};
const orbits = new Map();
function tripleKey(a, b, c) {
  return Math.min(a * 6400 + b * 80 + c, b * 6400 + c * 80 + a, c * 6400 + a * 80 + b);
}
function triples(k) {
  if (orbits.has(k)) return orbits.get(k);
  const word = seeds[k].map((i) => (i >= 0 ? i * 2 : 2 * ~i + 1));
  const image = word.reduce((p, id) => p.map((j) => turns[id].map[j]), identity);
  const support = identity.filter((i) => i !== image[i]);
  if (support.length !== 3 || support.some((i) => e.count[i] !== k)) throw Error('Unexpected generator order');
  const i = support[0],
    triple = [i, image[i], image[image[i]]];
  const table = new Map(),
    queue = [];
  function add(a, b, c, path) {
    const key = tripleKey(a, b, c);
    if (table.has(key)) return;
    table.set(key, path);
    queue.push([a, b, c, path]);
  }
  // A change of coordinates renames the generators at no turn cost.
  for (const [rotation, r] of e.rotations.entries()) {
    const [a, b, c] = triple.map((j) => r[j]);
    if (table.has(tripleKey(a, b, c))) continue;
    const path = word.map((id) => inFrame(id, rotation));
    add(a, b, c, path);
    add(a, c, b, inverse(path));
  }
  // Conjugate by one turn at a time to cover every ordered triple.
  for (const [a, b, c, path] of queue)
    for (const { id, map } of turns) {
      const x = map[a],
        y = map[b],
        z = map[c];
      if (!table.has(tripleKey(x, y, z))) add(x, y, z, [id ^ 1, ...path, id]);
    }
  const n = e.count.filter((v) => v === k).length;
  if (table.size !== (n * (n - 1) * (n - 2)) / 3) throw Error('Incomplete triple orbit');
  orbits.set(k, table);
  return table;
}

function balance(p, path, id = 0) {
  if (signs(p)[1]) {
    path.push(id);
    const old = p.slice();
    old.forEach((v, i) => (p[turns[id].map[i]] = v));
  }
  if (signs(p).some(Boolean)) throw Error('Unbalanced unit class parity');
}

// p maps each occupied position to the destination of its current unit.
// Moving a -> b -> c -> a settles b without displacing any settled unit.
function settle(p, a, path) {
  const b = p[a],
    k = e.count[a];
  // Pair a two-cycle with another nontrivial cycle in the same class.
  const c = p[b] === a ? p.findIndex((j, i) => i !== a && i !== b && i !== j && e.count[i] === k) : p[b];
  const seq = c < 0 ? null : triples(k)?.get(tripleKey(a, b, c));
  if (!seq) throw Error('Cannot resolve a remaining cycle.');
  path.push(...seq);
  [p[a], p[b], p[c]] = [p[c], p[a], p[b]];
}
function construct(p) {
  const path = [];
  balance(p, path);
  for (const k of [2, 3, 4]) {
    for (;;) {
      const a = p.findIndex((j, i) => i !== j && e.count[i] === k);
      if (a < 0) break;
      settle(p, a, path);
    }
  }
  return reduceTurns(path);
}
function reduceTurns(path) {
  const reduced = [];
  for (const id of path) {
    if (reduced.at(-1) === (id ^ 1)) reduced.pop();
    else if (reduced.at(-1) === id && reduced.at(-2) === id) {
      reduced.pop();
      reduced.pop();
      reduced.push(id ^ 1);
    } else reduced.push(id);
  }
  return reduced;
}
export function solve(a, b, { labels = true, known = [] } = {}) {
  e.validate(a);
  e.validate(b);
  const match = e.compare(a, b, labels);
  if (!match.ok) throw Error('Comparison only (' + match.reason + ').');
  function verify(path) {
    const rotation = matchRotation(words(a, path), b, labels);
    if (rotation === -1) throw Error('Solution replay did not reach the target.');
    return { path, rotation };
  }
  if (matchRotation(a, b, labels) >= 0) return verify([]);
  // Meet in the middle for very short solutions, including rotated targets.
  const target = e.remap(
    match.map.map((i) => b[i]),
    e.rotations[match.rotation],
  );
  const goals = new Map([[signature(target, labels), []]]);
  for (const t of turns) goals.set(signature(e.remap(target, t.map), labels), [t.id ^ 1]);
  for (const t of turns) {
    const tail = goals.get(signature(e.remap(a, t.map), labels));
    if (tail) return verify([t.id, ...tail]);
  }
  if (known.length && matchRotation(words(a, known), b, labels) >= 0) return verify(known);
  return verify(construct(assignment(a, target, labels)));
}

// Keep one legal labeled assignment for the whole tour. A checkpoint is
// verified against actual turns, independently of the working permutation.
export function planStages(source, destination, anchor = null) {
  e.validate(source);
  e.validate(destination);
  const match = e.compare(source, destination, true);
  if (!match.ok) throw Error('No labeled route (' + match.reason + ').');
  const already = matchRotation(source, destination, true);
  const rotation = already >= 0 ? already : match.rotation;
  const target = e.remap(destination, e.rotations[rotation]);
  const p = assignment(source, target, true, true);
  const pending = target.map((_, i) => i),
    stages = [];
  let replay = source;
  const prefix = [];
  if (signs(p)[1]) {
    // Prefer a parity turn away from the anchor and already matched units.
    const cost = ({ map }) =>
      p.reduce(
        (s, j, i) =>
          s +
          (map[i] === i ? 0 : (target[anchor]?.includes(i) ? 100 : 0) + (i === j ? 1 : map[i] === j ? -1 : 0)),
        0,
      );
    balance(p, prefix, turns.slice().sort((a, b) => cost(a) - cost(b))[0].id);
  }
  const distance = (i) => target[i].filter((j) => p[j] !== j).length;
  while (pending.length) {
    pending.sort((i, j) => distance(i) - distance(j) || i - j);
    const owner = pending.splice(
      !stages.length && pending.includes(anchor) ? pending.indexOf(anchor) : 0,
      1,
    )[0];
    const path = stages.length ? [] : prefix;
    for (const b of target[owner]) {
      if (p[b] === b) continue;
      if (e.count[b] === 1) throw Error('Unaligned center in demo.');
      settle(p, p.indexOf(b), path);
    }
    const reduced = reduceTurns(path);
    stages.push({ owner, path: reduced });
    replay = words(replay, reduced);
    for (const { owner: i } of stages)
      if (e.key(replay[i]) !== e.key(target[i]))
        throw Error('Demo checkpoint failed for piece ' + (i + 1) + '.');
  }
  if (signature(replay) !== signature(target)) throw Error('Demo missed its labeled target.');
  return { rotation, stages };
}
