import { defaultShapeRule } from '../shapes.mjs';
import { random, randomSeed } from '../random.mjs';
import { defaultPool, gameCatalog } from './catalog.mjs';
import { resolutionRules } from './rules.mjs';

// Only sparse, serializable data belongs to the game. A placement owns
// positions in the original Stack frame for its entire lifetime.
export function initialState({
  shapeRule = defaultShapeRule, priority = 'all', pool = defaultPool,
  autoChoose = false, eitherScrew = false, seed = randomSeed(), ...settings
} = {}) {
  const catalog = gameCatalog(shapeRule, eitherScrew);
  if (settings.virtualCore && shapeRule !== 'extrinsic') throw Error('Virtual core requires Extrinsic geometry.');
  if (!Array.isArray(pool) || !pool.length || new Set(pool).size !== pool.length ||
      !pool.every((id) => Number.isInteger(id) && catalog[id]))
    throw Error('Select one or more distinct pieces available under this shape rule.');
  if (!['all', 'classic'].includes(priority) || typeof autoChoose !== 'boolean')
    throw Error('Invalid game rules.');
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) throw RangeError('Invalid game seed.');
  return {
    rules: { shapeRule, priority, pool: pool.slice(), autoChoose, eitherScrew, ...resolutionRules(settings) },
    rng: seed, queue: [], held: null, holdUsed: false,
    board: 0, rotation: 0, active: [], stack: [], released: [], nextId: 1,
    score: 0, pieces: 0, clears: 0, moves: 0, over: false,
    gravityPlane: null, randomPlane: null, releasedAt: null, nextGroup: 1, fallback: false,
    fragmentTurns: 0, deferred: false,
  };
}

// Refill in whole bags, including the current ticket. A small custom
// pool can require several bags just to fill the five previews.
export function refill(state) {
  if (state.queue.length >= 7) return state;
  const queue = state.queue.slice(), draw = random(state.rng);
  while (queue.length < 7) {
    const bag = state.rules.pool.slice();
    for (let i = bag.length - 1; i > 0; i--) {
      const j = draw(i + 1);
      [bag[i], bag[j]] = [bag[j], bag[i]];
    }
    queue.push(...bag);
  }
  return { ...state, queue, rng: draw.snapshot() };
}
