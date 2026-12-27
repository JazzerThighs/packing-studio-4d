// OKLCH is the polar form of OKLab. All distance measurements below use
// the actual, quantized sRGB swatches, converted back to rectangular OKLab.
export const studioWheel = { hue: 158, lightness: 74, chroma: 115 };
const linear = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const gamma = (v) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);

export function lab(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => linear(parseInt(hex.slice(i, i + 2), 16) / 255));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}
function rgb(L, a, b) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}
const inGamut = (channels) => channels.every((v) => v >= -1e-7 && v <= 1.0000001);
const encode = (channels) =>
  '#' +
  channels
    .map((x) =>
      Math.max(0, Math.min(255, Math.round(gamma(x) * 255)))
        .toString(16)
        .padStart(2, '0'),
    )
    .join('');
export function swatch(L, C, h) {
  const angle = (h * Math.PI) / 180,
    a = Math.cos(angle),
    b = Math.sin(angle);
  const color = (c) => rgb(L, c * a, c * b);
  if (inGamut(color(C))) return encode(color(C));
  // Preserve lightness and hue at the sRGB boundary.
  let lower = 0,
    upper = C;
  for (let i = 0; i < 14; i++) {
    const mid = (lower + upper) / 2;
    if (inGamut(color(mid))) lower = mid;
    else upper = mid;
  }
  return encode(color(lower));
}
export function wheel({ hue, lightness, chroma } = studioWheel, count = 20) {
  return Array.from({ length: count }, (_, i) => swatch(lightness / 100, chroma / 1000, hue + (360 / count) * i));
}
const distance = (p, q) => (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2;
export function closest(colors) {
  const pts = colors.map(lab);
  let minimum = Infinity,
    pair;
  for (let i = 0; i < pts.length; i++)
    for (let j = 0; j < i; j++) {
      const d = distance(pts[j], pts[i]);
      if (d < minimum) {
        minimum = d;
        pair = [j, i];
      }
    }
  return { distance: Math.sqrt(minimum), pair };
}
export function darkText(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => linear(parseInt(hex.slice(i, i + 2), 16) / 255));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.18;
}

// Several farthest-point starts followed by single-swatch exchanges. Each
// replacement maximizes distance to its closest neighbor. Locks never move.
export function maximize(colors, locks = [], { lightness, chroma, hue, spread = 24 } = studioWheel) {
  const gamut = new Set(),
    L = lightness / 100,
    range = spread / 100;
  const low = Math.max(0.23, L - range),
    high = Math.min(0.96, L + range);
  for (let l = 0; l <= 8; l++)
    for (let h = 0; h < 360; h += 7.5)
      for (const factor of [0.4, 0.85, 1.4, 2.25]) {
        gamut.add(swatch(low + ((high - low) * l) / 8, (chroma * factor) / 1000, hue + h + l * 3));
      }
  const hex = [...gamut],
    pts = hex.map(lab);
  const original = colors.map(lab),
    free = colors.flatMap((_, i) => (locks[i] ? [] : [i]));
  if (!free.length) return colors.slice();
  function farthest(others) {
    let best = -1,
      pick = 0;
    for (let k = 0; k < pts.length; k++) {
      let min = Infinity;
      for (let j = 0; j < others.length; j++) {
        min = Math.min(min, distance(pts[k], others[j]));
        if (min <= best) break;
      }
      if (min > best) {
        pick = k;
        best = min;
      }
    }
    return { pick, best };
  }
  // Ignore fixed-to-fixed pairs when ranking alternatives. They can otherwise
  // hide improvements when the user deliberately locks near-identical colors.
  function score(list) {
    const values = [];
    for (let i = 0; i < list.length; i++)
      for (let j = 0; j < i; j++) if (!locks[i] || !locks[j]) values.push(distance(list[i], list[j]));
    return values.sort((a, b) => a - b);
  }
  // Keep a better starting palette when it already fits the requested bounds.
  const fits = free.every((i) => {
    const [l, a, b] = original[i];
    return l >= low - 0.002 && l <= high + 0.002 && Math.hypot(a, b) <= (chroma * 2.25) / 1000 + 0.002;
  });
  let winner = fits ? colors.slice() : null,
    quality = fits ? score(original) : null;
  for (let round = 0; round < 7; round++) {
    const next = colors.slice(),
      chosen = original.slice();
    const placed = chosen.filter((_, i) => locks[i]);
    const order = free.slice(round % free.length).concat(free.slice(0, round % free.length));
    function set(i, k) {
      chosen[i] = pts[k];
      next[i] = hex[k];
    }
    for (const i of order) {
      const seed = i === order[0] && (round > 0 || placed.length === 0);
      const k = seed ? Math.floor((round * pts.length) / 7) : farthest(placed).pick;
      set(i, k);
      placed.push(pts[k]);
    }
    for (let pass = 0; pass < 4; pass++) {
      let improved = false;
      for (const i of order) {
        const others = chosen.filter((_, j) => i !== j),
          { pick, best } = farthest(others);
        if (others.some((q) => distance(chosen[i], q) < best - 1e-10)) {
          set(i, pick);
          improved = true;
        }
      }
      if (!improved) break;
      order.reverse();
    }
    const rank = score(chosen),
      idx = quality ? rank.findIndex((v, i) => v !== quality[i]) : -1;
    if (!winner || (idx >= 0 && rank[idx] > quality[idx])) {
      winner = next;
      quality = rank;
    }
  }
  // Refine the shortlist between grid samples. Evaluate rounded display
  // colors, so even a small apparent gain cannot vanish when saved as hex.
  const current = winner.map(lab);
  for (const step of [0.032, 0.016, 0.008, 0.004, 0.002]) {
    for (const i of free) {
      const [l, a, b] = current[i];
      const separation = (p) => {
        let min = Infinity;
        for (let j = 0; j < current.length; j++) if (i !== j) min = Math.min(min, distance(p, current[j]));
        return min;
      };
      let best = separation(current[i]);
      for (const dl of [-step, 0, step])
        for (const da of [-step, 0, step])
          for (const db of [-step, 0, step]) {
            if (!dl && !da && !db) continue;
            const c = Math.min((chroma * 2.25) / 1000, Math.hypot(a + da, b + db));
            const color = swatch(
              Math.max(low, Math.min(high, l + dl)),
              c,
              (Math.atan2(b + db, a + da) * 180) / Math.PI,
            );
            const p = lab(color),
              d = separation(p);
            if (d > best) {
              current[i] = p;
              winner[i] = color;
              best = d;
            }
          }
    }
  }
  return winner;
}
