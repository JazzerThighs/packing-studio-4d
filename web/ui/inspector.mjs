import { $, label, optionList } from './icons.mjs';
import { puzzle as e, physical } from '../core/geometry.mjs';
import { shapes, shape, cellbound, shapeRules, latticeShape } from '../core/shapes.mjs';
import { turns, cells, signed } from '../core/moves.mjs';
import { physicalTwist } from '../core/physical-controls.mjs';
import { twistKeys } from '../core/keyboard.mjs';
import { camera, drag, piecePreview } from '../view/geometry.mjs';
import { pointerControls } from '../view/viewport.mjs';
import { paint } from '../view/paint.mjs';
import { motifNames } from '../view/gameboy.mjs';
import { colorFor, pieceStyle } from './startup-defaults.mjs';

export function inspector({ read, change, select, move, poseSet, preview, setFocus, quick, notify }) {
  let small = camera(),
    route;
  const fits = new WeakMap();
  optionList($('shapeRule'), shapeRules);
  const overview = (groups) => {
    if (!fits.has(groups)) fits.set(groups, e.display(groups));
    return fits.get(groups);
  };
  const tabs = [...$('tabs').children];
  tabs.forEach(
    (el) =>
      (el.onclick = () => {
        read().w.tab = el.dataset.tab;
        change();
      }),
  );
  const selected = () => read().tour?.owner ?? read().w.selected;
  $('piecePrev').onclick = () => select((selected() + 19) % 20);
  $('pieceNext').onclick = () => select((selected() + 1) % 20);
  const owners = Array.from({ length: 20 }, (_, i) => {
    const b = document.createElement('button');
    b.textContent = label(i);
    const count = document.createElement('span');
    count.className = 'readingCount';
    count.setAttribute('aria-hidden', 'true');
    b.append(count);
    b.onclick = () => select(i);
    $('owners').append(b);
    return b;
  });
  for (const el of $('focus').children) el.onclick = () => setFocus(el.dataset.focus);
  $('shapeLock').onclick = () => {
    const { w, pose } = read(),
      i = w.selected;
    if (w.shapeLocks[i]) delete w.shapeLocks[i];
    else if (pose.kinds[i]) w.shapeLocks[i] = pose.kinds[i];
    change();
  };
  $('lock').onclick = () => {
    const { w } = read(),
      i = w.selected;
    w.locked = w.locked.includes(i) ? w.locked.filter((j) => j !== i) : [...w.locked, i];
    change();
  };
  $('rejoin').onclick = () => {
    if (route?.length) move(route[0]);
  };
  optionList($('cell'), Object.fromEntries(cells.map((name, i) => [name, name + ' · ' + signed(i)])));
  $('cell').onchange = () => {
    read().w.cell = $('cell').value;
    change();
  };
  optionList(
    $('board'),
    e.boards.map((b) => b.name),
  );
  optionList(
    $('rotation'),
    e.rotations.map((_, i) => 'R' + i),
  );
  $('board').onchange = () => poseSet(+$('board').value, read().s.rotation);
  $('rotation').onchange = () => poseSet(read().s.board, +$('rotation').value);
  $('best').onclick = () => {
    const { s } = read(),
      d = overview(s.groups),
      v = d.views[0];
    poseSet(v.board, v.rotation);
    notify(d.best ? 'Best fit · ' + d.best + ' split' : 'All 20 pieces intact');
  };
  optionList($('original'), Object.keys(e.moves));
  $('positive').onclick = () => move(2 * +$('original').value, true);
  $('negative').onclick = () => move(2 * +$('original').value + 1, true);
  function buttons(id, options) {
    const { w } = read(),
      s = w.boards[0].current;
    const holder = $(id);
    holder.replaceChildren();
    for (const [action, text] of options) {
      const b = document.createElement('button');
      b.textContent = text;
      b.title = typeof action === 'string' ? action : turns[action].name;
      b.disabled = typeof action === 'string' && !(action in physical.states[s.board]);
      b.onclick = () => {
        preview(null);
        move(action);
      };
      b.onpointerenter = () => {
        if (!b.disabled) preview(typeof action === 'string' ? physical.maps[action] : turns[action].map);
      };
      b.onpointerleave = () => preview(null);
      holder.append(b);
    }
  }
  function turnControls() {
    const { w, paired, settings } = read(),
      cell = w.cell;
    $('turns').querySelector('h2').textContent = paired ? 'Cell turns · Start A' : 'Cell turns';
    $('cell').value = cell;
    const options = new Map();
    for (const plane of Object.values(twistKeys)) {
      const action = physicalTwist(cell, plane, settings.unrestrictedTurns);
      if (action != null) options.set(action, action === cell + '-180' ? '180°' : plane);
    }
    buttons('physicalTurns', options);
    buttons(
      'projectedTurns',
      turns.filter((t) => cells[t.cell] === cell).map((t) => [t.id, t.name.slice(3)]),
    );
    buttons(
      'gyro',
      cells.slice(0, 6).map((k) => ['Gyro-' + k, k]),
    );
    buttons('magnet', [
      ['Roll-ZY', 'Roll ZY'],
      ['Roll-YZ', 'Roll YZ'],
      ['SlideLeft', 'Slide left'],
      ['SlideRight', 'Slide right'],
      ['Flip', 'Flip fins'],
      ['Transfer', 'Move outer'],
    ]);
    const b = w.boards[0];
    $('log').textContent =
      'Recent moves · ' +
      (b.undo
        .slice(-6)
        .map((x) => x.action)
        .join(' / ') || 'None');
  }
  function drawMini() {
    const { pose, style } = read();
    const i = selected();
    const form = piecePreview(pose, i);
    paint($('mini'), small, form.items, [], { style, selected: i, mini: true });
    return form.axes;
  }
  pointerControls($('mini'), {
    getHits: () => [],
    onDrag: (x, y) => {
      small = drag(small, x, y);
      drawMini();
    },
  });
  new ResizeObserver(() => {
    if ($('mini').offsetWidth) drawMini();
  }).observe($('mini'));
  function pieces() {
    const { w, pose, s, style, paired, tour } = read(),
      i = selected();
    const g = pose.T[i],
      kind = pose.kinds[i],
      axes = drawMini();
    $('shapeRule').value = pose.shapeRule;
    $('shapeRule').disabled = !!tour;
    $('readingSummary').hidden = pose.shapeRule !== 'unfoldable';
    if (pose.shapeRule === 'unfoldable') {
      const summary = [];
      for (const n of [2, 3]) {
        const count = pose.forms.filter((f) => f.options.length === n).length;
        if (count) summary.push(count + (count === 1 ? ' piece' : ' pieces') + ' with ' + n + ' shapes');
      }
      $('readingSummary').textContent = summary.join(' · ') || 'No ambiguous pieces';
    }
    owners.forEach((b, j) => {
      const readings = pose.forms[j].options.map((f) => f.kind);
      b.lastElementChild.textContent = readings.length > 1 ? readings.length : '';
      b.style.setProperty('--c', colorFor(style, j, pose.kinds[j], undefined, pose.patterns[j]));
      b.setAttribute('aria-pressed', String(i === j));
      b.dataset.locked = !tour && (w.locked.includes(j) || !!w.shapeLocks[j]);
      b.classList.toggle('loose', !pose.kinds[j]);
      b.title =
        'Piece ' +
        label(j) +
        ' · ' +
        (pieceStyle(style, pose.kinds[j]).modelShape === 'gameboy'
          ? motifNames[pose.patterns[j]]
          : shapes[pose.kinds[j]] || 'Loose') +
        ' · ' +
        e.score(pose.T[j]).join(' / ') +
        (readings.length > 1 ? ' · Choices include ' + readings.map((k) => shapes[k]).join(', ') : '');
      b.setAttribute('aria-label', b.title);
    });
    $('swatch').style.setProperty('--c', colorFor(style, i, kind, undefined, pose.patterns[i]));
    $('selected').textContent = 'Piece ' + label(i);
    $('shape').textContent =
      style.modelShape === 'gameboy' && kind ? motifNames[pose.patterns[i]] : shapes[kind] || 'Loose in 4D';
    const split = pose.split.includes(i);
    const form = pose.forms[i];
    const multi = form.options.length > 1;
    $('readingChoice').hidden = !multi;
    if (multi) {
      const select = $('pieceForm');
      const shared = cells.filter((_, c) => g.every((j) => e.pts[j][c >> 1] === (c % 2 ? 1 : -1)));
      const labels = Object.fromEntries(
        form.options.map((f) => {
          const seam = (f.kind === kind ? form : f).cells;
          const where = seam.length ? seam.map((c) => cells[c]).join(' + ') : 'In ' + shared.join(' or ');
          return [f.kind, shapes[f.kind] + ' · ' + where];
        }),
      );
      const key = JSON.stringify(labels);
      if (select.dataset.choices !== key) {
        optionList(select, labels);
        select.dataset.choices = key;
      }
      select.value = kind;
      select.disabled = !!tour;
    }
    const footprint = split ? null : latticeShape(g.map((j) => pose.board.xyz[j]));
    const changed = footprint && footprint !== kind;
    const comparisons = new Map();
    const describe = (name, k) => {
      if (!k || k === kind) return;
      if (!comparisons.has(k)) comparisons.set(k, []);
      comparisons.get(k).push(name);
    };
    if (pose.shapeRule !== 'extrinsic') describe('Extrinsic', shape(g));
    if (pose.shapeRule !== 'intrinsic') describe('Intrinsic', shape(g, 'intrinsic'));
    describe('Physical layout', footprint);
    $('shapeComparison').hidden = !comparisons.size;
    $('shapeComparison').textContent = Array.from(
      comparisons,
      ([k, names]) => names.join(' and ') + ' · ' + shapes[k],
    ).join('\n');
    const dimension = axes?.length === 1 ? '' : axes?.length === 2 ? 'Planar · ' : 'Spatial · ';
    const seam = form.cells.map((j) => cells[j]).join(' + ');
    $('axes').textContent = axes
      ? dimension +
        (seam || axes) +
        (cellbound(g) ? (seam ? ' · Also cellbound' : ' · In one cell') : ' · Across cells')
      : 'Turn to reconnect';
    $('integrity').textContent = split ? (kind ? 'Split in this view' : 'Disconnected') : 'Intact';
    if (changed) $('integrity').textContent = 'Fold changes shape';
    $('integrity').classList.toggle('broken', !!(split || changed));
    for (const el of $('focus').children)
      el.setAttribute('aria-pressed', String(style.focus === el.dataset.focus));
    $('score').innerHTML = e
      .score(g)
      .map((n, j) => '<div><b>' + n + '</b>' + (4 - j) + 'C</div>')
      .join('');
    const locked = w.locked.includes(i);
    $('lock').setAttribute('aria-pressed', String(locked));
    $('lock').textContent = locked ? 'Unlock position' : 'Lock position';
    $('lock').disabled = !kind && !locked;
    $('locksRow').hidden = paired || !!tour;
    const held = w.shapeLocks[i];
    $('shapeLock').setAttribute('aria-pressed', String(!!held));
    $('shapeLock').textContent = held ? 'Unlock ' + shapes[held] : 'Lock shape';
    $('shapeLock').disabled = !kind && !held;
    $('explode').setAttribute('aria-pressed', String(w.view === 'gallery'));
    const lines = ['   XYZW          physical xyz'],
      links = [],
      missing = [];
    g.forEach((j, n) => {
      lines.push('ABCD'[n] + '  ' + ('(' + e.pts[j] + ')').padEnd(14) + '(' + pose.board.xyz[j] + ')');
      g.forEach((k, m) => {
        if (m > n && e.edges[j].includes(k)) {
          const text = 'ABCD'[n] + 'ABCD'[m];
          links.push(text);
          if (!pose.board.edges[j].includes(k)) missing.push(text);
        }
      });
    });
    $('coords').textContent =
      lines.join('\n') +
      '\n4D bonds   ' +
      (links.join(' ') || 'None') +
      '\nHidden     ' +
      (missing.join(' ') || 'None');
    route = physical.route(s, i);
    $('route').textContent = !kind
      ? 'A turn separated these units in 4D. Regrips preserve their positions.'
      : route?.length
        ? 'Shortest regrip · ' + route.join(' → ')
        : 'All four units touch on the physical puzzle.';
    $('rejoin').hidden = !!tour || !route?.length || w.active !== 0;
    $('regrip').hidden = !split;
    $('comparePin').hidden = $('openPair').hidden = paired;
    if (!paired) {
      const m = e.compare(s.groups, w.pin.groups, true);
      $('comparePin').textContent =
        'Pin · ' + w.pin.name + ' · ' + (m.ok ? 'Same family' : 'Different family (' + m.reason + ')');
    }
  }
  function render(skipQuick = false) {
    const { w, s, profile } = read();
    for (const el of tabs) {
      const active = w.tab === el.dataset.tab;
      el.setAttribute('aria-selected', String(active));
      $(el.dataset.tab).hidden = !active;
    }
    if (w.tab === 'turns') turnControls();
    else if (w.tab === 'view') {
      const d = overview(s.groups);
      $('stats').textContent =
        d.fits.toLocaleString() + ' of 3,072 views intact · ' + d.best + ' split at best';
      $('board').value = s.board;
      $('rotation').value = s.rotation;
      if (!skipQuick) quick(profile);
      $('projectInfo').textContent =
        '80 units · 216 stickers. The +W tray stays in its original frame while you rotate the projection.';
    } else pieces();
  }
  return {
    render,
    reset: () => {
      small = camera();
    },
  };
}
