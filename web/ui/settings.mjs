import { $, optionList } from './icons.mjs';
import { solidEditor } from './solid-editor.mjs';
import { solids } from '../view/solids.mjs';
import { paletteEditor } from './palette-editor.mjs';
import {
  appearance,
  models,
  outlines,
  bulkGrid,
  gameBulkGrid,
  merging,
  generator,
  projection,
  common,
  names,
  gameNames,
  gameLetters,
  gameColors,
  shapePalette,
  gameCommon,
  gameFields,
  gameControls,
  gameCenters,
  gamePalette,
  gameDefaults,
  gameRuleIds,
  gamePoolId,
  pieceSlot,
  offset,
  looseOffset,
  copyPieceStyle,
  modelFields,
  outlineFields,
  defaults,
} from './startup-defaults.mjs';
import { signed } from '../core/moves.mjs';
import { queueIds } from '../core/game/pieces.mjs';
import { painterNames, painterKeys, painterSections, painterCommon, painterDefaults } from './painter-settings.mjs';

export function settingsUI({ get, change, resetCamera, paintColors }) {
  const profile = $('profile'),
    find = $('find'),
    controls = $('controls');
  optionList(profile, { general: 'General', ...names });
  let gaming = false, painting = false;
  function make(row, key, quick = false, loose = false) {
    const [id, k, label, , limits] = row;
    const object = key === 'general' ? get() : loose ? get()[key].looseStyle : get()[key],
      value = object[k];
    const wrapper = document.createElement('div');
    wrapper.className = 'setting';
    const sid = (offset[key] || 0) + id + (loose ? looseOffset : 0);
    const description = 'ID ' + sid + ' · ' + key + (loose ? '.looseStyle.' : '.') + k;
    const name = document.createElement('label');
    const input = document.createElement(
      limits && typeof limits === 'object' && !Array.isArray(limits) ? 'select' : 'input',
    );
    input.id = (quick ? 'quick-' : 'setting-') + sid;
    name.htmlFor = input.id;
    name.textContent =
      quick && k === 'modelShape' && get()[key].separateLoose ? (loose ? 'Loose model' : 'Whole model') : label;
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
      if (painting) {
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
      if (['yaw', 'pitch', 'hyaw', 'hpitch', 'zoom'].includes(k)) resetCamera(key);
      change(quick && k !== 'separateLoose', key, k);
      // The closed dialog can still have a profile from a different workspace.
      if (quick) return;
      if (k === 'palette' || k === 'separateLoose') build();
      else dependencies();
    };
    wrapper.append(input, info);
    return wrapper;
  }

  const navigation = $('appearanceTabs');
  let page = 'Models';
  const editors = new Map();
  const opacity = appearance.filter(([, k]) => ['intact', 'loose', 'separateLoose'].includes(k));
  const palette = appearance.filter(([, k]) => ['palette', 'colorBy'].includes(k));
  const shared = appearance.filter(
    (row) => !opacity.includes(row) && !modelFields.includes(row) && !palette.includes(row),
  );
  const gridHeading = 'Physical bulk gridlines';
  function sections(key) {
    if (painting) return painterSections(key);
    if (key === 'general') return gaming
      ? [['Game fields', gameFields], [gridHeading, gameBulkGrid], ['Game view and controls', gameControls]]
      : [['General', common]];
    const separate = get()[key].separateLoose;
    return [
      ['Piece opacity', gaming ? [...opacity, gameCenters] : opacity],
      [separate ? 'Whole pieces' : 'Models', modelFields],
      ...(separate ? [['Loose pieces', modelFields, true]] : []),
      ...(gaming ? [] : [['Appearance', shared.filter(([, k]) => key !== 'target' || k !== 'hoverRings')]]),
      ['Palette', gaming ? gamePalette : palette],
      ['Outlines', outlines.filter((row) => !separate || !outlineFields.includes(row))],
      ...(separate
        ? [
            ['Whole outlines', outlineFields],
            ['Loose outlines', outlineFields, true],
          ]
        : []),
      ['Merging overlapping outlines', merging],
      ...(gaming ? [] : [[gridHeading, bulkGrid]]),
      ...(gaming ? [] : [['4D projection', projection]]),
    ];
  }
  const tabs = {
    Models: ['Piece opacity', 'Models', 'Whole pieces', 'Loose pieces', 'Appearance'],
    Palette: ['Palette'],
    Outlines: ['Outlines', 'Whole outlines', 'Loose outlines', 'Merging overlapping outlines', gridHeading],
    '4D': ['4D projection'],
  };
  for (const title of Object.keys(tabs)) {
    const b = document.createElement('button');
    b.textContent = title;
    b.onclick = () => {
      page = title;
      find.value = '';
      build();
      controls.parentElement.scrollTop = 0;
    };
    navigation.append(b);
  }
  function dependencies() {
    const key = profile.value;
    if (!painting && (gaming ? key === 'general' : key !== 'general')) {
      const enabled = (gaming ? get() : get()[key]).bulkGrid;
      for (const [id] of (gaming ? gameBulkGrid : bulkGrid).slice(1)) {
        const input = $('setting-' + ((offset[key] || 0) + id));
        if (input) input.disabled = !enabled;
      }
    }
    if (key === 'general') return;
    const style = get()[key];
    const reference = controls.querySelector('.shapeReference');
    if (reference) reference.hidden = style.colorBy !== 'shape';
    modelDependencies(style, key, false);
    if (style.separateLoose) modelDependencies(style.looseStyle, key, true);
    const mergeAcross = $('setting-' + (offset[key] + 49));
    if (mergeAcross) {
      mergeAcross.disabled = !style.wireMergeSet;
      mergeAcross.checked = style.wireMergeAcross;
    }
  }
  function modelDependencies(obj, key, loose) {
    function control(id) {
      return $('setting-' + (offset[key] + id + (loose ? looseOffset : 0)));
    }
    for (const id of [20, 21, 22, 28]) {
      const el = control(id);
      if (el) el.closest('.setting').hidden = obj.modelShape !== 'angular' && !find.value;
    }
    const showSolids = obj.modelShape === 'solids' || !!find.value;
    for (const id of painting ? [24] : [24, 25, 26]) {
      const el = control(id);
      if (el) el.closest('.setting').hidden = !showSolids;
    }
    if (control(25)) {
      if (painting) control(25).closest('.setting').hidden =
        key !== 'empty' && obj.colorBy !== 'uniform' && !find.value;
      else control(25).disabled = obj.solidMode !== 'uniform';
    }
    const editor = editors.get(loose);
    if (editor) {
      editor.root.hidden = !showSolids;
      if (showSolids) editor.draw();
    }
    if (control(21)) control(21).disabled = !obj.merge;
    if (control(28)) control(28).disabled = !obj.merge;
    if (control(22)) control(22).disabled = !obj.merge || !obj.oRing;
    if (control(7)) {
      control(7).disabled = ['gameboy', 'solids'].includes(obj.modelShape);
      control(7).checked = obj.merge && !control(7).disabled;
    }
    if (control(10))
      control(10).closest('.setting').hidden =
        obj.modelShape !== 'blocks' && obj.shader !== 'wire' && !find.value;
  }
  function build() {
    const term = find.value.trim().toLowerCase();
    if (painting && /^\d{4,5}$/.test(term)) {
      const base = Math.floor(Number(term) / 1000) * 1000;
      const scope = painterKeys.find((k) => offset[k] === base);
      if (scope || base === offset.painter) profile.value = scope || 'general';
    }
    if (gaming && /^\d{4}$/.test(term)) {
      const scope = Object.keys(gameNames).find((k) => Math.floor(Number(term) / 1000) === offset[k] / 1000);
      if (scope || Number(term) >= 7000) profile.value = scope || 'general';
    }
    const key = profile.value;
    const count = key === 'general' ? 0 : get()[key].solids?.length ?? 0;
    navigation.hidden = key === 'general';
    for (const b of navigation.children) {
      b.hidden = (gaming && b.textContent === '4D') ||
        (painting && ['Palette', '4D'].includes(b.textContent));
      b.setAttribute('aria-pressed', String(!term && b.textContent === page));
    }
    editors.clear();
    controls.replaceChildren();
    if (gaming && key === 'general') {
      const rules = [...Object.values(gameRuleIds),
        ...Object.entries(queueIds).map(([letter, id]) => [gamePoolId(id), 'Bag · ' + letter])];
      const rule = rules.find((row) => row.join(' ').toLowerCase().includes(term));
      if (rule) {
        const button = document.createElement('button');
        button.textContent = term ? 'New game · ' + rule.join(' · ') : 'New game rules and bag';
        button.onclick = () => {
          $('preferences').close();
          $('gameNew').click();
          if (term) {
            const help = document.querySelector('[data-rule-id="' + rule[0] + '"]');
            const section = help?.closest('details');
            if (section) section.open = true;
            help?.focus();
          }
        };
        controls.append(button);
      }
      if (!term || 'live rules for science save load share game'.includes(term)) {
        const tools = document.createElement('button');
        tools.textContent = 'Live rules, For Science and saved games';
        tools.onclick = () => {
          $('preferences').close();
          $('gameSession').click();
        };
        controls.append(tools);
      }
    }
    for (const [heading, fields, loose = false] of sections(key)) {
      if (key !== 'general' && !term && !tabs[page].includes(heading)) continue;
      const baseID = (offset[key] || 0) + (loose ? looseOffset : 0);
      const matches = ([id, k, label, , choices]) =>
        [
          String(id + baseID),
          k,
          label,
          heading,
          ...(typeof choices === 'object' && !Array.isArray(choices) ? Object.values(choices) : []),
        ]
          .join(' ')
          .toLowerCase()
          .includes(term);
      const rows = fields.filter(matches);
      const paletteHit =
        heading === 'Palette' &&
        (generator.some(matches) ||
          'piece colors palette editor maximize contrast oklab oklch cell colors'.includes(term) ||
          Array.from({ length: count }, (_, i) => [
            offset[key] + 100 + pieceSlot(key, i),
            ...(i < 8 ? [offset[key] + 200 + i] : []),
          ])
            .flat()
            .some((n) => String(n).includes(term)));
      const solidHit =
        (fields === modelFields || (painting && key !== 'empty' && heading === 'Models')) &&
        (!term ||
          'balls & solids piece models'.includes(term) ||
          Object.values(solids).some(({ name, group }) => (name + ' ' + group).toLowerCase().includes(term)) ||
          Array.from({ length: count }, (_, i) => String(baseID + 70 + pieceSlot(key, i))).some((id) => id.includes(term)));
      if (!rows.length && !paletteHit && !solidHit) continue;
      const h = document.createElement('h2');
      h.textContent = heading;
      controls.append(h);
      function note(text) {
        const p = document.createElement('p');
        p.className = 'settingNote';
        p.textContent = text;
        controls.append(p);
      }
      if (painting && heading === 'Appearance')
        note({
          completed: 'Four connected hypercubies form a completed piece, even when the physical layout splits it.',
          incomplete: 'These settings apply to partly painted pieces and disconnected groups of four.',
          empty: 'Unpainted positions keep this color until you assign a piece ID.',
        }[key]);
      if (heading === 'Piece opacity')
        note(
          gaming ? 'Active markers use loose opacity. J/L and S/Z each share one style. D and F are the right and left screws.'
            : 'Whole pieces have four units connected in 4D, even when they span cells or look split in Physical. A turn can make a piece loose.',
        );
      controls.append(...(heading === 'Palette' ? fields : rows).map((r) => make(r, key, false, loose)));
      if (heading === 'Palette' || (painting && key === 'completed' && heading === 'Appearance')) {
        const legend = document.createElement('section');
        legend.className = 'shapeReference';
        const caption = document.createElement('p');
        caption.className = 'settingNote';
        caption.textContent = gaming
          ? 'Standard shape colors · J/L shares orange and S/Z shares green. D is the right screw and F is the left.'
          : 'Standard shape colors · Mirror pairs use the displayed J/L, S/Z and F/D motifs. Piece ID colors stay saved.';
        const swatches = document.createElement('div');
        for (const code of gaming ? gameLetters : Object.keys(shapePalette)) {
          const chip = document.createElement('span');
          const value = gameColors[code];
          chip.style.setProperty('--swatch', value);
          chip.title = code + ' · ' + value.toUpperCase();
          chip.textContent = code;
          swatches.append(chip);
        }
        legend.append(caption, swatches);
        controls.append(legend);
      }
      if (solidHit) {
        const editor = solidEditor(key, get(), change, loose, painting ? paintColors() : undefined);
        editors.set(loose, editor);
        controls.append(editor.root);
      }
      if (heading === 'Palette') {
        const style = get()[key];
        const sync = () => {
          for (const row of fields) {
            const input = $('setting-' + (offset[key] + row[0]));
            if (input) input.value = style[row[1]];
          }
          change(false, key, 'colorBy');
          dependencies();
        };
        controls.append(
          paletteEditor(
            key,
            get(),
            generator.map((row) => make(row, key)),
            sync,
          ),
        );
        const label = document.createElement('h2');
        label.textContent = 'Cell colors';
        const box = document.createElement('div');
        box.className = 'colors';
        style.cells.forEach((v, i) => {
          const field = document.createElement('label'),
            item = document.createElement('input');
          field.textContent = signed(i);
          item.type = 'color';
          item.value = v;
          item.title = 'Cell ' + signed(i) + ' · ID ' + (offset[key] + 200 + i);
          item.id = 'setting-' + (offset[key] + 200 + i);
          item.oninput = () => {
            style.cells[i] = item.value;
            change();
          };
          field.append(item);
          box.append(field);
        });
        controls.append(label, box);
      }
      if (heading === 'Outlines')
        note('Silhouettes are independent of block edges. Set model opacity to zero for outlines alone.');
      if (heading === gridHeading)
        note('Three lines separate the Left and Right cells from the Inner and Outer slices on the physical puzzle.');
      if (heading === 'Merging overlapping outlines')
        note(
          'Merge within the same set also joins disconnected units. Turn it on to merge across sets. Merge across projected cell views joins overlapping signed cells on one projection.',
        );
    }
    if (!controls.children.length) controls.textContent = 'No settings found in this profile.';
    dependencies();
    if ((gaming || painting) && /^\d{4,5}$/.test(term)) {
      const item = $('setting-' + term);
      if (item?.matches('.solidGrid button, .paletteGrid button')) item.click();
      item?.scrollIntoView({ block: 'nearest' });
    }
  }
  function open(key = 'general', section = 'Models') {
    gaming = !!get().active;
    painting = !!get().completed;
    $('preferences').querySelector('h1').textContent = painting ? 'Painter appearance' : 'Settings';
    optionList(profile, painting ? { ...painterNames, general: 'Painter view' }
      : gaming ? { general: 'Game', ...gameNames } : { general: 'General', ...names });
    page = section;
    profile.value = key;
    find.value = '';
    build();
    $('preferences').showModal();
    controls.parentElement.scrollTop = 0;
  }
  profile.onchange = () => {
    find.value = '';
    build();
    controls.parentElement.scrollTop = 0;
  };
  find.oninput = build;
  $('resetSettings').onclick = () => {
    const key = profile.value,
      settings = get();
    const initial = painting ? painterDefaults() : gaming ? gameDefaults() : defaults();
    if (key === 'general') {
      for (const [, k] of painting ? painterCommon : gaming ? gameCommon : common) settings[k] = initial[k];
      if (gaming || painting) resetCamera(key);
    } else {
      settings[key] = initial[key];
      if (!gaming && !painting) resetCamera(key);
    }
    build();
    change();
  };
  return {
    open,
    quick(key) {
      $('quick').replaceChildren(
        ...opacity.map((row) => make(row, key, true)),
        make(models[0], key, true),
        ...(get()[key].separateLoose ? [make(models[0], key, true, true)] : []),
        make(bulkGrid[0], key, true),
        ...[...appearance, ...projection]
          .filter(([, k]) => key !== 'target' || k !== 'hoverRings')
          .filter(([, k]) =>
            [
              'colorBy',
              'cellLabels',
              'hoverOutline',
              'hoverRings',
              'gap',
              'distance',
              'spread',
              'size',
              'tray',
              'xw',
              'yw',
              'zw',
              'cull',
            ].includes(k),
          )
          .map((r) => make(r, key, true)),
      );
    },
  };
}
