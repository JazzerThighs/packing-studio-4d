import { gameCommand } from './commands.mjs';
import { gameInput } from './turns.mjs';
import { matches } from './spawn.mjs';

// One virtual turn only. Let the command settle gravity and rebuild every
// released group before recommending a lock or a genuine placement choice.
export function placementHint(state, id, previous = []) {
  if (state.over) return null;
  const start = { state, history: [], pending: null, revision: 0, events: [] };
  const next = gameCommand(start, { type: 'turn', action: id });
  if (next === start) return null;
  const locks = next.events.filter((event) => event.type === 'lock');
  const rows = locks.length ? [locks[0].placement] : matches(next.state);
  if (!rows.length) return null;
  // A turn of a spare should not count as a way to resolve a tie.
  if (!locks.length && rows.length === previous.length && rows.every((r) => previous.includes(r.key))) return null;
  const targets = [...new Set(rows.flatMap((row) => row.positions))];
  const moved = gameInput(state, id).field;
  const sources = state.active.filter((_, i) => targets.includes(moved.active[i]));
  return { id, sources, targets, locks: locks.length, choices: locks.length ? 0 : rows.length,
    points: next.state.score - state.score };
}
