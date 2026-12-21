import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergePhotos, withoutPhoto, withFeatured, photoTriples, readPhotos } from '../src/lib/server/photos/index.js';

const a = { url: '/assets/rounds/1/aaaa.jpg', name: 'a.jpg', bytes: 10 };
const b = { url: '/assets/rounds/1/bbbb.jpg', name: 'b.jpg', bytes: 20 };
const c = { url: '/assets/rounds/1/cccc.png', name: 'c.png', bytes: 30 };

test('added photos go after the existing ones, each URL once, and the featured one stays', () => {
  const cur = { images: [a, b], featuredImage: b.url };
  assert.deepEqual(mergePhotos(cur, [b, c, c]), { images: [a, b, c], featuredImage: b.url });
  assert.deepEqual(mergePhotos(null, [a]), { images: [a], featuredImage: null });
  assert.deepEqual(mergePhotos({ images: [] }, [{ url: a.url }]), { images: [{ url: a.url, name: null, bytes: null }], featuredImage: null });
});

test('removing a photo drops it, and a featured photo that goes stops being featured', () => {
  const cur = { images: [a, b, c], featuredImage: b.url };
  assert.deepEqual(withoutPhoto(cur, b.url), { images: [a, c], featuredImage: null });
  assert.deepEqual(withoutPhoto(cur, a.url), { images: [b, c], featuredImage: b.url });
  assert.deepEqual(withoutPhoto(cur, '/assets/rounds/1/none.jpg'), cur);
});

test('only one of the event\'s own photos can be featured; null clears it', () => {
  const cur = { images: [a, b], featuredImage: a.url };
  assert.deepEqual(withFeatured(cur, b.url), { images: [a, b], featuredImage: b.url });
  assert.deepEqual(withFeatured(cur, null), { images: [a, b], featuredImage: null });
  assert.throws(() => withFeatured(cur, c.url), /not attached/);
});

test('what the helpers produce survives the trip through the graph', () => {
  const next = withFeatured(mergePhotos({ images: [a] }, [b, c]), c.url);
  assert.deepEqual(readPhotos(photoTriples(7, next)).get(7), next);
});
