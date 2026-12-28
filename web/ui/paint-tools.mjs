import { $, label, download } from './icons.mjs';
import { darkText } from './oklab.mjs';
import { colorFor } from './startup-defaults.mjs';
import { puzzle } from '../core/geometry.mjs';
import { model } from '../view/geometry.mjs';
import { legacy } from '../core/workspace.mjs';
import { draftFormat, paintingFile, readDraft, recolor, validColor } from '../core/painter.mjs';

function swatch(button, color) {
  button.style.setProperty('--paint', color);
  button.style.color = darkText(color) ? '#10191f' : '#fff';
}

export function piecePalette({ select, read }) {
  const buttons = Array.from({ length: 20 }, (_, i) => {
    const button = document.createElement('button');
    button.textContent = label(i);
    button.onclick = () => select(i);
    const pips = document.createElement('span');
    pips.setAttribute('aria-hidden', 'true');
    for (let k = 0; k < 4; k++) pips.append(document.createElement('i'));
    button.append(pips);
    $('paintIds').append(button);
    return { button, pips };
  });
  return (scene, erasing) => {
    const { draft, selected } = read();
    const { groups, pieceColors } = draft;
    $('paintColor').style.setProperty('--paint', pieceColors[selected]);
    $('paintColor').querySelector('strong').textContent = label(selected);
    $('paintColor').setAttribute('aria-label', 'Piece ' + label(selected));
    const count = groups[selected].length;
    $('paintCount').textContent = count + '/4';
    $('paintCount').classList.toggle('disconnected', count === 4 && !scene.kinds[selected]);
    buttons.forEach(({ button, pips }, i) => {
      const n = groups[i].length, loose = n === 4 && !scene.kinds[i];
      button.setAttribute('aria-pressed', String(i === selected && !erasing));
      button.classList.toggle('disconnected', loose);
      button.title = 'Piece ' + label(i) + ' · ' + n + '/4' +
        (loose ? ' · Disconnected in 4D' : '') + ' · ' + pieceColors[i];
      button.setAttribute('aria-label', button.title);
      swatch(button, pieceColors[i]);
      for (const [k, pip] of [...pips.children].entries()) pip.classList.toggle('filled', k < n);
    });
  };
}

// This is a document edit. Keep the draft color local until Apply, and use
// Painter's normal edit path so Undo restores both the color and selection.
export function paintColorEditor({ read, edit }) {
  const form = document.createElement('form');
  const { selected } = read();
  form.id = 'paintColorForm';
  form.innerHTML = `
    <h2>Piece ${label(selected)} color</h2>
    <div class="row">
      <input type="color" id="paintWell" aria-label="Pick a color">
      <input type="text" id="paintHex" aria-label="Hex color" spellcheck="false" maxlength="7"
             pattern="#[a-fA-F0-9]{6}" title="Use a color like #87e2ba" required>
    </div>
    <p>Copy a color from another piece</p>
    <div id="paintCopies"></div>
    <p>Matching colors keep separate piece IDs and connections.</p>
    <div class="row"><button type="button">Cancel</button><button class="primary">Apply color</button></div>`;
  const well = form.querySelector('#paintWell'), hex = form.querySelector('#paintHex');
  const copies = form.querySelector('#paintCopies');
  const choose = (i) => { hex.value = well.value = read().draft.pieceColors[i]; };
  function sync() {
    choose(selected);
    copies.replaceChildren();
    read().draft.pieceColors.forEach((color, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label(i);
      b.title = 'Copy color from piece ' + label(i);
      b.setAttribute('aria-label', b.title);
      swatch(b, color);
      b.onclick = () => choose(i);
      copies.append(b);
    });
  }
  well.oninput = () => { hex.value = well.value; };
  hex.oninput = () => { if (validColor(hex.value)) well.value = hex.value; };
  form.querySelector('button[type=button]').onclick = sync;
  form.onsubmit = (ev) => {
    ev.preventDefault();
    edit(recolor(read().draft, selected, hex.value.toLowerCase()));
    sync();
  };
  sync();
  return { form, dirty: () => hex.value.toLowerCase() !== read().draft.pieceColors[selected].toLowerCase() };
}

