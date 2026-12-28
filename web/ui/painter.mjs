import { $, label, icon, optionList } from './icons.mjs';
import { palettes, keyboardLayouts } from './startup-defaults.mjs';
import { keyboard } from './keyboard.mjs';
import { painterDefaults, painterKeys } from './painter-settings.mjs';
import { puzzle, physical } from '../core/geometry.mjs';
import { layoutFor, supportsLayers } from '../core/keyboard.mjs';
import { blankDraft, classFilter, draftFormat, paintKey, paintSlot, painterMove, readDraft } from '../core/painter.mjs';
import { cameras, drag } from '../view/geometry.mjs';
import { painterScene, painterStyle, painterMotion } from '../view/painter-scene.mjs';
import { hitAt } from '../view/paint.mjs';
import { Viewport } from '../view/viewport.mjs';
import { paintLayers, paintingFiles, piecePalette } from './paint-tools.mjs';

const pressed = (button, on) => button.setAttribute('aria-pressed', String(on));
const validSelection = (i) => Number.isInteger(i) && i >= 0 && i < 20 ? i : 0;
const classCode = (e) => e.code && e.code !== 'Unidentified' ? e.code : e.key;

export function painterUI({ notify, explorerSource, openPainting }) {
  const settings = painterDefaults();
  const filters = classFilter(), undo = [], redo = [];
  const host = $('painter'), map = $('paintMap'), models = $('paintModel');
  const classes = [...$('paintClasses').querySelectorAll('button')];
  const views = [...$('paintViews').children];
  const tools = [...$('paintTools').children], regrip = $('paintGrip');
  let draft = blankDraft(palettes.studio), selected = 0, tool = 'paint', gripHint = '';
  let blend = 0, layers = false, visible = false;
  const manipulating = () => tool === 'turn' || tool === 'orbit';
  const layout = () => layoutFor(settings.keyboard, { blend });
  const layerKeys = () => manipulating() && supportsLayers(layout(), settings.unrestrictedTurns);
  let scene, style, pointer, hovered, lastMask = 0;
  let storage = '', protectedSave = false;
  const read = () => ({ draft, selected, blend, storage });
  try {
    const raw = localStorage.getItem(paintKey);
    if (raw) {
      const saved = JSON.parse(raw);
      if (saved.format !== draftFormat) throw Error();
      draft = readDraft(saved);
      selected = validSelection(saved.selected);
      Object.assign(settings, painterDefaults(saved.settings, saved.model));
      blend = Number(saved.projection === 1);
      layers = saved.layers === true;
    }
  } catch {
    protectedSave = true;
    storage = 'Could not load the saved painting. It is protected. Save a file to keep your edits.';
    notify(storage);
  }
  let cam = cameras(settings);
  function save() {
    if (protectedSave) return;
    try {
      localStorage.setItem(paintKey, JSON.stringify({
        format: draftFormat, ...draft, selected, projection: blend, layers, settings,
      }));
      storage = '';
    } catch {
      if (!storage) notify(storage = 'Browser save unavailable. Save the painting from File.');
    }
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
    controls: settings, motion: painterMotion, canTurn: tool === 'turn', quality: settings.quality,
  }), {
    hover(tile, point) {
      if (manipulating()) return;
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
      const key = blend ? 'hyper' : 'physical';
      const k = settings.sensitivity / 100;
      cam[key] = drag(cam[key], dx * k, dy * k);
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
    const next = painterMove(draft, action);
    if (!next) return notify('This move is unavailable in the current layout.');
    edit(next, selected, undefined, action);
  }
  const palette = piecePalette({ select, read, edit });
  const drawMap = paintLayers({ pick, inspect });
  paintingFiles({ read, edit, explorerSource });

  function hint() {
    const t = scene.slots[hovered];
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
    const model = settings.completed.modelShape;
    models.value = painterKeys.every((key) => settings[key].modelShape === model) ? model : 'mixed';
    if (blend) style.links = 'none';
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
    models.hidden = tool === 'turn';
    regrip.hidden = tool !== 'turn';
    if (!regrip.hidden) for (const opt of regrip.options) {
      if (!opt.value) continue;
      opt.hidden = !!blend && !/^(Gyro|Roll)-/.test(opt.value);
      opt.disabled = !Object.hasOwn(physical.states[draft.board], opt.value);
    }
    keys.sync();
    const useLayers = layerKeys();
    $('paintFilterHint').textContent = useLayers ? 'Filter' : 'Hold';
    const current = layers ? 'layers' : blend ? 'projection' : 'physical';
    for (const b of views) pressed(b, b.dataset.view === current);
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
      const animate = old && settings.animate && !matchMedia('(prefers-reduced-motion: reduce)').matches;
      view.refresh(old, action, animate ? settings.turnMs : 0);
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
    if (manipulating() || !t || t.ghost || ![0, 2].includes(ev.button)) return;
    if (tool === 'pick' || (ev.shiftKey && ev.button === 0)) {
      if (!t.blank) select(t.owner);
      return;
    }
    try {
      edit(paintSlot(draft, t.source, tool === 'erase' || ev.button === 2 ? null : selected));
    } catch (err) { notify(err.message); }
  }
  function edit(next, id = selected, projection, action) {
    if (next === draft) return;
    const old = draft;
    undo.push({ draft, selected });
    if (undo.length > 256) undo.shift();
    redo.length = 0;
    draft = next;
    if (Number.isFinite(projection)) blend = Number(projection >= 0.5);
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
    render();
    save();
  }
  models.onchange = () => {
    models.blur();
    if (models.value === 'mixed') return;
    for (const key of painterKeys) settings[key].modelShape = models.value;
    changed();
  };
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
  for (const b of views) b.onclick = () => {
    keys.clear();
    pointer = null;
    inspect();
    layers = b.dataset.view === 'layers';
    if (layers && manipulating()) tool = 'paint';
    if (!layers) blend = Number(b.dataset.view === 'projection');
    render();
    save();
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
    if (manipulating() && keys.handle(e)) {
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
        arrowleft: () => turn('SlideLeft'), arrowright: () => turn('SlideRight'),
        h: () => views[blend ? 0 : 1].click(),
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
    handle, settings, home, changed,
    get colors() { return draft.pieceColors; },
    reset() {
      Object.assign(settings, painterDefaults());
      home();
      changed();
    },
    show() {
      visible = true;
      measure();
      render();
    },
    leave() {
      visible = false;
      keys.clear();
      filters.clear();
      filters.pin(0);
      pointer = hovered = view.preview = null;
      view.stop();
      root.hidden = true;
      for (const id of ['paintGuide', 'paintColorDialog', 'paintFileDialog', 'preferences']) $(id).close();
    },
  };
}
