import { puzzle } from '../geometry.mjs';
import { defaultShapeRule, distance2, latticeShape, shapeOptions, shapeRules } from '../shapes.mjs';
import { core, edges, keyOf, points } from './lattice.mjs';
import { queueIds, ticketCode } from './pieces.mjs';
export { queueIds, defaultPool } from './pieces.mjs';

// Ordered positions from tools/audit-game-spawns.mjs. Preserve the order
// within each class when reducing a deal. Each route uses that class prefix.
const seeds = {
  '0022': [13, 31, 45, 69],
  '1221': [13, 28, 34, 18, 58, 78],
  '1222': [13, 31, 36, 38, 6, 76, 78],
  '1331': [13, 28, 34, 45, 24, 52, 56, 64],
  '1332': [13, 31, 36, 38, 41, 0, 17, 76, 78],
  '2222': [13, 31, 36, 38, 0, 77, 52, 70],
  '2331': [13, 28, 34, 47, 20, 26, 58, 62, 68],
  '2332': [13, 31, 36, 38, 41, 0, 8, 52, 72, 78],
};

const bits = points.map((_, i) => 1n << BigInt(i));
export function positionMask(positions, withCore = false) {
  let mask = 0n;
  for (const i of positions) {
    if (!Number.isInteger(i) || i < 0 || i >= (withCore ? bits.length : core)) throw RangeError('Invalid game position');
    if (mask & bits[i]) throw Error('Repeated game position');
    mask |= bits[i];
  }
  return mask;
}

// A planar footprint has no handedness in a three-dimensional cell.
// Only a screw uses a signed volume, in the original Stack frame.
export function resolvedLetter({ kind, points }) {
  if (kind === 'L') return 'J/L';
  if (kind === 'S') return 'S/Z';
  if (kind !== 'D') return kind;
  const neighbors = points.map((p) => points.filter((q) => distance2(p, q) === 1));
  const path = [points[neighbors.findIndex((n) => n.length === 1)]];
  while (path.length < 4) {
    const next = neighbors[points.indexOf(path.at(-1))].find((p) => !path.includes(p));
    path.push(next);
  }
  // Reversing the path reverses all three steps and their order, so
  // the determinant has the same sign from either end.
  const axes = points[0].flatMap((v, k) => points.some((p) => p[k] !== v) ? [k] : []);
  const [a, b, c] = path.slice(1).map((p, i) => axes.map((k) => p[k] - path[i][k]));
  const det = (u, v) => u[0] * v[1] - u[1] * v[0];
  const volume = a[2] * det(b, c) - b[2] * det(a, c) + c[2] * det(a, b);
  return volume > 0 ? 'D' : 'F';
}

export function inventoryFor(rows) {
  const counts = [0, 0, 0, 0];
  for (const row of rows)
    for (let k = 0; k < 4; k++) counts[k] = Math.max(counts[k], row.counts[k]);
  return counts;
}

// Shared geometry belongs to the original positions, even across a seam.
// Copy the arrays so freezing the game catalog never freezes Studio data.
function footprint(g, withCore = false) {
  const positions = Object.freeze(g.slice().sort((a, b) => a - b));
  const counts = Object.freeze(puzzle.score(withCore ? g.filter((p) => p !== core) : g));
  const cells = [];
  for (const [axis, side] of points[g[0]].entries())
    if (side && g.every((i) => points[i][axis] === side)) cells.push(2 * axis + Number(side > 0));
  return {
    positions, key: keyOf(g), mask: positionMask(g, withCore), counts,
    composition: counts.join(''), cells: Object.freeze(cells),
  };
}

function makeTicket(rule, id, rows, eitherScrew = false) {
  const request = ticketCode(id, eitherScrew);
  const byComposition = Object.create(null), byKey = Object.create(null);
  for (const row of rows) {
    (byComposition[row.composition] ??= []).push(row);
    byKey[row.key] = row;
  }
  for (const group of Object.values(byComposition)) Object.freeze(group);
  const inventory = Object.freeze(inventoryFor(rows));
  const seed = seeds[inventory.join('')];
  if (!seed) throw Error('Missing game seed for ' + request + ' under ' + rule);
  return Object.freeze({
    id, request, rule, inventory, seed: Object.freeze(seed),
    rows: Object.freeze(rows), byKey: Object.freeze(byKey), byComposition: Object.freeze(byComposition),
  });
}

