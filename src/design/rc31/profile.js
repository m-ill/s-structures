// Explicit synthetic frame with the Phase 21 geometry and loads. It is not an
// as-built building. See tools/p21/browser-pilot-input.mjs for the frozen input.
import {createModel} from '../../core/model.js';
import {stagePracticalDesignInput as stage} from '../../modeling/practicalDesignInputs.js';
import {LOAD_FAMILIES} from '../../loads/loadCaseMetadata.js';
import {PRACTICAL_RULE_PACK_HASH} from '../../metadata/practicalRuleImplementations.js';
import {profileLoadScopeHash} from '../evaluation/projectProfile.js';

export const FRAME_ID = 'RC31-THREE-STOREY-V1';
const sourceNote = '3층 시험용 가정값. 실측값 또는 재료 성적서가 아님.';
const height = [0, 3.6, 3, 3];
const z = [0, 3.6, 6.6, 9.6];
const n = (level, x, y) => `N${level}${x}${y}`;
const spanX = 4.6, spanY = 3.4;
const floorArea = 36; // Nominal 5 x 7.2 m plan including slab overhang.
const slab = [0, 8, 8, 6];
const levels = [1, 2, 3];

function millimetres(n) {
  const mm = Math.round(n * 1000);
  if (!Number.isFinite(n) || Math.abs(n * 1000 - mm)>1e-7 || mm<=150 || mm>2500)
    throw new RangeError('RC31_DIMENSION_INVALID');
  return mm;
}

function installMaterials(m) {
  for(const [Fy,Fu] of [[400,460],[500,620]]) {
    const id='SD'+Fy;
    stage(m,{type:'material-record',id,name:id,version:1,kind:'steel',
      E:200000,nu:0.3,density:7.85,Fy,Fu,product:'rebar',grade:id,
      basisStatus:'assumed',sourceNote,sourceReference:FRAME_ID,edition:'pilot-1'},[]);
  }
}

function installLoadProfile(m) {
  // The original negative combination factors represented reversals. Represent
  // each sign as an explicit case with the same resultant, never a second load.
  for(const id of ['WX','WY','EX','EY']) {
    const row=m.loadCases.find(c=>c.id===id);
    const direction=id[1].toLowerCase(), reversed=id+'-NEG';
    Object.assign(row,{family:id[0],direction,sign:1});
    m.loadCases.push({...row,id:reversed,name:reversed,sign:-1});
    for(const load of m.loads.filter(l=>l.case===id))
      m.loads.push({...load,id:load.id+'-NEG',case:reversed,dir:'-'+direction});
    for(const {factors} of m.loadCombinations) if(factors[id]<0) {
      factors[reversed]=-factors[id];
      delete factors[id];
    }
  }
  const requiredFamilies=['D','L','S','W','E'];
  stage(m,{type:'design-profile-record',id:'RC31',version:1,name:'3층 철근콘크리트 골조 검토 예제',
    structuralSystem:'special-rc-frame',construction:'cast-in-place',concreteWeight:'normal',
    sectionScope:'rectangular-single-bars',stiffnessBasis:'gross-section-only',
    requiredFamilies,excludedFamilies:LOAD_FAMILIES.filter(k=>!requiredFamilies.includes(k)),
    confirmedCaseIds:m.loadCases.map(c=>c.id),loadScopeHash:profileLoadScopeHash(m),
    decisionReference:'Phase 21 복원 모형의 고정·활·적설·풍·지진 시험 하중에 한함. 부지 및 기준 조합 검증 별도.',
    rulePackHash:PRACTICAL_RULE_PACK_HASH},[]);
}

/** Dimensions in metres. Rebuild explicit gravity loads and seismic mass on
 * every resize. D contains the slab, beam stems and joint-lumped columns. */
