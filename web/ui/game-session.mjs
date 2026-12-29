import { $, download } from './icons.mjs';
import { earlyGroups } from '../core/game/commands.mjs';
import { gameFile, readGame } from '../core/game/session.mjs';

// File reads can finish after a dialog was closed or another game began.
// Never replace that newer game with a stale, asynchronous result.
export function sessionTools({ read, dispatch, restore, notify }) {
  const dialog = $('gameSessionDialog'), error = $('gameFileError');
  const input = $('gameLoadFile'), text = $('gameShare');
  let generation = 0;
  const fail = (message) => {
    error.hidden = false;
    error.textContent = message;
  };
  function load(raw) {
    try {
      if (!raw || raw.length > 250000) throw Error('Select a Stack It Up 4D game file.');
      const restored = readGame(JSON.parse(raw));
      restore(restored);
      dialog.close();
      notify('Game loaded. Undo restores the previous game.');
    } catch (reason) {
      fail(reason instanceof SyntaxError ? 'The game file is not valid JSON.' : reason.message);
    }
  }
  const save = () => download('stack-it-up-4d.json', gameFile(read()));
  $('gameSave').onclick = save;
  $('gameLoad').onclick = () => input.click();
  input.onchange = async () => {
    const file = input.files[0], token = ++generation;
    input.value = '';
    if (!file) return;
    if (file.size > 250000) return fail('This file is too large for a Stack It Up game.');
    try {
      const raw = await file.text();
      if (dialog.open && token === generation) load(raw);
    } catch {
      if (dialog.open && token === generation) fail('The selected file could not be opened.');
    }
  };
  $('gamePaste').onclick = () => load(text.value);
  $('gameCopy').onclick = async () => {
    text.value = JSON.stringify(gameFile(read()));
    text.select();
    try {
      await navigator.clipboard.writeText(text.value);
      notify('Game copied.');
    } catch { fail('Use Copy on the selected game text.'); }
  };
  function open() {
    const { state, pending } = read();
    generation++;
    const disabled = state.over || !!pending;
    error.hidden = true;
    $('gameStorageStatus').textContent = $('gameSaveMessage').textContent ||
      'Your latest game resumes here on reload. A file includes the current position and rules.';
    text.value = '';
    dialog.querySelector('details').open = false;
    const groups = disabled ? [] : earlyGroups(state);
    $('gameBandTools').hidden = !groups.length;
    $('gameBandList').replaceChildren();
    for (const group of groups) {
      const button = document.createElement('button');
      button.textContent = 'Lock R' + group.groupId + ' · ' + group.positions.length + ' units';
      button.onclick = () => {
        dispatch('lockBand', { groupId: group.groupId });
        dialog.close();
      };
      $('gameBandList').append(button);
    }
    dialog.showModal();
    dialog.querySelector('.scroll').scrollTop = 0;
  }
  $('gameSession').onclick = $('gameBands').onclick = open;
  dialog.onclose = () => { generation++; };
  return save;
}
