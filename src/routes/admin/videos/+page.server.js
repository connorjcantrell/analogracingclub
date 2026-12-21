import { listChannels, listVideosAdmin } from '$lib/server/videos/index.js';
import { VIDEO_POLL_MINUTES } from '$lib/server/config.js';

// The gate ran in hooks.server.js. The page changes things through
// /api/admin/channels and /api/admin/videos and calls invalidateAll() to run this again.
export async function load() {
  const [channels, videos] = await Promise.all([listChannels(), listVideosAdmin()]);
  return { channels, videos, pollMinutes: VIDEO_POLL_MINUTES };
}
