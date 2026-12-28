import { physical } from './core/geometry.mjs';
import { preparedTurn } from './core/physical-controls.mjs';
import { turns, cells, turnFromDisplay } from './core/moves.mjs';
import {
  modes,
  packingModes,
  fresh,
  storageKey,
  format,
  restore,
  legacy,
  generatedState,
  initialPositions,
  startSession,
  previousSession,
  demoStart,
  board,
  visit,
  loadEntry,
  replaceEndpoint,
  setShapeRule,
  chooseInterpretation,
  shapeExample,
  state,
  commit,
  travel,
} from './core/workspace.mjs';
import { cameras, drag } from './view/geometry.mjs';
import { Viewport } from './view/viewport.mjs';
import { $, icon, optionList, download, mountIcons } from './ui/icons.mjs';
import { defaults } from './ui/startup-defaults.mjs';
import { settingsUI } from './ui/settings.mjs';
import { inspector } from './ui/inspector.mjs';
import { picker, searchWorker } from './ui/picker.mjs';
import { explorerDemo } from './ui/demo.mjs';
import { solverUI } from './ui/solver.mjs';
import { keyboard } from './ui/keyboard.mjs';
import { gameUI } from './ui/game.mjs';
import { painterUI } from './ui/painter.mjs';
import { paintedStyle } from './view/painter-scene.mjs';

mountIcons();
let data,
  demo,
  game,
  inGame = false,
  painter,
  painting = false,
  timer,
  saveTimer,
  protectedSave = false,
  morph = 0,
  goal = 1;
function notify(text) {
  $('toast').textContent = text;
  $('toast').hidden = false;
  clearTimeout(timer);
  timer = setTimeout(() => ($('toast').hidden = true), 5500);
}
function warning(text) {
  $('warning').hidden = !text;
  $('warning').textContent = text;
}
// Direct visits to the game or painter don't need generated positions.
function loadPackings() {
  try {
    const raw = localStorage.getItem(storageKey);
    if (raw) data = restore(JSON.parse(raw));
  } catch {
    protectedSave = true;
    warning(
      'Could not restore this workspace. The existing save is protected. Use File to back up your work or load a workspace.',
    );
  }
  const reopening = !!data;
  if (!data) {
    try {
      data = fresh();
    } catch (error) {
      warning(error.message);
      throw error;
    }
  }
  views.push(mount(0), mount(1));
  return reopening;
}
function save() {
  if (!data || protectedSave) return;
  try {
    localStorage.setItem(storageKey, JSON.stringify(data));
    warning('');
  } catch {
    warning('Browser save unavailable. Use File to back up the workspace.');
  }
}
function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(save, 140);
}
const work = () => data[data.mode],
  mode = () => modes[data.mode];
