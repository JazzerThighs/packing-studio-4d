import { puzzle as e } from './geometry.mjs';
import { placementCategories, scoreKey, checkCriteria, symmetric, counts, scores } from './criteria.mjs';
import { defaultShapeRule, shapeKeys, shapeOptions } from './shapes.mjs';
import { matchRotation } from './moves.mjs';

const tag = (g) => scoreKey(g) + '/' + e.key(g.filter((i) => e.count[i] === 1));
const catalogs = new Map();
function placements(shapeRule) {
  if (catalogs.has(shapeRule)) return catalogs.get(shapeRule);
  const rows = e.all.map((g) => ({
    g,
    key: e.key(g),
    tag: tag(g),
    variants: shapeOptions(g, shapeRule).map(({ kind }) => placementCategories(g, kind)),
  }));
  const byKey = new Map(rows.map((row) => [row.key, row]));
  const candidates = e.boards.map((b) => b.rows.map((g) => byKey.get(e.key(g))));
  const centers = candidates.map((list) => new Set(list.map((row) => row.tag)));
  const catalog = { rows, candidates, centers };
  catalogs.set(shapeRule, catalog);
  return catalog;
}
const mirrors = [0, 1, 2, 3].map((k) => e.pts.map((p) => e.id(p.map((v, i) => (i === k ? -v : v)))));
function random(seed) {
  let x = seed >>> 0;
  return (n) => {
    x = (x + 0x6d2b79f5) | 0;
    let t = Math.imul(x ^ (x >>> 15), 1 | x);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * n);
  };
}

