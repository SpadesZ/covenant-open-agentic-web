async (page) => {
  // Real local inference (Ollama qwen2.5:7b), your-own-question path. Does a site agent take the publisher code's
  // counter-offer by itself? Peer consent is auto-approved for this scripted run only.
  page.setDefaultTimeout(1200000);
  await page.goto('http://127.0.0.1:8821/');
  // Consent before contact: nothing is fetched from the data sites until the visitor allows it.
  await page.locator('#consent-allow').click();
  await page.waitForFunction(() => document.querySelector('#site-clinic [data-field=state]').textContent === 'Terms loaded');
  // The page asks on its own dialog before each peer network runs; this scripted run approves each one.
  await page.evaluate(() => new MutationObserver(() => { const dialog = document.querySelector('#consent-dialog'); if (dialog.open) dialog.querySelector('#consent-dialog-allow').click(); }).observe(document.querySelector('#consent-dialog'), { attributes: true, attributeFilter: ['open'] }));
  await page.locator('#question').selectOption('custom');
  await page.locator('#custom-question').fill('Break down respiratory clinic visits in Datong by week and age band, or as finely as the clinic’s terms allow.');
  await page.locator('#run-live').click();
  await page.waitForFunction(() => window.__lastRun || /Run stopped/.test(document.querySelector('#run-status').textContent), null, { timeout: 1200000 });
  return await page.evaluate(() => window.__lastRun ?? { error: document.querySelector('#run-status').textContent });
}
