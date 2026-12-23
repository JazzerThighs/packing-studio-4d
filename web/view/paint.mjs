// Depth-sorted Canvas renderer adapted from physical-packing/explorer/scene.js.
import { basis, add3, sub3, mul3, project, mix, smooth } from './geometry.mjs';
import { cells } from '../core/moves.mjs';
import { tengenMeshes } from './angular.mjs';
import { relief } from './gameboy.mjs';
import { cellOutline, outlinePass, enabled } from './outlines.mjs';
import { colorFor } from '../ui/startup-defaults.mjs';

function shade(hex, light) {
  const rgb = parseInt(hex.slice(1), 16);
  const bias = Math.max(0, light) * 0.42,
    factor = 1 - bias + Math.min(0, light) * 0.72;
  const channel = (n) => Math.max(0, Math.min(255, Math.round((n & 255) * factor + 255 * bias)));
  const value = (channel(rgb >> 16) << 16) | (channel(rgb >> 8) << 8) | channel(rgb);
  return '#' + value.toString(16).padStart(6, '0');
}
export function paint(
  canvas,
  cam,
  items,
  links,
  {
    style,
    selected,
    zoom = 100,
    quality = 2,
    mini = false,
    moving = false,
    fraction = 0,
    tray = false,
    preview = null,
    anchor = null,
    highlight = null,
  },
) {
  const rect = canvas.getBoundingClientRect(),
    w = rect.width,
    h = rect.height;
  if (!w || !h) return [];
  const ratio = Math.min(quality, window.devicePixelRatio || 1);
  if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) {
    canvas.width = Math.round(w * ratio);
    canvas.height = Math.round(h * ratio);
  }
  const c = canvas.getContext('2d');
  c.setTransform(ratio, 0, 0, ratio, 0, 0);
  c.clearRect(0, 0, w, h);
  const spacing = mini || tray ? 1 : 1 + style.gap / 150;
  const extent = (k) => Math.max(0, ...(anchor || items).map((t) => Math.abs(project(t.pos, cam)[k])));
  const fit = (pad, margin) => Math.min(w / (2 * extent(0) + pad), h / (2 * extent(1) + pad)) * margin;
  const folded = Math.min(w / 9.35, h / 7.45) / (1 + 0.77 * (spacing - 1));
  const projected = Math.min(w, h) / (2 * style.spread + 2.6);
  const scale = mini
    ? fit(1.75, 0.86)
    : tray
      ? Math.min(w, h) / 5.3
      : (mix(
          mix(folded, projected, smooth(fraction)),
          fraction > 0.55 ? fit(2, 0.94) : projected,
          smooth((fraction - 0.55) / 0.45),
        ) *
          zoom) /
        100;
  const screen = (p) => [w / 2 + p[0] * scale, h / 2 - p[1] * scale, p[2]];
  const coords = (p) => screen(project(p, cam));
  const points = new Map(),
    copies = new Map(),
    hits = [];
  const focus = mini ? 'solid' : style.focus,
    angular = style.modelShape === 'angular',
    gameboy = style.modelShape === 'gameboy',
    merge = style.merge && !gameboy && spacing === 1 && !moving;
  if (angular) tengenMeshes(items, style, style.merge && (fraction === 1 || (!fraction && spacing === 1)));
  const grid = new Map(items.map((t) => [String(t.pos), t]));
  for (const t of items) {
    t.center = t.vertex ? t.pos : mul3(t.pos, spacing);
    t.screen = coords(t.center);
    if (!points.has(t.j)) points.set(t.j, t);
    if (t.cell) copies.set(t.j + '|' + t.cell, t);
    t.adj =
      t.vertex && !gameboy
        ? t.joins || [
            [false, false],
            [false, false],
            [false, false],
          ]
        : basis.map((v) =>
            [-1, 1].map((s) => merge && grid.get(String(add3(t.pos, mul3(v, s))))?.owner === t.owner),
          );
  }
  const sorted = items.slice().sort((a, b) => a.screen[2] - b.screen[2]);
  if (!mini && !tray && !fraction) {
    const shadow = c.createRadialGradient(w / 2, h * 0.84, 0, w / 2, h * 0.84, Math.max(1, w * 0.43));
    shadow.addColorStop(0, '#03071266');
    shadow.addColorStop(1, '#040a1300');
    c.save();
    c.translate(0, h * 0.84);
    c.scale(1, 0.13);
    c.translate(0, -h * 0.84);
    c.fillStyle = shadow;
    c.fillRect(0, -h * 4, w, h * 9);
    c.restore();
  }
  c.lineJoin = 'round';
  c.lineCap = 'round';
  function path(poly, append = false) {
    if (!append) c.beginPath();
    c.moveTo(poly[0][0], poly[0][1]);
    for (let i = 1; i < poly.length; i++) c.lineTo(poly[i][0], poly[i][1]);
    c.closePath();
  }

  function lighting(normal) {
    const light = ((normal[1] * 0.68 - normal[0] * 0.41 + normal[2] * 0.22) * style.light) / 100;
    return style.shader === 'flat' ? 0 : style.shader === 'cel' ? Math.round(light * 3) / 3 : light;
  }
  function fillFace(poly, base, light, wire = false) {
    path(poly);
    const ink = shade(base, light);
    if (style.shader === 'wire') {
      if (wire) {
        c.strokeStyle = style.edge;
        c.lineWidth = style.outline || 1;
        c.stroke();
      }
      return ink;
    }
    c.fillStyle = ink;
    if (style.shader === 'glass') {
      const grad = c.createLinearGradient(poly[0][0], poly[0][1], poly[2][0], poly[2][1]);
      grad.addColorStop(0, shade(base, 0.95));
      grad.addColorStop(0.45, ink + 'ad');
      grad.addColorStop(1, shade(base, -0.35) + 'd0');
      c.fillStyle = grad;
    }
    c.fill();
    c.strokeStyle = c.fillStyle;
    c.lineWidth = (wire ? 1.18 : 1) / ratio;
    c.stroke();
    return ink;
  }
  // Signed normal in camera coordinates. Screen y points down and the depth
  // component remains in model units. Handedness changes on some 4D facets.
  function normalOf(poly, orientation) {
    const [a, b, d] = poly;
    const x = b[0] - a[0],
      y = a[1] - b[1],
      z = (b[2] - a[2]) * scale;
    const u = d[0] - a[0],
      v = a[1] - d[1],
      w = (d[2] - a[2]) * scale;
    const nz = x * v - y * u;
    if (nz * orientation <= 1e-7) return null;
    const nx = y * w - z * v,
      ny = z * u - x * w,
      f = orientation / Math.hypot(nx, ny, nz);
    return [nx * f, ny * f, nz * f];
  }
  function angularPiece(t, point, base) {
    let orientation = 1;
    if (t.vertex) {
      const [x, y, z] = basis.map((v) => sub3(t.vertex(v), t.pos));
      orientation = Math.sign(
        x[0] * (y[1] * z[2] - y[2] * z[1]) +
          x[1] * (y[2] * z[0] - y[0] * z[2]) +
          x[2] * (y[0] * z[1] - y[1] * z[0]),
      );
    }
    const vertices = t.mesh.vertices.map((p) => point(t.meshScale === 1 ? p : mul3(p, t.meshScale)));
    const faces = [];
    for (const face of t.mesh.faces) {
      const poly = face.map((i) => vertices[i]),
        normal = normalOf(poly, orientation);
      if (!normal) continue;
      const depth = poly.reduce((sum, p) => sum + p[2], 0) / poly.length;
      faces.push({ poly, t, depth, light: lighting(normal) });
    }
    faces.sort((a, b) => a.depth - b.depth);
    for (const face of faces) {
      if (c.globalAlpha) fillFace(face.poly, base, face.light, true);
      hits.push(face);
    }
  }
  function pixelFace(t, point, poly, a, u, v, sign, radius, base, light) {
    const { verts, faces } = relief(t.pattern);
    // Restore outward handedness even when the facet reverses the local frame.
    const mirror =
      (poly[1][0] - poly[0][0]) * (poly[2][1] - poly[0][1]) -
        (poly[1][1] - poly[0][1]) * (poly[2][0] - poly[0][0]) <
      0
        ? 1
        : -1;
    const delta = [0, 0, 0];
    const vertices = verts.map(([x, y, z]) => {
      delta[a] = radius * sign * z;
      delta[u] = radius * mirror * x;
      delta[v] = radius * y;
      return point(delta);
    });
    const ink = shade(base, light),
      white = shade('#ffffff', light * 0.55);
    const wire = style.shader === 'wire',
      dark = shade(ink, -1.22),
      wall = shade(base, -0.35);
    if (!wire) {
      c.fillStyle = dark;
      path(poly);
      c.fill();
    }
    // Batch equal neighboring tones. Relief walls have their own normals.
    let current = null;
    function flush() {
      if (!current) return;
      if (!wire) {
        c.fillStyle = current;
        c.fill();
      }
      c.strokeStyle = current;
      c.lineWidth = wire ? (style.outline || 1) * 0.55 : 0.45 / ratio;
      c.stroke();
    }
    for (const face of faces) {
      const q = face.ids.map((i) => vertices[i]),
        normal = normalOf(q, 1);
      if (!normal) continue;
      const color = wire
        ? style.edge
        : face.tone === 0.12
          ? dark
          : face.tone === 0.75
            ? shade(wall, lighting(normal))
            : face.tone === 2
              ? white
              : ink;
      if (color !== current) {
        flush();
        current = color;
        c.beginPath();
      }
      path(q, true);
    }
    flush();
    if (style.shader === 'glass') {
      const shine = c.createLinearGradient(poly[0][0], poly[0][1], poly[2][0], poly[2][1]);
      shine.addColorStop(0, '#ffffff75');
      shine.addColorStop(0.45, '#ffffff00');
      shine.addColorStop(1, '#040b191a');
      path(poly);
      c.fillStyle = shine;
      c.fill();
    }
  }
  function vectorsFor(t) {
    return t.basis ? t.basis.map((v) => project(v, cam)) : cam;
  }
  function pointFor(t, vectors) {
    return t.vertex
      ? (delta) => screen(t.vertex(delta))
      : ([x, y, z]) => [
          t.screen[0] + scale * (x * vectors[0][0] + y * vectors[1][0] + z * vectors[2][0]),
          t.screen[1] - scale * (x * vectors[0][1] + y * vectors[1][1] + z * vectors[2][1]),
          t.screen[2] + x * vectors[0][2] + y * vectors[1][2] + z * vectors[2][2],
        ];
  }
  function cube(t) {
    const active = t.owner === selected,
      highlighted = preview && preview[t.j] !== t.j;
    if (!active && focus === 'solo') return;
    const opacity =
      (!active && focus === 'ghost'
        ? style.opacity / 100
        : mini
          ? 1
          : (t.kind ? style.intact : style.loose) / 100) * (t.alpha ?? 1);
    const outline = enabled(t, style);
    if (!opacity && !outline) return;
    c.globalAlpha = opacity;
    const piece = colorFor(style, t.owner, t.kind);
    const base = t.cell && style.colorBy === 'cell' && !active ? style.cells[cells.indexOf(t.cell)] : piece;
    const vectors = vectorsFor(t);
    const point = pointFor(t, vectors);
    if (angular) {
      angularPiece(t, point, base);
      c.globalAlpha = 1;
      return;
    }
    const radius =
      (style.cubieScale / 100) *
      (gameboy ? 0.455 * (t.radius ? 2 * t.radius : 1) : (t.radius ?? (moving ? 0.428 : 0.473)));
    const half = (k, s) => s * (t.adj[k][+(s > 0)] ? 0.5 : radius);
    const vertices = Array.from({ length: 8 }, (_, mask) =>
      point([0, 1, 2].map((k) => half(k, mask & (1 << k) ? 1 : -1))),
    );
    for (let a = 0; a < 3; a++)
      for (const side of t.vertex ? [-1, 1] : [0]) {
        const sign = side || (vectors[a][2] > 0 ? 1 : -1);
        let normal = mul3(vectors[a], sign);
        if ((!t.vertex && normal[2] < 0.00001) || t.adj[a][+(sign > 0)]) continue;
        const u = (a + 1) % 3,
          v = (a + 2) % 3,
          corners = [
            [-1, -1],
            [1, -1],
            [1, 1],
            [-1, 1],
          ];
        const poly = corners.map(([i, j]) => vertices[((sign > 0) << a) | ((i > 0) << u) | ((j > 0) << v)]);
        if (t.vertex) {
          normal = normalOf(poly, 1) || normalOf(poly, -1);
          if (!normal) continue;
          const center = t.screen;
          const dot =
            (poly[0][0] - center[0]) * normal[0] +
            (center[1] - poly[0][1]) * normal[1] +
            (poly[0][2] - center[2]) * scale * normal[2];
          if (dot <= 1e-7) continue;
        }
        const light = lighting(normal);
        hits.push({ poly, t, axis: a, sign, light });
        if (!opacity) continue;
        if (gameboy) pixelFace(t, point, poly, a, u, v, sign, radius, base, light);
        else fillFace(poly, base, light);
        const thickness = mini ? Math.min(style.outline, 1.3) : style.outline;
        if (
          (!outline && thickness && (!gameboy || (active && !mini))) ||
          highlighted ||
          style.shader === 'wire'
        )
          for (let k = 0; k < 4; k++) {
            const axis = k % 2 ? u : v,
              sgn = corners[k][k % 2 ? 0 : 1];
            if (t.adj[axis][+(sgn > 0)]) continue;
            const from = poly[k],
              to = poly[(k + 1) % 4];
            c.beginPath();
            c.moveTo(from[0], from[1]);
            c.lineTo(to[0], to[1]);
            c.strokeStyle = highlighted ? '#ffea8b' : active && !mini ? '#f4fffd' : style.edge;
            c.lineWidth = highlighted ? 2.6 : active && !mini ? thickness + 1 : thickness || 1;
            c.stroke();
          }
      }
    c.globalAlpha = 1;
  }
  for (const t of sorted) if (focus !== 'ghost' || t.owner !== selected) cube(t);
  if (focus === 'ghost') for (const t of sorted) if (t.owner === selected) cube(t);
  outlinePass(c, hits, style, w, h, { mini, selected, preview, shade });
  if (!moving)
    for (const [a, b, owner] of links) {
      if (style.links === 'none' || (owner !== selected && (style.links !== 'all' || focus === 'solo')))
        continue;
      if (!points.has(a) || !points.has(b)) continue;
      let p = points.get(a).screen,
        q = points.get(b).screen;
      if (fraction > 0.5) {
        let front = -Infinity;
        for (const name of cells) {
          const u = copies.get(a + '|' + name),
            v = copies.get(b + '|' + name);
          if (u && v && u.screen[2] + v.screen[2] > front) {
            p = u.screen;
            q = v.screen;
            front = p[2] + q[2];
          }
        }
        if (front === -Infinity && fraction === 1) continue;
      }
      const vertical = Math.abs(p[0] - q[0]) < Math.abs(p[1] - q[1]);
      const cross = vertical ? 0 : 1;
      const mid = (p[cross] + q[cross]) / 2;
      const group = items.filter((t) => t.owner === owner);
      const mean = group.reduce((s, t) => s + t.screen[cross] / group.length, 0);
      const bend = (mid < mean ? -1 : 1) * Math.min(h * 0.3, scale * 2.1) * mix(1, 0.24, smooth(fraction));
      const cy = Math.max(14, Math.min(h - 14, (p[1] + q[1]) / 2 + (vertical ? 0 : bend)));
      const cx = (p[0] + q[0]) / 2 + (vertical ? bend : 0);
      c.beginPath();
      c.moveTo(p[0], p[1]);
      c.quadraticCurveTo(cx, cy, q[0], q[1]);
      c.strokeStyle = '#08111cec';
      c.lineWidth = 5;
      c.stroke();
      c.setLineDash([5, 5]);
      c.strokeStyle = owner === selected ? '#ffe196' : colorFor(style, owner, group[0]?.kind);
      c.lineWidth = 2.6;
      c.stroke();
      c.setLineDash([]);
    }
  if (!moving && style.markers && !mini)
    for (const t of sorted)
      if (t.owner === selected) {
        if (t.vertex && !t.first && fraction < 0.38) continue;
        c.globalAlpha = t.alpha ?? 1;
        const [x, y] = t.screen,
          rad = Math.max(5, Math.min(fraction > 0.5 ? 8 : 11, scale * 0.23));
        c.fillStyle = '#0b1929';
        c.beginPath();
        c.arc(x, y, rad, 0, Math.PI * 2);
        c.fill();
        c.strokeStyle = '#f1fff7';
        c.lineWidth = 1;
        c.stroke();
        c.fillStyle = 'white';
        c.font = 'bold ' + Math.round(rad * 1.34) + 'px system-ui';
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        c.fillText('ABCD'[t.unit], x, y + 0.5);
      }
  c.globalAlpha = 1;
  if (highlight) {
    // Use the full lattice step, independent of bevels, sticker shrink,
    // isolation and opacity. The shared faces then meet exactly.
    const boxes = highlight.items.map((t) => {
      const point = pointFor(t, vectorsFor(t));
      const half = t.vertex ? 0.5 : spacing / 2;
      return Array.from({ length: 8 }, (_, i) =>
        point([i & 1 ? half : -half, i & 2 ? half : -half, i & 4 ? half : -half]),
      );
    });
    cellOutline(c, boxes, highlight.color, w, h);
  }
  return hits;
}
export function hitAt(hits, x, y) {
  for (let i = hits.length - 1; i >= 0; i--) {
    const { poly } = hits[i];
    let inside = false;
    for (let j = 0, k = poly.length - 1; j < poly.length; k = j++) {
      const a = poly[j],
        b = poly[k];
      if (a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
    }
    if (inside) return hits[i];
  }
}
