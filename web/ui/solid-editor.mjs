import { label, optionList } from './icons.mjs';
import { names, offset, looseOffset, pieceStyle } from './startup-defaults.mjs';
import { solids, solidDefaults } from '../view/solids.mjs';
import { camera } from '../view/geometry.mjs';
import { paint } from '../view/paint.mjs';

export function solidEditor(key, settings, change, loose = false) {
  const root = document.createElement('section'),
    profile = settings[key],
    style = loose ? profile.looseStyle : profile,
    firstID = offset[key] + (loose ? looseOffset : 0) + 70;
  const id = (name) => (loose ? 'loose-' + name : name);
  root.className = 'solidEditor';
  root.innerHTML = `
    <h3>Piece models</h3>
    <p class="settingNote">Choose a piece to assign a model to all four of its units.</p>
    <div class="solidGrid"></div>
    <label><span></span><select id="${id('solidChoice')}"></select></label>
    <div class="solidActions">
      <button type="button" id="${id('solidAll')}">Use for all 20</button>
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
  optionList(source, Object.fromEntries(Object.entries(names).filter(([name]) => key !== name)));
  let selected = 0;
  const tiles = style.solids.map((_, i) => {
    const button = document.createElement('button'),
      canvas = document.createElement('canvas');
    button.type = 'button';
    button.id = 'setting-' + (firstID + i);
    button.append(canvas, label(i));
    button.onclick = () => select(i);
    grid.append(button);
    return { button, canvas };
  });
  function select(i) {
    selected = i;
    title.textContent = 'Piece ' + label(i) + ' · ID ' + (firstID + i);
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
        separateLoose: false,
        modelShape: 'solids',
        outlineWhole: false,
        outlineFragments: false,
      };
      tiles.forEach(({ button, canvas }, owner) => {
        const item = { pos: [0, 0, 0], j: 0, owner };
        button.title =
          'Piece ' + label(owner) + ' · ' + solids[style.solids[owner]].name + ' · ID ' + (firstID + owner);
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
  root.querySelector('#' + id('solidAll')).onclick = () => update(Array(20).fill(choice.value));
  root.querySelector('#' + id('solidReset')).onclick = () => update(solidDefaults);
  root.querySelector('#' + id('solidCopy')).onclick = () =>
    update(pieceStyle(settings[source.value], loose ? null : undefined).solids);
  select(0);
  return { root, draw };
}