const paired = () => mode().paired;
const animated = () => data.settings.animate && !matchMedia('(prefers-reduced-motion: reduce)').matches;
const views = [];
const standardPalette = new Set();
function displayStyle(i) {
  const key = mode().profiles[i], style = data.settings[key];
  return standardPalette.has(key) ? style : paintedStyle(style, work().boards[i]?.current);
}
function read() {
  const w = work(),
    i = w.active,
    profile = mode().profiles[i];
  return {
    w,
    s: w.boards[i].current,
    style: displayStyle(i),
    settings: data.settings,
    profile,
    pose: views[i]?.pose,
    tour: demo?.presentation(),
    paired: paired(),
  };
}
function resetCamera(key) {
  if (painting) return painter.home();
  if (inGame) return game.views.home();
  for (const [id, m] of Object.entries(packingModes))
    m.profiles.forEach((profile, i) => {
      if (!key || profile === key) data[id].cameras[i] = cameras(data.settings[profile]);
    });
}
const settings = settingsUI({
  get: () => painting ? painter.settings : inGame ? game.views.settings : data.settings,
  paintColors: () => painter.colors,
  change: (skip, key, field) => {
    if (painting) return painter.changed();
    if (inGame) return game.views.changed();
    if (field === 'colorBy') {
      for (const [id, m] of Object.entries(packingModes)) {
        const i = m.profiles.indexOf(key);
        if (i >= 0 && data[id].boards[i]?.current?.pieceColors) standardPalette.add(key);
      }
    }
    demo?.stop(false);
    solver.stop();
    refresh(null, null, skip);
  },
  resetCamera,
});
const panel = inspector({
  read,
  change: () => refresh(),
  select,
  move,
  preview(map) {
    views[0].preview = map;
    views[0].invalidate();
  },
  setFocus: (value) => {
    demo.stop(false);
    data.settings[read().profile].focus = value;
    refresh();
  },
  quick: settings.quick,
  notify,
  poseSet(board, rotation) {
    stop();
    const { w, s } = read();
    w.boards[w.active].current = { ...s, board, rotation };
    refresh();
  },
});
function playingFrame(old, id, duration) {
  const ready = views[0].refresh(old, id, animated() && duration >= 60 ? duration * 0.8 : 0);
  status();
  scheduleSave();
  return ready;
}
const solver = solverUI({ read, refresh, notify, playingFrame });
demo = explorerDemo({
  read,
  refresh,
  scheduleSave,
  notify,
  playingFrame,
  prepare: stop,
  animated,
  canvas: () => views[0].main,
  draw() {
    if (!views[0].animation) views[0].draw();
  },
  interrupt() {
    views[0].stop();
  },
});
const search = searchWorker();
$('shapeRule').onchange = () => {
  stop();
  setShapeRule(work(), $('shapeRule').value);
  refresh();
};
$('pieceForm').onchange = () => {
  stop();
  chooseInterpretation(work(), $('pieceForm').value);
  refresh();
};
const choose = picker({
  workspace: work,
  paired,
  apply(f, dest) {
    setShapeRule(work(), f.shapeRule);
    work().filter = f;
    work().active = dest === '1' ? 1 : 0;
    refresh();
  },
  generate,
});
function stop({ keepTurns = false } = {}) {
  const continueManual = keepTurns && !solver.playing() && !demo.active();
  demo.stop(false);
  solver.stop();
  cancelAnimationFrame(morph);
  morph = 0;
  for (const view of views) {
    if (!continueManual) view.stop();
    view.preview = null;
  }
}
function pause() {
  demo.stop();
  if (solver.playing()) {
    solver.stop(false);
    refresh();
  }
  if (morph) {
    cancelAnimationFrame(morph);
    morph = 0;
    syncProjection();
    save();
  }
}
function draw() {
  for (const v of views) if (!v.root.hidden) v.draw();
}
function visibleCameras() {
  return demo.active() ? [demo.camera()] : work().cameras;
}
function zoom(factor, i = work().active) {
  const w = work();
  visibleCameras().forEach((cam, j) => {
    if (j !== i && !data.settings.sync) return;
    cam.zoom = Math.min(300, Math.max(30, cam.zoom * factor));
    views[j].invalidate();
  });
  $('zoom').textContent = Math.round(visibleCameras()[w.active].zoom) + '%';
  scheduleSave();
}
function orbit(i, x, y) {
  const w = work(),
    k = data.settings.sensitivity / 100;
  visibleCameras().forEach((cam, j) => {
    if (j !== i && !data.settings.sync) return;
    if (w.blend < 1) cam.physical = drag(cam.physical, x * k, y * k);
    if (w.blend > 0) cam.hyper = drag(cam.hyper, x * k, y * k);
    views[j].invalidate();
  });
  scheduleSave();
}
function select(i, cell, source = work().active) {
  pause();
  work().active = source;
  work().selected = i;
  if (cell) work().cell = cell;
  refresh();
}
function activate(i) {
  pause();
  work().active = i;
  refresh();
}
function mount(i) {
  const root = $('viewport').content.firstElementChild.cloneNode(true);
  $('boards').append(root);
  root.querySelector('.boardLabel').onclick = () => activate(i);
  return new Viewport(
    root,
    () => {
      const w = work(),
        tour = demo.presentation();
      return {
        state: w.boards[i]?.current,
        shapeRule: w.filter.shapeRule,
        cam: visibleCameras()[i],
        blend: w.blend,
        view: tour ? 'model' : w.view,
        selected: tour ? tour.owner : w.selected,
        tour,
        quality: data.settings.quality,
        controls: data.settings,
        style: displayStyle(i),
        canTurn: i === 0 && data.settings.gesture === 'turn' && !solver.playing() && !morph &&
          (w.blend === 0 || w.blend === 1),
      };
    },
    {
      select: (owner, cell) => select(owner, cell, i),
      drag: (x, y) => orbit(i, x, y),
      zoom: (factor) => zoom(factor, i),
      turn(choice) {
        if (!choice) {
          notify('Start farther from the center and drag around the cell.');
          return;
        }
        const { action, cell, direction } = choice;
        if (typeof action === 'number') return move(action);
        const next = preparedTurn(work().boards[0].current, action);
        if (next)
          executeTurn({ next, name: action, cell: cells[cell], action: { physical: action, direction } });
      },
    },
  );
}
function executeTurn({ next, name, action, cell }) {
  stop({ keepTurns: true });
  const w = work(),
    b = w.boards[0],
    old = b.current;
  w.active = 0;
  if (cell) w.cell = cell;
  commit(b, next, name);
  refresh(old, action);
}
let gripHint = '';
const keys = keyboard({
  read() {
    const state = read();
    if (demo.active()) state.w = { ...state.w, cameras: visibleCameras() };
    return state;
  },
  notify,
  execute: executeTurn,
  preview(cell, title) {
    gripHint = title;
    views[0].grip = cell;
    if (!views[0].animation) views[0].draw();
    syncProjection();
  },
  changeLayout(layout) {
    data.settings.keyboard = layout;
    refresh();
  },
});
const compact = matchMedia('(max-width: 480px)');
function modeNames() {
  optionList(
    $('mode'),
    Object.fromEntries(Object.entries(modes).map(([i, m]) => [i, compact.matches ? m.shortTitle : m.title])),
  );
  $('mode').value = inGame ? 'game' : painting ? 'paint' : data?.mode ?? 'explorer';
}
compact.addEventListener('change', modeNames);
modeNames();
$('fileHelp').onclick = () => {
  $('library').close();
  $('help').click();
};
$('paintPalette').onclick = () => {
  const { profile } = read();
  if (standardPalette.has(profile)) standardPalette.delete(profile);
  else standardPalette.add(profile);
  refresh();
};
$('openPair').onclick = () => {
  const w = work();
  stop();
  visit(data.solver, [w.boards[0].current, w.pin]);
  setShapeRule(data.solver, w.filter.shapeRule);
  data.solver.active = 0;
  data.solver.selected = w.selected;
  data.solver.blend = w.blend;
  data.solver.view = w.view;
  go('solver');
};
function pressed(id, value) {
  $(id).setAttribute('aria-pressed', String(value));
}
function syncProjection() {
  const w = work(),
    layers = !demo.active() && w.view !== 'model';
  $('labelControls').hidden = layers;
  $('keepView').hidden = paired();
  pressed('keepView', data.settings.keepView);
  $('workspace').classList.toggle('keepView', !paired() && data.settings.keepView);
  pressed('cellLabels', data.settings[mode().profiles[0]].cellLabels);
  pressed('targetLabels', data.settings.target.cellLabels);
  pressed('physical', !layers && w.blend === 0);
  pressed('projection', !layers && w.blend === 1);
  pressed('layers', layers);
  pressed('gallery', w.view === 'gallery');
  pressed('grid', w.view === 'grid');
  pressed('fold', w.view === 'fold');
  $('morph').hidden = $('tools').hidden = $('zoomTools').hidden = layers;
  $('layerTools').hidden = !layers;
  $('blend').value = Math.round(1000 * w.blend);
  $('percent').textContent = Math.round(100 * w.blend) + '%';
  $('foldPlay').innerHTML = icon(morph ? 'pause' : 'play');
  $('foldPlay').title = morph ? 'Pause' : w.blend === 1 ? 'Fold back' : 'Unfold';
  $('hint').hidden = !data.settings.showHint;
  keys.sync();
  $('hint').classList.toggle('grip', !!gripHint);
  $('hint').textContent =
    gripHint ||
    (layers
      ? w.view === 'gallery'
        ? 'All 20 sets · Select a reconstruction to inspect or lock its shape'
        : w.view === 'grid'
          ? 'XY planes by Z and W · Select any unit to inspect its set'
          : 'Physical X slices · +Y up and +Z right'
      : (data.settings.gesture === 'turn'
          ? 'Drag a cell to turn · Right-drag to orbit'
          : 'Drag to orbit · Scroll or pinch to zoom') + ' · Tap to inspect');
}
function status() {
  const w = work(),
    pose = views[w.active].pose,
    b = w.boards[0];
  const connected = pose.kinds.filter(Boolean).length;
  $('connected').textContent = connected + '/20 connected';
  $('connected').classList.toggle('warn', connected !== 20);
  $('split').textContent = pose.split.length ? pose.split.length + ' physical splits' : 'Physical fit';
  $('moves').textContent = b.moves + ' move' + (b.moves === 1 ? '' : 's');
  $('undo').disabled = !b.undo.length;
  $('redo').disabled = !b.redo.length;
}
function refresh(old = null, action = null, skipQuick = false) {
  const w = work(),
    m = mode(),
    prefs = data.settings;
  document.documentElement.dataset.theme = prefs.theme;
  document.body.classList.toggle('noDots', !prefs.dots);
  $('mode').value = data.mode;
  $('pair').hidden = $('solverBar').hidden = $('endpoints').hidden = !m.paired;
  $('targetLabels').hidden = !m.paired;
  $('labelControls').classList.toggle('paired', m.paired);
  $('cellLabels').title = m.paired ? 'Toggle Start A cell labels' : 'Toggle cell labels';
  $('cellLabels').setAttribute('aria-label', m.paired ? 'Start A cell labels' : 'Cell labels');
  $('cellLabels').querySelector('span').textContent = m.paired ? 'A' : 'Cell labels';
  demo.controls();
  $('pin').hidden = m.paired;
  $('swap').title = m.paired ? 'Swap A and B' : 'Swap with ' + w.pin.name;
  $('swap').setAttribute('aria-label', $('swap').title);
  $('prev').disabled = w.index <= 0;
  $('next').disabled = w.index >= w.recent.length - 1;
  $('name').textContent = w.boards[w.active].current.name;
  $('choose').classList.toggle(
    'filtered',
    !!(
      w.filter.family ||
      w.filter.symmetry !== 'any' ||
      Object.keys(w.filter.ranges).length ||
      w.locked.length ||
      Object.keys(w.shapeLocks).length
    ),
  );
  $('random').title = 'Generate ' + (m.paired ? m.labels[w.active] : 'a packing') + ' with a new random seed';
  $('prev').title = previousSession(w.recent[w.index - 1])
    ? 'Resume previous session'
    : demoStart(w.recent[w.index - 1])
      ? 'Return to Demo start'
      : 'Previous packing';
  $('prev').setAttribute('aria-label', $('prev').title);
  pressed('turn', prefs.gesture === 'turn');
  pressed('orbit', prefs.gesture === 'orbit');
  pressed('aTab', !w.active);
  pressed('bTab', !!w.active);
  syncProjection();
  $('zoom').textContent = Math.round(visibleCameras()[w.active].zoom) + '%';
  for (const [i, v] of views.entries()) {
    v.root.hidden = !w.boards[i];
    if (v.root.hidden) {
      v.stop();
      v.removeLabels();
      continue;
    }
    const button = v.root.querySelector('.boardLabel');
    button.hidden = !paired();
    button.textContent = m.labels[i] + ' · ' + w.boards[i].current.name;
    button.setAttribute('aria-pressed', String(i === w.active));
    v.root.querySelector('.scene').setAttribute('aria-label', m.labels[i] + ' puzzle');
    v.root.classList.toggle('inactive', i !== w.active);
    // A manual move changes only Start A. Target B keeps its own cached
    // image and ResizeObserver, even if the active board changed.
    if (old && i === 1 && v.state === w.boards[i].current && !v.retry) continue;
    v.refresh(i === 0 ? old : null, action, animated() ? prefs.turnMs : 0);
  }
  status();
  $('paintPalette').hidden = !w.boards[w.active].current.pieceColors;
  pressed('paintPalette', !standardPalette.has(m.profiles[w.active]));
  panel.render(skipQuick);
  if (paired()) solver.show();
  scheduleSave();
}
function move(action, original = false) {
  if (action === undefined) {
    notify('Try an off-axis unit or use the Turns tab.');
    return;
  }
  stop({ keepTurns: true });
  const w = work(),
    b = w.boards[0],
    old = b.current;
  w.active = 0;
  // Keep the same displayed name as the ring or button, even when the
  // position needs an original-frame ID for an equivalent turn.
  const text = typeof action === 'string' ? action : turns[action].name;
  if (typeof action === 'number' && !original) {
    w.cell = cells[turns[action].cell];
    action = turnFromDisplay(old, action);
  }
  commit(b, mode().turn(old, action), text);
  refresh(old, action);
}
function explorerSource() {
  if (!data) loadPackings();
  const w = data.explorer, position = w.boards[0].current;
  const base = data.settings.explorer;
  const style = standardPalette.has('explorer') ? base : paintedStyle(base, position);
  return { position, style, shapeRule: w.filter.shapeRule, selected: w.selected };
}
function openPainting({ groups, board, rotation, pieceColors }, selected, blend) {
  const pos = state(groups, 'Painted packing', board, rotation, null, pieceColors);
  if (!data) loadPackings();
  const w = data.explorer;
  startSession(w, [pos]);
  w.selected = selected;
  w.view = 'model';
  w.blend = blend;
  w.tab = 'pieces';
  standardPalette.delete('explorer');
  go('explorer');
}
function go(id, route = true) {
  if (id && !Object.hasOwn(modes, id)) return;
  stop();
  search.cancel();
  keys.clear();
  for (const v of views) {
    v.removeLabels();
    v.root.hidden = true;
  }
  game?.leave();
  if (painting) painter.leave();
  inGame = id === 'game';
  painting = id === 'paint';
  $('workspace').hidden = inGame || painting;
  $('game').hidden = !inGame;
  $('painter').hidden = $('paintActions').hidden = !painting;
  document.body.classList.toggle('gaming', inGame);
  document.body.classList.toggle('painting', painting);
  if (route) history.replaceState(null, '', '#' + id);
  if (painting) {
    $('mode').value = id;
    painter ??= painterUI({ notify, explorerSource, openPainting });
    painter.show();
    return;
  }
  if (inGame) {
    $('mode').value = id;
    game ??= gameUI({ notify, openSettings: () => settings.open() });
    game.show();
    return;
  }
  const reopening = !data && loadPackings();
  if (id) data.mode = id;
  $('mode').value = data.mode;
  if (reopening) generate(paired() ? 'both' : '0', true);
  else refresh();
}
$('mode').onchange = (ev) => {
  go(ev.target.value);
  ev.target.blur();
};
window.addEventListener('hashchange', () => go(location.hash.slice(1), false));
$('aTab').onclick = () => activate(0);
$('bTab').onclick = () => activate(1);
$('prev').onclick = () => {
  stop();
  loadEntry(work(), work().index - 1);
  refresh();
};
$('next').onclick = () => {
  stop();
  loadEntry(work(), work().index + 1);
  refresh();
};
$('pin').onclick = () => {
  demo.stop(false);
  work().pin = work().boards[0].current;
  refresh();
  notify('Pinned ' + work().pin.name);
};
$('swap').onclick = () => {
  stop();
  const w = work();
  if (paired()) {
    w.boards.reverse();
    w.active = 0;
  } else {
    const pin = w.pin;
    w.pin = w.boards[0].current;
    visit(w, [pin]);
  }
  refresh();
};
$('choose').onclick = () => {
  pause();
  choose();
};
$('random').onclick = () => generate(String(work().active));
$('pair').onclick = () => generate('both');
function generate(dest, boot = false) {
  stop();
  const w = work(),
    criteria = w.filter,
    both = dest === 'both',
    i = dest === '1' ? 1 : 0,
    other = w.boards[1 - i];
  const locked = boot ? [] : w.locked,
    shapeLocks = boot ? {} : w.shapeLocks;
  const locksByRule = boot ? {} : w.locksByRule;
  const request = { ...criteria, budget: data.settings.budget };
  const base =
    locked.length || Object.keys(shapeLocks).length
      ? w.boards[0].current.groups
      : criteria.family && !both
        ? paired()
          ? other.current.groups
          : w.pin.groups
        : null;
  const jobs = [() => ({ ...request, base, locked, shapeLocks })];
  if (both) jobs.push(([a]) => ({ ...request, base: a.groups }));
  function openPositions(positions) {
    if (boot) startSession(w, positions);
    else if (both) visit(w, positions);
    else replaceEndpoint(w, i, positions[0]);
    w.locked = locked;
    w.shapeLocks = shapeLocks;
    w.locksByRule = locksByRule;
    w.active = i;
    w.blend = Number(data.settings.startView === 'projection');
    w.view = 'model';
    refresh();
  }
  refresh();
  search.start(
    jobs,
    (results) => {
      openPositions(results.map((r) => generatedState(r, request.mode)));
      if (!boot)
        notify(
          (both ? 'Compatible pair' : 'Packing') +
            ' generated · ' +
            results.reduce((s, r) => s + r.nodes, 0).toLocaleString() +
            ' nodes',
        );
    },
    ({ status, reason }) => {
      const message = (status === 'provably_impossible' ? 'Impossible bag · ' : '') + reason;
      if (!boot || status === 'cancelled') return notify(message);
      // Keep the criteria for the next explicit search, even if the saved
      // filters couldn't produce a new puzzle at launch.
      let positions;
      try {
        positions = initialPositions(both);
      } catch {
        return notify(message);
      }
      openPositions(positions);
      notify(
        message +
          ' Opened a fresh physical ' +
          (both ? 'pair' : 'packing') +
          ' and kept your filters for the next search.',
      );
    },
  );
}
function foldTo(dest) {
  pause();
  const w = work(),
    from = w.blend;
  goal = dest;
  w.view = 'model';
  if (!animated() || from === dest) {
    w.blend = dest;
    refresh();
    return;
  }
  refresh();
  const start = performance.now(),
    duration = Math.max(120, Math.abs(dest - from) * data.settings.foldMs);
  function step(now) {
    const t = (now - start) / duration;
    // The cut, flight and docking stages each ease their own motion.
    w.blend = from + (dest - from) * Math.min(1, Math.max(0, t));
    if (t >= 1) {
      w.blend = dest;
      morph = 0;
      refresh();
      return;
    }
    syncProjection();
    draw();
    morph = requestAnimationFrame(step);
  }
  morph = requestAnimationFrame(step);
}
$('physical').onclick = () => foldTo(0);
$('keepView').onclick = () => {
  data.settings.keepView = !data.settings.keepView;
  syncProjection();
  scheduleSave();
};
function toggleLabels(i) {
  const style = data.settings[mode().profiles[i]];
  style.cellLabels = !style.cellLabels;
  syncProjection();
  if (!views[i].animation) views[i].draw();
  if (work().active === i && !$('view').hidden) settings.quick(mode().profiles[i]);
  scheduleSave();
}
$('cellLabels').onclick = () => toggleLabels(0);
$('targetLabels').onclick = () => toggleLabels(1);
$('projection').onclick = () => foldTo(1);
$('foldPlay').onclick = () =>
  morph ? pause() : foldTo(work().blend === 1 ? 0 : work().blend === 0 ? 1 : goal);
