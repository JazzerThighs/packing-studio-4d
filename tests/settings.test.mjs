import test from 'node:test';
import assert from 'node:assert/strict';
import {
  appearance, bulkGrid, common, gameCommon, gameCenters, gamePalette, gameRuleIds, gamePoolId,
  gameNames, names, generator, modelFields, outlineFields, outlines, merging, projection,
  looseOffset, offset, pieceSlot,
} from '../dist/ui/startup-defaults.mjs';
import { painterCommon, painterKeys, painterSections } from '../dist/ui/painter-settings.mjs';
import { queueIds } from '../dist/core/game/pieces.mjs';
import { gameCommand, newGame } from '../dist/core/game/commands.mjs';
import { gameFile, readGame } from '../dist/core/game/session.mjs';
import { liveBlock, ruleDraft, ruleDependency } from '../dist/ui/game-rule-draft.mjs';
import { entries, pages, searchSettings, settingsById } from '../dist/ui/settings-routes.mjs';
import { settingsSources } from '../dist/ui/settings-sources.mjs';
import { tuningGroups } from '../dist/input/smartcube-tuning.mjs';
import { format, storageKey, fresh, restore } from '../dist/core/workspace.mjs';
import { draftFormat, paintKey } from '../dist/core/painter.mjs';

const prefs = 'stack-it-up-4d.preferences';
test('every static field, generated slot and rule has one setting ID and one owner', () => {
  const expected = new Map();
  function add(owner, id, profile, key) {
    assert(!expected.has(id), 'Duplicate ID ' + id);
    expected.set(id, { owner, profile, key });
  }
  for (const [owner, rows] of [['packing', common], ['game', gameCommon], ['paint', painterCommon]]) {
    for (const [id, key] of rows) add(owner, id, undefined, key);
  }
  add('game', 7025, undefined, 'compact');
  add('smartcube', 13001, undefined, 'allDevices');
  for (const [, rows] of tuningGroups) for (const [id, key] of rows) add('smartcube', id, undefined, key);
  for (const [key, [id]] of Object.entries(gameRuleIds)) add('game', id, undefined, key);
  for (const ticket of Object.values(queueIds)) add('game', gamePoolId(ticket), undefined, 'bag');
  for (const profile of [...Object.keys(names), ...Object.keys(gameNames), ...painterKeys]) {
    const game = Object.hasOwn(gameNames, profile), paint = painterKeys.includes(profile);
    const owner = paint ? 'paint' : game ? 'game' : 'packing';
    const field = (id, key) => add(owner, offset[profile] + id, profile, key);
    const rows = paint ? painterSections(profile).flatMap(([, fields]) => fields) : [
      ...appearance.filter(([id]) => game ? [11, 12, 27].includes(id) :
        !modelFields.some(([m]) => id === m) && !(id === 52 && profile === 'target')),
      ...modelFields, ...outlines, ...merging, ...generator,
      ...(game ? [...gamePalette, gameCenters] : [...bulkGrid, ...projection]),
    ];
    for (const [id, key] of rows) field(id, key);
    if (!paint) {
      for (const [id, key] of [...modelFields, ...outlineFields]) field(id + looseOffset, key);
      for (let i = 0; i < 8; i++) field(200 + i, 'cells');
    }
    if (profile === 'empty') continue;
    for (let i = 0; i < (game ? 8 : 20); i++) {
      const slot = pieceSlot(profile, i);
      if (game) assert(![3, 5].includes(slot));
      field(70 + slot, 'solids');
      if (!paint) {
        field(70 + looseOffset + slot, 'solids');
        field(100 + slot, 'colors');
      }
    }
  }
  assert.equal(settingsById.size, expected.size);
  for (const [id, { owner, key, profile }] of expected) {
    const item = settingsById.get(id);
    assert.equal(item?.owner, owner, 'owner of ' + id);
    assert.equal(item.key, key);
    assert.equal(item.profile, profile);
    assert(pages.get(item.route).items.includes(item));
    assert.notEqual(item.defaultValue, undefined, 'default of ' + id);
  }
  assert(!entries.some((item) => ['filter', 'shapeRule', 'ranges', 'shapeLocks'].includes(item.key)));
});

