// Build all three sites for given public origins, plus the response headers each host needs.
// Usage: node v4/scripts/build-all.mjs --main https://<main> --air https://<air> --clinic https://<clinic> [--library https://<library>] [--model <name>]
// With no arguments it builds the local preview (127.0.0.1:8821/8822/8823, and the example library site on 8824).
// The library site is not part of the desk's network: the main page's "Ask any Tessera site" panel offers it.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (name, fallback) => { const at = process.argv.indexOf(`--${name}`); return at === -1 ? fallback : process.argv[at + 1]; };
const origins = { main: arg('main', 'http://127.0.0.1:8821'), air: arg('air', 'http://127.0.0.1:8822'), clinic: arg('clinic', 'http://127.0.0.1:8823'), library: arg('library', 'http://127.0.0.1:8824') };
for (const [site, value] of Object.entries(origins)) origins[site] = new URL(value).origin;
const model = arg('model', 'qwen2.5:7b');
const run = (script, extra = []) => {
  const result = spawnSync(process.execPath, [path.join(root, 'scripts', script), ...extra], { stdio: 'inherit' });
  if (result.status !== 0) throw new Error(`${script} failed`);
};
run('build-sites.mjs', ['--model', model]);
run('build-main.mjs', ['--air', origins.air, '--clinic', origins.clinic, '--model', model]);
const packed = spawnSync(process.execPath, [path.join(root, 'tessera-pack/pack.mjs'), '--name', 'library', '--csv', path.join(root, 'tessera-pack/example/library-loans.csv'), '--terms', path.join(root, 'tessera-pack/example/library-loans.terms.json'), '--out', path.join(root, 'public/library'), '--model', model], { stdio: 'inherit' });
if (packed.status !== 0) throw new Error('pack.mjs failed for the library site');
run('discovery-files.mjs');
fs.writeFileSync(path.join(root, 'public/main/other-sites.json'), `${JSON.stringify({ library: origins.library }, null, 2)}\n`);
// The main site passes the organisers' builder as is; let it (re)write its agent-mcp.json and .well-known files.
const organiser = spawnSync(process.execPath, [path.resolve(root, '../app/vendor/scripts/build_network.mjs'), path.join(root, 'public/main/data_desk.hocon'), '--manifest', path.join(root, 'public/main/agent-manifest.json'), '--runtime', path.join(root, 'public/main/vendor/runtime')], { encoding: 'utf8' });
if (organiser.status !== 0) throw new Error(`organiser builder rejected the main site:\n${organiser.stdout}${organiser.stderr}`);

// The runtime refuses to run coded tools unless the caller serves its sandbox worker with this policy.
const WORKER_CSP = "default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'";
const common = [['Access-Control-Allow-Origin', '*'], ['X-Content-Type-Options', 'nosniff']];
for (const site of Object.keys(origins)) {
  const lines = ['/*', ...common.map(([name, value]) => `  ${name}: ${value}`)];
  if (site === 'main') lines.push('/vendor/runtime/sandbox-worker.js', `  Content-Security-Policy: ${WORKER_CSP}`);
  fs.writeFileSync(path.join(root, 'public', site, '_headers'), lines.join('\n') + '\n'); // Cloudflare Pages
}
const firebase = {
  hosting: Object.keys(origins).map(site => ({
    target: site, public: `public/${site}`, ignore: ['firebase.json', '**/.*', '!**/.well-known/**', '_headers'],
    headers: [
      { source: '**', headers: common.map(([key, value]) => ({ key, value })) },
      ...(site === 'main' ? [{ source: '/vendor/runtime/sandbox-worker.js', headers: [{ key: 'Content-Security-Policy', value: WORKER_CSP }] }] : [])
    ]
  }))
};
fs.writeFileSync(path.join(root, 'firebase.json'), JSON.stringify(firebase, null, 2) + '\n');
fs.writeFileSync(path.join(root, 'build-origins.json'), JSON.stringify({ ...origins, model, builtAt: new Date().toISOString() }, null, 2) + '\n');
run('site-pages.mjs'); // each data site's home page, linking back to this build's desk
console.log(`built for ${JSON.stringify(origins)}`);
