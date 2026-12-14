// A home page for each data site, so its address opens a page and not a 404. The page is static (no script): it names
// the publisher, states the terms and the code pin, and links the public files that agents and the data desk read.
// It is not part of the pinned bundle, so writing it changes no pin. Usage: node v4/scripts/site-pages.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SITES = ['air', 'clinic', 'library'];
const ASK_ANY_SITE = ['library']; // not part of the desk's network

const STYLE = `<style>
body { margin: 0; font-family: "Source Sans 3", "Segoe UI", system-ui, sans-serif; color: #14212b; background: #f6f7f5; line-height: 1.5; }
main { max-width: 760px; margin: 0 auto; padding: 40px 5vw 64px; }
h1 { font-size: 32px; line-height: 1.15; margin: 4px 0 12px; }
h2 { font-size: 18px; margin: 28px 0 8px; }
.kind { margin: 0; font-size: 13px; text-transform: uppercase; letter-spacing: .06em; color: #556270; }
.lead { font-size: 18px; color: #556270; margin: 0; }
ul { padding-left: 20px; }
a { color: #0d6b5f; }
code { font-family: ui-monospace, "SFMono-Regular", Consolas, monospace; font-size: 13px; overflow-wrap: anywhere; }
.desk { display: inline-block; margin-top: 24px; padding: 10px 16px; border-radius: 6px; background: #14212b; color: #fff; text-decoration: none; }
</style>
`;

const esc = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const words = list => list.map(name => name.replaceAll('_', ' ')).join(', ');

/** The home page of one data site, from its terms.json and agent-manifest.json. askAnySite: the desk offers this site only
 * in its "Ask any Tessera site" panel, not among its question's sites, so the button says where to try it. */
export function sitePage({ terms, manifest, desk, askAnySite = false }) {
  const rules = terms.rules ?? {};
  const network = manifest.networks?.[0] ?? {};
  const ruleLines = [
    rules.aggregateOnly ? 'Aggregates only: no single row is ever released.' : 'Rows may be released.',
    `Groups of fewer than ${rules.minGroupSize} ${terms.rowNoun ?? 'rows'} are hidden.`,
    ...Object.entries(rules.minSensitiveCount ?? {}).map(([column, min]) => `${column[0].toUpperCase()}${column.slice(1).replaceAll('_', ' ')} counts of 1 to ${min - 1} are hidden.`),
    `Group by at most ${rules.maxGroupColumns} of: ${words(rules.groupable ?? [])}.`,
    `Measures released: ${words(rules.measurable ?? [])}.`,
    'Identifiers cannot be grouped or filtered on.',
    ...(terms.obligations?.attribution ? [`Attribution required: ${terms.obligations.attribution}`] : [])
  ];
  const files = [
    ['agent-manifest.json', 'Agent manifest: the network and the pin of its code'],
    ...(network.hocon ? [[network.hocon.replace(/^\.\//, ''), 'Agent network']] : []),
    ['terms.json', 'Terms: what the code releases and what users owe'],
    ['coded_tools.js', 'Pinned code: the data and the rules that enforce the terms, in one bundle'],
    ['links.json', 'Links: the networks this site shares']
  ];
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(terms.publisher)} · Covenant data site</title>
<link rel="icon" href="data:,">
${STYLE}</head>
<body>
<main>
<p class="kind">Covenant data site</p>
<h1>${esc(terms.publisher)}</h1>
<p class="lead">This site publishes ${esc(terms.dataset)} (version ${esc(terms.version)}) for agents. It has no pages to browse: agents read the files below, and the site’s pinned code decides what any plan may release.</p>
<p>${esc(terms.licence)}</p>
<h2>Terms its code enforces</h2>
<ul>
${ruleLines.map(line => `<li>${esc(line)}</li>`).join('\n')}
</ul>
<h2>Public files</h2>
<ul>
${files.map(([file, label]) => `<li><a href="./${esc(file)}">${esc(file)}</a> · ${esc(label)}</li>`).join('\n')}
</ul>
<p>Code pin: <code>${esc(manifest.coded_tools?.integrity ?? 'none')}</code></p>
<a class="desk" href="${esc(desk)}/${askAnySite ? '#open-site-title' : ''}">${askAnySite ? 'Try it on the Covenant data desk (Ask any Tessera site)' : 'Ask it questions on the Covenant data desk'}</a>
</main>
</body>
</html>
`;
}

/** The page for a path the site does not have. With it, Cloudflare Pages answers a missing path with 404, not the home page. */
export function notFoundPage({ terms }) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Not found · ${esc(terms.publisher)}</title>
<link rel="icon" href="data:,">
${STYLE}</head>
<body>
<main>
<p class="kind">Covenant data site</p>
<h1>Not found</h1>
<p class="lead">${esc(terms.publisher)} has no file at this address.</p>
<p><a href="/">See this site’s terms and public files</a></p>
</main>
</body>
</html>
`;
}

/** The desk's page for a path it does not have, for the same reason. */
export function deskNotFoundPage() {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Not found · Covenant data desk</title>
<link rel="icon" href="data:,">
${STYLE}</head>
<body>
<main>
<p class="kind">Covenant</p>
<h1>Not found</h1>
<p class="lead">The Covenant data desk has no page or file at this address.</p>
<p><a href="/">Open the data desk</a></p>
</main>
</body>
</html>
`;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const desk = JSON.parse(fs.readFileSync(path.join(root, 'build-origins.json'), 'utf8')).main;
  for (const site of SITES) {
    const dir = path.join(root, 'public', site);
    const read = file => JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
    const terms = read('terms.json');
    fs.writeFileSync(path.join(dir, 'index.html'), sitePage({ terms, manifest: read('agent-manifest.json'), desk, askAnySite: ASK_ANY_SITE.includes(site) }));
    fs.writeFileSync(path.join(dir, '404.html'), notFoundPage({ terms }));
    console.log(`${site}: index.html and 404.html written`);
  }
  fs.writeFileSync(path.join(root, 'public/main/404.html'), deskNotFoundPage());
  console.log('main: 404.html written');
}
