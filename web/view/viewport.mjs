import { puzzle as e } from '../core/geometry.mjs';
import { cells } from '../core/moves.mjs';
import {
  model,
  cellGroups,
  piecePreview,
  camera,
  stickerScene,
  inferMotion,
  physicalMotion,
  basis,
  smooth,
} from './geometry.mjs';
import { paint, paintFrame, present, hitAt } from './paint.mjs';
import { pointingCell, turnFrame, grabPoint, dragChoice } from './turn-guides.mjs';
import { CellLabels } from './cell-labels.mjs';
import { dock, joinStickers, physicalSkin, trayOpacity } from './unfold.mjs';
import { shapes } from '../core/criteria.mjs';
import { motifNames } from './gameboy.mjs';
import { colorFor, pieceStyle } from '../ui/startup-defaults.mjs';
import { darkText } from '../ui/oklab.mjs';

// Capture the cell and contact point on press. Moving across another face
// while dragging must not change the grip or compete with an orbit or pinch.
export function pointerControls(canvas, { getHits, onTap, onDrag, onTurn, onZoom, onGrab, onHover }) {
  const pointers = new Map();
  const dist = () => {
    const [p, q] = [...pointers.values()];
    return Math.hypot(p.x - q.x, p.y - q.y);
  };
  function pick(ev) {
    const rect = canvas.getBoundingClientRect();
    const x = ev.clientX - rect.left,
      y = ev.clientY - rect.top;
    return { hit: hitAt(getHits(), x, y), x, y };
  }
  canvas.oncontextmenu = (ev) => ev.preventDefault();
  canvas.onpointerdown = (ev) => {
    canvas.setPointerCapture(ev.pointerId);
    const { hit, x, y } = pick(ev);
    const grab = hit && !pointers.size ? onGrab?.(hit, x, y, ev.button, ev.pointerType) : null;
    pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY, x0: ev.clientX, y0: ev.clientY, hit, grab });
    if (pointers.size > 1) for (const p of pointers.values()) p.pinch = true;
    onHover?.(grab ? hit : null, grab);
  };
  canvas.onpointermove = (ev) => {
    const p = pointers.get(ev.pointerId);
    if (!p) {
      if (!pointers.size && !ev.buttons && ev.pointerType !== 'touch') onHover?.(pick(ev).hit);
      return;
    }
    const x = ev.clientX,
      y = ev.clientY,
      dx = x - p.x,
      dy = y - p.y;
    const was = pointers.size === 2 ? dist() : 0;
    p.x = x;
    p.y = y;
    if (was) onZoom?.(dist() / was);
    else if (!p.pinch && !p.grab) onDrag(dx, dy);
    else if (!p.pinch) onHover?.(p.hit, p.grab, dragChoice(p.grab.frame, p.grab.local, x - p.x0, y - p.y0));
  };
  canvas.onpointerup = (ev) => {
    const p = pointers.get(ev.pointerId);
    pointers.delete(ev.pointerId);
    if (!p || p.pinch || !p.hit) return;
    const dx = ev.clientX - p.x0,
      dy = ev.clientY - p.y0;
    onHover?.(null);
    if (Math.hypot(dx, dy) < (p.grab?.frame.style?.deadZone ?? 7)) onTap(p.hit);
    else if (p.grab) onTurn(p.grab, dragChoice(p.grab.frame, p.grab.local, dx, dy));
  };
  canvas.onpointerleave = () => {
    if (!pointers.size) onHover?.(null);
  };
  canvas.onpointercancel = canvas.onlostpointercapture = (ev) => {
    if (pointers.delete(ev.pointerId)) onHover?.(null);
  };
  if (onZoom)
    canvas.onwheel = (ev) => {
      ev.preventDefault();
      onHover?.(null);
      onZoom(Math.exp(-ev.deltaY * 0.001));
    };
}

