import { deriveStories } from '../../core/storyModel.js';
import { nodesAtStoryLevel, STORY_TOLERANCE } from '../../core/storyLevels.js';
import { combineModalScalars } from '../../dynamics/modalCombination.js';
import { prepareStoryRecovery, storyNodeMap, StoryRecoveryIssue } from './rsaRecoveryInputs.js';
import { combinedSection, modalSectionCuts, sectionInputStatus, sectionReview } from './rsaSectionResultants.js';

export const RSA_STORY_RESPONSE_VERSION = 'p7-m9-rsa-story-response-v1';

const STORY_DIMENSIONS = Object.freeze({
  elevation: 'length',
  height: 'length',
  displacement: 'length',
  drift: 'length',
  driftRatio: 'dimensionless',
  floorForce: 'force',
  storyShear: 'force',
  torsion: 'moment',
  overturning: 'moment',
  scaleFactor: 'dimensionless',
});

export function buildRsaStoryResponse(model = {}, analysis = {}, options = {}) {
  const rsa = resolveRsa(analysis);
  const units = storyUnits(model, rsa);
  const analysisCaseId = options.analysisCaseId || rsa?.provenance?.analysisCaseId || null;
  const baseProvenance = {
    source: 'rsa-modal-nodal-response',
    analysisCaseId,
    analysisCaseKind: 'responseSpectrum',
    resultPath: rsa?.provenance?.resultPath || 'analysis.dynamics.rsa',
    staticCaseReferences: [],
  };
  let stories = [];
  try {
    const nodeById = storyNodeMap(model?.nodes);
    stories = deriveStories(model);
    if (!rsa) return unavailable('RSA_RESPONSE_UNAVAILABLE', stories, units, baseProvenance);
    if (!stories.length) return unavailable('STORY_LEVELS_UNAVAILABLE', stories, units, baseProvenance);
    const levels = [nodesAtStoryLevel(model, stories[0].baseZ).map((node) => node.id), ...stories.map((s) => s.nodeIds)];
    const ids = levels.flat();
    if (!levels.every((level) => level.length) || ids.length !== nodeById.size || new Set(ids).size !== ids.length
      || stories.some((s) => !Number.isFinite(s.height) || s.height <= 0)) {
      throw new StoryRecoveryIssue('RSA_STORY_LEVELS_AMBIGUOUS');
    }
    const input = prepareStoryRecovery(model, analysis, rsa, options, nodeById);
    return recoverStories(model, rsa, stories, nodeById, units, baseProvenance, input);
  } catch (error) {
    if (!(error instanceof StoryRecoveryIssue)) throw error;
    const result = unavailable(error.message, stories, units, baseProvenance, error.direction ? [error.direction] : []);
    if (error.detail != null) result.warnings.push([error.direction, error.detail].filter(Boolean).join(' '));
    return result;
  }
}

