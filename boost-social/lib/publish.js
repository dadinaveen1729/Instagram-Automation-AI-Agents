import { fullText } from './platforms.js';

// Without PUBLISH_WEBHOOK_URL this is test mode: nothing is sent anywhere.
export async function publish(post, webhookUrl = process.env.PUBLISH_WEBHOOK_URL) {
  if (!webhookUrl) return { status: 'test_published', note: 'Test mode: not sent to any platform' };
  const res = await fetch(webhookUrl, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ type: post.type || 'post', commentId: post.commentId, id: post.id, platform: post.platform, text: fullText(post), mediaUrl: post.mediaUrl || null, scheduledAt: post.scheduledAt }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`Webhook answered ${res.status}`);
  return { status: 'sent', note: 'Handed to the webhook. Check the platform to confirm it is live.' };
}
