// Edit the fourth value in each row: [ID, key, label, default, choices or range].
// Numeric ranges are [minimum, maximum, step, unit]. Keep IDs stable.
// "common" applies to the app. The other sections initialize Explorer,
// Start A and Target B separately. Saved preferences override these values.
import { solids, solidDefaults } from '../view/solids.mjs';
import { wheel, studioWheel } from './oklab.mjs';
import { queueIds } from '../core/game/pieces.mjs';
export const palettes = {
  studio: wheel(),
  bright: [
    '#02e3bb',
    '#ff487b',
    '#6b89ff',
    '#faca3f',
    '#26bef2',
    '#ff8a2c',
    '#ac76f9',
    '#52d26b',
    '#e15bdd',
    '#47eaf5',
    '#ea5457',
    '#8dadff',
    '#ffd975',
    '#00ce78',
    '#ff74ce',
    '#11abff',
    '#c1fe38',
    '#ff7548',
    '#9862fe',
    '#00c7c2',
  ],
  chalk: [
    '#f7f5f0',
    '#a7b4c8',
    '#728899',
    '#dae8e8',
    '#999bb1',
    '#cec9c7',
    '#95b4be',
    '#b9c0c4',
    '#f6e3ed',
    '#82929e',
  ],
};
export const cellPalette = [
  '#ff984b',
  '#e94864',
  '#94cd44',
  '#3da9ff',
  '#ffe058',
  '#f2f3f4',
  '#994edc',
  '#ff72c0',
];
// Stack It Up 3D, Standard preset (including its reference I). Use
// letters rather than the index of a family in a particular game's bag.
export const shapePalette = Object.freeze({
  I: '#26eeee',
  O: '#ffd35c',
  T: '#bd8cff',
  L: '#ffab5c',
  J: '#649aff',
  S: '#62d9ad',
  Z: '#ff718d',
  B: '#996633',
  D: '#505050',
  F: '#c8c8c8',
});
export const names = { explorer: 'Explorer', start: 'Start A', target: 'Target B' };
export const keyboardLayouts = {
  auto: 'Follow view',
  physical: '3to4++',
  hyper: 'Hyperspeedcube',
  rkt: 'Hyperspeedcube RKT',
  off: 'Studio shortcuts only',
};
export const common = [
  [101, 'theme', 'Theme', 'dark', { dark: 'Charcoal', black: 'Black', light: 'Paper' }],
  [102, 'gesture', 'Left drag on a piece', 'turn', { turn: 'Turn a cell', orbit: 'Orbit camera' }],
  [123, 'unrestrictedTurns', 'Allow all 4D turns in Physical', false],
  [122, 'faceTurns', 'Limit drags to the two axes of the clicked face', true],
  [120, 'snapAngle', 'Quarter-turn snap angle', 28, [1, 89, 1, '°']],
  [121, 'halfSnapAngle', 'Half-turn snap angle', 28, [1, 179, 1, '°']],
  [115, 'keyboard', 'Puzzle keyboard', 'auto', keyboardLayouts],
  [103, 'sensitivity', 'Orbit sensitivity', 100, [20, 220, 5, '%']],
  [104, 'animate', 'Animate turns and folding', true],
  [105, 'turnMs', 'Turn duration', 280, [60, 800, 10, ' ms']],
  [106, 'foldMs', 'Projection transition', 1500, [200, 5000, 100, ' ms']],
  [107, 'playMs', 'Solver time per turn', 115, [10, 1000, 5, ' ms']],
  [124, 'demoMoves', 'Physical Demo moves', 'unrestricted', {
    unrestricted: 'Unrestricted cell turns', canonical: 'Canonical 3to4++',
  }],
  [125, 'demoTargets', 'Demo target packings', 'search', {
    search: 'Follow packing search', physical: 'Require physical fit', '4d': 'Allow all 4D connections',
  }],
  [116, 'demoMs', 'Demo time per turn', 100, [100, 2000, 10, ' ms']],
  [117, 'demoSpin', 'Demo camera spin', 6, [0, 360, 1, '°/s']],
  [118, 'demoHighlight', 'Highlight the current Demo piece', true],
  [119, 'keepView', 'Keep Explorer puzzle in view while scrolling', false],
  [108, 'sync', 'Link solver cameras', true],
  [109, 'labels', 'Match piece IDs in solver', true],
  [110, 'quality', 'Canvas resolution limit', 2, [1, 3, 0.25, 'x']],
  [111, 'dots', 'Dotted background', true],
  [112, 'showHint', 'Show gesture hints', true],
  [113, 'budget', 'Search node budget', 48000, [6000, 240000, 6000, '']],
  [114, 'startView', 'New packing view', 'physical', { physical: 'Physical', projection: '4D projection' }],
];
export const appearance = [
  [
    1,
    'palette',
    'Piece palette',
    'studio',
    { studio: 'Studio', bright: 'Arcade', chalk: 'Silver', custom: 'Custom' },
  ],
  [2, 'colorBy', 'Color by', 'piece', { piece: 'Piece ID', shape: '4D shape', cell: 'Projected cell' }],
  [3, 'focus', 'Selection', 'solid', { solid: 'Solid', ghost: 'X-ray', solo: 'Isolate' }],
  [4, 'opacity', 'X-ray background', 14, [0, 100, 1, '%']],
  [5, 'links', 'Hidden physical bonds', 'selected', { none: 'Off', selected: 'Selected', all: 'All pieces' }],
  [6, 'markers', 'Mark units A-D', true],
  [23, 'cellLabels', 'Floating cell labels', true],
  [51, 'hoverOutline', 'Outline highlighted cell', true],
  [52, 'hoverRings', 'Show available turn rings', true],
  [7, 'merge', 'Merge touching units at zero gap', true],
  [8, 'gap', 'Physical gap', 0, [0, 120, 1, '']],
  [9, 'outline', 'Block and selection edge width', 1.5, [0, 5, 0.25, ' px']],
  [10, 'edge', 'Edge color', '#101b26', 'color'],
  [11, 'intact', 'Whole piece opacity', 100, [0, 100, 1, '%']],
  [12, 'loose', 'Loose piece opacity', 100, [0, 100, 1, '%']],
  [27, 'separateLoose', 'Style loose pieces separately', false],
  [
    13,
    'shader',
    'Shading',
    'studio',
    { studio: 'Studio', flat: 'Flat', cel: 'Cel', glass: 'Glass', wire: 'Wireframe' },
  ],
  [14, 'light', 'Lighting strength', 90, [0, 160, 5, '%']],
  [15, 'yaw', 'Starting yaw', 31, [-180, 180, 1, '°']],
  [16, 'pitch', 'Starting pitch', 28, [-90, 90, 1, '°']],
  [17, 'zoom', 'Starting zoom', 100, [40, 240, 5, '%']],
];
export const models = [
  [
    18,
    'modelShape',
    'Model shape',
    'angular',
    { blocks: 'Blocks', angular: 'Angular (Tengen)', gameboy: 'Gameboy', solids: 'Balls & Solids' },
  ],
  [19, 'cubieScale', 'Cubie size', 100, [40, 100, 1, '%']],
  [20, 'bevel', 'Bevel width', 15, [1, 41, 1, '']],
  [21, 'oRing', 'O rings', true],
  [22, 'opening', 'O opening', 4, [1, 48, 1, '']],
  [28, 'preserveShape', 'Preserve shape at physical folds', false],
  [24, 'solidMode', 'Solid colors', 'piece', { piece: 'Piece colors', gray: 'Grayscale', uniform: 'Uniform' }],
  [25, 'solidColor', 'Uniform color', '#80ccdc', 'color'],
  [26, 'solidFixed', 'Keep orientation fixed during turns', false],
];
export const outlines = [
  [40, 'outlineWhole', 'Whole pieces', false],
  [41, 'outlineFragments', 'Disconnected cubies', false],
  [42, 'outlineWidth', 'Outline thickness', 1, [0.25, 5, 0.25, ' px']],
  [43, 'outlineColor', 'Outline color', '#171b20', 'color'],
  [44, 'outlineOpacityWhole', 'Whole piece outline opacity', 85, [0, 100, 1, '%']],
  [45, 'outlineOpacityFragments', 'Disconnected outline opacity', 85, [0, 100, 1, '%']],
  [46, 'outlineFollowShader', 'Use model shading for outlines', false],
];
// The bulk belongs to the physical board, independent of its pieces,
// empty-slot grid, model edges and projected stickers.
export const bulkGrid = [
  [54, 'bulkGrid', 'Show bulk gridlines', true],
  [55, 'bulkGridWidth', 'Line width', 1.5, [0.5, 5, 0.25, ' px']],
  [56, 'bulkGridColor', 'Line color', '#000000', 'color'],
  [57, 'bulkGridOpacity', 'Line opacity', 100, [0, 100, 1, '%']],
];
// Whole pieces retain their existing setting IDs. Loose pieces start with a
// copy on first use. Spacing, the palette and the camera belong to the view.
export const looseOffset = 300;
export const modelFields = [
  ...models,
  ...appearance.filter(([, k]) => ['merge', 'outline', 'edge', 'shader', 'light'].includes(k)),
];
export const outlineFields = outlines.filter(([, k]) =>
  ['outlineWidth', 'outlineColor', 'outlineFollowShader'].includes(k),
);
const pieceFields = [...modelFields, ...outlineFields];
export function copyPieceStyle(style) {
  return {
    ...Object.fromEntries(pieceFields.map(([, key]) => [key, style[key]])),
    solids: [...style.solids],
  };
}
export function pieceStyle(style, kind) {
  return kind === null && style.separateLoose && style.looseStyle ? style.looseStyle : style;
}
export const merging = [
  [47, 'wireMergeWhole', 'Merge whole pieces', false],
  [48, 'wireMergeSet', 'Merge within the same set', false],
  [49, 'wireMergeAcross', 'Merge across sets', false],
  [50, 'wireMergeLayers', 'Merge across projected cell views', false],
];
export const generator = [
  [60, 'hue', 'Starting hue', studioWheel.hue, [0, 359, 1, '°']],
  [61, 'lightness', 'Lightness', studioWheel.lightness, [38, 88, 1, '%']],
  [62, 'chroma', 'Chroma', studioWheel.chroma, [30, 250, 1, '']],
  [63, 'spreadL', 'Contrast lightness range', 24, [0, 36, 1, '%']],
];
// 4D view defaults for all three profiles. For the initial view itself,
// set startView (114) above to 'physical' or 'projection'.
export const projection = [
  [30, 'distance', '4D camera distance', 10, [7, 24, 0.25, '']],
  [31, 'spread', 'Cell separation', 4.2, [2.5, 6, 0.05, '']],
  [32, 'size', 'Sticker size', 79, [30, 100, 1, '%']],
  [33, 'tray', 'Show +W cell', true],
  [34, 'xw', 'XW rotation', 0, [-180, 180, 1, '°']],
  [35, 'yw', 'YW rotation', 0, [-180, 180, 1, '°']],
  [36, 'zw', 'ZW rotation', 0, [-180, 180, 1, '°']],
  [37, 'cull', 'Hide camera-facing cells', true],
  [38, 'hyaw', 'Projected yaw', 40, [-180, 180, 1, '°']],
  [39, 'hpitch', 'Projected pitch', 32, [-90, 90, 1, '°']],
];
export const gameNames = { active: 'Active', released: 'Released', stack: 'Stack' };
export const gameLetters = Object.freeze(Object.keys(queueIds));
// Keep the original search IDs for all retained models and colors.
// J/L inherits L's setting and S/Z inherits S's. Retire offsets 3 and 5.
const gameSlots = { O: 0, T: 1, 'J/L': 2, 'S/Z': 4, B: 6, D: 7, F: 8, I: 9 };
export const pieceSlot = (key, i) => Object.hasOwn(gameNames, key) ? gameSlots[gameLetters[i]] : i;
export const gameCenters = [53, 'centerOpacity', '1C center opacity', 100, [0, 100, 1, '%']];
export const gamePalette = [
  appearance.find(([, k]) => k === 'palette'),
  [2, 'colorBy', 'Color by', 'piece', { piece: 'Piece', shape: '4D shape', cell: 'Projected cell', class: 'Class (1C–4C)' }],
  [210, 'class1', '1C color', '#61d4fd', 'color'],
  [211, 'class2', '2C color', '#79d89a', 'color'],
  [212, 'class3', '3C color', '#f6d36e', 'color'],
  [213, 'class4', '4C color', '#fc99c9', 'color'],
];
export const offset = {
  explorer: 1000, start: 2000, target: 3000, active: 4000, released: 5000, stack: 6000,
  completed: 9000, incomplete: 10000, empty: 11000, painter: 12000,
};
export const gameColors = Object.freeze({ ...shapePalette, 'J/L': shapePalette.L, 'S/Z': shapePalette.S });
const previousGameColors = ['#f6d36e', '#c898fa', '#ffad70', '#79d89a', '#55dcca', '#fc99c9', '#a9a0ff', '#61d4fd'];
// Keep the shared scaffold, cameras and projected sticker locations in
// one frame. Each moving or stationary population owns its own material.
export const gameBulkGrid = [
  ...bulkGrid.map(([id, ...rest]) => [7000 + id, ...rest]),
  [7058, 'combinedBulkGrid', 'Combined field', true],
  [7059, 'activeBulkGrid', 'Split Active field', true],
  [7060, 'stackBulkGrid', 'Split Stack field', true],
];
export const gameFields = [
  [7001, 'gridOpacity', 'Grid opacity', 37, [0, 100, 1, '%']],
  [7002, 'layerTint', 'Tint selected virtual layer', true],
  [7003, 'xray', 'Show moving units through Stack', true],
  [7004, 'classes', 'Mark Active units 1C to 4C', true],
  [7024, 'pulseFragments', 'Pulse Active and Released fragments', true],
  [7006, 'split', 'Split Active and Stack', false],
  [7007, 'sideBySide', 'Split side by side on wide screens', false],
  [7009, 'combinedGrid', 'Combined grid', true],
  [7010, 'activeGrid', 'Split Active grid', true],
  [7011, 'stackGrid', 'Split Stack grid', true],
  [7021, 'placementGlow', 'Highlight one-turn placements', true],
  [7022, 'topOutShortcut', 'Restart shortcut at top-out', true],
];
export const gameControls = [
  [7012, 'mapPlane', 'Layer map plane', 'XY', { XY: 'XY', XZ: 'XZ', XW: 'XW', YZ: 'YZ', YW: 'YW', ZW: 'ZW' }],
  [7013, 'mapSize', 'Layer map scale', 100, [60, 125, 5, '%']],
  [7014, 'overlap', 'Overlap line width', 2, [1, 5, 0.5, ' px']],
  [7018, 'turnButton', 'Mouse button to turn', 'left', { left: 'Left', right: 'Right', both: 'Either' }],
  [7019, 'deadZone', 'Turn drag threshold', 7, [3, 32, 1, ' px']],
  [7020, 'orbitAxis', 'Camera orbit', 'free', { free: 'Free', yaw: 'Yaw only', pitch: 'Pitch only', roll: 'Roll only' }],
  ...[...common, ...appearance, ...projection].filter(([, key]) =>
    ['gesture', 'unrestrictedTurns', 'faceTurns', 'snapAngle', 'halfSnapAngle', 'keyboard', 'sensitivity', 'animate', 'turnMs', 'foldMs', 'quality', 'cellLabels',
      'hoverOutline', 'hoverRings', 'gap', 'yaw', 'pitch', 'zoom', 'links'].includes(key) ||
      projection.some(([, field]) => field === key),
  ).map(([id, key, label, ...rest]) => [7000 + id, key,
    key === 'gesture' ? 'Drag on a cell' : key === 'animate' ? 'Animate turns, folding and pulses' : label, ...rest]),
];
export const gameCommon = [...gameFields, ...gameBulkGrid, ...gameControls];
export const gameRuleIds = {
  gameRule: [8101, 'Geometry'], gamePriority: [8102, 'Placement priority'],
  gameAutoChoose: [8103, 'Open chooser on a tie'], gameSeed: [8104, 'Seed'],
  gameEitherScrew: [8106, 'Allow either screw hand'],
  gameVirtualCore: [8107, 'Virtual core'],
  gameScience: [8108, 'For Science'],
  gameChooseNext: [8109, 'Choose next piece'],
  gameOuterFull: [8110, 'Full outer cells'],
  gameOuterShell: [8111, 'Outer shells'],
  gameMiddleClear: [8112, 'Middle slices'],
  gameMiddleFull: [8113, 'Full middle slices'],
  gameMiddleShell: [8114, 'Middle shells'],
  gameGravity: [8120, 'Gravity'],
  gameWholeLayers: [8121, 'Move whole layers'],
  gameSliceGravity: [8122, 'Middle slices trigger gravity'],
  gameGravityDirection: [8123, 'Gravity direction'],
  gameGravityTiming: [8124, 'Gravity timing'],
  gameOneStep: [8125, 'One step per event'],
  gameRelease: [8130, 'Release groups'],
  gameSize1: [8131, 'Release singles'],
  gameSize2: [8132, 'Release pairs'],
  gameSize3: [8133, 'Release groups of three'],
  gameSize4: [8134, 'Release whole pieces'],
  gameReleaseTiming: [8135, 'Release timing'],
  gameReleaseMethod: [8136, 'Release selection'],
  gameConnected: [8140, 'Require connected groups'],
  gameQueueShapes: [8141, 'Use queue shapes'],
  gameOriginalShape: [8142, 'Keep original shape choices'],
  gameClassic: [8150, 'Classic release rules'],
  gameFragments: [8151, 'Move broken fragments'],
  gameBandFragments: [8152, 'Band broken fragments'],
  gameBandGroups: [8153, 'Band released groups'],
  gameEarlyLock: [8154, 'Lock white groups early'],
  gameRandomSingle: [8155, 'Random single per clear'],
  gameWholeRebuild: [8156, 'Whole-piece rebuilding'],
  gameClassicRelease: [8157, 'Classic group release'],
  gameClassicSelection: [8158, 'Classic selection'],
  gameScattered: [8159, 'Allow scattered settlement'],
  gameSharedCell: [8160, 'Rebuild in a shared cell'],
};
export const gamePoolId = (id) => id === 12 ? 8105 : 8001 + id;
export const values = (schema) => Object.fromEntries(schema.map(([, k, , v]) => [k, v]));
export function defaults() {
  const result = values(common);
  for (const key in names) {
    result[key] = {
      ...values(appearance),
      ...values(models),
      ...values(outlines),
      ...values(bulkGrid),
      ...values(merging),
      ...values(generator),
      solids: [...solidDefaults],
      looseStyle: null,
      keepColors: Array(20).fill(false),
      ...values(projection),
      colors: [...palettes.studio],
      cells: [...cellPalette],
    };
    if (result[key].separateLoose) result[key].looseStyle = copyPieceStyle(result[key]);
  }
  return result;
}
export function gameDefaults() {
  const result = values(gameCommon);
  for (const key of Object.keys(gameNames)) {
    const style = { ...defaults().explorer, ...values([...gamePalette, gameCenters]) };
    style.byTicket = true;
    style.palette = 'custom';
    style.colors = gameLetters.map((letter) => gameColors[letter]);
    style.keepColors = gameLetters.map(() => false);
    style.solids = gameLetters.map((_, i) => solidDefaults[pieceSlot(key, i)]);
    if (key === 'active') {
      style.modelShape = 'solids';
      style.solids.fill('sphere');
      style.cubieScale = 88;
    }
    if (key === 'released') style.colors.fill('#f4f7fc');
    result[key] = style;
  }
  return result;
}
export function readFields(object, source, schema) {
  for (const [, k, , v, limits] of schema) {
    const x = source?.[k];
    if (typeof v !== typeof x) continue;
    if (
      typeof v === 'boolean' ||
      (typeof v === 'number' && Number.isFinite(x) && x >= limits[0] && x <= limits[1]) ||
      (typeof v === 'string' && (limits === 'color' ? /^#[a-f\d]{6}$/i.test(x) : Object.hasOwn(limits, x)))
    )
      object[k] = x;
  }
}
export function readSolids(object, ids) {
  if (!Array.isArray(ids)) return;
  object.solids = object.solids.map((id, i) =>
    typeof ids[i] === 'string' && Object.hasOwn(solids, ids[i]) ? ids[i] : id,
  );
}
export function cleanSettings(data, gaming = false) {
  const out = gaming ? gameDefaults() : defaults();
  readFields(out, data, gaming ? gameCommon : common);
  for (const key of Object.keys(gaming ? gameNames : names)) {
    readFields(out[key], data?.[key], [
      ...appearance,
      ...projection,
      ...models,
      ...outlines,
      ...bulkGrid,
      ...merging,
      ...generator,
      ...(gaming ? [...gamePalette, gameCenters] : []),
    ]);
    if (!out[key].wireMergeSet) out[key].wireMergeAcross = false;
    readSolids(out[key], data?.[key]?.solids);
    const loose = data?.[key]?.looseStyle;
    if (out[key].separateLoose || (loose && typeof loose === 'object' && !Array.isArray(loose))) {
      const settings = copyPieceStyle(out[key]);
      readFields(settings, loose, pieceFields);
      readSolids(settings, loose?.solids);
      out[key].looseStyle = settings;
    }
    out[key].keepColors = out[key].keepColors.map((_, i) => data?.[key]?.keepColors?.[i] === true);
    // Upgrade only the exact former default. Preserve edited or kept swatches.
    const oldDefaults = gaming && key !== 'released' && out[key].palette === 'custom' &&
      !out[key].keepColors.some(Boolean) && data?.[key]?.colors?.length === previousGameColors.length &&
      previousGameColors.every((c, i) => data[key].colors[i] === c);
    for (const k of oldDefaults ? ['cells'] : ['colors', 'cells'])
      out[key][k] = out[key][k].map((v, i) => {
        const x = data?.[key]?.[k]?.[i];
        return typeof x === 'string' && /^#[a-f\d]{6}$/i.test(x) ? x : v;
      });
  }
  return out;
}
export function colorFor(style, owner, kind, count, pattern) {
  if (style.colorBy === 'uniform') return style.color;
  const model = pieceStyle(style, kind);
  if (model.modelShape === 'solids') {
    if (model.solidMode === 'uniform') return model.solidColor;
    if (model.solidMode === 'gray')
      return (
        '#' +
        Math.round(70 + owner * 9)
          .toString(16)
          .padStart(2, '0')
          .repeat(3)
      );
  }
  if (style.colorBy === 'class' && count) return style['class' + count];
  if (style.colorBy === 'shape') {
    // Game tickets retain the resolved screw hand even on an incomplete
    // group. In a packing the displayed motif distinguishes mirror pairs.
    const letter = style.byTicket ? gameLetters[owner] : pattern;
    if (style.byTicket && !kind && gameColors[letter]) return gameColors[letter];
    if (kind === 'D' && letter === 'F') return shapePalette.F;
    if (kind === 'L' && letter === 'J') return shapePalette.J;
    if (kind === 'S' && letter === 'Z') return shapePalette.Z;
    if (kind && gameColors[kind]) return gameColors[kind];
  }
  const colors = style.palette === 'custom' ? style.colors : palettes[style.palette];
  return colors[owner % colors.length];
}