export function baseRcFrame({columnWidth=0.4,beamWidth=0.3,beamDepth=0.5,
  beamDepthX=beamDepth,beamDepthY=beamDepth,beamDimensions={},fck=24,roofHead=0}={}) {
  const m=createModel();
  m.meta={projectId:FRAME_ID};
  m.projectName='3층 RC 탄성설계 검증용';
  installMaterials(m);
  const grades=new Map();
  function concrete(fck){
    if(![24,30,36,40].includes(fck))throw new RangeError('RC31_GRADE_INVALID');
    if(!grades.has(fck)){
      const matId=fck===24?'concrete':'RC31-FC'+fck+'@1';
      if(fck!==24)stage(m,{type:'material-record',id:'RC31-FC'+fck,name:'시험용 콘크리트 '+fck,
        version:1,kind:'concrete',fck,E:Math.round(8500*Math.cbrt(fck+4)),nu:.2,density:2.4,
        basisStatus:'assumed',product:'concrete',grade:String(fck),
        sourceReference:FRAME_ID,edition:'pilot-1',sourceNote},[]);
      grades.set(fck,matId);
    }
    return grades.get(fck);
  }
  const matId=concrete(fck);
  function section(id,b,h) {
    const B=millimetres(b),H=millimetres(h);
    stage(m,{type:'section-record',id,version:1,name:id+' '+B+'×'+H,
      shape:'RECT',B,H,dimensionUnit:'mm',sourceNote},[]);
    return id+'@1';
  }
  const column=section('RC31-C',columnWidth,columnWidth);
  const beamX=section('RC31-X',beamWidth,beamDepthX);
  const beamY=section('RC31-Y',beamWidth,beamDepthY);
  if(!Number.isFinite(roofHead)||roofHead<0||roofHead>.3)throw Error('RC31_HEAD_INVALID');
  const columnWeight=columnWidth*columnWidth*24;
  const weightX=beamWidth*(beamDepthX-0.15)*24, weightY=beamWidth*(beamDepthY-0.15)*24;
  m.analysisSettings.includeSelfWeight = false;
  m.loadCases = Object.entries({
    D: 'dead', L: 'live', S: 'snow', EX: 'seismic', EY: 'seismic', WX: 'wind', WY: 'wind',
  }).map(([id, type]) => ({id, name: id, type}));
  m.massSources = [{id: 'MS-D', name: 'Explicit dead load', version: 1,
    includeNodeMass: false, includeMemberMass: false,
    components: [{caseId: 'D', factor: 1}], combos: []}];
  m.nodes = [];
  m.members = [];
  m.loads = [];
  m.diaphragms = [];
  const member = (id, n1, n2, secId) => m.members.push({id, n1, n2, type: 'frame', matId:beamChanges.get(id)?.matId??matId, secId});
  const load = (name, data) => m.loads.push({id: `P${m.loads.length + 1}`, case: name, ...data});
  const weights = levels.map(k => floorArea * slab[k] + 3 * spanX * weightX + 4 * spanY * weightY
    + 6 * columnWeight * (height[k] + (height[k + 1] || 0)) / 2);
  // Selective beam resizing is restricted to centred floor masses because
  // this example applies earthquake forces at the six nodes in equal shares.
  // Only the part below the 150 mm slab adds to the existing dead load.
  if(!beamDimensions||Object.getPrototypeOf(beamDimensions)!==Object.prototype)
    throw new RangeError('RC31_BEAM_DIMENSIONS');
  const beamChanges=new Map(),changedSections=new Map();
  const moments=levels.map(()=>[0,0]);
  for(const [id,d] of Object.entries(beamDimensions).sort(([a],[b])=>a<b?-1:a>b?1:0)){
    if(!/^(BX[1-3][012]|BY[1-3][01][01])$/.test(id)||!Number.isInteger(d?.B)||!Number.isInteger(d?.H))
      throw new RangeError('RC31_BEAM_DIMENSION_ID');
    const x=id[1]==='X',i=Number(id[3]),j=Number(id[4]),floor=Number(id[2])-1;
    const {B,H}=d,key=B+'-'+H;
    if(!changedSections.has(key))changedSections.set(key,section('RC31-B-'+key,B/1000,H/1000));
    const w=24*B*(H-150)/1e6,delta=(x?spanX:spanY)*(w-(x?weightX:weightY));
    beamChanges.set(id,{secId:changedSections.get(key),matId:concrete(d.fck??fck),w});
    weights[floor]+=delta;
    moments[floor][0]+=x?0:delta*(i-.5)*spanX;
    moments[floor][1]+=delta*(x?i-1:j-.5)*spanY;
  }
  if(moments.flat().some(v=>!Number.isFinite(v)||Math.abs(v)>1e-8))throw new RangeError('RC31_MASS_OFF_CENTRE');
  // Lump half each column at its ends. Weight applied to the fixed base does
  // contribute to D reactions, but not to the three elevated floor masses.
  weights[2]+=6*columnWeight*roofHead;
  const baseShear = 0.15 * weights.reduce((s, w) => s + w, 0);
  const weightedHeight = weights.reduce((s, w, i) => s + w * z[i + 1], 0);
  for (const k of [0, ...levels]) {
    const nodeIds = [];
    const earthquake = k && baseShear * weights[k - 1] * z[k] / weightedHeight;
    for (const i of [0, 1]) for (const j of [0, 1, 2]) {
      const id = n(k, i, j);
      m.nodes.push({id, x: i * spanX, y: j * spanY, z: z[k], ...(k ? {} : {support: 'fixed'})});
      nodeIds.push(id);
      if (!k) continue;
      const lower = n(k - 1, i, j);
      member(`C${k}${i}${j}`, lower, id, column);
      for (const node of [lower, id]) {
        load('D', {type: 'nodal', node, dir: '-z', P: height[k] * columnWeight / 2});
      }
      if(k===3&&roofHead)load('D',{type:'nodal',node:id,dir:'-z',P:columnWeight*roofHead});
      for (const [name, dir, force] of [
        ['WX', '+x', 7.2 * height[k]], ['WY', '+y', 5 * height[k]],
        ['EX', '+x', earthquake], ['EY', '+y', earthquake],
      ]) load(name, {type: 'nodal', node: id, dir, P: force / 6});
    }
    if (!k) continue;
    m.diaphragms.push({id: `F${k}`, type: 'rigid', nodeIds});
    // Distribute each floor's tributary area 1:2:1 to the three X beams.
    for (const j of [0, 1, 2]) {
      const id = `BX${k}${j}`, width = floorArea * (j === 1 ? 0.5 : 0.25) / spanX;
      member(id, n(k, 0, j), n(k, 1, j), beamChanges.get(id)?.secId??beamX);
      load('D', {type: 'udl', member: id, dir: '-z', w: (beamChanges.get(id)?.w??weightX) + slab[k] * width});
      // SLS-G minus D gives equal end reactions of 18, 18 and 9 kN
      // on each occupied floor. The tributary areas are 9, 18 and 9 m².
      const variablePressure = k === 3 ? 1 : [4, 2, 2][j];
      load(k === 3 ? 'S' : 'L', {type: 'udl', member: id, dir: '-z', w: variablePressure * width});
    }
    for (const i of [0, 1]) for (const j of [0, 1]) {
      const id = `BY${k}${i}${j}`;
      member(id, n(k, i, j), n(k, i, j + 1), beamChanges.get(id)?.secId??beamY);
      load('D', {type: 'udl', member: id, dir: '-z', w: beamChanges.get(id)?.w??weightY});
    }
  }
  const factors = {
    'D-ONLY': {D: 1}, 'SLS-DL': {D: 1, L: 1}, 'SLS-G': {D: 1, L: 1, S: 1},
    'ULS-G1': {D: 1.4}, 'ULS-G2': {D: 1.2, L: 1.6, S: 0.5},
  };
  for (const lateral of ['EX', 'EY', 'WX', 'WY']) for (const [suffix, sign] of [['P', 1], ['N', -1]]) {
    factors[`MAX-${lateral}-${suffix}`] = {D: 1.2, L: 1, ...(lateral.startsWith('W') ? {S: 0.5} : {}), [lateral]: sign};
    factors[`MIN-${lateral}-${suffix}`] = {D: 0.9, [lateral]: sign};
  }
  m.loadCombinations = Object.keys(factors).sort().map(id => ({
    id, name: id, type: ['SLS-G', 'D-ONLY', 'SLS-DL'].includes(id) ? 'service' : 'strength', factors: factors[id],
  }));
  m.analysisCases = m.loadCombinations.map(({id}) => ({
    id: `A-${id}`, name: id, kind: 'static', settings: {comboId: id, pDeltaMethod: 'off'},
  }));
  for (const axis of ['X', 'Y']) m.analysisCases.push({
    id: `A-DIRECT-${axis}`, name: `Direct ${axis}`, kind: 'static',
    settings: {comboId: `MAX-E${axis}-P`, pDeltaMethod: 'direct'},
  });
  installLoadProfile(m);
  return createModel(m);
}
