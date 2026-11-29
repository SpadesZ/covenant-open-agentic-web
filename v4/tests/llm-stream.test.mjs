import test from 'node:test';
import assert from 'node:assert/strict';
import { LlmClient } from '../../app/vendor/runtime/llm.js';

const stream = chunks => new Response(chunks.map(chunk => `data: ${JSON.stringify(chunk)}\n\n`).join('') + 'data: [DONE]\n\n');
const read = chunks => new LlmClient({ baseUrl: 'http://x' })._readSse(stream(chunks));

test('OpenAI-style streaming: one call per index, sent in pieces', async () => {
  const { toolCalls } = await read([
    { choices: [{ delta: { tool_calls: [{ index: 0, id: 'a', function: { name: 'air_', arguments: '{"req' } }] } }] },
    { choices: [{ delta: { tool_calls: [{ index: 0, function: { name: 'steward', arguments: 'uest":"x"}' } }] } }] },
    { choices: [{ delta: { tool_calls: [{ index: 1, id: 'b', function: { name: 'clinic_steward', arguments: '{"request":"y"}' } }] } }] }
  ]);
  assert.deepEqual(toolCalls.map(call => [call.id, call.function.name, call.function.arguments]), [['a', 'air_steward', '{"request":"x"}'], ['b', 'clinic_steward', '{"request":"y"}']]);
});

test('Gemini-style streaming: parallel calls arrive whole at index 0 and stay separate, keeping their signatures', async () => {
  const { toolCalls } = await read([
    { choices: [{ delta: { tool_calls: [{ index: 0, id: 'g1', extra_content: { google: { thought_signature: 's1' } }, function: { name: 'air_steward', arguments: '{"request":"x"}' } }] } }] },
    { choices: [{ delta: { tool_calls: [{ index: 0, id: 'g2', function: { name: 'clinic_steward', arguments: '{"request":"y"}' } }] } }] }
  ]);
  assert.deepEqual(toolCalls.map(call => call.function.name), ['air_steward', 'clinic_steward']);
  assert.equal(toolCalls[0].extra_content.google.thought_signature, 's1');
});
