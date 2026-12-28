import { $, optionList } from './icons.mjs';
import { solidEditor } from './solid-editor.mjs';
import { paletteEditor } from './palette-editor.mjs';
import { gameLetters, gameColors, shapePalette, offset, looseOffset, copyPieceStyle, models } from './startup-defaults.mjs';
import { painterKeys } from './painter-settings.mjs';
import { puzzle } from '../core/geometry.mjs';
import { signed } from '../core/moves.mjs';
import { paintColorEditor } from './paint-tools.mjs';
import { owners, settingsById } from './settings-routes.mjs';
import { settingsBrowser } from './settings-browser.mjs';

function element(tag, text, className) {
  const el = document.createElement(tag);
  if (text) el.textContent = text;
  if (className) el.className = className;
  return el;
}
function action(text, run) {
  const b = element('button', text);
  b.type = 'button';
  b.onclick = run;
  return b;
}
function select(label, options, value, change) {
  const field = element('label', label, 'setting');
  const input = element('select');
  optionList(input, options);
  input.value = value;
  input.onchange = () => change(input.value);
  field.append(input);
  return field;
}
function make(item, object, change) {
  const { id: sid, label, key: k, profile, owner, row, loose } = item;
  const limits = row[4], value = object[k];
  const wrapper = document.createElement('div');
  wrapper.className = 'setting';
  const description = 'ID ' + sid + ' · ' + (profile || owner) + (loose ? '.looseStyle.' : '.') + k;
  const name = document.createElement('label');
  const input = document.createElement(
    limits && typeof limits === 'object' && !Array.isArray(limits) ? 'select' : 'input',
  );
  input.id = 'setting-' + sid;
  name.htmlFor = input.id;
  name.textContent = label;
  const help = document.createElement('button');
  help.type = 'button';
  help.textContent = '(?)';
  help.title = description;
  help.className = 'sid';
  help.setAttribute('aria-label', description);
  const info = document.createElement('small');
  info.hidden = true;
  info.textContent = description;
  help.onclick = (ev) => {
    ev.preventDefault();
    info.hidden = !info.hidden;
  };
  name.append(help);
  wrapper.append(name);
  const format = (x) =>
    k === 'chroma' ? (x / 1000).toFixed(3) : k === 'spreadL' ? '±' + x + '%' : x + limits[3];
  let valueLabel, hex;
  if (Array.isArray(limits)) {
    input.type = 'range';
    [input.min, input.max, input.step] = limits;
    valueLabel = document.createElement('output');
    valueLabel.htmlFor = input.id;
    valueLabel.textContent = format(value);
    wrapper.append(valueLabel);
  } else if (limits === 'color') {
    input.type = 'color';
    if (owner === 'paint') {
      hex = document.createElement('input');
      hex.className = 'painterHex';
      hex.setAttribute('aria-label', label + ' hex');
      hex.value = value.toUpperCase();
      hex.maxLength = 7;
      hex.spellcheck = false;
      hex.onchange = () => {
        if (/^#[0-9a-f]{6}$/i.test(hex.value)) {
          input.value = hex.value;
          input.oninput();
        } else hex.value = input.value.toUpperCase();
      };
      hex.onkeydown = (e) => { if (e.key === 'Enter') hex.blur(); };
      wrapper.append(hex);
    }
  } else if (limits) optionList(input, limits);
  else input.type = 'checkbox';
  if (input.type === 'checkbox') input.checked = value;
  else input.value = value;
  input.oninput = () => {
    const v =
      input.type === 'checkbox' ? input.checked : input.type === 'range' ? Number(input.value) : input.value;
    if (k === 'wireMergeSet' && !v) object.wireMergeAcross = false;
    if (k === 'separateLoose' && v) object.looseStyle ??= copyPieceStyle(object);
    object[k] = v;
    if (hex) hex.value = v.toUpperCase();
    if (valueLabel) valueLabel.textContent = format(v);
    change(k);
  };
  wrapper.append(input, info);
  return wrapper;
}

function shapeReference(gaming) {
  const legend = element('section', null, 'shapeReference');
  const chips = element('div');
  for (const code of gaming ? gameLetters : Object.keys(shapePalette)) {
    const chip = element('span', code);
    const value = gameColors[code];
    chip.style.setProperty('--swatch', value);
    chip.title = code + ' · ' + value.toUpperCase();
    chips.append(chip);
  }
  legend.append(element('p', gaming
    ? 'Standard shape colors · D is the right screw and F is the left.'
    : 'Standard shape colors · Mirror pairs use the displayed J/L, S/Z and F/D motifs.', 'settingNote'), chips);
  return legend;
}

