import { canonicalActions, physical, puzzle } from './geometry.mjs';
import { finSetup, physicalStep } from './physical-controls.mjs';
import { alignedFrame, remapBy, turns, words } from './moves.mjs';

// Canonical playback reaches the target frame through legal regrips.
// Direct turns need the same final frame to show a physical packing whole,
// but the frame change belongs to presentation, outside the turn sequence.
export function demoPlayback(source, { stages, rotation }, target, mode) {
  const finish = { board: target.board, rotation: alignedFrame(rotation, target.rotation) };
  return { ...finish, stages: mode === 'canonical' ? physicalStages(source, stages, finish) : stages };
}

// A pose consists of a settled scaffold (including the fins) and a proper
// rotation. A regrip changes the pose but leaves the original-frame groups
// alone. A physical twist does the converse.
const frames = puzzle.rotations.length;
const size = physical.states.length * frames;
const pose = ({ board, rotation }) => board * frames + rotation;
const actions = [null, ...canonicalActions];
const grips = new Set(physical.grips);
const unreachable = 0x3fffffff;
let graph;

function physicalGraph() {
  if (graph) return graph;
  const incoming = Array.from({ length: size }, () => []);
  const single = turns.map(() => new Uint8Array(size));
  const double = turns.map(() => new Uint8Array(size));
  const frameIds = new Map(puzzle.rotations.map((r, i) => [String(r), i]));
  const quarterIds = new Map(turns.map((t) => [String(t.map), t.id]));
  const halfIds = new Map(turns.map((t) => [String(t.map.map((i) => t.map[i])), t.id]));

  for (let code = 1; code < actions.length; code++) {
    const action = actions[code],
      map = physical.maps[action];
    const boards = physical.states.flatMap((_, board) =>
      finSetup(board, action)?.length === 0 ? [board] : [],
    );
    for (const [rotation, frame] of puzzle.rotations.entries()) {
      if (grips.has(action)) {
        const nextRotation = frameIds.get(String(frame.map((i) => map[i])));
        for (const board of boards) {
          const nextBoard = physical.states[board][action];
          incoming[nextBoard * frames + nextRotation].push({ from: board * frames + rotation, code });
        }
        continue;
      }
      // Compare actual permutations, including the mirrored local axes of
      // opposite cells. Either direction squared yields the same half turn.
      const key = String(remapBy(map, frame));
      const quarter = quarterIds.get(key),
        half = halfIds.get(key);
      if (quarter === undefined && half === undefined) throw Error('Unrecognized physical twist ' + action);
      for (const board of boards) {
        if (physical.states[board][action] !== board) throw Error('Unexpected layout change on ' + action);
        const index = board * frames + rotation;
        if (quarter !== undefined) single[quarter][index] = code;
        else double[half][index] = double[half ^ 1][index] = code;
      }
    }
  }
  graph = { incoming, single, double };
  return graph;
}

// For a fixed sequence of 4D turns, find the fewest physical actions,
// including alignment at the end. A backwards pass lets a gyro serve
// several later turns. Costs only need three rows, and each retained
// decision occupies one byte per pose. The packing search is independent.
function route(stages, finish) {
  const { incoming, single, double } = physicalGraph();
  const queue = new Uint16Array(size),
    queued = new Uint8Array(size);
  // Direct turns can have different costs for the remaining suffix.
  // Relax every legal incoming regrip until none can improve that cost.
  function propagate(cost, choice) {
    let head = 0,
      tail = 0;
    for (let i = 0; i < size; i++)
      if (cost[i] !== unreachable) {
        queue[tail++] = i;
        queued[i] = 1;
      }
    while (head < tail) {
      const at = queue[head++ % size];
      queued[at] = 0;
      const value = cost[at] + 1;
      for (const { from, code } of incoming[at]) {
        if (cost[from] <= value) continue;
        cost[from] = value;
        choice[from] = code;
        if (!queued[from]) {
          queued[from] = 1;
          queue[tail++ % size] = from;
        }
      }
    }
  }

  // A double can never consume a turn from the next piece checkpoint.
  const path = stages.flatMap((stage) => stage.path.map((id, i) => ({ id, pair: id === stage.path[i + 1] })));
  const choices = Array.from({ length: path.length + 1 }, () => new Uint8Array(size));
  let next = new Int32Array(size).fill(unreachable),
    two = new Int32Array(size),
    current = new Int32Array(size);
  next[pose(finish)] = 0;
  propagate(next, choices[path.length]);
  for (let i = path.length - 1; i >= 0; i--) {
    const { id, pair } = path[i],
      one = single[id],
      both = double[id],
      choice = choices[i];
    current.fill(unreachable);
    for (let at = 0; at < size; at++) {
      if (one[at] && next[at] !== unreachable) {
        current[at] = 1 + next[at];
        choice[at] = one[at];
      }
      if (pair && both[at] && two[at] + 1 <= current[at]) {
        current[at] = 1 + two[at];
        choice[at] = both[at];
      }
    }
    propagate(current, choice);
    [two, next, current] = [next, current, two];
  }
  return { choices, cost: next };
}

// Replay each primitive using the same checked physical engine as the
// keyboard. Require the exact original-frame permutation at every stage,
// including unit order. There is no abstract-turn or layout-jump fallback.
export function physicalStages(source, stages, finish) {
  const { choices, cost } = route(stages, finish);
  let remaining = cost[pose(source)],
    cursor = 0,
    end = 0;
  if (remaining === unreachable) throw Error('No physical route to this target layout.');
  let state = source,
    expected = source.groups;
  const result = stages.map((stage, index) => {
    end += stage.path.length;
    const path = [];
    const last = index === stages.length - 1;
    while (cursor < end || (last && pose(state) !== pose(finish))) {
      const action = actions[choices[cursor][pose(state)]];
      if (!action || remaining <= 0) throw Error('Incomplete physical Demo route.');
      remaining--;
      state = physicalStep(state, action);
      path.push(action);
      if (!grips.has(action)) cursor += action.endsWith('-180') ? 2 : 1;
    }
    expected = words(expected, stage.path);
    if (cursor !== end || !expected.every((g, i) => g.every((unit, j) => state.groups[i][j] === unit)))
      throw Error('Physical Demo missed the checkpoint for piece ' + (stage.owner + 1) + '.');
    return { ...stage, path };
  });
  if (remaining !== 0 || state.board !== finish.board || state.rotation !== finish.rotation)
    throw Error('Physical Demo did not reach the target layout.');
  return result;
}
