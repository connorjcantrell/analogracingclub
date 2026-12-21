import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseFeed, channelIdFrom, channelPageUrl, channelIdFromPage, bestThumbnail } from '../src/lib/server/videos/youtube.js';
import { mentionsClub, assignVideos, toStored, withPoll, videoTriples, readVideos, LEAD_MS } from '../src/lib/server/videos/index.js';

const FEED = `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns:yt="http://www.youtube.com/xml/schemas/2015" xmlns:media="http://search.yahoo.com/mrss/" xmlns="http://www.w3.org/2005/Atom">
 <yt:channelId>abc</yt:channelId>
 <title>Some Racer</title>
 <entry>
  <id>yt:video:AAA111</id>
  <yt:videoId>AAA111</yt:videoId>
  <yt:channelId>UCabc</yt:channelId>
  <title>Round 3 &amp; a half — Analog Racing Club</title>
  <author><name>Some Racer</name></author>
  <published>2026-09-18T03:10:00+00:00</published>
  <media:group>
   <media:title>Round 3 &amp; a half — Analog Racing Club</media:title>
   <media:thumbnail url="https://i4.ytimg.com/vi/AAA111/hqdefault.jpg" width="480" height="360"/>
   <media:description>Full race from Lime Rock — results at AnalogRacingClub.com
Second line &lt;b&gt;here&lt;/b&gt;</media:description>
  </media:group>
 </entry>
 <entry>
  <yt:videoId>BBB222</yt:videoId>
  <yt:channelId>UCabc</yt:channelId>
  <title>Unrelated short</title>
  <published>2026-09-10T00:00:00+00:00</published>
  <media:group><media:title>Unrelated short</media:title><media:description></media:description></media:group>
 </entry>
</feed>`;

test('parseFeed reads each entry with decoded text, thumbnail and publish time', () => {
  const out = parseFeed(FEED);
  assert.equal(out.length, 2);
  const [a, b] = out;
  assert.equal(a.videoId, 'AAA111');
  assert.equal(a.channelId, 'UCabc');
  assert.equal(a.channelName, 'Some Racer');
  assert.equal(a.title, 'Round 3 & a half — Analog Racing Club');
  assert.equal(a.description, 'Full race from Lime Rock — results at AnalogRacingClub.com\nSecond line <b>here</b>');
  assert.equal(a.thumbnail, 'https://i4.ytimg.com/vi/AAA111/hqdefault.jpg');
  assert.equal(a.publishedAt.toISOString(), '2026-09-18T03:10:00.000Z');
  // Missing thumbnail falls back to the standard URL; the feed title names the channel.
  assert.equal(b.thumbnail, 'https://i.ytimg.com/vi/BBB222/hqdefault.jpg');
  assert.equal(b.channelName, 'Some Racer');
  assert.deepEqual(parseFeed(''), []);
});

test('mentionsClub requires the site domain in the description — not the title, not the club name', () => {
  assert.equal(mentionsClub({ title: 'Sebring onboard', description: 'Results at https://analogracingclub.com/results' }), true);
  assert.equal(mentionsClub({ title: '', description: 'ANALOGRACINGCLUB.COM' }), true);
  assert.equal(mentionsClub({ title: 'analogracingclub.com in the title only', description: 'nothing here' }), false);
  assert.equal(mentionsClub({ title: 'Analog Racing Club round 1', description: 'Racing with the Analog Racing Club again' }), false);
  assert.equal(mentionsClub({ title: '', description: '#analogracingclub' }), false);
  assert.equal(mentionsClub({}), false);
  assert.equal(parseFeed(FEED).filter(mentionsClub).map((v) => v.videoId).join(), 'AAA111');
});

test('channelIdFrom accepts a bare id or a /channel/ URL only', () => {
  assert.equal(channelIdFrom('UCX6OQ3DkcsbYNE6H8uQQuVA'), 'UCX6OQ3DkcsbYNE6H8uQQuVA');
  assert.equal(channelIdFrom(' https://www.youtube.com/channel/UCX6OQ3DkcsbYNE6H8uQQuVA/videos '), 'UCX6OQ3DkcsbYNE6H8uQQuVA');
  assert.equal(channelIdFrom('https://www.youtube.com/@MrBeast'), null);
  assert.equal(channelIdFrom('@MrBeast'), null);
  assert.equal(channelIdFrom(''), null);
});

