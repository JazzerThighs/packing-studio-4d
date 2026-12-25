import { puzzle as e, physical } from '../core/geometry.mjs';
import { turns, cells, naturalCell } from '../core/moves.mjs';
import {
  model,
  cellGroups,
  piecePreview,
  camera,
  spin,
  stickerScene,
  stickerPoint,
  inferMotion,
  physicalMotion,
  project,
  perspective,
  sub3,
  basis,
  smooth,
} from './geometry.mjs';
import { paint, hitAt } from './paint.mjs';
import { CellLabels } from './cell-labels.mjs';
import { shapes } from '../core/criteria.mjs';
import { motifNames } from './gameboy.mjs';
import { colorFor, pieceStyle } from '../ui/startup-defaults.mjs';
import { darkText } from '../ui/oklab.mjs';

function swipe(hit, dx, dy, cam, style, state, cell, tray) {
  const { j, facet } = hit.t,
    p = e.pts[j],
    board = e.boards[state.board];
  let best = -Infinity,
    choice;
  const tryMove = (action, d, weight = 0) => {
    const dot = (d[0] * dx - d[1] * dy) / Math.max(0.001, Math.hypot(dx, dy) * Math.hypot(d[0], d[1])) + weight;
    if (dot > best) {
      best = dot;
      choice = action;
    }
  };
  if (facet !== undefined) {
    const center = stickerPoint(p, facet, style);
    const point = tray ? (v) => v.slice(0, 3) : (v) => perspective(v, style);
    for (const t of turns) {
      if (t.axis !== facet || t.side !== p[facet] || t.map[j] === j) continue;
      const end = point(spin(center, t.i, t.j, t.angle * 0.05));
      tryMove(t.id, project(sub3(end, point(center)), cam.hyper));
    }
  } else {
    for (const [action, map] of Object.entries(physical.maps)) {
      const name = action.split('-')[0];
      if (!cells.includes(name) || map[j] === j || !(action in physical.states[state.board])) continue;
      const d = project(sub3(board.xyz[map[j]], board.xyz[j]), cam.physical);
      tryMove(action, d, name === cell ? 2.5 : name === naturalCell(state, j) ? 1.1 : 0);
    }
  }
  return choice;
}

export function pointerControls(canvas, { getHits, onTap, onDrag, onTurn, onZoom, canTurn }) {
  const pointers = new Map();
  const dist = () => {
    const [p, q] = [...pointers.values()];
    return Math.hypot(p.x - q.x, p.y - q.y);
  };
  canvas.oncontextmenu = (ev) => ev.preventDefault();
  canvas.onpointerdown = (ev) => {
    canvas.setPointerCapture(ev.pointerId);
    const rect = canvas.getBoundingClientRect(),
      x = ev.clientX,
      y = ev.clientY;
    const hit = hitAt(getHits(), x - rect.left, y - rect.top);
    pointers.set(ev.pointerId, { x, y, x0: x, y0: y, hit, turn: hit && canTurn() && ev.button === 0 });
    if (pointers.size > 1) for (const p of pointers.values()) p.pinch = true;
  };
  canvas.onpointermove = (ev) => {
    const p = pointers.get(ev.pointerId);
    if (!p) return;
    const x = ev.clientX,
      y = ev.clientY,
      dx = x - p.x,
      dy = y - p.y,
      was = pointers.size === 2 ? dist() : 0;
    p.x = x;
    p.y = y;
    if (was) onZoom?.(dist() / was);
    else if (!p.turn && !p.pinch) onDrag(dx, dy);
  };
  canvas.onpointerup = (ev) => {
    const p = pointers.get(ev.pointerId);
    pointers.delete(ev.pointerId);
    if (!p || p.pinch || !p.hit) return;
    const dx = ev.clientX - p.x0,
      dy = ev.clientY - p.y0;
    if (Math.hypot(dx, dy) < 7) onTap(p.hit);
    else if (p.turn) onTurn(p.hit, dx, dy);
  };
  canvas.onpointercancel = canvas.onlostpointercapture = (ev) => pointers.delete(ev.pointerId);
  if (onZoom)
    canvas.onwheel = (ev) => {
      ev.preventDefault();
      onZoom(Math.exp(-ev.deltaY * 0.001));
    };
}

