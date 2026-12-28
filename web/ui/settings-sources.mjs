import { storageKey, format } from '../core/workspace.mjs';
import { draftFormat, paintKey } from '../core/painter.mjs';
import { cleanSettings, palettes } from './startup-defaults.mjs';
import { painterDefaults } from './painter-settings.mjs';
import { owners } from './settings-routes.mjs';

const records = {
  packing: { key: storageKey, valid: (data) => data.format === format && data.explorer && data.solver },
  game: { key: 'stack-it-up-4d.preferences', valid: (data) => data.version === 1 },
  paint: { key: paintKey, valid: (data) => data.format === draftFormat && Array.isArray(data.groups) },
};
const object = (x) => x && typeof x === 'object' && !Array.isArray(x);
const clean = (owner, data) => owner === 'paint'
  ? painterDefaults(data?.settings, data?.model) : cleanSettings(data?.settings, owner === 'game');

// An inactive edit must not serialize a normalized copy of the whole save.
// Only touch changed preferences, including coupled fields and generated slots.
function patch(destination, before, after) {
  for (const [key, value] of Object.entries(after)) {
    const old = before?.[key];
    if (JSON.stringify(old) === JSON.stringify(value)) continue;
    if (object(value) && object(old)) {
      if (!object(destination[key])) destination[key] = {};
      patch(destination[key], old, value);
    } else destination[key] = value;
  }
}

// The live owner still controls its own redraw, save timing, and document
// validation. Other owners can be inspected without constructing their UI.
export function settingsSources({ active, live, changed, report, storage = () => localStorage }) {
  const states = new Map(), editors = new Map();
  function protect(owner, message) {
    const state = states.get(owner);
    state.error = owners[owner].title + ' · ' + message;
    report(owner, state.error);
  }
  function read(owner) {
    const { key, valid } = records[owner];
    const state = { key, stage: key + '.settings.v1', raw: null, staged: null };
    states.set(owner, state);
    try {
      state.raw = storage().getItem(key);
      if (state.raw === null) state.staged = storage().getItem(state.stage);
      const raw = state.raw ?? state.staged;
      if (raw !== null) {
        const data = JSON.parse(raw);
        if (!object(data) || !(state.raw === null ? data.version === 1 : valid(data)) ||
            (data.settings != null && !object(data.settings))) throw Error();
        return data;
      }
    } catch {
      protect(owner, 'The save is unavailable or incompatible. Existing data is protected.');
    }
  }
  function load(owner) {
    editors.delete(owner);
    const data = read(owner);
    const state = states.get(owner);
    return { record: state.raw === null ? undefined : data, settings: clean(owner, data),
      view: data?.view, error: state.error };
  }
  function write(owner, record, preferencesOnly) {
    const state = states.get(owner);
    if (state.error) return false;
    const { key, raw, stage, staged } = state;
    try {
      const store = storage();
      if (store.getItem(key) !== raw || (raw === null && store.getItem(stage) !== staged)) {
        protect(owner, 'This save changed in another tab. Saving paused. Reload before editing again.');
        return false;
      }
      const next = JSON.stringify(record);
      if (preferencesOnly && raw === null) {
        store.setItem(stage, next);
        state.staged = next;
      } else {
        if (next !== raw) store.setItem(key, next);
        state.raw = next;
        if (staged !== null) {
          store.removeItem(stage);
          state.staged = null;
        }
      }
      return true;
    } catch {
      report(owner, owners[owner].title + ' · Could not save changes in this browser.');
      return false;
    }
  }
  function get(owner) {
    const mounted = live(owner);
    if (owner === active()) return mounted;
    if (!editors.has(owner)) {
      const data = mounted ? null : read(owner);
      const values = {
        settings: mounted ? structuredClone(mounted.settings) : clean(owner, data),
        compact: mounted ? mounted.compact : data?.view?.compact === true,
      };
      editors.set(owner, { before: structuredClone(values), values,
        colors: mounted?.colors ?? data?.pieceColors ?? palettes.studio });
    }
    return editors.get(owner).values;
  }
  function change(owner, profile, field) {
    if (owner === active()) {
      changed(owner, profile, field);
      return true;
    }
    const state = states.get(owner);
    const editor = editors.get(owner);
    if (state.error) {
      editor.values = structuredClone(editor.before);
      report(owner, state.error);
      return false;
    }
    const { before, values } = editor;
    const data = JSON.parse(state.raw ?? state.staged) ?? { version: 1 };
    data.settings ??= {};
    patch(data.settings, before.settings, values.settings);
    if (owner === 'game' && before.compact !== values.compact)
      data.view = { ...data.view, compact: values.compact };
    if (!write(owner, data, true)) {
      editor.values = structuredClone(before);
      return false;
    }
    const mounted = live(owner);
    if (mounted) {
      Object.assign(mounted.settings, structuredClone(values.settings));
      if (owner === 'game') mounted.compact = values.compact;
    }
    editor.before = structuredClone(values);
    return true;
  }
  function reset(owner, profile, graphics = false) {
    const source = get(owner);
    const spec = owners[owner], initial = spec.defaults();
    if (graphics) {
      if (owner === 'packing') {
        for (const key of [...Object.keys(spec.profiles), 'quality', 'theme', 'dots'])
          source.settings[key] = initial[key];
      } else Object.assign(source.settings, initial);
    } else if (profile) source.settings[profile] = initial[profile];
    else for (const [, key] of spec.common) source.settings[key] = initial[key];
    return change(owner, profile, graphics ? 'graphics' : 'reset');
  }
  return {
    load, get, change, reset, protect,
    // Only called after validating a backup and confirming replacement.
    replace(owner) {
      editors.delete(owner);
      const state = states.get(owner);
      try {
        state.raw = storage().getItem(state.key);
        state.staged = storage().getItem(state.stage);
        state.error = null;
      } catch { protect(owner, 'Browser storage is unavailable.'); }
    },
    save: (owner, data) => write(owner, data, false),
    error: (owner) => states.get(owner)?.error,
    paintColors: () => live('paint')?.colors ?? editors.get('paint')?.colors ?? palettes.studio,
    clear: () => editors.clear(),
  };
}
