import { elasticMotion } from './elasticMotion.js';

// The pane is shared by all cases. A run must never copy the currently
// visible fields to another case or replace unedited imported settings.
export function formSignature(root) {
  const fields = Array.from(root.querySelectorAll?.('[data-ss-analysis-input]') || []);
  return fields.length ? JSON.stringify(fields.map(field => [field.id, field.value])) : null;
}

function invalid(id, message) {
  throw Object.assign(new Error(message), { fieldId: id });
}

export function validateCaseFields(root) {
  for (const field of root.querySelectorAll?.('[data-ss-analysis-input]') || []) {
    if (field.type !== 'number') continue;
    if (field.id === 'ssPoTarget' && field.value === '' && !field.validity?.badInput) continue;
    const n = Number(field.value);
    const constrained = (limit, check) => limit != null && limit !== '' && check(Number(limit));
    if (field.value === '' || !Number.isFinite(n) || field.validity?.badInput ||
        constrained(field.min, min => n < min) || constrained(field.max, max => n > max) ||
        (String(field.step)==='1' && !Number.isInteger(n)) ||
        (['ssRsaScale','ssLthaScale','ssLthaDt'].includes(field.id) && n <= 0)) {
      const title = field.closest?.('label')?.querySelector('span')?.textContent || field.id;
      invalid(field.id, title + ' 입력값과 허용 범위를 확인하세요.');
    }
  }
}

const decimal = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;
export function parseSpectrumPoints(text) {
  const rows = String(text ?? '').trim().split(/[;,]|\r\n?|\n/);
  const fail = () => invalid('ssRsaPoints','주기와 가속도를 0:0.3, 1:0.5처럼 두 점 이상 입력하세요. 주기는 증가해야 하며 음수는 사용할 수 없습니다.');
  if (rows.length < 2) fail();
  let previous = -1;
  return rows.map(row => {
    const tokens = row.trim().split(/\s*:\s*|\s+/);
    if (tokens.length !== 2 || !tokens.every(token => decimal.test(token) && Number.isFinite(Number(token)))) fail();
    const [period,sa] = tokens.map(Number);
    if (period < 0 || period <= previous || sa < 0) fail();
    previous = period;
    return {period,sa};
  });
}

export function parseNumberSeries(text) {
  try {
    return elasticMotion(String(text ?? '').replaceAll(';',','),'values',1).accelerations;
  } catch {
    invalid('ssLthaAccelerations','가속도를 한 행 또는 한 열로 입력하세요. 시간과 가속도 두 열은 탄성해석 계산서에서 선택할 수 있습니다.');
  }
}

const reasons = {
  WEBGPU_UNAVAILABLE:'이 브라우저에서는 WebGPU를 사용할 수 없습니다.',
  ELASTIC_GPU_PRODUCTION_QUALIFICATION_PENDING:'현재 버전은 탄성해석의 GPU 검증이 끝나지 않았습니다.',
  EIGEN_GPU_NOT_QUALIFIED:'모달·응답스펙트럼·좌굴은 CPU 정밀 해석을 사용합니다.',
  LINEAR_THA_GPU_NOT_IMPLEMENTED:'선형 시간이력은 CPU 정밀 해석을 사용합니다.',
  NONLINEAR_GPU_PRODUCTION_KERNELS_NOT_QUALIFIED:'비선형 GPU 해석은 검증 중입니다.',
  GPU_ROUTE_UNAVAILABLE:'이 해석은 GPU를 지원하지 않습니다.',
};
export function computeText(row) {
  const original = [row.message, row.remediation].filter(Boolean).join(' ');
  if (row.available !== true) return reasons[row.reason] ? reasons[row.reason]+' 자동 또는 CPU 정밀을 선택하세요.' : original;
  if (row.id === 'auto') return '검증된 CPU 배정밀도 경로를 자동 선택합니다.';
  if (row.id === 'cpu') return 'CPU 배정밀도(f64)로 계산합니다.';
  return row.candidate ? original : 'GPU로 계산하고 CPU 배정밀도로 대조합니다.';
}

// A case imported from the agent API can use input and references as well
// as settings. Mirror runner precedence, including supported aliases.
export function displayedCaseSettings(item) {
  const view={...item.settings,...item.input};
  if (['modal','responseSpectrum','linearTha'].includes(item.kind)) {
    view.modalModeCount ??= view.modeCount;
    const mass=view.massSource ?? view.massSourceId ?? item.massSourceId ?? item.inputRefs?.massSourceId;
    if (typeof mass==='string') view.massSource={id:mass};
    view.gravityCombinationId ??= view.gravityComboId;
  }
  if (item.kind==='buckling') {
    view.preloadCombinationId ??= view.comboId ?? view.combinationId;
    view.modeCount ??= view.numberOfModes;
  }
  if (item.kind==='responseSpectrum') {
    view.spectrum={...view.spectrum};
    for (const key of ['method','directions','dampingRatio','scale','points']) view.spectrum[key] ??=view[key];
  }
  if (item.kind==='linearTha') {
    const record=view.record || {};
    view.accelerations ??= record.accelerations;
    view.accelerationUnit ??= record.accelerationUnit ?? record.unit ?? 'model';
    view.accelerationScale ??= view.scale ?? record.scale;
    view.recordId ??= record.id ?? (typeof record==='string'?record:item.inputRefs?.recordId);
    view.dt ??= record.dt;
    view.dampingType ??= view.damping?.type;
  }
  return view;
}

