import { puzzle } from '../core/geometry.mjs';
import { mapped } from '../core/game/lattice.mjs';
import { banded } from '../core/game/rules.mjs';

// Same 3.2 second breathing cycle as Stack It Up 3D.
export const fragmentPulse = (now) => 0.9 + 0.14 * Math.sin(now * 2 * Math.PI / 3200);

// The mesh builder has already split each group at physical gaps and
// projection seams. Scale each joined surface about a single local center
// so shrinking never opens holes where the internal faces were removed.
export function fragmentOffsets(items, pulse) {
  const offsets = new Map();
  const released = items.filter((t) => t.layer === 'released');
  for (const group of Map.groupBy(released, (t) => t.surface).values()) {
    if (group.length < 2) continue;
    const points = group.map((t) => t.lattice ?? t.pos);
    const center = points[0].map((_, k) => points.reduce((sum, p) => sum + p[k], 0) / points.length);
    group.forEach((t, i) => offsets.set(t, center.map((c, k) => (c - points[i][k]) * (1 - pulse))));
  }
  return offsets;
}

// Bound every physical layout in the same camera frame. The furthest
// centers are 3.5 along X and 2 along one transverse axis, 1 along the
// other. Using the whole set keeps the scale fixed as the fins move.
export function physicalGameScale(camera, w, h, spacing) {
  function radius(axis) {
    const [x, y, z] = camera.map((v) => Math.abs(v[axis]));
    const centers = 3.5 * x + y + z + Math.max(y, z);
    return spacing * centers + 0.5 * (x + y + z);
  }
  return 0.48 * Math.min(w / radius(0), h / radius(1));
}

// Empty slots are part of the physical puzzle. They share the exact face
// polygons and pointer coordinates used for the occupied models.
export function paintGrid(ctx, faces, tile, game, path) {
  const { axis, side, wide, settings, field } = game;
  if (!settings[field + 'Grid']) return;
  const selected = puzzle.pts[tile.j][axis];
  const lit = field !== 'stack' && settings.layerTint && (selected === side || (wide && !selected));
  const alpha = settings.gridOpacity / 100 * (tile.alpha ?? 1);
  if (!alpha) return;
  ctx.save();
  ctx.fillStyle = lit ? '#60e1bc' : '#8eaeca';
  ctx.strokeStyle = lit ? '#94e7cb' : '#9cb2c3';
  ctx.lineWidth = lit ? 1.1 : 0.85;
  for (const { poly, light } of faces) {
    path(poly);
    ctx.globalAlpha = alpha * (lit ? 0.22 : 0.14) * (1 + light);
    ctx.fill();
    ctx.globalAlpha = alpha * (lit ? 0.95 : 0.68);
    ctx.stroke();
  }
  ctx.restore();
  return true;
}

export function marksFor(view) {
  const { state, choices, focus, preview, hint } = view;
  const shared = new Set(), alternatives = new Set();
  for (const row of choices) for (const i of row.positions) {
    (choices.every((r) => r.positions.includes(i)) ? shared : alternatives).add(i);
  }
  const moving = [...state.active, ...state.released.flatMap((record) => record.positions)];
  const ghost = hint?.targets ?? (preview ? moving.map((i) => mapped(preview.map, i)).filter((i) => !moving.includes(i)) : []);
  const target = new Set(focus?.positions);
  return { shared, alternatives, ghost: state.fallback ? target : new Set(ghost), target, blocked: view.blocked,
    bands: new Set(state.released.filter((g) => banded(state.rules, g)).map((g) => g.groupId)),
    sources: new Set(hint?.sources), destinations: new Set(hint?.targets) };
}

export function paintGameMarks(ctx, items, game, moving = false) {
  const { settings, marks, field, phase, progress } = game;
  ctx.save();
  for (const t of items) {
    const { j, layer } = t;
    if (phase) {
      if (layer !== (phase.type === 'release' ? 'released' : 'stack') || !phase.positions.has(t.source)) continue;
      const color = { clear: '#fffacc', gravity: '#7ae4ff', release: '#80ffd4' }[phase.type];
      const size = t.vertex ? t.radius * 2 : 1;
      const r = Math.max(4, t.screenScale * size * (0.32 + 0.28 * progress));
      ctx.globalAlpha = (t.alpha ?? 1) * (1 - progress);
      ctx.beginPath();
      ctx.arc(t.screen[0], t.screen[1], r, 0, 2 * Math.PI);
      ctx.fillStyle = color + '77';
      ctx.fill();
      ctx.strokeStyle = color;
      ctx.lineWidth = 2.5;
      ctx.stroke();
      continue;
    }
    // Class and release labels travel with their owners. Fits and collisions
    // refer to a settled position and must wait until the turn lands.
    const slot = !moving && layer === 'grid';
    const target = slot && field !== 'stack' && (marks.target.has(j) || marks.destinations?.has(j));
    const ghost = slot && field !== 'stack' && marks.ghost.has(j);
    const released = layer === 'released' && t.groupId != null;
    const band = released && marks.bands?.has(t.groupId);
    const alternative = !moving && ((layer === 'active' && marks.alternatives.has(j)) ||
      (released && marks.blocked?.has(t.groupId)));
    const shared = !moving && layer === 'active' && (marks.shared.has(j) || marks.sources?.has(j));
    const collision = !moving && t.collision && (layer !== 'stack' || field === 'stack');
    const showClass = settings.classes && layer === 'active' && settings.active.loose > 0 &&
      (t.count !== 1 || settings.active.centerOpacity > 0);
    if (!(target || ghost || alternative || shared || collision || showClass || released)) continue;
    const [x, y] = t.fragmentCenter ?? t.screen;
    const size = t.vertex ? t.radius * 2 : 1;
    const r = Math.max(4, t.screenScale * size * (target ? 0.54 : ghost ? 0.28 : 0.45));
    ctx.globalAlpha = t.alpha ?? 1;
    if (band) {
      ctx.beginPath();
      const half = r * (t.fragmentScale ?? 1);
      ctx.roundRect(x - half, y - half, 2 * half, 2 * half, half * 0.4);
      ctx.lineWidth = 4;
      ctx.strokeStyle = '#09151fd9';
      ctx.stroke();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#fff';
      ctx.stroke();
    }
    if (target || ghost || alternative || shared || collision) {
      ctx.beginPath();
      ctx.arc(x, y, r, 0, 2 * Math.PI);
      if (collision) {
        const d = 0.64 * r;
        ctx.moveTo(x - d, y - d);
        ctx.lineTo(x + d, y + d);
        ctx.moveTo(x - d, y + d);
        ctx.lineTo(x + d, y - d);
      }
      const width = collision ? settings.overlap : 2;
      ctx.lineWidth = width + 2;
      ctx.strokeStyle = '#09151fd9';
      ctx.stroke();
      ctx.strokeStyle = collision ? '#ff659d' : alternative ? '#ffbb66' : shared ? '#63ffd3' : '#faffff';
      ctx.lineWidth = width;
      if (target) ctx.setLineDash([4, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
      if (ghost) {
        ctx.fillStyle = '#bfffe990';
        ctx.fill();
      }
    }
    if ((showClass || released) && !collision && r >= 10) {
      ctx.font = 'bold 11px system-ui';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = '#08141c';
      ctx.fillStyle = '#fff';
      const name = released ? 'R' + t.groupId : puzzle.count[j] + 'C';
      ctx.strokeText(name, x, y);
      ctx.fillText(name, x, y);
    }
  }
  ctx.restore();
}
