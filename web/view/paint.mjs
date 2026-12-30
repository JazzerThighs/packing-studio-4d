// Depth-sorted Canvas renderer adapted from physical-packing/explorer/scene.js.
import { basis, sub3, mul3, project, mix, smooth, spinAxis } from './geometry.mjs';
import { cells } from '../core/moves.mjs';
import { tengenMeshes } from './angular.mjs';
import { solidMesh, sphereRim } from './solids.mjs';
import { blockSurfaces } from './surfaces.mjs';
import { composite } from './composite.mjs';
import { relief } from './gameboy.mjs';
import { cellOutline, outlinePass, enabled } from './outlines.mjs';
import { departure, dock } from './unfold.mjs';
import { drawRings } from './turn-guides.mjs';
import { colorFor, pieceStyle } from '../ui/startup-defaults.mjs';
import { fragmentOffsets, paintGrid, paintGameMarks, physicalGameScale } from './game-grid.mjs';
import { paintBulkGrid } from './bulk-grid.mjs';

// Mesh each style independently, then use one depth order for painting,
// transparency, hit testing and silhouettes across both sets of units.
function prepareModels(items, style, settled, touching) {
  const angular = style.modelShape === 'angular',
    gameboy = style.modelShape === 'gameboy',
    solid = style.modelShape === 'solids',
    merge = style.merge && (settled || touching);
  const radius =
    (style.cubieScale / 100) *
    (gameboy ? 0.455 * (items[0]?.radius ? 2 * items[0].radius : 1) : (items[0]?.radius ?? 0.473));
  if (solid)
    for (const t of items) {
      t.surface = {};
      t.mesh = solidMesh(style.solids[t.styleIndex ?? t.owner]);
      t.meshScale = (style.cubieScale / 100) * (t.radius !== undefined ? t.radius * 2 : 1);
    }
  else if (angular) tengenMeshes(items, style, merge);
  else blockSurfaces(items, radius, !gameboy && (settled ? radius === 0.5 : merge));
  return { style, gameboy, solid, mesh: angular || solid, radius };
}

function shade(hex, light) {
  const rgb = parseInt(hex.slice(1), 16);
  const bias = Math.max(0, light) * 0.42,
    factor = 1 - bias + Math.min(0, light) * 0.72;
  const channel = (n) => Math.max(0, Math.min(255, Math.round((n & 255) * factor + 255 * bias)));
  const value = (channel(rgb >> 16) << 16) | (channel(rgb >> 8) << 8) | channel(rgb);
  return '#' + value.toString(16).padStart(6, '0');
}
// A visible canvas is the cache of its last complete frame. Never clear or
// resize it while building meshes. 'copy' replaces transparent pixels too.
export function present(canvas, buffer) {
  const ctx = canvas.getContext('2d');
  if (canvas.width !== buffer.width) canvas.width = buffer.width;
  if (canvas.height !== buffer.height) canvas.height = buffer.height;
  ctx.save();
  ctx.resetTransform();
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'copy';
  ctx.drawImage(buffer, 0, 0);
  ctx.restore();
}

// The smaller previews can share one scratch canvas. The puzzle viewport
// stages the main scene and +W separately, then presents them together.
let previewBuffer;
export function paint(canvas, cam, items, links, options) {
  const rect = options.rect ?? canvas.getBoundingClientRect();
  if (!rect.width || !rect.height) return [];
  previewBuffer ??= document.createElement('canvas');
  const hits = paintFrame(previewBuffer, cam, items, links, { ...options, rect });
  present(canvas, previewBuffer);
  return hits;
}

