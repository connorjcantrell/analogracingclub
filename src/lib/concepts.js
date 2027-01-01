// The concepts the pages show, by slug, as the concept graph names them
// (kept in Rune, stored in Fluree). The layout sends the summary of
// each one to the browser (see routes/+layout.server.js), and the pages read
// them from there: a tooltip or a term summary shows the concept's own
// definition, written once in the concept graph.
//
// To give a label a summary, define its concept in the concept graph, add
// the slug here and use it on the page.
export const UI_CONCEPTS = [
  // Stake page
  'stake', 'incidents-per-corner', 'provisional',
  // Standings and results
  'standings', 'dropped-round', 'double-points', 'fast-four', 'positions-gained', 'lap-led', 'lap-led-bonus',
  'qualifying', 'heat', 'feature',
  // Profile
  'profile', 'performance-rank', 'cleanliness-rank',
  // Polls
  'poll', 'car-poll', 'track-poll', 'schedule-poll', 'stake-points', 'ballot', 'tally', 'poll-status', 'shortlist', 'follow-on-poll', 'polls-page',
  'winner-count', 'no-repeat-rule', 'round-count', 'tie-break',
  // Accounts
  'account', 'driver-account', 'invitation',
  // Admin
  'season', 'championship', 'championship-status', 'schedule', 'points-format',
  'championship-round', 'single-session', 'special-event', 'stake-exclusion',
];

/** A concept's definition, from the summaries the layout loaded, or `fallback` when the concept graph has none. */
export const definitionOf = (terms, slug, fallback = undefined) => terms?.[slug]?.definition ?? fallback;
