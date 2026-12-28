import { placementHint } from './core/game/hints.mjs';
import { gameTurns } from './core/game/turns.mjs';

// Yield between batches so a newer position can supersede this one.
// The worker never receives history and cannot advance the live stream.
let current;
self.onmessage = ({ data }) => {
  current = data.job;
  if (!data.state) return;
  const { state, job, revision, previous } = data;
  let index = 0;
  const hints = [];
  function batch() {
    if (job !== current) return;
    const stop = performance.now() + 12;
    do {
      const hint = placementHint(state, index++, previous);
      if (hint) hints.push(hint);
    } while (index < gameTurns.length && performance.now() < stop);
    if (index < gameTurns.length) setTimeout(batch, 0);
    else {
      // Cycle through turns that separate a tie before new choices.
      hints.sort((a, b) => a.choices - b.choices || a.id - b.id);
      self.postMessage({ job, revision, hints });
    }
  }
  batch();
};