// Fit the complete excursion once, preserving the user's zoom. Only
// shift a screen axis if the lifted strips would run out of room on it.
export function foldedTurnView(turn, progress, cam, width, height, spacing, scale) {
  const { points, pivot, i, j, normal, lift, ready } = turn;
  const ranges = [width, height].map((size, k) => {
    const d = cam.map((axis) => axis[k]);
    const dot = (p) => spacing * (p[0] * d[0] + p[1] * d[1] + p[2] * d[2]);
    const radius = (spacing + 0.5) * (turn.free ? Math.sqrt(3) :
      Math.SQRT2 * Math.hypot(d[i], d[j]) + Math.abs(d[3 - i - j]));
    const rise = spacing * lift * d[normal] * ((turn.free ? Math.sqrt(3) : Math.SQRT2) - 1);
    let lo = dot(pivot) - radius + Math.min(0, rise);
    let hi = dot(pivot) + radius + Math.max(0, rise);
    const half = (Math.abs(d[0]) + Math.abs(d[1]) + Math.abs(d[2])) / 2;
    for (const point of points) {
      const v = dot(point);
      lo = Math.min(lo, v - half);
      hi = Math.max(hi, v + half);
    }
    return { lo, hi, room: size * 0.47 };
  });
  const fit = Math.min(scale, ...ranges.map(({ lo, hi, room }) => 2 * room / (hi - lo)));
  const t = smooth(3 * Math.min(progress, 1 - progress) / ready);
  const offset = ranges.map(({ lo, hi, room }) => t * Math.max(hi * fit - room, Math.min(0, lo * fit + room)));
  return { scale: mix(scale, fit, t), offset };
}

