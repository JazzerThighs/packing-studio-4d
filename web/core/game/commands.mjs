import { initialState } from './state.mjs';
import { deal, matches } from './spawn.mjs';
import { gameInput } from './turns.mjs';

export function newGame(options) {
  return { state: deal(initialState(options)), revision: 0, history: [], pending: null };
}

// States are immutable snapshots. Chooser navigation is presentation only,
// so Undo always reaches the command that produced the alternatives.
function commit(session, state, pending = null) {
  const history = state.pieces === session.state.pieces
    ? [...session.history.slice(-99), session.state]
    : [];
  return { state, history, revision: session.revision + 1, pending };
}

function turn(session, action) {
  const { state } = session;
  const result = gameInput(state, action);
  if (!result) return session;
  const { field } = result;
  const posed = field.board !== state.board || field.rotation !== state.rotation;
  if (!result.isTurn) return posed ? commit(session, field) : session;
  if (!posed && !field.released.length && field.active.every((i) => state.active.includes(i))) return session;
  const next = { ...field, moves: state.moves + 1 };
  const choices = matches(next);
  if (choices.length === 1) return commit(session, deal(next, choices[0]));
  return commit(session, next, choices.length > 1 && state.rules.autoChoose ? { key: null } : null);
}

// A rejected action is an identity operation, including RNG and revision.
// Confirmation always identifies an exact footprint in the current revision.
export function gameCommand(session, command) {
  const { state, history, revision, pending } = session;
  const { type, key } = command;
  if (type === 'undo') {
    if (!history.length) return session;
    return { state: history.at(-1), history: history.slice(0, -1), revision: revision + 1, pending: null };
  }
  if (state.over) return session;
  if (pending) {
    if (type === 'cancel') return { ...session, pending: null, revision: revision + 1 };
    if (command.revision !== revision || !key) return session;
    const row = matches(state).find((r) => r.key === key);
    if (!row) return session;
    if (type === 'preview') return { ...session, pending: { key }, revision: revision + 1 };
    if (type === 'confirm' && key === pending.key) return commit(session, deal(state, row));
    return session;
  }
  if (type === 'choose' && matches(state).length > 1)
    return { ...session, pending: { key: null }, revision: revision + 1 };
  if (type === 'hold' && !state.holdUsed) {
    const [held, ...queue] = state.queue;
    if (state.held !== null) queue.unshift(state.held);
    return commit(session, deal({ ...state, queue, held, holdUsed: true, active: [] }));
  }
  if (type === 'turn') return turn(session, command.action);
  return session;
}
