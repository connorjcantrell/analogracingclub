// Race photos in the graph: which pictures belong to each event, in the order
// they were added, and which one is featured. The picture files themselves
// are served from the images directory (see ../images.js); the graph holds
// their public URLs, as the old site's database did.
//
// One named graph, graph/photos, holds every event's photos. Writing replaces
// what it says about one event and leaves the rest alone.
import { graph, rewrite } from '../graph/index.js';
import { graphs, ids, arc, index, triple, ref, int, str, RDF_TYPE, tail } from '../graph/terms.js';
import { IMAGES_URL } from '../images.js';

/** A photo's key under its event: the file name without its extension (content-addressed). */
export const photoKey = (url) => String(url ?? '').split('/').pop().replace(/\.[a-z0-9]+$/i, '');

/** The triples for one event's photos. Pure. */
export function photoTriples(eventId, { images = [], featuredImage = null } = {}) {
  const e = ids.event(eventId);
  const out = [];
  images.forEach((img, i) => {
    const p = ids.photo(eventId, photoKey(img.url));
    out.push(triple(e, arc('photo'), ref(p)), triple(p, RDF_TYPE, ref(arc('Photo'))), triple(p, arc('url'), str(img.url)), triple(p, arc('position'), int(i)));
    if (img.name) out.push(triple(p, arc('fileName'), str(img.name)));
    if (img.bytes != null) out.push(triple(p, arc('byteSize'), int(img.bytes)));
  });
  if (featuredImage && images.some((img) => img.url === featuredImage)) out.push(triple(e, arc('featuredPhoto'), ref(ids.photo(eventId, photoKey(featuredImage)))));
  return out;
}

/**
 * Every event's photos, from the graph's triples. Pure.
 * A Map of event id to { images: [{ url, name, bytes }], featuredImage }.
 */
export function readPhotos(triples) {
  const g = index(triples);
  const out = new Map();
  for (const e of new Set(g.typed(arc('Photo')).map((p) => p.split('/photo/')[0]))) {
    const images = g.links(e, arc('photo'))
      .map((p) => ({ url: g.text(p, arc('url')), name: g.text(p, arc('fileName')) ?? tail(g.text(p, arc('url'))), bytes: g.number(p, arc('byteSize')), position: g.number(p, arc('position')) ?? 0 }))
      .filter((img) => img.url)
      .sort((a, b) => a.position - b.position)
      .map(({ position, ...img }) => img);
    const featured = g.link(e, arc('featuredPhoto'));
    out.set(Number(tail(e)), { images, featuredImage: featured ? g.text(featured, arc('url')) : null });
  }
  return out;
}

export const loadPhotos = async () => readPhotos(await graph().getGraph(graphs.photos));

/** Images are the site's own: under /assets/rounds, as the images directory serves them. */
const ownUrl = (url) => typeof url === 'string' && url.startsWith(`${IMAGES_URL}/`) && !url.includes('..');

/**
 * Set an event's photos: `images` in the order to show them, and the featured
 * one by URL (null for none). Replaces what the graph says about the event.
 */
export async function setPhotos(eventId, { images = [], featuredImage = null } = {}) {
  const id = Number(eventId);
  if (!Number.isInteger(id)) throw new Error('an event id is needed');
  const kept = images.filter((img) => ownUrl(img?.url));
  const e = ids.event(id);
  await rewrite(graphs.photos, (before) => [...before.filter((t) => t.s !== e && !t.s.startsWith(`${e}/photo/`)), ...photoTriples(id, { images: kept, featuredImage })]);
  return kept.length;
}
