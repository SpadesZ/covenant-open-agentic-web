async (page) => {
  // Real local inference (Ollama qwen2.5:7b). Peer consent is auto-approved for this scripted run only.
  // Saves the run for the "Open recorded run" button and the full runtime trace as evidence.
  const question = globalThis.__question ?? 'compare';
  page.setDefaultTimeout(600000);
  await page.goto('http://127.0.0.1:8821/');
  // Consent before contact: nothing is fetched from the data sites until the visitor allows it.
  await page.locator('#consent-allow').click();
  await page.waitForFunction(() => document.querySelector('#site-clinic [data-field=state]').textContent === 'Terms loaded');
  // The page asks on its own dialog before each peer network runs; this scripted run approves each one.
  await page.evaluate(() => new MutationObserver(() => { const dialog = document.querySelector('#consent-dialog'); if (dialog.open) dialog.querySelector('#consent-dialog-allow').click(); }).observe(document.querySelector('#consent-dialog'), { attributes: true, attributeFilter: ['open'] }));
  await page.locator('#question').selectOption(question);
  await page.locator('#run-live').click();
  await page.waitForFunction(() => window.__lastRun || /Run stopped/.test(document.querySelector('#run-status').textContent), null, { timeout: 600000 });
  const run = await page.evaluate(() => window.__lastRun ?? { error: document.querySelector('#run-status').textContent });
  return run;
}
