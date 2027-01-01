// Upload event files from the command line, through the same steps as the
// admin page:
//
//   npm run ingest -- <file.json> --championship <slug> --round <n>
//   npm run ingest -- <file.json> --single [--format <id>] [--name "Event name"]   (Incremental unless a format is named)
//   npm run ingest -- <file.json> --special --format <id> [--name "Event name"]
//   add --no-stake to leave the event out of stake
//
// It needs the stack running (see the README), with the same environment the
// app reads: FLUREE_URL, STORE_ENDPOINT, STORE_ACCESS_KEY, STORE_SECRET_KEY.
import { readFile } from 'node:fs/promises';
import { uploadEvent } from './index.js';
import { EVENT_KINDS } from '../club/index.js';
import { loadPointsFormats } from '../points/index.js';

const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const value = (name) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : null; };
const file = args.find((a, i) => !a.startsWith('--') && !(args[i - 1] ?? '').match(/^--(championship|round|format|name)$/));

if (!file) {
  console.error('usage: npm run ingest -- <file.json> (--championship <slug> --round <n> | --single [--format <id>] | --special --format <id>) [--name "..."] [--no-stake]');
  process.exit(1);
}
const stakeExcluded = flag('no-stake');
const what = flag('single') || flag('special')
  ? { kind: flag('special') ? EVENT_KINDS.special : EVENT_KINDS.single, name: value('name'), pointsFormat: value('format'), stakeExcluded }
  : { kind: EVENT_KINDS.round, championship: value('championship'), round: Number(value('round')), stakeExcluded };

try {
  await loadPointsFormats();
  const out = await uploadEvent(await readFile(file), what);
  console.log(`uploaded event ${out.eventId}: ${out.track}, ${out.drivers} drivers, ${out.results} classified results, season ${out.season ?? 'none'}`);
} catch (e) {
  console.error(`upload failed: ${e.message}`);
  process.exit(1);
}
