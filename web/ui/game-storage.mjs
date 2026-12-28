import { gameFile, gameFormat, readGame, saveVersion } from '../core/game/session.mjs';
import { cleanSettings } from './startup-defaults.mjs';
import { shapeRules } from '../core/shapes.mjs';
import { queueIds } from '../core/game/pieces.mjs';

const current = 'stack-it-up-4d.game', previous = current + '.previous';
const preferences = 'stack-it-up-4d.preferences';

function readBags(input) {
  const bags = {};
  for (const key of Object.keys(shapeRules)) {
    const bag = input?.[key];
    if (Array.isArray(bag) && bag.length && new Set(bag).size === bag.length &&
      bag.every((id) => Object.values(queueIds).includes(id) && (key !== 'extrinsic' || id !== queueIds.I)))
      bags[key] = bag.slice();
  }
  return bags;
}

// Only a previously accepted primary can replace the recovery copy.
// A newer format or a second tab editing the same save disables writes.
export function gameStorage(warn) {
  let primary, good, backup, protectedGame = false, protectedPrefs = false;
  let session, prefs;
  const report = (message) => warn(message + ' Use Game → Save game to keep a file.');
  function decode(raw) {
    if (raw == null) return;
    try {
      const file = JSON.parse(raw);
      if (file?.format && (file.format !== gameFormat || file.ruleVersion > saveVersion)) protectedGame = true;
      return readGame(file);
    } catch { return null; }
  }
  try {
    primary = localStorage.getItem(current);
    backup = localStorage.getItem(previous);
    session = decode(primary);
    if (session) good = primary;
    const prior = decode(backup);
    if (protectedGame) report('An incompatible game save is protected. Autosave is off.');
    if (!session && prior) {
      session = prior;
      if (!protectedGame) warn('Recovered the last good game after a damaged save.');
    } else if (primary != null && !session && !protectedGame) {
      // Keep the original available for diagnosis, then allow the new
      // game to save. If storage is full the outer guard protects it.
      localStorage.setItem(current + '.damaged', primary);
      warn('The game save was unreadable. The damaged copy was set aside.');
    }
  } catch {
    protectedGame = true;
    report('Game storage is unavailable.');
  }
  try {
    prefs = JSON.parse(localStorage.getItem(preferences));
    if (prefs && prefs.version !== 1) {
      protectedPrefs = true;
      prefs = null;
      warn('A different version of game preferences is protected.');
    }
  } catch { warn('Game preferences could not be restored.'); }

  // Reading a valid primary may normalize property order. Merely
  // opening Game must not rotate away the previous good position.
  let saved = good ? session : null;
  function save(next) {
    if (protectedGame || next === saved) return;
    try {
      const raw = JSON.stringify(gameFile(next));
      if (primary === raw) return;
      if (localStorage.getItem(current) !== primary || localStorage.getItem(previous) !== backup) {
        protectedGame = true;
        report('Game changed in another tab. Autosave paused.');
        return;
      }
      if (good) {
        localStorage.setItem(previous, good);
        backup = good;
      }
      localStorage.setItem(current, raw);
      good = primary = raw;
      saved = next;
    } catch { report('Could not save this game in the browser.'); }
  }
  function savePreferences(settings, bags, view) {
    if (protectedPrefs) return;
    try { localStorage.setItem(preferences, JSON.stringify({ version: 1, settings, bags, view })); }
    catch {
      protectedPrefs = true;
      warn('Game preferences could not be saved.');
    }
  }
  return { session, save, savePreferences, settings: cleanSettings(prefs?.settings, true),
    bags: readBags(prefs?.bags), view: prefs?.view };
}
