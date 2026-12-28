import { puzzle } from '../geometry.mjs';
import { positionMask } from './catalog.mjs';
import { units } from './groups.mjs';
import { core } from './lattice.mjs';

const positions = puzzle.pts.map((_, i) => i);
const centers = positions.filter((i) => puzzle.count[i] === 1);
const centerMask = positionMask(centers);
const capacity = puzzle.score(positions);
const bit = (i) => 1n << BigInt(i);
const origins = new Map();

// A footprint uses at most two centers. Cache their preimages once per
// target, independent of the current Stack, moving field or queue.
function preimages(target) {
  if (!origins.has(target)) {
    origins.set(target, puzzle.rotations.map((frame) =>
      positionMask(centers.filter((i) => target & bit(frame[i])))));
  }
  return origins.get(target);
}

// The middle and wide generators rotate all eight 1C positions together.
// A different frame for each group would admit impossible center pairs.
// Other classes are checked by capacity here, never assumed reachable.
export function centerAssignments(released, occupied, rows) {
  const loose = units(released);
  const freed = loose.filter((i) => puzzle.count[i] === 1);
  const moving = positionMask(freed);
  const fixed = positions.filter((i) => occupied & bit(i));
  const used = puzzle.score([...fixed, ...loose.filter((i) => i !== core)]);
  const space = capacity.map((n, k) => n - used[k]);
  const frames = puzzle.rotations.flatMap((frame, index) =>
    freed.some((i) => occupied & bit(frame[i])) ? [] : [index]);
  const targets = new Map();
  const fits = rows.filter((row) => {
    if (row.core && loose.includes(core)) return false;
    if (row.counts.some((n, k) => n > space[k])) return false;
    const target = row.mask & centerMask;
    if (!targets.has(target)) {
      const allowed = new Set(), sources = preimages(target);
      for (const i of frames) if (!(sources[i] & moving)) allowed.add(sources[i]);
      targets.set(target, [...allowed]);
    }
    return targets.get(target).length > 0;
  });

  // A complete deal fixes the relation between Active and released 1Cs.
  // During a deal, prefer rotations keeping the most distinct fits open.
  function forRows(eligible) {
    const counts = new Map();
    for (const row of eligible) {
      const key = row.mask & centerMask;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    const cache = new Map();
    return (active) => {
      const mask = positionMask(active) & centerMask;
      if (!cache.has(mask)) {
        const possible = new Set();
        let count = 0;
        for (const [key, n] of counts) {
          if (!targets.get(key).some((required) => (mask & required) === required)) continue;
          possible.add(key);
          count += n;
        }
        cache.set(mask, { count, allows: (row) => possible.has(row.mask & centerMask) });
      }
      return cache.get(mask);
    };
  }
  return { fits, forRows, frames: frames.length };
}
