import { axisAngle, identity, matrix, multiply } from '../input/cube-math.mjs';
import { viewerPose } from '../input/cube-calibration.mjs';
import { signed } from '../core/moves.mjs';

export const layerColors = {
  raw: '#58c8ff',
  calibrated: '#ffb562',
  neutral: '#83e4a7',
  displayed: '#ecefff',
  gesture: '#d998ff',
};
const tau = 2 * Math.PI;
// Transform the pose, then apply the independent inspection camera.
// Each column points at a positive Studio face (Right, Up or Front).
export const sphereFrame = (camera, pose) => matrix(multiply(camera, viewerPose(pose)));

export function spherePoses(state) {
  return {
    raw: state.raw,
    calibrated: state.calibrated,
    neutral: state.neutral.target ?? state.neutral.anchor ?? identity,
    displayed: state.displayed,
    gesture: state.gesture.endpoint,
  };
}

function onCircle(axis, t, angle, sign = 1) {
  const p = [0, 0, 0];
  p[axis] = Math.cos(angle) * sign;
  p[(axis + 1) % 3] = Math.sin(angle) * Math.cos(t);
  p[(axis + 2) % 3] = Math.sin(angle) * Math.sin(t);
  return p;
}

export function drawSpheres(canvas, state, settings, visible, yaw, pitch, focus) {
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
  const radius = Math.min(size, height) * 0.4,
    cx = size / 2,
    cy = height / 2;
  const camera = multiply(axisAngle([1, 0, 0], pitch), axisAngle([0, 1, 0], yaw));
  const labels = [];
  function shell(key, pose, scale, zone, cursor) {
    if (!visible.has(key) || !pose) return;
    const r = visible.size === 1 ? radius : radius * scale;
    const m = sphereFrame(camera, pose);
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
      for (const sign of [-1, 1]) {
        const [x, y, z] = project(onCircle(axis, 0, 0, sign));
        const selected = key === focus;
        g.globalAlpha = (z < 0 ? 0.52 : 0.95) * (selected ? 1 : 0.42);
        g.lineWidth = selected ? 1.6 : 1;
        g.setLineDash(z < 0 ? [3, 3] : []);
        g.beginPath();
        g.moveTo(cx, cy);
        g.lineTo(x, y);
        g.stroke();
        g.setLineDash([]);
        g.beginPath();
        g.arc(x, y, selected ? 3 : 1.7, 0, tau);
        if (sign > 0) g.fill();
        else g.stroke();
        if (selected) labels.push({ x, y, z, name: signed(2 * axis + Number(sign > 0)) });
      }
    }
    if (cursor) {
      const aim = sphereFrame(camera, cursor);
      g.globalAlpha = 1;
      for (let axis = 0; axis < 3; axis++) {
        const k = axis * 3,
          x = cx + r * aim[k],
          y = cy - r * aim[k + 1];
        g.beginPath();
        g.arc(x, y, 3, 0, tau);
        g.fill();
      }
    }
    g.globalAlpha = 1;
  }
  const poses = spherePoses(state);
  shell('gesture', poses.gesture, 1, settings.gestureTolerance, state.gesture.cursor);
  shell('displayed', poses.displayed, 0.82);
  shell('neutral', poses.neutral, 0.65, settings.neutralTolerance, state.neutral.pose ?? state.aligned);
  shell('calibrated', poses.calibrated, 0.48);
  shell('raw', poses.raw, 0.32);

  // Keep all six labels readable when an axis points into the screen
  // or two endpoints coincide in projection. Never shift the endpoints.
  const placed = [];
  g.font = 'bold 12px system-ui';
  g.textBaseline = 'middle';
  g.textAlign = 'center';
  g.lineJoin = 'round';
  g.lineWidth = 4;
  g.strokeStyle = '#10191f';
  g.fillStyle = layerColors[focus];
  for (const { x, y, z, name } of labels.sort((a, b) => b.z - a.z)) {
    const angle = Math.hypot(x - cx, y - cy) < 4 ? (z < 0 ? Math.PI : 0) : Math.atan2(y - cy, x - cx);
    let a, b;
    for (const shift of [0, 1.1, -1.1, 2.2, -2.2, Math.PI]) {
      a = Math.max(11, Math.min(size - 11, x + 15 * Math.cos(angle + shift)));
      b = Math.max(8, Math.min(height - 8, y + 13 * Math.sin(angle + shift)));
      if (!placed.some(([px, py]) => Math.abs(px - a) < 21 && Math.abs(py - b) < 14)) break;
    }
    placed.push([a, b]);
    g.globalAlpha = z < 0 ? 0.74 : 1;
    g.strokeText(name, a, b);
    g.fillText(name, a, b);
  }
  g.globalAlpha = 1;
}