function recoverStories(model, rsa, stories, nodeById, units, baseProvenance, input) {
  const { analysisCaseId } = baseProvenance;
  const { method, dampingRatio, directions, blockers } = input;
  const directionRows = [];
  const sectionIssue = sectionInputStatus(directions, units, model, rsa);
  if (sectionIssue) blockers.push(sectionIssue);

  for (const { direction, responses, responseMaps, scaleFactor } of directions) {
    const floorEffects = responseMaps.map((responseMap) => stories.map((story) => (
      modalFloorEffect(story, nodeById, responseMap)
    )));
    if (floorEffects.some((mode) => mode.some((effect) => effect.directMoment))) {
      blockers.push('RSA_STORY_DIRECT_INERTIA_MOMENT_EXCLUDED');
    }
    const cuts = sectionIssue ? null : responseMaps.map((map, i) => (
      modalSectionCuts(stories, nodeById, map, floorEffects[i])
    ));

    for (let storyIndex = 0; storyIndex < stories.length; storyIndex += 1) {
      const story = stories[storyIndex];
      const sectionResultants = cuts ? combinedSection(cuts, storyIndex, (valueOf) => (
        combineQuantity(responses, valueOf, method, dampingRatio)
      ), scaleFactor) : null;
      if (floorEffects.some((effects) => verticalForceEccentricity(effects, storyIndex))) {
        blockers.push('RSA_STORY_VERTICAL_FORCE_MOMENT_EXCLUDED');
      }
      const beforeDrift = combinedStoryDrift({
        story,
        model,
        nodeById,
        responseMaps,
        method,
        dampingRatio,
      });
      const beforeFloorForce = combineVectorQuantity(
        responses,
        (responseIndex, component) => floorEffects[responseIndex][storyIndex].force[component],
        method,
        dampingRatio,
      );
      const beforeCumulativeShear = combineVectorQuantity(
        responses,
        (responseIndex, component) => floorEffects[responseIndex]
          .slice(storyIndex)
          .reduce((sum, item) => sum + item.force[component], 0),
        method,
        dampingRatio,
      );
      const beforeFloorTorsionMz = combineQuantity(
        responses,
        (responseIndex) => floorEffects[responseIndex][storyIndex].torsionMz,
        method,
        dampingRatio,
      );
      const beforeStoryTorsionMz = combineQuantity(
        responses,
        (responseIndex) => modalStoryTorsion(floorEffects[responseIndex], storyIndex),
        method,
        dampingRatio,
      );
      const beforeOverturningX = combineQuantity(
        responses,
        (responseIndex) => modalOverturning(stories, floorEffects[responseIndex], storyIndex)[0],
        method,
        dampingRatio,
      );
      const beforeOverturningY = combineQuantity(
        responses,
        (responseIndex) => modalOverturning(stories, floorEffects[responseIndex], storyIndex)[1],
        method,
        dampingRatio,
      );
      const drift = scaleDrift(beforeDrift, scaleFactor);
      const floorForce = beforeFloorForce.map((value) => value * scaleFactor);
      const cumulativeShear = beforeCumulativeShear.map((value) => value * scaleFactor);
      const floorTorsionMz = beforeFloorTorsionMz * scaleFactor;
      const storyTorsionMz = beforeStoryTorsionMz * scaleFactor;
      const overturningX = beforeOverturningX * scaleFactor;
      const overturningY = beforeOverturningY * scaleFactor;
      const responseId = `${analysisCaseId || 'RSA'}:${direction.toUpperCase()}`;
      const beforeValue = {
        driftX: beforeDrift.driftX,
        driftY: beforeDrift.driftY,
        driftZ: beforeDrift.driftZ,
        drift: beforeDrift.drift,
        driftRatio: beforeDrift.drift / story.height,
        forceX: beforeFloorForce[0],
        forceY: beforeFloorForce[1],
        forceZ: beforeFloorForce[2],
        cumulativeShearX: beforeCumulativeShear[0],
        cumulativeShearY: beforeCumulativeShear[1],
        cumulativeShearZ: beforeCumulativeShear[2],
        floorTorsionMz: beforeFloorTorsionMz,
        storyTorsionMz: beforeStoryTorsionMz,
        overturningX: beforeOverturningX,
        overturningY: beforeOverturningY,
      };
      const driftRatio = drift.drift / story.height;
      const magnitudes = [driftRatio, Math.hypot(...beforeCumulativeShear.slice(0, 2)),
        Math.hypot(...cumulativeShear.slice(0, 2)), Math.hypot(beforeOverturningX, beforeOverturningY),
        Math.hypot(overturningX, overturningY)];
      if (!magnitudes.every(Number.isFinite)
        || !Object.values(beforeValue).every((value) => Number.isFinite(value * scaleFactor))
        || !Object.values(sectionResultants?.beforeValue || {}).every((value) => Number.isFinite(value * scaleFactor))) {
        throw new StoryRecoveryIssue('RSA_STORY_NONFINITE_RESPONSE', direction, story.id);
      }
      const scaled = scaleFactor !== 1;
      const provenance = {
        ...baseProvenance,
        direction,
        responseMethod: method,
        modalCombination: method,
        dampingRatio,
        modeIds: responses.map((response) => response.mode),
        scaling: {
          applied: scaled,
          factor: scaleFactor,
          scaled,
          scaleFactor,
          beforeValue,
          values: Object.fromEntries(Object.entries(beforeValue).map(([key, value]) => [key, {
            scaled,
            scaleFactor,
            beforeValue: value,
          }])),
          source: 'rsa-base-shear-scale-trace',
        },
        torsionReference: 'story-level geometric center',
        overturningReference: 'story-base elevation using lateral nodal inertia forces',
        staticCaseReferences: [],
      };
      directionRows.push({
        responseId,
        comboId: responseId,
        analysisCaseId,
        direction,
        responseMethod: method,
        story: story.index,
        storyId: story.id,
        storyName: story.name,
        lowerZ: story.baseZ,
        upperZ: story.topZ,
        z: story.topZ,
        height: story.height,
        scaleFactor,
        driftX: drift.driftX,
        driftY: drift.driftY,
        driftZ: drift.driftZ,
        drift: drift.drift,
        driftRatio,
        lowerNode: drift.lowerNode,
        upperNode: drift.upperNode,
        forceX: floorForce[0],
        forceY: floorForce[1],
        forceZ: floorForce[2],
        torsionCenter: floorEffects[0][storyIndex].center,
        floorTorsionMz,
        cumulativeShearX: cumulativeShear[0],
        cumulativeShearY: cumulativeShear[1],
        cumulativeShearZ: cumulativeShear[2],
        storyTorsionMz,
        torsionMz: storyTorsionMz,
        overturningX,
        overturningY,
        sectionResultants,
        dimensions: STORY_DIMENSIONS,
        units,
        provenance,
      });
    }
  }

  return {
    version: RSA_STORY_RESPONSE_VERSION,
    status: 'available',
    designBlocked: blockers.length > 0,
    reason: blockers[0] || null,
    source: 'rsa-modal-nodal-response',
    responseMethod: method,
    dimensions: STORY_DIMENSIONS,
    sectionResultants: sectionReview(units, sectionIssue),
    units,
    rows: directionRows,
    warnings: [...new Set(blockers)],
    blockedDirections: [],
    provenance: {
      ...baseProvenance,
      responseMethod: method,
      baseShearScaling: rsa?.baseShearScaling?.application || null,
      staticCaseReferences: [],
    },
    summary: {
      storyCount: stories.length,
      directionCount: new Set(directionRows.map((row) => row.direction)).size,
      rowCount: directionRows.length,
      staticReferenceCount: 0,
      status: 'available',
    },
  };
}

