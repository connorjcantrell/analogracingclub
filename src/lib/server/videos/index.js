// Race videos from YouTube. The admin keeps a list of channels; a poller
// reads each channel's feed and keeps every upload whose description links
// the site. Nothing is matched to a race at that point: a video belongs to
// whichever stored race was the latest to start before it was published,
// and that is worked out when read (see assignVideos), so results uploaded
// after the video appeared still claim it.
//
// One named graph, graph/videos, holds the channels and the videos. Every
// write reads the graph, changes it and puts it back (see ../graph rewrite).
import { graph, rewrite } from '../graph/index.js';
import { graphs, ids, arc, index, triple, ref, int, str, bool, dateTime, tail, RDF_TYPE, RDFS_LABEL } from '../graph/terms.js';
import { snapshot } from '../read/index.js';
import { listSeries } from '../api/queries.js';
import { fetchChannelFeed, resolveChannel, bestThumbnail } from './youtube.js';

// A video is the club's when its description names the site. The title does
// not count, and neither does the club's name on its own: creators opt a
// video in by putting the domain in the description. Case doesn't matter.
export const PHRASE = 'analogracingclub.com';

// A live stream or upload that goes up shortly before a race starts is about
// that race, not the previous one: the window for a race opens this long
// before its session start.
export const LEAD_MS = 3 * 60 * 60 * 1000;

const norm = (s) => String(s ?? '').toLowerCase().replace(/\s+/g, ' ');

/** Does the video's description name the site? */
export const mentionsClub = (v) => norm(v?.description).includes(PHRASE);

const iso = (v) => (v == null ? null : new Date(v).toISOString());

/** The video kept for a matched feed entry (no description: only the match matters). Pure. */
export const toStored = (v, channel, now = new Date()) => ({
  id: v.videoId,
  channelId: channel.id,
  channelName: channel.name,
  title: v.title,
  thumbnail: v.thumbnail,
  url: `https://www.youtube.com/watch?v=${v.videoId}`,
  publishedAt: iso(v.publishedAt),
  hidden: false,
  fetchedAt: iso(now),
});

/** The public shape of a stored video. */
export const publicVideo = (v) => ({
  id: v.id, title: v.title, channel: v.channelName, thumbnail: v.thumbnail, url: v.url, publishedAt: v.publishedAt,
});

// ---- The graph --------------------------------------------------------------

const CHANNEL = arc('Channel');
const VIDEO = arc('Video');

/** The triples for the channels and videos. Pure. */
export function videoTriples({ channels = [], videos = [] } = {}) {
  const out = [];
  for (const c of channels) {
    const s = ids.channel(c.id);
    out.push(triple(s, RDF_TYPE, ref(CHANNEL)), triple(s, RDFS_LABEL, str(c.name ?? c.id)), triple(s, arc('url'), str(c.url)));
    if (c.addedAt) out.push(triple(s, arc('addedAt'), dateTime(c.addedAt)));
    if (c.lastPolledAt) out.push(triple(s, arc('lastPolledAt'), dateTime(c.lastPolledAt)));
    if (c.lastError) out.push(triple(s, arc('lastError'), str(c.lastError)));
    out.push(triple(s, arc('matchedCount'), int(c.lastCount ?? 0)));
  }
  for (const v of videos) {
    const s = ids.video(v.id);
    out.push(triple(s, RDF_TYPE, ref(VIDEO)), triple(s, arc('channel'), ref(ids.channel(v.channelId))), triple(s, RDFS_LABEL, str(v.title ?? '')));
    out.push(triple(s, arc('thumbnail'), str(v.thumbnail)), triple(s, arc('url'), str(v.url)), triple(s, arc('hidden'), bool(v.hidden)));
    if (v.publishedAt) out.push(triple(s, arc('publishedAt'), dateTime(v.publishedAt)));
    if (v.fetchedAt) out.push(triple(s, arc('fetchedAt'), dateTime(v.fetchedAt)));
  }
  return out;
}

/**
 * The channels and videos the graph's triples describe. Pure.
 * Channels in the order they were added; videos newest first, each naming
 * its channel.
 */
export function readVideos(triples) {
  const g = index(triples);
  const channels = g.typed(CHANNEL).map((s) => ({
    id: tail(s), name: g.text(s, RDFS_LABEL) ?? tail(s), url: g.text(s, arc('url')),
    addedAt: iso(g.text(s, arc('addedAt'))), lastPolledAt: iso(g.text(s, arc('lastPolledAt'))),
    lastError: g.text(s, arc('lastError')), lastCount: g.number(s, arc('matchedCount')) ?? 0,
  })).sort((a, b) => (a.addedAt ?? '').localeCompare(b.addedAt ?? '') || a.id.localeCompare(b.id));
  const nameOf = new Map(channels.map((c) => [c.id, c.name]));
  const videos = g.typed(VIDEO).map((s) => {
    const channelId = tail(g.link(s, arc('channel')) ?? '');
    return {
      id: tail(s), channelId, channelName: nameOf.get(channelId) ?? channelId,
      title: g.text(s, RDFS_LABEL) ?? '', thumbnail: g.text(s, arc('thumbnail')), url: g.text(s, arc('url')),
      publishedAt: iso(g.text(s, arc('publishedAt'))), hidden: g.flag(s, arc('hidden')) ?? false, fetchedAt: iso(g.text(s, arc('fetchedAt'))),
    };
  }).sort((a, b) => (b.publishedAt ?? '').localeCompare(a.publishedAt ?? '') || a.id.localeCompare(b.id));
  return { channels, videos };
}

