import { defaultShapeRule, shapeRules } from '../core/shapes.mjs';
import { defaultPool, queueIds, isScrew } from '../core/game/pieces.mjs';
import { ruleDefaults, resolutionRules, everyTurn } from '../core/game/rules.mjs';

// Settings can describe the rules without creating a session, building a
// geometry catalog or drawing a seed. The reducer validates the final deal.
const defaults = { ...ruleDefaults, shapeRule: defaultShapeRule, priority: 'all', autoChoose: false,
  eitherScrew: false, seed: '', middleClear: ruleDefaults.middleFull || ruleDefaults.middleShell };
const selection = { group: 'Equal chance per group', position: 'Random position', largest: 'Largest first', smallest: 'Smallest first' };
const choices = {
  shapeRule: shapeRules, priority: { all: 'All 4D', classic: 'Classic priority' },
  gravityDirection: { toward: 'Toward last clear', away: 'Away from last clear', down: 'Down (−Y)', random: 'Random per placement' },
  gravityTiming: { clear: 'After clears', turn: 'Every turn and placement' },
  releaseTiming: { clear: 'One per cleared layer', piece: 'One per new piece', all: 'All after a clear' },
  releaseMethod: selection,
  wholeRebuild: { off: 'Off', all: 'All after a clear', clear: 'One per clear' },
  classicRelease: { off: 'Off', clear: 'One per clear', piece: 'One per piece' },
  classicSelection: { ...selection, weighted: 'Weighted by group size' },
  seed: 'seed',
};

export function ruleField(id, key, label, ticket) {
  const field = key === 'gameRule' ? 'shapeRule' : ticket ? 'pool' : key[4].toLowerCase() + key.slice(5);
  const size = /^size[1-4]$/.test(field) ? Number(field.at(-1)) : undefined;
  const defaultValue = ticket ? defaultPool.includes(ticket) : size
    ? ruleDefaults.releaseSizes.includes(size) : defaults[field];
  if (defaultValue === undefined) throw Error('Unmapped game rule ' + key);
  return { id, key, label, ticket, field, size, defaultValue, row: [id, key, label, defaultValue, choices[field]] };
}

const tickets = Object.values(queueIds);
const legal = (id, shapeRule) => tickets.includes(id) && (id !== queueIds.I || shapeRule !== 'extrinsic');
const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const toggled = (all, list, key, value) => all.filter((id) => id === key ? value : list.includes(id));

export function liveBlock(session, revision, busy) {
  if (session.revision !== revision) return 'The game changed. Reopen this page to edit it.';
  if (session.state.over) return 'This game has ended. Start a new game or undo the last move.';
  if (session.pending) return 'Finish or cancel the placement choice first.';
  if (busy) return 'Wait for the turn to finish.';
  return '';
}

export function ruleDraft(mode, session, remembered = {}) {
  const live = mode === 'current', { revision, state: { rules: before } } = session;
  const rules = structuredClone(before);
  const bags = structuredClone({ ...remembered, [before.shapeRule]: before.pool });
  const initialBags = structuredClone(bags);
  let seed = '', extrinsicCore = rules.virtualCore;
  function setPool(pool) {
    if (live) return;
    rules.pool = pool.filter((id) => legal(id, rules.shapeRule));
    bags[rules.shapeRule] = rules.pool.slice();
  }
  function geometry(key) {
    if (!Object.hasOwn(shapeRules, key)) return;
    if (rules.shapeRule === 'extrinsic') extrinsicCore = rules.virtualCore;
    rules.shapeRule = key;
    rules.pool = (bags[key] ?? rules.pool).filter((id) => legal(id, key));
    rules.virtualCore = key === 'extrinsic' && extrinsicCore;
  }
  function practice() {
    if (live) return;
    extrinsicCore = false;
    Object.assign(rules, structuredClone(ruleDefaults), { autoChoose: false, priority: 'all', eitherScrew: false });
    geometry('intrinsic');
    setPool([queueIds.I]);
    seed = '307';
  }
  function read({ field, size, ticket }) {
    if (size) return rules.releaseSizes.includes(size);
    if (ticket) return rules.pool.includes(ticket);
    if (field === 'middleClear') return rules.middleFull || rules.middleShell;
    return field === 'seed' ? seed : rules[field];
  }
  function write(item, value) {
    const { field, size, ticket } = item;
    if (live && item.setup) return;
    if (field === 'shapeRule') geometry(value);
    else if (field === 'seed') seed = value;
    else if (ticket) setPool(toggled(tickets, rules.pool, ticket, value));
    else if (size) rules.releaseSizes = toggled(ruleDefaults.releaseSizes, rules.releaseSizes, size, value);
    else if (field === 'middleClear') rules.middleFull = rules.middleShell = value;
    else rules[field] = value;
  }
  function dirty() {
    return seed !== '' || !equal(before, rules) || !equal(initialBags, bags);
  }
  function validate() {
    if (!Object.hasOwn(shapeRules, rules.shapeRule) || (rules.virtualCore && rules.shapeRule !== 'extrinsic'))
      return { id: 8101, message: 'Virtual core requires Extrinsic geometry.' };
    if (!Object.hasOwn(choices.priority, rules.priority))
      return { id: 8102, message: 'Choose a placement priority.' };
    if (!rules.pool.length || new Set(rules.pool).size !== rules.pool.length ||
        !rules.pool.every((id) => legal(id, rules.shapeRule)))
      return { id: 8002, message: 'Select at least one legal piece in Geometry and bag.' };
    if (seed !== '' && (!/^\d+$/.test(seed) || Number(seed) > 0xffffffff))
      return { id: 8104, message: 'Enter a whole seed from 0 to 4294967295 or leave it blank.' };
    try { resolutionRules(rules); }
    catch (error) {
      return { id: rules.outerFull || rules.outerShell || rules.middleFull || rules.middleShell ? 8131 : 8110,
        message: error.message };
    }
  }
  function options() {
    const error = validate();
    if (error) throw Error(error.message);
    return { ...structuredClone(rules), ...(seed === '' ? {} : { seed: Number(seed) }) };
  }
  function savedBags() {
    const next = { ...bags, [rules.shapeRule]: rules.pool };
    return Object.fromEntries(Object.entries(next).filter(([, bag]) => bag.length).map(([k, bag]) => [k, bag.slice()]));
  }
  return { mode, live, revision, rules, read, write, dirty, validate, options, savedBags, practice, setPool,
    redeals: () => before.priority !== rules.priority || everyTurn(before) !== everyTurn(rules) };
}

