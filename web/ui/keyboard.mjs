import { $, optionList } from './icons.mjs';
import { keyboardLayouts } from './startup-defaults.mjs';
import { cells, signed } from '../core/moves.mjs';
import { heldGrip, isGripKey, keyboardMove, layoutFor, supportsLayers, twistKeys } from '../core/keyboard.mjs';
import { physicalTwist } from '../core/physical-controls.mjs';

function physicalHint(cell, unrestricted) {
  const keys = [];
  for (const pair of ['I/K', 'J/L', 'O/U']) {
    const action = physicalTwist(cell, twistKeys['Key' + pair[0]], unrestricted);
    if (action != null) keys.push(pair);
    if (action === cell + '-180') keys.push('180°');
  }
  return keys.join(' · ');
}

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
  let lastLayout, lastUnrestricted;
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
    return { layout, flipped, grip: heldGrip(layout, held, flipped), unrestricted: settings.unrestrictedTurns };
  };
  function update() {
    const { layout, grip, unrestricted } = context();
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
          (layout === 'physical' && !grip.layers
            ? physicalHint(grip.cell, unrestricted)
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
    const { layout, flipped, grip, unrestricted } = context();
    const key = keyCode(e);
    if (layout === 'off' || e.ctrlKey || e.metaKey || e.isComposing) return false;
    const layers = supportsLayers(layout, unrestricted);
    if (e.altKey && (!layers || layout === 'rkt')) return false;
    if (e.shiftKey && !layers) return false;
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
    if (isGripKey(layout, key, unrestricted)) {
      if (!e.repeat) {
        held.add(key);
        update();
      }
      return true;
    }
    if (e.repeat) return key === 'Space';
    // The modifier may already be down when the puzzle regains focus.
    if (layers) {
      if (e.shiftKey) grip.layers |= 3;
      if (e.altKey) grip.layers |= 2;
    }
    const { w } = read();
    const command = keyboardMove(w.boards[0].current, layout, grip, key, flipped, unrestricted);
    if (!command) return false;
    if (command.error) notify(command.error);
    else execute(command);
    return true;
  }
  function sync() {
    const { settings } = read();
    if (selector) selector.value = settings.keyboard;
    const { layout } = context();
    if (layout !== lastLayout || settings.unrestrictedTurns !== lastUnrestricted) {
      lastLayout = layout;
      lastUnrestricted = settings.unrestrictedTurns;
      clear();
    }
    if (selector) $('keyboardName').textContent = keyboardLayouts[layout];
  }
  return { handle, clear, sync };
}
