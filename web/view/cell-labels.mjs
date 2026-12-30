import { puzzle } from '../core/geometry.mjs';
import { cells, signed } from '../core/moves.mjs';

// Assign each label to a distinct position on the perimeter. With just eight
// slots there are at most 256 subsets, even when several centers coincide.
function placeLabels(centers, slots) {
  const active = centers.flatMap((p, i) => (p ? [i] : []));
  const memo = new Map();
  function best(n, used) {
    if (n === active.length) return { cost: 0 };
    if (memo.has(used)) return memo.get(used);
    const [x, y] = centers[active[n]];
    let result = { cost: Infinity };
    for (let i = 0; i < slots.length; i++) {
      if (used & (1 << i)) continue;
      const next = best(n + 1, used | (1 << i));
      const cost = (x - slots[i][0]) ** 2 + (y - slots[i][1]) ** 2 + next.cost;
      if (cost < result.cost) result = { cost, slot: slots[i], next };
    }
    memo.set(used, result);
    return result;
  }
  let choice = best(0, 0);
  const positions = [];
  for (const i of active) {
    positions[i] = choice.slot;
    choice = choice.next;
  }
  return positions;
}

// Keep the cancel button near the lower left. A wrapped toolbar can
// switch the labels from rows to columns even at the same window width.
function placeBadge(badge, layer, obstacles) {
  const board = layer.getBoundingClientRect();
  const { width, height } = badge.getBoundingClientRect();
  const boxes = obstacles.map((el) => el.getBoundingClientRect()).sort((a, b) => a.left - b.left);
  const gap = 6;
  const floor = board.bottom - height - gap;
  let best;
  // At each possible bottom edge, slide right past occupied intervals.
  for (const y of [floor, ...boxes.map((box) => box.top - height - gap)]) {
    if (y < board.top) continue;
    let x = board.left + gap;
    for (const box of boxes) {
      if (box.bottom + gap <= y || box.top >= y + height + gap) continue;
      if (x + width + gap <= box.left) break;
      x = Math.max(x, box.right + gap);
    }
    if (x + width + gap > board.right) continue;
    const distance = x - board.left + floor - y;
    if (!best || distance < best.distance) best = { x, y, distance };
  }
  badge.style.setProperty('--badge-left', (best ? best.x - board.left : gap) + 'px');
  badge.style.setProperty('--badge-bottom', (best ? board.bottom - best.y - height : gap) + 'px');
}

