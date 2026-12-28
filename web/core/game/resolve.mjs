import { puzzle } from '../geometry.mjs';
import { random } from '../random.mjs';
import { axes, cellName } from '../moves.mjs';
import { positionMask } from './catalog.mjs';
import { components, occupiedBy, removePositions, units } from './groups.mjs';
import { everyTurn } from './rules.mjs';
import { releaseGroups } from './release.mjs';
import { core, edges, points } from './lattice.mjs';

const order = ['-Y', '+Z', '+X', '-Z', '-X', '+Y', '-W', '+W', '0X', '0Y', '0Z', '0W'];
const origin = 1n << BigInt(core);
export const clearLayers = order.map((key) => {
  const axis = axes.indexOf(key[1]), side = key[0] === '+' ? 1 : key[0] === '-' ? -1 : 0;
  const positions = puzzle.pts.flatMap((p, i) => p[axis] === side ? [i] : []);
  const shell = positions.filter((i) => puzzle.count[i] > Math.abs(side));
  return { key, axis, side, name: side ? cellName(axis, side) : 'Middle ' + axes[axis],
    positions, mask: positionMask(positions), shell: positionMask(shell) };
});

export function completedLayers(state) {
  const { outerFull, outerShell, middleFull, middleShell } = state.rules;
  const mask = occupiedBy(state.stack);
  return clearLayers.filter((layer) => layer.side
    ? (outerFull && (mask & layer.mask) === layer.mask) || (outerShell && (mask & layer.shell) === layer.shell)
    : (middleShell || (middleFull && (!state.rules.virtualCore || !!(mask & origin)))) &&
      (mask & layer.mask) === layer.mask);
}

export function rollGravity(state) {
  if (!state.rules.gravity || state.rules.gravityDirection !== 'random') return state;
  const draw = random(state.rng);
  const randomPlane = order[draw(8)];
  return { ...state, rng: draw.snapshot(), randomPlane };
}

export function gravityTarget(state) {
  const { gravity, gravityDirection } = state.rules;
  if (!gravity) return null;
  const key = gravityDirection === 'down' ? '-Y' : gravityDirection === 'random' ? state.randomPlane : state.gravityPlane;
  return clearLayers.find((layer) => layer.key === key) ?? null;
}

// Translation is atomic, including a step through an enabled origin.
const neighbors = Array.from(axes, (_, axis) => points.map((p, i) =>
  [-1, 1].map((d) => edges[i].find((j) => points[j][axis] === p[axis] + d))));

export function settle(state, events = []) {
  const target = gravityTarget(state);
  if (!target) return state;
  const { axis, side } = target;
  const { wholeLayers, oneStep, gravityDirection } = state.rules;
  const away = gravityDirection === 'away';
  const level = (i) => points[i][axis];
  const occupied = new Set(units(state.stack));
  let groups;
  if (wholeLayers) {
    const distance = (l) => Math.abs(l - side) * (away ? -1 : 1);
    groups = [-1, 0, 1].sort((a, b) => distance(a) - distance(b))
      .map((l) => [...occupied].filter((i) => level(i) === l)).filter((g) => g.length);
  } else groups = components(state.stack).map((g) => g.positions);
  const blocks = groups.map((positions) => ({ origins: positions, positions, moved: false }));
  let changed = false;
  for (;;) {
    let moved = false;
    for (const block of blocks) {
      if (oneStep && block.moved) continue;
      const from = block.positions;
      const direction = from.every((i) => level(i) < side) ? 1 : from.every((i) => level(i) > side) ? -1 : 0;
      if (!direction) continue;
      const step = away ? -direction : direction;
      if (wholeLayers && [...occupied].some((i) => level(i) === level(from[0]) + step)) continue;
      const to = from.map((i) => neighbors[axis][i][Number(step > 0)]);
      if (to.some((i) => i === undefined || (i === core && !state.rules.virtualCore) ||
          (occupied.has(i) && !from.includes(i)))) continue;
      for (const i of from) occupied.delete(i);
      for (const i of to) occupied.add(i);
      events.push({ type: 'gravity', plane: target.key, from, to });
      block.positions = to;
      block.moved = moved = changed = true;
    }
    if (!moved) break;
  }
  if (!changed) return state;
  const map = new Map();
  for (const block of blocks) block.origins.forEach((i, k) => map.set(i, block.positions[k]));
  return { ...state, stack: state.stack.map((p) => ({ ...p, positions: p.positions.map((i) => map.get(i)) })) };
}

// Test one immutable snapshot per batch. Only settled material counts.
// A turn with no initial clear can start a cascade by gravity alone.
export function resolve(state, events = []) {
  let next = state, cleared = 0;
  let layers = completedLayers(next);
  if (!layers.length && everyTurn(state.rules)) {
    next = settle(next, events);
    if (next !== state) layers = completedLayers(next);
  }
  while (layers.length) {
    const mask = layers.reduce((union, layer) => union | layer.mask |
      (!layer.side && state.rules.virtualCore ? origin : 0n), 0n);
    const removed = units(next.stack).filter((i) => mask & (1n << BigInt(i)));
    const plane = layers.findLast((l) => l.side || next.rules.sliceGravity);
    const points = layers.length * 500;
    events.push({ type: 'clear', layers: layers.map((l) => l.key), removed, points });
    next = { ...next, stack: removePositions(next.stack, new Set(removed)),
      score: next.score + points, clears: next.clears + layers.length,
      gravityPlane: plane?.key ?? next.gravityPlane };
    cleared += layers.length;
    if (plane) next = settle(next, events);
    layers = completedLayers(next);
  }
  return cleared ? releaseGroups(next, cleared, events) : next;
}
