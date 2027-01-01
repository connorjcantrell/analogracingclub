// The Discord member link (https://analogracingclub.com/concept/discord-member-link):
// who a driver is on Discord: the user ids the admin has entered on the
// accounts page, kept in the graph (one triple per driver), and the mention
// that stands for a driver in a message.
import { graph, rewrite } from '../graph/index.js';
import { graphs, ids, arc, triple, str, tail } from '../graph/terms.js';

/** Map custId → Discord user id. */
export async function loadLinks() {
  const out = new Map();
  for (const t of await graph().getGraph(graphs.discordMembers)) if (t.p === arc('discordUserId') && t.o.value) out.set(Number(tail(t.s)), t.o.value);
  return out;
}

/** Link a driver to a Discord user (or with null unlink them). Returns the id kept, or null. */
export async function setLink(custId, discordUserId) {
  const id = String(discordUserId ?? '').trim();
  if (id && !/^\d{5,30}$/.test(id)) throw new Error('not a Discord user id');
  const s = ids.driver(Number(custId));
  await rewrite(graphs.discordMembers, (before) => [...before.filter((t) => t.s !== s), ...(id ? [triple(s, arc('discordUserId'), str(id))] : [])]);
  return id || null;
}

/**
 * Pure. How a driver is named in a message: tagged (`<@id>`) when `links`
 * knows them on Discord, else by name. `d` is { custId, name }.
 */
export const tag = (links, d) => (links?.get(d.custId) ? `<@${links.get(d.custId)}>` : d.name);

/** Pure. The user ids a message tags, in order, each once: what the webhook is allowed to notify. */
export const mentionedUsers = (text) => [...new Set([...text.matchAll(/<@(\d+)>/g)].map((m) => m[1]))];

/** Pure. The role ids a message tags, in order, each once. */
export const mentionedRoles = (text) => [...new Set([...text.matchAll(/<@&(\d+)>/g)].map((m) => m[1]))];
