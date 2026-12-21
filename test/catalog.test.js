// The car and track catalogs: generated files, loaded into the graph in
// namespaces of their own, and read from there for the admin's poll form.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { useGraph, memoryGraph, graph } from '../src/lib/server/graph/index.js';
import { graphs } from '../src/lib/server/graph/terms.js';
import { parseCatalog, loadCatalog, readCatalog, nameSeries, pictureIndex, optionPictures, forgetPictures, nameKey, trackIndex, trackOfLabel, trackResolver, SERIES_NS, TRACKS_NS } from '../src/lib/server/catalog/index.js';

test('a nested car or layout gets an address under its series or track', () => {
  const triples = parseCatalog(`@prefix arc: <https://analogracingclub.com/ns#> . @prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> . @prefix dct: <http://purl.org/dc/terms/> .
    <https://analogracingclub.com/tracks/x> a arc:Track ; rdfs:label "X" ; arc:hasLayout [ dct:identifier "full" ; arc:layoutName "Full" ] , [ dct:identifier "short" ; arc:layoutName "Short" ] .`);
  assert.deepEqual(triples.filter((t) => t.p.endsWith('hasLayout')).map((t) => t.o.iri), [`${TRACKS_NS}x/full`, `${TRACKS_NS}x/short`]);
  assert.ok(triples.every((t) => !t.s.startsWith('_:') && !(t.o.iri ?? '').startsWith('_:')));
  assert.throws(() => parseCatalog('@prefix arc: <https://analogracingclub.com/ns#> . <https://analogracingclub.com/tracks/x> arc:hasLayout [ arc:layoutName "No id" ] .'), /has no identifier/);
});

test('the catalogs load into graphs of their own and read back: series with their cars, tracks with their layouts', async () => {
  useGraph(memoryGraph());
  const loaded = await loadCatalog();
  const { series, tracks } = await readCatalog();
  assert.deepEqual(loaded, { series: series.length, tracks: tracks.length });
  assert.ok((await graph().getGraph(graphs.cars)).every((t) => !t.s.startsWith(TRACKS_NS)));
  // A series is what a car poll is voted on: Supercars Gen 3 is one option, two cars.
  const supercars = series.find((s) => s.slug === 'supercars-gen-3');
  assert.equal(supercars.iri, `${SERIES_NS}supercars-gen-3`);
  assert.deepEqual([supercars.name, supercars.sourceName, supercars.analog, supercars.club], ['Supercars Gen 3', 'Gen 3 Australian Supercars', true, true]);
  assert.deepEqual(supercars.cars.map((c) => c.slug).sort(), ['supercars-chevrolet-camaro-gen3', 'supercars-ford-mustang-gen3']);
  assert.match(supercars.basis, /mentions neither traction control nor ABS/);
  assert.ok(supercars.cars.every((c) => c.image.startsWith('/catalog/cars/') && c.page.startsWith('https://www.iracing.com/cars/')));
  // Analog is said with its basis; a series whose manual describes traction control or ABS is not analog.
  const analog = series.filter((s) => s.analog === true);
  assert.ok(analog.length >= 30 && analog.every((s) => s.basis));
  assert.equal(series.filter((s) => s.club).length, 26);
  assert.ok(series.filter((s) => s.club).every((s) => s.analog === true));
  assert.equal(series.find((s) => s.slug === 'ferrari-296-gt3').analog, false);
  assert.equal(series.find((s) => s.slug === 'super-formula-sf23').analog, null);
  // The file is the image's only source: every picture named in it exists.
  for (const c of analog.flatMap((s) => s.cars)) assert.ok(readFileSync(new URL(`../static${c.image}`, import.meta.url)).length > 1000, c.image);

  // Every layout of a track is its own option.
  const road = tracks.find((t) => t.slug === 'road-america');
  assert.ok(road.layouts.length >= 2);
  assert.ok(road.layouts.every((l) => l.iri.startsWith(`${TRACKS_NS}road-america/`) && l.label.startsWith('Road America')));
  assert.equal(new Set(tracks.flatMap((t) => t.layouts.map((l) => l.iri))).size, tracks.reduce((a, t) => a + t.layouts.length, 0));
  assert.ok(tracks.length > 140 && tracks.every((t) => t.layouts.length > 0));
});

