import { $, icon } from './icons.mjs';
import { gameSetup } from './game-setup.mjs';
import { axes } from '../core/moves.mjs';
import { puzzle } from '../core/geometry.mjs';
import { shapeRules } from '../core/shapes.mjs';
import { gameTurns } from '../core/game/turns.mjs';
import { available, matches } from '../core/game/spawn.mjs';
import { gameCommand, newGame } from '../core/game/commands.mjs';
import { gameMap, layerName, pieceName, gamePreviews } from '../view/game-map.mjs';
import { displayedField } from '../view/game-scene.mjs';
import { gameViews } from './game-views.mjs';

const press = (button, on) => button.setAttribute('aria-pressed', String(on));
const coverage = (row, state) => row.positions.filter((i) => state.active.includes(i)).length;

function topOutReason(state, ticket) {
  const taken = new Set(state.stack.flatMap((p) => p.positions));
  const free = puzzle.score(puzzle.pts.flatMap((_, i) => taken.has(i) ? [] : [i]));
  for (const [k, count] of free.entries()) {
    const minimum = Math.min(...ticket.rows.map((row) => row.counts[k]));
    if (minimum > count)
      return `Every ${pieceName(ticket.request)} needs at least ${minimum} × ${4 - k}C. ${count} available.`;
  }
  return 'The open positions cannot form this piece.';
}

function buttons(id, count, select) {
  return Array.from({ length: count }, (_, i) => {
    const button = document.createElement('button');
    button.onclick = () => select(i);
    $(id).append(button);
    return button;
  });
}

