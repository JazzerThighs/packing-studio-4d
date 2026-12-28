import { puzzle } from '../core/geometry.mjs';
import { axes } from '../core/moves.mjs';
import { core, points, mapped } from '../core/game/lattice.mjs';
import { banded } from '../core/game/rules.mjs';
import { activeCode, motif, pieceKind, ticketCode } from '../core/game/pieces.mjs';
import { gameColors as colors, gameLetters, colorFor } from '../ui/startup-defaults.mjs';
import { camera } from './geometry.mjs';
import { paint } from './paint.mjs';

// Two silhouettes show both orientations of one planar piece.
const models = {
  O: [[0, 0], [0, 1], [1, 0], [1, 1]],
  T: [[0, 0], [1, 0], [2, 0], [1, 1]],
  J: [[1, 0], [1, 1], [1, 2], [0, 2]],
  L: [[0, 0], [0, 1], [0, 2], [1, 2]],
  Z: [[0, 0], [1, 0], [1, 1], [2, 1]],
  S: [[0, 1], [1, 1], [1, 0], [2, 0]],
  B: [[0, 0], [1, 0], [0, 1], [0, 0, 1]],
  D: [[0, 0], [1, 0], [1, 1], [1, 1, 1]],
  F: [[1, 0], [0, 0], [0, 1], [0, 1, 1]],
  I: [[0, 0], [1, 0], [2, 0], [3, 0]],
};
const names = { B: 'Branch', D: 'Right screw', F: 'Left screw', 'D/F': 'Either screw' };
const shortNames = { B: 'B', D: 'Right', F: 'Left', 'D/F': 'Either' };
export const pieceName = (code) => names[code] || code;
const previewCode = (letter) => ({ J: 'J/L', L: 'J/L', S: 'S/Z', Z: 'S/Z' })[letter] ?? letter;

function icon(letter) {
  const blocks = previewItems(letter).map(({ pos: [x, y, z] }) => [16 * x + 8 * z, -16 * y + 7 * z, -x + y + z]);
  const x = blocks.map((b) => b[0]), y = blocks.map((b) => b[1]);
  const box = [Math.min(...x) - 10, Math.min(...y) - 9,
    Math.max(...x) - Math.min(...x) + 28, Math.max(...y) - Math.min(...y) + 27];
  const cubes = blocks.sort((a, b) => a[2] - b[2]).map(([u, v]) =>
    `<g transform="translate(${u} ${v})">
      <path class="topFace" d="M0 0l-8 -7h16l8 7z"/>
      <path class="sideFace" d="M0 0l-8 -7v16l8 7z"/>
      <path d="M0 0h16v16h-16z"/>
    </g>`).join('');
  return `<svg aria-hidden="true" viewBox="${box.join(' ')}" style="--piece:${colors[previewCode(letter)]}">${cubes}</svg>`;
}
const icons = Object.fromEntries(Object.keys(models).map((letter) => [letter, icon(letter)]));

function ticketMarkup(code, upcoming) {
  if (!code) return '<span class="gameModel empty"></span><span class="ticketName">Empty</span>';
  const name = pieceName(code);
  // Keep each Next silhouette legible. Build and Hold show both ways
  // to turn over a planar piece. Either-hand screws always show both.
  const models = upcoming && (code === 'J/L' || code === 'S/Z') ? [pieceKind(code)] : code.split('/');
  return `<span class="gameModel" title="${name}">${models.map((k) => `<span data-piece="${k}">${icons[k]}</span>`).join('')}</span>
    <span class="ticketName" title="${name}"><span>${name}</span>${shortNames[code] ? `<b aria-hidden="true">${shortNames[code]}</b>` : ''}</span>`;
}

// Turn both Y and Z over when converting the Y-down icon to Y-up.
// Flipping just Y would depict each screw as its opposite hand.
export function previewItems(letter) {
  const code = previewCode(letter), owner = gameLetters.indexOf(code);
  const shape = models[letter];
  const mid = [0, 1, 2].map((k) => Math.max(...shape.map((p) => p[k] || 0)) / 2);
  return shape.map(([x, y, z = 0], unit) => ({
    j: unit, unit, owner, kind: pieceKind(code), pattern: motif(code), pos: [x - mid[0], mid[1] - y, mid[2] - z],
  }));
}

// Draw the completed shape in the Stack material, independently of how dispersed Active is.
// Keep the small SVG as a fallback if the preview canvas is unavailable.
export function gamePreviews(root) {
  let tickets, material;
  return ({ queue, held, rules }, style) => {
    const preview = (id, upcoming = false) => ticketMarkup(ticketCode(id, rules.eitherScrew), upcoming);
    const key = [rules.eitherScrew, held, ...queue.slice(0, 6)].join('/');
    const look = JSON.stringify(style);
    if (key === tickets && material === look) return;
    if (key !== tickets) {
      root.querySelector('#gameCurrent').innerHTML = preview(queue[0]);
      root.querySelector('#gameHeld').innerHTML = preview(held);
      root.querySelector('#gameNext').innerHTML =
        queue.slice(1, 6).map((id) => '<li>' + preview(id, true) + '</li>').join('');
    }
    tickets = key;
    material = look;
    for (const box of root.querySelectorAll('[data-piece]')) {
      const letter = box.dataset.piece;
      const items = previewItems(letter);
      const canvas = document.createElement('canvas');
      canvas.setAttribute('aria-hidden', 'true');
      try {
        paint(canvas, camera(letter === 'D' ? 32 : letter === 'F' ? -32 : -26, 22), items, [], {
          style: { ...style, intact: 100 }, mini: true, rect: { width: 96, height: 96 },
        });
        box.replaceChildren(canvas);
      } catch (error) {
        material = null;
        console.error('Queue preview unavailable', error);
      }
    }
  };
}

