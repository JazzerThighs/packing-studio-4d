import { $, download, icon } from './icons.mjs';
import { puzzle as e } from '../core/geometry.mjs';
import { solve } from '../core/solve.mjs';
import {
  alignedFrame,
  turns,
  matchRotation,
  inverse,
  scramble,
  words,
  apply,
  inFrame,
} from '../core/moves.mjs';
import { board, commit } from '../core/workspace.mjs';

export function solverUI({ read, refresh, notify, playingFrame }) {
  let program = null,
    timer = 0;
  const show = () => {
    const { w, settings } = read(),
      [a, b] = w.boards;
    const compatible = e.compare(a.current.groups, b.current.groups, settings.labels);
    const matched = compatible.ok && matchRotation(a.current.groups, b.current.groups, settings.labels) >= 0;
    $('match').textContent = matched
      ? 'Solved'
      : compatible.ok
        ? 'Same family'
        : 'Compare only · ' + compatible.reason;
    $('match').classList.toggle('warn', !compatible.ok);
    $('solve').disabled = !compatible.ok || matched;
    $('solve').innerHTML =
      icon(timer ? 'pause' : 'play') + (timer ? 'Pause' : program ? 'Resume' : 'Demonstrate');
    $('playback').hidden = !program;
    if (program) progress();
  };
  function progress() {
    const { path, index } = program;
    $('seek').max = path.length;
    $('seek').value = index;
    $('progress').textContent = index + ' / ' + path.length;
    $('progress').title =
      index < path.length ? 'Next · ' + turns[inFrame(path[index], program.start.rotation)].name : 'Solved';
    $('nextTurn').textContent =
      index < path.length ? turns[inFrame(path[index], program.start.rotation)].name : '✓';
    $('stepBack').disabled = !index;
    $('stepNext').disabled = index === path.length;
  }
  function stop(reset = true) {
    if (!reset && timer && program.index === program.path.length) alignEnd();
    clearTimeout(timer);
    timer = 0;
    if (reset) program = null;
  }
  function alignEnd() {
    // Whole rotations and layout changes are view changes. Finish on the
    // target's physical scaffold, even if the solver needed a rotated goal.
    const { w, settings } = read(),
      b = w.boards[0],
      { rotation, target } = program;
    const frame = alignedFrame(rotation, target.rotation);
    b.current = { ...b.current, board: target.board, rotation: frame };
    if (w.filter.shapeRule === 'unfoldable') {
      // With Match IDs off, the same placement can belong to a different
      // piece at the goal. Transfer the target reading by position.
      const keys = e.remap(target.groups, e.rotations[rotation]).map(e.key);
      b.current.interpretations = b.current.groups.map(
        (g) => target.interpretations?.[keys.indexOf(e.key(g))] ?? null,
      );
    }
    if (settings.sync) w.cameras[0] = structuredClone(w.cameras[1]);
  }
  function seek(index) {
    if (!program) return;
    stop(false);
    const { w } = read(),
      { path, start, baseline } = program;
    const b = w.boards[0];
    b.current = start;
    b.moves = baseline.moves;
    b.undo = baseline.undo.slice();
    b.redo = [];
    for (let i = 0; i < index; i++) step(b, path[i]);
    program.index = index;
    if (index === path.length) alignEnd();
    refresh();
  }
  function step(b, id) {
    const pos = b.current;
    commit(b, apply(pos, id), turns[inFrame(id, pos.rotation)].name);
  }
  function schedule(delay, frame) {
    const id = setTimeout(async () => {
      if (frame) await frame;
      // Pause, seek or a new solution may have superseded this frame.
      if (timer === id) tick();
    }, delay);
    timer = id;
  }
  async function tick() {
    const { w, settings } = read(),
      b = w.boards[0],
      old = b.current;
    const id = program.path[program.index++];
    step(b, id);
    progress();
    const delay = settings.playMs;
    const frame = playingFrame(old, id, delay);
    if (program.index === program.path.length) {
      const pending = timer;
      if (frame) await frame;
      if (timer !== pending) return;
      stop(false);
      refresh();
      notify('Verified path complete · ' + program.path.length + ' turns');
      return;
    }
    schedule(delay, frame);
  }
  function start() {
    const { w, settings } = read(),
      [a, b] = w.boards;
    if (timer) {
      stop(false);
      refresh();
      return;
    }
    try {
      if (!program) {
        const result = solve(a.current.groups, b.current.groups, { labels: settings.labels, known: a.known });
        if (!result.path.length) {
          refresh();
          return;
        }
        program = {
          ...result,
          start: a.current,
          target: b.current,
          index: 0,
          labels: settings.labels,
          baseline: { moves: a.moves, undo: a.undo.slice() },
        };
      }
      w.active = 0;
      schedule(settings.playMs);
      refresh();
    } catch (err) {
      notify(err.message);
    }
  }
  $('solve').onclick = start;
  $('stepBack').onclick = () => seek(program.index - 1);
  $('stepNext').onclick = () => seek(program.index + 1);
  $('seek').oninput = () => seek(+$('seek').value);
  $('scramble').onclick = () => {
    stop();
    const { w } = read(),
      target = w.boards[1].current,
      seq = scramble();
    const a = board({ ...target, name: 'Scramble', groups: words(target.groups, seq) });
    a.known = inverse(seq);
    w.boards[0] = a;
    w.active = 0;
    refresh();
  };
  $('pathSave').onclick = () => {
    const { start, target, path, rotation, labels } = program;
    download('solution-4d.json', {
      format: 'packing-path/1',
      groups: start.groups,
      target: target.groups,
      shapeRule: read().w.filter.shapeRule,
      interpretations: start.interpretations,
      targetInterpretations: target.interpretations,
      matchIDs: labels,
      targetRotation: rotation,
      frame: 'original',
      turns: path.map((id) => turns[id].name),
      ids: path,
    });
  };
  return { show, stop, playing: () => !!timer };
}
