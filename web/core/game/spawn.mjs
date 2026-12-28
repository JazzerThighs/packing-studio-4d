import { puzzle } from '../geometry.mjs';
import { distance2 } from '../shapes.mjs';
import { random } from '../random.mjs';
import { corePlacements, gameCatalog, inventoryFor, matchingPlacements, orderedStart, placementPool, positionMask } from './catalog.mjs';
import { refill } from './state.mjs';
import { everyTurn } from './rules.mjs';
import { centerAssignments } from './centers.mjs';
import { occupiedBy, settleGroups, units } from './groups.mjs';
import { resolve, rollGravity, settle } from './resolve.mjs';
import { releaseGroups } from './release.mjs';
import { rebuild } from './rebuild.mjs';
import { gameInput, gameTurns } from './turns.mjs';

const all = puzzle.pts.map((_, i) => i);
const distance = puzzle.pts.map((p) => puzzle.pts.map((q) => distance2(p, q)));

export function available(state) {
  const ticket = gameCatalog(state.rules.shapeRule, state.rules.eitherScrew)[state.queue[0]];
  const occupied = occupiedBy(state.stack);
  const loose = occupiedBy(state.released);
  const moving = everyTurn(state.rules);
  const canFall = moving && !state.deferred && settle(state) !== state;
  const pool = placementPool(ticket, occupied, state.rules.priority);
  let { fits, eligible } = pool;
  let centers = null;
  if (state.released.length && !canFall) {
    const joint = centerAssignments(state.released, occupied, fits);
    fits = joint.fits;
    if (state.rules.priority === 'classic' && fits.length) {
      const best = fits.reduce((tier, row) => Math.min(tier, row.classicTier), 2);
      eligible = fits.filter((row) => row.classicTier === best);
    } else eligible = fits;
    centers = joint.forRows(eligible);
  }
  // The origin has no sticker or moving marker. Only offer it once
  // all ordinary footprints have been excluded, before deciding loss.
  let coreOnly = false;
  if (!fits.length && state.rules.virtualCore) {
    fits = corePlacements(ticket).filter((row) => !(row.mask & occupied));
    if (state.released.length && !canFall) fits = centerAssignments(state.released, occupied, fits).fits;
    eligible = fits;
    centers = null;
    coreOnly = !!fits.length;
  }
  const inventory = coreOnly ? [0, 0, 0, 0] : moving ? ticket.inventory : inventoryFor(eligible);
  if (centers && state.active.length) eligible = eligible.filter(centers(state.active).allows);
  const settlement = rebuild(state);
  if (state.fallback && settlement.ready) {
    const free = eligible.filter((r) => !(r.mask & loose));
    eligible = free.length ? free : fits.filter((r) => !(r.mask & loose));
  }
  return { ticket, occupied, loose, fits, eligible, inventory, settlement, centers, canFall, coreOnly };
}

export function matches(state, pool = available(state)) {
  if (!pool.settlement.ready) return [];
  if (state.fallback) return pool.eligible.filter((r) => !(r.mask & pool.loose));
  return matchingPlacements(pool.eligible, positionMask(state.active), pool.loose);
}

// Every ordered prefix is dispersed. Rotations preserve distances, so
// prefer clear starts, then the most joint fits, then a seeded tie break.
function rotatedStarts(pool) {
  const seed = orderedStart(pool.ticket, pool.inventory);
  const choices = [];
  let best = -1;
  for (const frame of puzzle.rotations) {
    const active = seed.map((i) => frame[i]);
    const mask = positionMask(active);
    if (pool.loose & mask) continue;
    const count = pool.centers ? pool.centers(active).count : pool.eligible.length;
    if (pool.centers && !count) continue;
    const rank = count + (mask & pool.occupied ? 0 : pool.eligible.length + 1);
    if (rank < best) continue;
    if (rank > best) choices.length = 0;
    best = rank;
    choices.push(active);
  }
  return choices;
}

// Search alternate inventories in the same classes if every rotation
// intersects moving material. Never use a time or work limit as a loss.
export function alternateStarts(pool, limit = 4096) {
  const candidates = [];
  let best = [-1, -1, -1], visited = 0;
  const free = all.filter((i) => !(pool.loose & (1n << BigInt(i))));
  const buckets = pool.inventory.map((n, k) => ({
    n, slots: free.filter((i) => puzzle.count[i] === 4 - k),
  })).filter((b) => b.n).sort((a, b) => a.slots.length - b.slots.length);
  if (buckets.some((b) => b.n > b.slots.length)) return [];
  const active = [];
  function visit(k, start, left, min, sum) {
    if (visited++ >= limit) return;
    if (k === buckets.length) {
      const mask = positionMask(active);
      if ((pool.centers && !pool.centers(active).count) || matchingPlacements(pool.eligible, mask).length) return;
      const rank = [mask & pool.occupied ? 0 : 1, min, sum];
      const diff = rank.findIndex((value, i) => value !== best[i]);
      if (diff >= 0 && rank[diff] < best[diff]) return;
      if (diff >= 0) candidates.length = 0;
      best = rank;
      candidates.push(active.slice());
      return;
    }
    const { slots } = buckets[k];
    const options = [];
    for (let i = start; i <= slots.length - left; i++) {
      const x = slots[i];
      const d = active.map((p) => distance[x][p]);
      options.push({ x, i, clear: Number(!(pool.occupied & (1n << BigInt(x)))),
        near: Math.min(min, ...d), total: sum + d.reduce((a, b) => a + b, 0) });
    }
    options.sort((a, b) => b.clear - a.clear || b.near - a.near || b.total - a.total);
    for (const { x, i, near, total } of options) {
      if (visited >= limit) break;
      active.push(x);
      if (left > 1) visit(k, i + 1, left - 1, near, total);
      else visit(k + 1, 0, buckets[k + 1]?.n, near, total);
      active.pop();
    }
  }
  visit(0, 0, buckets[0]?.n, Infinity, 0);
  return candidates;
}