$('blend').oninput = () => {
  pause();
  work().blend = +$('blend').value / 1000;
  goal = work().blend === 1 ? 0 : 1;
  syncProjection();
  draw();
  scheduleSave();
};
$('explode').onclick = () => {
  pause();
  work().view = work().view === 'gallery' ? 'model' : 'gallery';
  refresh();
};
for (const id of ['layers', 'grid', 'fold', 'gallery'])
  $(id).onclick = () => {
    pause();
    work().view = id === 'layers' ? (work().blend > 0.5 ? 'grid' : 'fold') : id;
    refresh();
  };
for (const id of ['turn', 'orbit'])
  $(id).onclick = () => {
    data.settings.gesture = id;
    refresh();
  };
$('home').onclick = () => {
  if (demo.active()) {
    Object.assign(demo.camera(), cameras(data.settings.explorer));
    refresh();
    return;
  }
  const w = work();
  w.cameras = w.cameras.map((cam, i) =>
    i === w.active || data.settings.sync ? cameras(data.settings[mode().profiles[i]]) : cam,
  );
  panel.reset();
  refresh();
};
$('minus').onclick = () => zoom(1 / 1.12);
$('plus').onclick = () => zoom(1.12);
$('expand').onclick = () => {
  $('workspace').classList.toggle('large');
  $('expand').title = $('workspace').classList.contains('large') ? 'Exit large view' : 'Large view';
};
$('resetAll').onclick = () => {
  $('preferences').close();
  if (painting) return painter.reset();
  if (inGame) return game.views.reset();
  $('graphics').click();
};
$('graphics').onclick = () => {
  stop();
  const next = defaults();
  for (const k of ['explorer', 'start', 'target', 'quality', 'theme', 'dots']) data.settings[k] = next[k];
  resetCamera();
  panel.reset();
  refresh();
  notify('Graphics reset · positions preserved');
};
for (const id of ['undo', 'redo'])
  $(id).onclick = () => {
    stop();
    travel(work().boards[0], id === 'undo');
    work().active = 0;
    refresh();
  };
