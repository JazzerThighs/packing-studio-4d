import { puzzle as e } from './geometry.mjs';
import { cells, apply } from './moves.mjs';
import { generate } from './generate.mjs';
import { validateRanges, readingDependent } from './criteria.mjs';
import { defaultShapeRule, shapes, shapeKeys, shapeRules, shapeOptions } from './shapes.mjs';
import { cameras } from '../view/geometry.mjs';
import { defaults, cleanSettings } from '../ui/startup-defaults.mjs';
import { readPieceColors } from './painter.mjs';

// A mode owns its positions, navigation ledger, cameras, filters and history.
// The shell activates only the boards registered for the visible mode.
export const packingModes = {
  explorer: {
    title: 'Packing Explorer',
    shortTitle: 'Explorer',
    profiles: ['explorer'],
    labels: ['Packing'],
    paired: false,
    initial: (a) => [a],
    turn: apply,
  },
  solver: {
    title: 'A to B Solver',
    shortTitle: 'A to B',
    initial: (a, b) => [a, b],
    turn: apply,
    profiles: ['start', 'target'],
    labels: ['Start A', 'Target B'],
    paired: true,
  },
};
// The game and painter own their sparse positions and history. Version 1 files
// continue to contain exactly the two complete-packing workspaces.
export const modes = {
  ...packingModes,
  game: { title: 'Stack It Up', shortTitle: 'Game' },
  paint: { title: 'Packing Painter', shortTitle: 'Painter' },
};
export const storageKey = 'packing-studio-4d.v1';
export const format = 'packing-studio-4d/1';
export const defaultCriteria = (shapeRule = defaultShapeRule) => ({
  mode: 'physical',
  shapeRule,
  rangesByRule: {},
  symmetry: 'any',
  family: false,
  ranges: {},
});

// Shape counts and planarity change when a seam is unfolded. Remember
// these separately. Physical fit, composition and cell membership do not.
function shapeRanges(ranges, keep) {
  return Object.fromEntries(Object.entries(ranges).filter(([k]) => readingDependent(k) === keep));
}
// Keep only inactive rules in the dictionaries. Switching inside the
// picker must not alter the live workspace until Apply.
function swapRule(saved, oldRule, next, active) {
  const inactive = { ...saved };
  const value = inactive[next] ?? {};
  delete inactive[next];
  if (Object.keys(active).length) inactive[oldRule] = active;
  return [value, inactive];
}
export function changeRule(filter, shapeRule) {
  if (filter.shapeRule === shapeRule) return filter;
  const [ranges, rangesByRule] = swapRule(
    filter.rangesByRule,
    filter.shapeRule,
    shapeRule,
    shapeRanges(filter.ranges, true),
  );
  return {
    ...filter,
    shapeRule,
    ranges: { ...shapeRanges(filter.ranges, false), ...ranges },
    rangesByRule,
  };
}
export function setShapeRule(w, shapeRule) {
  if (w.filter.shapeRule === shapeRule) return;
  [w.shapeLocks, w.locksByRule] = swapRule(w.locksByRule, w.filter.shapeRule, shapeRule, w.shapeLocks);
  w.filter = changeRule(w.filter, shapeRule);
}
export function state(groups, name, board, rotation, interpretations, pieceColors) {
  e.validate(groups);
  if (board === undefined || rotation === undefined) ({ board, rotation } = e.display(groups).views[0]);
  if (!Number.isInteger(board) || !e.boards[board] || !Number.isInteger(rotation) || !e.rotations[rotation])
    throw Error('Unknown board or rotation.');
  const pos = { groups, name: String(name || 'Imported').slice(0, 64), board, rotation };
  if (pieceColors != null) pos.pieceColors = readPieceColors(pieceColors);
  if (interpretations != null) {
    if (
      !Array.isArray(interpretations) ||
      interpretations.length !== groups.length ||
      !interpretations.every((k) => k === null || (typeof k === 'string' && Object.hasOwn(shapes, k)))
    )
      throw Error('Invalid piece interpretations.');
    // A turn can temporarily break a piece or change the possible shapes.
    // Keep its preference for when the original placement returns.
    pos.interpretations = interpretations.slice();
  }
  return pos;
}
// A reading changes neither the cubie positions nor the turn ledger.
export function chooseInterpretation(w, kind) {
  const b = w.boards[w.active],
    current = b.current,
    i = w.selected;
  if (
    w.filter.shapeRule !== 'unfoldable' ||
    !shapeOptions(current.groups[i], 'unfoldable').some((f) => f.kind === kind)
  )
    throw Error('This piece cannot unfold to that shape.');
  const next = withInterpretation(current, i, kind);
  b.current = next;
  const samePosition = (s) =>
    s.groups === current.groups || s.groups.every((g, j) => e.key(g) === e.key(current.groups[j]));
  if (samePosition(b.initial)) b.initial = withInterpretation(b.initial, i, kind);
  const entry = w.recent[w.index];
  if (samePosition(entry[w.active])) entry[w.active] = withInterpretation(entry[w.active], i, kind);
}
export function withInterpretation(s, i, kind) {
  const interpretations = s.interpretations?.slice() ?? Array(s.groups.length).fill(null);
  interpretations[i] = kind;
  return { ...s, interpretations };
}
export function board(s) {
  return { current: s, initial: s, undo: [], redo: [], moves: 0, known: [] };
}