function combinedStoryDrift({
  story,
  model,
  nodeById,
  responseMaps,
  method,
  dampingRatio,
}) {
  const pairs = verticalPairs(model, story, nodeById);
  const responses = responseMaps.map((item) => item.response);
  const candidates = pairs.map((pair) => {
    const values = [0, 1, 2].map((component) => combineQuantity(
      responses,
      (responseIndex) => {
        const displacements = responseMaps[responseIndex].displacement;
        return displacements.get(pair.upper.id).translation[component]
          - displacements.get(pair.lower.id).translation[component];
      },
      method,
      dampingRatio,
    ));
    return {
      lowerNode: pair.lower.id,
      upperNode: pair.upper.id,
      driftX: values[0],
      driftY: values[1],
      driftZ: values[2],
      drift: Math.hypot(values[0], values[1]),
    };
  });
  if (candidates.length) {
    return candidates.reduce((best, row) => (row.drift > best.drift ? row : best), candidates[0]);
  }

  const upperIds = story.nodeIds;
  const lowerIds = nodesAtStoryLevel(model, story.baseZ).map((node) => node.id);
  const values = [0, 1, 2].map((component) => combineQuantity(
    responses,
    (responseIndex) => averageComponent(responseMaps[responseIndex].displacement, upperIds, component)
      - averageComponent(responseMaps[responseIndex].displacement, lowerIds, component),
    method,
    dampingRatio,
  ));
  return {
    lowerNode: null,
    upperNode: null,
    driftX: values[0],
    driftY: values[1],
    driftZ: values[2],
    drift: Math.hypot(values[0], values[1]),
  };
}

function modalFloorEffect(story, nodeById, responseMap) {
  const nodes = story.nodeIds.map((id) => nodeById.get(id));
  const center = geometricCenter(nodes);
  const force = [0, 0, 0];
  let torsionMz = 0;
  let directMoment = false;
  let verticalX = 0;
  let verticalY = 0;
  for (const node of nodes) {
    const { translation: value, rotation } = responseMap.force.get(node.id);
    if (rotation?.some((v) => v !== 0)) directMoment = true;
    force[0] += value[0];
    force[1] += value[1];
    force[2] += value[2];
    torsionMz += ((node.x ?? 0) - center.x) * value[1] - ((node.y ?? 0) - center.y) * value[0];
    verticalX += ((node.y ?? 0) - center.y) * value[2];
    verticalY -= ((node.x ?? 0) - center.x) * value[2];
  }
  return { force, torsionMz, center, directMoment, verticalX, verticalY };
}

function verticalForceEccentricity(effects, index) {
  const reference = effects[index].center;
  for (let i = index; i < effects.length; i += 1) {
    const { center, force, verticalX, verticalY } = effects[i];
    if (verticalX + (center.y - reference.y) * force[2] !== 0
      || verticalY - (center.x - reference.x) * force[2] !== 0) return true;
  }
  return false;
}

