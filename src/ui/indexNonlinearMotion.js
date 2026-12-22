import { elasticMotion } from './elasticMotion.js';

const inputLimit = 64000;
const messages = {
  DYNAMIC_HISTORY_TIME_INVALID: '두 열은 시간(초), 가속도 순서로 적고 시간을 0초부터 일정하게 증가시키세요.',
  DYNAMIC_HISTORY_COLUMNS_AMBIGUOUS: '가속도 한 열 또는 한 줄 여러 값만 입력하세요. 시간과 가속도 두 열은 입력 형식을 바꾸세요.',
  DYNAMIC_SERIES_REQUIRED: '유한한 가속도 값 2개 이상과 양수인 기록 Δt가 필요합니다.',
  NLTH_GROUND_FILE_PENDING: '파일을 읽는 중입니다. 완료 후 다시 시도하세요.',
  NLTH_GROUND_FILE_READ: '파일을 읽지 못했습니다. 텍스트 파일을 다시 선택하세요.',
  NLTH_GROUND_FILE_LIMIT: '지진파 파일과 텍스트는 최대 64,000자까지 입력할 수 있습니다.',
};

export function parseNonlinearMotion({ text, format, dt, fileError }) {
  let code = fileError;
  if (!code && text.length > inputLimit) code = 'NLTH_GROUND_FILE_LIMIT';
  if (!code && !text.trim()) code = 'DYNAMIC_SERIES_REQUIRED';
  if (!code && format === 'values') {
    const lines = text.trim().split(/\r\n?|\n/);
    if (lines.length > 1 && lines.some(line => /[,\s]/.test(line.trim()))) code = 'DYNAMIC_HISTORY_COLUMNS_AMBIGUOUS';
  }
  if (!code) {
    try {
      const motion = elasticMotion(text, format, dt);
      return { ok: true, ...motion, message: `${motion.accelerations.length}개 값 · Δt ${motion.dt} s · 지속시간 ${Number(((motion.accelerations.length - 1) * motion.dt).toPrecision(8))} s` };
    } catch (error) {
      code = error.code || 'DYNAMIC_SERIES_REQUIRED';
    }
  }
  return { ok: false, code, message: messages[code] || messages.DYNAMIC_SERIES_REQUIRED };
}

export function readMotionFields(root) {
  const get = id => root.querySelector?.('#' + id);
  const textarea = get('ssNlGroundValues');
  if (!textarea) return null;
  return {
    text: textarea.value,
    fileError: textarea.getAttribute?.('data-file-error') || '',
    format: get('ssNlGroundFormat').value,
    id: get('ssNlGroundId').value,
    direction: get('ssNlGroundDirection').value,
    unit: get('ssNlGroundUnit').value,
    dt: get('ssNlGroundDt').value,
  };
}

export function bindMotionFields(root, textarea, file, status, previousError) {
  let generation = 0;
  const interval = root.querySelector('#ssNlGroundDt');
  const format = root.querySelector('#ssNlGroundFormat');
  function update() {
    const motion = parseNonlinearMotion(readMotionFields(root));
    interval.readOnly = format.value === 'pairs';
    if (interval.readOnly) interval.value = motion.ok ? String(motion.dt) : '';
    status.textContent = motion.message;
    status.className = 'ss-nl-note tone-' + (motion.ok ? 'ok' : 'error');
    textarea.setAttribute('aria-invalid', String(!motion.ok));
  }
  function fileStatus(code) {
    textarea.setAttribute('data-file-error', code || '');
    update();
  }
  fileStatus(previousError === 'NLTH_GROUND_FILE_PENDING' ? 'NLTH_GROUND_FILE_READ' : previousError);
  format.addEventListener?.('change', update);
  interval.addEventListener?.('input', update);
  textarea.addEventListener?.('input', () => { ++generation; fileStatus(''); });
  file.addEventListener?.('change', async () => {
    const item = file.files?.[0];
    if (!item) return;
    const stamp = ++generation;
    file.value = '';
    if (item.size > inputLimit) return fileStatus('NLTH_GROUND_FILE_LIMIT');
    fileStatus('NLTH_GROUND_FILE_PENDING');
    try {
      const text = await item.text();
      if (stamp !== generation || textarea.isConnected === false) return;
      textarea.value = text;
      fileStatus('');
    } catch {
      if (stamp === generation) fileStatus('NLTH_GROUND_FILE_READ');
    }
  });
}
