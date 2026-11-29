async (page) => {
  // Real local inference (Ollama qwen2.5:7b). Peer consent is auto-approved for this scripted run only.
  // Saves the run for the "Open recorded run" button and the full runtime trace as evidence.
  const question = 'detail';
  page.setDefaultTimeout(1500000);
  await page.goto('http://127.0.0.1:8821/');
  await page.waitForFunction(() => document.querySelector('#site-clinic [data-field=state]').textContent === 'Terms loaded');
  await page.evaluate(() => { window.__autoConsent = true; });
  await page.locator('#question').selectOption(question);
  await page.locator('#run-live').click();
  await page.waitForFunction(() => window.__lastRun || /Run stopped/.test(document.querySelector('#run-status').textContent), null, { timeout: 1500000 });
  const run = await page.evaluate(() => window.__lastRun ?? { error: document.querySelector('#run-status').textContent });
  return run;
}
