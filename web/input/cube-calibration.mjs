import { inverse, multiply, quaternion } from './cube-math.mjs';

// A proper rotation maps the chosen U, F, R grip into the device basis.
const axes = [
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
];
const cross = ([x, y, z], [a, b, c]) => [y * c - z * b, z * a - x * c, x * b - y * a];
const frames = [];
const positive = 'LUB',
  negative = 'RDF';
for (const a of axes)
  for (const b of axes)
    if (a !== b) {
      for (const sa of [-1, 1])
        for (const sb of [-1, 1]) {
          const x = a.map((v) => v * sa),
            y = b.map((v) => v * sb),
            z = cross(x, y);
          const mapping = {};
          for (const [i, column] of [x, y, z].entries()) {
            const j = column.findIndex(Boolean);
            mapping[positive[j]] = (column[j] > 0 ? positive : negative)[i];
            mapping[negative[j]] = (column[j] > 0 ? negative : positive)[i];
          }
          frames.push({ mapping, rotation: quaternion([...x, ...y, ...z]) });
        }
    }

export const gripRotations = frames.map(({ rotation }) => rotation);

// Partial matches let the wizard reject opposite or mirrored choices at
// the step where they occur. The final match also maps all three opposites.
export function calibrationFrame(faces) {
  return (
    frames.find(({ mapping }) => Object.entries(faces).every(([logical, device]) => mapping[device] === logical)) ??
    null
  );
}

export function gyroDelta(frame, reference, sample) {
  return multiply(inverse(frame.rotation), multiply(multiply(inverse(reference), sample), frame.rotation));
}
