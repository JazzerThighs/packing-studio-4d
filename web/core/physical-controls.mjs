import { manifest, physical } from './geometry.mjs';
import { localPlane } from './moves.mjs';

// Native actions also feed physical Demo. Extra manual turns use displayed
// 4D IDs so they never enter the physical route planner or move the fins.
export function physicalTwist(cell, plane, unrestricted = false) {
  const action = cell + '-' + plane;
  if (physical.maps[action]) return action;
  if (unrestricted) return localPlane(cell, plane).id;
  if ((cell === 'Up' || cell === 'Down') && (plane === 'XZ' || plane === 'ZX')) return cell + '-180';
  if ((cell === 'Front' || cell === 'Back') && (plane === 'XY' || plane === 'YX')) return cell + '-180';
  return null;
}

// The extracted table describes settled positions. 3to4++ also lines up
// the fins before certain operations. Keyboard shortcuts can bundle these
// actions, while the physical Demo must play every preparation separately.
export function finSetup(board, action) {
  if (typeof action !== 'string' || !Object.hasOwn(physical.states[board], action)) return null;
  const gyro = action.startsWith('Gyro-');
  const cell = gyro ? action.slice(5) : action.split('-')[0];
  const vertical = cell === 'Up' || cell === 'Down';
  if (!vertical && cell !== 'Front' && cell !== 'Back') return [];

  const { outer, middle, direction } = manifest.raw_configurations[board];
  const steps = [];
  if ((direction === 'UP') !== vertical) steps.push('Flip');
  if (gyro && middle !== outer) {
    // Moving the outer slice to the other side can avoid two fin slides.
    steps.push(middle === -outer ? 'Transfer' : middle < outer ? 'SlideRight' : 'SlideLeft');
  }
  return steps;
}

export function physicalStep(state, action) {
  if (finSetup(state.board, action)?.length !== 0)
    throw Error('Physical move unavailable in this fin layout: ' + action);
  return physical.step(state, action);
}

// Mouse and keyboard commands include any necessary fin preparation in
// the same undo entry. Demo still executes the primitive steps separately.
export function preparedTurn(state, action) {
  const setup = finSetup(state.board, action);
  if (!setup) return null;
  return physicalStep(setup.reduce(physicalStep, state), action);
}