test('search matches scoped words and exact short, long and generated IDs', () => {
  const ids = (q) => searchSettings(q).map((item) => item.id);
  for (const text of ['123', '#7024', 'SID 12054', '#6102', 'sid 4379'])
    assert.deepEqual(ids(text), [Number(text.match(/\d+/)[0])]);
  assert.deepEqual(ids('gridlines show painter'), [12054]);
  assert.deepEqual(ids('Explorer keyboard hyperspeedcube'), [115]);
  assert.deepEqual(ids('rule unfoldable'), [8101]);
  assert.deepEqual(ids('bag right screw'), [gamePoolId(queueIds.D)]);
  assert.deepEqual(ids('Stack it up largest first'), [8136, 8158]);
  assert.deepEqual(ids('stack whole opacity').filter((id) => id % 1000 === 11), [6011]);
  assert.deepEqual(ids('Target B available turn rings'), []);
  assert.deepEqual(ids('loose released gameboy'), [5318]);
  assert.deepEqual(ids('bulk show').sort((a, b) => a - b), [1054, 2054, 3054, 7054, 12054]);
  assert.deepEqual(ids('4103'), []);
  assert.deepEqual(ids('Bluetooth devices'), [13001]);
  assert.equal(searchSettings('gyro reset')[0].route, 'controls/smartcube');
  assert.deepEqual(ids('smartcube slice pairing'), [13002]);
  assert.deepEqual(ids('gyro autocompensation'), [13012]);
  assert.equal(searchSettings('gyro diagnostics')[0].route, 'controls/smartcube/monitor');
  assert.equal(settingsById.get(4018).defaultValue, 'solids');
  assert.equal(settingsById.get(11040).defaultValue, true);
  assert.equal(settingsById.get(4079).index, 7);
});

function harness(initial = {}) {
  const raw = new Map(Object.entries(initial));
  const calls = [], errors = [], mounted = {};
  const store = {
    getItem(key) { return raw.get(key) ?? null; },
    setItem(key, value) { calls.push(key); raw.set(key, value); },
    removeItem(key) { calls.push(key); raw.delete(key); },
  };
  const sources = settingsSources({
    active: () => 'none', live: (id) => mounted[id],
    changed: () => assert.fail('inactive preferences touched the visible workspace'),
    storage: () => store, report: (_, message) => errors.push(message),
  });
  return { sources, raw, store, calls, errors, mounted };
}

test('reading and paging are inert and first edits are promoted only on a successful owner save', () => {
  for (const [owner, key, field, value, record] of [
    ['packing', storageKey, 'startView', 'projection', { format, explorer: {}, solver: {} }],
    ['paint', paintKey, 'bulkGrid', false, { format: draftFormat, groups: [] }],
    ['game', prefs, 'split', true, { version: 1 }],
  ]) {
    const { sources, raw, store, calls } = harness();
    sources.get(owner);
    sources.clear();
    const target = sources.get(owner);
    assert.equal(calls.length, 0);
    target.settings[field] = value;
    if (owner === 'game') target.compact = true;
    assert(sources.change(owner, null, field));
    assert(!raw.has(key));
    const stage = calls[0];
    assert.deepEqual(JSON.parse(raw.get(stage)), { version: 1, settings: { [field]: value },
      ...(owner === 'game' ? { view: { compact: true } } : {}) });
    const saved = sources.load(owner);
    assert.equal(saved.record, undefined);
    assert.equal(saved.settings[field], value);
    const set = store.setItem;
    store.setItem = () => { throw Error('quota'); };
    assert(!sources.save(owner, record));
    assert(raw.has(stage));
    store.setItem = set;
    assert(sources.save(owner, { ...record, settings: saved.settings, view: saved.view }));
    assert(!raw.has(stage));
    assert.equal(JSON.parse(raw.get(key)).settings[field], value);
  }
});

