import {
  appearance, bulkGrid, common, modelFields, outlines, merging, projection, offset, readFields, readSolids, values,
} from './startup-defaults.mjs';
import { solids, solidDefaults } from '../view/solids.mjs';

export const painterNames = {
  completed: 'Completed pieces', incomplete: 'Incomplete pieces', empty: 'Empty hypercubies',
};
export const painterKeys = Object.keys(painterNames);
const shared = [...common, ...appearance].filter(([, key]) =>
  ['keyboard', 'unrestrictedTurns', 'faceTurns', 'snapAngle', 'halfSnapAngle', 'animate', 'turnMs', 'hoverOutline', 'hoverRings',
    'sensitivity', 'quality', 'gap', 'yaw', 'pitch', 'zoom', 'markers', 'links'].includes(key));
const globalRows = (rows) => rows.map(([id, key, label, value, limits]) =>
  [offset.painter + id, key, key === 'animate' ? 'Animate turns' : label, key === 'markers' ? false : value, limits]);
export const painterView = globalRows(shared);
export const painterBulkGrid = globalRows(bulkGrid);
export const painterProjection = globalRows(projection);
export const painterCommon = [...painterView, ...painterBulkGrid, ...painterProjection];

const solidNames = Object.fromEntries(Object.entries(solids).map(([id, s]) => [id, s.name]));
const opacity = [11, 'intact', 'Opacity', 100, [0, 100, 1, '%']];
const outlineSettings = outlines.filter(([id]) => id !== 41 && id !== 45)
  .map(([id, k, label, ...args]) =>
    [id, k, id === 40 ? 'Show outlines' : id === 44 ? 'Outline opacity' : label, ...args]);

// Each class supplies its own material. Geometry, sticker placement and
// camera controls are common so the three classes remain on one lattice.
export function painterSections(key) {
  if (key === 'general') return [
    ['Painter view', painterView],
    ['Physical bulk gridlines', painterBulkGrid],
    ['4D projection', painterProjection],
  ];
  const empty = key === 'empty', complete = key === 'completed';
  const colors = empty ? [[25, 'color', 'Empty color', '#ffffff', 'color']] : [
    [2, 'colorBy', 'Color by', 'piece', {
      piece: 'Painted ID', ...(complete ? { shape: '4D shape' } : {}), uniform: 'Uniform',
    }],
    [25, 'color', 'Uniform color', '#ffffff', 'color'],
  ];
  const fields = modelFields.filter(([id]) =>
    ![24, 25, 26].includes(id) && (complete || ![21, 22].includes(id)) && (!empty || ![7, 28].includes(id)));
  if (empty) fields.splice(1, 0, [24, 'emptySolid', 'Solid', 'sphere', solidNames]);
  return [
    ['Appearance', [opacity, ...colors]],
    ['Models', fields],
    ['Outlines', outlineSettings],
    ['Merging overlapping outlines', merging.filter(([id]) => complete || id !== 47)],
  ];
}

export function painterDefaults(saved, legacyModel) {
  const settings = values(painterCommon);
  readFields(settings, saved, painterCommon);
  for (const key of painterKeys) {
    const rows = painterSections(key).flatMap(([, fields]) => fields);
    const profile = values(rows);
    if (key === 'empty') {
      // White faces can meet at full brightness. Keep each target legible.
      profile.outlineWhole = true;
      profile.outlineOpacityWhole = 24;
    } else {
      profile.preserveShape = true;
      profile.solids = [...solidDefaults];
      readSolids(profile, saved?.[key]?.solids);
    }
    readFields(profile, { modelShape: legacyModel, ...saved?.[key] }, rows);
    if (!profile.wireMergeSet) profile.wireMergeAcross = false;
    settings[key] = profile;
  }
  return settings;
}
