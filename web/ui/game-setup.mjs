import { $ } from './icons.mjs';
import { defaultPool, ticketCode, queueIds, isScrew } from '../core/game/pieces.mjs';
import { gameCatalog } from '../core/game/catalog.mjs';
import { pieceName } from '../view/game-map.mjs';
import { liveBlock, ruleDependency, ruleDraft } from './game-rule-draft.mjs';
import { settingsById } from './settings-routes.mjs';

const descriptions = {
  geometry: 'Choose the shape rule and the pieces drawn in each bag. J/L and S/Z each accept both orientations. A blank seed gives a fresh deal.',
  practice: 'Priority determines which placements count. For Science enables Undo across locks and piece changes under Current puzzle.',
  clears: 'A full outer cell needs 27 units. Shells and ordinary middle slices need 26. Each clearing layer scores 500 points.',
  gravity: 'Move whole layers together or let connected fragments fall separately. Each cascade starts another gravity event.',
  release: 'Choose which groups leave the Stack and how they must fit together at the next lock.',
  classic: 'Classic replaces the usual release schedule. Switching it off keeps moving groups and removes their bands.',
};
function element(tag, text, className) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text) el.textContent = text;
  return el;
}
const note = (text) => element('p', text, 'settingNote');
function button(text, run, id) {
  const b = element('button', text);
  b.type = 'button';
  if (id) b.id = id;
  b.onclick = run;
  return b;
}
function show(el) {
  if (!el) return;
  el.focus({ preventScroll: true });
  el.scrollIntoView({ block: 'nearest' });
}
function reference(node, intro) {
  const controls = $('controls');
  controls.prepend(note('Open Stack It Up to edit these rules. Geometry, seed and bag choices require a new game.'));
  if (intro) controls.append(note(intro));
  const fields = new Map();
  for (const item of node.items) {
    const row = element('div', item.label + ' · #' + item.id, 'ruleReference');
    const choices = item.row[4];
    if (typeof choices === 'object') row.append(element('small', Object.values(choices).join(' / ')));
    if (item.ticket) row.append(element('small', pieceName(ticketCode(item.ticket))));
    row.tabIndex = -1;
    fields.set(item.id, row);
    controls.append(row);
  }
  return { reveal(item) {
    const row = fields.get(item.id);
    row.classList.add('match');
    show(row);
  } };
}

