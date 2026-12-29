import { axisAngle, identity, matrix, multiply } from '../input/cube-math.mjs';

export const layerColors = {
  raw: '#58c8ff',
  calibrated: '#ffb562',
  neutral: '#83e4a7',
  displayed: '#ecefff',
  gesture: '#d998ff',
};
const axes = ['X', 'Y', 'Z'];
const tau = 2 * Math.PI;
// Local coordinates put +X at L, +Y at U and +Z at B in the controller frame.
function onCircle(axis, t, angle, sign = 1) {
  const p = [0, 0, 0];
  p[axis] = Math.cos(angle) * sign;
  p[(axis + 1) % 3] = Math.sin(angle) * Math.cos(t);
  p[(axis + 2) % 3] = Math.sin(angle) * Math.sin(t);
  return p;
}

export function drawSpheres(canvas, state, settings, visible, yaw, pitch) {
  const size = Math.round(canvas.clientWidth);
  if (!size) return;
  const ratio = Math.min(2, window.devicePixelRatio || 1);
  const height = canvas.clientHeight;
  if (canvas.width !== Math.round(size * ratio) || canvas.height !== Math.round(height * ratio)) {
    canvas.width = Math.round(size * ratio);
    canvas.height = Math.round(height * ratio);
  }
  const g = canvas.getContext('2d');
  if (!g) return;
  g.setTransform(ratio, 0, 0, ratio, 0, 0);
  g.clearRect(0, 0, size, height);
  const radius = Math.min(size, height) * 0.43,
    cx = size / 2,
    cy = height / 2;
  const camera = multiply(axisAngle([1, 0, 0], pitch), axisAngle([0, 1, 0], yaw));
  function shell(key, pose, scale, zone, cursor) {
    if (!visible.has(key) || !pose) return;
    const r = visible.size === 1 ? radius : radius * scale;
    const m = matrix(multiply(camera, pose));
    const project = ([x, y, z]) => [
      cx + r * (m[0] * x + m[3] * y + m[6] * z),
      cy - r * (m[1] * x + m[4] * y + m[7] * z),
      m[2] * x + m[5] * y + m[8] * z,
    ];
    g.strokeStyle = g.fillStyle = layerColors[key];
    g.lineWidth = 1;
    g.globalAlpha = 0.3;
    g.beginPath();
    g.arc(cx, cy, r, 0, tau);
    g.stroke();
    function ring(axis, angle, sign, isZone) {
      const points = Array.from({ length: 61 }, (_, i) => project(onCircle(axis, (tau * i) / 60, angle, sign)));
      for (const front of [false, true]) {
        g.globalAlpha = isZone ? (front ? 0.95 : 0.35) : front ? 0.23 : 0.09;
        g.lineWidth = isZone ? 1.6 : 1;
        g.setLineDash(front ? [] : [2, 3]);
        g.beginPath();
        for (let i = 1; i < points.length; i++) {
          const a = points[i - 1],
            b = points[i];
          if (a[2] + b[2] >= 0 === front) {
            g.moveTo(a[0], a[1]);
            g.lineTo(b[0], b[1]);
          }
        }
        g.stroke();
      }
      g.setLineDash([]);
    }
    for (let axis = 0; axis < 3; axis++) {
      ring(axis, Math.PI / 2, 1, false);
      if (zone > 0) for (const sign of [-1, 1]) ring(axis, (zone * Math.PI) / 180, sign, true);
      const p = [0, 0, 0];
      p[axis] = 1;
      const [x, y, z] = project(p);
      g.globalAlpha = z < 0 ? 0.65 : 0.95;
      g.lineWidth = 1.3;
      g.setLineDash(z < 0 ? [3, 3] : []);
      g.beginPath();
      g.moveTo(cx, cy);
      g.lineTo(x, y);
      g.stroke();
      g.setLineDash([]);
      g.font = 'bold 11px system-ui';
      g.strokeStyle = '#10191f';
      g.lineWidth = 3;
      g.strokeText(axes[axis], x + 2, y - 2);
      g.fillText(axes[axis], x + 2, y - 2);
      g.strokeStyle = layerColors[key];
    }
    if (cursor) {
      const aim = matrix(multiply(camera, cursor));
      g.globalAlpha = 1;
      for (let axis = 0; axis < 3; axis++) {
        const k = axis * 3,
          x = cx + r * aim[k],
          y = cy - r * aim[k + 1];
        g.beginPath();
        g.arc(x, y, 2.5, 0, tau);
        g.fill();
        g.fillText(axes[axis].toLowerCase(), x - 8, y + 9);
      }
    }
    g.globalAlpha = 1;
  }
  shell('gesture', state.gesture.endpoint, 1, settings.gestureTolerance, state.gesture.cursor);
  shell('displayed', state.displayed, 0.82);
  shell(
    'neutral',
    state.neutral.target ?? state.neutral.anchor ?? identity,
    0.65,
    settings.neutralTolerance,
    state.neutral.pose ?? state.aligned,
  );
  shell('calibrated', state.calibrated, 0.48);
  shell('raw', state.raw, 0.32);
}
