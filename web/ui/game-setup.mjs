import { $, optionList } from './icons.mjs';
import { shapeRules } from '../core/shapes.mjs';
import { defaultPool, isScrew, queueIds } from '../core/game/pieces.mjs';
import { pieceName } from '../view/game-map.mjs';
import { gamePoolId, gameRuleIds } from './startup-defaults.mjs';
import { ruleDefaults, resolutionRules } from '../core/game/rules.mjs';

const fields = Object.keys(ruleDefaults).filter((k) => k !== 'releaseSizes');
const control = (k) => $('game' + k[0].toUpperCase() + k.slice(1));
const sizes = () => Array.from($('gameSizes').querySelectorAll('input'));

function setOptions(rules) {
  for (const key of fields) {
    const input = control(key);
    if (input.type === 'checkbox') input.checked = rules[key];
    else input.value = rules[key];
  }
  $('gameMiddleClear').checked = rules.middleFull || rules.middleShell;
  sizes().forEach((input, i) => input.checked = rules.releaseSizes.includes(i + 1));
}

function readOptions() {
  const options = {};
  for (const key of fields) {
    const input = control(key);
    options[key] = input.type === 'checkbox' ? input.checked : input.value;
  }
  options.virtualCore &&= $('gameRule').value === 'extrinsic';
  options.releaseSizes = sizes().flatMap((el, i) => el.checked ? [i + 1] : []);
  return resolutionRules(options);
}

function dependencies(live) {
  const classic = $('gameClassic').checked;
  const gravity = $('gameGravity').checked, release = !classic && $('gameRelease').checked;
  const core = $('gameVirtualCore');
  const enabled = $('gameRule').value === 'extrinsic';
  const extended = enabled && core.checked;
  core.disabled = live || !enabled;
  $('gameCoreNote').hidden = !extended;
  $('gameMiddleClear').parentElement.hidden = extended;
  for (const key of ['middleFull', 'middleShell']) control(key).parentElement.hidden = !extended;
  $('gameChooseNext').disabled = !$('gameScience').checked;
  for (const k of ['gravityDirection', 'gravityTiming', 'wholeLayers', 'oneStep']) control(k).disabled = !gravity;
  $('gameSliceGravity').disabled = !gravity || !$('gameMiddleFull').checked && !$('gameMiddleShell').checked;
  const all = $('gameReleaseTiming').value === 'all';
  $('gameRelease').disabled = classic;
  for (const input of sizes()) input.disabled = !release;
  $('gameReleaseTiming').disabled = !release;
  $('gameConnected').disabled = classic || (!live && !release);
  $('gameReleaseMethod').disabled = !release || all;
  $('gameQueueShapes').disabled = $('gameOriginalShape').disabled = classic ? $('gameScattered').checked
    : (!live && !release) || !$('gameConnected').checked;
  for (const el of $('gameClassicRules').querySelectorAll('input,select'))
    if (el !== $('gameClassic')) el.disabled = !classic;
  $('gameClassicSelection').disabled = !classic ||
    ($('gameWholeRebuild').value !== 'clear' && $('gameClassicRelease').value === 'off');
  const groups = $('gameBandGroups'), fragments = $('gameBandFragments');
  groups.disabled = !classic || (!live && $('gameWholeRebuild').value === 'off' && $('gameClassicRelease').value === 'off');
  fragments.disabled = !classic || (!live && !$('gameFragments').checked);
  $('gameEarlyLock').disabled = !(groups.checked && !groups.disabled || fragments.checked && !fragments.disabled);
  $('gameSharedCell').disabled = !classic || $('gameScattered').checked;
  $('gameReleaseNote').textContent = classic ? 'Classic release rules are active. Shape restrictions below still apply.'
    : !release ? 'No new groups will leave the Stack.' : all
    ? 'Every eligible group moves with Active after the cascade.'
    : $('gameReleaseMethod').value === 'position'
      ? 'Each attempt samples one of ' + (extended ? 81 : 80) + ' positions. Empty or ineligible positions miss.'
      : 'Select eligible sizes above. Each selected group moves with Active until the next lock.';
}

function identify(input, id, title) {
  const help = document.createElement('button');
  help.type = 'button';
  help.className = 'sid';
  help.dataset.ruleId = id;
  help.textContent = '(?)';
  help.title = 'ID ' + id + ' · ' + title;
  help.setAttribute('aria-label', help.title);
  help.onclick = (ev) => {
    ev.preventDefault();
    $('gameRuleInfo').textContent = help.title;
  };
  input.parentElement.append(help);
}

