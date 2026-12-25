// Stack It Up's Gameboy reliefs. Tile coordinates are measured outwards
// from the face, so screw handedness is consistent on all six sides.
const cache = new Map();
const BASE_HEIGHT = 0.455,
  RELIEF_HEIGHT = 0.032;
export const motifNames = {
  I: 'I',
  S: 'S',
  Z: 'Z',
  J: 'J',
  L: 'L',
  B: 'Branch',
  O: 'O',
  T: 'T',
  F: 'Left screw',
  D: 'Right screw',
  loose: 'Loose',
};
export function motifs(kinds) {
  const pairs = { S: ['S', 'Z'], L: ['J', 'L'], D: ['F', 'D'] },
    counts = { S: 0, L: 0, D: 0 };
  return kinds.map((k) => (pairs[k] ? pairs[k][counts[k]++ % 2] : k || 'loose'));
}
export function gameboyPattern(letter = 'O') {
  const size = 8,
    heights = [];
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      // All perimeters meet on the same base cube; only the motif rises above it.
      const edge = Math.min(x, y, 7 - x, 7 - y);
      let h = 0;
      if (edge > 0) {
        // Raised pixel X: loose cubies have no square-ring or tetracube motif.
        if (letter === 'loose') h = x === y || x + y === 7 ? RELIEF_HEIGHT : 0;
        else if (letter === 'I') h = x === 3 || x === 4 ? RELIEF_HEIGHT : 0;
        else if (letter === 'L') h = RELIEF_HEIGHT;
        else if (letter === 'Z') h = x >= 3 && x <= 4 && y >= 3 && y <= 4 ? 0 : RELIEF_HEIGHT;
        else if (letter === 'O') h = edge === 1 ? RELIEF_HEIGHT : 0;
        else if (letter === 'B') h = x === 3 || x === 4 || y === 3 || y === 4 ? RELIEF_HEIGHT : 0.008;
        else if (letter === 'D' || letter === 'F') {
          const u = letter === 'F' ? 7 - x : x;
          // From the center: up, right, down, left = clockwise (D).
          const spiral =
            (y === 2 && u >= 2 && u <= 5) ||
            (u === 5 && y >= 2 && y <= 5) ||
            (y === 5 && u >= 3 && u <= 5) ||
            (u === 3 && y === 4);
          h = letter === 'F' ? (spiral ? RELIEF_HEIGHT : 0) : spiral ? 0.006 : RELIEF_HEIGHT;
        } else h = edge === 1 ? RELIEF_HEIGHT : edge === 2 ? 0 : RELIEF_HEIGHT;
      }
      heights.push(h);
    }
  return heights;
}

// Collapse equal adjacent pixels into rectangles and emit walls only on
// height changes. The perimeter plate is drawn once by the block renderer.
export function relief(letter) {
  if (cache.has(letter)) return cache.get(letter);
  const heights = gameboyPattern(letter),
    verts = [],
    faces = [],
    ids = new Map();
  function vertex(x, y, h) {
    const key = x + ',' + y + ',' + h;
    if (!ids.has(key)) ids.set(key, verts.push([(x - 4) / 4, (y - 4) / 4, 1 + h / BASE_HEIGHT]) - 1);
    return ids.get(key);
  }
  function rect(x, y, w, h, z, tone) {
    faces.push({
      z,
      tone,
      ids: [vertex(x, y, z), vertex(x + w, y, z), vertex(x + w, y + h, z), vertex(x, y + h, z)],
    });
  }
  const pixels = heights.map((h, i) => {
    const x = i % 8,
      y = i >> 3,
      edge = Math.min(x, y, 7 - x, 7 - y);
    const white =
      (letter === 'J' && edge === 3) || (letter === 'T' && edge === 2) || (letter === 'B' && h === 0.008);
    return { h, tone: white ? 2 : h > 0.02 ? 1 : 0.12 };
  });
  const used = new Set();
  for (let i = 0; i < 64; i++) {
    const { h, tone } = pixels[i],
      x = i % 8,
      y = i >> 3;
    if ((!h && tone === 0.12) || used.has(i)) continue;
    const equal = (j) => !used.has(j) && pixels[j]?.h === h && pixels[j]?.tone === tone;
    let w = 1,
      b = 1;
    while (x + w < 8 && equal(i + w)) w++;
    while (y + b < 8 && Array.from({ length: w }, (_, a) => i + a + b * 8).every(equal)) b++;
    for (let v = 0; v < b; v++) for (let u = 0; u < w; u++) used.add(i + u + v * 8);
    rect(x, y, w, b, h, tone);
  }
  for (const [dx, dy] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ]) {
    for (let line = 1; line <= 6; line++) {
      for (let k = 1; k <= 6; ) {
        const x = dx ? line : k,
          y = dx ? k : line,
          i = x + y * 8;
        const top = heights[i],
          bottom = heights[i + dx + 8 * dy];
        if (top <= bottom) {
          k++;
          continue;
        }
        let span = 1;
        for (; k + span <= 6; span++) {
          const j = i + span * (dx ? 8 : 1);
          if (heights[j] !== top || heights[j + dx + 8 * dy] !== bottom) break;
        }
        const u = x + Number(dx > 0),
          v = y + Number(dy > 0),
          a = u + (dy ? span : 0),
          b = v + (dx ? span : 0);
        const ids = [vertex(u, v, bottom), vertex(a, b, bottom), vertex(a, b, top), vertex(u, v, top)];
        if (dx < 0 || dy > 0) ids.reverse();
        faces.push({ ids, z: top - 0.00001, tone: 0.75 });
        k += span;
      }
    }
  }
  faces.sort((a, b) => a.z - b.z);
  const result = { verts, faces };
  cache.set(letter, result);
  return result;
}
