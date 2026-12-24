import { fillMask } from './outlines.mjs';

// Keep the normal unit depth order, even if another piece passes between
// two arms of a bend. Shade into a reusable local buffer with opaque ink,
// then apply opacity once. A nearer unit of the same connected surface
// owns overlapping pixels. Integer scan lines avoid antialiased clip seams.
let buffer;
let mask = new Uint8Array(0);
export function composite(ctx, ratio, unit, draw) {
  const { surface, opacity, faces } = unit;
  let left = Infinity,
    top = Infinity,
    right = -Infinity,
    bottom = -Infinity;
  for (const { poly } of faces)
    for (const [x, y] of poly) {
      left = Math.min(left, x);
      top = Math.min(top, y);
      right = Math.max(right, x);
      bottom = Math.max(bottom, y);
    }
  const x = Math.max(0, Math.floor((left - 5) * ratio)),
    y = Math.max(0, Math.floor((top - 5) * ratio));
  const w = Math.min(ctx.canvas.width, Math.ceil((right + 5) * ratio)) - x;
  const h = Math.min(ctx.canvas.height, Math.ceil((bottom + 5) * ratio)) - y;
  if (w <= 0 || h <= 0) return;
  buffer ??= document.createElement('canvas');
  if (buffer.width < w) buffer.width = Math.ceil(w / 64) * 64;
  if (buffer.height < h) buffer.height = Math.ceil(h / 64) * 64;
  const layer = buffer.getContext('2d');
  layer.resetTransform();
  layer.clearRect(0, 0, w, h);
  layer.setTransform(ratio, 0, 0, ratio, -x, -y);
  layer.lineJoin = layer.lineCap = 'round';
  draw(layer);
  if (surface.length > 1) {
    // The coat of paint around an exterior edge prevents antialias cracks.
    // Limit both units to their actual face coverage at the shared cut.
    if (mask.length < w * h) mask = new Uint8Array(w * h);
    else mask.fill(0, 0, w * h);
    for (const [index, sibling] of surface.entries())
      for (const { poly } of sibling.faces)
        fillMask(
          mask,
          w,
          h,
          1,
          poly.map(([u, v]) => [u * ratio - x, v * ratio - y]),
          index + 1,
        );
    const own = surface.indexOf(unit) + 1;
    layer.resetTransform();
    layer.beginPath();
    for (let row = 0; row < h; row++) {
      const offset = row * w;
      for (let col = 0; col < w; ) {
        const id = mask[offset + col];
        if (!id || id === own) {
          col++;
          continue;
        }
        const start = col++;
        while (col < w && mask[offset + col] && mask[offset + col] !== own) col++;
        layer.rect(start, row, col - start, 1);
      }
    }
    layer.globalCompositeOperation = 'destination-out';
    layer.fillStyle = '#000';
    layer.fill();
    layer.globalCompositeOperation = 'source-over';
  }
  ctx.save();
  ctx.resetTransform();
  ctx.globalAlpha = opacity;
  ctx.drawImage(buffer, 0, 0, w, h, x, y, w, h);
  ctx.restore();
}
