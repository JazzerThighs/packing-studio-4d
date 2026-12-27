import { $, optionList } from './icons.mjs';
import { shapeRules } from '../core/shapes.mjs';
import { defaultPool, isScrew, queueIds } from '../core/game/pieces.mjs';
import { pieceName } from '../view/game-map.mjs';
import { gamePoolId, gameRuleIds } from './startup-defaults.mjs';
import { ruleDefaults, resolutionRules } from '../core/game/rules.mjs';

const fields = Object.keys(ruleDefaults).filter((k) => !['middleFull', 'middleShell', 'releaseSizes'].includes(k));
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

function readOptions(initial) {
  const options = {};
  for (const key of fields) {
    const input = control(key);
    options[key] = input.type === 'checkbox' ? input.checked : input.value;
  }
  const middle = $('gameMiddleClear').checked;
  const unchanged = middle === (initial.middleFull || initial.middleShell);
  options.middleFull = unchanged ? initial.middleFull : middle;
  options.middleShell = unchanged ? initial.middleShell : middle;
  options.releaseSizes = sizes().flatMap((el, i) => el.checked ? [i + 1] : []);
  return resolutionRules(options);
}

function dependencies() {
  const gravity = $('gameGravity').checked, release = $('gameRelease').checked;
  for (const k of ['gravityDirection', 'gravityTiming', 'wholeLayers', 'oneStep']) control(k).disabled = !gravity;
  $('gameSliceGravity').disabled = !gravity || !$('gameMiddleClear').checked;
  const all = $('gameReleaseTiming').value === 'all';
  for (const input of sizes()) input.disabled = !release;
  $('gameReleaseTiming').disabled = $('gameConnected').disabled = !release;
  $('gameReleaseMethod').disabled = !release || all;
  $('gameQueueShapes').disabled = $('gameOriginalShape').disabled = !release || !$('gameConnected').checked;
  $('gameReleaseNote').textContent = !release ? 'All groups stay on the Stack.' : all
    ? 'Every eligible group moves with Active after the cascade.'
    : $('gameReleaseMethod').value === 'position'
      ? 'Each attempt samples one of 80 positions. Empty or ineligible positions miss.'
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
export function gameSetup(start) {
  const dialog = $('gameSetup'), rule = $('gameRule'), seed = $('gameSeed');
  const either = $('gameEitherScrew');
  const inputs = [];
  let bags, current, initial;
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
  const pool = () => inputs.filter((el) => el.checked && !el.disabled).map((el) => Number(el.value));
  function validate() {
    const selected = pool(), empty = !selected.length;
    dependencies();
    const error = $('gameRuleError');
    try {
      readOptions(initial);
      error.hidden = true;
    } catch (reason) {
      error.textContent = reason.message;
      error.hidden = false;
    }
    either.disabled = !selected.some(isScrew);
    $('gameScrewNote').hidden = either.disabled || !either.checked;
    $('gameStart').disabled = empty || !seed.validity.valid || !error.hidden;
    $('gamePoolNote').textContent = empty ? 'Select at least one piece to start.'
      : !seed.validity.valid ? 'Enter a whole seed from 0 to 4294967295 or leave it blank.'
      : rule.value === 'extrinsic' ? 'I needs Intrinsic or Unfoldable geometry.'
      : 'I can cross a seam. J/L and S/Z each accept both orientations.';
  }
  function selectPool(bag) {
    for (const input of inputs) {
      input.disabled = rule.value === 'extrinsic' && Number(input.value) === queueIds.I;
      input.checked = !input.disabled && bag.includes(Number(input.value));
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
  $('gameClearRules').onchange = $('gameReleaseRules').onchange = validate;
  $('gameNone').onclick = () => selectPool([]);
  $('gameDefaults').onclick = () => {
    either.checked = false;
    selectPool(defaultPool);
  };
  $('gamePractice').onclick = () => {
    setOptions(ruleDefaults);
    switchRule('intrinsic');
    $('gamePriority').value = 'all';
    seed.value = 307;
    selectPool([queueIds.I]);
    $('gamePoolNote').textContent = 'Try −Y ZW+, middle Y ZW−, then +W YZ+.';
  };
  $('gameStart').onclick = () => {
    if (!seed.reportValidity() || !pool().length) return;
    start({
      ...readOptions(initial),
      shapeRule: rule.value, priority: $('gamePriority').value, autoChoose: $('gameAutoChoose').checked,
      eitherScrew: either.checked,
      pool: pool(), seed: seed.value === '' ? undefined : seed.valueAsNumber,
    });
    dialog.close();
  };
  return (rules) => {
    initial = rules;
    setOptions(rules);
    $('gameClearRules').open = $('gameReleaseRules').open = false;
    bags = {};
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
