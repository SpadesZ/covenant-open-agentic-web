// Generate discovery metadata directly from the published manifest, keeping every tool intact.
// Each file maps to one field in NetworkBuilder.addDiscoveryFiles.
import fs from 'node:fs';
for (const site of ['air', 'clinic', 'library']) {
  const dir = new URL('../public/' + site + '/', import.meta.url);
  const {linking, agent_mcp} = JSON.parse(fs.readFileSync(new URL('agent-manifest.json', dir)));
  if (!linking?.exports?.length || !agent_mcp?.network) throw Error('Missing discovery metadata for ' + site);
  fs.mkdirSync(new URL('.well-known/', dir), {recursive:true});
  for (const [file, content] of [
    ['agent-mcp.json', agent_mcp], ['.well-known/nsdeploy-agent.json', agent_mcp],
    ['.well-known/nsdeploy.json', linking]
  ]) {
    fs.writeFileSync(new URL(file, dir), JSON.stringify(content, null, 2) + '\n');
  }
}