function modalOverturning(stories, effects, storyIndex) {
  const baseZ = stories[storyIndex].baseZ;
  let x = 0;
  let y = 0;
  for (let index = storyIndex; index < stories.length; index += 1) {
    const lever = stories[index].topZ - baseZ;
    x -= effects[index].force[1] * lever;
    y += effects[index].force[0] * lever;
  }
  return [x, y];
}

function modalStoryTorsion(effects, storyIndex) {
  const reference = effects[storyIndex].center;
  return effects.slice(storyIndex).reduce((sum, item) => (
    sum
    + item.torsionMz
    + (item.center.x - reference.x) * item.force[1]
    - (item.center.y - reference.y) * item.force[0]
  ), 0);
}

function combineVectorQuantity(responses, valueOf, method, dampingRatio) {
  return [0, 1, 2].map((component) => combineQuantity(
    responses,
    (responseIndex) => valueOf(responseIndex, component),
    method,
    dampingRatio,
  ));
}

function combineQuantity(responses, valueOf, method, dampingRatio) {
  const rows = responses.map(({ mode, period }, i) => ({ modeId: mode, period, value: valueOf(i) }));
  const combined = combineModalScalars(rows, { method, dampingRatio });
  if (combined.modeCount !== responses.length || !Number.isFinite(combined.value)) {
    throw new StoryRecoveryIssue('RSA_STORY_NONFINITE_RESPONSE');
  }
  return combined.value;
}

function verticalPairs(model, story, nodeById) {
  const lower = nodesAtStoryLevel(model, story.baseZ);
  return story.nodeIds
    .map((id) => nodeById.get(id))
    .map((upper) => ({
      upper,
      lower: lower.find((node) => samePlanLocation(node, upper)),
    }))
    .filter((pair) => pair.lower);
}

function samePlanLocation(a, b) {
  return Math.abs((a.x ?? 0) - (b.x ?? 0)) <= STORY_TOLERANCE
    && Math.abs((a.y ?? 0) - (b.y ?? 0)) <= STORY_TOLERANCE;
}

function geometricCenter(nodes) {
  return {
    x: nodes.reduce((sum, node) => sum + (node.x ?? 0), 0) / nodes.length,
    y: nodes.reduce((sum, node) => sum + (node.y ?? 0), 0) / nodes.length,
  };
}

function averageComponent(map, ids, component) {
  return ids.reduce((sum, id) => sum + map.get(id).translation[component], 0) / ids.length;
}

function scaleDrift(drift, factor) {
  return {
    ...drift,
    driftX: drift.driftX * factor,
    driftY: drift.driftY * factor,
    driftZ: drift.driftZ * factor,
    drift: drift.drift * factor,
  };
}

function resolveRsa(analysis) {
  if (analysis?.dynamics?.rsa) return analysis.dynamics.rsa;
  if (analysis?.rsa?.modal && analysis?.rsa?.combined) return analysis.rsa;
  if (analysis?.modal && analysis?.combined && analysis?.method) return analysis;
  return null;
}

function storyUnits(model, rsa) {
  const length = rsa?.units?.length || rsa?.units?.displacement || model?.units?.length || 'm';
  const force = rsa?.units?.force || rsa?.units?.baseShear || model?.units?.force || 'kN';
  return {
    elevation: length,
    height: length,
    displacement: length,
    drift: length,
    driftRatio: '1',
    floorForce: force,
    storyShear: force,
    torsion: model?.units?.moment || `${force}.${length}`,
    overturning: model?.units?.moment || `${force}.${length}`,
    scaleFactor: '1',
  };
}

function unavailable(reason, stories, units, provenance, blockedDirections = []) {
  return {
    version: RSA_STORY_RESPONSE_VERSION,
    status: 'unsupported',
    designBlocked: true,
    reason,
    source: 'rsa-modal-nodal-response',
    responseMethod: null,
    dimensions: STORY_DIMENSIONS,
    sectionResultants: sectionReview(units, reason),
    units,
    rows: [],
    warnings: [reason],
    blockedDirections,
    provenance: { ...provenance, staticCaseReferences: [] },
    summary: {
      storyCount: stories.length,
      directionCount: 0,
      rowCount: 0,
      staticReferenceCount: 0,
      status: 'unsupported',
    },
  };
}
