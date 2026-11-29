// The organisers' builder refuses `class` (coded) tools, although the spec allows coded-tool bundles (MVP Profile 0.2,
// coded-tool sections). To still publish its discovery files for the data sites, run it on a copy whose network omits the
// coded tools, then copy back only agent-mcp.json and .well-known/. The published network keeps its coded tools.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const builder = path.resolve(root, '../app/vendor/scripts/build_network.mjs');
const runtime = path.join(root, 'public/main/vendor/runtime');
for (const site of ['air', 'clinic']) {
  const dir = path.join(root, 'public', site);
  const name = `${site}_steward`;
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), `${site}-discovery-`));
  try {
    fs.cpSync(dir, temp, { recursive: true });
    const network = JSON.parse(fs.readFileSync(path.join(dir, `${name}.hocon`), 'utf8'));
    network.tools = network.tools.filter(tool => !tool.class).map(tool => ({ ...tool, tools: (tool.tools ?? []).filter(ref => !['data_steward', 'describe_terms'].includes(ref)) }));
    fs.writeFileSync(path.join(temp, `${name}.hocon`), JSON.stringify(network, null, 2));
    const run = spawnSync(process.execPath, [builder, path.join(temp, `${name}.hocon`), '--manifest', path.join(temp, 'agent-manifest.json'), '--runtime', runtime], { encoding: 'utf8' });
    if (run.status !== 0) throw new Error(`${site}: ${run.stdout}${run.stderr}`);
    fs.copyFileSync(path.join(temp, 'agent-mcp.json'), path.join(dir, 'agent-mcp.json'));
    fs.cpSync(path.join(temp, '.well-known'), path.join(dir, '.well-known'), { recursive: true });
    console.log(`${site}: discovery files written`);
  } finally { fs.rmSync(temp, { recursive: true, force: true }); }
}