// One draft spans the rule pages, including a search and its Back stack.
// A setup-only search hit explicitly requests the New game draft.
export function gameSetup({ game, make, close, cancel }) {
  let draft;
  function clear() { draft = null; }
  function switchTo(mode) {
    if (draft?.mode === mode) return true;
    if (draft?.dirty() && !confirm('Discard the unapplied game rule changes?')) return false;
    const api = game();
    draft = mode && api ? ruleDraft(mode, api.read(), api.bags) : null;
    return true;
  }
  function transition(page, item) {
    if (page?.route !== 'rules' && !page?.route.startsWith('rules/')) return switchTo(null);
    return switchTo(item?.setup ? 'new' : draft?.mode ?? 'current');
  }
  function mount(node, target, choose, rebuild) {
    const api = game(), controls = $('controls'), slug = node.route.split('/')[1];
    if (!api) return reference(node, descriptions[slug]);
    if (!draft) switchTo('current');
    const current = draft, { live, rules } = current;
    const modes = element('div', '', 'segments ruleModes');
    modes.setAttribute('role', 'group');
    modes.setAttribute('aria-label', 'Game rules for');
    for (const [mode, name] of [['current', 'Current game'], ['new', 'New game']]) {
      const b = button(name, () => {
        if (mode === current.mode || !switchTo(mode)) return;
        rebuild();
        $('rule-' + mode).focus({ preventScroll: true });
      }, 'rule-' + mode);
      b.setAttribute('aria-pressed', String(mode === current.mode));
      modes.append(b);
    }
    controls.prepend(modes);
    if (!live) {
      const save = button('Save current game', api.save, 'gameDraftSave');
      const warning = element('div', 'Start replaces the current game.', 'ruleSave');
      warning.append(save);
      modes.after(warning);
    } else if (slug === 'geometry') {
      modes.after(note('These settings are locked for this deal. Choose New game above to change them.'));
    } else if (!slug) {
      modes.after(note('Apply updates this game. Changing priority or every-turn gravity can re-deal Active.'));
    }
    if (descriptions[slug]) controls.append(note(descriptions[slug]));
    const fields = new Map(), help = element('div', '', 'settingDependency');
    help.hidden = true;
    controls.append(help);
    const extra = note('');
    function updateField(item, value) {
      current.write(item, value);
      sync();
    }
    function field(item, parent = controls) {
      const model = { [item.key]: current.read(item) };
      const label = item.ticket ? pieceName(ticketCode(item.ticket)) : item.label;
      const row = make({ ...item, label }, model, () => updateField(item, model[item.key]));
      const input = row.querySelector('input,select');
      if (item.ticket) input.value = item.ticket;
      fields.set(item.id, { item, input, row });
      parent.append(row);
    }
    if (slug === 'geometry') {
      for (const item of node.items.filter((item) => !item.ticket)) field(item);
      const heading = element('div', '', 'ruleBagHeading');
      heading.append(element('strong', 'Pieces in each bag'));
      const bag = element('div');
      bag.id = 'gamePool';
      if (!live) heading.append(button('Default', () => {
        current.setPool(defaultPool);
        rules.eitherScrew = false;
        sync();
      }, 'gameDefaults'), button('None', () => { current.setPool([]); sync(); }, 'gameNone'));
      controls.append(heading, bag);
      for (const item of node.items.filter((item) => item.ticket)) field(item, bag);
      if (!live) controls.append(button('Set up I practice', () => {
        current.practice();
        sync();
      }, 'gamePractice'));
    } else for (const item of node.items) field(item);
    controls.append(extra);

    const footer = element('div', '', 'ruleActions');
    const error = element('div');
    error.id = 'gameRuleError';
    error.setAttribute('role', 'status');
    const status = element('span');
    const commit = button(live ? 'Apply' : 'Start', () => {
      sync();
      if (commit.disabled || current !== draft || !footer.isConnected) return;
      try {
        if (!api.commit(current)) return fail('The game changed. Reopen Game rules and try again.');
        clear();
        close();
      } catch (reason) { fail(reason.message); }
    }, 'gameStart');
    commit.className = 'primary';
    footer.append(error, status, button('Cancel', cancel, 'gameDraftCancel'), commit);
    $('settingDefault').after(footer);
    let frame;
    function fail(message) {
      error.hidden = false;
      error.textContent = message;
      commit.disabled = true;
    }
    function sync() {
      cancelAnimationFrame(frame);
      const busy = api.busy();
      const blocked = live ? liveBlock(api.read(), current.revision, busy) :
        api.read().revision !== current.revision ? 'The game changed. Reopen Game rules.' : '';
      const problem = current.validate();
      const dirty = current.dirty();
      status.textContent = (live ? 'Current game' : 'New game') + (dirty ? ' · Edited' : '');
      error.replaceChildren();
      if (blocked) error.textContent = blocked;
      else if (problem) {
        const issue = settingsById.get(problem.id);
        error.append(problem.message, ' ', button(issue.label, () => choose(issue)));
      } else if (live && current.redeals()) error.textContent = 'Applying these rules will re-deal Active.';
      error.hidden = !error.textContent;
      commit.disabled = !!(blocked || problem || live && !dirty);
      for (const { item, input, row } of fields.values()) {
        const dependency = ruleDependency(item, current);
        const value = current.read(item);
        if (input.type === 'checkbox') input.checked = value;
        else if (input.value !== value) input.value = value;
        row.hidden = !!dependency?.hidden;
        input.disabled = !!dependency || !!blocked && !busy;
        input.title = dependency?.reason ?? (dependency?.locked ? 'Choose New game to change this setting.' : '');
      }
      help.hidden = true;
      if (target) {
        const dep = ruleDependency(target, current);
        if (dep?.target) {
          const required = settingsById.get(dep.target);
          help.replaceChildren(target.label + ' · ' + dep.reason + ' ',
            button(required.label + ' · #' + required.id, () => choose(required)));
          help.hidden = false;
        }
      }
      const info = [];
      if (slug === 'geometry') {
        if (rules.shapeRule === 'extrinsic') info.push('I needs Intrinsic or Unfoldable geometry.');
        if (rules.virtualCore) info.push('Use 81 positions. If no ordinary fit remains, preview a placement through the fixed 0C.');
        if (rules.eitherScrew && rules.pool.some(isScrew)) info.push('Each checked screw adds one draw. Build either hand to lock it.');
        if (rules.shapeRule === 'intrinsic' && rules.pool.length === 1 && rules.pool[0] === queueIds.I &&
            current.read({ field: 'seed' }) === '307') info.push('Try −Y ZW+, middle Y ZW−, then +W YZ+.');
      } else if (slug === 'release') {
        info.push(rules.classic ? 'Classic controls release timing. Shape restrictions below still apply.' :
          !rules.release ? 'No new groups will leave the Stack.' : rules.releaseTiming === 'all' ?
          'Every eligible group moves with Active after the cascade.' : rules.releaseMethod === 'position'
            ? 'Each attempt samples one of ' + (rules.virtualCore ? 81 : 80) + ' positions. Empty or ineligible positions miss.'
            : 'Each selected group moves with Active until the next lock.');
      }
      extra.textContent = info.join(' ');
      extra.hidden = !info.length;
      if (busy && live) frame = requestAnimationFrame(sync);
    }
    sync();
    return {
      reset(item) { updateField(item, item.defaultValue); },
      reveal(item) {
        const { input, row } = fields.get(item.id);
        row.classList.add('match');
        show(help.hidden ? input.disabled ? row.querySelector('.sid') : input : help.querySelector('button'));
      },
      dispose() { cancelAnimationFrame(frame); footer.remove(); },
    };
  }
  return { transition, clear, mount, dirty: () => !!draft?.dirty() };
}

