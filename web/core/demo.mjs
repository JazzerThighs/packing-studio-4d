import { shape, checkCriteria, categories } from './criteria.mjs';
import { generate, randomSeed } from './generate.mjs';
import { matchRotation } from './moves.mjs';
import { planStages } from './solve.mjs';

// Try two intact anchors per preference. Reserve at least half the node
// budget for repacking without a preferred piece. User locks and the pin
// never participate in this search.
export function demoNeighbor({ base, interpretations, filter, budget = 48000, selected }, progress = () => {}) {
  const { ranges = {}, mode = 'physical', symmetry = 'any', shapeRule } = filter;
  const check = checkCriteria(ranges, shapeRule, mode);
  if (check.status !== 'not_proven_impossible') return { ...check, nodes: 0, attempts: 0 };
  const anchors = base
    .map((g, i) => ({ i, kind: shape(g, shapeRule, interpretations?.[i]), order: randomSeed() }))
    .filter(({ kind }) => kind && ranges[kind]?.[1] !== 0)
    .sort((a, b) => Number(b.i === selected) - Number(a.i === selected) || a.order - b.order);
  const exact = anchors.filter(({ i }) =>
    categories(base[i], shapeRule, interpretations?.[i]).every((k) => ranges[k]?.[1] !== 0),
  );
  const jobs = [
    ...exact.slice(0, 2).map(({ i, kind }) => ({ anchor: i, locked: [i], shapeLocks: { [i]: kind } })),
    ...anchors.slice(0, 2).map(({ i, kind }) => ({ anchor: i, shapeLocks: { [i]: kind } })),
    {},
  ];
  let nodes = 0,
    attempts = 0;
  for (const job of jobs) {
    const cap = job.anchor == null ? budget - nodes : Math.floor(budget / 8);
    if (cap <= 0) continue;
    const result = generate({ mode, symmetry, ranges, shapeRule, base, ...job, budget: cap }, (p) =>
      progress({ phase: 'search', nodes: nodes + p.nodes }),
    );
    nodes += result.nodes;
    attempts += result.attempts;
    if (!result.groups) continue;
    if (matchRotation(base, result.groups, false) >= 0) continue;
    progress({ phase: 'plan', nodes });
    const plan = planStages(base, result.groups, job.anchor);
    return { status: 'found', result, plan, nodes, attempts };
  }
  return {
    status: 'exhausted',
    nodes,
    attempts,
    reason:
      'No different same-family packing found in ' +
      nodes.toLocaleString() +
      ' nodes. Try Demo again or widen the filters.',
  };
}