// A disabled search hit can send the player to its actual prerequisite.
// Keep hidden alternate clear switches in the index for both board sizes.
export function ruleDependency({ id, ticket, setup }, { rules: r, live }) {
  if (live && setup) return { locked: true };
  const need = (target, reason, hidden = false) => ({ target, reason, hidden });
  const classic = r.classic;
  if (ticket === queueIds.I && r.shapeRule === 'extrinsic')
    return need(8101, 'I needs Intrinsic or Unfoldable geometry.');
  if (id === 8107 && r.shapeRule !== 'extrinsic') return need(8101, 'Virtual core needs Extrinsic geometry.');
  if (id === 8106 && !r.pool.some(isScrew)) return need(8009, 'Add a screw to the bag first.');
  if (id === 8109 && !r.science) return need(8108, 'Enable For Science first.');
  if (id === 8112 && r.virtualCore) return need(8113, 'Virtual core uses separate middle clear controls.', true);
  if ((id === 8113 || id === 8114) && !r.virtualCore)
    return need(8107, 'Separate middle clear controls require Virtual core.', true);
  if (id >= 8121 && id <= 8125 && !r.gravity) return need(8120, 'Enable gravity first.');
  if (id === 8122 && !(r.middleFull || r.middleShell))
    return need(r.virtualCore ? 8113 : 8112, 'Enable a middle clear first.');
  if (id >= 8130 && id <= 8136) {
    if (classic) return need(8150, 'Classic replaces the usual release schedule.');
    if (id !== 8130 && !r.release) return need(8130, 'Enable group release first.');
    if (id === 8136 && r.releaseTiming === 'all') return need(8135, 'Selection applies when releasing one group at a time.');
  }
  if (id >= 8140 && id <= 8142) {
    if (classic && id === 8140) return need(8150, 'Classic controls settlement separately.');
    if (classic && r.scattered) return need(8159, 'Turn off scattered settlement first.');
    if (!classic && !live && !r.release) return need(8130, 'Enable group release first.');
    if (!classic && id !== 8140 && !r.connected) return need(8140, 'Require connected groups first.');
  }
  if (id > 8150 && id <= 8160 && !classic) return need(8150, 'Enable Classic release rules first.');
  const groups = r.wholeRebuild !== 'off' || r.classicRelease !== 'off';
  if (id === 8152 && !live && !r.fragments) return need(8151, 'Enable moving fragments first.');
  if (id === 8153 && !live && !groups) return need(8157, 'Enable group release or whole-piece rebuilding first.');
  if (id === 8154 && !(r.bandGroups && (live || groups) || r.bandFragments && (live || r.fragments)))
    return need(8153, 'Enable banding for groups or fragments first.');
  if (id === 8158 && r.wholeRebuild !== 'clear' && r.classicRelease === 'off')
    return need(8157, 'Choose a release schedule that selects a group.');
  if (id === 8160 && r.scattered) return need(8159, 'Turn off scattered settlement first.');
}