// Replacements always use the committed session, never a rule draft.
export function scienceEditor(api, choose) {
  const controls = $('controls'), fields = new Map();
  let session = api.read(), frame;
  const { rules } = session.state;
  const message = note('');
  message.setAttribute('role', 'status');
  controls.append(message);
  const link = (id, label) => button(label, () => choose(settingsById.get(id)));
  const science = link(8108, 'Edit For Science rules');
  const next = link(8109, 'Edit Choose next piece');
  const block = () => liveBlock(api.read(), session.revision, api.busy());
  const value = (slot) => slot === 'held' ? session.state.held : session.state.queue[slot === 'current' ? 0 : 1];
  const selection = (el) => el.value === '' ? null : Number(el.value);
  const changed = (slot) => selection(fields.get(slot).select) !== value(slot);
  function sync() {
    cancelAnimationFrame(frame);
    const reason = block();
    message.textContent = reason || (!rules.science ? 'Enable For Science and apply the rule before editing pieces.' :
      'Set Build deals new Active units. Set Hold preserves the current Hold limit.');
    for (const [slot, { select, apply }] of fields) {
      select.disabled = !!reason;
      apply.disabled = !!reason || !changed(slot);
    }
    if (api.busy()) frame = requestAnimationFrame(sync);
  }
  if (!rules.science) controls.append(science);
  else {
    const grid = element('div');
    grid.id = 'gameEditors';
    controls.append(grid);
    for (const [slot, name] of [['current', 'Build'], ['held', 'Hold'], ['next', 'Next']]) {
      if (slot === 'next' && !rules.chooseNext) {
        controls.append(note('To replace the first preview, enable Choose next piece.'), next);
        continue;
      }
      const label = element('label', name), select = element('select');
      select.id = 'gameEdit-' + slot;
      if (slot === 'held') select.add(new Option('Empty', ''));
      for (const ticket of Object.values(gameCatalog(rules.shapeRule)))
        select.add(new Option(pieceName(ticket.request), ticket.id));
      select.value = value(slot) ?? '';
      select.onchange = sync;
      label.append(select);
      const apply = button('Set ' + name, () => {
        if (!grid.isConnected || block() || !changed(slot)) return sync();
        if (!api.replace(session.revision, slot, value(slot), selection(select))) {
          message.textContent = 'This selection is no longer available. Reopen For Science.';
          return;
        }
        session = api.read();
        select.value = value(slot) ?? '';
        sync();
        if (!block()) message.textContent = name + ' updated. Use Undo in the game to reverse it.';
      }, 'gameSet-' + slot);
      fields.set(slot, { select, apply });
      grid.append(label, apply);
    }
  }
  sync();
  return {
    dirty: () => [...fields.keys()].some(changed),
    reveal(item) { show(fields.get(item.key)?.select ?? (rules.science ? next : science)); },
    dispose() { cancelAnimationFrame(frame); },
  };
}
