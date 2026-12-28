import { puzzle } from '../geometry.mjs';
import { initialState } from './state.mjs';
import { gameCatalog, positionMask } from './catalog.mjs';
import { core, capacity } from './lattice.mjs';
import { ticketCode, pieceKind } from './pieces.mjs';
import { clearLayers } from './resolve.mjs';
import { available, matches } from './spawn.mjs';

export const gameFormat = 'stack-it-up-4d/1';
export const saveVersion = 1;
const size = [3, 3, 3, 3];
const integer = (n, min = 0, max = Number.MAX_SAFE_INTEGER) => Number.isSafeInteger(n) && n >= min && n <= max;
const object = (x) => x && typeof x === 'object' && !Array.isArray(x);
function requireValue(ok, field) {
  if (!ok) throw Error('Invalid Stack It Up save · ' + field);
}

// Presentation, history, analysis and transient events are local to one tab.
export function gameFile({ state, pending }) {
  return { format: gameFormat, ruleVersion: saveVersion, dimensions: size.slice(),
    capacity: capacity(state.rules), state, pending };
}

export function readGame(file) {
  requireValue(object(file) && file.format === gameFormat && file.ruleVersion === saveVersion, 'format or rule version');
  requireValue(Array.isArray(file.dimensions) && file.dimensions.length === 4 &&
    size.every((n, i) => file.dimensions[i] === n), 'expected a 3×3×3×3 board');
  const s = file.state;
  requireValue(object(s) && object(s.rules) && integer(s.rng, 0, 0xffffffff), 'state or random stream');
  const state = initialState({ ...s.rules, seed: s.rng });
  const { rules } = state;
  requireValue(Object.keys(rules).every((k) => Object.hasOwn(s.rules, k)) &&
    file.capacity === capacity(rules), 'rules or board capacity');
  const tickets = gameCatalog(rules.shapeRule);
  const validId = (id) => Number.isInteger(id) && Object.hasOwn(tickets, id);
  requireValue(Array.isArray(s.queue) && integer(s.queue.length, 7, 6 + rules.pool.length) &&
    s.queue.every(validId) && s.queue.slice(2).every((id) => rules.pool.includes(id)) &&
    (s.held === null || validId(s.held)), 'queue or Hold');
  state.queue = s.queue.slice();
  state.held = s.held;
  for (const key of ['holdUsed', 'over', 'fallback', 'deferred']) {
    requireValue(typeof s[key] === 'boolean', key);
    state[key] = s[key];
  }
  for (const key of ['board', 'rotation', 'score', 'pieces', 'clears', 'moves', 'nextId', 'nextGroup', 'fragmentTurns']) {
    requireValue(integer(s[key]), key);
    state[key] = s[key];
  }
  requireValue(state.board < puzzle.boards.length && state.rotation < puzzle.rotations.length, 'pose');
  requireValue(s.nextId === s.pieces + 1 && s.nextGroup > 0 && s.fragmentTurns <= s.clears &&
    (!s.deferred || s.pieces > 0) && (!s.fragmentTurns || (rules.classic && rules.fragments)) &&
    s.score === 100 * s.pieces + 500 * s.clears, 'counters');
  requireValue(s.releasedAt === null || integer(s.releasedAt, 0, s.pieces), 'release counter');
  state.releasedAt = s.releasedAt;
  for (const key of ['gravityPlane', 'randomPlane']) {
    requireValue(s[key] === null || clearLayers.some((layer) =>
      layer.key === s[key] && (key !== 'randomPlane' || layer.side)), key);
    state[key] = s[key];
  }
  requireValue(!rules.gravity || rules.gravityDirection !== 'random' || s.randomPlane, 'random direction');

  const origins = new Map(), owners = new Set(), groups = new Set();
  function population(list, released) {
    requireValue(Array.isArray(list) && list.length <= file.capacity, 'population');
    const occupied = new Set();
    return list.map((g) => {
      requireValue(object(g) && validId(g.origin) && validId(g.pieceId) && integer(g.id, 1, s.pieces) &&
        ticketCode(g.pieceId) === g.letter && pieceKind(g.letter) === g.kind, 'placement identity');
      requireValue(Array.isArray(g.positions) && integer(g.positions.length, 1, 4), 'group size');
      const owner = origins.get(g.id) ?? { origin: g.origin, count: 0 };
      owner.count += g.positions.length;
      requireValue(owner.origin === g.origin && owner.count <= 4, 'placement ownership');
      origins.set(g.id, owner);
      for (const i of g.positions) {
        requireValue(integer(i, 0, file.capacity - 1) && !occupied.has(i), 'duplicate or invalid position');
        occupied.add(i);
      }
      const row = { id: g.id, origin: g.origin, pieceId: g.pieceId, letter: g.letter,
        kind: g.kind, positions: g.positions.slice() };
      if (!released) {
        requireValue(!owners.has(g.id), 'duplicate placement');
        owners.add(g.id);
        return row;
      }
      requireValue(integer(g.groupId, 1, s.nextGroup - 1) && !groups.has(g.groupId), 'release identity');
      groups.add(g.groupId);
      const n = g.positions.length;
      requireValue(n === 4 ? Object.values(tickets).some((t) => t.request === g.shapeAtRelease)
        : (n === 3 ? ['1,1,2', '1,1,4'].includes(g.shapeAtRelease)
          : g.shapeAtRelease === (n === 2 ? '1' : '')), 'shape at release');
      if (g.source !== undefined) {
        requireValue(rules.classic && ['group', 'whole', 'fragment', 'single'].includes(g.source), 'release type');
        row.source = g.source;
      }
      return { ...row, groupId: g.groupId, shapeAtRelease: g.shapeAtRelease };
    });
  }
  state.stack = population(s.stack, false);
  state.released = population(s.released, true);
  if (!s.clears)
    requireValue(origins.size === s.pieces && [...origins.values()].every((g) => g.count === 4), 'missing units');
  requireValue(Array.isArray(s.active) && s.active.length <= 10 &&
    s.active.every((i) => integer(i, 0, core - 1)), 'Active positions');
  state.active = s.active.slice();
  const active = positionMask(state.active);
  const pool = available(state);
  requireValue(!(active & pool.loose) && (!state.over || !state.fallback) &&
    (state.over || state.fallback ? !state.active.length : state.active.length >= 4), 'moving field');
  requireValue(state.over === (!pool.fits.length && !pool.canFall), 'top-out');
  if (state.fallback)
    requireValue(pool.coreOnly || state.released.length || state.deferred, 'crowded field');
  if (state.active.length) {
    const inventory = puzzle.score(state.active);
    requireValue(inventory.every((n, i) => n <= pool.ticket.inventory[i]) && !pool.coreOnly, 'active inventory');
    if (!state.released.length && !state.deferred)
      requireValue(inventory.every((n, i) => n === pool.inventory[i]), 'dealt inventory');
  }
  let pending = null;
  if (file.pending !== null) {
    const rows = matches(state, pool);
    requireValue(!state.over && object(file.pending) &&
      (rows.length > 1 || ((state.fallback || state.deferred) && rows.length)),
      'placement chooser');
    const { key } = file.pending;
    requireValue((key === null && !state.fallback && rows.length > 1) ||
      rows.some((row) => row.key === key), 'placement preview');
    pending = { key };
  }
  return { state, pending, history: [], events: [], revision: 0 };
}
