import { initialState } from './state.mjs';
import { afterBandLock, available, deal, matches, topOut } from './spawn.mjs';
import { gameInput } from './turns.mjs';
import { everyTurn, banded } from './rules.mjs';
import { resolve, rollGravity } from './resolve.mjs';
import { gameCatalog, positionMask } from './catalog.mjs';
import { rebuild } from './rebuild.mjs';
import { settleGroups } from './groups.mjs';

export function newGame(options) {
  const events = [];
  const state = deal(initialState(options), null, events);
  return { state, revision: 0, history: [], pending: null, events };
}

// The current placement already received its release attempt.
const redeal = (state, events) => deal(state, null, events, undefined, true);

// Events belong to this command only. Undo snapshots contain neither
// presentation data nor speculative reconstruction or search results.
function commit(session, state, events, pending = null) {
  const history = state.pieces === session.state.pieces || state.rules.science
    ? [...session.history.slice(-99), session.state]
    : [];
  return { state, history, revision: session.revision + 1, pending, events };
}

function turn(session, action) {
  const { state } = session;
  const result = gameInput(state, action);
  if (!result) return session;
  const { field } = result;
  const posed = field.board !== state.board || field.rotation !== state.rotation;
  if (!result.isTurn) return posed ? commit(session, field, [{ type: 'pose', action }]) : session;
  const events = [{ type: 'turn', action }];
  const moved = everyTurn(state.rules) && !state.deferred ? resolve(field, events) : field;
  if (!posed && moved === field && !field.released.length &&
      field.active.every((i) => state.active.includes(i))) return session;
  const next = { ...moved, moves: state.moves + 1 };
  const pool = available(next);
  if (!pool.fits.length && !pool.canFall) return commit(session, topOut(next, events), events);
  // A new clear can release material directly into Active. Preserve
  // the draw, Hold and latch, and re-deal only the dispersed inventory.
  const ordinaryAgain = next.fallback && next.rules.virtualCore && moved !== field &&
    !pool.coreOnly && available(state).coreOnly;
  if (ordinaryAgain || (pool.coreOnly && !next.fallback) || (moved !== field && ((pool.loose & positionMask(next.active)) ||
      (!next.fallback && pool.centers && !pool.eligible.length)))) {
    return commit(session, redeal(next, events), events);
  }
  const choices = matches(next, pool);
  if (choices.length === 1 && !next.fallback) return commit(session, deal(next, choices[0], events), events);
  const auto = !next.fallback && choices.length > 1 && state.rules.autoChoose;
  return commit(session, next, events, auto ? { key: null } : null);
}

// Replacing a game is reversible even with ordinary placement-only undo.
// The old history remains local and never crosses a share or reload.
export function importGame(session, restored) {
  const snapshot = { importedFrom: session.state, pending: session.pending };
  return { ...restored, revision: session.revision + 1, events: [],
    history: [...session.history.slice(-99), snapshot] };
}

export function earlyGroups(state) {
  if (!state.rules.classic || !state.rules.earlyLock || state.over) return [];
  return state.released.filter((g) => banded(state.rules, g) &&
    rebuild({ ...state, released: [g] }).ready);
}

function editRules(session, changes) {
  const { state } = session, before = state.rules;
  const { shapeRule, pool, virtualCore, eitherScrew } = before;
  const { rules } = initialState({ ...before, ...changes, shapeRule, pool, virtualCore, eitherScrew, seed: 0 });
  if (JSON.stringify(rules) === JSON.stringify(before)) return session;
  let next = { ...state, rules, fragmentTurns: rules.classic && rules.fragments ? state.fragmentTurns : 0 };
  if (!rules.classic && before.classic)
    next.released = state.released.map(({ source, ...group }) => group);
  const events = [];
  if (rules.gravity && rules.gravityDirection === 'random' && !next.randomPlane) next = rollGravity(next);
  // Preserve the current puzzle and random stream for edits that do
  // not change the inventory. A changed deal never earns a new release.
  if (rules.priority !== before.priority || everyTurn(rules) !== everyTurn(before)) {
    next = redeal(next, events);
  } else {
    const pool = available(next);
    if (!pool.fits.length && !pool.canFall) next = topOut(next, events);
    else {
      const rows = matches(next, pool);
      if (rows.length === 1 && !next.fallback) next = deal(next, rows[0], events);
      else if (rows.length > 1 && rules.autoChoose && !next.fallback)
        return commit(session, next, events, { key: null });
    }
  }
  return commit(session, next, events);
}

function replaceTicket(session, { slot, id }) {
  const { state } = session, { rules } = state;
  if (!rules.science || !['current', 'held', 'next'].includes(slot) || (slot === 'next' && !rules.chooseNext))
    return session;
  if (!(id === null && slot === 'held') && (!Number.isInteger(id) || !gameCatalog(rules.shapeRule)[id])) return session;
  if (slot === 'held') return id === state.held ? session : commit(session, { ...state, held: id }, []);
  const queue = state.queue.slice(), index = slot === 'current' ? 0 : 1;
  if (queue[index] === id) return session;
  queue[index] = id;
  const events = [];
  const edited = { ...state, queue };
  return commit(session, index ? edited : redeal(edited, events), events);
}

// A rejected action is an identity operation, including RNG and revision.
// Confirmation always identifies an exact footprint in the current revision.
export function gameCommand(session, command) {
  const { state, history, revision, pending } = session;
  const { type, key } = command;
  const events = [];
  if (type === 'undo') {
    if (!history.length) return session;
    const last = history.at(-1);
    return { state: last.importedFrom ?? last, history: history.slice(0, -1),
      revision: revision + 1, pending: last.pending ?? null, events };
  }
  if (state.over) return session;
  if (pending) {
    if (type === 'cancel') return { ...session, pending: null, revision: revision + 1, events };
    if (command.revision !== revision || !key) return session;
    const row = matches(state).find((r) => r.key === key);
    if (!row) return session;
    if (type === 'preview') return { ...session, pending: { key }, revision: revision + 1, events };
    if (type === 'confirm' && key === pending.key) return commit(session, deal(state, row, events), events);
    return session;
  }
  if (type === 'choose') {
    const rows = matches(state);
    if (rows.length > 1 || ((state.fallback || state.deferred) && rows.length)) {
      const key = state.fallback || rows.length === 1 ? rows[0].key : null;
      return { ...session, pending: { key }, revision: revision + 1, events };
    }
  }
  if ((type === 'rules' || type === 'replace') && command.revision != null && command.revision !== revision) return session;
  if (type === 'rules') return editRules(session, command.rules);
  if (type === 'replace') return replaceTicket(session, command);
  if (type === 'lockBand') {
    const group = earlyGroups(state).find((g) => g.groupId === command.groupId);
    if (!group) return session;
    const proposal = rebuild({ ...state, released: [group] });
    const next = { ...state, stack: settleGroups(state.stack, proposal.groups), deferred: true,
      released: state.released.filter((g) => g !== group) };
    events.push({ type: 'band', groups: proposal.groups });
    return commit(session, afterBandLock(next, events), events);
  }
  if (type === 'hold' && !state.holdUsed) {
    const [held, ...queue] = state.queue;
    if (state.held !== null) queue.unshift(state.held);
    return commit(session, redeal({ ...state, queue, held, holdUsed: true, active: [] }, events), events);
  }
  if (type === 'turn') return turn(session, command.action);
  return session;
}