test('channelPageUrl turns handles and bare domains into a YouTube URL, and rejects other sites', () => {
  assert.equal(channelPageUrl('@MrBeast'), 'https://www.youtube.com/@MrBeast');
  assert.equal(channelPageUrl('youtube.com/c/SomeRacer'), 'https://youtube.com/c/SomeRacer');
  assert.equal(channelPageUrl('https://www.youtube.com/user/racer?sub_confirmation=1#x'), 'https://www.youtube.com/user/racer');
  assert.equal(channelPageUrl('https://vimeo.com/racer'), null);
  assert.equal(channelPageUrl('not a url at all'), null);
  assert.equal(channelPageUrl(''), null);
});

test('channelIdFromPage reads the canonical link, else the identifier meta', () => {
  const canon = '<html><link rel="canonical" href="https://www.youtube.com/channel/UCX6OQ3DkcsbYNE6H8uQQuVA"><script>"channelId":"UCother000000000000000000"</script>';
  assert.equal(channelIdFromPage(canon), 'UCX6OQ3DkcsbYNE6H8uQQuVA');
  assert.equal(channelIdFromPage('<meta itemprop="identifier" content="UCX6OQ3DkcsbYNE6H8uQQuVA">'), 'UCX6OQ3DkcsbYNE6H8uQQuVA');
  assert.equal(channelIdFromPage('<html>nothing</html>'), null);
});

test('bestThumbnail takes the largest file YouTube serves, falling back to hqdefault without asking', async () => {
  const asked = [];
  const only = (sizes) => async (url) => { asked.push(url); return sizes.some((sz) => url.endsWith(`/${sz}.jpg`)); };
  assert.equal(await bestThumbnail('abc', only(['maxresdefault', 'sddefault'])), 'https://i.ytimg.com/vi/abc/maxresdefault.jpg');
  assert.equal(asked.length, 1);
  assert.equal(await bestThumbnail('abc', only(['sddefault'])), 'https://i.ytimg.com/vi/abc/sddefault.jpg');
  assert.equal(await bestThumbnail('abc', only([])), 'https://i.ytimg.com/vi/abc/hqdefault.jpg');
  // hqdefault is never probed — it always exists.
  assert.ok(asked.every((u) => !u.endsWith('/hqdefault.jpg')));
});

test('toStored keeps the fields the site shows, unhidden, keyed by video id', () => {
  const now = new Date('2026-09-18T12:00:00Z');
  const v = parseFeed(FEED)[0];
  assert.deepEqual(toStored(v, { id: 'UCabc', name: 'Some Racer' }, now), {
    id: 'AAA111', channelId: 'UCabc', channelName: 'Some Racer',
    title: 'Round 3 & a half — Analog Racing Club',
    thumbnail: 'https://i4.ytimg.com/vi/AAA111/hqdefault.jpg',
    url: 'https://www.youtube.com/watch?v=AAA111',
    publishedAt: '2026-09-18T03:10:00.000Z', hidden: false, fetchedAt: '2026-09-18T12:00:00.000Z',
  });
});

const CHANNEL = { id: 'UCabc', name: 'Some Racer', url: 'https://www.youtube.com/channel/UCabc', addedAt: '2026-09-01T00:00:00.000Z', lastPolledAt: null, lastError: null, lastCount: 0 };