// A physical exact cover in on_m-2_front. Piece 01 follows Inner → Left →
// Outer. Piece 02 is a square carried onto the front fin. Keep the unit
// order so the A–D labels in the example follow the same paths.
export function shapeExample() {
  const groups = [
    [13, 12, 39, 65],
    [27, 28, 53, 54],
    [31, 56, 57, 66],
    [4, 5, 14, 40],
    [1, 2, 10, 29],
    [6, 7, 8, 33],
    [0, 3, 9, 30],
    [34, 59, 60, 68],
    [42, 51, 69, 78],
    [36, 37, 62, 63],
    [44, 45, 71, 72],
    [47, 48, 74, 75],
    [15, 41, 50, 77],
    [11, 18, 19, 20],
    [16, 21, 24, 25],
    [17, 22, 23, 26],
    [32, 35, 43, 58],
    [52, 61, 70, 79],
    [38, 46, 55, 64],
    [49, 67, 73, 76],
  ];
  return state(
    groups,
    'Shape example',
    e.boards.findIndex((b) => b.name === 'on_m-2_front'),
    0,
  );
}
export function commit(b, next, action) {
  b.undo.push({ s: b.current, action });
  if (b.undo.length > 1024) b.undo.shift();
  b.redo = [];
  b.current = next;
  b.moves++;
}
export function travel(b, back) {
  const from = back ? b.undo : b.redo,
    to = back ? b.redo : b.undo;
  const entry = from.pop();
  if (!entry) return;
  to.push({ s: b.current, action: entry.action });
  b.current = entry.s;
  b.moves += back ? -1 : 1;
}
export function visit(w, positions) {
  w.recent.splice(w.index + 1);
  w.recent.push(positions);
  if (w.recent.length > 50) w.recent.shift();
  loadEntry(w, w.recent.length - 1);
}
// Replacing B must leave A's original reset position, undo stack and
// known scramble intact. The navigation entry still records both positions.
export function replaceEndpoint(w, index, position) {
  const previous = w.boards;
  visit(
    w,
    previous.map((b, i) => (i === index ? position : b.current)),
  );
  previous.forEach((b, i) => {
    if (i !== index) w.boards[i] = b;
  });
}
// A boot adds a history entry without discarding forward history. Keep the
// previous board's full undo stacks and locks for this session, and its
// positions in the normal saved history across subsequent sessions.
const sessionCheckpoints = new WeakMap();
const demoCheckpoints = new WeakMap();
export function demoStart(entry) {
  return demoCheckpoints.has(entry);
}

