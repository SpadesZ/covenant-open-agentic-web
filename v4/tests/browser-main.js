async (page) => {
  // Recorded-run path of the main site on the local three-origin preview (python v4/serve.py). No model call.
  const modelCalls = [];
  page.on('request', request => { if (/chat\/completions/.test(request.url())) modelCalls.push(request.url()); });
  const shots = 'v4/screenshots'; // relative to the repository root
  const expect = (condition, message) => { if (!condition) throw new Error(message); };
  await page.setViewportSize({ width: 1280, height: 900 });
  const peerRequests = [];
  page.on('request', request => { if (!request.url().startsWith('http://127.0.0.1:8821/')) peerRequests.push(request.url()); });
  await page.goto('http://127.0.0.1:8821/');
  await page.waitForLoadState('networkidle');
  // Consent before contact (C-03): nothing is fetched from the data sites until the visitor allows it.
  expect(!peerRequests.length, `No other site may be contacted before consent: ${peerRequests.join(', ')}`);
  expect(await page.locator('#consent-panel').isVisible(), 'The consent panel names the data sites before any contact');
  await page.screenshot({ path: `${shots}/main-consent.png`, fullPage: true });
  await page.locator('#consent-allow').click();
  await page.waitForFunction(() => document.querySelector('#site-clinic [data-field=state]').textContent === 'Terms loaded');
  await page.screenshot({ path: `${shots}/main-start.png`, fullPage: true });
  expect(!(await page.locator('#results').isVisible()), 'Empty result sections show before any run');
  // The publisher's code answers plans with no model: refused, everything hidden, released.
  const probe = async name => {
    await page.locator(`[data-probe=${name}]`).click();
    await page.waitForFunction(() => !/Running/.test(document.querySelector('#probe-result').textContent), null, { timeout: 20000 });
    return page.locator('#probe-result').textContent();
  };
  expect(/^Refused by the clinic’s code: "patient_id" cannot be used for grouping/.test(await probe('patients')), 'A patient-ID plan should be refused with no model');
  expect(await page.locator('#probe-table').isHidden(), 'A refused plan releases no table');
  await page.locator('.probe').screenshot({ path: `${shots}/main-probe.png` });
  expect(/^Released 0 groups\. Hidden as too small or too revealing: 408/.test(await probe('fine')), 'A week × age × sex split should hide every group');
  expect(/^Released 7 groups/.test(await probe('district')), 'District totals should be released');
  expect(await page.locator('[data-probe=district]').getAttribute('aria-pressed') === 'true' && await page.locator('[data-probe=patients]').getAttribute('aria-pressed') === 'false', 'The probe that produced the result should stay selected');
  expect(await page.locator('#probe-table tbody tr').count() === 7 && /district\s*count\s*sum_respiratory/.test(await page.locator('#probe-table thead').textContent()), 'The released district totals should be shown as a table');
  expect(/group by district · count, sum\(respiratory\)/.test(await page.locator('#probe-plan').textContent()), 'A count names no column');
  // The network is open: a third tessera-pack site, loaded by address, runs a plan with its own pinned code.
  await page.waitForFunction(() => /8824/.test(document.querySelector('#open-site-url').value));
  await page.locator('#open-site-load').click();
  // A new site is asked about on the page's own dialog, which names it; "Not now" stops it, "Allow for this visit" loads it.
  await page.locator('#consent-dialog[open]').waitFor();
  expect(/127\.0\.0\.1:8824/.test(await page.locator('#consent-dialog-hosts').textContent()), 'The dialog names the site it will contact');
  await page.locator('#consent-dialog').screenshot({ path: `${shots}/main-consent-dialog.png` });
  await page.locator('#consent-dialog-allow').click();
  await page.waitForFunction(() => /^Loaded/.test(document.querySelector('#open-site-result').textContent), null, { timeout: 20000 });
  expect(/^Westbrook Libraries \(example\)/.test(await page.locator('#open-site-terms').textContent()) && /"groupBy":\["branch"\]/.test(await page.locator('#open-site-plan').inputValue()), 'The third site’s terms load and a plan is offered');
  await page.locator('#open-site-run').click();
  await page.waitForFunction(() => /^(Released|Refused|Could not)/.test(document.querySelector('#open-site-result').textContent), null, { timeout: 20000 });
  expect(/^Released \d+ groups; hidden: \d+\. Loan figures: Westbrook Libraries/.test(await page.locator('#open-site-result').textContent()) && await page.locator('#open-site-table tbody tr').count() > 0, `The third site's code releases its branches: ${await page.locator('#open-site-result').textContent()}`);
  expect((await page.locator('[data-open-plan]').allTextContents()).join('|') === 'By branch|By month and age group|Each member’s rows', `One-click plans come from the site's own terms: ${(await page.locator('[data-open-plan]').allTextContents()).join('|')}`);
  await page.locator('[data-open-plan="2"]').click();
  await page.waitForFunction(() => /^Refused/.test(document.querySelector('#open-site-result').textContent), null, { timeout: 20000 });
  await page.locator('.open-site').screenshot({ path: `${shots}/main-open-site.png` });
  // Your own question is offered for live runs; the recorded path explains instead of failing.
  await page.locator('#question').selectOption('custom');
  expect(await page.locator('#custom-question').isVisible(), 'Your own question box should appear');
  await page.locator('#open-recorded').click();
  expect(/Your own question runs live/.test(await page.locator('#run-status').textContent()), 'Recorded run for a custom question should explain');
  await page.locator('#question').selectOption('compare');
  await page.locator('#open-recorded').click();
  await page.waitForFunction(() => !document.querySelector('#results').hidden);
  expect(!(await page.locator('#probe-result').textContent()), 'A new run should clear the direct-code panel');
  const check = await page.locator('#answer-check').textContent();
  expect(/^All \d+ numbers/.test(check), `Answer check: ${check}`);
  expect(/^Computed by this page from the released figures: the respiratory share of visits is highest in Datong \(22\.9%\) and lowest in Zhongshan \(20\.5%\); average PM2\.5 is highest in Datong \(14\.66 µg\/m³\) and lowest in Beitou \(6\.93 µg\/m³\)\.$/.test(await page.locator('#computed-summary').textContent()), 'The page should state the comparison it computed');
  expect(await page.evaluate(() => { const summary = document.querySelector('#computed-summary'); return Boolean(summary.compareDocumentPosition(document.querySelector('#answer')) & Node.DOCUMENT_POSITION_FOLLOWING); }), 'The comparison computed in code leads the answer; the agent’s wording follows');
  expect(/^Data desk agent\s*asked Taipei air stations \(demo republication\) and Northside Clinics \(sample\)/.test(await page.locator('#run-steps li').first().textContent()) && /^This page\s*checked all \d+ figures in the answer/.test(await page.locator('#step-page').textContent()) && await page.locator('#run-steps li').count() === 4, `The run at a glance: ${await page.locator('#run-steps').textContent()}`);
  expect(await page.locator('#answer .nowrap').evaluateAll(spans => spans.every(span => getComputedStyle(span).whiteSpace === 'nowrap')) && await page.locator('#answer .nowrap > .num').count() > 0, 'Each figure sits in an unbreakable span with any bracket around it');
  expect(await page.locator('#compare tr').count() === 7, 'Expected seven districts side by side');
  expect(await page.locator('#compare td.okay').count() === 7, 'Expected all seven districts comparable');
  expect(await page.locator('#attribution').isVisible(), 'The table shows air figures, so their attribution is owed');
  expect(/Terms in force for this answer · Taipei air stations.*Northside Clinics/.test(await page.locator('#terms-in-force').textContent()), 'The terms of both sites should be listed for this answer');
  expect(await page.locator('#answer button.traceable').count() >= 1, 'Figures in the answer should open a trace');
  await page.screenshot({ path: `${shots}/main-recorded.png`, fullPage: true });
  await page.locator('#results').screenshot({ path: `${shots}/results-recorded.png` });
  await page.locator('#compare .trace-link').first().click();
  await page.locator('#rederive').click();
  await page.waitForFunction(() => /^(Match|Mismatch|Could not)/.test(document.querySelector('#rederive-result').textContent), null, { timeout: 20000 });
  const rederived = await page.locator('#rederive-result').textContent();
  expect(rederived.startsWith('Match'), `Re-derive: ${rederived}`);
  expect(await page.locator('#tessera').evaluate(node => !node.hidden && node.classList.contains('joined')), 'The two halves should join on a match');
  await page.locator('#trace').evaluate(node => node.scrollIntoView({ block: 'center' }));
  await page.screenshot({ path: `${shots}/main-trace.png` });
  // A figure in the answer opens the same trace, and keeps a ring while it is traced.
  const fromAnswer = page.locator('#answer button.traceable').first();
  await fromAnswer.click();
  expect(await fromAnswer.evaluate(node => node.classList.contains('tracing')) && await page.locator('#trace').isVisible(), 'A figure in the answer did not open its trace');
  await page.waitForTimeout(1000);
  expect(await page.locator('#trace').evaluate(node => { const box = node.getBoundingClientRect(); return box.top < innerHeight && box.bottom > 0; }), 'The trace should scroll into view from the answer');
  expect(await page.evaluate(() => document.querySelector('.answer-block').nextElementSibling?.id === 'trace'), 'A figure in the answer opens its trace right below the answer');
  expect(await page.locator('.tracing').count() === 1, 'Only the traced figure keeps the ring');
  // Receipts: issued only after the pinned code reproduces every release; checked later with no model.
  await page.locator('#download-receipt').click();
  await page.waitForFunction(() => /^(Receipt issued|No receipt)/.test(document.querySelector('#receipt-status').textContent), null, { timeout: 30000 });
  expect(/^Receipt issued/.test(await page.locator('#receipt-status').textContent()), `Receipt: ${await page.locator('#receipt-status').textContent()}`);
  const receipt = await page.evaluate(() => window.__lastReceipt);
  const checkFile = async (data, name = 'receipt.json') => {
    await page.locator('#receipt-file').setInputFiles({ name, mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(data)) });
    await page.waitForFunction(() => /^(Verified|Not verified|Could not)/.test(document.querySelector('#receipt-verdict').textContent), null, { timeout: 30000 });
    return page.locator('#receipt-verdict').textContent();
  };
  const verdict = await checkFile(receipt);
  expect(/^Verified/.test(verdict), `Genuine receipt: ${verdict}`);
  expect(receipt.obligationsShown?.[0]?.site === 'air' && /Obligations: the attribution shown with the answer is the one Taipei air stations’ terms require\./.test(await page.locator('#receipt-result').textContent()), 'The receipt should carry and verify the attribution shown');
  expect(/^Not verified/.test(await checkFile({ ...receipt, obligationsShown: [{ site: 'air', attribution: 'Data: someone else.' }] }, 'receipt-edited.json')), 'A changed attribution must not verify');
  const tampered = await checkFile({ ...receipt, answer: receipt.answer.replace('14.66', '15.66') }, 'receipt-edited.json');
  expect(/^Not verified/.test(tampered), 'A changed figure was not caught');
  // The shot shows what the video says: one figure changed in the receipt, and it fails.
  await page.locator('#check-receipt').scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${shots}/main-receipt.png` });
  const foreign = await checkFile({ ...receipt, sites: { ...receipt.sites, air: { ...receipt.sites.air, origin: 'https://example.org' } } }, 'receipt-edited.json');
  expect(/^Not verified/.test(foreign) && /not one of this desk/.test(await page.locator('#receipt-result').textContent()), 'A foreign origin was contacted');
  expect(/^Not verified/.test(await checkFile({ ...receipt, sites: {}, answer: 'No figures here.' }, 'receipt-edited.json')), 'A receipt with no release must not verify');
  // A receipt from the publisher's private server: checked by its Ed25519 signatures, with no server and no model.
  await page.locator('#private-sample').click();
  await page.waitForFunction(() => /^(Verified|Not verified|Could not)/.test(document.querySelector('#receipt-verdict').textContent), null, { timeout: 30000 });
  const privateText = await page.locator('#receipt-result').textContent();
  await page.locator('#check-receipt').screenshot({ path: `${shots}/main-receipt-private.png` });
  expect(/^Verified: every release carries a valid signature from the publisher’s key/.test(await page.locator('#receipt-verdict').textContent()) && /Publisher’s key: Ed25519, SHA-256 [0-9a-f]{16}…, the key Northside Clinics \(sample\) publishes at 127\.0\.0\.1:8823\/\.well-known\/tessera-key\./.test(privateText) && /refused/.test(privateText) && /Answer: all 4 figures trace to the signed release/.test(privateText), `The private server's sample receipt should verify: ${privateText}`);
  const sample = await page.evaluate(() => fetch('./private-receipt-sample.json', { cache: 'no-store' }).then(response => response.json()));
  const forged = structuredClone(sample);
  forged.releases[0].body = forged.releases[0].body.replace('"count":2112', '"count":2113');
  expect(/^Not verified/.test(await checkFile(forged, 'private-edited.json')) && /signature does not match/.test(await page.locator('#receipt-result').textContent()), 'A changed figure in a signed release must fail its signature');
  expect(/^Not verified/.test(await checkFile({ ...sample, answer: sample.answer.replace('466', '467') }, 'private-edited.json')), 'An answer figure the signed release does not hold must not verify');
  // A forger with a key of their own: every signature is valid for that key, but it is not the key the clinic publishes.
  const forgedKey = await page.evaluate(async receipt => {
    const { signedMessage } = await import('/verify.js');
    const pair = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']);
    const b64 = buffer => btoa(String.fromCharCode(...new Uint8Array(buffer)));
    // The same message the server signs: plan, time and release together.
    const message = entry => signedMessage({ route: '/plan', request: { plan: entry.plan }, issuedAt: entry.issuedAt, body: entry.body });
    const releases = await Promise.all(receipt.releases.map(async entry => ({ ...entry, signature: b64(await crypto.subtle.sign({ name: 'Ed25519' }, pair.privateKey, new TextEncoder().encode(message(entry)))) })));
    return { ...receipt, publicKey: b64(await crypto.subtle.exportKey('spki', pair.publicKey)), releases };
  }, sample);
  expect(/^Not verified/.test(await checkFile(forgedKey, 'private-forged-key.json')) && /is not the key Northside Clinics \(sample\) publishes/.test(await page.locator('#receipt-result').textContent()) && (await page.locator('#receipt-result li.ok').count()) >= 4, 'Signatures made with any other key fail at the publisher\u2019s published key, even though each one is valid for its own key');
  // A wrong answer: two real figures swapped between districts turn red, and the edited copy gets no receipt.
  await page.locator('#show-wrong').click();
  expect(await page.locator('#answer .num.bad').count() >= 2 && /attached to the wrong name/.test(await page.locator('#answer-check').textContent()), 'Swapped figures were not marked');
  expect(await page.locator('#download-receipt').isDisabled() && /Edited copy/.test(await page.locator('#run-status').textContent()) && /^No receipt for an edited copy/.test(await page.locator('#receipt-status').textContent()), 'An edited copy must say so and get no receipt, and the note beside the button must agree');
  expect(await page.locator('#edited-banner').isVisible(), 'The edited copy needs a banner above the answer');
  await page.locator('.answer-block').screenshot({ path: `${shots}/main-wrong.png` });
  await page.locator('#edited-banner button', { hasText: 'Show the original answer' }).click();
  expect(await page.locator('#edited-banner').isHidden() && await page.locator('#answer .num.bad').count() === 0 && !(await page.locator('#download-receipt').isDisabled()), 'The original answer comes back, with its receipt');
  await page.locator('#how').screenshot({ path: `${shots}/main-how.png` });
  await page.locator('#open-recorded').click();
  await page.waitForFunction(() => document.querySelectorAll('#answer .num.bad').length === 0);
  await page.locator('#compare .trace-link').first().click();
  await page.locator('#trace-close').click();
  await page.locator('#question').selectOption('breach');
  await page.locator('#open-recorded').click();
  await page.waitForFunction(() => /patient_id/.test(document.querySelector('#released').textContent));
  expect(!(await page.locator('#receipt-verdict').textContent()), 'An earlier receipt result stayed on screen after a new run');
  expect(/identifier/.test(await page.locator('.refused-attempt').first().textContent()), 'Patient-ID refusal not shown');
  expect(/^Then the agent ran · where district = Datong · group by district/.test(await page.locator('.release:has(.refused-attempt) .plan').textContent()), 'The plan that ran after the refusal should say so');
  expect(await page.locator('#governance').isVisible() && /refused a plan grouping by patient_id/.test(await page.locator('#governance').textContent()), 'The refusal should be summarised above the answer');
  expect(/^All \d+ numbers/.test(await page.locator('#answer-check').textContent()), 'Breakdown answer has untraced numbers');
  expect(await page.locator('#run-kind').textContent() === 'Recorded run · qwen2.5:7b · 2026-11-17', 'The answer block says it is a recorded run, and which model');
  expect(await page.locator('table.no-share').count() === 1 && /1,956/.test(await page.locator('#compare').textContent()), 'A question about visits alone shows no share column, and figures read as in the answer');
  expect(/^1 comparable · 0 not comparable · Select/.test(await page.locator('#compare-note').textContent()), `The summary agrees with the rows: ${await page.locator('#compare-note').textContent()}`);
  await page.screenshot({ path: `${shots}/main-breach.png`, fullPage: true });
  // The hosted-model run's shape: the clinic's agent declined before writing a plan, so no site's code ran.
  await page.route('**/recorded-breach.json', route => route.fulfill({ json: { question: 'List each patient’s clinic visits in Datong.', model: 'gemini-3.5-flash-lite', elapsedMs: 5000, modelCalls: 3, answer: 'Northside Clinics refuses to provide the requested information because it involves individual patient records.', answers: {} } }));
  await page.locator('#open-recorded').click();
  await page.waitForFunction(() => /none ran, because the model answered without sending any site a plan/.test(document.querySelector('#governance').textContent));
  expect(await page.locator('#download-receipt').isDisabled() && /^No receipt: no publisher’s code ran/.test(await page.locator('#receipt-status').textContent()), 'No code ran, so no receipt should be offered');
  await page.locator('.answer-block').screenshot({ path: `${shots}/results-no-plan.png` });
  await page.locator('#governance a').click();
  await page.waitForTimeout(800);
  expect(await page.evaluate(() => document.activeElement?.id === 'probe-patients'), 'The link should lead to the patient-ID plan button');
  await page.unroute('**/recorded-breach.json');
  await page.locator('#open-recorded').click();
  await page.waitForFunction(() => /refused a plan grouping by patient_id/.test(document.querySelector('#governance').textContent));
  expect(!(await page.locator('#download-receipt').isDisabled()), 'A run where code ran gets its receipt button back');
  await page.locator('#results').screenshot({ path: `${shots}/results-breach.png` });
  await page.locator('#question').selectOption('detail');
  await page.locator('#open-recorded').click();
  await page.waitForFunction(() => /Then the agent ran · where district = Datong · group by week · /.test(document.querySelector('#released').textContent));
  // The recorded hosted-model run: the clinic's agent read its code's counter-offer and asked again, by week, against its first plan.
  expect(/^First plan · group by week × age band: 16 groups released, 191 hidden, 13% of rows\. The code offered coarser plans, and the agent took one: group by week\.$/.test(await page.locator('.offer-taken').textContent()), `The clinic's agent took its code's counter-offer: ${await page.locator('.offer-taken').textContent()}`);
  expect(/Both sites grouped by week, so the page joins them on it below\./.test(await page.locator('#compare-note').textContent()), 'The same grouping is joined, not refused');
  expect(/where district = Datong/.test(await page.locator('#released').textContent()), 'Plan filters not shown');
  const hidden = await page.locator('#released').textContent();
  expect(/Hidden against the first plan’s release\s*3/.test(hidden), 'The weeks hidden so the second release cannot be subtracted from the first are shown');
  const detailCheck = await page.locator('#answer-check').textContent();
  expect(!/could not be traced/.test(detailCheck), `Detail answer: ${detailCheck}`);
  expect(/Northside Clinics \(sample\) hid 191 groups of the first plan and offered a coarser one, which its agent took \(8 hidden there\)/.test(await page.locator('#governance').textContent()), `The offer taken should be summarised above the answer: ${await page.locator('#governance').textContent()}`);
  expect(await page.locator('#attribution').isVisible() && await page.locator('#answer button.traceable', { hasText: '16.53' }).count() === 1, 'Air figures in the answer should bring the attribution and trace to the air site');
  await page.waitForFunction(() => /joined the two releases by week \(the plan Northside Clinics’ agent took from its code’s counter-offer\)/.test(document.querySelector('#aligned-note').textContent), null, { timeout: 30000 });
  const alignedNote = await page.locator('#aligned-note').textContent();
  const [, released, guarded, ok, total] = alignedNote.match(/code released (\d+) groups, \d+ hidden \((\d+) of them only so the two releases can’t be subtracted\)\. (\d+) of (\d+) week rows are comparable/) ?? [];
  expect(await page.locator('#aligned-rows .cell-bar').count() >= Number(ok) * 2 - 2, 'Each aligned figure has a bar for its size');
  expect(Number(released) === 44 && Number(guarded) === 3 && Number(ok) === 43 && Number(total) === 52 && /the rest were released by one site only/.test(alignedNote), `The page joins every week both sites released, asked against the plan the agent held: ${alignedNote}`);
  expect(await page.locator('#aligned-rows td.okay').count() === Number(ok), 'Every comparable week is a row');
  expect(await page.locator('#aligned-rows tr').count() === Number(total), 'Every week either site released is a row, as the note counts them');
  expect(/swap two groups’ figures/.test(await page.locator('#show-wrong').textContent()) || await page.locator('#show-wrong').isHidden(), 'A single-district answer should not offer to swap districts');
  await page.locator('#download-receipt').click();
  await page.waitForFunction(() => /^(Receipt issued|No receipt)/.test(document.querySelector('#receipt-status').textContent), null, { timeout: 30000 });
  const alignedReceipt = await page.evaluate(() => window.__lastReceipt);
  expect(alignedReceipt.aligned?.on?.join() === 'week', 'The receipt should carry the alignment');
  expect(alignedReceipt.sites.clinic.attempts.length === 2 && alignedReceipt.aligned.other?.release.groups.length === 51, 'The receipt records both of the clinic agent’s plans and the air site’s whole release');
  expect(/^Verified/.test(await checkFile(alignedReceipt)) && /Alignment: Northside Clinics \(sample\) re-asked by week/.test(await page.locator('#receipt-result').textContent()) && /whole release \(51 groups, not cut to 40\) matches/.test(await page.locator('#receipt-result').textContent()), 'The alignment should verify from the receipt');
  const badAlign = structuredClone(alignedReceipt);
  badAlign.aligned.release.groups[0].sum_respiratory += 1;
  expect(/^Not verified/.test(await checkFile(badAlign, 'receipt-edited.json')), 'A changed aligned figure should fail');
  expect(/^Verified/.test(await checkFile(alignedReceipt)), 'The genuine receipt should verify again');
  await page.locator('.compare').screenshot({ path: `${shots}/main-aligned.png` });
  expect(await page.locator('.suppression .cell.on').count() === 16 && await page.locator('.suppression .cell').count() === 208, 'The grid shows the first plan’s 16 released cells of 4 x 52');
  await page.locator('.release:has(.suppression)').screenshot({ path: `${shots}/main-grid.png` });
  // A released cell of the grid opens its trace, like any figure.
  await page.locator('.suppression button.cell.on').first().click();
  expect(await page.locator('#trace').isVisible() && /^Figure/.test(await page.locator('#trace-body').textContent()) && await page.locator('.suppression button.cell.on.tracing').count() === 1, 'A released grid cell should open its trace');
  await page.locator('#trace-close').click();
  await page.screenshot({ path: `${shots}/main-detail.png`, fullPage: true });
  await page.locator('#results').screenshot({ path: `${shots}/results-detail.png` });
  await page.locator('#question').selectOption('compare');
  await page.locator('#open-recorded').click();
  await page.waitForFunction(() => document.querySelectorAll('#compare tr').length === 7);
  for (const [width, height, name] of [[820, 1000, 'tablet'], [390, 844, 'mobile']]) {
    await page.setViewportSize({ width, height });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `Overflow at ${width}`);
    await page.screenshot({ path: `${shots}/main-recorded-${name}.png`, fullPage: true });
  }
  // Public visitors start with no model configured: Run live must explain, not fail or send anything.
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.locator('#settings').evaluate(element => { element.open = true; });
  await page.locator('#router').fill('');
  await page.locator('#run-live').click();
  expect(/Live runs use your own model/.test(await page.locator('#run-status').textContent()), 'Run live without a model gave no guidance');
  expect(!modelCalls.length, 'The recorded path called a model');
  return { passed: true, check, rederived, receipt: verdict, modelCalls: modelCalls.length };
}
