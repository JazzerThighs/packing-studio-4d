import { label as number, optionList } from './icons.mjs';
import { names, gameNames, gameLetters, offset, looseOffset, pieceStyle, pieceSlot } from './startup-defaults.mjs';
import { solids, solidDefaults } from '../view/solids.mjs';
import { camera } from '../view/geometry.mjs';
import { paint } from '../view/paint.mjs';
import { painterNames } from './painter-settings.mjs';

export function solidEditor(key, settings, change, loose = false, paintColors, state = {}) {
  const root = document.createElement('section'),
    profile = settings[key],
    style = loose ? profile.looseStyle : profile,
    firstID = offset[key] + (loose ? looseOffset : 0) + 70;
  const id = (name) => (loose ? 'loose-' + name : name);
  const count = style.solids.length;
  const label = settings.active ? (i) => gameLetters[i] : number;
  const modelId = (i) => firstID + pieceSlot(key, i);
  root.className = 'solidEditor';
  root.innerHTML = `
    <h3>Piece models</h3>
    <p class="settingNote">Choose a piece to assign a model to its units.</p>
    <div class="solidGrid"></div>
    <label><span></span><select id="${id('solidChoice')}"></select></label>
    <div class="solidActions">
      <button type="button" id="${id('solidAll')}">Use for all ${count}</button>
      <button type="button" id="${id('solidReset')}">Reset models</button>
    </div>
    <div class="solidActions">
      <button type="button" id="${id('solidCopy')}">Copy models from</button>
      <select aria-label="Copy models from profile"></select>
    </div>`;
  const grid = root.querySelector('.solidGrid'),
    choice = root.querySelector('label select'),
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
  const sources = paintColors ? painterNames : settings.active ? gameNames : names;
  optionList(source, Object.fromEntries(Object.entries(sources).filter(([name]) => key !== name && name !== 'empty')));
  let selected = 0;
  const tiles = style.solids.map((_, i) => {
    const button = document.createElement('button'),
      canvas = document.createElement('canvas');
    button.type = 'button';
    button.id = 'setting-' + modelId(i);
    button.append(canvas, label(i));
    button.onclick = () => select(i);
    grid.append(button);
    return { button, canvas };
  });
  function select(i) {
    state.selected = selected = i;
    title.textContent = 'Piece ' + label(i) + ' · ID ' + modelId(i);
    choice.value = style.solids[i];
    tiles.forEach(({ button }, j) => button.setAttribute('aria-pressed', String(i === j)));
  }
  let frame;
  function draw() {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      if (!root.isConnected || !root.offsetWidth) return;
      const preview = {
        ...profile,
        ...style,
        ...(paintColors ? { palette: 'custom', colors: paintColors } : {}),
        separateLoose: false,
        modelShape: 'solids',
        outlineWhole: false,
        outlineFragments: false,
      };
      tiles.forEach(({ button, canvas }, owner) => {
        const item = { pos: [0, 0, 0], j: 0, owner };
        button.title =
          'Piece ' + label(owner) + ' · ' + solids[style.solids[owner]].name + ' · ID ' + modelId(owner);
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
  root.querySelector('#' + id('solidAll')).onclick = () => update(Array(count).fill(choice.value));
  root.querySelector('#' + id('solidReset')).onclick = () =>
    update(style.solids.map((_, i) => key === 'active' ? 'sphere' : solidDefaults[pieceSlot(key, i)]));
  root.querySelector('#' + id('solidCopy')).onclick = () =>
    update(pieceStyle(settings[source.value], loose ? null : undefined).solids);
  select(state.selected ?? 0);
  return { root, draw, dispose: () => cancelAnimationFrame(frame) };
}