// Append only once playback actually starts. Keep the original reset
// position and undo ledger recoverable for this session, even on long tours.
export function demoHistory(w, origin = null) {
  const b = w.boards[0];
  const entry = [b.current];
  if (!origin) {
    const { boards, active, selected, cell, locked, shapeLocks, view, blend, cameras, pin, filter } = w;
    demoCheckpoints.set(
      entry,
      structuredClone({
        boards,
        active,
        selected,
        cell,
        locked,
        shapeLocks,
        locksByRule: w.locksByRule,
        view,
        blend,
        cameras,
        pin,
        filter,
      }),
    );
    origin = entry;
  } else {
    b.initial = b.current;
    b.known = [];
  }
  w.recent.splice(w.index + 1);
  w.recent.push(entry);
  if (w.recent.length > 50) w.recent.splice(w.recent[0] === origin ? 1 : 0, 1);
  w.index = w.recent.length - 1;
  return origin;
}
export function startSession(w, positions) {
  const previous = w.boards.map((b) => b.current);
  if (JSON.stringify(w.recent.at(-1)) !== JSON.stringify(previous)) w.recent.push(previous);
  const { boards, active, selected, cell, locked, shapeLocks, view, blend, cameras } = w;
  sessionCheckpoints.set(
    w.recent.at(-1),
    structuredClone({
      boards,
      active,
      selected,
      cell,
      locked,
      shapeLocks,
      locksByRule: w.locksByRule,
      filter: w.filter,
      view,
      blend,
      cameras,
    }),
  );
  w.recent = w.recent.slice(-49);
  w.index = w.recent.length - 1;
  visit(w, positions);
  w.active = 0;
}
export function previousSession(entry) {
  return sessionCheckpoints.has(entry);
}
export function loadEntry(w, index) {
  w.index = index;
  const saved = sessionCheckpoints.get(w.recent[index]) ?? demoCheckpoints.get(w.recent[index]);
  if (saved) {
    Object.assign(w, structuredClone(saved));
    return;
  }
  w.boards = w.recent[index].map(board);
  w.locked = [];
  w.shapeLocks = {};
  w.locksByRule = {};
}
export function generatedState(result, mode) {
  return state(
    result.groups,
    (mode === 'physical' ? 'Physical' : '4D') + ' #' + result.seed,
    result.board < 0 ? undefined : result.board,
    result.rotation,
    result.interpretations,
  );
}

// Start with short searches for a fast first paint. A physical family can
// be hard to repack, so retry with a new A and fresh seeds for both boards.
export function initialPositions(paired) {
  for (const budget of [6000, 6000, 12000, 24000, 48000]) {
    const a = generate({ budget });
    if (!a.groups) continue;
    if (!paired) return [generatedState(a, 'physical')];
    const b = generate({ base: a.groups, budget });
    if (b.groups) return [generatedState(a, 'physical'), generatedState(b, 'physical')];
  }
  throw Error('Could not find a starting packing. Reload to try again.');
}
export function fresh() {
  const settings = defaults();
  const [a, b] = initialPositions(true);
  const data = { format, settings, mode: 'explorer' };
  for (const [id, m] of Object.entries(packingModes)) {
    const w = (data[id] = {
      view: 'model',
      blend: Number(settings.startView === 'projection'),
      selected: 1,
      cell: 'Right',
      pin: b,
      filter: defaultCriteria(),
      recent: [],
      index: -1,
      cameras: m.profiles.map((k) => cameras(settings[k])),
      tab: 'pieces',
      active: 0,
    });
    visit(w, m.initial(a, b));
  }
  return data;
}

