import { $, icon, optionList } from './icons.mjs';
import { keyboard } from './keyboard.mjs';
import { gameDefaults } from './startup-defaults.mjs';
import { physical, puzzle } from '../core/geometry.mjs';
import { cameras, drag, spin } from '../view/geometry.mjs';
import { Viewport } from '../view/viewport.mjs';
import { gameMotion, gameScene, resolutionStages } from '../view/game-scene.mjs';
import { marksFor } from '../view/game-grid.mjs';

const pressed = (id, on) => $(id).setAttribute('aria-pressed', String(on));

// Both panels read the same committed revision, pose, fold and cameras.
// Overlays can change between inputs without replacing the moving mesh.
export function gameViews({ read, turn, notify, openSettings, redraw, settings = gameDefaults(), saved, remember }) {
  const host = $('gameBoards');
  const stage = host.closest('.gameStage');
  const game = $('game');
  const tools = [...$('gamePanels').children];
  function choosePanel(panel) {
    game.dataset.panel = panel;
    for (const button of tools) button.setAttribute('aria-pressed', String(button.dataset.panel === panel));
  }
  for (const button of tools) button.onclick = () => choosePanel(button.dataset.panel);
  const panels = [];
  let cam = cameras(settings), blend = 0, map = false, frame, goal, visible = false;
  if (Number.isFinite(saved?.blend) && saved.blend >= 0 && saved.blend <= 1) blend = saved.blend;
  map = saved?.map === true;
  const validBasis = (rows) => Array.isArray(rows) && rows.length === 3 && rows.every((row, i) =>
    Array.isArray(row) && row.length === 3 && row.every(Number.isFinite) &&
    Math.abs(Math.hypot(...row) - 1) < 1e-6 &&
    rows.slice(0, i).every((axis) => Math.abs(axis.reduce((sum, v, k) => sum + row[k] * v, 0)) < 1e-6));
  for (const key of ['physical', 'hyper']) if (validBasis(saved?.cam?.[key])) cam[key] = saved.cam[key];
  if (Number.isFinite(saved?.cam?.zoom) && saved.cam.zoom >= 30 && saved.cam.zoom <= 300) cam.zoom = saved.cam.zoom;
  let saveTimer;
  function flush() {
    clearTimeout(saveTimer);
    remember?.(settings, { cam, blend, map, compact: game.classList.contains('expanded') });
  }
  function saveSoon() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(flush, 160);
  }
  let current, marks, selected = null, inspected = '';
  const moving = () => settings.animate && !matchMedia('(prefers-reduced-motion: reduce)').matches;
  const blocked = () => !!read().pending || read().state.over;
  const mounted = () => panels.filter((v) => v.root.isConnected);
  const invalidate = () => {
    if (visible && !map) for (const v of mounted()) v.invalidate();
  };
  const style = () => ({
    ...settings.stack, ...settings, profiles: settings, focus: 'solid', separateLoose: false, markers: false,
  });

  function zoom(factor) {
    cam.zoom = Math.min(300, Math.max(30, cam.zoom * factor));
    $('gameHome').title = 'Reset camera · ' + Math.round(cam.zoom) + '%';
    invalidate();
    saveSoon();
  }
  function home() {
    cam = cameras(settings);
    zoom(1);
  }
  function orbit(dx, dy) {
    const k = settings.sensitivity / 100;
    const { orbitAxis } = settings;
    const rotate = (matrix) => orbitAxis === 'roll'
      ? matrix.map((v) => spin(v, 0, 1, (dx - dy) * k * 0.009))
      : drag(matrix, orbitAxis === 'pitch' ? 0 : dx * k, orbitAxis === 'yaw' ? 0 : dy * k);
    if (blend < 1) cam.physical = rotate(cam.physical);
    if (blend > 0) cam.hyper = rotate(cam.hyper);
    invalidate();
    saveSoon();
  }
  function mount() {
    const root = $('viewport').content.firstElementChild.cloneNode(true);
    const label = document.createElement('span');
    label.className = 'fieldName';
    root.querySelector('.boardLabel').replaceWith(label);
    const view = new Viewport(root, () => ({
      state: read().state, shapeRule: read().state.rules.shapeRule, view: 'model',
      cam, blend, selected, style: style(), quality: settings.quality, controls: settings,
      canTurn: visible && !map && !frame && !blocked() && view.field !== 'stack' &&
        settings.gesture === 'turn' && (blend === 0 || blend === 1),
      game: {
        ...current, marks, settings, physicalCamera: cam.physical, field: view.field, scene: view.scene,
        makeScene: (s) => gameScene(s, view.field), motion: gameMotion,
      },
    }), {
      drag: orbit, zoom,
      companion: () => settings.split && view.field === 'active' ? panels[1] : null,
      select(owner, cell, tile) {
        selected = owner === selected ? null : owner;
        const description = tile.layer === 'grid' ? 'Slot' : tile.layer === 'active' ? 'Active' :
          (tile.layer === 'stack' ? 'Stack ' : 'Released ') + tile.owner.split('/')[1];
        inspected = cell + ' · ' + description + ' · ' + puzzle.count[tile.j] + 'C (' + puzzle.pts[tile.j] + ')';
        $('gameInspect').textContent = inspected;
        invalidate();
      },
      turn(choice) {
        if (!choice) return notify('Start off the turn axis and drag around the cell.');
        const { action, direction } = choice;
        turn(typeof action === 'number' ? action : { physical: action, direction });
      },
    });
    panels.push(view);
    return view;
  }
  const keys = keyboard({
    notify,
    read() {
      const { state } = read();
      const position = { board: state.board, rotation: state.rotation, groups: [state.active] };
      return { settings, w: { cameras: [cam], blend, view: 'model', boards: [{ current: position }] } };
    },
    preview(cell, title) {
      for (const v of panels) v.grip = cell;
      $('gameInspect').textContent = title || inspected;
      invalidate();
    },
    execute({ action }) { turn(action); },
  });
  const guide = $('keyGuide').content.cloneNode(true);
  guide.querySelector('p').textContent = 'Hold a cell key and tap a twist. Release to clear the preview.';
  $('gameKeyGuide').append(guide);
  function detach(v) {
    v.stop();
    v.removeLabels();
    v.root.hidden = true;
    v.root.remove();
  }
  function stopFold() {
    if (frame) cancelAnimationFrame(frame);
    frame = null;
    $('gameFold').innerHTML = icon('play');
  }
  function sync() {
    stage.classList.toggle('mapping', map);
    if (map && game.dataset.panel === 'camera') choosePanel('turns');
    $('gameMap').hidden = !map;
    host.hidden = $('gameViewTools').hidden = map;
    host.classList.toggle('separate', settings.split);
    host.classList.toggle('sideBySide', settings.sideBySide);
    $('gameSplit').disabled = map;
    pressed('gamePhysical', !map && blend === 0);
    pressed('gameProjection', !map && blend === 1);
    pressed('gameLayers', map);
    pressed('gameSplit', !map && settings.split);
    pressed('gameDragTurn', settings.gesture === 'turn');
    pressed('gameDragOrbit', settings.gesture === 'orbit');
    pressed('gameLabels', settings.cellLabels);
    $('gameBlend').value = Math.round(blend * 1000);
    $('gamePercent').textContent = Math.round(blend * 100) + '%';
    $('gameGrip').disabled = blocked();
    $('gameLayerTitle').textContent = !map && blend < 1 ? 'Virtual turns' : 'Turn a layer';
    for (const opt of $('gameGrip').options)
      if (opt.value) opt.disabled = !Object.hasOwn(physical.states[read().state.board], opt.value);
    keys.sync();
  }

  function refresh(old, action) {
    if (!visible) return;
    sync();
    const fields = map ? [] : settings.split ? ['active', 'stack'] : ['combined'];
    const duration = old && moving() && (blend === 0 || blend === 1) ? settings.turnMs : 0;
    const stages = duration && !map ? resolutionStages(old, read().events) : [];
    for (const v of panels.slice(fields.length)) detach(v);
    for (const [i, field] of fields.entries()) {
      const v = panels[i] || mount();
      const same = v.field === field && v.root.isConnected;
      v.field = v.root.dataset.field = field;
      v.root.hidden = false;
      if (!v.root.isConnected) host.append(v.root);
      const name = field === 'combined' ? 'Active and Stack' : field === 'active' ? 'Active' : 'Stack';
      v.root.querySelector('.fieldName').textContent = settings.split ? name : '';
      v.main.setAttribute('aria-label', name + ' puzzle');
      v.tray.setAttribute('aria-label', name + ' +W cell');
      if (!same || v.state !== read().state) v.scene = gameScene(read().state, field);
      v.refresh(same ? old : null, action, duration, stages);
    }
  }
  function update(view, old, action) {
    const changed = !visible || current?.state !== view.state || current.pending !== read().pending;
    visible = true;
    current = { ...view, pending: read().pending };
    marks = marksFor({ ...view, state: view.displayed });
    if (!changed) return invalidate();
    if (frame) stopFold();
    selected = null;
    inspected = $('gameInspect').textContent = '';
    if (blocked()) keys.clear();
    refresh(old, action);
  }
  function fold(to) {
    keys.clear();
    stopFold();
    const start = blend;
    map = false;
    goal = to;
    if (!moving() || start === to) {
      blend = to;
      saveSoon();
      return refresh();
    }
    const startTime = performance.now();
    function step(now) {
      const t = Math.min(1, Math.max(0, (now - startTime) / (settings.foldMs * Math.abs(to - start))));
      blend = t === 1 ? to : start + (to - start) * t;
      if (t === 1) { stopFold(); saveSoon(); }
      else frame = requestAnimationFrame(step);
      refresh();
    }
    $('gameFold').innerHTML = icon('pause');
    step(startTime);
  }
  function changed() {
    stopFold();
    refresh();
    saveSoon();
  }
  function settingsChanged() {
    if (!visible) return;
    redraw();
    changed();
  }
  function leave() {
    flush();
    visible = false;
    keys.clear();
    stopFold();
    panels.forEach(detach);
  }
  $('gamePhysical').onclick = () => fold(0);
  $('gameProjection').onclick = () => fold(1);
  $('gameFold').onclick = () => frame ? changed() : fold(blend === 1 ? 0 : blend === 0 ? 1 : goal ?? 1);
  $('gameBlend').oninput = (ev) => {
    blend = ev.target.valueAsNumber / 1000;
    goal = blend < 0.5 ? 1 : 0;
    changed();
  };
  $('gameLayers').onclick = () => {
    keys.clear();
    map = true;
    changed();
  };
  $('gameSplit').onclick = () => { settings.split = !settings.split; changed(); };
  $('gameLabels').onclick = () => { settings.cellLabels = !settings.cellLabels; changed(); };
  $('gameDragTurn').onclick = () => { settings.gesture = 'turn'; changed(); };
  $('gameDragOrbit').onclick = () => { settings.gesture = 'orbit'; changed(); };
  $('gameSettings').onclick = openSettings;
  $('gameHome').onclick = home;
  $('gameMinus').onclick = () => zoom(1 / 1.12);
  $('gamePlus').onclick = () => zoom(1.12);
  $('gameLarge').onclick = () => {
    // Keep the queue mounted, including all five previews and the Hold button.
    const compact = game.classList.toggle('expanded');
    const toggle = $('gameLarge');
    pressed('gameLarge', compact);
    toggle.title = compact ? 'Full HUD' : 'Compact HUD';
    toggle.setAttribute('aria-label', toggle.title);
    toggle.querySelector('span').textContent = toggle.title;
    toggle.querySelector('svg').outerHTML = icon(compact ? 'collapse' : 'wide');
    saveSoon();
  };
  if (saved?.compact === true) $('gameLarge').click();
  optionList($('gameGrip'), { '': 'Regrip', ...Object.fromEntries(physical.grips.map((id) => [id, id])) });
  $('gameGrip').onchange = (ev) => {
    const name = ev.target.value;
    ev.target.value = '';
    ev.target.blur();
    if (name) turn(name);
  };
  function handle(e) {
    if (e.key === 'Escape') {
      if (panels.some((v) => v.labels?.clear())) return true;
      if (game.classList.contains('expanded')) { $('gameLarge').click(); return true; }
    }
    if (map || blocked()) return false;
    if (e.key === 'Home') { home(); return true; }
    return keys.handle(e);
  }
  function reset() {
    Object.assign(settings, gameDefaults());
    home();
    settingsChanged();
  }
  return { update, leave, changed: settingsChanged, home, handle, reset, settings, flush,
    busy: () => !!frame || mounted().some((v) => v.animation || v.grab || v.drag),
    cancel: () => { keys.clear(); stopFold(); panels.forEach((v) => v.stop()); } };
}