export function settingsUI({ sources, workspace, position, poseSet, painted, usePainted, painter }) {
  const controls = $('controls');
  const note = (text) => controls.append(element('p', text, 'settingNote'));
  const state = new Map();
  function editorState(key) {
    if (!state.has(key)) state.set(key, {});
    return state.get(key);
  }
  function available(node) {
    if (!node.route.startsWith('current/')) return true;
    const id = workspace();
    return node.owner === 'packing'
      ? (node.profile === 'explorer' ? id === 'explorer' : id === 'solver')
      : node.owner === id;
  }
  let colorDraft;
  // Keep game setup isolated until the rule draft pages own Apply and Start.
  function rule(item) {
    $('gameNew').click();
    const help = document.querySelector('[data-rule-id="' + item.id + '"]');
    const section = help?.closest('details');
    if (section) section.open = true;
    help?.focus();
  }
  const browser = settingsBrowser({
    workspace, mount, rule, available, dirty: () => colorDraft?.dirty(),
    dispose() { colorDraft = null; state.clear(); sources.clear(); },
  });

  function current(node, target) {
    if (!available(node)) {
      note('Open ' + (node.owner === 'packing' ? node.profile === 'explorer' ? 'Explorer' : 'A to B Solver'
        : node.owner === 'paint' ? 'Packing Painter' : 'Stack It Up') + ' to edit this puzzle.');
      return;
    }
    const layouts = puzzle.boards.map((b) => b.name);
    if (node.owner === 'paint') {
      const { read, edit } = painter();
      controls.append(select('Physical layout', layouts, read().draft.board,
        (value) => edit({ ...read().draft, board: Number(value) })));
      colorDraft = paintColorEditor(painter());
      controls.append(colorDraft.form);
      return { reveal() { (target.key === 'paintColor' ? $('paintWell') : controls.querySelector('select')).focus(); },
        dispose() { colorDraft = null; } };
    }
    if (node.owner === 'game') {
      note('With For Science enabled, use Game tools to replace Build, Hold or Next.');
      controls.append(action('Open Game tools', () => { if (browser.close()) $('gameSession').click(); }));
      return;
    }
    const read = () => position(node.profile);
    const index = node.profile === 'target' ? 1 : 0;
    const layout = select('Physical layout', layouts, read().board, (v) => poseSet(+v, read().rotation, index));
    const frame = select('Frame', puzzle.rotations.map((_, i) => 'R' + i), read().rotation,
      (v) => poseSet(read().board, +v, index));
    controls.append(layout, frame);
    return { reveal(item) { (item.key === 'board' ? layout : frame).querySelector('select').focus(); } };
  }

  function mount(node, target, choose, rebuild) {
    const { owner, profile, route, items } = node;
    if (route.startsWith('current/')) return current(node, target);
    if (route === 'rules' || route.startsWith('rules/')) {
      const active = workspace() === 'game';
      if (!active) note('Open Stack It Up to edit these rules. Changes to the bag or geometry require a new game.');
      if (active && route === 'rules') {
        controls.append(action('New game…', () => { if (browser.close()) $('gameNew').click(); }),
          action('Current game…', () => {
            if (!browser.close()) return;
            $('gameSession').click();
            $('gameLive').click();
          }));
      }
      for (const item of items) {
        const b = action(item.label + ' · #' + item.id, () => choose(item));
        b.disabled = !active;
        b.className = 'settingsChild';
        b.classList.toggle('match', target === item);
        controls.append(b);
      }
      return;
    }
    if (!owner || !items.length && !route.startsWith('appearance/')) return;
    const source = sources.get(owner);
    const settings = source.settings, style = profile ? settings[profile] : settings;
    const painting = owner === 'paint';
    const editors = new Map();
    const getObject = (item) => item.commit === 'view' ? source : item.loose ? style.looseStyle : style;
    const field = (item) => make(item, getObject(item), change);
    const background = owner !== (['game', 'paint'].includes(workspace()) ? workspace() : 'packing');
    const warning = $('settingsWarning');
    if (sources.error(owner)) {
      warning.textContent = sources.error(owner);
      warning.hidden = false;
    }
    if (background && items.length)
      note('Editing ' + owners[owner].title + '. Open that workspace to see these changes.');
    function restoreAfterFailure() {
      const message = warning.textContent;
      rebuild();
      warning.textContent = message;
      warning.hidden = false;
    }
    function change(key) {
      if (!sources.change(owner, profile, key)) return restoreAfterFailure();
      if (key === 'separateLoose' || key === 'palette') {
        rebuild();
        const item = items.find((x) => x.key === key);
        $('setting-' + item.id)?.focus({ preventScroll: true });
      } else dependencies();
    }
    function resetGroup(graphics) {
      const name = graphics ? owners[owner].title + ' graphics' : profile
        ? node.scope + ' appearance' : owners[owner].title + ' shared settings';
      const b = action('Reset ' + name, () => {
        if (!confirm('Reset ' + name + ' to defaults? Puzzle positions will be kept.')) return;
        if (!sources.reset(owner, graphics ? undefined : profile, graphics)) return restoreAfterFailure();
        if (graphics) state.clear();
        else if (profile) state.delete(profile);
        rebuild();
      });
      b.id = graphics ? 'resetAll' : 'resetSettings';
      b.className = 'settingsReset';
      controls.append(b);
    }
    if (route === 'appearance/paint') {
      const shape = settings.completed.modelShape;
      const value = painterKeys.every((key) => settings[key].modelShape === shape) ? shape : 'mixed';
      const row = select('Model for all three profiles', { mixed: 'Mixed', ...models[0][4] }, value, (v) => {
        if (v === 'mixed') return;
        for (const key of painterKeys) settings[key].modelShape = v;
        change('modelShape');
      });
      row.querySelector('option').disabled = true;
      controls.prepend(row);
    }
    if (node.children.length) {
      if (route === 'appearance/' + owner) resetGroup(true);
      else if (profile) resetGroup(false);
      return { reveal() { controls.querySelector('select')?.focus(); } };
    }

    const generators = [], cells = [];
    let paintedBox;
    if (route.endsWith('/models') && !painting)
      note(owner === 'game' ? 'Active markers use loose opacity. J/L and S/Z each share one style.'
        : 'A whole piece has four units connected in 4D. It may look split in the physical view.');
    if (route.endsWith('/bulk'))
      note('These lines separate the Left and Right cells from the Inner and Outer slices in the physical view.');
    if (route.endsWith('/outlines'))
      note('Merge within the same set enables merging across sets. Set model opacity to zero for outlines alone.');
    for (const loose of [false, true]) {
      if (loose && !style.separateLoose) continue;
      const rows = items.filter((item) => !!item.loose === loose);
      if (!rows.length) continue;
      if (loose) controls.append(element('h2', 'Loose pieces'));
      for (const item of rows) {
        if (item.key === 'cells') cells.push(item);
        if (!item.row) continue;
        if (style.separateLoose && !loose && item.key === 'modelShape') controls.append(element('h2', 'Whole pieces'));
        if (item.row[0] >= 60 && item.row[0] <= 63) generators.push(field(item));
        else controls.append(field(item));
      }
      if (rows.some((item) => item.key === 'solids')) {
        const editor = solidEditor(profile, settings, () => change('solids'), loose,
          painting ? sources.paintColors() : undefined, editorState(profile + (loose ? '/loose' : '/solid')));
        editors.set(loose, editor);
        controls.append(editor.root);
      }
    }
    if (route.endsWith('/palette')) {
      if (items.some((x) => x.commit === 'session')) {
        if (!background && position(profile)?.pieceColors) {
          const label = element('label', 'Use painted colors', 'setting');
          paintedBox = element('input');
          paintedBox.type = 'checkbox';
          paintedBox.oninput = () => usePainted(profile, paintedBox.checked);
          label.append(paintedBox);
          controls.prepend(label);
        } else if (target?.commit === 'session') note('Open a packing with embedded colors on this board first.');
      }
      if (!painting || profile === 'completed') controls.append(shapeReference(owner === 'game'));
      if (!painting) {
        const sync = () => {
          for (const k of ['palette', 'colorBy']) $('setting-' + items.find((x) => x.key === k).id).value = style[k];
          change('colorBy');
        };
        controls.append(paletteEditor(profile, settings, generators, sync, editorState(profile)));
        const box = element('div', null, 'colors');
        for (const { index, id, label } of cells) {
          const name = element('label', signed(index)), input = element('input');
          input.type = 'color';
          input.value = style.cells[index];
          input.id = 'setting-' + id;
          input.title = label + ' · ID ' + id;
          input.oninput = () => { style.cells[index] = input.value; change('cells'); };
          name.append(input);
          box.append(name);
        }
        controls.append(element('h2', 'Cell colors'), box);
      }
    }
    if (!profile) resetGroup(false);
    dependencies();

    function dependencies() {
      const reference = controls.querySelector('.shapeReference');
      if (reference) reference.hidden = style.colorBy !== 'shape';
      if (paintedBox) paintedBox.checked = painted(profile);
      for (const item of items) {
        if (!item.row) continue;
        const el = $('setting-' + item.id);
        if (!el) continue;
        const obj = getObject(item), k = item.key;
        const row = el.closest('.setting');
        let disabled = false, hidden = false;
        if (route.endsWith('/bulk') && k !== 'bulkGrid') disabled = !style.bulkGrid;
        if (k === 'pulseFragments') disabled = !settings.animate;
        if (k === 'wireMergeAcross') {
          disabled = !style.wireMergeSet;
          el.checked = style.wireMergeAcross;
        }
        if (['bevel', 'oRing', 'opening', 'preserveShape'].includes(k)) {
          hidden = obj.modelShape !== 'angular';
          disabled = k !== 'bevel' && (!obj.merge || k === 'opening' && !obj.oRing);
        }
        if (['solidMode', 'solidColor', 'solidFixed', 'emptySolid'].includes(k))
          hidden = obj.modelShape !== 'solids';
        if (k === 'solidColor') disabled = obj.solidMode !== 'uniform';
        if (k === 'color') hidden = profile !== 'empty' && obj.colorBy !== 'uniform';
        if (k === 'merge') {
          disabled = ['gameboy', 'solids'].includes(obj.modelShape);
          el.checked = obj.merge && !disabled;
        }
        if (k === 'edge') hidden = obj.modelShape !== 'blocks' && obj.shader !== 'wire';
        row.hidden = hidden;
        el.disabled = disabled;
        const hex = row.querySelector('.painterHex');
        if (hex) hex.disabled = disabled;
      }
      for (const [loose, editor] of editors) {
        editor.root.hidden = (loose ? style.looseStyle : style).modelShape !== 'solids';
        if (!editor.root.hidden) editor.draw();
      }
      const result = target?.id && $('setting-' + target.id);
      if (result && !result.disabled && !result.closest('[hidden]'))
        controls.querySelector('.settingDependency')?.remove();
    }
    function reveal(item) {
      const el = item.commit === 'session' ? paintedBox : $('setting-' + item.id);
      if (!el || el.disabled || el.closest('[hidden]')) {
        let prerequisite;
        const obj = getObject(item);
        const base = (offset[profile] || 0) + (item.loose ? looseOffset : 0);
        if (item.loose && !style.separateLoose) prerequisite = offset[profile] + 27;
        else if (item.key === 'pulseFragments') prerequisite = 7104;
        else if (route.endsWith('/bulk')) prerequisite = items[0].id;
        else if (item.key === 'wireMergeAcross') prerequisite = base + 48;
        else if (item.key === 'color') prerequisite = base + 2;
        else if (el?.closest('[hidden]') || item.key === 'merge') prerequisite = base + 18;
        else if (item.key === 'solidColor') prerequisite = base + 24;
        else if (item.key === 'opening' && obj.merge) prerequisite = base + 21;
        else if (item.id) prerequisite = base + 7;
        const required = settingsById.get(prerequisite);
        if (required) {
          const box = element('div', item.label + ' depends on ', 'settingDependency');
          const link = action(required.label + ' · #' + required.id, () => choose(required));
          box.append(link);
          controls.prepend(box);
          link.focus();
        }
        return;
      }
      if (el.matches('.solidGrid button, .paletteGrid button')) el.click();
      (el.closest('.setting') || el).classList.add('match');
      el.focus({ preventScroll: true });
      el.scrollIntoView({ block: 'nearest' });
    }
    function reset(item) {
      const input = $('setting-' + item.id);
      if (!input || input.disabled) return;
      if (input.matches('button')) {
        const obj = getObject(item);
        if (item.key === 'colors') {
          input.click();
          const well = $('colorWell');
          well.value = item.defaultValue;
          well.onchange();
        } else {
          obj.solids[item.index] = item.defaultValue;
          change('solids');
          input.click();
        }
      } else {
        if (input.type === 'checkbox') input.checked = item.defaultValue;
        else input.value = item.defaultValue;
        input.oninput();
      }
    }
    return { reveal, reset, dispose() { for (const editor of editors.values()) editor.dispose(); } };
  }
  return browser;
}
