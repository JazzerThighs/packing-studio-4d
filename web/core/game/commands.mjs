import { initialState } from './state.mjs';
import { available, deal, matches, topOut } from './spawn.mjs';
import { gameInput } from './turns.mjs';
import { everyTurn } from './rules.mjs';
import { resolve } from './resolve.mjs';
import { positionMask } from './catalog.mjs';

export function newGame(options) {
  const events = [];
  const state = deal(initialState(options), null, events);
  return { state, revision: 0, history: [], pending: null, events };
}

// Events belong to this command only. Undo snapshots contain neither
// presentation data nor speculative reconstruction or search results.
function commit(session, state, events, pending = null) {
  const history = state.pieces === session.state.pieces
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
  const moved = everyTurn(state.rules) ? resolve(field, events) : field;
  if (!posed && moved === field && !field.released.length &&
      field.active.every((i) => state.active.includes(i))) return session;
  const next = { ...moved, moves: state.moves + 1 };
  const pool = available(next);
  if (!pool.fits.length && !pool.canFall) return commit(session, topOut(next, events), events);
  // A new clear can release material directly into Active. Preserve
  // the draw, Hold and latch, and re-deal only the dispersed inventory.
  if (moved !== field && ((pool.loose & positionMask(next.active)) ||
      (!next.fallback && pool.centers && !pool.eligible.length))) {
    return commit(session, deal(next, null, events), events);
  }
  const choices = matches(next, pool);
  if (choices.length === 1 && !next.fallback) return commit(session, deal(next, choices[0], events), events);
  const auto = !next.fallback && choices.length > 1 && state.rules.autoChoose;
  return commit(session, next, events, auto ? { key: null } : null);
}

// A rejected action is an identity operation, including RNG and revision.
// Confirmation always identifies an exact footprint in the current revision.
export function gameCommand(session, command) {
  const { state, history, revision, pending } = session;
  const { type, key } = command;
  const events = [];
  if (type === 'undo') {
    if (!history.length) return session;
    return { state: history.at(-1), history: history.slice(0, -1), revision: revision + 1, pending: null, events };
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
    if (rows.length > 1 || (state.fallback && rows.length)) {
      const key = state.fallback ? rows[0].key : null;
      return { ...session, pending: { key }, revision: revision + 1, events };
    }
  }
  if (type === 'hold' && !state.holdUsed) {
    const [held, ...queue] = state.queue;
    if (state.held !== null) queue.unshift(state.held);
    return commit(session, deal({ ...state, queue, held, holdUsed: true, active: [] }, null, events), events);
  }
  if (type === 'turn') return turn(session, command.action);
  return session;
}
