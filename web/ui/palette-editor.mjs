import { palettes, offset, names, gameNames, gameLetters, gameColors, pieceSlot } from './startup-defaults.mjs';
import { closest, darkText, wheel, maximize, lab } from './oklab.mjs';
import { label as number } from './icons.mjs';

const hexPattern = /^#[\da-f]{6}$/i;
export function paletteEditor(key, profiles, settings, onChange, state = {}) {
  const style = profiles[key];
  const count = style.colors.length;
  const label = profiles.active ? (i) => gameLetters[i] : number;
  const colorId = (i) => offset[key] + 100 + pieceSlot(key, i);
  const panel = document.createElement('section');
  panel.className = 'paletteEditor';
  panel.id = 'paletteEditor';
  panel.innerHTML = `
  <div class="paletteGrid" aria-label="Piece colors"></div>
  <div class="palettePick">
   <b class="number"></b>
   <input type="color" aria-label="Edit selected color" id="colorWell">
   <input class="hex" type="text" aria-label="Hex color" maxlength="7" spellcheck="false">
   <label class="check"><input id="keepColor" type="checkbox">Keep color</label>
   <button class="small" id="undoPalette">Undo</button>
  </div>
  <div class="pairInfo" aria-live="polite"></div>
  <div class="paletteOptions"></div>
  <div class="actions">
    <button id="evenPalette">Even spacing</button>
    <button id="contrastPalette" class="primary">Maximize contrast</button>
  </div>
  <p>Even spacing uses ${360 / count}° hue steps. Maximize contrast varies lightness and chroma to separate the closest pair in OKLab. Kept colors stay in place.</p>
  <div class="paletteSources"><span>Copy piece colors from</span></div>`;
  const el = (s) => panel.querySelector(s),
    well = el('#colorWell'),
    hex = el('.hex'),
    keep = el('#keepColor');
  const undo = el('#undoPalette'),
    history = state.history ??= [];
  let index = state.index ?? 0;
  const colors = (source = style) =>
    source.palette === 'custom'
      ? source.colors
      : Array.from({ length: count }, (_, i) => {
          const preset = palettes[source.palette];
          return preset[i % preset.length];
        });
  const buttons = Array.from({ length: count }, (_, i) => {
    const b = document.createElement('button');
    b.id = 'setting-' + colorId(i);
    b.textContent = label(i);
    b.onclick = () => {
      state.index = index = i;
      render();
    };
    el('.paletteGrid').append(b);
    return b;
  });
  function render() {
    const list = colors(),
      { pair, distance } = closest(list);
    buttons.forEach((b, i) => {
      b.style.setProperty('--swatch', list[i]);
      b.style.color = darkText(list[i]) ? '#101416' : '#fff';
      b.dataset.keep = style.keepColors[i];
      b.setAttribute('aria-pressed', String(i === index));
      b.title = 'Piece ' + label(i) + ' · ' + list[i] + ' · ID ' + colorId(i);
      b.setAttribute('aria-label', b.title + (style.keepColors[i] ? ' · Kept' : ''));
    });
    el('.number').textContent = label(index);
    well.value = hex.value = list[index];
    keep.checked = style.keepColors[index];
    const [L, a, b] = lab(list[index]);
    el('.pairInfo').textContent =
      'Closest pair ' +
      pair.map(label).join(' / ') +
      ' · ΔE OK ' +
      distance.toFixed(3) +
      '   ·   ' +
      label(index) +
      ' in OKLab (' +
      [L, a, b].map((v) => v.toFixed(3)).join(', ') +
      ')';
    undo.disabled = !history.length;
    for (const b of panel.querySelectorAll('.actions button,.paletteSources button'))
      b.disabled = style.keepColors.every(Boolean);
  }
  function remember() {
    history.push({ palette: style.palette, colorBy: style.colorBy, colors: style.colors.slice() });
    if (history.length > 20) history.shift();
  }
  function apply(list) {
    style.colors = list;
    style.palette = 'custom';
    style.colorBy = 'piece';
    render();
    onChange();
  }
  function edit(value, start = true) {
    const list = colors().slice();
    if (!hexPattern.test(value) || list[index] === value) return false;
    if (start) remember();
    list[index] = value.toLowerCase();
    apply(list);
    return true;
  }
  // Preview every color while the picker is open. One drag uses one Undo.
  let picking = false;
  well.oninput = () => { if (edit(well.value, !picking)) picking = true; };
  well.onchange = () => { edit(well.value, !picking); picking = false; };
  well.onblur = () => { picking = false; };
  hex.onchange = () => {
    edit(hex.value.trim());
    render();
  };
  hex.onkeydown = (e) => {
    if (e.key === 'Enter') hex.blur();
  };
  keep.onchange = () => {
    style.keepColors[index] = keep.checked;
    render();
    onChange();
  };
  undo.onclick = () => {
    Object.assign(style, history.pop());
    render();
    onChange();
  };
  el('.paletteOptions').append(...settings);
  function replaceUnlocked(list) {
    remember();
    const old = colors();
    apply(list.map((color, i) => (style.keepColors[i] ? old[i] : color)));
  }
  if (profiles.active) {
    const reference = document.createElement('button');
    reference.className = 'small';
    reference.textContent = 'Standard';
    reference.onclick = () => replaceUnlocked(gameLetters.map((letter) => gameColors[letter]));
    el('.paletteSources').append(reference);
  }
  for (const [id, name] of Object.entries(profiles.active ? gameNames : names)) {
    if (id === key) continue;
    const button = document.createElement('button');
    button.className = 'small';
    button.textContent = name;
    button.dataset.source = id;
    button.onclick = () => replaceUnlocked(colors(profiles[id]));
    el('.paletteSources').append(button);
  }
  el('#evenPalette').onclick = () => replaceUnlocked(wheel(style, count));
  el('#contrastPalette').onclick = () => {
    remember();
    apply(maximize(colors(), style.keepColors, { ...style, spread: style.spreadL }));
  };
  render();
  return panel;
}