export const loadVideos = async () => readVideos(await graph().getGraph(graphs.videos));

/** Read the graph, let `fn` turn { channels, videos } into the next state, and put it back. */
const change = (fn) => rewrite(graphs.videos, (before) => videoTriples(fn(readVideos(before))));

// ---- Assigning videos to races ----------------------------------------------

/**
 * Bucket videos onto events: each video goes to the event with the latest
 * start that precedes its publish time (less the lead window). Videos before
 * the first event, or with no publish time, are left out. Pure.
 * `events` are { _id, startTime } (any order); returns Map eventId to videos
 * (newest first).
 */
export function assignVideos(events, videos) {
  const starts = events
    .map((e) => ({ id: e._id, at: new Date(e.startTime ?? NaN).getTime() - LEAD_MS }))
    .filter((e) => Number.isFinite(e.at))
    .sort((a, b) => a.at - b.at);
  const out = new Map();
  for (const v of videos) {
    const t = new Date(v.publishedAt ?? NaN).getTime();
    if (!Number.isFinite(t)) continue;
    let hit = null;
    for (const e of starts) { if (e.at <= t) hit = e; else break; }
    if (!hit) continue;
    if (!out.has(hit.id)) out.set(hit.id, []);
    out.get(hit.id).push(v);
  }
  for (const list of out.values()) list.sort((a, b) => new Date(b.publishedAt) - new Date(a.publishedAt));
  return out;
}

/** Pure. The race a video is shown under, for its caption: { series, round, title, track, href }. */
export const eventCaption = (e, seriesName) => (!e ? null : {
  series: e.seriesSlug ? seriesName.get(e.seriesSlug) ?? e.seriesSlug : null,
  round: e.seriesSlug ? e.round ?? null : null,
  title: e.seriesSlug ? null : e.title ?? null,
  track: e.track?.name ?? null,
  href: `/results/${encodeURIComponent(e._id)}`,
});

/** The stored events, as assignVideos wants them, and the championships' names. */
async function races() {
  const [{ docs }, series] = await Promise.all([snapshot(), listSeries()]);
  return { events: docs, seriesName: new Map(series.map((s) => [s.slug, s.name])) };
}

/** Map eventId to public videos, for every stored event that has any. */
export async function videosByEvent({ includeHidden = false } = {}) {
  const [{ events }, { videos }] = await Promise.all([races(), loadVideos()]);
  const map = assignVideos(events, includeHidden ? videos : videos.filter((v) => !v.hidden));
  for (const [k, list] of map) map.set(k, list.map(publicVideo));
  return map;
}

/**
 * Every video shown on the site, newest first, for the /videos page. Each
 * carries the race it belongs to (null when none ran before it) so the page
 * can caption it and link to that round's results.
 */
export async function listVideosPublic() {
  const [{ events, seriesName }, { videos }] = await Promise.all([races(), loadVideos()]);
  const shown = videos.filter((v) => !v.hidden);
  const eventById = new Map(events.map((e) => [e._id, e]));
  const eventOf = new Map();
  for (const [id, list] of assignVideos(events, shown)) for (const v of list) eventOf.set(v.id, eventById.get(id));
  return shown.map((v) => ({ ...publicVideo(v), event: eventCaption(eventOf.get(v.id), seriesName) }));
}

// ---- Channels ---------------------------------------------------------------

export const listChannels = async () => (await loadVideos()).channels;

/** Follow a channel from a URL, @handle or id; reads it right away. { error } or { ok, channel, added }. */
export async function addChannel(input, now = new Date()) {
  let resolved;
  try { resolved = await resolveChannel(input); }
  catch (e) { return { error: e.message }; }
  if ((await loadVideos()).channels.some((c) => c.id === resolved.id)) return { error: `${resolved.name} is already listed` };
  const channel = { id: resolved.id, name: resolved.name, url: resolved.url, addedAt: iso(now), lastPolledAt: null, lastError: null, lastCount: 0 };
  await change((cur) => ({ ...cur, channels: [...cur.channels, channel] }));
  const polled = await pollChannel(channel, now);
  return { ok: true, channel, added: polled.added ?? 0 };
}

/** Stop following a channel; every video it contributed goes too. */
export async function removeChannel(id) {
  let removed = 0;
  let found = false;
  await change((cur) => {
    found = cur.channels.some((c) => c.id === id);
    removed = cur.videos.filter((v) => v.channelId === id).length;
    return { channels: cur.channels.filter((c) => c.id !== id), videos: cur.videos.filter((v) => v.channelId !== id) };
  });
  return found ? { ok: true, videos: removed } : { error: 'channel not found' };
}

