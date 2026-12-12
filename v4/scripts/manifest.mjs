// One manifest shape for all three sites, with every block the organisers' template requires.
import fs from 'node:fs';
import path from 'node:path';

export function writeNetwork(dir, { brand, name, network, allowedPeers = [], codedTools = null }) {
  const sampleQueries = network.metadata.sample_queries;
  const text = JSON.stringify(network, null, 2) + '\n';
  fs.writeFileSync(path.join(dir, `${name}.hocon`), text); // JSON is valid HOCON; the checker compiles this source
  fs.writeFileSync(path.join(dir, `${name}.network.json`), text);
  const manifest = {
    brand,
    networks: [{ name, front_man: name, hocon: `./${name}.network.json`, description: network.metadata.description, sample_queries: sampleQueries }],
    llm_router: { base_url: 'https://api.otari.ai/api/v1', byok_router: 'https://api.otari.ai/api/v1', mock: false },
    allowed_peers: allowedPeers,
    peer_policy: { mode: 'closed', deny_origins: [] },
    deployment: { mode: 'static', self_contained_runtime: true, direct_byok: true, browser_mock: false, public_mcp_facade: false },
    agent_mcp: { protocol: 'nsdeploy-agent-mcp/v1', network: name, front_man: name, available: false, reason: 'Static browser site. No hosted MCP facade.' },
    linking: { protocol: 'nsdeploy-link/v1', exports: [{ network: name, front_man: name, aliases: [name], url: name }], imports: [], link_updates: { mode: 'browser-local' } }
  };
  if (codedTools) manifest.coded_tools = codedTools;
  // MVP Profile 0.2 §3.3: links.json is one of the minimum public files. These networks name their peers by full URL,
  // so there are no symbolic references to bind; the file still says so, and a runtime that reads it gets valid JSON.
  fs.writeFileSync(path.join(dir, 'links.json'), JSON.stringify({ version: 1, networks: { [name]: {} } }, null, 2) + '\n');
  fs.writeFileSync(path.join(dir, 'agent-manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
}
