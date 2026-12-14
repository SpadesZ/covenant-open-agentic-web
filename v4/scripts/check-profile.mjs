// Run the optional upstream builder on the published sources and preserve failures.
// Keep static checks separate from the runtime demonstration.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../public/', import.meta.url));
const args = process.argv.slice(2);
if (args.length && (args.length !== 2 || args[0] !== '--builder')) throw Error('Usage: node v4/scripts/check-profile.mjs [--builder path/to/build_network.mjs]');
const runtime = path.join(root, 'main/vendor/runtime');
for (const site of ['main','air','clinic','library']) {
  const dir = path.join(root, site);
  const read = name => readFileSync(path.join(dir,name));
  const json = name => JSON.parse(read(name));
  const manifest = json('agent-manifest.json');
  const [{name, hocon, front_man}] = manifest.networks;
  const source = name+'.hocon';
  const network = json(hocon);
  assert.deepEqual(json(source), network);
  assert(network.tools.some(t => t.name === front_man && t.instructions));
  assert.deepEqual(json('agent-mcp.json'), manifest.agent_mcp);
  assert.deepEqual(json('.well-known/nsdeploy-agent.json'), manifest.agent_mcp);
  assert.deepEqual(json('.well-known/nsdeploy.json'), manifest.linking);
  assert(Object.hasOwn(json('links.json').networks, name));
  if (site !== 'main') {
    const pin = manifest.coded_tools;
    assert.equal(pin.integrity, 'sha384-'+createHash('sha384').update(read(pin.bundle)).digest('base64'));
    assert(network.tools.some(t=>t.class==='DataSteward' && t.name==='data_steward'));
    assert(network.tools.find(t=>t.name===front_man).tools.includes('data_steward'));
  }
  console.log(site, 'file checks passed');
  if (args.length) {
    const check = spawnSync(process.execPath,[args[1],path.join(dir,source),'--manifest',path.join(dir,'agent-manifest.json'),'--runtime',runtime,'--check'],{encoding:'utf8'});
    if (check.error) throw check.error;
    console.log(site,'builder exit',check.status);
    if (check.status !== 0) {
      console.error(check.stdout,check.stderr);
      process.exitCode=1;
    }
  }
}
