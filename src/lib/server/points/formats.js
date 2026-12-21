// The club's points formats, one entry per version.
//
// This file is where a format is written down. When the app starts, every
// entry is loaded into the graph (see ./index.js), and processing reads the
// rules back from there. A version is never edited once an event has used it:
// a rule change is a new entry with the next version number, so an old season
// reprocesses to the same numbers.
//
//   tables      a points table per kind of session: what each finishing
//               position pays, from first place down
//   fieldSize   kinds of session paid by the field-size scale: last place
//               scores 1 and every place above it one more
//   forInversion kinds of session whose table is points for inversion: it pays
//               only when the race after that session started from an
//               inverted grid. The Fast Four's qualifying points are these.
//               A table not listed here pays whatever the grid was.
//   lapLedBonus points for leading at least one lap in a race, paid once per
//               event however many races the driver leads
//
// A kind of session a format does not mention pays nothing.
const upTo = (first, last) => Array.from({ length: first - last + 1 }, (_, i) => first - i);

export const POINTS_FORMATS = [
  {
    // Summer 2026 ran on this before the lap-led bonus came in with v1.
    name: 'fast-four', version: 0, label: 'Fast Four v0',
    description: 'Summer 2026: qualifying 7-5-3-1, paid only when the next race starts from an inverted grid. Feature 20-18-16-14-12, then 11 down to 1 for 16th. No points for leading a lap.',
    tables: { qualifying: [7, 5, 3, 1], feature: [20, 18, 16, 14, 12, ...upTo(11, 1)] },
    forInversion: ['qualifying'],
  },
  {
    name: 'fast-four', version: 1, label: 'Fast Four v1',
    description: 'Qualifying 7-5-3-1, paid only when the next race starts from an inverted grid. Feature 20-18-16-14-12, then 11 down to 1 for 16th. One point for leading a lap in the heat or feature.',
    tables: { qualifying: [7, 5, 3, 1], feature: [20, 18, 16, 14, 12, ...upTo(11, 1)] },
    forInversion: ['qualifying'],
    lapLedBonus: 1,
  },
  {
    name: 'fast-four', version: 2, label: 'Fast Four v2',
    description: 'Qualifying 7-5-3-1, paid only when the next race starts from an inverted grid. Feature 22-19-17-15-13, then 12 down to 2 for 16th, and 1 for every place from 17th to 32nd. One point for leading a lap in the heat or feature.',
    tables: { qualifying: [7, 5, 3, 1], feature: [22, 19, 17, 15, 13, ...upTo(12, 2), ...Array(16).fill(1)] },
    forInversion: ['qualifying'],
    lapLedBonus: 1,
  },
  {
    name: 'incremental', version: 1, label: 'Incremental v1',
    description: 'The feature pays by the size of its field: last place scores 1 and every place above it one more, so a win is worth the number of classified finishers. No qualifying points and no lap-led bonus.',
    fieldSize: ['feature'],
  },
  {
    // A session the club ran for fun: it is on the record and pays nothing.
    name: 'unscored', version: 1, label: 'Unscored',
    description: 'No session pays points. The event is kept with its results and counts toward nothing.',
  },
];
