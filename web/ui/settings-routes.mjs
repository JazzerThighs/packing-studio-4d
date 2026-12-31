// Routes and search are independent of DOM nodes, saves and the active puzzle.
import {
  appearance, bulkGrid, common, defaults, gameCenters, gameCommon, gameDefaults, gameLetters,
  gameNames, gamePalette, gamePoolId, gameRuleIds, generator, looseOffset, merging, modelFields,
  names, offset, outlineFields, outlines, pieceSlot, projection, copyPieceStyle,
} from './startup-defaults.mjs';
import { painterCommon, painterDefaults, painterNames, painterSections } from './painter-settings.mjs';
import { queueIds } from '../core/game/pieces.mjs';
import { ruleField } from './game-rule-draft.mjs';
import { solids } from '../view/solids.mjs';
import { signed } from '../core/moves.mjs';
import { tuningGroups } from '../input/smartcube-tuning.mjs';

export const owners = {
  packing: { title: 'Explorer & Solver', profiles: names, common, defaults },
  game: { title: 'Game', profiles: gameNames, common: gameCommon, defaults: gameDefaults },
  paint: { title: 'Painter', profiles: painterNames, common: painterCommon, defaults: painterDefaults },
};
export const pages = new Map();
export const settingsById = new Map();
export const entries = [];
function page(route, title, owner, profile) {
  const parent = route ? pages.get(route.slice(0, Math.max(0, route.lastIndexOf('/')))) : null;
  const scope = profile ? owners[owner].profiles[profile] : owners[owner]?.title;
  const node = { route, title, owner, scope, profile, parent, children: [], items: [],
    path: parent?.route ? parent.path + ' / ' + title : title };
  pages.set(route, node);
  parent?.children.push(node);
  return node;
}

const initial = Object.fromEntries(Object.entries(owners).map(([id, spec]) => [id, spec.defaults()]));
const solidChoices = Object.values(solids).map(({ name, group }) => name + ' ' + group).join(' ');
const aliases = {
  modelShape: 'piece model tengen gameboy balls solids',
  keyboard: 'keys bindings layout shortcuts', gesture: 'default tool mouse turn orbit',
  colors: 'swatch custom hex', demoSpin: 'rotate rotation', compact: 'compact HUD queue',
  hue: 'even spacing OKLab OKLCH', spreadL: 'maximize contrast OKLab OKLCH',
  cellLabels: 'floating tags', wireMergeAcross: 'merge overlapping outlines',
  gameRule: 'new game', gamePriority: 'placements', gameScience: 'undo across placements',
  gameSeed: 'random seed set up I practice', gameVirtualCore: '0C',
};
function add(node, options) {
  const { owner, profile, scope, route } = node;
  const item = { route, owner, profile, scope, commit: 'preference', availability: 'always', ...options };
  const { id, key, label, row, loose, index } = item;
  if (id != null) {
    if (settingsById.has(id)) throw Error('Duplicate setting ID ' + id);
    settingsById.set(id, item);
  }
  let source = profile ? initial[owner][profile] : initial[owner];
  if (loose) source = copyPieceStyle(source);
  if (item.commit === 'preference') {
    item.defaultValue = index == null ? source[key] : source[key][index];
    if (loose) item.availability = 'separateLoose';
  }
  const choices = row?.[4];
  const optionsText = choices && typeof choices === 'object' && !Array.isArray(choices)
    ? Object.entries(choices).flat().join(' ') : '';
  item.aliases = [aliases[key], options.aliases, key === 'solids' ? solidChoices : ''].join(' ').trim();
  const draft = item.commit === 'rule' ? item.setup ? 'new game' : 'new game current game live rules' : '';
  item.text = [node.path, scope, owner, key, label, draft,
    item.aliases, optionsText, loose ? 'loose pieces' : ''].join(' ').toLowerCase();
  entries.push(item);
  node.items.push(item);
}
function fields(node, rows, loose = false) {
  for (const row of rows) {
    const [number, key, label] = row;
    add(node, { id: number + (offset[node.profile] ?? 0) + (loose ? looseOffset : 0), key, label, row, loose });
  }
}
function slots(node, key, base, loose = false) {
  const { profile, owner } = node;
  initial[owner][profile][key].forEach((_, index) => {
    const cell = key === 'cells';
    const name = cell ? signed(index) : owner === 'game' ? gameLetters[index] : String(index + 1).padStart(2, '0');
    const label = cell ? 'Cell ' + name + ' color' : 'Piece ' + name + (key === 'solids' ? ' model' : ' color');
    add(node, { key, index, loose, label,
      id: offset[profile] + base + (cell ? index : pieceSlot(profile, index)) + (loose ? looseOffset : 0) });
  });
}

