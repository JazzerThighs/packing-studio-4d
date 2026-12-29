import { $, icon } from './icons.mjs';
import { liveBlock } from './game-rule-draft.mjs';
import { axes } from '../core/moves.mjs';
import { puzzle } from '../core/geometry.mjs';
import { shapeRules } from '../core/shapes.mjs';
import { gameTurns, splitsBand } from '../core/game/turns.mjs';
import { available, matches } from '../core/game/spawn.mjs';
import { earlyGroups, gameCommand, newGame, importGame } from '../core/game/commands.mjs';
import { core, capacity } from '../core/game/lattice.mjs';
import { gameStorage } from './game-storage.mjs';
import { gameHints } from './game-hints.mjs';
import { sessionTools } from './game-session.mjs';
import { clearLayers, gravityTarget } from '../core/game/resolve.mjs';
import { gameMap, layerName, pieceName, gamePreviews } from '../view/game-map.mjs';
import { displayedField } from '../view/game-scene.mjs';
import { gameViews } from './game-views.mjs';

const press = (button, on) => button.setAttribute('aria-pressed', String(on));
const coverage = (row, state) => row.positions.filter((i) => state.active.includes(i)).length;

function topOutReason(state, ticket) {
  if (state.rules.virtualCore) return 'No ordinary or virtual core placement is available.';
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

export function gameUI({ notify, sources }) {
  const warnings = new Set();
  $('gameDismissWarning').onclick = () => { $('gameSaveWarning').hidden = true; };
  const storage = gameStorage((message) => {
    if (warnings.has(message)) return;
    warnings.add(message);
    $('gameSaveMessage').textContent = [...warnings].join(' ');
    $('gameSession').classList.add('saveWarning');
    $('gameSaveWarning').hidden = false;
  }, sources);
  let session = storage.session ?? newGame();
  let axis = 3, side = 1, wide = false;
  let pool, choices, turns, preview, target;
  const map = gameMap($('gameMap'));
  const tickets = gamePreviews($('game'));
  const views = gameViews({
    read: () => session, notify, turn: (action) => dispatch('turn', { action }),
    redraw: () => {
      hints.update(views.settings.placementGlow, choices);
      $('gameAgain').hidden = !session.state.over || !views.settings.topOutShortcut;
      paint();
    },
    settings: storage.settings, saved: storage.view,
    remember: (settings, view) => storage.savePreferences(settings, storage.bags, view),
  });
  const hints = gameHints({ read: () => session, notify, show(turn) {
    axis = turn.axis;
    side = turn.side;
    wide = turn.layers === 3;
    target = null;
    controls();
    preview = turn;
    showFit();
    paint();
  } });
  function start(options, bags) {
    const next = newGame(options);
    views.cancel();
    session = { ...next, revision: session.revision + 1 };
    if (bags) Object.assign(storage.bags, bags);
    axis = 3;
    side = 1;
    wide = false;
    target = null;
    views.flush();
    render();
  }
  const read = () => session;
  const save = sessionTools({ read, dispatch, notify, restore: (restored) => {
    views.cancel();
    session = importGame(session, restored);
    target = null;
    render();
  } });
  function paint(old, action) {
    const selected = choices.find((row) => row.key === session.pending?.key);
    const fallback = session.state.fallback;
    const focus = fallback ? selected ?? choices[0] : choices.length ? selected : target;
    const blocked = new Set(pool.settlement.blocked.map((item) => item.groupId));
    const hint = hints.at(preview?.id);
    for (const [i, button] of planeKeys.entries()) {
      if (hint && turns[i].id === hint.id) button.setAttribute('aria-current', 'true');
      else button.removeAttribute('aria-current');
    }
    const view = { state: session.state, axis, side, wide, choices: fallback ? [] : choices, focus, preview, blocked, hint };
    const inset = $('gameCore'), state = session.state;
    inset.hidden = !state.rules.virtualCore;
    if (!inset.hidden) {
      const fixed = state.stack.find((g) => g.positions.includes(core));
      const loose = state.released.find((g) => g.positions.includes(core));
      inset.classList.toggle('target', !!focus?.core);
      inset.textContent = '0C · ' + (fixed ? 'Stack ' + fixed.id + ' · ' + fixed.letter
        : loose ? 'R' + loose.groupId : focus?.core ? 'Preview' : 'Open');
    }
    const displayed = displayedField(view);
    map(displayed, views.settings);
    tickets(session.state, views.settings.stack);
    views.update({ ...displayed, state: session.state, displayed: displayed.state }, old, action);
  }

  function dispatch(type, extra) {
    if (type === 'turn' && splitsBand(session.state, extra.action)) {
      notify('That turn would split a white band.');
      return;
    }
    if (['rules', 'replace', 'lockBand'].includes(type) && views.busy())
      return notify('Wait for the turn to finish.');
    const next = gameCommand(session, { type, revision: session.revision, ...extra });
    if (next === session) return;
    if (type !== 'turn') views.cancel();
    const old = session.state;
    session = next;
    const locked = next.state.pieces - old.pieces;
    if (locked || next.state.queue !== old.queue || type !== 'turn') target = null;
    render(next.events, type === 'turn' || locked > 0 && type !== 'undo' ? old : null, extra?.action);
    return true;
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
      hints.mark(button, turn.id);
      button.setAttribute('aria-label', turn.name);
      button.innerHTML = `<span>${axes[turn.i]}${axes[turn.j]}${turn.angle > 0 ? '+' : '−'}</span>` +
        `<kbd>${i + 1}</kbd>`;
    }
    for (const button of [...axisKeys, ...layerKeys, ...planeKeys]) button.disabled = blocked;
    for (const [i, button] of planeKeys.entries()) if (splitsBand(session.state, turns[i].id)) {
      button.disabled = true;
      button.title = 'This turn would split a white band.';
    }
  }

  // A guide marks destinations only. All other allowed matches stay live.
  function fit(delta) {
    preview = null;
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
    const blocked = state.over || !count || choices.length > 0 || state.fallback;
    $('gameRules').textContent = shapeRules[state.rules.shapeRule].split(' ')[0] +
      (state.rules.priority === 'classic' ? ' · Classic priority' : '') +
      (state.rules.classic ? ' · Classic release' : '') +
      (state.fragmentTurns ? ' · Fragments ×' + state.fragmentTurns : '');
    const plane = gravityTarget(state);
    if (plane) $('gameRules').textContent += ' · ' +
      (state.rules.gravityDirection === 'away' ? 'Away ' : 'Toward ') + plane.key;
    $('gameFitCount').textContent = count + (count === 1 ? ' fit' : ' fits');
    $('gamePanelCount').textContent = count;
    $('gameAim').disabled = blocked;
    $('gamePrevFit').disabled = $('gameNextFit').disabled = blocked || !target || count < 2;
    press($('gameAim'), !!target && !blocked);
    $('gameAim').innerHTML = icon('highlight') + (target && !blocked ? 'Hide fit' : 'Show fit');
    $('gameAimText').textContent = state.over ? state.released.length
      ? 'No fit leaves room for every released group.' : topOutReason(state, pool.ticket) : blocked ? '' : target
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
      if (redraw) storage.save(session);
      if (session.state.fallback) {
        const index = choices.findIndex((row) => row.key === session.pending.key);
        holder.querySelector('output').textContent = (index + 1) + ' / ' + choices.length;
      } else {
        for (const [i, button] of Array.from(holder.children).entries())
          press(button, choices[i].key === session.pending.key);
      }
      const { revision, pending: { key } } = session;
      $('gameConfirm').disabled = !key;
      $('gameConfirm').onclick = () => dispatch('confirm', { key, revision });
      if (redraw) paint();
    }
    if (session.state.fallback) {
      for (const delta of [-1, 0, 1]) {
        const control = document.createElement(delta ? 'button' : 'output');
        holder.append(control);
        if (!delta) continue;
        control.textContent = delta < 0 ? 'Previous' : 'Next';
        control.disabled = choices.length < 2;
        control.onclick = () => {
          const index = choices.findIndex((row) => row.key === session.pending.key);
          const row = choices[(index + delta + choices.length) % choices.length];
          session = gameCommand(session, { type: 'preview', revision: session.revision, key: row.key });
          mark();
        };
      }
      return mark(false);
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

  function render(events = [], old = null, action = null) {
    storage.save(session);
    const { state } = session;
    pool = available(state);
    if (target && !pool.eligible.includes(target)) target = null;
    choices = matches(state, pool);
    const locks = events.filter((e) => e.type === 'lock');
    const clears = events.flatMap((e) => e.layers ?? []);
    const released = events.flatMap((e) => e.groups && e.type === 'release' ? e.groups : []);
    const points = events.reduce((sum, e) => sum + (e.points ?? 0), 0);
    $('gameScore').textContent = state.score;
    $('gameClears').textContent = state.clears;
    $('gameClears').title = clears.map((key) => clearLayers.find((layer) => layer.key === key).name).join(', ');
    $('gameReleased').hidden = !state.released.length;
    $('gameReleaseCount').textContent = state.released.length;
    $('gameReleased').title = state.released.map((g) =>
      'R' + g.groupId + ' · ' + g.positions.length + ' units · Placement ' + g.id).join('\n');
    $('gameCapacity').textContent = state.stack.reduce((n, p) => n + p.positions.length, 0) + '/' + capacity(state.rules);
    $('gamePieces').textContent = state.pieces;
    $('gameMoves').textContent = state.moves;
    $('gameUndo').disabled = !session.history.length;
    $('gameHold').disabled = state.over || state.holdUsed || !!session.pending;
    $('gameCounts').innerHTML = puzzle.score(state.active).map((n, i) =>
      `<span><small>${4 - i}C</small><strong>${n}</strong></span>`).join('');
    $('gameAgain').hidden = !state.over || !views.settings.topOutShortcut;
    $('gameBands').hidden = !!session.pending || !earlyGroups(state).length;
    $('game').classList.toggle('choosing', !!session.pending);
    $('game').classList.toggle('gameOver', state.over);
    const message = $('gameMessage');
    const request = pool.ticket.request === 'D/F' ? 'either screw' : pieceName(pool.ticket.request);
    const blockers = pool.settlement.blocked.map((g) => 'R' + g.groupId + ' ' + g.reason);
    message.title = blockers.join(' · ');
    message.classList.toggle('blocked', blockers.length > 0);
    message.classList.toggle('ended', state.over);
    if (state.over) message.textContent = 'Top out · No legal fit for ' + request + '.';
    else if (session.pending) message.textContent = 'Preview a placement, then confirm.';
    else if (blockers.length) message.textContent = blockers[0] +
      (blockers.length > 1 ? ' · ' + (blockers.length - 1) + ' more blocked' : '') + ' · Keep turning';
    else if (state.fallback) message.textContent = choices.length
      ? pool.coreOnly ? 'Virtual core · Choose a placement through 0C.' : 'Crowded field · Preview a fit.'
      : 'Move released groups clear.';
    else if (choices.length === 1) message.textContent = 'Band locked · Choose to place the ready piece.';
    else if (choices.length) message.textContent = choices.length + ' matches · Keep turning or choose one.';
    else if (points) message.textContent = [
      locks.length === 1 ? 'Locked ' + pieceName(locks[0].placement.letter) : locks.length ? locks.length + ' locks' : '',
      clears.length ? clears.length + (clears.length === 1 ? ' clear' : ' clears') : '',
      released.length ? released.length + ' released' : '', '+' + points,
    ].filter(Boolean).join(' · ');
    else if (!pool.fits.length) message.textContent = 'Keep turning to settle the Stack.';
    else if (state.released.length) message.textContent = 'Released groups ready · Form ' + request;
    else message.textContent = 'Form ' + request + ' in four open positions.';
    controls();
    hints.update(views.settings.placementGlow, choices);
    chooser();
    showFit();
    paint(old, action);
  }
  $('gameHelp').onclick = () => $('gameGuide').showModal();
  $('gameNew').onclick = $('gameAgain').onclick = () => {
    if (confirm('Restart with current rules and bag? This replaces your progress with a fresh deal. ' +
        'For custom setup, open Settings → Game rules → New game.')) start(session.state.rules);
  };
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
    hints.leave();
    views.leave();
    $('gameSessionDialog').close();
    $('gameGuide').close();
    preview = null;
  }
  // This is the only bridge from Settings to a committed game. Always
  // recheck the revision and live guards, even for a previously enabled button.
  const rules = {
    read, save, busy: views.busy, bags: storage.bags,
    commit(draft) {
      if (draft.revision !== session.revision || draft.validate()) return false;
      if (draft.live) {
        if (!draft.dirty() || liveBlock(session, draft.revision, views.busy())) return false;
        return dispatch('rules', { rules: draft.options(), revision: draft.revision });
      }
      start(draft.options(), draft.savedBags());
      return true;
    },
    replace(revision, slot, previous, id) {
      const { state } = session;
      if (liveBlock(session, revision, views.busy()) || !state.rules.science ||
          (slot === 'next' && !state.rules.chooseNext) ||
          ({ current: state.queue[0], held: state.held, next: state.queue[1] })[slot] !== previous) return false;
      return dispatch('replace', { slot, id, revision });
    },
  };
  return { show: render, leave, handle, views, rules };
}