export class CellLabels {
  constructor(root, redraw) {
    this.redraw = redraw;
    this.hover = this.pin = null;
    const layer = (this.layer = document.createElement('div'));
    layer.className = 'cellLabels';
    layer.setAttribute('role', 'group');
    layer.setAttribute('aria-label', 'Highlight a cell');
    this.buttons = cells.map((name, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.cell = name;
      b.setAttribute('aria-label', name + ' ' + signed(i) + ' cell');
      b.title = name + ' ' + signed(i) + ' · Click to pin or clear the outline';
      const label = document.createElement('span');
      label.textContent = name;
      b.append(signed(i), label);
      b.onpointerenter = (event) => {
        if (event.pointerType !== 'touch' && !event.buttons) this.preview(i);
      };
      b.onfocus = () => {
        if (b.matches(':focus-visible')) this.preview(i);
      };
      b.onpointerleave = b.onblur = () => {
        if (this.hover === i) this.preview(null);
      };
      b.onclick = () => {
        this.pin = this.pin === i ? null : i;
        this.hover = null;
        redraw();
      };
      layer.append(b);
      return b;
    });
    root.append(layer);
  }
  get active() {
    return this.hover ?? this.pin;
  }
  preview(i) {
    if (this.hover === i) return;
    this.hover = i;
    this.redraw();
  }
  clear() {
    if (this.active === null) return false;
    this.pin = this.hover = null;
    this.redraw();
    return true;
  }
  position(canvas, groups, tray, colors, active, badge) {
    const w = canvas.clientWidth,
      h = canvas.clientHeight;
    const cx = w / 2,
      cy = h / 2;
    const left = canvas.offsetLeft,
      top = canvas.offsetTop;
    const centers = groups.map((group) => group.find((t) => puzzle.count[t.j] === 1)?.screen);
    const outer = cells.indexOf('Outer');
    // On short split game fields, two short columns leave the middle
    // clear for dragging. Reserve the outer cell's own column for +W.
    const shortField = this.layer.parentElement.hasAttribute('data-field') && h < 170 && w >= 245;
    this.layer.classList.toggle('shortField', shortField);
    const traySlot = tray && [
      tray.offsetLeft + tray.offsetWidth / 2 - left + (w < 320 && !shortField ? 5 : 0),
      tray.offsetTop - top - (shortField ? 11 : 7),
    ];
    if (tray) centers[outer] = null;
    // Use the projected footprint, including while orbiting or unfolding.
    let rx = 0,
      ry = 0;
    for (const group of groups)
      for (const item of group) {
        const [x, y] = item.screen;
        rx = Math.max(rx, Math.abs(x - cx));
        ry = Math.max(ry, Math.abs(y - cy));
      }
    const margin = Math.min(w, h) * 0.105;
    const compact = w < 490 || h < 260 || (w > h && cx - rx - margin < 97);
    const half = compact ? 23 : 46;
    // The mobile tray can be narrower than the full Outer label.
    if (tray) traySlot[0] = Math.min(traySlot[0], this.layer.clientWidth - left - half - 4);
    const dx = Math.min(cx + left - half - 6, Math.max(3 * half + 17, rx + margin + half + 5));
    const dy = Math.min(cy - 18, Math.max(58, ry + margin + 14));
    const slots = [];
    // Short views have room beside the puzzle. In portrait mode leave
    // those sides free for the model and move all labels above and below.
    const sideRoom = cx - rx - margin;
    const trayInColumn = tray && traySlot[0] - (cx + dx) < tray.offsetWidth / 2 + half + 6;
    const crowded = trayInColumn && traySlot[1] - (cy - dy) < 3 * 35;
    const rows = crowded || w < 1.34 * h || sideRoom < 2 * half;
    const columns = !rows && h < 465 && cy - ry - margin < 35;
    const inner = Math.min(dx * 0.5, dx - 2 * half - 8);
    for (const sign of [-1, 1]) {
      const besideTray = tray && sign === 1;
      if (shortField) {
        const count = besideTray ? 3 : 4;
        const x = sign === -1 ? 24 : (tray ? tray.offsetLeft - left : w) - 24;
        for (let i = 0; i < count; i++) slots.push([x, (i + 0.5) * h / count]);
      } else if (columns) {
        const count = besideTray ? 3 : 4;
        const end = besideTray && trayInColumn ? Math.min(cy + dy, traySlot[1] - 35) : cy + dy;
        for (let i = 0; i < count; i++)
          slots.push([cx + sign * dx, cy - dy + ((end - cy + dy) * i) / (count - 1)]);
      } else {
        const row = rows ? [-dx, -inner, inner, dx] : [-0.8 * dx, 0, 0.8 * dx];
        if (besideTray) row.pop();
        for (const x of row) {
          slots.push([cx + x, cy + sign * dy]);
        }
        if (!rows) slots.push([cx + sign * dx, cy]);
      }
    }
    const positions = placeLabels(centers, slots);
    if (tray) positions[outer] = traySlot;
    // A cell can be temporarily culled while folding or rotating in 4D.
    // Drop any hover, but restore a pin when the cell comes back into view.
    if (!positions[this.hover]) this.hover = null;
    this.layer.classList.toggle('compact', compact);
    this.buttons.forEach((b, i) => {
      const p = positions[i];
      b.hidden = !p;
      b.classList.toggle('highlight', active === i);
      b.setAttribute('aria-pressed', String(this.pin === i));
      if (!p) return;
      b.style.left = Math.round(p[0] + left) + 'px';
      b.style.top = Math.round(p[1] + top) + 'px';
      b.style.setProperty('--cell', colors[i]);
    });
    if (badge) {
      const obstacles = this.buttons.filter((button) => !button.hidden);
      if (tray) obstacles.push(tray);
      placeBadge(badge, this.layer, obstacles);
    }
  }
}