test('a poll keeps the feed entries that name the site; a video seen before keeps its thumbnail and whether it is hidden', () => {
  const now = new Date('2026-09-18T12:00:00Z');
  const hits = parseFeed(FEED).filter(mentionsClub);
  const first = withPoll({ channels: [CHANNEL], videos: [] }, CHANNEL, { name: 'Some Racer (renamed)', hits, thumbnails: new Map([['AAA111', 'https://i.ytimg.com/vi/AAA111/maxresdefault.jpg']]), now });
  assert.equal(first.added, 1);
  assert.equal(first.videos[0].thumbnail, 'https://i.ytimg.com/vi/AAA111/maxresdefault.jpg');
  assert.deepEqual(first.channels[0], { ...CHANNEL, name: 'Some Racer (renamed)', lastPolledAt: now.toISOString(), lastError: null, lastCount: 1 });
  // Hidden by the admin, then seen again with a new title: still hidden, the resolved thumbnail kept, the title taken.
  const hidden = { ...first, videos: first.videos.map((v) => ({ ...v, hidden: true })) };
  const again = withPoll(hidden, first.channels[0], { hits: hits.map((h) => ({ ...h, title: 'Retitled' })), now });
  assert.equal(again.added, 0);
  assert.deepEqual(again.videos.map((v) => [v.title, v.hidden, v.thumbnail]), [['Retitled', true, 'https://i.ytimg.com/vi/AAA111/maxresdefault.jpg']]);
  // A read that failed: the error is noted on the channel and the videos are left alone.
  const failed = withPoll(again, again.channels[0], { hits: [], now, error: 'HTTP 503 from YouTube' });
  assert.equal(failed.channels[0].lastError, 'HTTP 503 from YouTube');
  assert.equal(failed.channels[0].lastCount, 1);
  assert.deepEqual(failed.videos, again.videos);
});