test('inactive edits preserve existing saves, history, custom fields, views and game recovery', () => {
  const pack = fresh();
  pack.settings.explorer.extra = 'keep';
  pack.explorer.filter.family = true;
  const game = { version: 1, view: { compact: true, blend: 0.4, cam: { zoom: 82 }, map: true },
    settings: { split: true }, bags: { intrinsic: [1, 12] } };
  const paint = { format: draftFormat, selected: 3, groups: [[1, 2], [3]], board: 2,
    pieceColors: ['#abcdef'], settings: { gap: 8 } };
  const { raw, sources } = harness({
    [storageKey]: JSON.stringify(pack), [prefs]: JSON.stringify(game), [paintKey]: JSON.stringify(paint),
    'stack-it-up-4d.game': 'primary', 'stack-it-up-4d.game.previous': 'previous',
  });
  sources.get('packing').settings.explorer.intact = 15;
  assert(sources.change('packing', 'explorer', 'intact'));
  pack.settings.explorer.intact = 15;
  assert.deepEqual(JSON.parse(raw.get(storageKey)), JSON.parse(JSON.stringify(pack)));
  assert.equal(restore(JSON.parse(raw.get(storageKey))).settings.explorer.intact, 15);
  sources.get('paint').settings.empty.color = '#fedcba';
  assert(sources.change('paint', 'empty', 'color'));
  paint.settings.empty = { color: '#fedcba' };
  assert.deepEqual(JSON.parse(raw.get(paintKey)), paint);
  sources.get('game').settings.split = false;
  assert(sources.change('game', null, 'split'));
  game.settings.split = false;
  assert.deepEqual(JSON.parse(raw.get(prefs)), game);
  assert.equal(raw.get('stack-it-up-4d.game'), 'primary');
  assert.equal(raw.get('stack-it-up-4d.game.previous'), 'previous');
});

test('partial profile edits retain a legacy Painter model across reloads', () => {
  const legacy = { format: draftFormat, groups: [], model: 'gameboy' };
  const { raw, sources } = harness({ [paintKey]: JSON.stringify(legacy) });
  sources.get('paint').settings.empty.color = '#abcd12';
  assert(sources.change('paint', 'empty', 'color'));
  assert.deepEqual(JSON.parse(raw.get(paintKey)), { ...legacy, settings: { empty: { color: '#abcd12' } } });
  const { settings } = sources.load('paint');
  for (const key of painterKeys) assert.equal(settings[key].modelShape, 'gameboy');
  assert.equal(settings.empty.color, '#abcd12');
});

test('a second tab, unreadable storage, or unknown versions never overwrite a save', () => {
  for (const data of ['{', '{"version":2}', '{"version":1,"settings":[]}']) {
    const { raw, sources, errors } = harness({ [prefs]: data });
    const initial = sources.get('game').settings.split;
    sources.get('game').settings.split = !initial;
    assert(!sources.change('game', null, 'split'));
    assert.equal(sources.get('game').settings.split, initial);
    assert.equal(raw.get(prefs), data);
    assert(errors.length);
  }
  const { raw, store, sources, calls, errors } = harness();
  sources.get('paint').settings.gap = 25;
  raw.set(paintKey, 'other tab');
  assert(!sources.change('paint', null, 'gap'));
  assert.equal(raw.get(paintKey), 'other tab');
  assert.equal(sources.get('paint').settings.gap, 0);
  store.getItem = () => { throw Error('access denied'); };
  sources.get('packing').settings.quality = 1;
  assert(!sources.change('packing', null, 'quality'));
  assert.equal(calls.length, 0);
  assert(errors.length >= 2);
});

const rule = (id) => settingsById.get(id);
test('all rule IDs read the reducer defaults and live changes leave setup-only values fixed', () => {
  const game = newGame({ seed: 123 });
  const draft = ruleDraft('current', game);
  for (const item of entries.filter((item) => item.commit === 'rule')) {
    assert.deepEqual(draft.read(item), item.defaultValue, item.label);
    if (!item.setup) continue;
    assert(ruleDependency(item, draft).locked);
    draft.write(item, !item.defaultValue);
    assert.deepEqual(draft.read(item), item.defaultValue);
  }
  draft.practice();
  draft.setPool([]);
  assert(!draft.dirty());
  assert.deepEqual(draft.options(), game.state.rules);
  assert.deepEqual(searchSettings('weighted by group size').map((x) => x.id), [8158]);
  assert.equal(searchSettings('hold for science')[0].key, 'held');
});

