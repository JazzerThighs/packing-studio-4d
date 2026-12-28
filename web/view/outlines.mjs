import { pieceStyle } from '../ui/startup-defaults.mjs';

// Visible silhouettes are independent of the model's surface edges. The mask
// uses the same front-to-back ownership as hit testing (last painted wins).
// A signed projection cell is a distinct view. The tray and solver boards
// have their own canvases, so they can never erase one another's outlines.
export function merges(a, b, style) {
  if (a === b) return true;
  if (!a || !b) return false;
  if (a.cell !== b.cell) return style.wireMergeLayers;
  if (a.owner !== b.owner) return style.wireMergeSet && style.wireMergeAcross;
  return style.wireMergeSet || !!(style.wireMergeWhole && a.kind && b.kind);
}
export const enabled = (item, style) => (item.kind ? style.outlineWhole : style.outlineFragments);

// Rasterize each convex surface using pixel-center coverage. A face split into
// several coplanar polygons has no gaps or false edges along its cuts.
export function fillMask(mask, w, h, scale, poly, id) {
  let min = h,
    max = 0;
  for (const p of poly) {
    const y = Math.ceil(p[1] * scale - 0.5);
    min = Math.min(min, y);
    max = Math.max(max, y);
  }
  for (let y = Math.max(0, min); y < Math.min(max, h); y++) {
    const scan = (y + 0.5) / scale;
    let left = Infinity,
      right = -Infinity;
    for (let k = 0, j = poly.length - 1; k < poly.length; j = k++) {
      const p = poly[k],
        q = poly[j];
      if (p[1] > scan === q[1] > scan) continue;
      const x = p[0] + ((q[0] - p[0]) * (scan - p[1])) / (q[1] - p[1]);
      left = Math.min(left, x);
      right = Math.max(right, x);
    }
    const from = Math.max(0, Math.ceil(left * scale - 0.5)),
      to = Math.min(w, Math.ceil(right * scale - 0.5));
    if (to > from) mask.fill(id, y * w + from, y * w + to);
  }
}

const buffers = new WeakMap();
function prepareMask(ctx, width, height) {
  const scale = Math.min(2, Math.sqrt(2300000 / (width * height)));
  const w = Math.ceil(width * scale),
    h = Math.ceil(height * scale);
  let mask = buffers.get(ctx.canvas);
  if (!mask || mask.length < w * h) {
    mask = new Uint16Array(w * h);
    buffers.set(ctx.canvas, mask);
  } else mask.fill(0, 0, w * h);
  return { mask, w, h, scale };
}

function trace({ mask, w, h, scale }, boundary, x0, x1, y0, y1) {
  function segment(p, x, y, u, v) {
    p.moveTo(x / scale, y / scale);
    p.lineTo(u / scale, v / scale);
  }
  const lowX = Math.max(1, Math.floor(x0) - 1),
    highX = Math.min(w, Math.ceil(x1) + 2);
  const lowY = Math.max(1, Math.floor(y0) - 1),
    highY = Math.min(h, Math.ceil(y1) + 2);
  // Connect half-pixel crossings, including four-way junctions between sets.
  for (let y = lowY; y < highY; y++)
    for (let x = lowX; x < highX; x++) {
      const i = y * w + x,
        A = mask[i - w - 1],
        B = mask[i - w],
        C = mask[i],
        D = mask[i - 1];
      if (A === B && B === C && C === D) continue;
      const top = boundary(A, B),
        right = boundary(B, C),
        bottom = boundary(C, D),
        left = boundary(D, A);
      if (top && top === bottom && !left && !right) segment(top, x, y - 0.5, x, y + 0.5);
      else if (left && left === right && !top && !bottom) segment(left, x - 0.5, y, x + 0.5, y);
      else if (top && top === left && !right && !bottom) segment(top, x, y - 0.5, x - 0.5, y);
      else if (top && top === right && !left && !bottom) segment(top, x, y - 0.5, x + 0.5, y);
      else if (bottom && bottom === left && !right && !top) segment(bottom, x, y + 0.5, x - 0.5, y);
      else if (bottom && bottom === right && !left && !top) segment(bottom, x, y + 0.5, x + 0.5, y);
      else {
        if (top) segment(top, x, y - 0.5, x, y);
        if (bottom) segment(bottom, x, y + 0.5, x, y);
        if (left) segment(left, x - 0.5, y, x, y);
        if (right) segment(right, x + 0.5, y, x, y);
      }
    }
}

