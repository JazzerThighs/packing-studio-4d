import { puzzle } from '../core/geometry.mjs';
import { turns } from '../core/moves.mjs';
import { gameInput, gameTurns } from '../core/game/turns.mjs';
import { core, mapped } from '../core/game/lattice.mjs';
import { removePositions, settleGroups, units } from '../core/game/groups.mjs';
import { activeCode, motif, ticketCode } from '../core/game/pieces.mjs';
import { gameLetters } from '../ui/startup-defaults.mjs';
import { model, inferMotion, physicalMotion, physicalPoint, finPrepTime } from './geometry.mjs';

const indices = puzzle.pts.map((_, i) => i);

// Keep the scaffold even in an empty Stack view. It supplies a stable
// camera envelope, pointer targets and all eight cells during unfolding.
function scaffold(state, positions = indices) {
  const board = puzzle.boards[state.board], frame = puzzle.rotations[state.rotation];
  return {
    board,
    items: positions.map((source, unit) => {
      const j = frame[source];
      return { source, j, unit, layer: 'grid', pos: physicalPoint(board, j) };
    }),
  };
}

// source is the Stack coordinate. j is its current displayed slot. token
// distinguishes co-located units when each splits into its own stickers.
export function gameScene(state, field = 'combined') {
  const { board, items } = scaffold(state);
  const grid = items.slice(), links = [];
  const occupied = new Set(state.stack.flatMap((p) => p.positions));
  const moving = new Set([...state.active, ...state.released.flatMap((p) => p.positions)]);
  function append(layer, placement) {
    const { id, positions, letter, kind } = placement;
    const code = letter || ticketCode(placement.pieceId);
    const owner = layer + '/' + (placement.groupId ?? id);
    const shape = positions.length === 4 && !positions.includes(core) && model({
      board: state.board, rotation: state.rotation, groups: [positions], interpretations: [kind],
    }, state.rules.shapeRule);
    if (shape) for (const [a, b] of shape.links) links.push([a, b, owner]);
    positions.forEach((source, unit) => {
      if (source === core) return; // The game inset owns the stickerless position.
      const piece = shape ? shape.items[unit] : grid[source];
      items.push({
        ...piece, source, layer, owner, unit, groupId: placement.groupId,
        token: owner + '/' + unit, count: puzzle.count[source],
        kind: shape ? piece.kind : null, pattern: motif(code) || piece.pattern || 'loose',
        styleIndex: Math.max(0, gameLetters.indexOf(code)),
        collision: (layer === 'stack' ? moving : occupied).has(source),
      });
    });
  }
  if (field !== 'active') for (const piece of state.stack) append('stack', piece);
  if (field !== 'stack') {
    for (const piece of state.released) append('released', piece);
    const ticket = ticketCode(state.queue[0], state.rules.eitherScrew);
    state.active.forEach((source, i) => {
      const letter = activeCode(ticket, i);
      append('active', { id: i, letter, positions: [source] });
    });
  }
  return { board, items, links };
}

// Reconstruct only the short-lived display poses. The reducer has already
// committed the full command, including any forced locks and next deal.
export function resolutionStages(before, events) {
  if (!events.some((e) => e.type === 'clear' || e.type === 'gravity' ||
      (e.type === 'release' && e.groups.length))) return [];
  let state = before;
  const stages = [];
  function stage(type, positions) {
    stages.push({ type, state, positions: new Set(positions) });
  }
  for (let i = 0; i < events.length; i++) {
    const e = events[i];
    if (e.type === 'turn') state = gameInput(state, e.action).field;
    if (e.type === 'rebuild') state = { ...state, stack: settleGroups(state.stack, e.groups), released: [] };
    if (e.type === 'lock') state = { ...state, active: [], stack: [...state.stack, e.placement] };
    if (e.type === 'clear') {
      stage('clear', e.removed);
      state = { ...state, stack: removePositions(state.stack, new Set(e.removed)) };
    }
    if (e.type === 'gravity') {
      // Show independent falls together. A unit that moves again needs
      // another frame, since its intermediate position is now occupied.
      const destinations = new Set(), moves = new Map();
      do {
        const { from, to } = events[i++];
        from.forEach((p, k) => moves.set(p, to[k]));
        for (const p of to) destinations.add(p);
      } while (events[i]?.type === 'gravity' && !events[i].from.some((p) => destinations.has(p)));
      i--;
      const stack = state.stack.map((g) => ({ ...g, positions: g.positions.map((p) => moves.get(p) ?? p) }));
      state = { ...state, stack };
      stage('gravity', destinations);
    }
    if (e.type === 'release' && e.groups.length) {
      const released = [...state.released, ...e.groups];
      const positions = new Set(units(e.groups));
      state = { ...state, stack: removePositions(state.stack, positions), released };
      stage('release', positions);
    }
  }
  return stages;
}

// Animate the input on the complete permutation, before locking replaces
// the four matching units, discards spares and draws a different ticket.
// This also handles a turn containing just one visible Active unit.
export function gameMotion(state, source, action, projection, turnGrid = false, cam) {
  const input = gameInput({ ...state, active: indices, released: [] }, action);
  if (!input) return null;
  const { field, isTurn } = input;
  const start = scaffold(state), end = scaffold(field, field.active);
  if (projection) {
    const turn = typeof action === 'number' ? gameTurns[action]
      : action?.layers ? { ...turns[action.id], layers: action.layers }
      : inferMotion(start, end);
    return turn ? { ...turn, side: turn.side || -1, movingOnly: isTurn, turnGrid } : null;
  }
  const path = physicalMotion(state, start, end, action, cam);
  // A prepared half turn may flip the fins first. Both fields ride that
  // change of scaffold, then only moving units follow the twist.
  const flip = isTurn && state.board !== field.board
    ? physicalMotion(state, start, scaffold({ ...state, board: field.board }), 'Flip')
    : null;
  const motion = (u, fin) => {
    const moved = path(u, fin);
    const fixed = flip ? flip(Math.min(1, u / finPrepTime)) : start.items;
    return source.items.map((item) => {
      // The dragged scaffold gives an empty cell a visible turning surface.
      // Fixed Stack units only follow any preparatory change of layout.
      const follow = !isTurn || item.layer === 'active' || item.layer === 'released' ||
        (turnGrid && item.layer === 'grid');
      const { pos, lattice, basis, motionPart } = (follow ? moved : fixed)[item.source];
      return { ...item, pos, lattice, basis, motionPart };
    });
  };
  motion.folded = path.folded;
  motion.clearFins = path.clearFins;
  return motion;
}

// All projections, including the map and turn preview, use the current
// display frame. The reducer and the pending footprint key stay original.
export function displayedField({ state, focus, choices, ...view }) {
  const frame = puzzle.rotations[state.rotation];
  const remap = (positions) => positions.map((i) => mapped(frame, i));
  const copy = (row) => ({ ...row, positions: remap(row.positions) });
  return {
    ...view, choices: choices.map(copy), focus: focus && copy(focus),
    hint: view.hint && { sources: remap(view.hint.sources), targets: remap(view.hint.targets) },
    state: { ...state, active: remap(state.active), stack: state.stack.map(copy), released: state.released.map(copy) },
  };
}
