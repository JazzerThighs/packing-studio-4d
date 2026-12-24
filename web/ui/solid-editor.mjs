import { label, optionList } from './icons.mjs';
import { names, offset } from './startup-defaults.mjs';
import { solids, solidDefaults } from '../view/solids.mjs';
import { camera } from '../view/geometry.mjs';
import { paint } from '../view/paint.mjs';

export function solidEditor(key, settings, change) {
  const root = document.createElement('section'),
    style = settings[key];
  root.className = 'solidEditor';
  root.innerHTML = `
    <h3>Piece models</h3>
    <p class="settingNote">Choose a piece, then assign a model. All four units keep that model through turns and splits.</p>
    <div class="solidGrid"></div>
    <label><span></span><select id="solidChoice"></select></label>
    <div class="solidActions">
      <button type="button" id="solidAll">Use for all 20</button>
      <button type="button" id="solidReset">Reset models</button>
    </div>
    <div class="solidActions">
      <button type="button" id="solidCopy">Copy models from</button>
      <select aria-label="Copy models from profile"></select>
    </div>`;
  const grid = root.querySelector('.solidGrid'),
    choice = root.querySelector('#solidChoice'),
    source = root.querySelector('.solidActions select'),
    title = root.querySelector('label span');
  const groups = new Map();
  for (const { id, name, group } of Object.values(solids)) {
    if (!groups.has(group)) {
      const el = document.createElement('optgroup');
      el.label = group;
      groups.set(group, el);
      choice.append(el);
    }
    groups.get(group).append(new Option(name, id));
  }
  optionList(source, Object.fromEntries(Object.entries(names).filter(([name]) => key !== name)));
  let selected = 0;
  const tiles = style.solids.map((_, i) => {
    const button = document.createElement('button'),
      canvas = document.createElement('canvas');
    button.type = 'button';
    button.id = 'setting-' + (offset[key] + 70 + i);
    button.append(canvas, label(i));
    button.onclick = () => select(i);
    grid.append(button);
    return { button, canvas };
  });
  function select(i) {
    selected = i;
    title.textContent = 'Piece ' + label(i) + ' · ID ' + (offset[key] + 70 + i);
    choice.value = style.solids[i];
    tiles.forEach(({ button }, j) => button.setAttribute('aria-pressed', String(i === j)));
  }
  let frame;
  function draw() {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      if (!root.isConnected || !root.offsetWidth) return;
      const preview = { ...style, modelShape: 'solids', outlineWhole: false, outlineFragments: false };
      tiles.forEach(({ button, canvas }, owner) => {
        const item = { pos: [0, 0, 0], j: 0, owner };
        button.title =
          'Piece ' +
          label(owner) +
          ' · ' +
          solids[style.solids[owner]].name +
          ' · ID ' +
          (offset[key] + 70 + owner);
        button.setAttribute('aria-label', button.title);
        paint(canvas, camera(), [item], [], { style: preview, mini: true, selected: owner });
      });
    });
  }
  function update(ids) {
    style.solids = [...ids];
    select(selected);
    draw();
    change();
  }
  choice.onchange = () => {
    style.solids[selected] = choice.value;
    draw();
    change();
  };
  root.querySelector('#solidAll').onclick = () => update(Array(20).fill(choice.value));
  root.querySelector('#solidReset').onclick = () => update(solidDefaults);
  root.querySelector('#solidCopy').onclick = () => update(settings[source.value].solids);
  select(0);
  return { root, draw };
}