export function gameUI({ notify, openSettings }) {
  let session = newGame();
  let axis = 3, side = 1, wide = false;
  let pool, choices, turns, preview, target;
  const map = gameMap($('gameMap'));
  const tickets = gamePreviews($('game'));
  const views = gameViews({
    read: () => session, notify, openSettings, turn: (action) => dispatch('turn', { action }),
    redraw: () => paint(),
  });
  const setup = gameSetup((options) => {
    session = newGame(options);
    axis = 3;
    side = 1;
    wide = false;
    target = null;
    render();
  });
  function paint(old, action) {
    const selected = choices.find((row) => row.key === session.pending?.key);
    const focus = choices.length ? selected : target;
    const view = { state: session.state, axis, side, wide, choices, focus, preview };
    const displayed = displayedField(view);
    map(displayed, views.settings);
    tickets(session.state, views.settings.stack);
    views.update({ ...displayed, state: session.state, displayed: displayed.state }, old, action);
  }

  function dispatch(type, extra) {
    const next = gameCommand(session, { type, revision: session.revision, ...extra });
    if (next === session) return;
    const old = session.state;
    session = next;
    const locked = next.state.pieces - old.pieces;
    if (locked || next.state.queue !== old.queue || type === 'hold') target = null;
    render(locked, type === 'turn' ? old : null, extra?.action);
  }

  function layer(a, s, w = wide) {
    if (session.pending || session.state.over) return;
    axis = a;
    side = s;
    wide = !!s && w;
    controls();
    paint();
  }
  const axisKeys = buttons('gameAxis', 4, (i) => layer(i, side));
  const layerKeys = buttons('gameLayer', 3, (i) => layer(axis, i - 1));
  $('gameWide').onchange = (ev) => layer(axis, side, ev.target.checked);
  const planeKeys = buttons('gamePlanes', 6, (i) => dispatch('turn', { action: turns[i].id }));
  for (const [i, button] of planeKeys.entries()) {
    function ghost(on) {
      preview = on ? turns[i] : null;
      paint();
    }
    button.onpointerenter = (ev) => {
      if (ev.pointerType !== 'touch' && !button.disabled) ghost(true);
    };
    button.onfocus = () => {
      if (button.matches(':focus-visible')) ghost(true);
    };
    button.onpointerleave = button.onblur = () => ghost(false);
  }
  function controls() {
    preview = null;
    turns = gameTurns.filter((t) => t.axis === axis && t.side === side && t.layers === (wide ? 3 : side ? 1 : 2));
    const blocked = session.state.over || !!session.pending;
    $('gameWide').checked = wide;
    $('gameWide').disabled = blocked || !side;
    for (const [i, button] of axisKeys.entries()) {
      button.textContent = axes[i];
      press(button, i === axis);
    }
    for (const [i, button] of layerKeys.entries()) {
      button.textContent = i === 1 ? 'Middle' : layerName(axis, i - 1);
      press(button, i - 1 === side);
    }
    for (const [i, button] of planeKeys.entries()) {
      const turn = turns[i];
      button.dataset.turn = turn.id;
      button.title = turn.name;
      button.setAttribute('aria-label', turn.name);
      button.innerHTML = `<span>${axes[turn.i]}${axes[turn.j]}${turn.angle > 0 ? '+' : '−'}</span>` +
        `<kbd>${i + 1}</kbd>`;
    }
    for (const button of [...axisKeys, ...layerKeys, ...planeKeys]) button.disabled = blocked;
  }

  // A guide marks destinations only. All other allowed matches stay live.
  function fit(delta) {
    const { eligible } = pool;
    if (target && !delta) target = null;
    else if (target) target = eligible[(eligible.indexOf(target) + delta + eligible.length) % eligible.length];
    else target = eligible.reduce((best, row) =>
      coverage(row, session.state) > coverage(best, session.state) ? row : best);
    showFit();
    paint();
  }
  function showFit() {
    const { state } = session;
    const count = pool.eligible.length;
    const blocked = state.over || choices.length > 0;
    $('gameRules').textContent = shapeRules[state.rules.shapeRule].split(' ')[0] +
      (state.rules.priority === 'classic' ? ' · Classic' : '');
    $('gameFitCount').textContent = count + (count === 1 ? ' fit' : ' fits');
    $('gamePanelCount').textContent = count;
    $('gameAim').disabled = blocked;
    $('gamePrevFit').disabled = $('gameNextFit').disabled = blocked || !target || count < 2;
    press($('gameAim'), !!target && !blocked);
    $('gameAim').innerHTML = icon('highlight') + (target && !blocked ? 'Hide fit' : 'Show fit');
    $('gameAimText').textContent = state.over ? topOutReason(state, pool.ticket) : blocked ? '' : target
      ? pieceName(target.letter) + ' · Fit ' + (pool.eligible.indexOf(target) + 1) + ' · ' +
        coverage(target, state) + '/4 in place'
      : '';
  }
  $('gameAim').onclick = () => fit(0);
  $('gamePrevFit').onclick = () => fit(-1);
  $('gameNextFit').onclick = () => fit(1);

  function chooser() {
    $('gameChoose').hidden = !choices.length || !!session.pending;
    $('gameChooser').hidden = !session.pending;
    $('gameTurns').hidden = !!session.pending;
    if (!session.pending) return;
    const holder = $('gameChoices');
    holder.replaceChildren();
    function mark(redraw = true) {
      for (const [i, button] of Array.from(holder.children).entries())
        press(button, choices[i].key === session.pending.key);
      const { revision, pending: { key } } = session;
      $('gameConfirm').disabled = !key;
      $('gameConfirm').onclick = () => dispatch('confirm', { key, revision });
      if (redraw) paint();
    }
    for (const [i, row] of choices.entries()) {
      const button = document.createElement('button');
      button.textContent = (i + 1) + ' · ' + pieceName(row.letter);
      button.title = 'Positions ' + row.key;
      button.onfocus = button.onclick = () => {
        if (!session.pending || row.key === session.pending.key) return;
        session = gameCommand(session, { type: 'preview', revision: session.revision, key: row.key });
        mark();
      };
      button.onpointerenter = (ev) => {
        if (ev.pointerType !== 'touch') button.onclick();
      };
      holder.append(button);
    }
    mark(false);
  }

  function render(locked = 0, old = null, action = null) {
    const { state } = session;
    pool = available(state);
    choices = matches(state, pool);
    $('gameScore').textContent = state.score;
    $('gameCapacity').textContent = state.stack.reduce((n, p) => n + p.positions.length, 0) + '/' + puzzle.pts.length;
    $('gamePieces').textContent = state.pieces;
    $('gameMoves').textContent = state.moves;
    $('gameUndo').disabled = !session.history.length;
    $('gameHold').disabled = state.over || state.holdUsed || !!session.pending;
    $('gameCounts').innerHTML = pool.inventory.map((n, i) =>
      `<span><small>${4 - i}C</small><strong>${n}</strong></span>`).join('');
    $('gameAgain').hidden = !state.over;
    $('game').classList.toggle('choosing', !!session.pending);
    $('game').classList.toggle('gameOver', state.over);
    const message = $('gameMessage');
    const request = pool.ticket.request === 'D/F' ? 'either screw' : pieceName(pool.ticket.request);
    message.classList.toggle('ended', state.over);
    if (state.over) message.textContent = 'Top out · No legal fit for ' + request + '.';
    else if (session.pending) message.textContent = 'Preview a placement, then confirm.';
    else if (choices.length) message.textContent = choices.length + ' matches · Keep turning or choose one.';
    else if (locked) message.textContent = 'Locked ' +
      state.stack.slice(-locked).map((p) => pieceName(p.letter)).join(', ') + ' · +' + locked * 100;
    else message.textContent = 'Form ' + request + ' in four open positions.';
    controls();
    chooser();
    showFit();
    paint(old, action);
  }
  $('gameHelp').onclick = () => $('gameGuide').showModal();
  $('gameNew').onclick = $('gameAgain').onclick = () => setup(session.state.rules);
  $('gameHold').onclick = () => dispatch('hold');
  $('gameUndo').onclick = () => dispatch('undo');
  $('gameChoose').onclick = () => dispatch('choose');
  $('gameCancel').onclick = () => dispatch('cancel');

  function handle(ev) {
    const key = ev.key.toLowerCase();
    if (key === 'h' && ev.shiftKey && !ev.altKey && !ev.ctrlKey && !ev.metaKey) {
      ev.preventDefault();
      if (!ev.repeat) dispatch('hold');
      return;
    }
    if (!session.pending && views.handle(ev)) {
      ev.preventDefault();
      return;
    }
    if (ev.altKey || ev.shiftKey) return;
    if (ev.ctrlKey || ev.metaKey) {
      if (key !== 'z') return;
      ev.preventDefault();
      dispatch('undo');
      return;
    }
    if (session.pending && key === 'escape') dispatch('cancel');
    else if (session.pending || session.state.over || ev.repeat) return;
    else if (key === 'h') dispatch('hold');
    else if (!$('gameMap').hidden && /^[1-6]$/.test(key)) planeKeys[Number(key) - 1].click();
    else if (key === 'arrowleft' || key === 'arrowright') layer((axis + (key === 'arrowleft' ? 3 : 1)) % 4, side);
    else if (key === 'arrowup' || key === 'arrowdown') layer(axis, ((side + (key === 'arrowup' ? 2 : 3)) % 3) - 1);
    else return;
    ev.preventDefault();
  }
  function leave() {
    views.leave();
    $('gameSetup').close();
    $('gameGuide').close();
    preview = null;
  }
  return { show: render, leave, handle, views };
}
