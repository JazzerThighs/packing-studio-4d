import { $ } from './icons.mjs';
import { cells } from '../core/moves.mjs';
import { orbitCamera, smartcubeCell, smartcubeMove } from '../core/smartcube-moves.mjs';
import { createCellController } from '../input/cell-controller.mjs';

// A single live controller follows the editable board. The connection and
// the diagnostic processor continue receiving samples inside Settings.
export function smartcubePlayer(cube, target, notify) {
  const badge = $('cubeSelection');
  let controller, phase, highlighted, armedState;
  function current() {
    if (document.hidden || !$('busy').hidden || document.querySelector('dialog[open]')) return;
    const t = target();
    if (
      !t ||
      !t.views.length ||
      (t.blend !== 0 && t.blend !== 1) ||
      t.views.some((v) => v.grab || v.drag || v.grip != null)
    )
      return;
    return t;
  }
  function release(animate = true) {
    highlighted?.releaseCube(animate);
    highlighted = armedState = null;
  }
  function select(cell, direction) {
    release();
    badge.hidden = !cell;
    if (!cell) {
      // Game unmounts both field panels when leaving the workspace.
      document.body.append(badge);
      return;
    }
    const t = current();
    highlighted = t.views[0];
    armedState = t.revision ?? t.state;
    highlighted.selectCube(cells.indexOf(cell));
    badge.querySelector('span').textContent = direction + ' ×';
    const name = direction === cell ? cell : direction + ' in view (' + cell + ' on the puzzle)';
    badge.title = 'Cancel ' + name + ' (Esc)';
    badge.setAttribute('aria-label', 'Cancel smartcube selection of ' + name);
    highlighted.root.append(badge);
  }
  function cancel() {
    controller?.reset(cube.read().pose);
  }
  function interrupt() {
    release(false);
    cancel();
  }
  function restart() {
    interrupt();
    controller = null;
    if (
      phase !== 'ready' ||
      !cube.controls.settings.controlPuzzle ||
      document.hidden ||
      document.querySelector('dialog[open]')
    )
      return;
    controller = createCellController({
      settings: cube.controls.settings,
      resolveCell: (direction) => smartcubeCell(current(), direction),
      select,
      preview: (pose, ready) => highlighted?.followCube(pose, ready),
      available() {
        const t = current();
        return !!t && (!armedState || armedState === (t.revision ?? t.state));
      },
      orbit(delta) {
        const t = current();
        for (const camera of t.cameras ?? [t.cam]) orbitCamera(camera, t.blend, delta);
        for (const view of t.views) view.invalidate();
        t.save?.();
      },
      execute(input, endpoint) {
        const t = current();
        const command = smartcubeMove(t, input);
        if (command.error) return notify(command.error);
        // Only a successful synchronous workspace refresh consumes this.
        // A paired slice uses the ordinary middle-layer animation instead.
        if (!endpoint) release();
        else if (highlighted.cubePreview) highlighted.cubePreview.accepted = { endpoint, command };
        t.execute(command);
      },
    });
    cancel();
  }
  cube.watch((state) => {
    if (phase === state.phase) return;
    phase = state.phase;
    restart();
  });
  cube.subscribe((event) => controller?.push(event));

  // Opening a dialog or leaving a page also cancels delayed face and
  // slice decisions if the device stops sending packets altogether.
  const dialogs = new MutationObserver(restart);
  for (const el of document.querySelectorAll('dialog')) dialogs.observe(el, { attributeFilter: ['open'] });
  dialogs.observe($('busy'), { attributeFilter: ['hidden'] });
  document.addEventListener('visibilitychange', restart);
  window.addEventListener('blur', interrupt);
  badge.onclick = cancel;
  window.addEventListener(
    'keydown',
    (e) => {
      if (!controller?.armed || e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        cancel();
      } else if (e.key !== 'Tab') interrupt();
    },
    true,
  );
  document.addEventListener(
    'pointerdown',
    (e) => {
      if (controller?.armed && !badge.contains(e.target)) interrupt();
    },
    true,
  );
  return { cancel: interrupt };
}
