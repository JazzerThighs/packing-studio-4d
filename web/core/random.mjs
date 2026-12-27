export function randomSeed() {
  return globalThis.crypto.getRandomValues(new Uint32Array(1))[0];
}

// The packing generator's seeded stream. Keep only the integer between
// commands, so restoring Hold or cancelling a draft cannot advance a bag.
export function random(seed) {
  let x = seed >>> 0;
  const draw = (n) => {
    x = (x + 0x6d2b79f5) | 0;
    let t = Math.imul(x ^ (x >>> 15), 1 | x);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * n);
  };
  draw.snapshot = () => x >>> 0;
  return draw;
}