page('', 'Home');
page('rules', 'Game rules', 'game');
page('packing', 'Explorer & Solver', 'packing');
page('controls', 'Controls & camera');
page('viewport', 'Viewport & interface');
page('appearance', 'Appearance');
page('current', 'Current puzzle');

const smartcube = page('controls/smartcube', 'Bluetooth smartcube');
add(smartcube, { key: 'connect', label: 'Connect a smartcube', commit: 'command',
  aliases: 'smart cube pair disconnect input controller wireless BLE' });
add(smartcube, { key: 'address', label: 'Cube MAC address', commit: 'command', aliases: 'manual history' });
add(smartcube, { key: 'calibrate', label: 'Calibration and live input', commit: 'command',
  aliases: 'calibrate UFR reset neutral gyro monitor face turns orientation' });
add(smartcube, { id: 13001, key: 'allDevices', label: 'Show all Bluetooth devices', owner: 'smartcube',
  row: [13001, 'allDevices', 'Show all Bluetooth devices', false], commit: 'session', defaultValue: false });
const monitor = page('controls/smartcube/monitor', 'Gyro & gesture monitor');
add(monitor, { key: 'diagnostics', label: 'Inspect smartcube motion and turns', commit: 'command',
  aliases: 'sphere axes layers raw pose calibrated diagnostics neutral wide slice thresholds' });
const tuning = page('controls/smartcube/tuning', 'Gesture & gyro tuning');
for (const [title, rows] of tuningGroups) for (const row of rows) {
  const [id, key, label, defaultValue] = row;
  add(tuning, { id, key, label, row, defaultValue, owner: 'smartcube', commit: 'device', aliases: title });
}

const rulePages = [
  ['geometry', 'Geometry and bag', [8101, 8104, 8106, 8107]],
  ['practice', 'Placement and practice', [8102, 8103, 8108, 8109]],
  ['clears', 'Clears', [8110, 8111, 8112, 8113, 8114]],
  ['gravity', 'Gravity', [8120, 8121, 8122, 8123, 8124, 8125]],
  ['release', 'Release and reconstruction', [8130, 8131, 8132, 8133, 8134, 8135, 8136, 8140, 8141, 8142]],
  ['classic', 'Classic', [8150, 8151, 8152, 8153, 8154, 8155, 8156, 8157, 8158, 8159, 8160]],
];
const rule = { commit: 'rule', availability: 'game' };
for (const [slug, title, ids] of rulePages) {
  const node = page('rules/' + slug, title, 'game');
  for (const [key, [id, label]] of Object.entries(gameRuleIds)) if (ids.includes(id))
    add(node, { ...rule, ...ruleField(id, key, label), setup: slug === 'geometry' });
  if (slug === 'geometry') for (const [letter, ticket] of Object.entries(queueIds))
    add(node, { ...rule, setup: true, ...ruleField(gamePoolId(ticket), 'bag', 'Bag · ' + letter, ticket),
      aliases: { B: 'branch', D: 'right screw', F: 'left screw', I: 'straight' }[letter] });
}

const groups = {
  packing: [
    ['packing/generation', 'Packing generation', [113, 114]],
    ['packing/demo', 'Demo', [124, 125, 116, 117, 118]],
    ['packing/solver', 'Solver', [107, 108, 109]],
    ['viewport/packing/display', 'Display', [101, 110, 111, 112, 119]],
  ],
  game: [
    ['viewport/game/fields', 'Fields and feedback', [7002, 7003, 7004, 7006, 7007, 7021, 7022, 7024]],
    ['viewport/game/grid', 'Slot grid', [7001, 7009, 7010, 7011]],
    ['viewport/game/layers', 'Layers', [7012, 7013, 7014]],
    ['viewport/game/guides', 'Guides and rendering', [7005, 7008, 7023, 7051, 7052, 7110]],
  ],
  paint: [['viewport/paint/guides', 'Guides and rendering', [12005, 12006, 12008, 12051, 12052, 12110]]],
};
const bulk = 'Physical bulk gridlines';
for (const [owner, spec] of Object.entries(owners)) {
  const base = { packing: 0, game: 7000, paint: 12000 }[owner];
  const path = 'controls/' + owner;
  page(path, spec.title, owner);
  page('viewport/' + owner, spec.title, owner);
  const schema = spec.common;
  function section(route, name, ids) {
    const node = page(route, name, owner);
    fields(node, schema.filter(([id]) => ids.includes(id)));
  }
  for (const group of groups[owner]) section(...group);
  for (const [slug, title, ids] of [
    ['drag', 'Drag and turns', [102, 103, 120, 121, 122, 123, 18, 19, 20]],
    ['keyboard', 'Keyboard', [115]],
    ['motion', 'Motion', [104, 105, 106]],
  ]) section(path + '/' + slug, title, ids.map((id) => id + base));
  if (base) {
    section(path + '/camera', 'Starting camera', [15, 16, 17].map((id) => id + base));
    section(path + '/projection', '4D projection', projection.map(([id]) => id + base));
    section('viewport/' + owner + '/bulk', bulk, [54, 55, 56, 57, 58, 59, 60].map((id) => id + base));
  }
}
add(pages.get('viewport/game/fields'), { id: 7025, key: 'compact', label: 'Compact HUD',
  row: [7025, 'compact', 'Compact HUD', false], commit: 'view', defaultValue: false });

