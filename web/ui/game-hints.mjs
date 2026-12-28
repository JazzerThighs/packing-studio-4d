import { gameTurns } from '../core/game/turns.mjs';
import { $ } from './icons.mjs';

export function gameHints({ read, show, notify }) {
  const button = $('gameHint');
  let worker, job = 0, failed = false, last, hints = [], index = -1;
  button.onclick = () => {
    if (!hints.length || read() !== last) return;
    index = (index + 1) % hints.length;
    show(gameTurns[hints[index].id]);
    button.querySelector('span').textContent = (index + 1) + ' / ' + hints.length + ' · ' +
      gameTurns[hints[index].id].name;
  };
  function mark(button, id) {
    const hint = hints.find((h) => h.id === id);
    button.classList.toggle('winning', !!hint);
    button.title = gameTurns[id].name + (!hint ? '' : hint.locks
      ? ' · ' + hint.locks + (hint.locks === 1 ? ' lock' : ' locks') + ' · +' + hint.points
      : ' · ' + hint.choices + ' placement choices');
  }
  function publish(rows) {
    hints = rows;
    index = -1;
    button.hidden = !rows.length;
    button.querySelector('span').textContent = rows.length === 1 ? 'Show 1 winning turn' :
      'Show winning turns · ' + rows.length;
    for (const plane of $('gamePlanes').children) {
      if (plane.disabled) plane.classList.remove('winning');
      else mark(plane, Number(plane.dataset.turn));
    }
  }
  function leave() {
    job++;
    worker?.terminate();
    last = worker = null;
    publish([]);
  }
  function failure() {
    leave();
    failed = true;
    notify('One-turn hints are unavailable. You can keep playing.');
  }
  function update(enabled, choices) {
    const session = read();
    if (!enabled || session.pending || session.state.over || (session.state.fallback && choices.length) || failed) {
      if (last) {
        last = null;
        worker?.postMessage({ job: ++job });
        publish([]);
      }
      return;
    }
    if (last === session) return;
    last = session;
    publish([]);
    try {
      if (!worker) {
        worker = new Worker(new URL('../hints.worker.mjs', import.meta.url), { type: 'module' });
        worker.onerror = failure;
        worker.onmessage = ({ data }) => {
          if (data.job === job && data.revision === read().revision && last === read()) publish(data.hints);
        };
      }
      worker.postMessage({ job: ++job, revision: session.revision, state: session.state,
        previous: choices.map((row) => row.key) });
    } catch { failure(); }
  }
  return { update, leave, mark, at: (id) => hints.find((row) => row.id === id) };
}
