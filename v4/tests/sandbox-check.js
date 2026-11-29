async (page) => {
  // Serve OPEN_AGENTIC_WEB/ with spike-v4/serve_csp.py (port 8820) so the sandbox worker gets its required CSP.
  await page.goto('http://127.0.0.1:8820/spike-v4/index.html');
  return await page.evaluate(async () => {
    const { ToolSandbox } = await import('/app/vendor/runtime/sandbox.js');
    const sandbox = new ToolSandbox({ workerUrl: '/app/vendor/runtime/sandbox-worker.js' });
    const call = async (site, className, args) => {
      const manifest = await (await fetch(`/v4/public/${site}/agent-manifest.json`)).json();
      const started = performance.now();
      const { result } = await sandbox.invoke({ bundleUrl: `/v4/public/${site}/coded_tools.js`, integrity: manifest.coded_tools.integrity, className, args, timeoutMs: 15000 });
      return { ms: Math.round(performance.now() - started), result };
    };
    const air = await call('air', 'DataSteward', { plan: { groupBy: ['district'], measures: [{ fn: 'avg', column: 'pm25' }] } });
    const clinic = await call('clinic', 'DataSteward', { plan: { groupBy: ['district'], measures: [{ fn: 'count' }, { fn: 'sum', column: 'respiratory' }] } });
    const fine = await call('clinic', 'DataSteward', { plan: { groupBy: ['district', 'week', 'age_band'], measures: [{ fn: 'count' }] } });
    const refused = await call('clinic', 'DataSteward', { plan: { groupBy: ['patient_id'], measures: [{ fn: 'count' }] } });
    const traced = await call('clinic', 'TraceNumber', { group: { district: clinic.result.groups[0].district } });
    let tampered = null;
    try { await sandbox.invoke({ bundleUrl: '/v4/public/air/coded_tools.js', integrity: 'sha384-AAAA', className: 'DataSteward', args: {} }); } catch (error) { tampered = error.message; }
    // Caller-side join on the shared key, over released aggregates only.
    const joined = clinic.result.groups.map(group => ({ district: group.district, avg_pm25: air.result.groups.find(item => item.district === group.district)?.avg_pm25, respiratory_share: Math.round(group.sum_respiratory / group.count * 1000) / 10 }));
    return {
      timings: { airFirstCall: air.ms, clinicFirstCall: clinic.ms, clinicCached: fine.ms },
      fineGrained: { released: fine.result.groupsReleased ?? fine.result.groups.length, shownToModel: fine.result.groups.length, belowMinimum: fine.result.withheldBelowMinimum, toPreventSubtraction: fine.result.withheldToPreventSubtraction, coverage: fine.result.coverage },
      joinCoverage: { air: air.result.coverage, clinic: clinic.result.coverage },
      refused: refused.result.problems,
      traceMatches: traced.result.source === clinic.result.groups[0]._source,
      tamperedBundle: tampered,
      joined
    };
  });
}