const fieldKeys={
  ssStaticCombo:'comboId',ssStaticPDeltaMethod:'pDeltaMethod',
  ssModalModeCount:'modalModeCount',ssModalMassSource:'massSource',ssModalPrestressCombo:'gravityCombinationId',
  ssRsaModeCount:'modalModeCount',ssRsaMassSource:'massSource',ssRsaPrestressCombo:'gravityCombinationId',
  ssRsaMethod:'spectrum.method',ssRsaDirections:'spectrum.directions',ssRsaDamping:'spectrum.dampingRatio',
  ssRsaScale:'spectrum.scale',ssRsaPoints:'spectrum.points',
  ssBucklingCombo:'preloadCombinationId',ssBucklingModeCount:'modeCount',ssBucklingIterations:'maxIterations',
  ssLthaModeCount:'modalModeCount',ssLthaMassSource:'massSource',ssLthaIntegration:'integration',
  ssLthaEnergyTol:'energyTol',ssLthaDirection:'direction',ssLthaDampingType:'dampingType',
  ssLthaDamping:'dampingRatio',ssLthaDt:'dt',ssLthaAccelerationUnit:'accelerationUnit',
  ssLthaScale:'accelerationScale',ssLthaRecordId:'recordId',ssLthaAccelerations:'accelerations',
};

// Preserve the provenance and shape of untouched fields. In particular,
// selecting a different integration method must not replace a saved record,
// and editing an imported input must not write a shadowed setting.
export function caseFormPatch(item,read,before,after) {
  if (!before || !after || !['static','modal','responseSpectrum','buckling','linearTha'].includes(item.kind)) {
    return {settings:read};
  }
  const previous=new Map(JSON.parse(before));
  const touched=new Set(JSON.parse(after).filter(([id,v])=>v!==previous.get(id)).map(([id])=>fieldKeys[id]));
  const patch={settings:{...item.settings},input:{...item.input}};
  const refs={...item.inputRefs};
  const owner=key=>Object.hasOwn(patch.input,key)?patch.input:patch.settings;
  const set=(key,value)=>{owner(key)[key]=value;};
  const update=(key,value)=>{if (Object.hasOwn(owner(key),key)) set(key,value);};
  for(const key of touched) {
    if (!key) continue;
    if (key.startsWith('spectrum.')) {
      const field=key.slice(9), parent=owner('spectrum'), value=read.spectrum[field];
      parent.spectrum={...parent.spectrum,[field]:value};
      update(field,value);
      continue;
    }
    const value=read[key];
    if (key==='massSource') {
      const id=value?.id ?? null;
      if (Object.hasOwn(item,'massSourceId')) patch.massSourceId=id;
      if (Object.hasOwn(refs,'massSourceId')) patch.inputRefs={...refs,massSourceId:id};
      const byId=Object.hasOwn(item,'massSourceId') || Object.hasOwn(refs,'massSourceId')
        || Object.hasOwn(owner('massSourceId'),'massSourceId') || typeof owner(key).massSource==='string';
      update('massSourceId',id);
      if (byId) update(key,id);
      else set(key,value);
      continue;
    }
    set(key,value);
    if (key==='pDeltaMethod') update('pDelta',value!=='off');
    if (key==='modalModeCount') update('modeCount',value);
    if (key==='modeCount') update('numberOfModes',value);
    if (key==='preloadCombinationId') { update('comboId',value);update('combinationId',value); }
    if (key==='gravityCombinationId') { update('gravityComboId',value);set('prestressed',!!value); }
    if (item.kind==='linearTha') {
      if (key==='recordId' && Object.hasOwn(refs,'recordId')) patch.inputRefs={...(patch.inputRefs||refs),recordId:value};
      if (key==='accelerationScale') update('scale',value);
      const holder=owner('record');
      if (typeof holder.record==='string' && key==='recordId') holder.record=value;
      if (holder.record && typeof holder.record==='object') {
        const aliases={accelerations:['accelerations'],dt:['dt'],accelerationUnit:['accelerationUnit','unit'],recordId:['id'],accelerationScale:['scale']};
        for (const alias of aliases[key]||[]) {
          if (Object.hasOwn(holder.record,alias)) holder.record={...holder.record,[alias]:value};
        }
      }
    }
  }
  return patch;
}


// Retain a reference to a registered source, never a detached copy of its
// component factors. An inline source with no registry entry remains inline.
export function defaultMassReference(model={}) {
  const sources=model.massSources || [], settings=model.analysisSettings || {};
  if (settings.massSourceId!=null && settings.massSource!=null) return null;
  const current=settings.massSourceId ?? settings.massSource;
  const id=typeof current==='string'?current:current?.id;
  if (current!=null) {
    if (id && (typeof current==='string' || Object.keys(current).length===1)) return {id};
    // An active inline definition is resolved from the model every time.
    return null;
  }
  return sources.length===1 && sources[0].id ? {id:sources[0].id} : null;
}

export function massSourceOptions(model={}) {
  const sources=model.massSources || [];
  const settings=model.analysisSettings || {};
  const active=settings.massSourceId ?? settings.massSource;
  const id=typeof active==='string'?active:active?.id;
  const blank=active!=null?'모델 설정 사용'+(id?' · '+id:'')
    : sources.length>1?'질량원 선택 필요':sources.length?'모델 기본값 · '+sources[0].id:'절점·부재 질량';
  return [{value:'',label:blank}, ...sources.map(s=>({value:s.id,label:s.name?s.id+' · '+s.name:s.id}))];
}
export function readMassSource(id, model = {}, previous = null) {
  if (!id) return null;
  if (model.massSources?.some(s=>s.id===id)) return {id};
  if (previous?.id===id) return previous;
  return {id};
}
