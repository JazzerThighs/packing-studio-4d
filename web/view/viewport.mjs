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
  add3,
  sub3,
  mul3,
  basis,
  smooth,
} from './geometry.mjs';
import { paint, paintFrame, present, hitAt } from './paint.mjs';
import { fragmentPulse } from './game-grid.mjs';
import { pointingCell, turnSurfaces, pickTurn, turnFrame } from './turn-guides.mjs';
import { dragTurn, dragMotion } from './turn-drag.mjs';
import { cellPreview } from './cell-preview.mjs';
import { CellLabels } from './cell-labels.mjs';
import { dock, joinStickers, physicalSkin, trayOpacity } from './unfold.mjs';
import { shapes } from '../core/criteria.mjs';
import { motifNames } from './gameboy.mjs';
import { colorFor, pieceStyle } from '../ui/startup-defaults.mjs';
import { darkText } from '../ui/oklab.mjs';

// Capture the cell and contact point on press. Moving across another face
// while dragging must not change the grip or compete with an orbit or pinch.
export function pointerControls(canvas, { pickAt, onTap, onDrag, onScrub, onEnd, onZoom, onGrab, onHover }) {
  const pointers = new Map();
  const dist = () => {
    const [p, q] = [...pointers.values()];
    return Math.hypot(p.x - q.x, p.y - q.y);
  };
  function pick(ev, press = false) {
    const rect = canvas.getBoundingClientRect();
    const x = ev.clientX - rect.left,
      y = ev.clientY - rect.top;
    return { ...pickAt(x, y, rect, press), rect, x, y };
  }
  function resized(p) {
    const rect = canvas.getBoundingClientRect();
    return ['left', 'top', 'width', 'height'].some((k) => Math.abs(rect[k] - p.rect[k]) >= 0.5);
  }
  function escape(ev) {
    if (ev.key !== 'Escape') return;
    ev.preventDefault();
    cancel();
  }
  function finish(p, cancelled) {
    if (!p.grab) return;
    window.removeEventListener('blur', cancel);
    window.removeEventListener('keydown', escape, true);
    const grab = p.grab;
    p.grab = null;
    onEnd(grab, cancelled, p.moved);
  }
  function cancel() {
    for (const [id, p] of pointers) {
      pointers.delete(id);
      if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
      finish(p, true);
    }
  }
  function scrub(p, x, y) {
    const dx = x - p.x0, dy = y - p.y0;
    p.moved ||= Math.hypot(dx, dy) >= (p.grab?.frame.style.deadZone ?? 7);
    if (p.grab && p.moved) onScrub(p.grab, dx, dy);
  }
  canvas.oncontextmenu = (ev) => ev.preventDefault();
  canvas.onpointerdown = (ev) => {
    try { canvas.setPointerCapture(ev.pointerId); } catch { return; }
    const { hit, target, rect } = pick(ev, true);
    const grab = target && !pointers.size ? onGrab?.(target, ev.button, ev.pointerType) : null;
    if (grab) {
      window.addEventListener('blur', cancel);
      window.addEventListener('keydown', escape, true);
    }
    pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY, x0: ev.clientX, y0: ev.clientY, hit, grab, rect });
    if (pointers.size > 1) for (const p of pointers.values()) {
      p.pinch = true;
      finish(p, true);
    }
    onHover?.(null, grab ? target : null);
  };
  canvas.onpointermove = (ev) => {
    const p = pointers.get(ev.pointerId);
    if (!p) {
      if (!pointers.size && !ev.buttons && ev.pointerType !== 'touch') {
        const { hit, target, x, y } = pick(ev);
        onHover?.(hit, target, { x, y });
      }
      return;
    }
    const x = ev.clientX, y = ev.clientY;
    const was = pointers.size === 2 ? dist() : 0;
    if (!p.pinch) {
      scrub(p, x, y);
      if (!p.grab) onDrag(x - p.x, y - p.y);
    }
    p.x = x;
    p.y = y;
    if (was) onZoom?.(dist() / was);
  };
  canvas.onpointerup = (ev) => {
    const p = pointers.get(ev.pointerId);
    pointers.delete(ev.pointerId);
    if (!p || p.pinch || (!p.hit && !p.grab)) return;
    const cancelled = resized(p);
    if (!cancelled) scrub(p, ev.clientX, ev.clientY);
    finish(p, cancelled);
    onHover?.(null);
    if (p.hit && !cancelled && !p.moved) onTap(p.hit, ev);
  };
  canvas.onpointerleave = () => {
    if (!pointers.size) onHover?.(null);
  };
  canvas.onpointercancel = canvas.onlostpointercapture = (ev) => {
    const p = pointers.get(ev.pointerId);
    if (!p) return;
    pointers.delete(ev.pointerId);
    finish(p, true);
    onHover?.(null);
  };
  if (onZoom)
    canvas.onwheel = (ev) => {
      ev.preventDefault();
      if (pointers.size) cancel();
      onHover?.(null);
      onZoom(Math.exp(-ev.deltaY * 0.001));
    };
  return cancel;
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
    this.cancelPointers = [];
    for (const canvas of [this.main, this.tray]) {
      canvas.addEventListener('contextrestored', () => this.invalidate());
      const tray = canvas === this.tray;
      const space = (view) => (tray ? 'tray' : view.blend < 0.5 ? 'physical' : 'projection');
      const cellAt = (hit, view) => pointingCell(view.state, hit.t, space(view), this.grip ?? this.labels?.pin);
      let lastHits, surfaces;
      this.cancelPointers.push(pointerControls(canvas, {
        pickAt: (x, y, rect, press) => {
          if (this.retry || this.animation || this.grab || this.drag) return {};
          const hits = tray ? this.outer : this.hits;
          const view = read();
          if (!view.canTurn || view.tour || !hits.length) return { hit: hitAt(hits, x, y) };
          // Hover and drag share one continuous surface per visible
          // section. Only taps need the individual painted polygons.
          if (lastHits !== hits) {
            surfaces = turnSurfaces(view, space(view), hits, rect);
            lastHits = hits;
          }
          const target = pickTurn(view, surfaces, x, y, this.grip ?? this.labels?.pin);
          return { hit: press ? hitAt(hits, x, y) : null, target };
        },
        onTap: (hit, ev) => handlers.select(hit.t.owner, cells[cellAt(hit, read())], hit.t, ev),
        onDrag: (x, y) => { if (!this.grab) handlers.drag(x, y); },
        onZoom: (factor) => { if (!this.grab) handlers.zoom(factor); },
        onGrab: ({ cell, face, local, scale }, button, pointerType) => {
          const view = read();
          if (!view.canTurn || view.tour || this.animation) return null;
          const binding = pointerType === 'mouse' ? view.game?.settings.turnButton : null;
          if (button === 0 ? binding === 'right' : button !== 2 || !['both', 'right'].includes(binding)) return null;
          if (this.grip != null && this.grip !== cell) return null;
          const frame = turnFrame(view, cell, space(view), face);
          const grab = {
            frame, local, scale,
            controls: view.controls, pose: this.pose, blend: view.blend,
          };
          this.grab = grab;
          return grab;
        },
        onHover: (hit, target, pointer) => {
          const view = read();
          if (handlers.hover && !view.canTurn) return handlers.hover(hit?.t, pointer && { ...pointer, tray });
          if (this.animation || this.drag || view.tour || this.main.hidden) return;
          const cell = target?.cell ?? (hit ? cellAt(hit, view) : null);
          const face = target?.face ?? null;
          if (this.hover === cell && this.hoverFace === face) return;
          this.hover = cell;
          this.hoverFace = face;
          this.invalidate();
        },
        onScrub: (grab, dx, dy) => {
          if (this.grab !== grab) return;
          const choice = dragTurn(grab, dx, dy);
          if (!choice) return;
          this.follow(choice);
          // A preparatory fin flip affects both split fields. Stack never twists.
          if (choice.setup) {
            grab.peer ??= handlers.companion?.();
            grab.peer?.follow(choice);
          }
        },
        onEnd: (grab, cancelled, moved) => this.release(grab, cancelled, moved),
      }));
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
  selectCube(cell) {
    const view = this.read(), { animate, turnMs } = view.controls;
    const duration = animate && !matchMedia('(prefers-reduced-motion: reduce)').matches ? turnMs : 0;
    this.cubeGrip = cell;
    this.cubePreview = cellPreview(view, this.pose, cell, duration);
    this.invalidate();
  }
  followCube(pose, ready) {
    if (this.cubePreview?.follow(pose, ready)) this.invalidate();
  }
  releaseCube(animate = true) {
    const preview = this.cubePreview;
    this.cubePreview = this.cubeGrip = null;
    // A slice, cancellation or rejected command leaves the source intact.
    // An accepted twist already consumed the preview in refresh().
    if (animate && preview && preview.source === this.pose && preview.blend === this.read().blend) {
      const motion = preview.finish();
      if (motion) this.enqueue(this.pose, motion, preview.blend, preview.duration, []);
    }
    this.invalidate();
  }
  follow(choice) {
    // The split Stack may still be finishing the previous, longer snap.
    if (this.animation) this.stop();
    const last = this.drag?.choice;
    if (!last || last.action !== choice.action || last.direction !== choice.direction) {
      const motion = dragMotion(this.read(), this.pose, choice, !!this.grab);
      if (!motion) return;
      this.drag = { motion, source: this.pose };
    }
    this.drag.choice = choice;
    this.invalidate();
  }
  release(grab, cancelled, moved) {
    if (this.grab !== grab) return;
    this.grab = null;
    this.hover = this.hoverFace = null;
    const view = this.read();
    const group = grab.peer ? [this, grab.peer] : [this];
    const choice = this.drag?.choice;
    if (!cancelled && moved && !this.retry && grab.pose === this.pose &&
        grab.blend === view.blend && view.canTurn && !view.tour && !this.animation) {
      // The normal command pipeline owns history, locks and scoring. Its
      // synchronous refresh takes over the motion at the released angle.
      if (!choice) this.handlers.turn(null);
      else if (choice.ready) {
        for (const v of group) if (v.drag) v.drag.accepted = true;
        this.handlers.turn(choice);
      }
    }
    // A short drag, cancelled pointer or rejected command still owns its
    // preview. Wind it back without ever entering the command pipeline.
    for (const v of group) {
      const drag = v.drag;
      if (!drag) {
        if (!v.animation) v.invalidate();
        continue;
      }
      v.drag = null;
      const { animate, turnMs } = view.controls;
      if (drag.choice.u && animate && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
        v.enqueue(v.pose, drag.motion, view.blend, turnMs, [], drag.choice.u, 0);
      } else v.draw();
    }
  }
  enqueue(source, motion, blend, duration, stages, start = 0, end = 1) {
    // Unrestricted folded turns have three individually eased strokes.
    const moveMs = duration * (motion?.span ?? (motion?.folded ? 3 : 1)) * Math.abs(end - start);
    return new Promise((done) => {
      this.turns.push({ source, target: this.pose, motion, blend, duration, moveMs, start, end,
        elapsed: 0, done, stages: stages.slice() });
      this.root.setAttribute('aria-busy', 'true');
      this.invalidate();
    });
  }
  // Pointer, layout and camera updates share a single animation frame. While
  // turning, only that frame can advance or repaint the visible puzzle.
  invalidate(earliest = 0) {
    // Idle frames share the turn scheduler. Any input or resize can
    // promote an already queued pulse to the very next display frame.
    if (!earliest) this.earliest = 0;
    if (this.pending != null || this.root.hidden || this.main.hidden) return;
    this.earliest = earliest;
    this.pending = requestAnimationFrame((now) => {
      this.pending = null;
      if (now < this.earliest) return this.invalidate(this.earliest);
      this.draw(now, this.earliest > 0);
    });
  }
  stop() {
    if (this.grab?.peer) {
      this.grab.peer.drag = null;
      this.grab.peer.invalidate();
    }
    this.drag = this.grab = null;
    this.cubePreview = null;
    this.pulseBase = null;
    for (const cancel of this.cancelPointers) cancel();
    if (this.pending != null) cancelAnimationFrame(this.pending);
    this.pending = null;
    for (const turn of this.turns) turn.done();
    this.turns.length = 0;
    this.root.removeAttribute('aria-busy');
    this.hover = this.hoverFace = null;
  }
  removeLabels() {
    this.labels?.layer.remove();
    this.labels = null;
  }
  refresh(old, action, duration, stages = []) {
    const { state, blend, view, shapeRule, game, scene, motion: sceneMotion } = this.read();
    // State changes replace the board position. Reuse its unpainted geometry
    // for camera/selection changes and as the source of the next turn.
    const previous = this.rule === shapeRule ? this.pose : null;
    const from = old && old === this.state ? previous : null;
    this.pose = scene ?? game?.scene ?? (previous && state === this.state ? previous : model(state, shapeRule));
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
      const drag = this.drag?.accepted && this.drag.source === source ? this.drag : null;
      const preview = this.cubePreview;
      const cube = preview?.source === source && preview.blend === blend && preview.accepted;
      this.cubePreview = null;
      const makeMotion = sceneMotion ?? game?.motion;
      let motion;
      if (cube) motion = preview.finish(cube.endpoint, cube.command);
      else if (drag) motion = drag.motion;
      else if (makeMotion) motion = action != null && makeMotion(old, source, action, blend);
      else if (blend) motion = action?.layers ? action : inferMotion(source, this.pose);
      else motion = physicalMotion(old, source, this.pose, action);
      if (motion || stages.length) {
        if (!from || this.retry || this.turns[0]?.blend !== blend) this.stop();
        // The undo log and inspector reflect accepted input immediately.
        // A second keypress must not replace the turn currently on screen.
        return this.enqueue(source, motion, blend, duration, stages, drag?.choice.u);
      }
    }
    this.stop();
    this.draw();
  }
  draw(now, idle = false) {
    if (!this.pose || this.main.hidden || this.root.hidden) return;
    if (!this.root.offsetWidth || !this.root.offsetHeight) {
      this.stop();
      this.removeLabels();
      return;
    }
    const view = this.read();
    if (this.animation && this.turns[0].blend !== view.blend) this.stop();
    const turn = this.turns[0];
    const pulsing = view.game?.pulsing && !this.grab && !this.drag && !this.cubePreview;
    // Reuse only consecutive idle frames. Input, camera changes, resizes
    // and new commands all draw immediately and discard the old backdrop.
    if (idle && pulsing && !turn && view.game.settings.xray && (view.blend === 0 || view.blend === 1))
      this.pulseBase ??= { main: {}, tray: {} };
    else this.pulseBase = null;
    if (turn && now == null) return;
    if (this.pending != null) cancelAnimationFrame(this.pending);
    this.pending = null;
    try {
      if (this.drag?.choice.u) {
        const { source, motion, choice } = this.drag;
        if (!this.render(view, source, motion, choice.u)) return;
      } else if (turn?.motion && turn.elapsed < turn.moveMs) {
        // Start the clock on the first drawable frame. Catch up on bursts
        // of input, but always show motion even after a slow mesh build.
        const dt = now - (turn.last ?? now);
        turn.last = now;
        const elapsed = turn.elapsed + Math.min(turn.moveMs / 2, dt * Math.min(4, this.turns.length));
        const t = elapsed / turn.moveMs;
        const u = turn.start + (turn.end - turn.start) * (turn.motion.folded || turn.motion.sample ? t : smooth(t));
        if (!this.render(view, turn.source, turn.motion, u)) return;
        turn.elapsed = elapsed;
      } else if (turn?.stages.length) {
        // Keep clear, fall and release cues in the same interruptible queue
        // as the turn. Undo and view changes drop all unpublished phases.
        const phase = turn.stages[0];
        turn.phasePose ??= view.game.makeScene(phase.state);
        const dt = now - (turn.phaseStart ??= now);
        const progress = Math.min(1, dt * Math.min(4, this.turns.length) / turn.duration);
        const game = { ...view.game, phase, progress, canTurn: false };
        if (!this.render({ ...view, game, canTurn: false }, turn.phasePose)) return;
        if (progress >= 1) {
          turn.stages.shift();
          turn.phaseStart = turn.phasePose = null;
        }
      } else if (!turn && this.cubePreview) {
        const { motion, u, animating } = this.cubePreview.live(now ?? performance.now());
        if (!this.render(view, this.pose, motion, u)) return;
        if (animating) this.invalidate();
      } else {
        // Hold the completed moving mesh at t=1 until the settled mesh,
        // tray and picking data have all been prepared on the next frame.
        const pulse = pulsing && !turn ? fragmentPulse(now ?? performance.now()) : 1;
        if (!this.render(view, turn?.target ?? this.pose, null, 0, pulse)) return;
        if (turn) {
          this.turns.shift();
          turn.done();
          if (!this.animation) this.root.removeAttribute('aria-busy');
        }
      }
      if (this.animation || (turn && this.cubePreview)) this.invalidate();
      else if (pulsing) this.invalidate((now ?? performance.now()) + 32);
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
  render(view, pose, motion = null, u = 0, pulse = 1) {
    if (motion?.sample) ({ motion, u } = motion.sample(u));
    const { cam, style, blend, selected, quality, tour } = view;
    const options = {
      style,
      selected,
      tour,
      game: view.game,
      pulse,
      backdrop: this.pulseBase?.main,
      frame: view.frame,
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
      if (this.pulseBase) {
        const scene = this.pulseBase.projection ??= stickerScene(pose, blend, cam, style);
        items = scene.items.map((t) => ({ ...t }));
        tray = scene.tray.map((t) => ({ ...t }));
      } else ({ items, tray, incoming } = stickerScene(pose, blend, cam, style, motion, u));
      options.anchor = motion ? this.projectionAnchor : null;
    } else {
      // Painting attaches mesh, depth and picking information to each
      // item. Never mutate the cached pose or the last published hits.
      items = motion ? motion(u) : pose.items.map((t) => ({ ...t }));
      if (motion?.folded && items.some((item) => item.basis)) {
        options.foldedTurn = motion.folded;
        options.turnProgress = u;
      }
      if (tour?.spinning && motion) options.anchor = pose.items;
    }
    const active = this.grab?.frame.cell ?? this.grip ?? this.cubeGrip ?? this.labels?.hover ?? this.hover ?? this.labels?.pin;
    const face = this.grab ? this.grab.frame.face : this.cubeGrip == null && active === this.hover ? this.hoverFace : null;
    const groupCells = (list) => cellGroups(view.game ? list.filter((item) => item.layer === 'grid') : list);
    // The idle pulse never changes a cell's footprint or label anchor.
    const placeLabels = this.labels && !this.pulseBase?.main.image;
    const groups = (placeLabels || active != null) && groupCells(items);
    const outline = active != null && style.hoverOutline;
    const live = this.cubePreview && !this.animation;
    const rings =
      active != null && style.hoverRings && view.canTurn && !tour && (!motion || this.grab || live) &&
      (blend === 0 || blend === 1);
    if (outline) options.highlight = { items: groups[active], color: style.cells[active] };
    if (rings && groups[active].length) {
      const guide = turnFrame(view, active, blend ? 'projection' : 'physical', face);
      options.guide = guide;
      // Follow the assembled cell's 1C with the painted ring. The pointer
      // still measures its angle in the frame captured at press time.
      if (options.foldedTurn) {
        const center = groups[active].find((t) => e.count[t.j] === 1);
        const offset = mul3(sub3(center.pos, guide.pivot), smooth(3 * u));
        options.guide = { ...guide, point: (p) => guide.point(add3(p, offset)) };
      }
    }
    options.choice = live && options.guide ? this.cubePreview.guide(options.guide.rings) : this.drag?.choice;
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
        backdrop: this.pulseBase?.tray,
        rect: trayRect,
        fraction: 0,
        tray: true,
        highlight: outline && cells[active] === 'Outer' ? { items: tray, color: style.cells[active] } : null,
        guide: rings && cells[active] === 'Outer' ? turnFrame(view, active, 'tray', face) : null,
      };
      outerHits = paintFrame(this.trayBuffer, cam.hyper, tray, [], trayOptions);
      if (incoming && u > 0) {
        if (trayOptions.highlight) trayOptions.highlight.items = incoming;
        const nextHits = blendSkin(this.trayBuffer, u, cam.hyper, incoming, [], trayOptions);
        if (u > 0.5) outerHits = nextHits;
      }
    }
    if (placeLabels) {
      const badge = this.cubeGrip != null ? this.root.querySelector('#cubeSelection') : null;
      this.labels.position(this.main, groups, outer.hidden ? null : outer, style.cells, active, badge);
    }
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
          const color = colorFor(style, i, kinds[i], undefined, patterns[i]);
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
