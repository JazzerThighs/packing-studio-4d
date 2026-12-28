import test from 'node:test';
import assert from 'node:assert/strict';
import {
  appearance, bulkGrid, common, gameCommon, gameCenters, gamePalette, gameRuleIds, gamePoolId,
  gameNames, names, generator, modelFields, outlineFields, outlines, merging, projection,
  looseOffset, offset, pieceSlot,
} from '../dist/ui/startup-defaults.mjs';
import { painterCommon, painterKeys, painterSections } from '../dist/ui/painter-settings.mjs';
import { queueIds } from '../dist/core/game/pieces.mjs';
import { entries, pages, searchSettings, settingsById } from '../dist/ui/settings-routes.mjs';
import { settingsSources } from '../dist/ui/settings-sources.mjs';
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
    if (item.commit !== 'rule') assert.notEqual(item.defaultValue, undefined, 'default of ' + id);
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