const sign = (n) => n < 0 ? '−' : n > 0 ? '+' : '0';
export const layerName = (axis, side) => sign(side) + axes[axis];

// One map slot per real position, in the same displayed frame as the models.
export function gameMap(root) {
  const game = root.closest('#game');
  const slots = [];
  let plane, hasCore;
  function append(parent, cls, text = '') {
    const node = document.createElement('div');
    node.className = cls;
    node.textContent = text;
    parent.append(node);
    return node;
  }
  function setPlane(next, virtualCore) {
    plane = next;
    hasCore = virtualCore;
    slots.length = 0;
    const [h, v, column, row] = [...plane, ...[...axes].filter((a) => !plane.includes(a))].map((a) => axes.indexOf(a));
    const point = [0, 0, 0, 0];
    root.replaceChildren();
    root.setAttribute('aria-label', plane + ' planes by ' + axes[column] + ' and ' + axes[row]);
    game.querySelector('.gameAxes').textContent = axes[h] + ' →   ' + axes[v] + ' ↑';
    append(root, 'mapAxis', plane);
    for (const n of [-1, 0, 1]) append(root, 'mapAxis', layerName(column, n));
    for (point[row] of [1, 0, -1]) {
      append(root, 'mapAxis', layerName(row, point[row]));
      for (point[column] of [-1, 0, 1]) {
        const sheet = append(root, 'gameSheet');
        for (point[v] of [1, 0, -1]) for (point[h] of [-1, 0, 1]) {
          const i = puzzle.id(point) ?? (virtualCore ? core : undefined);
          if (i === undefined) append(sheet, 'void').title = 'No central position';
          else {
            const slot = append(sheet, 'slot');
            slot.dataset.position = i;
            slots[i] = slot;
          }
        }
      }
    }
  }
  return ({ state, axis, side, wide, choices, focus, preview, blocked, hint }, profiles) => {
    if (plane !== profiles.mapPlane || hasCore !== state.rules.virtualCore)
      setPlane(profiles.mapPlane, state.rules.virtualCore);
    root.style.setProperty('--map-scale', profiles.mapSize / 100);
    root.style.setProperty('--overlap', profiles.overlap + 'px');
    root.classList.toggle('pulsing', profiles.animate && profiles.pulseFragments && !state.over);
    const stack = new Map(state.stack.flatMap((piece) => piece.positions.map((i) => [i, piece])));
    const released = new Map(state.released.flatMap((piece) => piece.positions.map((i) => [i, piece])));
    const moving = new Set(state.active);
    const ghosts = new Set(hint?.targets ?? (preview ? [...state.active, ...released.keys()].map((i) => mapped(preview.map, i)) : []));
    const lit = new Set(choices.flatMap((r) => r.positions));
    const targets = new Set(focus?.positions);
    const ticket = ticketCode(state.queue[0], state.rules.eitherScrew);
    const activeColor = (key, count) => colorFor(profiles.active, gameLetters.indexOf(key), null, count);
    game.style.setProperty('--active', ticket === 'D/F'
      ? `color-mix(in srgb, ${activeColor('D')}, ${activeColor('F')})` : activeColor(ticket));
    for (const [i, slot] of slots.entries()) {
      const p = points[i], owner = stack.get(i), active = moving.has(i), loose = released.get(i);
      const cls = ['slot'];
      const info = [p.map((n, k) => axes[k] + ' ' + n).join(', ')];
      if (hint?.sources.includes(i)) cls.push('hintSource');
      if (hint?.targets.includes(i)) cls.push('hintTarget');
      if (!state.over && (p[axis] === side || (wide && !p[axis]))) cls.push('layer');
      if (owner) {
        cls.push('fixed');
        slot.style.setProperty('--piece', colorFor(profiles.stack, gameLetters.indexOf(owner.letter), owner.kind, puzzle.count[i]));
        info.push('Stack ' + owner.id + ' · ' + pieceName(owner.letter));
      }
      if (loose) {
        cls.push('released');
        if (banded(state.rules, loose)) {
          cls.push('banded');
          info.push('White band');
        }
        if (blocked?.has(loose.groupId)) cls.push('blocked');
        if (owner) cls.push('collision');
        slot.style.setProperty('--released', colorFor(profiles.released, Math.max(0, gameLetters.indexOf(loose.letter)), null, puzzle.count[i]));
        info.push('Released R' + loose.groupId + ' · Placement ' + loose.id);
      }
      if (active) {
        cls.push('moving');
        const key = activeCode(ticket, state.active.indexOf(i));
        slot.style.setProperty('--active', activeColor(key, puzzle.count[i]));
        if (owner) cls.push('collision');
        if (preview && !ghosts.has(i)) cls.push('departing');
        info.push('Active ' + puzzle.count[i] + 'C');
      } else {
        slot.style.removeProperty('--active');
        if (ghosts.has(i)) cls.push('ghost');
      }
      if (targets.has(i)) {
        cls.push('target');
        if (state.fallback) cls.push('ghost');
      }
      if (lit.has(i)) cls.push(choices.every((row) => row.positions.includes(i)) ? 'shared' : 'alternative');
      slot.className = cls.join(' ');
      slot.title = info.join(' · ');
      slot.textContent = active ? puzzle.count[i] + 'C' : loose ? 'R' + loose.groupId : owner?.letter ?? (i === core ? '0C' : '');
    }
  };
}
