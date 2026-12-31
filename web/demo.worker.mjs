import { demoNeighbor } from './core/demo.mjs';
import { generatedState } from './core/workspace.mjs';
import { shape } from './core/criteria.mjs';
import { demoPlayback } from './core/physical-demo.mjs';

self.onmessage = ({ data }) => {
  const { id, source, filter, budget, selected, mode } = data;
  const send = (payload) => self.postMessage({ id, ...payload });
  try {
    const result = demoNeighbor(
      { base: source.groups, interpretations: source.interpretations, filter, budget, selected },
      (progress) => send({ progress }),
    );
    if (result.status !== 'found') return send(result);
    const target = generatedState(result.result, filter.mode);
    if (mode === 'canonical') send({ progress: { phase: 'route' } });
    const { stages, ...finish } = demoPlayback(source, result.plan, target, mode);
    // Only display metadata and verified turns leave this worker.
    send({
      status: 'found',
      name: target.name,
      ...finish,
      stages: stages.map((stage) => ({
        ...stage,
        kind: shape(target.groups[stage.owner], filter.shapeRule, target.interpretations?.[stage.owner]),
      })),
    });
  } catch (error) {
    send({ status: 'error', reason: error.message });
  }
};
