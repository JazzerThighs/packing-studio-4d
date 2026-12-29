// Stack It Up's physical grip conventions, expressed as notation instead of
// engine move indices. These rotations describe what the controller did.
import { axisAngle, distance, inverse, matrix, multiply } from './cube-math.mjs';

const normals = { U: [0, 1, 0], D: [0, -1, 0], F: [0, 0, -1], B: [0, 0, 1], R: [-1, 0, 0], L: [1, 0, 0] };
const opposite = { U: 'D', D: 'U', R: 'L', L: 'R', F: 'B', B: 'F' };
const slices = { U: 'E', D: "E'", F: "S'", B: 'S', R: 'M', L: "M'" };
const prime = (face) => face.endsWith("'");

export function faceMoves(notation) {
  if (!/^[URFDLB]['2]?$/.test(notation)) return [];
  return notation.endsWith('2') ? [notation[0], notation[0]] : [notation];
}

function rotation(face) {
  return axisAngle(normals[face[0]], ((prime(face) ? 1 : -1) * Math.PI) / 2);
}

// Map a physical face through the inverse of the committed virtual grip.
// Transposing the rotation matrix is sufficient for a rigid cube frame.
export function correctedFace(face, correction) {
  const m = matrix(correction),
    [x, y, z] = normals[face[0]];
  const components = [0, 3, 6].map((j) => Math.round(x * m[j] + y * m[j + 1] + z * m[j + 2]));
  const i = components.findIndex(Boolean);
  return (components[i] > 0 ? 'LUB' : 'RDF')[i] + face.slice(1);
}

export function pairedSlice(a, b) {
  if (opposite[a[0]] !== b[0] || prime(a) === prime(b) || a.endsWith('2') || b.endsWith('2')) return null;
  const slice = slices[a[0]];
  return { move: slice[0] + (prime(slice) !== prime(a) ? "'" : ''), rotation: rotation(a) };
}

export function wideFromFace(face) {
  return { move: opposite[face[0]].toLowerCase() + face.slice(1), rotation: rotation(face) };
}

export function gestureEndpoint(face, start) {
  return multiply(start, inverse(rotation(face)));
}

// Alignment only guides the visual return. Timing determines slice eligibility.
export function sliceReturnAligned(face, start, end, toleranceDegrees = 25) {
  return distance(end, gestureEndpoint(face, start)) <= (toleranceDegrees * Math.PI) / 180 + 1e-12;
}