export class Viewport {
  constructor(root, read, handlers) {
    this.root = root;
    this.read = read;
    this.handlers = handlers;
    this.main = root.querySelector('.scene');
    this.tray = root.querySelector('.tray canvas');
    this.layers = root.querySelector('.layers');
    this.hits = [];
    this.outer = [];
    for (const canvas of [this.main, this.tray]) {
      const tray = canvas === this.tray;
      pointerControls(canvas, {
        getHits: () => (tray ? this.outer : this.hits),
        onTap: ({ t }) => handlers.select(t.owner, t.cell || naturalCell(read().state, t.j)),
        onDrag: (x, y) => handlers.drag(x, y),
        onZoom: handlers.zoom,
        canTurn: () => read().canTurn && !this.animation,
        onTurn: (hit, dx, dy) => {
          const { cam, style, state, cell } = read();
          handlers.turn(swipe(hit, dx, dy, cam, style, state, cell, tray));
        },
      });
    }
    this.observer = new ResizeObserver(() => {
      if (!root.hidden && this.pose && this.read().view === 'gallery') this.drawLayers();
      else this.draw();
    });
    this.observer.observe(root);
  }
  stop() {
    cancelAnimationFrame(this.animation);
    this.animation = 0;
  }
  removeLabels() {
    this.labels?.layer.remove();
    this.labels = null;
  }
  refresh(old, action, duration) {
    this.stop();
    const { state, blend, view, shapeRule } = this.read();
    this.pose = model(state, shapeRule);
    this.main.hidden = view !== 'model';
    this.layers.hidden = view === 'model';
    if (view !== 'model') {
      this.removeLabels();
      this.root.querySelector('.tray').hidden = true;
      this.drawLayers();
      return;
    }
    if (!old || !duration || (blend !== 0 && blend !== 1) || !this.root.offsetWidth) {
      this.draw();
      return;
    }
    const prev = model(old, shapeRule);
    const op = blend
      ? action?.layers
        ? action
        : inferMotion(prev, this.pose)
      : physicalMotion(old, prev, this.pose, action);
    if (!op) {
      this.draw();
      return;
    }
    const start = performance.now();
    const tick = (now) => {
      const t = (now - start) / duration;
      if (t >= 1) {
        this.animation = 0;
        this.draw();
        return;
      }
      this.draw(prev, op, smooth(t));
      this.animation = requestAnimationFrame(tick);
    };
    this.animation = requestAnimationFrame(tick);
  }
  draw(pose = this.pose, motion = null, u = 0) {
    if (!pose || this.main.hidden) return;
    if (!this.root.offsetWidth) {
      this.removeLabels();
      return;
    }
    const { cam, style, blend, selected, quality, tour } = this.read();
    const options = {
      style,
      selected,
      tour,
      quality,
      zoom: cam.zoom,
      preview: this.preview,
      moving: !!motion,
      fraction: blend,
    };
    const outer = this.tray.parentElement;
    outer.hidden = !style.tray || blend !== 1;
    if (style.cellLabels) {
      this.labels ??= new CellLabels(this.root, () => {
        if (!this.animation) this.draw();
      });
    } else this.removeLabels();
    let items, tray;
    if (blend > 0) {
      ({ items, tray } = stickerScene(pose, blend, cam, style, motion, u));
      options.anchor = motion ? this.projectionAnchor : null;
      if (!motion && blend === 1) this.projectionAnchor = items;
    } else {
      items = motion ? motion(u) : pose.items;
      if (tour?.spinning && motion) options.anchor = pose.items;
    }
    const active = this.grip ?? this.labels?.active;
    const groups = (this.labels || active != null) && cellGroups(items);
    if (active != null) options.highlight = { items: groups[active], color: style.cells[active] };
    this.hits = paint(this.main, blend > 0 ? basis : cam.physical, items, pose.links, options);
    if (!outer.hidden) {
      this.outer = paint(this.tray, cam.hyper, tray, [], {
        ...options,
        fraction: 0,
        tray: true,
        highlight: cells[active] === 'Outer' ? { items: tray, color: style.cells[active] } : null,
      });
    }
    this.labels?.position(this.main, groups, outer.hidden ? null : outer, style.cells, active);
  }
  drawLayers() {
    const { view, selected, style } = this.read(),
      fold = view === 'fold';
    const { T, board, kinds, patterns } = this.pose,
      owner = [];
    T.forEach((g, i) => g.forEach((j) => (owner[j] = i)));
    if (view === 'gallery') {
      const grid = this.layers;
      grid.replaceChildren();
      grid.className = 'layers gallery';
      const previews = [];
      T.forEach((_, i) => {
        const b = document.createElement('button'),
          mini = document.createElement('canvas'),
          name = document.createElement('span');
        b.setAttribute('aria-pressed', String(i === selected));
        b.onclick = () => this.handlers.select(i);
        name.textContent =
          String(i + 1).padStart(2, '0') +
          ' · ' +
          (pieceStyle(style, kinds[i]).modelShape === 'gameboy'
            ? motifNames[patterns[i]]
            : shapes[kinds[i]] || 'Loose');
        b.append(mini, name);
        grid.append(b);
        previews.push({ mini, form: piecePreview(this.pose, i), i });
      });
      // Measure after every row exists, so early thumbnails use their final size.
      for (const { mini, form, i } of previews)
        paint(mini, camera(), form.items, [], { style, selected: i, mini: true });
      return;
    }
    this.layers.className = 'layers';
    const xyz = new Map(board.xyz.map((p, i) => [String(p), i]));
    const grid = this.layers;
    grid.replaceChildren();
    grid.classList.toggle('fold', fold);
    for (let t = 0; t < (fold ? 8 : 9); t++) {
      const plane = document.createElement('div'),
        n = fold ? 5 : 3;
      plane.className = 'plane';
      plane.style.gridTemplateColumns = 'repeat(' + n + ',1fr)';
      const z = (t % 3) - 1,
        w = 1 - Math.floor(t / 3);
      const label = document.createElement('small');
      label.textContent = fold ? 'X = ' + t : 'Z ' + z + ' · W ' + w;
      plane.append(label);
      for (let y = n >> 1; y >= -(n >> 1); y--)
        for (let x = -(n >> 1); x <= n >> 1; x++) {
          const j = fold ? xyz.get(String([t, y, x])) : e.id([x, y, z, w]);
          if (j === undefined) {
            plane.append(document.createElement('span'));
            continue;
          }
          const i = owner[j],
            cell = document.createElement('button');
          cell.className = i === selected ? 'sel' : 'dim';
          const color = colorFor(style, i, kinds[i]);
          cell.style.setProperty('--c', color);
          cell.style.setProperty('--piece-opacity', String((kinds[i] ? style.intact : style.loose) / 100));
          cell.style.color = darkText(color) ? '#080c10' : '#fff';
          cell.title = 'XYZW (' + e.pts[j] + ') · ' + e.count[j] + 'C';
          cell.textContent = String(i + 1).padStart(2, '0');
          cell.onclick = () => this.handlers.select(i);
          plane.append(cell);
        }
      grid.append(plane);
    }
  }
}