// A cell is the union of its 27 lattice boxes, including any that are behind
// another piece. Rasterize all six faces so rotated facets need no winding test.
// One mask value removes internal boundaries across pieces and projections
// without connecting separated parts of a physically split cell.
const boxFaces = [
  [0, 1, 3, 2],
  [4, 5, 7, 6],
  [0, 1, 5, 4],
  [2, 3, 7, 6],
  [0, 2, 6, 4],
  [1, 3, 7, 5],
];
export function cellOutline(ctx, boxes, color, width, height) {
  if (!boxes.length) return;
  const raster = prepareMask(ctx, width, height);
  const { mask, w, h, scale } = raster;
  let x0 = w,
    x1 = 0,
    y0 = h,
    y1 = 0;
  for (const corners of boxes) {
    for (const [x, y] of corners) {
      x0 = Math.min(x0, x * scale);
      x1 = Math.max(x1, x * scale);
      y0 = Math.min(y0, y * scale);
      y1 = Math.max(y1, y * scale);
    }
    for (const face of boxFaces)
      fillMask(
        mask,
        w,
        h,
        scale,
        face.map((i) => corners[i]),
        1,
      );
  }
  const path = new Path2D();
  trace(raster, (a, b) => (a === b ? null : path), x0, x1, y0, y1);
  ctx.save();
  ctx.lineCap = 'round';
  const stroke = Math.min(3.5, Math.max(2, Math.min(width, height) / 96));
  for (const [ink, size] of [
    ['#07121c', stroke + 3],
    ['#ffffff', stroke + 0.8],
    [color, stroke],
  ]) {
    ctx.strokeStyle = ink;
    ctx.lineWidth = size;
    ctx.stroke(path);
  }
  ctx.restore();
}

export function outlinePass(
  ctx,
  hits,
  style,
  width,
  height,
  { mini, selected, preview, shade, demoFocus = false },
) {
  // All painter classes share one depth mask. A blank in front must
  // occlude the outline of a completed piece behind it.
  const profileOf = (t) => style.profiles?.[t.layer] ?? style;
  const isMesh = (s) => s.modelShape === 'angular' || s.modelShape === 'solids';
  const needsPass = (s) => s.outlineWhole || s.outlineFragments ||
    (!mini && (isMesh(s) || isMesh(pieceStyle(s, null))));
  if (!hits.length || !(style.profiles ? hits.some(({ t }) => needsPass(profileOf(t))) : needsPass(style))) return;
  const raster = prepareMask(ctx, width, height);
  const { mask, w, h, scale } = raster;
  const items = [null],
    pens = [null],
    paths = new Map();
  let last = null,
    index = 0,
    x0 = w,
    x1 = 0,
    y0 = h,
    y1 = 0;
  for (const hit of hits) {
    const t = hit.t;
    const profile = profileOf(t);
    const model = pieceStyle(profile, t.kind);
    if (last !== t || (model.outlineFollowShader && enabled(t, profile))) {
      last = t;
      index = items.push(t) - 1;
      const on = enabled(t, profile),
        hover = (demoFocus && t.owner === selected) || (preview && preview[t.j] !== t.j);
      const emphasis = isMesh(model) && !mini && (hover || (model.outline > 0 && t.owner === selected));
      let pen = null;
      if (on || emphasis) {
        const opacity =
          (t.alpha ?? 1) *
          (on && !(style.profiles && emphasis && hover)
            ? (t.kind ? profile.outlineOpacityWhole : profile.outlineOpacityFragments) / 100 : 1);
        const width = emphasis && hover ? 2.6 : on ? model.outlineWidth : model.outline + 0.3;
        let color = on ? model.outlineColor : hover ? '#ffea8b' : '#f4fffd';
        if (on && model.outlineFollowShader) color = shade(color, Math.round((hit.light || 0) * 16) / 16);
        if (emphasis && hover) color = '#ffea8b';
        const key = [color, width, opacity].join('/');
        if (!paths.has(key)) paths.set(key, { color, width, opacity, path: new Path2D() });
        pen = paths.get(key);
      }
      pens.push(pen);
    }
    if (pens[index])
      for (const p of hit.poly) {
        x0 = Math.min(x0, p[0] * scale);
        x1 = Math.max(x1, p[0] * scale);
        y0 = Math.min(y0, p[1] * scale);
        y1 = Math.max(y1, p[1] * scale);
      }
    fillMask(mask, w, h, scale, hit.poly, index);
  }
  if (!paths.size) return;
  // The nearer shape owns each boundary. In particular a hidden rear set
  // cannot punch through a foreground silhouette or eliminate its edge.
  function boundary(a, b) {
    if (a === b) return null;
    const front = a > b ? a : b,
      back = a > b ? b : a;
    if (!pens[front]) return null;
    if (back && pens[back]) {
      const A = items[front],
        B = items[back];
      const profile = profileOf(A);
      if (enabled(A, profile) && enabled(B, profileOf(B))) {
        if (profile === profileOf(B) && merges(A, B, profile)) return null;
      } else if (A.owner === B.owner && pieceStyle(profile, A.kind).merge) {
        // Keep the selection edge between separately capped Tengen fragments.
        const model = pieceStyle(profile, A.kind);
        if (model.modelShape !== 'angular' || !model.preserveShape || A.cell || A.fragment === B.fragment)
          return null;
      }
    }
    return pens[front].path;
  }
  trace(raster, boundary, x0, x1, y0, y1);
  ctx.save();
  ctx.lineCap = 'round';
  for (const { path, color, width, opacity } of paths.values()) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.globalAlpha = opacity;
    ctx.stroke(path);
  }
  ctx.restore();
}