// Search for a one-turn witness when the ordinary deals fail. Construct
// the four starting slots by inverting a real move, then verify the
// resulting position with the same turn and settlement tests as play.
export function jointStart(state, pool, limit = 4096) {
  if (everyTurn(state.rules)) return null;
  const released = new Set(units(state.released));
  for (const turn of gameTurns) {
    if (limit-- <= 0) return null;
    const result = gameInput({ ...state, active: [] }, turn.id)?.field;
    if (!result) continue;
    if (!rebuild(result).ready) continue;
    const moved = occupiedBy(result.released);
    for (const row of pool.eligible) {
      if (limit-- <= 0) return null;
      if (row.mask & moved) continue;
      const active = gameInput({ ...state, released: [], active: row.positions }, turn.id ^ 1).field.active;
      const spare = pool.inventory.map((n, k) => n - row.counts[k]);
      for (const i of all) {
        const k = 4 - puzzle.count[i];
        if (!spare[k] || released.has(i) || active.includes(i)) continue;
        active.push(i);
        spare[k]--;
      }
      if (spare.some(Boolean) || matchingPlacements(pool.eligible, positionMask(active)).length) continue;
      const start = { ...state, active, fallback: false };
      const end = gameInput(start, turn.id).field;
      if (matches(end).some((r) => r.key === row.key)) return { active, action: turn.id, key: row.key };
    }
  }
  return null;
}

function spread(state, pool, events, limit) {
  if (pool.coreOnly) {
    events.push({ type: 'spawn', origin: state.queue[0], active: [], fallback: true, core: true });
    return { ...state, active: [], fallback: true };
  }
  const draw = random(state.rng);
  let choices = rotatedStarts(pool);
  if (!choices.length) choices = alternateStarts(pool, limit);
  const active = choices.length ? choices[draw(choices.length)] : jointStart(state, pool, limit)?.active ?? [];
  const fallback = !active.length;
  events.push({ type: 'spawn', origin: state.queue[0], active, fallback });
  return { ...state, active, fallback, rng: draw.snapshot() };
}

// An early band lock can remove the entire preferred tier. Reuse the
// dispersed field whenever it still covers the remaining inventory.
// A change of tier here must not trigger a forced lock or a clear.
export function afterBandLock(state, events) {
  const pool = available(state);
  if (!pool.fits.length) return topOut(state, events);
  if (pool.coreOnly) return state.fallback ? state : spread(state, pool, events);
  const counts = puzzle.score(state.active);
  if (!state.fallback && pool.eligible.length && pool.inventory.every((n, k) => n <= counts[k]))
    return state;
  const next = { ...state, active: [], fallback: false };
  return spread(next, available(next), events);
}

function lock(state, row, events) {
  const proposal = rebuild(state, row.mask);
  if (!proposal.ready) throw Error('Blocked placement');
  const placement = {
    id: state.nextId, origin: state.queue[0], pieceId: row.pieceId,
    letter: row.letter, kind: row.kind, positions: row.positions.slice(),
  };
  const settled = settleGroups(state.stack, proposal.groups);
  if (proposal.groups.length) events.push({ type: 'rebuild', groups: proposal.groups });
  events.push({ type: 'lock', placement, points: 100 });
  const next = {
    ...state, stack: [...settled, placement], active: [], released: [], nextId: state.nextId + 1,
    score: state.score + 100, pieces: state.pieces + 1, fallback: false,
    queue: state.queue.slice(1), holdUsed: false,
    deferred: false, fragmentTurns: Math.max(0, (state.fragmentTurns ?? 0) - 1),
  };
  return resolve(rollGravity(next), events);
}

export function topOut(state, events) {
  events.push({ type: 'topOut', origin: state.queue[0] });
  return { ...state, active: [], fallback: false, over: true };
}

export function deal(state, choice = null, events = [], limit, redeal = false) {
  let next = choice ? lock(state, choice, events) : state;
  for (;;) {
    if (next.rules.gravity && next.rules.gravityDirection === 'random' && !next.randomPlane)
      next = rollGravity(next);
    next = refill(next);
    if (!redeal) next = releaseGroups(next, 0, events);
    redeal = false;
    next = { ...next, active: [], fallback: false };
    const pool = available(next);
    if (!pool.fits.length && !pool.canFall) return topOut(next, events);
    if (pool.fits.length !== 1 || !pool.settlement.ready || (pool.fits[0].mask & pool.loose))
      return spread(next, pool, events, limit);
    next = lock(next, pool.fits[0], events);
  }
}
