import { HINGED_FRAME_3D_STATE_VERSION, HINGED_FRAME_3D_VERSION } from '../../metadata/numericVersions.js';
export { HINGED_FRAME_3D_STATE_VERSION, HINGED_FRAME_3D_VERSION };
import {
  createCorotationalFrame3dKernel,
} from './corotationalFrame3d.js';
import { resolveDomainHingeAssignments } from '../properties/assignments.js';
import { createDistributedFiberFrame3dKernel } from './distributedFiberFrame3d.js';
import { buildZeroLengthPmmEntries } from './zeroLengthPmmEntries.js';
import { createMvlemWall3dKernel, isMvlemWallDescriptor } from './mvlemWall3d.js';




export function createHingedFrame3dKernel(descriptor, hingeAssignments = [], options = {}) {
  if (!Array.isArray(hingeAssignments) || hingeAssignments.length === 0) {
    const error = new TypeError(`Element ${descriptor?.id || '(missing)'} requires at least one resolved hinge assignment.`);
    error.code = 'HINGED_FRAME_ASSIGNMENT_REQUIRED';
    throw error;
  }
  return createCorotationalFrame3dKernel(descriptor, {
    ...options,
    hingeAssignments,
  });
}

export function buildHingedFrame3dEntries(domain, options = {}) {
  const resolution = options.assignmentResolution || resolveDomainHingeAssignments(domain, options);
  return [...domain.elements.map((descriptor) => {
    if (isMvlemWallDescriptor(descriptor) || mapValue(options.wallSections, descriptor.id)) {
      return buildMvlemWallEntry(descriptor, resolution.byElement[descriptor.id] || [], options);
    }
    const hingeAssignments = resolution.byElement[descriptor.id] || [];
    const distributed = descriptor.nonlinear?.formulation === 'distributed-plasticity';
    if (distributed && hingeAssignments.length) {
      const error = new Error(`Element ${descriptor.id} cannot combine concentrated hinges and distributed fiber plasticity.`);
      error.code = 'NONLINEAR_FORMULATION_CONFLICT';
      throw error;
    }
    const fiberSection = mapValue(options.fiberSections, descriptor.id);
    if (distributed && !fiberSection) {
      const error = new Error(`Element ${descriptor.id} requires a resolved distributed fiber section.`);
      error.code = 'DISTRIBUTED_FIBER_SECTION_REQUIRED';
      throw error;
    }
    const kernel = distributed
      ? createDistributedFiberFrame3dKernel(descriptor, fiberSection, options)
      : hingeAssignments.length
        ? createHingedFrame3dKernel(descriptor, hingeAssignments, options)
        : createCorotationalFrame3dKernel(descriptor, options);
    return Object.freeze({
      id: descriptor.id,
      dofs: Int32Array.from(descriptor.fullDofs),
      descriptor,
      hingeAssignments,
      fiberSection: distributed ? fiberSection : null,
      handlesMemberPrestress: true,
      handlesMechanicalMemberLoads: true,
      usesFiniteRotationCoordinates: true,
      requiredMatrixClass: distributed || hingeAssignments.some((item) => item.requiredMatrixClass === 'general') ? 'general' : 'spd',
      usesDistributedFiber: distributed,
      kernel,
    });
  }), ...buildZeroLengthPmmEntries(domain)];
}

function buildMvlemWallEntry(descriptor, hingeAssignments, options) {
  if (hingeAssignments.length || descriptor.nonlinear?.formulation === 'distributed-plasticity') {
    const error = new Error(`Element ${descriptor.id} cannot combine MVLEM with hinges or distributed fiber plasticity.`);
    error.code = 'NONLINEAR_FORMULATION_CONFLICT';
    throw error;
  }
  const kernel = createMvlemWall3dKernel(descriptor, mapValue(options.wallSections, descriptor.id) || null);
  return Object.freeze({
    id: descriptor.id,
    dofs: Int32Array.from(descriptor.fullDofs),
    descriptor,
    hingeAssignments: [],
    fiberSection: null,
    wallSection: kernel.section,
    handlesMemberPrestress: false,
    handlesMechanicalMemberLoads: false,
    usesFiniteRotationCoordinates: false,
    requiredMatrixClass: 'general',
    usesDistributedFiber: true,
    usesMvlem: true,
    kernel,
  });
}

function mapValue(source, key) {
  return source instanceof Map ? source.get(key) : source?.[key];
}
