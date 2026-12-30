// Effective fresh controls from Stack It Up 3D startup-defaults.js, with the
// ranges from controls-schema.js. The Studio IDs are independent of 3D saves.
export const tuningGroups = [
  [
    'Smartcube puzzle controls',
    [
      [13017, 'controlPuzzle', 'Control the puzzle with a smartcube', true],
      [13018, 'moveSpeed', 'Minimum gyro move speed', 120, [30, 720, 5, '°/s']],
      [13019, 'moveTolerance', 'Gyro quarter-turn tolerance', 25, [5, 40, 1, '°']],
    ],
  ],
  [
    'Gesture recognition',
    [
      [13002, 'sliceWindow', 'Slice pairing window', 125, [0, 150, 5, ' ms']],
      [13003, 'wideWindow', 'Wide turn pairing window', 250, [0, 500, 10, ' ms']],
      [13004, 'wideSensitivity', 'Wide turn motion sensitivity', 3, [1, 5, 1, '']],
      [13005, 'gestureTolerance', 'Slice return angle tolerance', 25, [1, 45, 1, '°']],
    ],
  ],
  [
    'Gyro smoothing',
    [
      [13006, 'smoothing', 'Smooth gyro motion', true],
      [13007, 'tightness', 'Regular gyro tightness', 4, [1, 8, 0.5, '×']],
      [13008, 'returnTightness', 'Slice and wide turn return tightness', 4, [1, 8, 0.5, '×']],
      [13009, 'response', 'Gyro easing time', 180, [10, 500, 10, ' ms']],
      [13010, 'speed', 'Maximum gyro rotation speed', 250, [30, 720, 10, '°/s']],
      [13011, 'acceleration', 'Maximum gyro acceleration', 2000, [100, 6000, 100, '°/s²']],
    ],
  ],
  [
    'Drift correction',
    [
      [13012, 'autocompensate', 'Gyro autocompensation', true],
      [13013, 'neutralTolerance', 'Neutral correction zone', 10, [0, 30, 1, '°']],
      [13014, 'neutralCutoff', 'Neutral motion cutoff', 6, [1, 90, 1, '°/s']],
      [13015, 'neutralDelay', 'Neutral correction delay', 0, [0, 1000, 25, ' ms']],
      [13016, 'neutralSpeed', 'Neutral correction speed', 4, [0.25, 20, 0.25, '×']],
    ],
  ],
];

export function smartcubeTuning(values = {}) {
  const result = {};
  for (const [, rows] of tuningGroups)
    for (const [, key, , initial, range] of rows) {
      const value = values?.[key];
      if (!range) result[key] = typeof value === 'boolean' ? value : initial;
      else {
        const [min, max, step] = range;
        result[key] = Number.isFinite(value)
          ? Math.max(min, Math.min(max, min + Math.round((value - min) / step) * step))
          : initial;
      }
    }
  return result;
}