// Each attempt covers a single frame. Only single-piece placements are cached.
function attempt({ base, locked, shapeLocks, mode, ranges, symmetry, shapeRule }, rnd, cap) {
  const { rows, candidates, centers } = placements(shapeRule);
  const board = mode === 'physical' ? rnd(16) : -1;
  let rotation = 0;
  if (base && board >= 0) {
    let ok = false;
    for (let i = 0; i < 100 && !ok; i++) {
      rotation = rnd(192);
      ok = e.remap(base, e.rotations[rotation]).every((g) => centers[board].has(tag(g)));
    }
    if (!ok) return { nodes: 0 };
  }
  const frame = e.rotations[rotation],
    fixed = base && e.remap(base, frame);
  const need = new Map(),
    pinned = new Map(),
    ban = new Set();
  // A named locked shape consumes its own signature before the wildcards.
  const required = new Map();
  if (fixed) {
    fixed.forEach((g, i) => {
      if (locked.includes(i)) {
        pinned.set(e.key(g), i);
        g.forEach((j) => ban.add(j));
      } else {
        const key = tag(g);
        need.set(key, (need.get(key) || 0) + 1);
        if (shapeLocks[i]) {
          if (!required.has(key)) required.set(key, new Map());
          const rules = required.get(key),
            kind = shapeLocks[i];
          if (!rules.has(kind)) rules.set(kind, { remaining: 0 });
          rules.get(kind).remaining++;
        }
      }
    });
  }
  const constraints = Object.entries(ranges).map(([key, [lo, hi]]) => ({ key, lo, hi, count: 0 }));
  const pieces = new Map();
  for (const row of board < 0 ? rows : candidates[board]) {
    const pin = pinned.get(row.key);
    if (pin === undefined && fixed && (!need.has(row.tag) || row.g.some((i) => ban.has(i)))) continue;
    const variants = [];
    const seen = row.variants.length > 1 ? new Set() : null;
    for (const cats of row.variants) {
      const kind = cats[0];
      if (pin !== undefined && shapeLocks[pin] && kind !== shapeLocks[pin]) continue;
      if (constraints.some((c) => c.lo === 20 && !cats.includes(c.key))) continue;
      const rules = constraints.filter((c) => cats.includes(c.key));
      if (rules.some((c) => !c.hi)) continue;
      const demand = pin === undefined ? required.get(row.tag)?.get(kind) : null;
      // Do not branch on equivalent readings. Only a range or a lock
      // can distinguish them. Keep the default reading first.
      if (seen) {
        const id = demand ? kind : rules.map((c) => c.key).join('/');
        if (seen.has(id)) continue;
        seen.add(id);
      }
      variants.push({ g: row.g, tag: row.tag, pin, kind, rules, demand });
    }
    if (variants.length) pieces.set(row.key, { ...row, variants });
  }
  // A reflection orbit is chosen together, so rare symmetric results do not
  // rely on rejection sampling complete, usually asymmetric, packings.
  const mirror = symmetry === 'self' ? mirrors[rnd(4)] : null;
  const options = e.pts.map(() => []);
  for (const row of pieces.values()) {
    const other = mirror ? pieces.get(e.key(row.g.map((j) => mirror[j]))) : row;
    if (!other || other.key < row.key) continue;
    if (other !== row && row.g.some((i) => other.g.includes(i))) continue;
    // Reflection constrains the positions. Each member of the orbit
    // still gets exactly one independent, legal reading.
    for (const first of row.variants) {
      if (row === other) addChoice([first]);
      else for (const second of other.variants) addChoice([first, second]);
    }
  }
  function addChoice(members) {
    const cells = members.flatMap((m) => m.g);
    const rules = new Map(),
      tags = new Map();
    for (const m of members) {
      for (const rule of m.rules) rules.set(rule, (rules.get(rule) || 0) + 1);
      if (fixed && m.pin === undefined) tags.set(m.tag, (tags.get(m.tag) || 0) + 1);
    }
    const reservations = members.map((m) => m.demand).filter(Boolean);
    const choice = { members, cells, rules: [...rules], tags: [...tags], reservations };
    for (const i of cells) options[i].push(choice);
  }
  const used = new Uint8Array(80),
    chosen = [];
  let nodes = 0;
  function legal(opt) {
    for (const i of opt.cells) if (used[i]) return false;
    for (const [tag, n] of opt.tags) {
      const available = need.get(tag) - n;
      if (available < 0) return false;
      if (required.has(tag)) {
        let min = 0;
        for (const demand of required.get(tag).values()) {
          const covered = opt.reservations.filter((d) => d === demand).length;
          min += Math.max(0, demand.remaining - covered);
        }
        if (available < min) return false;
      }
    }
    for (const [c, n] of opt.rules) if (c.count + n > c.hi) return false;
    return true;
  }
  function answer(groups, members) {
    return shapeRule === 'unfoldable' ? { groups, interpretations: members.map((m) => m.kind) } : { groups };
  }
  function finish() {
    const result = chosen.map((row) => row.g);
    if (symmetry === 'distinct' && symmetric(result)) return null;
    if (!fixed) return answer(result, chosen);
    if (matchRotation(fixed, result, false) >= 0) return null;
    const ordered = Array(20).fill(null);
    for (const row of chosen) if (row.pin !== undefined) ordered[row.pin] = row;
    for (const row of chosen)
      if (row.pin === undefined) {
        const eligible = (g, k) => !ordered[k] && tag(g) === row.tag;
        let i = fixed.findIndex((g, k) => shapeLocks[k] === row.kind && eligible(g, k));
        if (i === -1) i = fixed.findIndex((g, k) => !shapeLocks[k] && eligible(g, k));
        if (i === -1) return null;
        ordered[i] = row;
      }
    // Correct a possible odd corner assignment by exchanging equal signatures.
    // Move the selected reading with its placement throughout this permutation.
    const groups = () => ordered.map((m) => m.g);
    if (!e.compare(fixed, groups(), true).ok) {
      let corrected = false;
      outer: for (let i = 0; i < 20; i++)
        for (let j = 0; j < i; j++) {
          if (
            locked.includes(i) ||
            locked.includes(j) ||
            ordered[i].tag !== ordered[j].tag ||
            e.score(ordered[i].g)[0] !== 1 ||
            (shapeLocks[i] && shapeLocks[i] !== ordered[j].kind) ||
            (shapeLocks[j] && shapeLocks[j] !== ordered[i].kind)
          )
            continue;
          [ordered[i], ordered[j]] = [ordered[j], ordered[i]];
          if (e.compare(fixed, groups(), true).ok) {
            corrected = true;
            break outer;
          }
          [ordered[i], ordered[j]] = [ordered[j], ordered[i]];
        }
      if (!corrected) return null;
    }
    // Return in the pin's coordinate frame, retaining both IDs and fixed positions.
    return answer(
      e.remap(
        groups(),
        frame.map((_, i) => frame.indexOf(i)),
      ),
      ordered,
    );
  }
  function visit() {
    nodes++;
    const left = 20 - chosen.length;
    for (const c of constraints) if (c.count + left < c.lo) return null;
    if (!left) return finish();
    let choices,
      ties = 0;
    for (let i = 0; i < 80; i++)
      if (!used[i]) {
        const pool = [];
        for (const opt of options[i])
          if (legal(opt)) {
            pool.push(opt);
            if (choices && pool.length > choices.length) break;
          }
        if (!pool.length) return null;
        if (!choices || pool.length < choices.length) {
          choices = pool;
          ties = 1;
        } else if (pool.length === choices.length && !rnd(++ties)) choices = pool;
      }
    for (let i = choices.length - 1; i > 0; i--) {
      const j = rnd(i + 1);
      [choices[i], choices[j]] = [choices[j], choices[i]];
    }
    if (constraints.length) {
      const priority = (opt) => opt.rules.reduce((s, [r, n]) => s + n * Math.max(0, r.lo - r.count), 0);
      choices.sort((a, b) => priority(b) - priority(a));
    }
    for (const opt of choices) {
      if (nodes >= cap) break;
      for (const i of opt.cells) used[i] = 1;
      for (const [tag, n] of opt.tags) need.set(tag, need.get(tag) - n);
      for (const [c, n] of opt.rules) c.count += n;
      for (const demand of opt.reservations) demand.remaining--;
      chosen.push(...opt.members);
      const answer = visit();
      if (answer) return answer;
      chosen.length -= opt.members.length;
      for (const demand of opt.reservations) demand.remaining++;
      for (const [c, n] of opt.rules) c.count -= n;
      for (const [tag, n] of opt.tags) need.set(tag, need.get(tag) + n);
      for (const i of opt.cells) used[i] = 0;
    }
    return null;
  }
  return { ...visit(), nodes, board, rotation };
}
// Draw once per search, including each endpoint of a pair. Explicit seeds
// allow deterministic replays in the engine tests.
export function randomSeed() {
  return globalThis.crypto.getRandomValues(new Uint32Array(1))[0];
}