// All 80 targets stay mounted, including during filtering and keyboard edits.
export function paintLayers({ pick, inspect }) {
  const buttons = [];
  for (let w = 1; w >= -1; w--) for (let z = -1; z <= 1; z++) {
    const plane = document.createElement('div');
    const title = document.createElement('small');
    title.textContent = 'Z ' + z + ' · W ' + w;
    plane.append(title);
    $('paintMap').append(plane);
    for (let y = 1; y >= -1; y--) for (let x = -1; x <= 1; x++) {
      const j = puzzle.id([x, y, z, w]);
      if (j === undefined) {
        plane.append(document.createElement('span'));
        continue;
      }
      const button = document.createElement('button');
      buttons[j] = button;
      button.onclick = (ev) => pick(j, ev);
      button.oncontextmenu = (ev) => {
        ev.preventDefault();
        pick(j, ev);
      };
      button.onpointerenter = button.onfocus = () => inspect(j);
      button.onpointerleave = button.onblur = () => inspect();
      plane.append(button);
    }
  }
  return (scene, style, selected) => {
    for (const [j, b] of buttons.entries()) {
      const t = scene.slots[j];
      const profile = style.profiles[t.layer];
      const color = colorFor(profile, t.styleIndex ?? t.owner, t.kind, t.count, t.pattern);
      b.disabled = t.ghost || profile.intact === 0;
      b.style.setProperty('--paint-opacity', profile.intact / 100);
      b.textContent = t.blank ? t.count + 'C' : label(t.owner);
      b.title = 'XYZW (' + puzzle.pts[j] + ') · ' + t.count + 'C · ' +
        (t.blank ? 'Empty' : 'Piece ' + label(t.owner));
      b.setAttribute('aria-label', b.title);
      b.classList.toggle('current', t.owner === selected);
      swatch(b, color);
    }
  };
}

export function paintingFiles({ read, edit, explorerSource }) {
  const dialog = $('paintFileDialog'), error = $('paintFileError');
  function load(position, selected, style, projection, shapeRule) {
    let pieceColors = position.pieceColors ?? read().draft.pieceColors;
    if (style) {
      const pose = model(position, shapeRule);
      pieceColors = pose.kinds.map((kind, i) => colorFor(style, i, kind, undefined, pose.patterns[i]));
    }
    edit(readDraft({ ...position, pieceColors }), selected, projection);
    dialog.close();
  }
  function fail(e) {
    error.textContent = 'Could not open this painting. ' + e.message;
    error.hidden = false;
  }
  $('paintFiles').onclick = () => {
    const { draft, storage } = read();
    $('paintSaveStatus').textContent = storage || 'Your painting is saved automatically in this browser.';
    $('paintSave').querySelector('span').textContent =
      draft.groups.every((g) => g.length === 4) ? 'Save packing' : 'Save draft';
    $('paintClear').disabled = draft.groups.every((g) => !g.length);
    error.hidden = true;
    dialog.showModal();
  };
  $('paintClear').onclick = () => {
    const { draft } = read();
    edit({ ...draft, groups: draft.groups.map(() => []) }, 0);
    dialog.close();
  };
  $('paintCopy').onclick = () => {
    try {
      const { position, selected, style, shapeRule } = explorerSource();
      load(position, selected, style, undefined, shapeRule);
    } catch (e) { fail(e); }
  };
  $('paintSave').onclick = () => {
    const { draft, selected, blend } = read();
    const file = paintingFile(draft, selected, blend);
    download(file.format === draftFormat ? 'painting-4d.json' : 'painted-packing-4d.json', file);
    dialog.close();
  };
  $('paintLoad').onclick = () => $('paintFile').click();
  $('paintFile').onchange = async (ev) => {
    const file = ev.target.files[0];
    if (!file) return;
    try {
      const raw = JSON.parse(await file.text());
      if (!dialog.open) return;
      if (raw.format === draftFormat) {
        edit(readDraft(raw), raw.selected, raw.projection);
        dialog.close();
      } else {
        const { pos, selected, blend } = legacy(raw);
        load(pos, selected, null, blend);
      }
    } catch (e) { fail(e); }
    finally { ev.target.value = ''; }
  };
}
