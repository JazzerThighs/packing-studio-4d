import { puzzle } from '../geometry.mjs';
import { random } from '../random.mjs';
import { gameCatalog, matchingPlacements, orderedStart, placementPool, positionMask } from './catalog.mjs';
import { refill } from './state.mjs';

export function available(state) {
  const ticket = gameCatalog(state.rules.shapeRule, state.rules.eitherScrew)[state.queue[0]];
  const occupied = positionMask(state.stack.flatMap((p) => p.positions));
  return { ticket, occupied, ...placementPool(ticket, occupied, state.rules.priority) };
}

export function matches(state, pool = available(state)) {
  return matchingPlacements(pool.eligible, positionMask(state.active));
}

// Every ordered prefix is dispersed. Rigid rotations preserve all pair
// distances, so only Stack overlap distinguishes these starts. A spare
// may share an occupied slot even on a board with no clear start.
function spread(state, { ticket, inventory, occupied }) {
  const seed = orderedStart(ticket, inventory);
  const draw = random(state.rng);
  const clear = [], crowded = [];
  for (const frame of puzzle.rotations) {
    const active = seed.map((i) => frame[i]);
    (positionMask(active) & occupied ? crowded : clear).push(active);
  }
  const choices = clear.length ? clear : crowded;
  const active = choices[draw(choices.length)];
  return { ...state, active, rng: draw.snapshot() };
}

function lock(state, row) {
  const placement = {
    id: state.nextId, origin: state.queue[0], pieceId: row.pieceId,
    letter: row.letter, kind: row.kind, positions: row.positions.slice(),
  };
  return {
    ...state, stack: [...state.stack, placement], active: [], nextId: state.nextId + 1,
    score: state.score + 100, pieces: state.pieces + 1,
    queue: state.queue.slice(1), holdUsed: false,
  };
}

// Lock an optional verified choice, then consume every forced ticket. On
// this stationary field each pass occupies four more distinct positions.
// A singleton Classic tier does not make a placement compulsory.
export function deal(state, choice = null) {
  let next = choice ? lock(state, choice) : state;
  for (;;) {
    next = refill(next);
    const pool = available(next);
    if (!pool.fits.length) return { ...next, active: [], over: true };
    if (pool.fits.length > 1) return spread(next, pool);
    next = lock(next, pool.fits[0]);
  }
}