export function generate(input = {}, progress = () => {}) {
  const options = {
    mode: 'physical',
    base: null,
    locked: [],
    shapeLocks: {},
    symmetry: 'any',
    ranges: {},
    budget: 48000,
    ...input,
    shapeRule: input.shapeRule ?? defaultShapeRule,
    seed: input.seed ?? randomSeed(),
  };
  const { base, locked, shapeLocks, ranges, seed, budget, shapeRule } = options;
  const check = checkCriteria(ranges, shapeRule, options.mode);
  if (check.status !== 'not_proven_impossible') return { ...check, groups: null, nodes: 0, attempts: 0, seed };
  if (base) {
    e.validate(base);
    const totals = counts(base, shapeRule);
    for (const [i, kind] of Object.entries(shapeLocks)) {
      if (!base[i] || !shapeKeys(shapeRule).includes(kind)) throw Error('Invalid shape lock.');
      if (locked.includes(+i) && !shapeOptions(base[i], shapeRule).some((f) => f.kind === kind))
        throw Error('The position and shape locks for piece ' + (+i + 1) + ' conflict.');
      if (ranges[kind]?.[1] === 0) throw Error('A locked shape is excluded by the filters.');
    }
    for (const k of [...scores, 'center', 'corner']) {
      if (ranges[k] && (totals[k] < ranges[k][0] || totals[k] > ranges[k][1]))
        throw Error('The chosen family fixes ' + k + ' at ' + totals[k] + '.');
    }
    if (locked.some((i) => !base[i] || !e.connected(base[i], e.edges)))
      throw Error('A locked piece is disconnected. Release it first.');
  } else if (locked.length || Object.keys(shapeLocks).length)
    throw Error('Locked placements require a source packing.');
  const rnd = random(seed);
  let nodes = 0,
    attempts = 0;
  while (nodes < budget && attempts < 64) {
    const result = attempt(options, rnd, Math.min(budget - nodes, base ? 4500 : 2500));
    nodes += result.nodes;
    attempts++;
    if (result.groups) return { status: 'found', ...result, nodes, attempts, seed };
    progress({ nodes, attempts });
  }
  return {
    status: 'exhausted',
    groups: null,
    nodes,
    attempts,
    seed,
    reason:
      'No match in ' +
      nodes.toLocaleString() +
      ' nodes (' +
      attempts +
      ' attempts). Inconclusive. Try another seed or widen the ranges.',
  };
}