test('the channels and videos survive the trip through the graph, channels in the order added and videos newest first', () => {
  const other = { ...CHANNEL, id: 'UCzzz', name: 'Other', url: 'https://www.youtube.com/channel/UCzzz', addedAt: '2026-10-01T00:00:00.000Z', lastPolledAt: '2026-10-02T00:00:00.000Z', lastError: 'HTTP 503 from YouTube', lastCount: 2 };
  const v = (id, channel, publishedAt, hidden = false) => ({ id, channelId: channel.id, channelName: channel.name, title: `Video "${id}"`, thumbnail: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`, url: `https://www.youtube.com/watch?v=${id}`, publishedAt, hidden, fetchedAt: '2026-10-03T00:00:00.000Z' });
  const state = { channels: [other, CHANNEL], videos: [v('AAA111', CHANNEL, '2026-09-18T03:10:00.000Z'), v('BBB222', other, '2026-10-01T03:10:00.000Z', true)] };
  const back = readVideos(videoTriples(state));
  assert.deepEqual(back.channels, [CHANNEL, other]);
  assert.deepEqual(back.videos, [state.videos[1], state.videos[0]]);
  assert.deepEqual(readVideos([]), { channels: [], videos: [] });
});

const H = 3_600_000;
const events = [
  { _id: 'r2', startTime: '2026-09-25T02:30:00Z' },
  { _id: 'r1', startTime: '2026-09-18T02:30:00Z' },
  { _id: 'bad', startTime: null },
];
const at = (iso, id = iso) => ({ id, publishedAt: new Date(iso) });

test('assignVideos gives each video to the latest race that started before it', () => {
  const map = assignVideos(events, [
    at('2026-09-18T05:00:00Z', 'same-night'),
    at('2026-09-20T12:00:00Z', 'two-days-later'),
    at('2026-09-25T06:00:00Z', 'after-r2'),
  ]);
  assert.deepEqual([...map.keys()].sort(), ['r1', 'r2']);
  assert.deepEqual(map.get('r1').map((v) => v.id), ['two-days-later', 'same-night']); // newest first
  assert.deepEqual(map.get('r2').map((v) => v.id), ['after-r2']);
});

test('assignVideos opens a race window a few hours early, for streams that go live before the start', () => {
  const r2 = new Date('2026-09-25T02:30:00Z').getTime();
  const map = assignVideos(events, [
    at(new Date(r2 - LEAD_MS + 60_000).toISOString(), 'stream'), // inside the lead window → r2
    at(new Date(r2 - LEAD_MS - 60_000).toISOString(), 'earlier'), // just outside → r1
  ]);
  assert.deepEqual(map.get('r2').map((v) => v.id), ['stream']);
  assert.deepEqual(map.get('r1').map((v) => v.id), ['earlier']);
  assert.ok(LEAD_MS >= H && LEAD_MS <= 6 * H);
});

test('assignVideos drops videos older than every race, with no publish time, or when there are no races', () => {
  const map = assignVideos(events, [at('2026-01-01T00:00:00Z', 'old'), { id: 'nodate', publishedAt: null }]);
  assert.equal(map.size, 0);
  assert.equal(assignVideos([], [at('2026-09-20T00:00:00Z')]).size, 0);
});

// ---- End to end, in memory: the port, then the homepage and results feeds. ----
import { useGraph, memoryGraph } from '../src/lib/server/graph/index.js';
import { useStore, memoryStore } from '../src/lib/server/store/index.js';
import { forgetSnapshot, snapshot } from '../src/lib/server/read/index.js';
import { importVideos, listVideosPublic, videosByEvent, setVideoHidden, removeChannel, listChannels } from '../src/lib/server/videos/index.js';
import { resultsIndex, resultEvent } from '../src/lib/server/results.js';
import { recentVideos } from '../src/lib/server/home.js';
import { setUpClub, uploadLongBeach, LONG_BEACH } from './helpers/club.js';

test('ported videos are shown under the race that ran before them, on the results feeds and the homepage, until hidden or their channel is dropped', async () => {
  useGraph(memoryGraph()); useStore(memoryStore()); forgetSnapshot();
  await setUpClub();
  await uploadLongBeach();
  const { docs } = await snapshot();
  const start = new Date(docs.find((d) => d._id === String(LONG_BEACH)).startTime).getTime();
  const after = (h) => new Date(start + h * 3_600_000).toISOString();
  const channel = { _id: 'UCabc', name: 'Some Racer', url: 'https://www.youtube.com/channel/UCabc', addedAt: '2026-10-01T20:05:57.343Z', lastPolledAt: null, lastError: null, lastCount: 2 };
  const video = (id, publishedAt) => ({ _id: id, channelId: 'UCabc', channelName: 'Some Racer', title: `Video ${id}`, thumbnail: `https://i.ytimg.com/vi/${id}/maxresdefault.jpg`, url: `https://www.youtube.com/watch?v=${id}`, publishedAt, hidden: false, fetchedAt: publishedAt });
  const added = await importVideos({ channels: [channel], videos: [video('AAA111', after(5)), video('BBB222', after(30)), video('OLD000', after(-48))] });
  assert.deepEqual(added, { channels: 1, videos: 3 });
  assert.deepEqual(await importVideos({ channels: [channel], videos: [video('AAA111', after(5))] }), { channels: 0, videos: 0 });

  // Under the race: newest first. The one from two days before has no race before it.
  const byEvent = await videosByEvent();
  assert.deepEqual(byEvent.get(String(LONG_BEACH)).map((v) => v.id), ['BBB222', 'AAA111']);
  const { events } = await resultsIndex();
  assert.deepEqual(events.find((e) => e.id === String(LONG_BEACH)).sub.videos.map((v) => v.id), ['BBB222', 'AAA111']);
  assert.deepEqual((await resultEvent(String(LONG_BEACH))).sub.videos.map((v) => v.id), ['BBB222', 'AAA111']);
  // The /videos page: every video with its race's caption; the homepage row: the newest.
  const feed = await listVideosPublic();
  assert.deepEqual(feed.map((v) => [v.id, v.channel, v.event?.href ?? null]), [['BBB222', 'Some Racer', `/results/${LONG_BEACH}`], ['AAA111', 'Some Racer', `/results/${LONG_BEACH}`], ['OLD000', 'Some Racer', null]]);
  assert.equal(feed[0].event.track, 'Long Beach Street Circuit');
  assert.deepEqual((await recentVideos()).map((v) => v.id), ['BBB222', 'AAA111', 'OLD000']);

  // Hidden: off every feed, still in the graph.
  assert.deepEqual(await setVideoHidden('BBB222', true), { ok: true });
  assert.deepEqual(await setVideoHidden('nope', true), { error: 'video not found' });
  assert.deepEqual((await videosByEvent()).get(String(LONG_BEACH)).map((v) => v.id), ['AAA111']);
  assert.deepEqual((await videosByEvent({ includeHidden: true })).get(String(LONG_BEACH)).map((v) => v.id), ['BBB222', 'AAA111']);

  // The channel dropped: its videos go with it.
  assert.deepEqual(await removeChannel('UCabc'), { ok: true, videos: 3 });
  assert.deepEqual(await removeChannel('UCabc'), { error: 'channel not found' });
  assert.deepEqual(await listChannels(), []);
  assert.deepEqual(await listVideosPublic(), []);
});