test('geometry drafts remember legal bags, validate the entire form and leave game and preferences untouched', () => {
  const game = newGame({ seed: 24 });
  const remembered = { intrinsic: [12, 10], unfoldable: [1, 12] };
  const saved = structuredClone({ game, remembered });
  const draft = ruleDraft('new', game, remembered);
  assert.equal(draft.validate(), undefined);
  for (const seed of ['-1', '2.3', 'abc', '1e2', '4294967296']) {
    draft.write(rule(8104), seed);
    assert.equal(draft.validate().id, 8104);
    assert.throws(() => draft.options());
  }
  for (const seed of ['0', '4294967295', '']) {
    draft.write(rule(8104), seed);
    assert.equal(draft.options().seed, seed ? Number(seed) : undefined);
  }
  draft.write(rule(8107), true);
  draft.write(rule(8101), 'intrinsic');
  assert(!draft.rules.virtualCore);
  assert.deepEqual(draft.rules.pool, [12, 10]);
  draft.write(rule(8011), false);
  draft.write(rule(8101), 'unfoldable');
  assert.deepEqual(draft.rules.pool, [1, 12]);
  draft.write(rule(8101), 'extrinsic');
  assert(draft.rules.virtualCore, 'Returning to Extrinsic restores its core setting');
  draft.write(rule(8105), true);
  assert(!draft.rules.pool.includes(12));
  draft.setPool([]);
  assert.equal(draft.validate().id, 8002);
  draft.write(rule(8101), 'intrinsic');
  assert.deepEqual(draft.rules.pool, [12]);
  draft.practice();
  const practice = draft.options();
  assert.equal(practice.seed, 307);
  assert.deepEqual(draft.savedBags(), { intrinsic: [12], unfoldable: [1, 12] });
  assert.deepEqual({ game, remembered }, saved);
  const started = newGame(practice);
  assert.deepEqual(readGame(gameFile(started)).state, started.state);
});

test('clear, gravity, release and Classic dependencies follow edits across pages', () => {
  const draft = ruleDraft('new', newGame({ seed: 307 }));
  const set = (id, value) => draft.write(rule(id), value);
  const needs = (id) => ruleDependency(rule(id), draft)?.target;
  assert.equal(needs(8113), 8107);
  set(8110, false);
  set(8112, false);
  assert.equal(draft.validate().id, 8110);
  assert.equal(needs(8122), 8112);
  set(8107, true);
  set(8114, true);
  assert(draft.read(rule(8112)));
  assert.equal(needs(8112), 8113);
  assert.equal(needs(8122), undefined);
  set(8124, 'turn');
  assert(draft.redeals());
  set(8120, false);
  assert(!draft.redeals());
  assert.equal(needs(8123), 8120);
  for (let i = 8131; i <= 8134; i++) set(i, false);
  assert.equal(draft.validate().id, 8131);
  set(8150, true);
  assert.equal(needs(8130), 8150);
  assert.equal(draft.validate(), undefined);
  assert.equal(needs(8152), 8151);
  set(8151, true);
  set(8152, true);
  assert.equal(needs(8154), undefined);
  set(8159, true);
  assert.equal(needs(8160), 8159);
  assert.equal(needs(8141), 8159);
  assert.equal(needs(8109), 8108);
  set(8108, true);
  assert.equal(needs(8109), undefined);
});

test('live Apply and piece replacement protect the revision, queue and random stream', () => {
  const game = newGame({ seed: 234 });
  const draft = ruleDraft('current', game);
  draft.write(rule(8108), true);
  const applied = gameCommand(game, { type: 'rules', rules: draft.options(), revision: draft.revision });
  assert.equal(applied.revision, game.revision + 1);
  assert.equal(gameCommand(applied, { type: 'rules', rules: game.state.rules, revision: draft.revision }), applied);
  assert.equal(gameCommand(applied, { type: 'replace', slot: 'held', id: 1, revision: draft.revision }), applied);
  assert.equal(gameCommand(applied, { type: 'replace', slot: 'next', id: 1, revision: applied.revision }), applied);
  assert.equal(applied.state.rng, game.state.rng);
  assert.deepEqual(applied.state.queue, game.state.queue);
  assert(liveBlock(applied, draft.revision, false));
  assert(liveBlock(game, draft.revision, true));
  assert(liveBlock({ ...game, pending: {} }, draft.revision, false));
  assert(liveBlock({ ...game, state: { ...game.state, over: true } }, draft.revision, false));
  assert(!liveBlock(game, draft.revision, false));
  assert.deepEqual(gameCommand(applied, { type: 'undo' }).state, game.state);
});