export function paintFrame(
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
    foldedTurn = null,
    turnProgress = 0,
    highlight = null,
    guide = null,
    choice = null,
    tour = null,
    game = null,
    pulse = 1,
    backdrop = null,
    frame = null,
    rect,
  },
) {
  const w = rect.width,
    h = rect.height;
  // Floating tools reserve room at the default zoom. Keep the whole
  // canvas available for orbiting, zoomed geometry and pointer hits.
  const framed = frame && !tray;
  const height = framed ? frame.height : h;
  const top = framed ? frame.top : 0;
  const ratio = Math.min(quality, globalThis.devicePixelRatio || 1);
  if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) {
    canvas.width = Math.round(w * ratio);
    canvas.height = Math.round(h * ratio);
  }
  let c = canvas.getContext('2d');
  if (!c || c.isContextLost?.()) throw Error('Canvas unavailable');
  c.resetTransform();
  c.clearRect(0, 0, canvas.width, canvas.height);
  c.setTransform(ratio, 0, 0, ratio, 0, 0);
  // With X-ray enabled the moving fragments always paint last. Restore
  // just the grid and Stack, retaining their original depth and hit data.
  const cached = backdrop?.image && backdrop.width === w && backdrop.height === h && backdrop.ratio === ratio;
  const stationary = (t) => t.layer === 'grid' || t.layer === 'stack';
  const spacing = mini || tray ? 1 : 1 + style.gap / 150;
  // Allow for the full sweep in the short dimension instead of changing
  // magnification as a protruding unit turns towards or away from the viewer.
  const spinning = tour?.spinning && !tray && !mini;
  const axis = spinAxis(w, h);
  const extent = (k) =>
    Math.max(
      0,
      ...(anchor || items).map((t) => {
        const p = project(t.pos, cam);
        return spinning && k !== axis ? Math.hypot(p[k], p[2]) : Math.abs(p[k]);
      }),
    );
  const fit = (pad, margin) => Math.min(w / (2 * extent(0) + pad), height / (2 * extent(1) + pad)) * margin;
  const normal = Math.min(w / 9.35, height / 7.45) / (1 + 0.77 * (spacing - 1));
  const folded = (game || framed) && !tray
    ? Math.min(normal, physicalGameScale(game?.physicalCamera ?? cam, w, height, spacing)) : normal;
  function viewScale() {
    if (mini) return fit(1.75, 0.86);
    if (tray) return Math.min(w, h) / 5.3;
    if (!fraction && !spinning) return (folded * zoom) / 100;
    // Keep the physical grid stationary through the cut. Pull back once
    // for the whole flight so a departing cell cannot pump the camera.
    const limit = fit(2, 0.94) / (fraction ? 1 : spacing);
    const pullBack = departure(fraction);
    const travel = Math.min(w, h) / 11.8;
    const size = mix(mix(folded, travel, pullBack), limit, dock(fraction));
    const fitWeight = spinning ? 1 : smooth((fraction - 0.25) / 0.12);
    return (mix(size, Math.min(size, limit), fitWeight) * zoom) / 100;
  }
  let scale = viewScale(), cx = w / 2, cy = top + height / 2;
  if (foldedTurn) {
    const fit = foldedTurnView(foldedTurn, turnProgress, cam, w, height, spacing, folded);
    scale = fit.scale * zoom / 100;
    cx -= fit.offset[0] * zoom / 100;
    cy += fit.offset[1] * zoom / 100;
  }
  // Keep the unmasked camera envelope, then exclude filtered units from
  // meshes, silhouettes, labels, bonds and hit tests on both canvases.
  const unfiltered = items;
  if (items.some((t) => t.ghost)) items = items.filter((t) => !t.ghost);
  const screen = (p) => [cx + p[0] * scale, cy - p[1] * scale, p[2]];
  const coords = (p) => screen(project(p, cam));
  const points = new Map(),
    copies = new Map(),
    hits = cached ? backdrop.hits.slice() : [];
  const focus = mini || tour ? 'solid' : style.focus;
  const settled = fraction === 1 || items[0]?.settled,
    touching = !fraction && spacing === 1;
  // Batch by material, preserving the placement ID for joins and picks.
  const profileOf = (t) => style.profiles?.[t.layer] ?? style;
  const batches = new Map();
  const gridHits = cached ? backdrop.gridHits : [];
  const groups = new Map();
  for (const t of items) {
    if (cached && stationary(t)) continue;
    const material = t.layer === 'grid' ? null : pieceStyle(profileOf(t), t.kind);
    if (!groups.has(material)) groups.set(material, []);
    groups.get(material).push(t);
  }
  for (const [material, group] of groups) {
    if (material) batches.set(material, prepareModels(group, material, settled, touching));
    else blockSurfaces(group, (group[0].radius ?? 0.5) * 0.92, false);
  }
  const offsets = pulse !== 1 && game ? fragmentOffsets(items, pulse) : null;
  const demoFocus = tour?.phase === 'playing' && tour.highlight;
  if (tour && !demoFocus) selected = undefined;
  for (const t of items) {
    t.center = t.vertex ? t.pos : mul3(t.pos, spacing);
    t.screen = coords(t.center);
    t.screenScale = scale;
    if (!points.has(t.j)) points.set(t.j, t);
    if (t.cell) copies.set(t.j + '|' + t.cell, t);
  }
  const rank = (t) => t.layer === 'grid' ? -1 :
    game?.settings.xray && (t.layer === 'active' || t.layer === 'released') ? 1 : 0;
  const sorted = items.slice().sort((a, b) => (game && rank(a) - rank(b)) || a.screen[2] - b.screen[2]);
  if (cached) {
    c.save();
    c.resetTransform();
    c.drawImage(backdrop.image, 0, 0);
    c.restore();
  } else if (!mini && !tray && fraction < 0.5) {
    const floor = top + height * 0.84;
    const shadow = c.createRadialGradient(w / 2, floor, 0, w / 2, floor, Math.max(1, w * 0.43));
    shadow.addColorStop(0, '#03071266');
    shadow.addColorStop(1, '#040a1300');
    c.save();
    c.globalAlpha = 1 - smooth(fraction / 0.5);
    c.translate(0, floor);
    c.scale(1, 0.13);
    c.translate(0, -floor);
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

  function lighting(normal, style) {
    const light = ((normal[1] * 0.68 - normal[0] * 0.41 + normal[2] * 0.22) * style.light) / 100;
    return style.shader === 'flat' ? 0 : style.shader === 'cel' ? Math.round(light * 3) / 3 : light;
  }
  let glassAxis;
  function fillFace(poly, base, light, style, wire = false) {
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
      const grad = c.createLinearGradient(...glassAxis);
      grad.addColorStop(0, shade(base, 0.95));
      grad.addColorStop(0.45, ink);
      grad.addColorStop(1, shade(base, -0.35));
      c.fillStyle = grad;
    }
    c.fill();
    c.strokeStyle = c.fillStyle;
    c.lineWidth = (c !== main ? 2.1 : wire ? 1.18 : 1) / ratio;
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
  function meshFaces(t, point, { style, solid }) {
    if (solid && style.solids[t.styleIndex ?? t.owner] === 'sphere' && style.shader !== 'wire') {
      const poly = sphereRim(t.screen, point, 0.455 * t.meshScale, t.perspectiveAxis);
      return poly.length ? [{ poly, t, light: 0, sphere: true }] : [];
    }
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
      faces.push({ poly, t, depth, light: lighting(normal, style) });
    }
    faces.sort((a, b) => a.depth - b.depth);
    return faces;
  }
  function pixelFace(t, point, poly, a, u, v, sign, radius, base, light, style) {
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
            ? shade(wall, lighting(normal, style))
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
  function vectorsFor(t, { style, solid }) {
    if (solid && style.solidFixed) return cam;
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
  function blockFaces(t, point, vectors, style) {
    const faces = [];
    for (const { a, sign, u, v, corners, edges } of t.faces) {
      let normal = mul3(vectors[a], sign);
      if (!t.vertex && normal[2] < 0.00001) continue;
      const poly = corners.map(point);
      if (t.vertex) {
        normal = normalOf(poly, 1) || normalOf(poly, -1);
        if (!normal) continue;
        const center = t.fragmentCenter ?? t.screen;
        const dot =
          (poly[0][0] - center[0]) * normal[0] +
          (center[1] - poly[0][1]) * normal[1] +
          (poly[0][2] - center[2]) * scale * normal[2];
        if (dot <= 1e-7) continue;
      }
      faces.push({ poly, t, axis: a, sign, u, v, edges, light: lighting(normal, style) });
    }
    return faces;
  }
  const queue = [],
    surfaces = new Map();
  function prepare(t, profile) {
    if (cached && stationary(t)) return;
    if (t.layer === 'grid') {
      const vectors = t.basis ? t.basis.map((v) => project(v, cam)) : cam;
      const faces = blockFaces(t, pointFor(t, vectors), vectors, profile);
      if (paintGrid(c, faces, t, game, path)) gridHits.push(...faces);
      return;
    }
    const model = batches.get(pieceStyle(profile, t.kind));
    const style = profile;
    const active = t.owner === selected,
      highlighted = (demoFocus && active) || (preview && preview[t.j] !== t.j);
    if (!active && focus === 'solo') return;
    // Model picker samples have no puzzle state and stay fully visible.
    const alpha = t.kind === undefined ? 1 : (t.kind ? style.intact : style.loose) / 100;
    const center = game && t.count === 1 ? style.centerOpacity / 100 : 1;
    const opacity = center * alpha * (t.alpha ?? 1) *
      (!active && focus === 'ghost' ? style.opacity / 100 : 1);
    const outline = enabled(t, style);
    if (!opacity && !outline) return;
    const piece = colorFor(style, t.styleIndex ?? t.owner, t.kind, t.count, t.pattern);
    const base =
      t.cell && style.colorBy === 'cell' && !active && (!model.solid || model.style.solidMode === 'piece')
        ? style.cells[cells.indexOf(t.cell)]
        : piece;
    const vectors = vectorsFor(t, model);
    const projectPoint = pointFor(t, vectors);
    let point = projectPoint;
    if (offsets && (t.layer === 'active' || t.layer === 'released')) {
      // Work on this frame's vertices, leaving the mesh cache, slot
      // coordinates and enclosing turn surfaces unchanged. Solids use
      // their true radius for the perspective sphere silhouette.
      t.fragmentScale = pulse;
      if (model.solid) t.meshScale *= pulse;
      else {
        const shift = offsets.get(t);
        if (shift) t.fragmentCenter = projectPoint(shift);
        point = shift
          ? ([x, y, z]) => projectPoint([x * pulse + shift[0], y * pulse + shift[1], z * pulse + shift[2]])
          : (p) => projectPoint(mul3(p, pulse));
      }
    }
    const faces = model.mesh ? meshFaces(t, point, model) : blockFaces(t, point, vectors, model.style);
    hits.push(...faces);
    if (!opacity || !faces.length) return;
    if (!surfaces.has(t.surface)) surfaces.set(t.surface, []);
    const surface = surfaces.get(t.surface);
    const unit = {
      model,
      faces,
      active,
      highlighted,
      outline,
      base,
      point,
      surface,
      opacity: opacity * (model.style.shader === 'glass' && !model.gameboy ? 0.8 : 1),
    };
    surface.push(unit);
    queue.push(unit);
  }
  function drawUnit({
    model: { style, mesh, gameboy, radius },
    faces,
    active,
    highlighted,
    outline,
    base,
    point,
    surface,
  }) {
    if (style.shader === 'glass' && !gameboy) {
      if (!surface.gradient) {
        const pts = surface.flatMap((unit) => unit.faces.flatMap((face) => face.poly));
        const xs = pts.map((p) => p[0]),
          ys = pts.map((p) => p[1]);
        surface.gradient = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
      }
      glassAxis = surface.gradient;
    }
    for (const { t, poly, light, axis: a, sign, u, v, edges, sphere } of faces) {
      if (mesh) {
        if (sphere && style.shader === 'studio') {
          const xs = poly.map((p) => p[0]),
            ys = poly.map((p) => p[1]);
          const w = Math.max(...xs) - Math.min(...xs),
            h = Math.max(...ys) - Math.min(...ys);
          const x = (Math.max(...xs) + Math.min(...xs)) / 2 - w * 0.17;
          const y = (Math.max(...ys) + Math.min(...ys)) / 2 - h * 0.2;
          const grad = c.createRadialGradient(x, y, 0, x, y, Math.max(w, h) * 0.82);
          for (const [stop, light] of [
            [0, 1.35],
            [0.35, 0.27],
            [0.85, -0.65],
            [1, -0.3],
          ])
            grad.addColorStop(stop, shade(base, (light * style.light) / 100));
          path(poly);
          c.fillStyle = grad;
          c.fill();
        } else fillFace(poly, base, light, style, true);
        continue;
      }
      if (gameboy) pixelFace(t, point, poly, a, u, v, sign, radius, base, light, style);
      else fillFace(poly, base, light, style);
      const thickness = mini ? Math.min(style.outline, 1.3) : style.outline;
      if ((!outline && thickness && (!gameboy || (active && !mini))) || highlighted || style.shader === 'wire')
        for (let k = 0; k < 4; k++) {
          if (!edges[k]) continue;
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
  }
  const foreground = focus === 'ghost' || demoFocus;
  for (const t of sorted) if (!foreground || t.owner !== selected) prepare(t, profileOf(t));
  if (foreground) for (const t of sorted) if (t.owner === selected) prepare(t, profileOf(t));
  const main = c;
  let capture = backdrop && !cached;
  function saveBackdrop() {
    backdrop.image ??= document.createElement('canvas');
    present(backdrop.image, canvas);
    Object.assign(backdrop, { width: w, height: h, ratio, gridHits,
      hits: hits.filter(({ t }) => stationary(t)) });
    capture = false;
  }
  for (const unit of queue) {
    if (capture && !stationary(unit.faces[0].t)) saveBackdrop();
    if (unit.opacity < 1 && unit.model.style.shader !== 'wire') {
      composite(main, ratio, unit, (layer) => {
        c = layer;
        drawUnit(unit);
      });
      c = main;
    } else {
      c.globalAlpha = unit.opacity;
      drawUnit(unit);
      c.globalAlpha = 1;
    }
  }
  if (capture) saveBackdrop();
  if (game) {
    for (const [profile, faces] of Map.groupBy(hits, (hit) => profileOf(hit.t)))
      outlinePass(c, faces, profile, w, h, { mini, selected, preview, shade, demoFocus });
  } else outlinePass(c, hits, style, w, h, { mini, selected, preview, shade, demoFocus });
  // Only the folded board has a bulk. The existing skin blend fades its
  // lines during unfolding. Guides, unit labels and hit regions stay intact.
  if (!mini && !tray && !fraction && !foldedTurn && style.bulkGrid && style.bulkGridOpacity &&
      (!game || style[(game.field ?? 'combined') + 'BulkGrid'] !== false)) {
    // Painter's class filter can hide every 1C used to locate the cuts.
    // Keep their coordinates, but clip the lines only against visible fins.
    const bulk = unfiltered === items ? points : new Map(unfiltered.map((t) => [t.j, t]));
    paintBulkGrid(c, bulk, hits, cam, screen, spacing, style);
  }
  // Long physical bond arcs would join unrelated copies during flight.
  const linkOpacity = 1 - smooth((fraction - 0.16) / 0.13) + dock(fraction);
  c.globalAlpha = linkOpacity;
  if (!moving && linkOpacity > 0)
    for (const [a, b, owner] of links) {
      if (style.links === 'none' || (owner !== selected && (style.links !== 'all' || focus === 'solo')))
        continue;
      if (!points.has(a) || !points.has(b)) continue;
      const anchorPoint = (t) => (t.parent && fraction < 0.5 ? screen(t.parent) : t.screen);
      let p = anchorPoint(points.get(a)),
        q = anchorPoint(points.get(b));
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
        if (front === -Infinity) continue;
      }
      const vertical = Math.abs(p[0] - q[0]) < Math.abs(p[1] - q[1]);
      const cross = vertical ? 0 : 1;
      const mid = (p[cross] + q[cross]) / 2;
      const group = items.filter((t) => t.owner === owner);
      if (!group.length) continue;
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
      c.strokeStyle = owner === selected ? '#ffe196' :
        colorFor(profileOf(group[0]), group[0].styleIndex ?? owner, group[0].kind, group[0].count, group[0].pattern);
      c.lineWidth = 2.6;
      c.stroke();
      c.setLineDash([]);
    }
  if (!moving && style.markers && !mini) {
    // Only the selected cubies get leader lines. Mark the common source
    // once, then carry its letter on each copy without hiding the sticker.
    const originOpacity = 1 - smooth((fraction - 0.35) / 0.12);
    if (fraction > 0.25 && originOpacity > 0)
      for (const t of sorted) {
        if (t.owner !== selected || !t.parent || !t.move) continue;
        c.globalAlpha = originOpacity * 0.65 * smooth(t.move / 0.14) * (1 - smooth((t.move - 0.42) / 0.52));
        const [x, y] = screen(t.parent);
        c.beginPath();
        c.moveTo(x, y);
        c.lineTo(t.screen[0], t.screen[1]);
        c.lineWidth = 2.8;
        c.strokeStyle = '#08111c';
        c.stroke();
        c.lineWidth = 1.15;
        c.strokeStyle = '#f1fff7';
        c.stroke();
      }
    const landed = dock(fraction);
    const room = focus === 'solo' ? 1 : smooth((scale - 21) / 15);
    const letters = mix(room, 1, landed);
    function mark(t, [x, y], opacity, badge = 1) {
      const rad = Math.max(5, Math.min(fraction > 0.5 ? 8 : 11, scale * 0.23));
      if (badge > 0) {
        c.globalAlpha = opacity * badge;
        c.fillStyle = '#0b1929';
        c.beginPath();
        c.arc(x, y, rad, 0, Math.PI * 2);
        c.fill();
        c.strokeStyle = '#f1fff7';
        c.lineWidth = 1;
        c.stroke();
      }
      c.globalAlpha = opacity;
      const size = mix(Math.max(7, Math.min(11, scale * 0.19)), rad * 1.34, badge);
      c.font = 'bold ' + Math.round(size) + 'px system-ui';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      if (badge < 1) {
        c.strokeStyle = '#0b1929';
        c.lineWidth = 2.4 * (1 - badge);
        c.strokeText('ABCD'[t.unit], x, y + 0.5);
      }
      c.fillStyle = 'white';
      c.fillText('ABCD'[t.unit], x, y + 0.5);
    }
    for (const t of sorted) {
      if (t.owner !== selected) continue;
      if (!t.parent) mark(t, t.screen, t.alpha ?? 1);
      else {
        if (t.first && originOpacity) mark(t, screen(t.parent), originOpacity);
        const opacity = t.alpha * letters * smooth((t.move - 0.4) / 0.5);
        if (opacity) mark(t, t.screen, opacity, landed);
      }
    }
  }
  c.globalAlpha = 1;
  if (game) paintGameMarks(c, sorted, game, moving);
  if (highlight) {
    // Use the full lattice step, independent of bevels, sticker shrink,
    // isolation and opacity. The shared faces then meet exactly.
    const boxes = highlight.items.filter((t) => !t.ghost).map((t) => {
      const point = t.cellVertex
        ? (delta) => screen(t.cellVertex(delta))
        : pointFor(t, t.basis ? t.basis.map((v) => project(v, cam)) : cam);
      const half = t.vertex ? 0.5 : spacing / 2;
      return Array.from({ length: 8 }, (_, i) =>
        point([i & 1 ? half : -half, i & 2 ? half : -half, i & 4 ? half : -half]),
      );
    });
    cellOutline(c, boxes, highlight.color, w, h);
  }
  if (guide) drawRings(c, screen, guide, choice, w, h);
  return game ? gridHits.concat(hits) : hits;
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
