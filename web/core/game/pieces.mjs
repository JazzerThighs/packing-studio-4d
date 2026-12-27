// Preserve the combined tickets and the existing bag/setting IDs. The
// four separate planar tickets (3–6) have been retired in the 4D game.
export const queueIds = Object.freeze({
  O: 1, T: 2, 'J/L': 10, 'S/Z': 11, B: 7, D: 8, F: 9, I: 12,
});
export const defaultPool = Object.freeze(Object.values(queueIds).filter((id) => id !== queueIds.I));
const codes = Object.fromEntries(Object.entries(queueIds).map(([name, id]) => [id, name]));
export const isScrew = (id) => id === queueIds.D || id === queueIds.F;

// Either-hand play changes which footprints count, never the frequency
// of a draw or its origin. A completed screw always records the hand built.
export function ticketCode(id, eitherScrew = false) {
  return eitherScrew && isScrew(id) ? 'D/F' : codes[id];
}
export const activeCode = (ticket, i) => ticket === 'D/F' ? (i % 2 ? 'F' : 'D') : ticket;
export const pieceKind = (code) => ({ 'J/L': 'L', 'S/Z': 'S', F: 'D' })[code] ?? code;
export const motif = (code) => code === 'F' ? code : pieceKind(code);
