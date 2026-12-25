import { demoNeighbor } from './core/demo.mjs';
import { generatedState } from './core/workspace.mjs';
import { shape } from './core/criteria.mjs';
import { physicalStages } from './core/physical-demo.mjs';
import { alignedFrame } from './core/moves.mjs';

self.onmessage = ({ data }) => {
  const { id, source, filter, budget, selected, physicalView } = data;
  const send = (payload) => self.postMessage({ id, ...payload });
  try {
    const result = demoNeighbor(
      { base: source.groups, interpretations: source.interpretations, filter, budget, selected },
      (progress) => send({ progress }),
    );
    if (result.status !== 'found') return send(result);
    const { stages, rotation } = result.plan;
    const target = generatedState(result.result, filter.mode);
    const finish = { board: target.board, rotation: alignedFrame(rotation, target.rotation) };
    // The search has already chosen its packing. Only the displayed view
    // determines which controls will execute the same solution.
    if (physicalView) send({ progress: { phase: 'route' } });
    const playback = physicalView ? physicalStages(source, stages, finish) : stages;
    // Only display metadata and verified turns leave this worker.
    send({
      status: 'found',
      name: target.name,
      ...finish,
      stages: playback.map((stage) => ({
        ...stage,
        kind: shape(target.groups[stage.owner], filter.shapeRule, target.interpretations?.[stage.owner]),
      })),
    });
  } catch (error) {
    send({ status: 'error', reason: error.message });
  }
};
