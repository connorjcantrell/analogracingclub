// One message to the club's webhook, as plain text (DISCORD_WEBHOOK_URL,
// Server Settings → Integrations → Webhooks).

/**
 * Nothing in the text is read as a mention by itself; the only mentions that
 * reach anyone are the roles in `roles` (ids; the Good Company role) and the
 * users in `users` (ids; the drivers tagged, see links.js mentionedUsers).
 */
export async function sendMessage(webhookUrl, content, { roles = [], users = [] } = {}) {
  const res = await fetch(`${webhookUrl}${webhookUrl.includes('?') ? '&' : '?'}wait=true`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ content, allowed_mentions: { parse: [], roles, users } }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error(`Discord ${res.status}: ${(await res.text()).slice(0, 200)}`);
}