// Keep form values isolated from the committed session, including its RNG.
// Remember a separate draft bag for each geometry while editing.
export function gameSetup(start, remembered, applyLive) {
  const dialog = $('gameSetup'), rule = $('gameRule'), seed = $('gameSeed');
  const either = $('gameEitherScrew');
  const inputs = [];
  let bags, current, initial, live;
  optionList(rule, shapeRules);
  for (const [key, [id, title]] of Object.entries(gameRuleIds)) identify($(key), id, title);
  for (const [code, id] of Object.entries(queueIds)) {
    const label = document.createElement('label');
    label.className = 'check';
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.value = id;
    input.onchange = validate;
    inputs.push(input);
    label.append(input, pieceName(code));
    identify(input, gamePoolId(id), pieceName(code));
    $('gamePool').append(label);
  }
  const pool = () => inputs.filter((el) => el.checked).map((el) => Number(el.value));
  function validate() {
    const selected = pool(), empty = !selected.length;
    dependencies(live);
    const error = $('gameRuleError');
    try {
      readOptions();
      error.hidden = true;
    } catch (reason) {
      error.textContent = reason.message;
      error.hidden = false;
    }
    either.disabled = live || !selected.some(isScrew);
    $('gameScrewNote').hidden = either.disabled || !either.checked;
    $('gameStart').disabled = empty || !seed.validity.valid || !error.hidden;
    $('gamePoolNote').textContent = live ? 'Geometry, core, screw policy and bag changes require a new game.'
      : empty ? 'Select at least one piece to start.'
      : !seed.validity.valid ? 'Enter a whole seed from 0 to 4294967295 or leave it blank.'
      : rule.value === 'extrinsic' ? 'I needs Intrinsic or Unfoldable geometry.'
      : 'I can cross a seam. J/L and S/Z each accept both orientations.';
  }
  function selectPool(bag) {
    for (const input of inputs) {
      const excluded = rule.value === 'extrinsic' && Number(input.value) === queueIds.I;
      input.disabled = live || excluded;
      input.checked = !excluded && bag.includes(Number(input.value));
    }
    validate();
  }
  function switchRule(next) {
    const previous = bags[current] = pool();
    current = rule.value = next;
    selectPool(bags[next] ?? previous);
  }
  rule.onchange = () => switchRule(rule.value);
  seed.oninput = validate;
  either.onchange = validate;
  $('gameMiddleClear').onchange = () => {
    $('gameMiddleFull').checked = $('gameMiddleShell').checked = $('gameMiddleClear').checked;
  };
  dialog.addEventListener('change', () => {
    $('gameMiddleClear').checked = $('gameMiddleFull').checked || $('gameMiddleShell').checked;
    validate();
  });
  $('gameNone').onclick = () => selectPool([]);
  $('gameDefaults').onclick = () => {
    either.checked = false;
    selectPool(defaultPool);
  };
  $('gamePractice').onclick = () => {
    setOptions(ruleDefaults);
    $('gameAutoChoose').checked = either.checked = false;
    switchRule('intrinsic');
    $('gamePriority').value = 'all';
    seed.value = 307;
    selectPool([queueIds.I]);
    $('gamePoolNote').textContent = 'Try −Y ZW+, middle Y ZW−, then +W YZ+.';
  };
  $('gameStart').onclick = () => {
    if (!seed.reportValidity() || !pool().length) return;
    const options = {
      ...readOptions(),
      shapeRule: rule.value, priority: $('gamePriority').value, autoChoose: $('gameAutoChoose').checked,
      eitherScrew: either.checked,
      pool: pool(), seed: seed.value === '' ? undefined : seed.valueAsNumber,
    };
    if (live) applyLive(options);
    else {
      bags[current] = pool();
      for (const [key, bag] of Object.entries(bags)) if (bag.length) remembered[key] = bag.slice();
      start(options);
    }
    dialog.close();
  };
  return (rules, edit = false) => {
    initial = rules;
    live = edit;
    $('gameSetupTitle').textContent = live ? 'Live rules' : 'New game';
    $('gameStart').textContent = live ? 'Apply' : 'Start';
    $('gameSeedRow').hidden = live;
    $('gameDefaults').hidden = $('gameNone').hidden = live;
    $('gameSetupNote').textContent = live
      ? 'Apply keeps your score and queue. Changing priority or every-turn gravity can re-deal Active.'
      : 'Start replaces this game. Save a copy in Game to keep it.';
    rule.disabled = live;
    setOptions(initial);
    for (const details of dialog.querySelectorAll('details')) details.open = false;
    bags = { ...remembered };
    current = rule.value = rules.shapeRule;
    $('gamePriority').value = rules.priority;
    $('gameAutoChoose').checked = rules.autoChoose;
    either.checked = rules.eitherScrew;
    seed.value = '';
    $('gameRuleInfo').textContent = '';
    selectPool(rules.pool);
    dialog.showModal();
    dialog.querySelector('.scroll').scrollTop = 0;
  };
}
