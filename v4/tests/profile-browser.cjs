// Exercise the deployed worker and actual tool pins from a clean browser.
// Run only for the three public demo origins listed below. No model or account is used.
const {chromium} = require('playwright');
const assert = require('node:assert/strict');

(async () => {
  const browser = await chromium.launch({channel:'chrome'});
  try {
    const page = await browser.newPage();
    await page.goto('https://covenant-data-desk.pages.dev/', {waitUntil:'domcontentloaded'});
    const report = await page.evaluate(async () => {
      const {ToolSandbox} = await import('/vendor/runtime/sandbox.js');
      const workerUrl = new URL('/vendor/runtime/sandbox-worker.js', location.href).href;
      const csp = (await fetch(workerUrl)).headers.get('content-security-policy');
      const sites = [];
      for (const [site,group,id] of [['air','district','reading_id'],['clinic','district','patient_id'],['library','branch','member_id']]) {
        const origin = 'https://covenant-'+site+'-site.pages.dev';
        const manifest = await (await fetch(origin+'/agent-manifest.json')).json();
        const network = await (await fetch(new URL(manifest.networks[0].hocon, origin))).json();
        const spec = network.tools.find(t=>t.name==='data_steward');
        const {bundle,integrity} = manifest.coded_tools;
        const bundleUrl = new URL(bundle,origin);
        if(bundleUrl.origin!==origin || !integrity.startsWith('sha384-')) throw Error('Unexpected pin or origin');
        const sandbox = new ToolSandbox({workerUrl});
        const run = (key,pin=integrity) => sandbox.invoke({
          bundleUrl:bundleUrl.href, integrity:pin, className:spec.class,
          args:{plan:{groupBy:[key],measures:[{fn:'count'}],filters:[]}}
        });
        try {
          const {result} = await run(group);
          const denied = (await run(id)).result;
          let badPinRejected = false;
          try { await run(group,'sha384-'+'A'.repeat(64)); }
          catch(e) { if(!/integrity check failed/.test(e.message)) throw e; badPinRejected=true; }
          sites.push({site,groups:result.groups?.length,refused:denied.refused && !denied.groups,badPinRejected});
        } finally { sandbox.dispose(); }
      }
      return {csp,sites};
    });
    console.log(report);
    assert.match(report.csp,/connect-src 'none'/);
    assert.match(report.csp,/worker-src 'none'/);
    for(const item of report.sites) {
      assert(item.groups>0);
      assert.equal(item.badPinRejected,true);
      assert.equal(item.refused,true);
    }
  } finally { await browser.close(); }
})();
