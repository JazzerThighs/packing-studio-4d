import { keyboardMove } from './keyboard.mjs';
import { cellName, cells } from './moves.mjs';
import { matrix } from '../input/cube-math.mjs';
import { gripRotations } from '../input/cube-calibration.mjs';

// Columns give the screen direction of each positive local axis. Choose a
// whole right-handed frame so two gestures can never select the same axis
// near a diagonal view. Ties favor the front-of-Inner frame.
const frames = gripRotations
  .map((q) => matrix(q).map(Math.round))
  .sort((a, b) => b[0] + b[4] + b[8] - a[0] - a[4] - a[8]);
const twist = [
  ['KeyI', 'KeyK'],
  ['KeyJ', 'KeyL'],
  ['KeyO', 'KeyU'],
];

export function cameraAxes(camera) {
  const basis = camera.flat();
  let best,
    score = -Infinity;
  for (const frame of frames) {
    const dot = frame.reduce((sum, x, i) => sum + x * basis[i], 0);
    if (dot > score + 1e-9) {
      best = frame;
      score = dot;
    }
  }
  return [0, 1, 2].map((screen) => {
    const axis = [0, 1, 2].find((local) => best[3 * local + screen]);
    return { axis, sign: best[3 * axis + screen] };
  });
}

// Face reports describe directions in the player's view. Board labels
// belong to the puzzle and rotate with it. Use the same inverse camera
// mapping as the twist, leaving the two W cells independent of XYZ.
export function smartcubeCell({ cam, blend }, direction) {
  const index = cells.indexOf(direction);
  if (index >= 6) return direction;
  const { axis, sign } = cameraAxes(blend ? cam.hyper : cam.physical)[index >> 1];
  return cellName(axis, index % 2 ? sign : -sign);
}

// Express a live hand quaternion in the same signed axes as a discrete
// twist. Keep the full rotation, including tilts between two legal axes.
export function cellPose(axes, pose) {
  const local = pose.slice();
  for (const [screen, { axis, sign }] of axes.entries()) local[axis] = sign * pose[screen];
  return local;
}

export function orbitCamera(camera, blend, delta) {
  const m = matrix(delta);
  const key = blend ? 'hyper' : 'physical';
  camera[key] = camera[key].map(([x, y, z]) => [0, 1, 2].map((i) => m[i] * x + m[i + 3] * y + m[i + 6] * z));
}

// Use the actual view, even with keyboard shortcuts disabled or remapped.
// The signed camera frame already accounts for a rear view. Applying the
// keyboard's additional back-facing reversal would invert those turns twice.
export function smartcubeMove({ state, cam, blend, settings }, { cell, axis, direction, layers }) {
  const { axis: local, sign } = cameraAxes(blend ? cam.hyper : cam.physical)[axis];
  const code = twist[local][Number(direction * sign < 0)];
  if (layers === 2 && !blend && !settings.unrestrictedTurns)
    return { error: 'For middle slices, switch to 4D projection or enable “Allow all 4D turns in Physical”.' };
  return keyboardMove(
    state,
    blend ? 'hyper' : 'physical',
    { cell, layers },
    code,
    false,
    settings.unrestrictedTurns,
  );
}
