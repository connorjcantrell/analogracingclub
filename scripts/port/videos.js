// The port of the race videos: the old site's followed channels and matched
// videos, as its database held them, into the graph.
//
//   node scripts/port/videos.js <videos.json>
//
// The file is { channels: [...], videos: [...] } as the old collections held
// them (mongosh: db.channels.find() and db.videos.find()). Runs where the
// app's modules and environment are: inside the app container, or in a
// checkout with FLUREE_URL set. Channels and videos already in the graph are
// left as they are.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const file = process.argv[2];
if (!file) { console.error('usage: node scripts/port/videos.js <videos.json>'); process.exit(2); }

const { importVideos, loadVideos } = await import(pathToFileURL(join(process.cwd(), 'src', 'lib', 'server', 'videos', 'index.js')).href);
const data = JSON.parse(await readFile(file, 'utf8'));
const added = await importVideos(data);
const now = await loadVideos();
console.log(`added ${added.channels} channels and ${added.videos} videos; the graph holds ${now.channels.length} channels and ${now.videos.length} videos`);
