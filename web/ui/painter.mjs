import { $, label, icon, optionList } from './icons.mjs';
import { palettes, keyboardLayouts } from './startup-defaults.mjs';
import { keyboard } from './keyboard.mjs';
import { puzzle, physical } from '../core/geometry.mjs';
import { finSlide, layoutFor, supportsLayers } from '../core/keyboard.mjs';
import { blankDraft, classFilter, draftFormat, nextPaintId, paintSlot, painterMove, readDraft } from '../core/painter.mjs';
import { cameras, drag } from '../view/geometry.mjs';
import { painterScene, painterStyle, painterMotion } from '../view/painter-scene.mjs';
import { hitAt } from '../view/paint.mjs';
import { Viewport } from '../view/viewport.mjs';
import { paintLayers, paintingFiles, piecePalette } from './paint-tools.mjs';

const pressed = (button, on) => button.setAttribute('aria-pressed', String(on));
const validSelection = (i) => Number.isInteger(i) && i >= 0 && i < 20 ? i : 0;
const projectionValue = (value) => Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0;
const classCode = (e) => e.code && e.code !== 'Unidentified' ? e.code : e.key;

export function painterUI({ notify, explorerSource, openPainting, sources }) {
  const { record: saved, settings, error } = sources.load('paint');
  const filters = classFilter(), undo = [], redo = [];
  const host = $('painter'), map = $('paintMap');
  const classes = [...$('paintClasses').querySelectorAll('button')];
  const views = [...$('paintViews').children];
  const slider = $('paintBlend'), play = $('paintFold');
  const tools = [...$('paintTools').children], regrip = $('paintGrip');
  let draft = blankDraft(palettes.studio), selected = 0, tool = 'paint', gripHint = '';
  let blend = 0, layers = false, visible = false, foldFrame, goal;
  const settled = () => foldFrame == null && (blend === 0 || blend === 1);
  const animate = () => settings.animate && !matchMedia('(prefers-reduced-motion: reduce)').matches;
  const manipulating = () => tool === 'turn' || tool === 'orbit';
  const layout = () => layoutFor(settings.keyboard, { blend });
  const layerKeys = () => manipulating() && settled() && supportsLayers(layout(), settings.unrestrictedTurns);
  let scene, style, pointer, hovered, lastMask = 0;
  let storage = error || '';
  const read = () => ({ draft, selected, blend, storage });
  try {
    if (saved) {
      draft = readDraft(saved);
      selected = validSelection(saved.selected);
      blend = projectionValue(saved.projection);
      layers = saved.layers === true;
    }
  } catch {
    storage = 'Could not load the saved painting. It is protected. Save a file to keep your edits.';
    sources.protect('paint', storage);
  }
  let cam = cameras(settings);
  function save() {
    storage = sources.save('paint', { format: draftFormat, ...draft, selected, projection: blend, layers, settings })
      ? '' : sources.error('paint') || 'Browser save unavailable. Save the painting from File.';
  }

  const stage = $('paintStage');
  const root = $('viewport').content.firstElementChild.cloneNode(true);
  root.querySelector('.boardLabel').remove();
  host.append(root);
  let frame;
  function measure() {
    if (!visible) return;
    frame = { top: stage.offsetTop, height: stage.offsetHeight };
    root.style.setProperty('--paint-bottom', (host.clientHeight - frame.top - frame.height) + 'px');
    root.style.setProperty('--paint-height', frame.height + 'px');
    view.invalidate();
  }
  new ResizeObserver(measure).observe(stage);
  const view = new Viewport(root, () => ({
    state: draft, scene, style, blend, cam, frame, view: 'model', selected: tool === 'erase' ? null : selected,
    controls: settings, motion: painterMotion, canTurn: tool === 'turn' && settled(), quality: settings.quality,
  }), {
    hover(tile, point) {
      if (manipulating() || foldFrame != null) return;
      pointer = point;
      inspect(tile?.j);
    },
    select(owner, cell, tile, ev) { pick(tile.j, ev); },
    turn(choice) {
      if (!choice) return notify('Start farther from the center and drag around the cell.');
      const { action, direction } = choice;
      turn(typeof action === 'number' ? action : { physical: action, direction });
    },
    drag(dx, dy) {
      const k = settings.sensitivity / 100;
      if (blend < 1) cam.physical = drag(cam.physical, dx * k, dy * k);
      if (blend > 0) cam.hyper = drag(cam.hyper, dx * k, dy * k);
      view.invalidate();
    },
    zoom,
  });
  const keys = keyboard({
    notify,
    read: () => ({ settings, w: { cameras: [cam], blend, view: 'model', boards: [{ current: draft }] } }),
    preview(cell, title) {
      view.grip = cell;
      gripHint = title;
      if (visible) {
        hint();
        view.invalidate();
      }
    },
    execute({ next, action }) { edit(next, selected, undefined, action); },
  });
  const guide = $('keyGuide').content.cloneNode(true);
  guide.querySelector('p').textContent = 'Hold a cell key and tap a twist. Release to clear the preview.';
  $('paintKeyGuide').append(guide);
  optionList(regrip, { '': 'Regrip', ...Object.fromEntries(physical.grips.map((name) => [name, name])) });
  regrip.onchange = () => {
    const action = regrip.value;
    regrip.value = '';
    regrip.blur();
    if (action) turn(action);
  };
  function turn(action) {
    if (!settled()) return;
    const next = painterMove(draft, action);
    if (!next) return notify('This move is unavailable in the current layout.');
    edit(next, selected, undefined, action);
  }
  const palette = piecePalette({ select, read });
  const drawMap = paintLayers({ pick, inspect });
  paintingFiles({ read, edit, explorerSource });

  function hint() {
    const t = scene.slots[hovered];
    if (!layers && !settled() && (manipulating() || foldFrame != null)) {
      $('paintInspect').textContent = 'Drag to orbit · Finish folding or unfolding to turn a cell';
      return;
    }
    if (manipulating()) {
      const gesture = tool === 'turn' ? 'Drag a cell to turn' : 'Drag anywhere to orbit';
      const keyboardName = layout() === 'off' ? '' : ' · ' + keyboardLayouts[layout()];
      $('paintInspect').textContent = gripHint || gesture + keyboardName + ' · Esc to paint';
      return;
    }
    const text = t && !t.ghost
      ? t.count + 'C · ' + (t.blank ? 'Empty' : 'Piece ' + label(t.owner)) + ' · (' + puzzle.pts[t.j].join(', ') + ')'
      : tool === 'erase' ? 'Tap to erase · E to paint'
      : tool === 'pick' ? 'Tap a painted cubie to pick its ID'
      : draft.groups[selected].length === 4
        ? !scene.kinds[selected] ? 'Disconnected in 4D' : 'Piece full · Choose another ID'
        : layers ? 'Tap to paint · Shift-click to pick an ID' : 'Tap to paint · Drag to orbit · Scroll to zoom';
    $('paintInspect').textContent = text;
  }
  function inspect(j) {
    if (j === hovered) return;
    hovered = j;
    // The normal turn preview highlights every copy, including the inset.
    view.preview = j == null ? null : puzzle.pts.map((_, k) => k === j ? -1 : k);
    hint();
    if (!layers) view.invalidate();
  }

  function render(old, action) {
    if (!visible) return;
    lastMask = filters.mask;
    scene = painterScene(draft, lastMask);
    style = painterStyle(settings, draft);
    if (blend || foldFrame != null) style.links = 'none';
    const total = scene.items.filter((t) => !t.blank).length;
    const connected = scene.kinds.filter(Boolean).length;
    $('paintProgress').textContent = total + '/80';
    $('paintProgress').title = total + ' painted · ' + connected + '/20 connected';
    $('paintProgress').classList.toggle('disconnected', total === 80 && connected < 20);
    $('paintOpen').disabled = total !== 80;
    $('paintOpen').title = total < 80 ? 'Fill all 80 positions to open in Explorer' :
      connected === 20 ? 'Open in Explorer' : 'Inspect in Explorer · ' + (20 - connected) + ' disconnected';
    $('paintUndo').disabled = !undo.length;
    $('paintRedo').disabled = !redo.length;
    host.dataset.tool = tool;
    for (const b of tools) pressed(b, b.dataset.tool === tool);
    const cursor = tools.find((b) => b.dataset.tool === tool).getAttribute('aria-label');
    view.main.setAttribute('aria-label', cursor + ' · Puzzle');
    view.tray.setAttribute('aria-label', cursor + ' · Outer +W cell');
    regrip.hidden = tool !== 'turn';
    if (!regrip.hidden) for (const opt of regrip.options) {
      if (!opt.value) continue;
      opt.hidden = !!blend && !/^(Gyro|Roll)-/.test(opt.value);
      opt.disabled = !Object.hasOwn(physical.states[draft.board], opt.value);
    }
    keys.sync();
    const useLayers = layerKeys();
    $('paintFilterHint').textContent = useLayers ? 'Filter' : 'Hold';
    syncFold();
    for (const b of classes) {
      const n = +b.dataset.count;
      pressed(b, n ? !!(lastMask & (1 << n)) : !lastMask);
      if (n) {
        const reserved = useLayers && n <= 3;
        b.title = (reserved ? 'Tap' : 'Hold ' + n + ' or tap') + ' to filter ' + n + 'C';
        if (reserved) b.removeAttribute('aria-keyshortcuts');
        else b.setAttribute('aria-keyshortcuts', String(n));
      }
    }
    palette(scene, tool === 'erase');
    hint();
    map.hidden = !layers;
    root.hidden = layers;
    $('paintCamera').inert = layers;
    if (layers) {
      view.stop();
      drawMap(scene, style, tool === 'erase' ? null : selected);
    } else {
      view.refresh(old, action, old && animate() ? settings.turnMs : 0);
      // A filter can uncover a deeper unit without a pointermove event.
      if (pointer) {
        const hits = pointer.tray ? view.outer : view.hits;
        inspect(hitAt(hits, pointer.x, pointer.y)?.t.j);
      }
    }
  }

  function setTool(next) {
    keys.clear();
    pointer = hovered = view.preview = null;
    tool = next;
    if (layerKeys()) filters.clear();
    if (manipulating()) layers = false;
    render();
    // Let Space reach Transfer and RKT grips after activating a tool.
    if (manipulating()) view.main.focus({ preventScroll: true });
    save();
  }
  for (const b of tools) b.onclick = () =>
    setTool(b.dataset.tool === tool && tool === 'erase' ? 'paint' : b.dataset.tool);
  function select(id) {
    selected = id;
    setTool('paint');
  }
  function pick(j, ev) {
    const t = scene.slots[j];
    if (foldFrame != null || manipulating() || !t || t.ghost || ![0, 2].includes(ev.button)) return;
    if (tool === 'pick' || (ev.shiftKey && ev.button === 0)) {
      if (!t.blank) select(t.owner);
      return;
    }
    try {
      const owner = tool === 'erase' || ev.button === 2 ? null : selected;
      const next = paintSlot(draft, t.source, owner);
      if (next !== draft) edit(next, owner == null ? selected : nextPaintId(next, selected));
    } catch (err) { notify(err.message); }
  }
  function edit(next, id = selected, projection, action) {
    if (next === draft) return;
    const old = draft;
    undo.push({ draft, selected });
    if (undo.length > 256) undo.shift();
    redo.length = 0;
    draft = next;
    if (Number.isFinite(projection)) {
      stopFold();
      blend = projectionValue(projection);
      goal = undefined;
    }
    selected = validSelection(id);
    render(action != null ? old : undefined, action);
    save();
  }
  function travel(from, to) {
    if (!from.length) return;
    to.push({ draft, selected });
    ({ draft, selected } = from.pop());
    render();
    save();
  }
  $('paintUndo').onclick = () => travel(undo, redo);
  $('paintRedo').onclick = () => travel(redo, undo);
  $('paintHelp').onclick = () => $('paintGuide').showModal();
  $('paintOpen').onclick = () => {
    try { openPainting(draft, selected, blend); }
    catch (e) { notify(e.message); }
  };
  function changed() {
    if (!animate()) stopFold();
    render();
    save();
  }
  function zoom(factor) {
    if (layers) return;
    cam.zoom = Math.min(300, Math.max(30, cam.zoom * factor));
    $('paintHome').title = 'Reset camera · ' + Math.round(cam.zoom) + '%';
    view.invalidate();
  }
  function home() {
    cam = cameras(settings);
    zoom(1);
  }
  $('paintHome').onclick = home;
  $('paintPlus').onclick = () => zoom(1.12);
  $('paintMinus').onclick = () => zoom(1 / 1.12);
  $('paintCompact').onclick = () => {
    const compact = host.classList.toggle('compact');
    const b = $('paintCompact');
    b.innerHTML = icon(compact ? 'wide' : 'collapse');
    b.title = compact ? 'Show piece palette' : 'Hide piece palette';
    b.setAttribute('aria-label', b.title);
    b.setAttribute('aria-expanded', String(!compact));
  };
  const foldTarget = () => blend === 1 ? 0 : blend === 0 ? 1 : goal ?? 1;
  function syncFold() {
    const current = layers ? 'layers' : !settled() ? null : blend ? 'projection' : 'physical';
    for (const b of views) pressed(b, b.dataset.view === current);
    $('paintTransition').inert = layers;
    regrip.disabled = !settled();
    const playing = foldFrame != null;
    play.innerHTML = icon(playing ? 'pause' : 'play');
    play.title = playing ? 'Pause transition' : foldTarget() ? 'Unfold to 4D' : 'Fold to Physical';
    play.setAttribute('aria-label', play.title);
    syncPercent();
  }
  function syncPercent() {
    slider.value = Math.round(blend * 1000);
    $('paintPercent').textContent = Math.round(blend * 100) + '%';
  }
  function stopFold() {
    if (foldFrame != null) cancelAnimationFrame(foldFrame);
    foldFrame = null;
  }
  function changeView() {
    stopFold();
    view.stop();
    keys.clear();
    pointer = hovered = view.preview = null;
    layers = false;
  }
  function fold(to) {
    changeView();
    const start = blend, time = performance.now();
    const duration = animate() ? settings.foldMs * Math.abs(to - start) : 0;
    goal = to;
    if (!duration) {
      blend = to;
      return changed();
    }
    function step(now) {
      const t = Math.max(0, (now - time) / duration);
      if (t >= 1) {
        foldFrame = null;
        blend = to;
        return changed();
      }
      blend = start + (to - start) * t;
      syncPercent();
      view.draw();
      foldFrame = requestAnimationFrame(step);
    }
    foldFrame = requestAnimationFrame(step);
    render();
  }
  play.onclick = () => {
    if (foldFrame == null) return fold(foldTarget());
    stopFold();
    changed();
  };
  slider.oninput = () => {
    const reset = layers || foldFrame != null || settled() || pointer != null;
    if (reset) changeView();
    blend = slider.valueAsNumber / 1000;
    const previousGoal = goal;
    goal = blend < 0.5 ? 1 : 0;
    if (reset || settled()) return render();
    // Reuse the sparse scene and palette between endpoints. Coalesce
    // pointer events so a fast scrub only draws the latest position.
    if (previousGoal !== goal) syncFold();
    else syncPercent();
    view.invalidate();
  };
  slider.onchange = save;
  for (const b of views) b.onclick = () => {
    if (b.dataset.view !== 'layers') return fold(Number(b.dataset.view === 'projection'));
    changeView();
    layers = true;
    if (manipulating()) tool = 'paint';
    changed();
  };

  function applyFilter() {
    if (visible && lastMask !== filters.mask) render();
  }
  for (const b of classes) b.onclick = () => {
    filters.pin(+b.dataset.count);
    applyFilter();
  };
  function clearKeys() {
    filters.clear();
    applyFilter();
  }
  window.addEventListener('keyup', (e) => {
    filters.release(classCode(e));
    applyFilter();
  });
  window.addEventListener('blur', clearKeys);
  document.addEventListener('visibilitychange', clearKeys);
  document.addEventListener('focusin', (e) => {
    if (e.target.closest('dialog, input, select, textarea, [contenteditable]')) clearKeys();
  });
  function handle(e) {
    const k = e.key.toLowerCase();
    if (e.ctrlKey || e.metaKey) {
      if (k !== 'z' && k !== 'y') return;
      e.preventDefault();
      $(k === 'y' || e.shiftKey ? 'paintRedo' : 'paintUndo').click();
      return;
    }
    if (manipulating() && settled() && keys.handle(e)) {
      e.preventDefault();
      return;
    }
    if (e.repeat || e.altKey) return;
    // Layer keys have already been handled by the grip.
    // The numeric keypad remains available for class filters.
    if (filters.press(classCode(e))) {
      e.preventDefault();
      applyFilter();
      return;
    }
    const actions = {
      '[': () => select((selected + 19) % 20), ']': () => select((selected + 1) % 20),
      e: () => $('paintErase').click(), home: () => $('paintHome').click(),
      t: () => setTool(tool === 'turn' ? 'orbit' : 'turn'),
      ...(manipulating() ? {
        arrowleft: () => turn(finSlide(true, cam.physical)), arrowright: () => turn(finSlide(false, cam.physical)),
        h: () => fold(blend >= 0.5 ? 0 : 1),
        z: () => $(e.shiftKey ? 'paintRedo' : 'paintUndo').click(), y: () => $('paintRedo').click(),
      } : {}),
      '?': () => $('paintHelp').click(),
      escape: () => {
        filters.pin(0);
        filters.clear();
        if (host.classList.contains('compact')) $('paintCompact').click();
        select(selected);
      },
    };
    if (Object.hasOwn(actions, k)) {
      e.preventDefault();
      actions[k]();
    }
  }

  return {
    handle, settings, home, changed, read, edit,
    cubeTarget() {
      if (!visible || layers || !settled()) return;
      return { state: draft, settings, cam, blend, views: [view],
        execute: ({ next, action }) => edit(next, selected, undefined, action) };
    },
    get colors() { return draft.pieceColors; },
    show() {
      visible = true;
      measure();
      render();
    },
    leave() {
      if (foldFrame != null) {
        stopFold();
        save();
      }
      visible = false;
      keys.clear();
      filters.clear();
      filters.pin(0);
      pointer = hovered = view.preview = null;
      view.stop();
      root.hidden = true;
      for (const id of ['paintGuide', 'paintFileDialog']) $(id).close();
    },
  };
}