const appearanceGroups = { packing: 'Packing boards', game: 'Game pieces', paint: 'Painter profiles' };
for (const [owner, spec] of Object.entries(owners)) {
  const root = 'appearance/' + owner;
  const group = page(root, appearanceGroups[owner], owner);
  if (owner === 'paint') add(group, { key: 'paintModel', label: 'Model for all three profiles',
    commit: 'models', aliases: 'mixed tengen gameboy blocks balls solids' });
  for (const [key, name] of Object.entries(spec.profiles)) {
    const path = root + '/' + key;
    page(path, name, owner, key);
    const sub = (slug, title) => page(path + '/' + slug, title, owner, key);
    const model = sub('models', 'Models and opacity');
    const palette = sub('palette', 'Palette');
    const outline = sub('outlines', 'Outlines and merging');
    if (owner === 'paint') {
      const [[, material], [, models], [, edges], [, merge]] = painterSections(key);
      fields(model, [material[0], ...models]);
      if (key !== 'empty') slots(model, 'solids', 70);
      fields(palette, material.slice(1));
      fields(outline, [...edges, ...merge]);
      continue;
    }
    const byId = (...ids) => appearance.filter(([id]) => ids.includes(id));
    fields(model, byId(11, 12, 27));
    if (owner === 'game') fields(model, [gameCenters]);
    for (const loose of [false, true]) {
      fields(model, modelFields, loose);
      slots(model, 'solids', 70, loose);
      fields(outline, loose ? outlineFields : [...outlines, ...merging], loose);
    }
    fields(palette, owner === 'game' ? gamePalette : byId(1, 2));
    fields(palette, generator);
    slots(palette, 'colors', 100);
    slots(palette, 'cells', 200);
    if (owner === 'packing') {
      add(palette, { key: 'paintPalette', label: 'Use painted colors', commit: 'session', availability: key });
      fields(sub('guides', 'Selection and guides'), byId(3, 4, 5, 6, 8, 23, 51, ...(key === 'target' ? [] : [52])));
      fields(sub('bulk', bulk), bulkGrid);
      fields(sub('camera', 'Starting camera'), byId(15, 16, 17));
      fields(sub('projection', '4D projection'), projection);
    }
  }
}
for (const [key, name] of Object.entries(names)) {
  const node = page('current/' + key, name, 'packing', key);
  for (const [field, label] of [['board', 'Physical layout'], ['rotation', 'Frame']])
    add(node, { key: field, label, commit: 'pose', availability: key });
}
const paint = page('current/paint', 'Painter', 'paint');
add(paint, { key: 'paintLayout', label: 'Physical layout', commit: 'document', availability: 'paint' });
add(paint, { key: 'paintColor', label: 'Painted ID colors', commit: 'document', availability: 'paint',
  aliases: 'hex swatch copy color' });
const science = page('current/game', 'For Science', 'game');
for (const [slot, label] of [['current', 'Build'], ['held', 'Hold'], ['next', 'Next']])
  add(science, { key: slot, label: 'Replace ' + label, commit: 'command', availability: 'game', aliases: 'piece' });

export function searchSettings(query) {
  if (!query.trim()) return [];
  const words = query.trim().toLowerCase().replace(/\bstack it up\b/g, 'game')
    .replace(/\bsid\s*#?(?=\d{3,5}\b)/g, '').split(/\s+/);
  return entries.filter((item) => words.every((word) =>
    /^#?\d{3,5}$/.test(word) ? String(item.id) === word.replace('#', '') : item.text.includes(word)));
}