function readState(s) {
  return state(s.groups, s.name, s.board, s.rotation, s.interpretations, s.pieceColors);
}
function readCamera(cam, style) {
  const good = (m) =>
    Array.isArray(m) &&
    m.length === 3 &&
    m.every(
      (row) =>
        Array.isArray(row) &&
        row.length === 3 &&
        row.every((n) => Number.isFinite(n) && Math.abs(n) <= 1.001) &&
        Math.abs(Math.hypot(...row) - 1) < 0.001,
    );
  if (!good(cam?.physical) || !good(cam.hyper) || !Number.isFinite(cam.zoom) || cam.zoom < 30 || cam.zoom > 300)
    return cameras(style);
  return { physical: cam.physical, hyper: cam.hyper, zoom: cam.zoom };
}
export function restore(raw) {
  if (raw.format !== format) throw Error('Unsupported workspace version.');
  const data = {
    format,
    settings: cleanSettings(raw.settings),
    mode: Object.hasOwn(packingModes, raw.mode) ? raw.mode : 'explorer',
  };
  for (const [id, m] of Object.entries(packingModes)) {
    const w = raw[id],
      f = w.filter;
    const check = () => {
      throw Error('Invalid ' + m.title + ' workspace.');
    };
    if (
      !Array.isArray(w.boards) ||
      w.boards.length !== m.profiles.length ||
      !Number.isInteger(w.index) ||
      !w.recent[w.index] ||
      w.recent.length > 50
    )
      check();
    const shapeRule = f.shapeRule ?? defaultShapeRule;
    validateRanges(f.ranges, shapeRule);
    const locks = (saved, rule) =>
      Object.fromEntries(
        Object.entries(saved || {}).filter(
          ([i, kind]) => /^([0-9]|1[0-9])$/.test(i) && shapeKeys(rule).includes(kind),
        ),
      );
    // Version 1 originally had a single spare slot for the opposite rule.
    const previous = shapeRule === 'extrinsic' ? 'intrinsic' : 'extrinsic';
    const rangesByRule = {},
      locksByRule = {};
    for (const rule of Object.keys(shapeRules)) {
      if (rule === shapeRule) continue;
      const ranges = shapeRanges(
        f.rangesByRule?.[rule] ?? (rule === previous ? f.otherRanges : null) ?? {},
        true,
      );
      const saved = locks(w.locksByRule?.[rule] ?? (rule === previous ? w.otherShapeLocks : null), rule);
      if (Object.keys(ranges).length) {
        validateRanges(ranges, rule);
        rangesByRule[rule] = ranges;
      }
      if (Object.keys(saved).length) locksByRule[rule] = saved;
    }
    if (!['physical', '4d'].includes(f.mode) || !['any', 'self', 'distinct'].includes(f.symmetry)) check();
    const filter = {
      mode: f.mode,
      shapeRule,
      rangesByRule,
      symmetry: f.symmetry,
      ranges: f.ranges,
      family: !!f.family,
    };
    const boards = w.boards.map((b) => {
      const readHistory = (arr) =>
        arr.slice(-1024).map(({ s, action }) => ({ s: readState(s), action: String(action).slice(0, 60) }));
      return {
        current: readState(b.current),
        initial: readState(b.initial),
        undo: readHistory(b.undo),
        redo: readHistory(b.redo),
        moves: b.moves >>> 0,
        known:
          Array.isArray(b.known) && b.known.every((n) => Number.isInteger(n) && n >= 0 && n < 48)
            ? b.known.slice(0, 1024)
            : [],
      };
    });
    const recent = w.recent.map((entry) => {
      if (entry.length !== boards.length) check();
      return entry.map(readState);
    });
    data[id] = {
      boards,
      filter,
      recent,
      index: w.index,
      pin: readState(w.pin),
      cameras: m.profiles.map((k, i) => readCamera(w.cameras[i], data.settings[k])),
      tab: ['pieces', 'turns', 'view'].includes(w.tab) ? w.tab : 'pieces',
      active: m.paired && w.active === 1 ? 1 : 0,
      cell: cells.includes(w.cell) ? w.cell : 'Right',
      locked: w.locked.filter((i) => Number.isInteger(i) && i >= 0 && i < 20),
      shapeLocks: locks(w.shapeLocks, shapeRule),
      locksByRule,
      view: ['model', 'fold', 'grid', 'gallery'].includes(w.view) ? w.view : 'model',
      selected: Number.isInteger(w.selected) && w.selected >= 0 && w.selected < 20 ? w.selected : 0,
      blend: Number.isFinite(w.blend) ? Math.min(1, Math.max(0, w.blend)) : 0,
    };
  }
  return data;
}
export function legacy(raw) {
  const groups = e.read(raw);
  const pos = raw.configuration
    ? state(
        groups,
        'Imported',
        e.boards.findIndex((b) => b.name === raw.configuration),
        0,
        raw.interpretations,
      )
    : state(groups, 'Imported', raw.board, raw.rotation, raw.interpretations, raw.pieceColors);
  return {
    pos,
    shapeRule: Object.hasOwn(shapeRules, raw.shapeRule) ? raw.shapeRule : undefined,
    pin: raw.pin ? state(e.validate(raw.pin), 'Saved pin', undefined, undefined, raw.pinInterpretations) : null,
    blend: Number.isFinite(raw.projection) ? Math.max(0, Math.min(1, raw.projection)) : 0,
    selected: Number.isInteger(raw.selected) && groups[raw.selected] ? raw.selected : 0,
  };
}
