import { puzzle } from '../core/geometry.mjs';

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
  const { state, choices, focus, preview } = view;
  const shared = new Set(), alternatives = new Set();
  for (const row of choices) for (const i of row.positions) {
    (choices.every((r) => r.positions.includes(i)) ? shared : alternatives).add(i);
  }
  const moving = [...state.active, ...state.released.flatMap((record) => record.positions)];
  const ghost = preview ? moving.map((i) => preview.map[i]).filter((i) => !moving.includes(i)) : [];
  return { shared, alternatives, ghost: new Set(ghost), target: new Set(focus?.positions) };
}

export function paintGameMarks(ctx, items, game) {
  const { settings, marks, field } = game;
  ctx.save();
  for (const t of items) {
    const { j, layer } = t;
    const slot = layer === 'grid';
    const target = slot && field !== 'stack' && marks.target.has(j);
    const ghost = slot && field !== 'stack' && marks.ghost.has(j);
    const alternative = layer === 'active' && marks.alternatives.has(j);
    const shared = layer === 'active' && marks.shared.has(j);
    const collision = t.collision && (layer !== 'stack' || field === 'stack');
    const showClass = settings.classes && layer === 'active' && settings.active.loose > 0 &&
      (t.count !== 1 || settings.active.centerOpacity > 0);
    if (!(target || ghost || alternative || shared || collision || showClass)) continue;
    const [x, y] = t.screen;
    const size = t.vertex ? t.radius * 2 : 1;
    const r = Math.max(4, t.screenScale * size * (target ? 0.54 : ghost ? 0.28 : 0.45));
    ctx.globalAlpha = t.alpha ?? 1;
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
    if (showClass && !collision && r >= 10) {
      ctx.font = 'bold 11px system-ui';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = '#08141c';
      ctx.fillStyle = '#fff';
      const name = puzzle.count[j] + 'C';
      ctx.strokeText(name, x, y);
      ctx.fillText(name, x, y);
    }
  }
  ctx.restore();
}
