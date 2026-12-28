// Settings shared by setup, the reducer and deterministic replays.
export const ruleDefaults = Object.freeze({
  outerFull: true, outerShell: false, middleFull: true, middleShell: true,
  gravity: true, wholeLayers: true, sliceGravity: false,
  gravityDirection: 'toward', gravityTiming: 'clear', oneStep: true,
  release: true, releaseSizes: Object.freeze([1, 2, 3, 4]),
  releaseTiming: 'clear', releaseMethod: 'group',
  connected: true, queueShapes: true, originalShape: false,
  virtualCore: false, science: false, chooseNext: false,
  classic: false, fragments: false, bandFragments: false, bandGroups: false, earlyLock: false,
  randomSingle: false, wholeRebuild: 'off', classicRelease: 'off', classicSelection: 'group',
  scattered: false, sharedCell: false,
});

const choices = {
  gravityDirection: ['toward', 'away', 'down', 'random'],
  gravityTiming: ['clear', 'turn'],
  releaseTiming: ['clear', 'piece', 'all'],
  releaseMethod: ['group', 'position', 'largest', 'smallest'],
  wholeRebuild: ['off', 'all', 'clear'],
  classicRelease: ['off', 'clear', 'piece'],
  classicSelection: ['group', 'weighted', 'position', 'largest', 'smallest'],
};

export function resolutionRules(options = {}) {
  const rules = {};
  for (const [key, fallback] of Object.entries(ruleDefaults)) {
    const value = options[key] === undefined ? fallback : options[key];
    if (key === 'releaseSizes') {
      if (!Array.isArray(value) || value.some((n) => !fallback.includes(n)) || new Set(value).size !== value.length)
        throw Error('Choose distinct release sizes from 1 to 4.');
      rules[key] = value.slice();
    } else {
      if (choices[key] ? !choices[key].includes(value) : typeof value !== 'boolean')
        throw Error('Invalid game rule ' + key);
      rules[key] = value;
    }
  }
  if (!(rules.outerFull || rules.outerShell || rules.middleFull || rules.middleShell))
    throw Error('Select at least one clear type.');
  if (!rules.classic && rules.release && !rules.releaseSizes.length)
    throw Error('Select at least one group size to release.');
  return rules;
}

export const everyTurn = (rules) => rules.gravity && rules.gravityTiming === 'turn';

export function banded(rules, group) {
  return rules.classic && group.positions.length > 1 &&
    (group.source === 'fragment' ? rules.bandFragments : rules.bandGroups);
}