// At the two resting poses a single surface may cover several stickers.
// Dissolve the seams only while the lattice is still. Blend premultiplied
// colors so a transparent piece never gets darker from two coats of paint.
let skin;
function blendSkin(canvas, amount, cam, items, links, options) {
  skin ??= document.createElement('canvas');
  const hits = paintFrame(skin, cam, items, links, options);
  const c = canvas.getContext('2d');
  c.save();
  c.resetTransform();
  c.globalAlpha = amount;
  c.globalCompositeOperation = 'destination-out';
  c.fillStyle = '#000';
  c.fillRect(0, 0, canvas.width, canvas.height);
  c.globalCompositeOperation = 'lighter';
  c.drawImage(skin, 0, 0);
  c.restore();
  return hits;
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
    this.turns = [];
    this.buffer = document.createElement('canvas');
    this.trayBuffer = document.createElement('canvas');
    for (const canvas of [this.main, this.tray]) {
      canvas.addEventListener('contextrestored', () => this.invalidate());
      const tray = canvas === this.tray;
      const space = (view) => (tray ? 'tray' : view.blend < 0.5 ? 'physical' : 'projection');
      const cellAt = (hit, view) => pointingCell(view.state, hit.t, space(view), this.grip ?? this.labels?.pin);
      pointerControls(canvas, {
        getHits: () => (this.retry || this.animation ? [] : tray ? this.outer : this.hits),
        onTap: (hit) => handlers.select(hit.t.owner, cells[cellAt(hit, read())], hit.t),
        onDrag: (x, y) => handlers.drag(x, y),
        onZoom: handlers.zoom,
        onGrab: (hit, x, y, button, pointerType) => {
          const view = read();
          if (!view.canTurn || view.tour || this.animation) return null;
          const binding = pointerType === 'mouse' ? view.game?.settings.turnButton : null;
          if (button === 0 ? binding === 'right' : button !== 2 || !['both', 'right'].includes(binding)) return null;
          const cell = cellAt(hit, view);
          if (this.grip != null && this.grip !== cell) return null;
          const frame = turnFrame(view, cell, space(view));
          return { frame, local: grabPoint(frame, hit, x, y), pose: this.pose, blend: view.blend };
        },
        onHover: (hit, grab, choice) => {
          const view = read();
          if (
            this.animation ||
            view.tour ||
            this.main.hidden ||
            (grab && (grab.pose !== this.pose || grab.blend !== view.blend))
          )
            return;
          const cell = grab?.frame.cell ?? (hit ? cellAt(hit, view) : null);
          this.dragCell = grab?.frame.cell;
          if (
            this.hover === cell &&
            this.choice?.action === choice?.action &&
            this.choice?.direction === choice?.direction
          )
            return;
          this.hover = cell;
          this.choice = choice;
          this.invalidate();
        },
        onTurn: (grab, choice) => {
          const view = read();
          if (
            grab.pose === this.pose &&
            grab.blend === view.blend &&
            view.canTurn &&
            !view.tour &&
            !this.animation
          )
            handlers.turn(choice);
        },
      });
    }
    this.observer = new ResizeObserver((entries) => {
      for (const { target, contentRect } of entries)
        if (target !== root && contentRect.width && contentRect.height) this.observer.unobserve(target);
      if (!root.hidden && this.pose && this.read().view === 'gallery') this.drawLayers();
      else this.invalidate();
    });
    this.observer.observe(root);
  }
  get animation() {
    return this.turns.length > 0;
  }
  // Pointer, layout and camera updates share a single animation frame. While
  // turning, only that frame can advance or repaint the visible puzzle.
  invalidate() {
    if (this.pending != null || this.root.hidden || this.main.hidden) return;
    this.pending = requestAnimationFrame((now) => {
      this.pending = null;
      this.draw(now);
    });
  }
  stop() {
    if (this.pending != null) cancelAnimationFrame(this.pending);
    this.pending = null;
    for (const turn of this.turns) turn.done();
    this.turns.length = 0;
    this.root.removeAttribute('aria-busy');
    this.hover = null;
    this.dragCell = null;
    this.choice = null;
  }
  removeLabels() {
    this.labels?.layer.remove();
    this.labels = null;
  }
  refresh(old, action, duration) {
    const { state, blend, view, shapeRule, game } = this.read();
    // State changes replace the board position. Reuse its unpainted geometry
    // for camera/selection changes and as the source of the next turn.
    const previous = this.rule === shapeRule ? this.pose : null;
    const from = old && old === this.state ? previous : null;
    this.pose = game ? game.scene : previous && state === this.state ? previous : model(state, shapeRule);
    this.state = state;
    this.rule = shapeRule;
    this.main.hidden = view !== 'model';
    this.layers.hidden = view === 'model';
    if (view !== 'model') {
      this.stop();
      this.retry?.remove();
      this.retry = null;
      this.removeLabels();
      this.tray.parentElement.hidden = true;
      this.drawLayers();
      return;
    }
    if (old && duration && (blend === 0 || blend === 1) && this.root.offsetWidth) {
      const source = from || (game ? game.makeScene(old) : model(old, shapeRule));
      const motion = game ? game.motion(old, source, action, blend) : blend
        ? action?.layers
          ? action
          : inferMotion(source, this.pose)
        : physicalMotion(old, source, this.pose, action);
      if (motion) {
        if (!from || this.retry || this.turns[0]?.blend !== blend) this.stop();
        // The undo log and inspector reflect accepted input immediately.
        // A second keypress must not replace the turn currently on screen.
        return new Promise((done) => {
          this.turns.push({ source, target: this.pose, motion, blend, duration, elapsed: 0, done });
          this.root.setAttribute('aria-busy', 'true');
          this.invalidate();
        });
      }
    }
    this.stop();
    this.draw();
  }
  draw(now) {
    if (!this.pose || this.main.hidden || this.root.hidden) return;
    if (!this.root.offsetWidth || !this.root.offsetHeight) {
      this.stop();
      this.removeLabels();
      return;
    }
    const view = this.read();
    if (this.animation && this.turns[0].blend !== view.blend) this.stop();
    const turn = this.turns[0];
    if (turn && now == null) return;
    if (this.pending != null) cancelAnimationFrame(this.pending);
    this.pending = null;
    try {
      if (turn && turn.elapsed < turn.duration) {
        // Start the clock on the first drawable frame. Catch up on bursts
        // of input, but always show motion even after a slow mesh build.
        const dt = now - (turn.last ?? now);
        turn.last = now;
        const elapsed = turn.elapsed + Math.min(turn.duration / 2, dt * Math.min(4, this.turns.length));
        if (!this.render(view, turn.source, turn.motion, smooth(elapsed / turn.duration))) return;
        turn.elapsed = elapsed;
      } else {
        // Hold the completed moving mesh at t=1 until the settled mesh,
        // tray and picking data have all been prepared on the next frame.
        if (!this.render(view, turn?.target ?? this.pose)) return;
        if (turn) {
          this.turns.shift();
          turn.done();
          if (!this.animation) this.root.removeAttribute('aria-busy');
        }
      }
      if (this.animation) this.invalidate();
      this.retry?.remove();
      this.retry = null;
    } catch (error) {
      // Leave playback waiting for this frame. A retry can resume the same
      // turn, while reset, pause or navigation still cancels it via stop().
      if (!this.retry) {
        console.error('Puzzle render failed', error);
        const button = document.createElement('button');
        button.className = 'retryFrame';
        button.textContent = 'Retry drawing puzzle';
        button.onclick = () => this.invalidate();
        this.root.append(button);
        this.retry = button;
      }
    }
  }
  measure(canvas) {
    const rect = canvas.getBoundingClientRect();
    if (rect.width && rect.height) return rect;
    // A layout change can briefly leave one canvas without a size. Wait
    // for that canvas and retain both images, the hits and the turn cursor.
    this.observer.observe(canvas);
    return null;
  }
  render(view, pose, motion = null, u = 0) {
    const { cam, style, blend, selected, quality, tour } = view;
    const options = {
      style,
      selected,
      tour,
      game: view.game,
      quality,
      zoom: cam.zoom,
      preview: motion ? null : this.preview,
      moving: !!motion,
      fraction: blend,
    };
    const outer = this.tray.parentElement;
    const trayAlpha = trayOpacity(blend);
    outer.hidden = !style.tray || !trayAlpha;
    outer.style.opacity = String(trayAlpha);
    outer.style.pointerEvents = trayAlpha < 0.5 ? 'none' : '';
    this.root.style.setProperty('--tray-reveal', String(trayAlpha));
    if (style.cellLabels) {
      this.labels ??= new CellLabels(this.root, () => {
        if (!this.animation) this.draw();
      });
    } else this.removeLabels();
    options.rect = this.measure(this.main);
    const trayRect = outer.hidden ? null : this.measure(this.tray);
    if (!options.rect || (!outer.hidden && !trayRect)) return false;
    let items, tray, incoming;
    if (blend > 0) {
      ({ items, tray, incoming } = stickerScene(pose, blend, cam, style, motion, u));
      options.anchor = motion ? this.projectionAnchor : null;
    } else {
      // Painting attaches mesh, depth and picking information to each
      // item. Never mutate the cached pose or the last published hits.
      items = motion ? motion(u) : pose.items.map((t) => ({ ...t }));
      if (tour?.spinning && motion) options.anchor = pose.items;
    }
    const active = this.dragCell ?? this.grip ?? this.labels?.hover ?? this.hover ?? this.labels?.pin;
    const groupCells = (list) => cellGroups(view.game ? list.filter((item) => item.layer === 'grid') : list);
    const groups = (this.labels || active != null) && groupCells(items);
    const outline = active != null && style.hoverOutline;
    const rings =
      active != null && style.hoverRings && view.canTurn && !tour && !motion && (blend === 0 || blend === 1);
    if (outline) options.highlight = { items: groups[active], color: style.cells[active] };
    if (rings && groups[active].length)
      options.guide = turnFrame(view, active, blend ? 'projection' : 'physical');
    options.choice = this.choice;
    let hits = paintFrame(this.buffer, blend > 0 ? basis : cam.physical, items, pose.links, options);
    if (blend > 0 && physicalSkin(blend) > 0) {
      const amount = physicalSkin(blend);
      const folded = pose.items.map((t) => ({ ...t }));
      const highlight = !outline ? null : { items: groupCells(folded)[active], color: style.cells[active] };
      const foldedHits = blendSkin(this.buffer, amount, cam.physical, folded, pose.links, {
        ...options,
        fraction: 0,
        highlight,
      });
      if (amount > 0.5) hits = foldedHits;
    } else if (
      blend < 1 &&
      dock(blend) === 1 &&
      items.some((t) => {
        const profile = pieceStyle(style.profiles?.[t.layer] ?? style, t.kind);
        return (
          (profile.modelShape === 'angular' && profile.merge) ||
          (profile.modelShape === 'blocks' && style.size === 100 && profile.cubieScale === 100)
        );
      })
    ) {
      const amount = 1 - joinStickers(blend);
      const splitHits = blendSkin(
        this.buffer,
        amount,
        basis,
        items.map((t) => ({ ...t, settled: false })),
        pose.links,
        options,
      );
      if (amount > 0.5) hits = splitHits;
    }
    let outerHits = [];
    if (!outer.hidden) {
      const trayOptions = {
        ...options,
        rect: trayRect,
        fraction: 0,
        tray: true,
        highlight: outline && cells[active] === 'Outer' ? { items: tray, color: style.cells[active] } : null,
        guide: rings && cells[active] === 'Outer' ? turnFrame(view, active, 'tray') : null,
      };
      outerHits = paintFrame(this.trayBuffer, cam.hyper, tray, [], trayOptions);
      if (incoming && u > 0) {
        if (trayOptions.highlight) trayOptions.highlight.items = incoming;
        const nextHits = blendSkin(this.trayBuffer, u, cam.hyper, incoming, [], trayOptions);
        if (u > 0.5) outerHits = nextHits;
      }
    }
    this.labels?.position(this.main, groups, outer.hidden ? null : outer, style.cells, active);
    present(this.main, this.buffer);
    if (!outer.hidden) present(this.tray, this.trayBuffer);
    this.hits = hits;
    this.outer = outerHits;
    if (!motion && blend === 1) this.projectionAnchor = items.map(({ pos }) => ({ pos }));
    return true;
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
