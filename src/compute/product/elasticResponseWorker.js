import { buildElasticDynamicPacket, buildElasticDynamicDocument } from '../../dynamics/elasticDynamicPacket.js';

const endpoint = typeof self !== 'undefined' && typeof document === 'undefined'
  ? self : typeof process !== 'undefined' && process.versions?.node
    ? (await import('node:worker_threads')).parentPort : null;
function execute({ model, input, document }) {
  const calculate = document === true ? buildElasticDynamicDocument : buildElasticDynamicPacket;
  const result = calculate(model, input);
  endpoint.postMessage({ ok: true, result });
}
if (endpoint?.addEventListener) endpoint.addEventListener('message', event => execute(event.data));
else endpoint?.on('message', execute);