const catalogs = new Map();
let footprints;
export function gameCatalog(rule = defaultShapeRule, eitherScrew = false) {
  if (typeof rule !== 'string' || !Object.hasOwn(shapeRules, rule)) throw Error('Unknown game shape rule');
  if (typeof eitherScrew !== 'boolean') throw Error('Invalid screw preference');
  if (!catalogs.has(rule)) catalogs.set(rule, buildCatalogs(rule));
  const catalogsForRule = catalogs.get(rule);
  return eitherScrew ? catalogsForRule.either : catalogsForRule.strict;
}

function buildCatalogs(rule) {
  footprints ??= puzzle.all.map((g) => footprint(g));
  const lists = Object.fromEntries(Object.keys(queueIds).map((name) => [name, []]));
  for (const base of footprints) {
    // shapeOptions already combines all seams for a particular kind.
    for (const form of shapeOptions(base.positions, rule)) {
      const kind = form.kind, letter = resolvedLetter(form);
      const spatial = kind === 'D' || kind === 'B';
      const row = Object.freeze({
        ...base, kind, letter, pieceId: queueIds[letter],
        classicTier: spatial ? 0 : 2 - base.cells.length,
      });
      lists[letter].push(row);
    }
  }
  const tickets = Object.create(null);
  for (const [request, rows] of Object.entries(lists))
    if (rows.length) tickets[queueIds[request]] = makeTicket(rule, queueIds[request], rows);
  const both = makeTicket(rule, queueIds.D, [...lists.D, ...lists.F], true);
  const either = Object.freeze({
    ...tickets, [queueIds.D]: both, [queueIds.F]: Object.freeze({ ...both, id: queueIds.F }),
  });
  return { strict: Object.freeze(tickets), either };
}

// Grow connected sets from the fixed origin only. These rows never
// contribute to the ordinary inventory or its dispersed starting seeds.
let coreRows;
export function corePlacements(ticket) {
  if (ticket.rule !== 'extrinsic') return [];
  if (!coreRows) {
    let sets = [[core]];
    for (let n = 1; n < 4; n++) {
      const unique = new Map();
      for (const set of sets) for (const p of set) for (const q of edges[p]) {
        if (set.includes(q)) continue;
        const expanded = [...set, q];
        unique.set(keyOf(expanded), expanded);
      }
      sets = [...unique.values()];
    }
    coreRows = sets.map((set) => {
      const coords = set.map((i) => points[i]);
      const kind = latticeShape(coords);
      const letter = resolvedLetter({ kind, points: coords });
      return Object.freeze({ ...footprint(set, true), kind, letter, pieceId: queueIds[letter],
        classicTier: 2, core: true });
    });
  }
  return coreRows.filter((row) => ticket.request === 'D/F' ? row.kind === 'D' : row.pieceId === ticket.id);
}

// Count forced fits across all tiers. Apply Classic preferences to the
// remaining playable pool only, before calculating a reduced inventory.
export function placementPool(ticket, occupied = 0n, priority = 'all') {
  if (priority !== 'all' && priority !== 'classic') throw Error('Unknown placement priority');
  const fits = ticket.rows.filter((row) => !(row.mask & occupied));
  let eligible = fits;
  if (priority === 'classic' && fits.length) {
    const tier = fits.reduce((best, row) => Math.min(best, row.classicTier), 2);
    eligible = fits.filter((row) => row.classicTier === tier);
  }
  return { fits, eligible, inventory: inventoryFor(eligible) };
}

export function orderedStart(ticket, inventory = ticket.inventory, rotation = 0) {
  const frame = puzzle.rotations[rotation];
  if (!Number.isInteger(rotation) || !frame) throw RangeError('Invalid game rotation');
  if (
    !Array.isArray(inventory) ||
    inventory.length !== 4 ||
    !ticket.inventory.every((max, k) => Number.isInteger(inventory[k]) && inventory[k] >= 0 && inventory[k] <= max)
  )
    throw RangeError('Invalid active inventory');
  const left = inventory.slice();
  const active = [];
  for (const i of ticket.seed) {
    const k = 4 - puzzle.count[i];
    if (left[k] > 0) {
      active.push(frame[i]);
      left[k]--;
    }
  }
  return active;
}

// Only the selected four must be clear. Spares are allowed to overlap Stack.
export function matchingPlacements(rows, active, blocked = 0n) {
  const free = active & ~blocked;
  return rows.filter((row) => (row.mask & free) === row.mask);
}
