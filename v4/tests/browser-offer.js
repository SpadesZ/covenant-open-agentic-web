async (page) => {
  // The recorded breakdown rebuilt from the code alone: the first plan, then its counter-offer (group by week), with the release
  // the same pinned code gives for that plan. The page must say so on the clinic's card and join the two sites by week.
  const expect = (condition, message) => { if (!condition) throw new Error(message); };
  await page.route('**/recorded-detail.json', async route => {
    const original = await (await route.fetch()).json();
    // The first plan the clinic's agent sent (the recorded run itself then took the offer); rebuilt here from the code alone.
    const clinic = { ...original.answers.clinic, plan: original.answers.clinic.attempts[0].plan };
    const run = await page.evaluate(async plan => {
      const { ToolSandbox } = await import('./vendor/runtime/sandbox.js');
      const manifest = await (await fetch('http://127.0.0.1:8823/agent-manifest.json')).json();
      const sandbox = new ToolSandbox({ workerUrl: new URL('./vendor/runtime/sandbox-worker.js', location.href).href });
      try {
        const ask = async p => (await sandbox.invoke({ bundleUrl: 'http://127.0.0.1:8823/coded_tools.js', integrity: manifest.coded_tools.integrity, className: 'DataSteward', args: { plan: p } })).result;
        return { first: await ask(plan), offer: (await sandbox.invoke({ bundleUrl: 'http://127.0.0.1:8823/coded_tools.js', integrity: manifest.coded_tools.integrity, className: 'DataSteward', args: { plan: { ...plan, groupBy: ['week'] }, against: plan } })).result };
      } finally { sandbox.dispose(); }
    }, clinic.plan);
    const attempts = [{ plan: clinic.plan, result: run.first }, { plan: { ...clinic.plan, groupBy: ['week'] }, result: run.offer }];
    await route.fulfill({ json: { ...original, answers: { ...original.answers, clinic: { ...attempts[1], attempts } } } });
  });
  await page.goto('http://127.0.0.1:8821/');
  // Consent before contact: nothing is fetched from the data sites until the visitor allows it.
  await page.locator('#consent-allow').click();
  await page.waitForFunction(() => document.querySelector('#site-clinic [data-field=state]').textContent === 'Terms loaded');
  await page.locator('#question').selectOption('detail');
  await page.locator('#open-recorded').click();
  await page.locator('.offer-taken').waitFor();
  const taken = await page.locator('.offer-taken').textContent();
  expect(/^First plan · group by week × age band: 16 groups released, 191 hidden, 13% of rows\. The code offered coarser plans, and the agent took one: group by week\.$/.test(taken), `The card should say the agent took the offer: ${taken}`);
  expect(/^Then the agent ran/.test(await page.locator('.release .plan').nth(1).textContent()), 'The plan it ran is the offer');
  expect(/Both sites grouped by week, so the page joins them on it below\./.test(await page.locator('#compare-note').textContent()), 'The same grouping is joined, not refused');
  await page.waitForFunction(() => /joined the two releases by week \(the plan Northside Clinics’ agent took from its code’s counter-offer\)/.test(document.querySelector('#aligned-note').textContent), null, { timeout: 30000 });
  const note = await page.locator('#aligned-note').textContent();
  const [, released, ok] = note.match(/code released (\d+) groups, \d+ hidden(?: \([^)]*\))?\. (\d+) of \d+ week rows are comparable/) ?? [];
  expect(Number(released) === 44 && Number(ok) === 43, `Every week both sites released is joined, asked against the plan the agent held: ${note}`);
  return { passed: true, taken, note };
}
