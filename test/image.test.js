// The Docker image carries every file the server reads from its working
// directory when it starts. The built server runs from /app with only what the
// Dockerfile's last stage copies there, so a file read from disk at start that
// is not copied is missing on the deployed site and nowhere else: the catalogs
// were once left out this way, and the poll form's picker was empty in Docker
// while it worked under `npm run dev`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, mkdtempSync, cpSync, rmSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { tmpdir } from 'node:os';
import { CONCEPTS_FILE } from '../src/lib/server/config.js';
import { MAPPING_PATH } from '../src/lib/server/lift/index.js';
import { CATALOG_FILES, loadCatalog, readCatalog } from '../src/lib/server/catalog/index.js';
import { useGraph, memoryGraph } from '../src/lib/server/graph/index.js';

const root = process.cwd();
const rel = (p) => relative(root, p).split(sep).join('/');

// What the server reads from disk at start, relative to its working directory.
const READ_AT_START = [rel(CONCEPTS_FILE), rel(MAPPING_PATH), CATALOG_FILES.cars.split(sep).join('/'), CATALOG_FILES.tracks.split(sep).join('/')];

/** The directories and files the last stage of the Dockerfile copies from the checkout into /app. */
function copiedIntoImage() {
  const stages = readFileSync(join(root, 'Dockerfile'), 'utf8').split(/^FROM /m);
  return stages.at(-1).split('\n')
    .map((l) => l.trim().match(/^COPY\s+(?!--from)(.+)$/)?.[1])
    .filter(Boolean)
    .flatMap((args) => { const parts = args.split(/\s+/); const dest = parts.pop(); return parts.map((src) => ({ src: src.replace(/^\.\//, ''), dest: dest.replace(/^\.\//, '') })); });
}

test('the files read at start exist in the checkout', () => {
  for (const f of READ_AT_START) assert.ok(existsSync(join(root, f)), `${f} is missing`);
});

test('the image copies every file the server reads at start', () => {
  const copied = copiedIntoImage();
  for (const f of READ_AT_START) {
    assert.ok(copied.some((c) => c.src === c.dest && (f === c.src || f.startsWith(`${c.src}/`))), `the Dockerfile's last stage does not copy ${f}`);
  }
});

test('.dockerignore keeps none of them out of the build', () => {
  const ignored = readFileSync(join(root, '.dockerignore'), 'utf8').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
  for (const f of READ_AT_START) {
    const top = f.split('/')[0];
    assert.ok(!ignored.includes(top) && !ignored.includes(f), `.dockerignore excludes ${f}`);
    for (const pattern of ignored.filter((p) => p.startsWith('*.'))) assert.ok(!f.endsWith(pattern.slice(1)), `.dockerignore pattern ${pattern} excludes ${f}`);
  }
});

test('the catalogs load from a directory laid out like the image, and not from one without them', async () => {
  const image = mkdtempSync(join(tmpdir(), 'arc-image-'));
  try {
    // Only what the Dockerfile's last stage copies from the checkout.
    for (const { src, dest } of copiedIntoImage()) {
      if (/^package(-lock)?\.json\*?$/.test(src)) continue;
      cpSync(join(root, src), join(image, dest), { recursive: true });
    }
    useGraph(memoryGraph());
    await loadCatalog(image);
    const { series, tracks } = await readCatalog();
    assert.ok(series.length > 0 && tracks.length > 0, 'the picker would have nothing to offer');

    const without = mkdtempSync(join(tmpdir(), 'arc-image-bare-'));
    try { await assert.rejects(loadCatalog(without), /ENOENT/); } finally { rmSync(without, { recursive: true, force: true }); }
  } finally { rmSync(image, { recursive: true, force: true }); }
});
