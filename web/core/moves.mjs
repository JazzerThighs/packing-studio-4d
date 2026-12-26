import { puzzle as e, physical, manifest } from './geometry.mjs';

export const axes = 'XYZW';
export const cells = ['Left', 'Right', 'Down', 'Up', 'Back', 'Front', 'Inner', 'Outer'];
export const signed = (i) => (i % 2 ? '+' : '−') + axes[i >> 1];
export const cellName = (axis, side) => cells[axis * 2 + Number(side > 0)];
export const invert = (map) => map.map((_, i) => map.indexOf(i));
export const inverse = (word) =>
  word
    .slice()
    .reverse()
    .map((t) => t ^ 1);
export const turns = Object.values(e.moves).flatMap((map, index) => {
  const cell = Math.floor(index / 3),
    axis = cell >> 1,
    side = cell % 2 ? 1 : -1;
  const [i, j] = Object.keys(e.moves)
    [index].slice(-2)
    .split('')
    .map((c) => axes.indexOf(c));
  return [1, -1].map((dir, k) => ({
    id: 2 * index + k,
    cell,
    axis,
    side,
    i,
    j,
    angle: (dir * Math.PI) / 2,
    name: signed(cell) + ' ' + axes[i] + axes[j] + (dir > 0 ? '+' : '−'),
    map: k ? invert(map) : map,
  }));
});
export function naturalCell(s, j) {
  // Corner fins keep their original slot names after Flip. The protruding
  // coordinate tells us which strip the user actually sees under the mouse.
  const [, y, z] = e.boards[s.board].xyz[j];
  if (Math.abs(y) === 2) return cellName(1, y);
  if (Math.abs(z) === 2) return cellName(2, z);
  const slot = manifest.raw_configurations[s.board].slots[e.boards[s.board].order.indexOf(j)].split('[')[0];
  return { top: 'Up', bottom: 'Down' }[slot] ?? slot[0].toUpperCase() + slot.slice(1);
}
// The local XYZ frame of a projected cell replaces its normal with signed W.
export function localPlane(cell, plane) {
  const index = cells.indexOf(cell);
  const normal = index >> 1;
  let [i, j] = [...plane].map((c) => axes.indexOf(c));
  if (i === normal || j === normal) {
    if (i === normal) i = 3;
    else j = 3;
    if (!(index & 1)) [i, j] = [j, i];
  }
  const angle = i < j ? Math.PI / 2 : -Math.PI / 2;
  return turns.find(
    (t) => t.cell === index && t.i === Math.min(i, j) && t.j === Math.max(i, j) && t.angle === angle,
  );
}
export const remapBy = (map, frame) => frame.map((j) => frame.indexOf(map[j]));
export const originalTurn = (s, id) => remapBy(turns[id].map, e.rotations[s.rotation]);
const turnIds = new Map(turns.map((t) => [String(t.map), t.id]));
export const inFrame = (id, rotation) =>
  turnIds.get(String(remapBy(turns[id].map, invert(e.rotations[rotation]))));
export function apply(s, action) {
  if (typeof action === 'string') return physical.step(s, action);
  return { ...s, groups: e.remap(s.groups, turns[action].map) };
}
export function turnFromDisplay(s, id) {
  return turnIds.get(String(originalTurn(s, id)));
}
export function words(groups, path) {
  return path.reduce((g, id) => e.remap(g, turns[id].map), groups);
}
export function signature(groups, labels = true) {
  const parts = groups.map(e.key);
  return (labels ? parts : parts.sort()).join('|');
}
export function matchRotation(a, b, labels = true) {
  const key = signature(a, labels);
  return e.rotations.findIndex((r) => signature(e.remap(b, r), labels) === key);
}
export function scramble(length = 20, random = Math.random) {
  const path = [];
  while (path.length < length) {
    const next = Math.floor(random() * 48);
    if (path.at(-1) >> 1 === next >> 1 && path.length) continue;
    path.push(next);
  }
  return path;
}

export function alignedFrame(rotation, targetRotation) {
  const transform = invert(e.rotations[rotation]).map((i) => e.rotations[targetRotation][i]);
  const frame = e.rotations.findIndex((r) => r.every((v, i) => v === transform[i]));
  if (frame < 0) throw Error('Invalid target frame.');
  return frame;
}
