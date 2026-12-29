// XYZW sensor quaternions and column-major rotation matrices.
export const identity = [0, 0, 0, 1];
const normalize = (q) => {
  const length = Math.hypot(...q);
  return q.map((v) => v / length);
};
export function quaternion(m) {
  const trace = m[0] + m[4] + m[8];
  if (trace > 0) return normalize([m[5] - m[7], m[6] - m[2], m[1] - m[3], 1 + trace]);
  if (m[0] > m[4] && m[0] > m[8]) return normalize([1 + 2 * m[0] - trace, m[3] + m[1], m[6] + m[2], m[5] - m[7]]);
  if (m[4] > m[8]) return normalize([m[3] + m[1], 1 + 2 * m[4] - trace, m[7] + m[5], m[6] - m[2]]);
  return normalize([m[6] + m[2], m[7] + m[5], 1 + 2 * m[8] - trace, m[1] - m[3]]);
}
export const inverse = ([x, y, z, w]) => [-x, -y, -z, w];
export function multiply([x, y, z, w], [a, b, c, d]) {
  return normalize([
    w * a + x * d + y * c - z * b,
    w * b - x * c + y * d + z * a,
    w * c + x * b - y * a + z * d,
    w * d - x * a - y * b - z * c,
  ]);
}

export function axisAngle(axis, angle) {
  const n = Math.hypot(...axis);
  if (!n) return identity.slice();
  const s = Math.sin(angle / 2) / n;
  return [...axis.map((v) => v * s), Math.cos(angle / 2)];
}
export function matrix([x, y, z, w]) {
  return [
    1 - 2 * (y * y + z * z),
    2 * (x * y + w * z),
    2 * (x * z - w * y),
    2 * (x * y - w * z),
    1 - 2 * (x * x + z * z),
    2 * (y * z + w * x),
    2 * (x * z + w * y),
    2 * (y * z - w * x),
    1 - 2 * (x * x + y * y),
  ];
}
const dot = (a, b) => a.reduce((sum, v, i) => sum + v * b[i], 0);
export function distance(a, b) {
  // Identical stationary readings can self-dot a few ulps below one.
  // Avoid amplifying that error into a speed when dividing by a short dt.
  const cosine = Math.abs(dot(a, b));
  return cosine >= 1 - 4 * Number.EPSILON ? 0 : 2 * Math.acos(cosine);
}
export function slerp(a, b, t) {
  let d = dot(a, b);
  if (d < 0) {
    b = b.map((v) => -v);
    d = -d;
  }
  if (d > 0.9995) return normalize(a.map((v, i) => v + (b[i] - v) * t));
  const angle = Math.acos(d),
    den = Math.sin(angle);
  return a.map((v, i) => (v * Math.sin((1 - t) * angle) + b[i] * Math.sin(t * angle)) / den);
}
