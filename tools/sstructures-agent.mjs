import { publishProposal } from './publishProposal.mjs';
import { readFileSync,statSync,writeFileSync } from 'node:fs';
import { compareModelBranches } from '../src/agentHarness/branchSession.js';
import { runDesignGoalLoop } from '../src/agentHarness/goalLoop.js';
import { verifyEngineeringReceipt } from '../src/agentHarness/receipt.js';
import { createCantileverTipLoad } from '../src/examples/verification.js';
import { getAgentCapabilities, inspectModel, meshWallPanels, reviewWallPiers, runDesignCheck, runElasticAnalysis, runModalAnalysis } from '../src/agentHarness/headlessRuntime.js';

async function main([command, ...args]) {
  if (['elastic-result','elastic-response','elastic-report'].includes(command)) {
    const exportFile=command==='elastic-report';
    if(args[0]!=='--input' || args.length!==(exportFile?4:2) ||
      (exportFile && (args[2]!=='--output'|| !/\.html$/i.test(args[3])))) throw new Error('Expected --input request.json and, only for elastic-report, --output report.html.');
    if(statSync(args[1]).size>32*1024*1024)throw new Error('REQUEST_TOO_LARGE');
    const request=JSON.parse(readFileSync(args[1],'utf8').replace(/^\uFEFF/,''));
    if(!request || Object.keys(request).some(k=>!['model','options'].includes(k)))throw new Error('INVALID_INPUT');
    const {runElasticQuery,runElasticResponse,buildElasticFile}=await import('./elastic/headless.mjs');
    const run=exportFile?buildElasticFile:command==='elastic-result'?runElasticQuery:runElasticResponse;
    const result=await run(request.model,request.options);
    if (!exportFile || !result.ok)return result;
    const {html,...metadata}=result;
    writeFileSync(args[3],html,{encoding:'utf8',flag:'wx'});
    return {...metadata,bytes:Buffer.byteLength(html)};
  }
  if (command === 'capabilities' && !args.length) return getAgentCapabilities();
  if (['compare', 'goal-loop', 'verify-receipt', 'publish-proposal', 'mesh-wall', 'review-wall'].includes(command)) {
    if (args.length !== 2 || args[0] !== '--input') throw new Error('Expected --input <request.json>.');
    const input = JSON.parse(readFileSync(args[1], 'utf8').replace(/^\uFEFF/, ''));
    if (command === 'publish-proposal') return publishProposal(input);
    if (command === 'mesh-wall') return meshWallPanels(input);
    if (command === 'review-wall') return reviewWallPiers(input);
    if (command === 'compare') return compareModelBranches(input.model, input.branches, input.options);
    if (command === 'goal-loop') return runDesignGoalLoop(input.model, input.options);
    return verifyEngineeringReceipt(input.receipt, input.model);
  }
  const actions = new Map(Object.entries({ inspect: inspectModel, solve: runElasticAnalysis, modal: runModalAnalysis, design: runDesignCheck }));
  if (!actions.has(command)) throw new Error('Expected capabilities, inspect, solve, elastic-result, elastic-response, elastic-report, modal, design, compare, goal-loop, verify-receipt, publish-proposal, mesh-wall or review-wall.');
  let model;
  if (args.length === 1 && args[0] === '--sample') {
    model = createCantileverTipLoad().model;
    // The static benchmark has zero density. Supply mass for the sample eigenproblem.
    model.materials[0].density = 7.85;
  } else if (args.length === 2 && args[0] === '--model') {
    model = JSON.parse(readFileSync(args[1], 'utf8').replace(/^\uFEFF/, ''));
  } else {
    throw new Error('Expected --model <path-to-json> or --sample.');
  }
  return actions.get(command)(model);
}

let result;
try {
  result = await main(process.argv.slice(2));
} catch (error) {
  result = { ok: false, reason: error.message };
}
process.stdout.write(JSON.stringify(result) + '\n');
process.exitCode = result.ok ? 0 : 1;
