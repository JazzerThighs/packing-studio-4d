import { $, optionList } from './icons.mjs';
import { keyboardLayouts } from './startup-defaults.mjs';
import { cells, signed } from '../core/moves.mjs';
import { heldGrip, isGripKey, keyboardMove, layoutFor } from '../core/keyboard.mjs';

// Use physical positions across layouts, falling back to the printed key
// for keyboards that omit KeyboardEvent.code.
function keyCode({ code, key }) {
  if (code && code !== 'Unidentified') return code;
  if (/^[a-z]$/i.test(key)) return 'Key' + key.toUpperCase();
  if (/^[123]$/.test(key)) return 'Digit' + key;
  return (
    {
      ' ': 'Space',
      '.': 'Period',
      ',': 'Comma',
      '/': 'Slash',
      ';': 'Semicolon',
      Shift: 'ShiftLeft',
      Alt: 'AltLeft',
    }[key] ?? key
  );
}

export function keyboard({ read, execute, preview, changeLayout, notify }) {
  const held = new Set();
  let lastLayout;
  // Game and Painter each keep their layout in their own settings.
  const selector = changeLayout ? $('keyboardLayout') : null;
  if (selector) {
    optionList(selector, keyboardLayouts);
    $('keyboardHelp').append($('keyGuide').content.cloneNode(true));
    $('keyboardGuide').append($('keyGuide').content.cloneNode(true));
  }
  const context = () => {
    const { w, settings } = read();
    const layout = layoutFor(settings.keyboard, w);
    const flipped = layout === 'physical' && w.cameras[0].physical[2][2] < -1e-8;
    return { layout, flipped, grip: heldGrip(layout, held, flipped) };
  };
  function update() {
    const { layout, grip } = context();
    const i = cells.indexOf(grip.cell);
    const title =
      i < 0 || grip.ambiguous
        ? ''
        : keyboardLayouts[layout] +
          ' · ' +
          grip.cell +
          ' ' +
          signed(i) +
          ' · ' +
          (layout === 'physical'
            ? [
                'I/K · J/L · O/U',
                'I/K · J/L · O/U',
                'J/L · 180°',
                'J/L · 180°',
                'O/U · 180°',
                'O/U · 180°',
                'I/K',
                'I/K',
              ][i]
            : [
                '',
                'Layer 1',
                'Middle layer',
                'Wide turn',
                'Layer 3',
                'Outer layers',
                'Layers 2–3',
                'Whole puzzle',
              ][grip.layers || 1]);
    preview(title ? i : null, title);
  }
  function clear() {
    if (!held.size) return;
    held.clear();
    update();
  }
  if (selector) selector.onchange = () => {
    clear();
    changeLayout(selector.value);
    // A native select otherwise consumes letters as type-ahead.
    selector.blur();
  };
  window.addEventListener('blur', clear);
  document.addEventListener('visibilitychange', clear);
  document.addEventListener('focusin', (e) => {
    if (e.target.closest('dialog, input, select, textarea, [contenteditable]')) clear();
  });
  window.addEventListener('keyup', (e) => {
    if (held.delete(keyCode(e))) update();
  });
  function handle(e) {
    const { layout, flipped, grip } = context();
    const key = keyCode(e);
    if (layout === 'off' || e.ctrlKey || e.metaKey || e.isComposing) return false;
    if (e.altKey && layout !== 'hyper') return false;
    if (e.shiftKey && layout === 'physical') return false;
    if (key === 'Escape' && held.size) {
      clear();
      return true;
    }
    if (
      key === 'Space' &&
      !held.size &&
      e.target.closest?.('button:focus-visible,summary:focus-visible,a:focus-visible')
    )
      return false;
    if (isGripKey(layout, key)) {
      if (!e.repeat) {
        held.add(key);
        update();
      }
      return true;
    }
    if (e.repeat) return key === 'Space';
    // The modifier may already be down when the puzzle regains focus.
    if (layout === 'hyper' || layout === 'rkt') {
      if (e.shiftKey) grip.layers |= 3;
      if (e.altKey) grip.layers |= 2;
    }
    const { w } = read();
    const command = keyboardMove(w.boards[0].current, layout, grip, key, flipped);
    if (!command) return false;
    if (command.error) notify(command.error);
    else execute(command);
    return true;
  }
  function sync() {
    const { settings } = read();
    if (selector) selector.value = settings.keyboard;
    const { layout } = context();
    if (layout !== lastLayout) {
      lastLayout = layout;
      clear();
    }
    if (selector) $('keyboardName').textContent = keyboardLayouts[layout];
  }
  return { handle, clear, sync };
}