// ---- Polling ----------------------------------------------------------------

/**
 * Pure. The channels and videos after one channel's feed was read: `hits` are
 * the feed's entries that name the site. A video seen before keeps the
 * thumbnail already resolved and whatever the admin set (hidden); a new one
 * takes the thumbnail from `thumbnails` (video id to URL), else the feed's.
 */
export function withPoll(cur, channel, { name, hits, thumbnails = new Map(), now = new Date(), error = null }) {
  const ch = { ...channel, name: name || channel.name, lastPolledAt: iso(now), lastError: error, lastCount: error ? channel.lastCount ?? 0 : hits.length };
  const channels = cur.channels.map((c) => (c.id === channel.id ? ch : c));
  if (error) return { channels, videos: cur.videos };
  const byId = new Map(cur.videos.map((v) => [v.id, v]));
  let added = 0;
  for (const v of hits) {
    const doc = toStored(v, ch, now);
    const known = byId.get(doc.id);
    if (known) byId.set(doc.id, { ...doc, hidden: known.hidden, thumbnail: known.thumbnail });
    else { byId.set(doc.id, { ...doc, thumbnail: thumbnails.get(doc.id) ?? doc.thumbnail }); added++; }
  }
  return { channels, videos: [...byId.values()], added };
}

/** Read one channel's feed and keep the uploads that link the site. */
export async function pollChannel(channel, now = new Date()) {
  let feed;
  try { feed = await fetchChannelFeed(channel.id); }
  catch (e) {
    await change((cur) => withPoll(cur, channel, { hits: [], now, error: e.message }));
    return { error: e.message };
  }
  const hits = feed.videos.filter(mentionsClub);
  // A new video's sharpest thumbnail takes a request or two: found before the graph is touched.
  const known = new Set((await loadVideos()).videos.map((v) => v.id));
  const thumbnails = new Map();
  for (const v of hits) if (!known.has(v.videoId)) thumbnails.set(v.videoId, await bestThumbnail(v.videoId));
  let added = 0;
  await change((cur) => { const next = withPoll(cur, channel, { name: feed.name, hits, thumbnails, now }); added = next.added; return next; });
  return { ok: true, added, matched: hits.length };
}

/** Poll every channel; returns per-channel outcomes. */
export async function pollAll(now = new Date()) {
  const out = [];
  for (const ch of await listChannels()) out.push({ channel: ch.name, ...(await pollChannel(ch, now)) });
  return out;
}

// ---- Videos (admin) ---------------------------------------------------------

/** Every stored video, newest first, each with the event it currently belongs to (or null). */
export async function listVideosAdmin() {
  const [{ events, seriesName }, { videos }] = await Promise.all([races(), loadVideos()]);
  const eventById = new Map(events.map((e) => [e._id, e]));
  const eventOf = new Map();
  for (const [id, list] of assignVideos(events, videos)) for (const v of list) eventOf.set(v.id, eventById.get(id));
  return videos.map((v) => ({ ...v, event: eventCaption(eventOf.get(v.id), seriesName) }));
}

/** Hide or show a video on the site. */
export async function setVideoHidden(id, hidden) {
  let found = false;
  await change((cur) => ({ ...cur, videos: cur.videos.map((v) => (v.id === id ? (found = true, { ...v, hidden: !!hidden }) : v)) }));
  return found ? { ok: true } : { error: 'video not found' };
}

// ---- The port ---------------------------------------------------------------

/**
 * Put channels and videos the old site kept into the graph, as its database
 * held them (`_id` keys, `channelName` on each video). Those already there
 * are left as they are. Returns how many of each were added.
 */
export async function importVideos({ channels = [], videos = [] }) {
  const added = { channels: 0, videos: 0 };
  await change((cur) => {
    const haveC = new Set(cur.channels.map((c) => c.id)), haveV = new Set(cur.videos.map((v) => v.id));
    const nextC = [...cur.channels], nextV = [...cur.videos];
    for (const c of channels) {
      if (haveC.has(c._id ?? c.id)) continue;
      nextC.push({ id: c._id ?? c.id, name: c.name, url: c.url, addedAt: iso(c.addedAt), lastPolledAt: iso(c.lastPolledAt), lastError: c.lastError ?? null, lastCount: c.lastCount ?? 0 });
      added.channels++;
    }
    for (const v of videos) {
      if (haveV.has(v._id ?? v.id)) continue;
      nextV.push({ id: v._id ?? v.id, channelId: v.channelId, channelName: v.channelName, title: v.title, thumbnail: v.thumbnail, url: v.url, publishedAt: iso(v.publishedAt), hidden: !!v.hidden, fetchedAt: iso(v.fetchedAt) });
      added.videos++;
    }
    return { channels: nextC, videos: nextV };
  });
  return added;
}
