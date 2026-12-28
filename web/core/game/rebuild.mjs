import { distance2 } from '../shapes.mjs';
import { corePlacements, gameCatalog, positionMask } from './catalog.mjs';
import { core, keyOf, points } from './lattice.mjs';
import { isScrew } from './pieces.mjs';
import { components, occupiedBy } from './groups.mjs';

export function fragmentShape(positions) {
  const distances = positions.flatMap((p, i) => positions.slice(i + 1).map((q) =>
    distance2(points[p], points[q])));
  return distances.sort((a, b) => a - b).join(',');
}

// Always read the actual hand from the strict catalog, even when a
// single draw accepts both. Unfoldable can give several readings per key.
export function readings(positions, shapeRule) {
  const key = keyOf(positions);
  return Object.values(gameCatalog(shapeRule)).map((t) => positions.includes(core)
    ? corePlacements(t).find((row) => row.key === key) : t.byKey[key]).filter(Boolean);
}

const category = (id, rules) => rules.eitherScrew && isScrew(id) ? 'screw' : id;

function allowed(id, origin, rules) {
  const kind = category(id, rules);
  return (!rules.originalShape || category(origin, rules) === kind) &&
    (!rules.queueShapes || rules.pool.some((other) => category(other, rules) === kind));
}

// Fewest candidates first, with stable input-order tie breaks. A failed
// branch reserves nothing. A pool always consumes all of its units.
export function exactCover(mask, rows) {
  const byPosition = new Map();
  for (const row of rows) {
    if ((mask & row.mask) !== row.mask) continue;
    for (const i of row.positions) {
      if (!byPosition.has(i)) byPosition.set(i, []);
      byPosition.get(i).push(row);
    }
  }
  const failed = new Set();
  function visit(left) {
    if (!left) return [];
    if (failed.has(left)) return null;
    let choices;
    for (let i = 0; i < points.length; i++) {
      if (!(left & (1n << BigInt(i)))) continue;
      const available = (byPosition.get(i) ?? []).filter((row) => (left & row.mask) === row.mask);
      if (!available.length) {
        failed.add(left);
        return null;
      }
      if (!choices || available.length < choices.length) choices = available;
      if (choices.length === 1) break;
    }
    for (const row of choices ?? []) {
      const tail = visit(left ^ row.mask);
      if (tail) return [row, ...tail];
    }
    failed.add(left);
    return null;
  }
  return visit(mask);
}

function partition(groups, rules) {
  const catalog = gameCatalog(rules.shapeRule);
  const origin = groups[0].origin;
  const prior = groups.map((g) => keyOf(g.positions));
  const preferred = groups.map((g) => g.pieceId);
  const ids = [...new Set([...preferred, ...Object.values(catalog).map((t) => t.id)])]
    .filter((id) => catalog[id] && allowed(id, origin, rules));
  const shared = rules.classic && rules.sharedCell;
  const hasCore = groups.some((group) => group.positions.includes(core));
  const rowsFor = (id) => hasCore ? [...catalog[id].rows, ...corePlacements(catalog[id])] : catalog[id].rows;
  const byKey = (id, key) => {
    const row = catalog[id].byKey[key] ?? (hasCore && corePlacements(catalog[id]).find((r) => r.key === key));
    return row && (!shared || row.cells.length) ? row : null;
  };
  // Reuse every existing reading if it already settles. This is also
  // the fast path when many whole groups have just been released.
  const same = prior.map((key, i) => [preferred[i], ...ids]
    .find((id) => ids.includes(id) && byKey(id, key)));
  let rows;
  if (same.every(Boolean)) rows = same.map((id, i) => byKey(id, prior[i]));
  else {
    const mask = occupiedBy(groups);
    const options = [];
    const seen = new Set();
    for (const id of ids) for (const row of rowsFor(id)) {
      if (shared && !row.cells.length) continue;
      if (seen.has(row.key) || (mask & row.mask) !== row.mask) continue;
      seen.add(row.key);
      options.push(row);
    }
    options.sort((a, b) => Number(prior.includes(b.key)) - Number(prior.includes(a.key)));
    rows = exactCover(mask, options);
    if (!rows || rows.length !== groups.length) return null;
  }
  // Keep unchanged footprints with their owners before reassigning any
  // mixed units. A queue origin survives changes in the resolved reading.
  const assigned = new Map();
  const remaining = [];
  for (const row of rows) {
    const i = prior.indexOf(row.key);
    if (i < 0) remaining.push(row);
    else assigned.set(i, row);
  }
  return groups.map((group, i) => {
    const row = assigned.get(i) ?? remaining.shift();
    const selected = ids.includes(group.pieceId) && byKey(group.pieceId, row.key) || row;
    return { ...group, positions: selected.positions.slice(), kind: selected.kind,
      pieceId: selected.pieceId, letter: selected.letter };
  });
}

// Called for normal, forced and fallback locks. No mutations are made
// until the complete proposal, including the new footprint, is valid.
export function rebuild(state, reserved = 0n) {
  const { rules, released } = state;
  const blocked = [], groups = [], pools = new Map();
  let used = occupiedBy(state.stack);
  if (reserved & used) blocked.push({ reason: 'Stack collision' });
  used |= reserved;
  for (const group of released) {
    const { positions, id, groupId } = group;
    const reject = (reason) => blocked.push({ id, groupId, reason });
    if (!positions.length || positions.length > 4 || new Set(positions).size !== positions.length) {
      reject('invalid group');
      continue;
    }
    const mask = positionMask(positions, rules.virtualCore);
    if (mask & used) reject('overlap');
    used |= mask;
    if (rules.classic ? rules.scattered : !rules.connected) groups.push(group);
    else if (positions.length < 4) {
      if (components([group]).length !== 1) reject('split');
      else if (rules.classic && rules.sharedCell && !points[positions[0]].some((side, axis) =>
        side && positions.every((i) => points[i][axis] === side))) reject('need a shared cell');
      else if (rules.originalShape && positions.length === 3 &&
        fragmentShape(positions) !== group.shapeAtRelease) reject('restore bar or elbow');
      else groups.push(group);
    } else {
      const key = category(group.origin, rules);
      if (!pools.has(key)) pools.set(key, []);
      pools.get(key).push(group);
    }
  }
  for (const pool of pools.values()) {
    const solution = partition(pool, rules);
    if (solution) groups.push(...solution);
    else for (const { id, groupId } of pool) blocked.push({ id, groupId, reason: 'rebuild shape' });
  }
  return { ready: !blocked.length, blocked, groups: blocked.length ? [] : groups };
}