test('the admin can give a series a name of their own: it is what the site shows, and the catalog keeps its own', async () => {
  const before = (await readCatalog()).series.find((s) => s.slug === 'nascar-o-reilly');
  assert.deepEqual([before.name, before.sourceName, before.preferredName], ["NASCAR O'Reilly", 'NASCAR Xfinity Series Cars', null]);
  const named = await nameSeries('nascar-o-reilly', '  O\'Reilly   Series ');
  assert.deepEqual([named.name, named.preferredName, named.catalogName, named.sourceName], ["O'Reilly Series", "O'Reilly Series", "NASCAR O'Reilly", 'NASCAR Xfinity Series Cars']);
  // Loading the generated files again does not lose it.
  await loadCatalog();
  assert.equal((await readCatalog()).series.find((s) => s.slug === 'nascar-o-reilly').name, "O'Reilly Series");
  await assert.rejects(nameSeries('nascar-o-reilly', 'SRX'), /another series is already called SRX/);
  await assert.rejects(nameSeries('no-such', 'X'), /series not found/);
  // An empty name goes back to the catalog's.
  assert.equal((await nameSeries('nascar-o-reilly', '')).name, "NASCAR O'Reilly");
  assert.deepEqual((await graph().getGraph(graphs.carNames)).filter((t) => t.s.endsWith('nascar-o-reilly')), []);
});

test('a poll option finds its picture by name: a series by any of its names, a layout by its label', async () => {
  useGraph(memoryGraph());
  forgetPictures();
  await loadCatalog();
  let pictures = await optionPictures();
  const at = (name) => pictures.get(nameKey(name));
  // A series is pictured by its first car that has a picture; case and spacing do not matter.
  assert.match(at('Supercars Gen 3'), /^\/catalog\/cars\/supercars-.+\.jpg$/);
  assert.equal(at('  lotus   79 '), '/catalog/cars/lotus-79.jpg');
  // A track layout by the label the picker writes, pictured by its track; the bare track name answers too.
  const { tracks } = await readCatalog();
  const track = tracks.find((t) => t.image && t.layouts.length > 1);
  assert.equal(at(track.layouts[1].label), track.image);
  assert.equal(at(track.name), track.image);
  // A name the catalogs do not know has none.
  assert.equal(at('A car that was typed in'), undefined);

  // The admin's own name for a series finds the same picture, as soon as it is given.
  await nameSeries('lotus-79', 'Lotus 79 (ground effect)');
  pictures = await optionPictures();
  assert.equal(pictures.get(nameKey('Lotus 79 (ground effect)')), '/catalog/cars/lotus-79.jpg');
  assert.equal(pictures.get(nameKey('Lotus 79')), '/catalog/cars/lotus-79.jpg');
  await nameSeries('lotus-79', '');
});

test('with no catalogs loaded there are no pictures, and nothing fails', async () => {
  useGraph(memoryGraph());
  forgetPictures();
  assert.equal((await optionPictures()).size, 0);
  assert.equal(pictureIndex([], []).size, 0);
});

test('which track an option is: two layouts of one track are the same track, picked from the catalog or typed', async () => {
  useGraph(memoryGraph());
  forgetPictures();
  await loadCatalog();
  const trackOf = await trackResolver();
  // From the catalog: every layout of a track, and the track's bare name.
  assert.equal(trackOf('Lime Rock Park - Classic'), trackOf('Lime Rock Park - Grand Prix'));
  assert.equal(trackOf('Lime Rock Park - Classic'), trackOf('lime rock park'));
  assert.notEqual(trackOf('Lime Rock Park - Classic'), trackOf('Road America - Full Course'));
  // Typed, and not in the catalog: the part before the last " - " names the track.
  assert.equal(trackOf('Belle Isle - 2019'), trackOf('Belle Isle'));
  assert.equal(trackOf('Homestead Miami - Road Course B'), trackOf('homestead miami - Oval'));
  assert.notEqual(trackOf('Belle Isle'), trackOf('Long Beach'));
  // With no catalog at all it still tells tracks apart by name.
  const bare = trackOfLabel(trackIndex([]));
  assert.deepEqual([bare('Sebring - Club') === bare('Sebring - International'), bare('Sebring - Club') === bare('Road America')], [true, false]);
});
