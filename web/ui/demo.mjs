import { $, label } from './icons.mjs';
import { shapes, checkCriteria } from '../core/criteria.mjs';
import { apply, inFrame, turns } from '../core/moves.mjs';
import { physicalStep } from '../core/physical-controls.mjs';
import { commit, demoHistory, withInterpretation } from '../core/workspace.mjs';
import { spinCamera, rad } from '../view/geometry.mjs';

const phases = {
  search: 'Finding a family match…',
  plan: 'Verifying turns…',
  route: 'Planning gyros and fin moves…',
  complete: 'Packing complete',
};
const physicalLabels = {
  Flip: 'Flip fins',
  SlideLeft: 'Slide fins left',
  SlideRight: 'Slide fins right',
  Transfer: 'Move outer slice',
};
function describe(action) {
  return physicalLabels[action] ?? action.replace('-180', ' · 180°').replace('-', ' · ');
}

// Presentation is transient. The player's camera, locks, pin, filter,
// selected piece and focus mode never have to be replaced in storage.
export function explorerDemo({
  read,
  notify,
  prepare,
  refresh,
  draw,
  interrupt,
  playingFrame,
  animated,
  scheduleSave,
  canvas,
}) {
  let run = null,
    serial = 0;
  function controls() {
    $('demoBar').hidden = !run;
    $('demo').hidden = !!run || read().paired;
    $('demoPause').textContent = run?.paused ? 'Resume' : 'Pause';
    if (!run) return;
    $('demoHighlight').setAttribute('aria-pressed', String(run.settings.demoHighlight));
    const { current, completed, phase, paused } = run;
    const text =
      phase === 'playing' ? 'Piece ' + label(current.owner) + ' · ' + shapes[current.kind] : phases[phase];
    $('demoPiece').textContent = (paused ? 'Paused · ' : '') + text;
    $('demoAction').textContent = run.action ?? (run.physicalView ? 'Physical moves' : '4D moves');
    $('demoProgress').textContent = completed.size + '/20 placed';
    $('demoMeter').value = completed.size;
  }
  function halt() {
    clearTimeout(run.timer);
    cancelAnimationFrame(run.spin);
    run.epoch = ++serial;
    interrupt();
  }
  function stop(redraw = true) {
    if (!run) return;
    halt();
    run.worker?.terminate();
    run = null;
    controls();
    if (redraw) refresh();
  }
  function fail(message) {
    stop();
    notify(message);
  }
  function later(next, delay, frame) {
    const epoch = run.epoch;
    run.next = next;
    run.timer = setTimeout(async () => {
      // A slow frame may outlast the speed setting. Do not skip its landing.
      if (frame) await frame;
      if (run?.epoch !== epoch || run.paused) return;
      if (run.w !== read().w || run.board !== run.w.boards[0] || run.board.current !== run.expected) {
        stop();
        return;
      }
      next();
    }, delay);
  }
  function rotate() {
    const epoch = run.epoch;
    const speed = run.settings.demoSpin * rad;
    run.spinning = !!speed && animated();
    if (!run.spinning) return;
    let previous = performance.now();
    const tick = (now) => {
      if (run?.epoch !== epoch || run.paused) return;
      const angle = (speed * Math.min(80, now - previous)) / 1000;
      previous = now;
      const camera = run.cam;
      const { clientWidth, clientHeight } = canvas();
      if (clientWidth && clientHeight) {
        if (run.w.blend < 1) camera.physical = spinCamera(camera.physical, clientWidth, clientHeight, angle);
        if (run.w.blend > 0) camera.hyper = spinCamera(camera.hyper, clientWidth, clientHeight, angle);
      }
      draw();
      run.spin = requestAnimationFrame(tick);
    };
    run.spin = requestAnimationFrame(tick);
  }
  function pause() {
    if (!run || run.paused) return;
    run.paused = true;
    halt();
    if (['search', 'plan', 'route'].includes(run.phase)) {
      run.worker?.terminate();
      run.worker = null;
      run.next = find;
    }
    controls();
    refresh();
  }
  function resume() {
    if (!run?.paused) return;
    run.paused = false;
    controls();
    rotate();
    later(run.next, 120);
  }
  function find() {
    const s = run;
    s.phase = 'search';
    s.action = null;
    s.current = null;
    s.completed.clear();
    controls();
    refresh();
    const id = (s.epoch = ++serial);
    cancelAnimationFrame(s.spin);
    rotate();
    try {
      s.worker ??= new Worker(new URL('../demo.worker.mjs', import.meta.url), { type: 'module' });
      s.worker.onerror = (event) => {
        if (run?.epoch === id) fail(event.message || 'Could not start the Demo worker.');
      };
      s.worker.onmessage = ({ data }) => {
        if (run?.epoch !== id || data.id !== id || s.paused) return;
        if (data.progress) {
          if (data.progress.phase !== s.phase) {
            s.phase = data.progress.phase;
            controls();
          }
          return;
        }
        if (data.status !== 'found') return fail(data.reason);
        if (s.board.current !== s.expected || read().w !== s.w) return stop();
        s.target = data;
        s.phase = 'playing';
        nextPiece();
      };
      s.worker.postMessage({
        id,
        source: s.expected,
        physicalView: s.physicalView,
        filter: s.filter,
        budget: read().settings.budget,
        selected: s.w.selected,
      });
    } catch (err) {
      fail(err.message);
    }
  }
  function nextPiece() {
    const s = run;
    s.current = s.target.stages[s.completed.size];
    s.index = 0;
    s.action = null;
    controls();
    refresh();
    later(step, Math.max(220, read().settings.demoMs));
  }
  function step() {
    const s = run,
      b = s.board,
      stage = s.current;
    const delay = read().settings.demoMs;
    if (s.index < stage.path.length) {
      const action = stage.path[s.index++],
        old = b.current;
      let next, name;
      try {
        if (s.physicalView) {
          next = physicalStep(old, action);
          name = action;
        } else {
          next = apply(old, action);
          name = turns[inFrame(action, old.rotation)].name;
        }
      } catch (error) {
        return fail(error.message);
      }
      s.origin ??= demoHistory(s.w);
      commit(b, next, name);
      s.expected = b.current;
      s.action = s.physicalView ? describe(action) : name;
      $('demoAction').textContent = s.action;
      later(step, delay, playingFrame(old, action, delay));
      return;
    }
    if (s.filter.shapeRule === 'unfoldable') {
      s.origin ??= demoHistory(s.w);
      b.current = withInterpretation(b.current, stage.owner, stage.kind);
      s.expected = b.current;
    }
    s.completed.add(stage.owner);
    s.current = null;
    if (s.completed.size === 20) {
      const { name, board, rotation } = s.target;
      if (s.physicalView) {
        // All final regrips must have been performed on the puzzle.
        if (b.current.board !== board || b.current.rotation !== rotation)
          return fail('Demo stopped before the final physical layout.');
        b.current = { ...b.current, name };
      } else b.current = { ...b.current, name, board, rotation };
      s.expected = b.current;
      demoHistory(s.w, s.origin);
      s.phase = 'complete';
      s.action = null;
      controls();
      refresh();
      later(find, Math.max(1400, delay));
    } else {
      s.current = stage;
      refresh();
      later(nextPiece, Math.max(200, delay));
    }
  }
  function start() {
    const { w, paired, settings } = read();
    if (run || paired) return;
    const check = checkCriteria(w.filter.ranges, w.filter.shapeRule, w.filter.mode);
    if (check.status !== 'not_proven_impossible') return notify('Demo · ' + check.reason);
    prepare();
    run = {
      w,
      settings,
      board: w.boards[0],
      expected: w.boards[0].current,
      cam: structuredClone(w.cameras[0]),
      filter: structuredClone(w.filter),
      // Follow the same midpoint as the automatic keyboard layout. The
      // player may choose any search space or keyboard independently.
      physicalView: w.blend < 0.5,
      completed: new Set(),
      paused: false,
    };
    find();
  }
  $('demo').onclick = start;
  $('demoHighlight').onclick = () => {
    if (!run) return;
    run.settings.demoHighlight = !run.settings.demoHighlight;
    controls();
    draw();
    scheduleSave();
  };
  $('demoStop').onclick = () => stop();
  $('demoPause').onclick = () => (run?.paused ? resume() : pause());
  return {
    stop,
    pause,
    controls,
    active: () => !!run,
    camera: () => run?.cam,
    presentation: () =>
      run && {
        owner: run.current?.owner,
        highlight: run.settings.demoHighlight,
        phase: run.phase,
        spinning: run.spinning,
      },
  };
}
