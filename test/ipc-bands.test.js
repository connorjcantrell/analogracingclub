import { test } from 'node:test';
import assert from 'node:assert/strict';
import { IPC_LIMIT, IPC_WATCH, IPC_TITLES, RESULT_CLEAN_TITLE, ipcBand, rowBand } from '../src/lib/stake-rules.js';

test('the bands sit at the club\'s limit and the warning line beneath it', () => {
  assert.equal(ipcBand(null), null);
  assert.equal(ipcBand(0), null);
  assert.equal(ipcBand(0.0399), null);
  assert.equal(ipcBand(IPC_WATCH), 'watch');
  assert.equal(ipcBand(0.0499), 'watch');
  assert.equal(ipcBand(IPC_LIMIT), 'over');
  assert.equal(ipcBand(0.2), 'over');
});

test('a row is red or yellow by its rate, else green by its level, else plain; the limit outranks the green', () => {
  assert.deepEqual(rowBand({ ipc: 0.01, level: 0.6, scope: 'race', cleanTitle: RESULT_CLEAN_TITLE }), { band: 'clean', title: RESULT_CLEAN_TITLE, level: 0.6 });
  assert.deepEqual(rowBand({ ipc: 0.02, level: 0 }), { band: null, title: undefined, level: 0 });
  assert.deepEqual(rowBand({ ipc: null, level: 0 }), { band: null, title: undefined, level: 0 });
  assert.deepEqual(rowBand({ ipc: 0.045, level: 0.9, scope: 'season' }), { band: 'watch', title: IPC_TITLES.season.watch, level: 0 });
  assert.deepEqual(rowBand({ ipc: 0.05, level: 0.9, scope: 'race' }), { band: 'over', title: IPC_TITLES.race.over, level: 0 });
  assert.match(IPC_TITLES.season.over, /2 races/);
  assert.match(IPC_TITLES.race.over, /championship standings/);
  assert.match(IPC_TITLES.season.watch, /0\.040 to 0\.050/);
});