$('reset').onclick = () => {
  stop();
  const w = work(),
    b = w.boards[0];
  w.boards[0] = { ...board(b.initial), known: b.known };
  w.active = 0;
  refresh();
};
$('help').onclick = () => {
  pause();
  $('guide').showModal();
};
$('settings').onclick = () => {
  if (painting) return settings.open('completed');
  pause();
  settings.open();
};
for (const id of ['Models', 'Palette', 'Outlines']) {
  $(id.toLowerCase() + 'Button').onclick = () => {
    pause();
    settings.open(read().profile, id);
  };
}
$('appearance').onclick = () => {
  pause();
  settings.open(read().profile);
};
document.querySelectorAll('[data-close]').forEach((el) => (el.onclick = () => el.closest('dialog').close()));
function files() {
  pause();
  $('shapeExample').hidden = paired();
  const w = work(),
    list = $('recent');
  list.replaceChildren();
  $('fileTip').textContent =
    'Open a workspace to restore both modes, or a simulator or Rust packing to replace ' +
    mode().labels[w.active] +
    '.';
  for (let i = w.recent.length - 1; i >= 0; i--) {
    const el = document.createElement('button');
    el.textContent =
      (previousSession(w.recent[i]) ? 'Previous session · ' : demoStart(w.recent[i]) ? 'Demo start · ' : '') +
      w.recent[i].map((s) => s.name).join(' → ');
    el.setAttribute('aria-pressed', String(i === w.index));
    el.onclick = () => {
      stop();
      loadEntry(w, i);
      $('library').close();
      refresh();
    };
    list.append(el);
  }
  $('library').showModal();
}
$('files').onclick = $('history').onclick = files;
$('shapeExample').onclick = () => {
  stop();
  const w = work();
  visit(w, [shapeExample()]);
  w.selected = 0;
  w.blend = 0;
  w.view = 'model';
  w.tab = 'pieces';
  $('library').close();
  refresh();
  notify('Try Unfoldable on piece 05 for three shapes or 06 for a straight I.');
};
$('save').onclick = () => download('packing-studio-4d.json', data);
$('export').onclick = () => {
  const { w, s } = read();
  download('packing-4d.json', {
    format: 'fold-1',
    ...s,
    shapeRule: w.filter.shapeRule,
    selected: w.selected,
    projection: w.blend,
    pin: paired() ? w.boards[1 - w.active].current.groups : w.pin.groups,
    pinInterpretations: (paired() ? w.boards[1 - w.active].current : w.pin).interpretations,
  });
};
$('open').onclick = () => $('file').click();
$('file').onchange = async (ev) => {
  const file = ev.target.files[0];
  if (!file) return;
  try {
    const raw = JSON.parse(await file.text());
    if (raw.format === format) {
      const next = restore(raw);
      if (!confirm('Replace both workspaces and settings with this backup?')) return;
      stop();
      protectedSave = false;
      data = next;
      go(next.mode);
    } else {
      const { pos, pin, selected, blend, shapeRule } = legacy(raw);
      stop();
      const w = work();
      replaceEndpoint(w, w.active, pos);
      if (shapeRule) setShapeRule(w, shapeRule);
      w.blend = blend;
      w.selected = selected;
      if (pin) w.pin = pin;
      refresh();
    }
    $('library').close();
    notify('Opened ' + file.name);
  } catch (err) {
    $('fileTip').textContent = 'Could not open this file. ' + err.message;
  } finally {
    ev.target.value = '';
  }
};
window.addEventListener('keydown', (ev) => {
  if (
    document.querySelector('dialog[open]') ||
    !$('busy').hidden ||
    ev.defaultPrevented ||
    ev.isComposing ||
    ev.target.isContentEditable ||
    (ev.target !== $('gameWide') && /INPUT|SELECT|TEXTAREA/.test(ev.target.tagName))
  )
    return;
  if (inGame || painting) {
    (inGame ? game : painter).handle(ev);
    return;
  }
  if (keys.handle(ev)) {
    ev.preventDefault();
    return;
  }
  const k = ev.key.toLowerCase();
  if (ev.altKey || ((ev.metaKey || ev.ctrlKey) && !['z', 'y'].includes(k))) return;
  if (ev.repeat && !k.startsWith('arrow') && !ev.ctrlKey && !ev.metaKey) return;
  if (k === 'escape') {
    if (demo.active()) return demo.stop();
    const active = views[work().active];
    if (!active.labels?.clear() && !views.some((v) => v.labels?.clear()))
      $('workspace').classList.remove('large');
  }
  const key = {
    t: data.settings.gesture === 'turn' ? 'orbit' : 'turn',
    h: work().blend > 0.5 ? 'physical' : 'projection',
    '[': 'piecePrev',
    ']': 'pieceNext',
    home: 'home',
    z: ev.shiftKey ? 'redo' : 'undo',
    y: 'redo',
    '?': 'help',
  }[k];
  if (key) {
    ev.preventDefault();
    $(key).click();
  }
  if (k === 'arrowleft' || k === 'arrowright') {
    ev.preventDefault();
    const action = k === 'arrowleft' ? 'SlideLeft' : 'SlideRight';
    if (action in physical.states[work().boards[0].current.board]) move(action);
  }
});
window.addEventListener('pagehide', () => {
  if (inGame) game.views.flush();
  pause();
  save();
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    if (inGame) game.views.flush();
    if (demo.active()) demo.pause();
    else pause();
    save();
  }
});
const route = location.hash.slice(1);
go(Object.hasOwn(modes, route) ? route : '', false);
