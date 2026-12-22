// Stable entry point for local hosts and report adapters. The legacy index.js
// API remains byte-for-byte compatible with the published solver baseline.
export { ELASTIC_CHANNELS, ELASTIC_QUERY_CHANNELS, ELASTIC_PACKET_VERSION } from './core/elasticResultPacket.js';
export { EIGEN_PACKET_VERSION } from './core/elasticEigenPacket.js';
export { buildElasticDynamicPacket, ELASTIC_DYNAMIC_PACKET_VERSION, DYNAMIC_PACKET_LIMITS } from './dynamics/elasticDynamicPacket.js';
export { createElasticAccess } from './compute/product/elasticAccess.js';
export { staticElasticReport, dynamicElasticReport, eigenElasticReport, elasticCaseReport, elasticReportPage } from './report/danb/elasticReport.js';
export { standaloneReport, DANB_TEMPLATE } from './report/danb/reportKit.js';
