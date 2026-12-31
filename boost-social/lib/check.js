import Anthropic from '@anthropic-ai/sdk';
import { hasClaude } from './generate.js';

// Asks each outside service whether it really answers. Nothing is posted.
export async function checkConnections(env = process.env, deps = {}) {
  const post = deps.fetch || fetch;
  const askClaude = deps.askClaude || (() => new Anthropic().models.retrieve('claude-opus-5-6'));
  const run = async (set, missing, test) => {
    if (!set) return { ok: false, note: missing };
    try {
      return { ok: true, note: await test() };
    } catch (error) {
      return { ok: false, note: `Did not work: ${String(error.message).slice(0, 160)}` };
    }
  };
  return {
    at: new Date().toISOString(),
    claude: await run(deps.askClaude || hasClaude(), 'No key added yet', async () => { await askClaude(); return 'The key works'; }),
    webhook: await run(env.PUBLISH_WEBHOOK_URL, 'No webhook added yet', async () => {
      const res = await post(env.PUBLISH_WEBHOOK_URL, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ type: 'test', text: 'Boost AI connection test. Do not post this.' }),
        signal: AbortSignal.timeout(20_000),
      });
      if (!res.ok) throw new Error(`Webhook answered ${res.status}`);
      return 'The webhook received the test';
    }),
  };
}
