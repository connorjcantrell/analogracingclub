import { test } from 'node:test';
import assert from 'node:assert/strict';
import { goodCompany, nameFit, suggestLinks, linkedMembers, planRoleChanges, syncGoodCompany, memberSuggestions, loadLinks, setLink, welcomeMessage, enteredGoodCompany } from '../src/lib/server/discord/roles.js';
import { useGraph, memoryGraph } from '../src/lib/server/graph/index.js';
import { useStore, memoryStore } from '../src/lib/server/store/index.js';
import { forgetSnapshot } from '../src/lib/server/read/index.js';
import { resultsIndex } from '../src/lib/server/results.js';
import { setUpClub, uploadRound, uploadLongBeach, ROUNDS } from './helpers/club.js';

// Events of a season as resultsIndex shapes them: { sub } with the sessions.
const race = (id, rows, corners = 10) => ({ id, sub: { track: { name: 'T', corners }, simsessions: [{ kind: 'feature', results: rows.map(([custId, name, incidents, laps = 10]) => ({ custId, displayName: name, incidents, lapsComplete: laps })) }] } });
const member = (id, username, global_name = null, nick = null, roles = []) => ({ user: { id: String(id), username, global_name }, nick, roles: roles.map(String) });

test('good company: two or more of the season’s events completed, and a rate under the median of those drivers’', () => {
  const events = [
    race('a', [[1, 'Ann A', 0], [2, 'Bob B', 2], [3, 'Cy C', 4], [4, 'Di D', 6], [5, 'Ed E', 8], [6, 'Flo F', 0, 0]]),
    race('b', [[1, 'Ann A', 0], [2, 'Bob B', 2], [3, 'Cy C', 4], [4, 'Di D', 6], [6, 'Flo F', 0]]),
  ];
  const { members, rated } = goodCompany(events);
  // Ed ran once and Flo completed a lap of one race only: not rated. Of Ann, Bob, Cy and Di the median is between Bob and Cy.
  assert.deepEqual(rated.map((d) => [d.name, d.races, d.ipc]), [['Ann A', 2, 0], ['Bob B', 2, 0.02], ['Cy C', 2, 0.04], ['Di D', 2, 0.06]]);
  assert.deepEqual(members.map((d) => d.name), ['Ann A', 'Bob B']);
  // A race with no corner count counts as completed but feeds no rate; a driver with no rated race is not rated.
  const bare = [race('c', [[1, 'Ann A', 0], [7, 'Gus G', 0]], null), race('d', [[1, 'Ann A', 1], [7, 'Gus G', 0]], null), events[0]];
  const g = goodCompany(bare);
  assert.deepEqual(g.rated.map((d) => [d.name, d.races]), [['Ann A', 3]].concat([]));
  assert.deepEqual(g.members, []);
  // Everyone level: nobody is under the median.
  assert.deepEqual(goodCompany([race('e', [[1, 'A', 1], [2, 'B', 1]]), race('f', [[1, 'A', 1], [2, 'B', 1]])]).members, []);
  // Any kind of event counts, and the minimum can be set.
  assert.deepEqual(goodCompany(events, { min: 1 }).rated.map((d) => d.name), ['Ann A', 'Flo F', 'Bob B', 'Cy C', 'Di D', 'Ed E']);
});

test('how a member’s name fits a driver’s: the same name, every word of the shorter in the longer, or the last name with the first initial', () => {
  assert.equal(nameFit('Connor Cantrell', member(1, 'ccantrell', 'Connor Cantrell')), 'exact');
  assert.equal(nameFit('Connor Cantrell', member(1, 'connor.cantrell')), 'exact');
  assert.equal(nameFit('José Núñez', member(1, 'jose', 'Jose Nunez')), 'exact');
  assert.equal(nameFit('Connor Cantrell', member(1, 'cc', 'Connor J. Cantrell')), 'strong');
  assert.equal(nameFit('Connor Cantrell', member(1, 'cc', null, 'Cantrell')), null);
  assert.equal(nameFit('Connor Cantrell', member(1, 'cc', 'C. Cantrell')), 'likely');
  assert.equal(nameFit('Connor Cantrell', member(1, 'cc', 'Cantrell Racing')), null);
  assert.equal(nameFit('Connor Cantrell', member(1, 'nick', 'Nick Beaver')), null);
  // A one-word name only fits a one-word name exactly, so "Max" never fits "Max Verstappen".
  assert.equal(nameFit('Max', member(1, 'mv', 'Max Verstappen')), null);
  assert.equal(nameFit('Max', member(1, 'MAX')), 'exact');
});

test('a link is proposed for each unlinked driver: the best fit, nobody when two fit as well, and never a member already linked', () => {
  const drivers = [{ custId: 1, displayName: 'Connor Cantrell2' }, { custId: 2, displayName: 'Nick Beaver' }, { custId: 3, displayName: 'Paul Newton' }, { custId: 4, displayName: 'Tyler King' }];
  const members = [member(10, 'ccantrell', 'Connor Cantrell'), member(11, 'nb', 'N. Beaver'), member(12, 'nb2', 'Nick Beaver'), member(13, 'pn', 'P. Newton'), member(14, 'pn2', 'Paul Newton Jr'), member(15, 'tk', 'T. King'), member(16, 'tk2', 'T King')];
  const out = suggestLinks(drivers, members);
  // Connor: the exact name. Nick: the exact name beats the likely one. Paul: strong (Jr aside) beats likely. Tyler: two likely fits tie.
  assert.deepEqual([...out].map(([custId, { member: m, fit }]) => [custId, m.user.id, fit]), [[1, '10', 'exact'], [2, '12', 'exact'], [3, '14', 'strong']]);
  // A driver already linked gets no proposal, and their member is proposed to nobody else.
  const linked = suggestLinks([...drivers, { custId: 5, displayName: 'Connor Cantrell' }], members, new Map([[1, '10']]));
  assert.equal(linked.has(1), false);
  assert.equal(linked.has(5), false);
});

test('linked members and the changes that make the role’s list the rule’s', () => {
  const drivers = [{ custId: 1, displayName: 'A' }, { custId: 2, displayName: 'B' }, { custId: 3, displayName: 'C' }];
  const members = [member(10, 'a', null, null, [7]), member(20, 'b'), member(30, 'c', null, null, [7]), member(40, 'd', null, null, [7])];
  const links = new Map([[1, '10'], [2, '20'], [3, '99']]);
  const matched = linkedMembers(drivers, members, links);
  assert.deepEqual([...matched.keys()], [1, 2]);
  const plan = planRoleChanges({ should: [1, 2, 3], matched, members, roleId: 7 });
  // A keeps it, B gets it, C is linked to nobody on the server; D holds it but should not.
  assert.deepEqual(plan.add.map((m) => m.user.id), ['20']);
  assert.deepEqual(plan.remove.map((m) => m.user.id), ['30', '40']);
  assert.deepEqual(plan.unmatched, [3]);
});

test('links round-trip through the graph', async () => {
  useGraph(memoryGraph());
  assert.deepEqual(await loadLinks(), new Map());
  assert.equal(await setLink(37498, '123456789012345678'), '123456789012345678');
  assert.equal(await setLink(74088, ' 223456789012345678 '), '223456789012345678');
  assert.deepEqual(await loadLinks(), new Map([[37498, '123456789012345678'], [74088, '223456789012345678']]));
  assert.equal(await setLink(37498, null), null);
  assert.deepEqual(await loadLinks(), new Map([[74088, '223456789012345678']]));
  await assert.rejects(setLink(1, 'not-an-id'), /not a Discord user id/);
});

test('the welcome tags the role, names the drivers added without their rate, and links the stake page', () => {
  const one = welcomeMessage({ added: [{ name: 'Ann A', ipc: 0 }], roleId: '900' });
  assert.equal(one, 'Welcome Ann A to <@&900>: clean, fair and good to share a track with.');
  assert.match(welcomeMessage({ added: [{ name: 'A', ipc: 0.01 }, { name: 'B', ipc: 0.02 }], roleId: '900' }), /^Welcome A and B to <@&900>:/);
  assert.match(welcomeMessage({ added: [{ name: 'A', ipc: 0.01 }, { name: 'B', ipc: 0.02 }, { name: 'C', ipc: 0.03 }], roleId: '900' }), /^Welcome A, B and C to <@&900>:/);
  // With no role id to tag, the role is named in bold instead.
  assert.match(welcomeMessage({ added: [{ name: 'A' }], roleId: '' }), /^Welcome A to \*\*Good Company\*\*:/);
  // A driver linked to Discord is tagged; one who is not is named.
  assert.match(welcomeMessage({ added: [{ custId: 1, name: 'A' }, { custId: 2, name: 'B' }], roleId: '900', links: new Map([[1, '555']]) }), /^Welcome <@555> and B to <@&900>:/);
});

test('the sync on the test set: who is in good company for Fall 2026, proposed links, and the role changes against a server', async () => {
  const bot = { token: 't', guildId: 'g', roleId: '7' };
  useGraph(memoryGraph()); useStore(memoryStore()); forgetSnapshot();
  await setUpClub();
  for (let r = 1; r <= 6; r++) await uploadRound(r);
  await uploadLongBeach();
  // Fall 2026's events, by the rule: the lower half on incidents per corner among drivers with two or more completed.
  const { events } = await resultsIndex('fall-2026');
  const good = goodCompany(events);
  assert.ok(good.rated.length >= 10 && good.members.length === Math.floor(good.rated.length / 2), `${good.members.length} of ${good.rated.length}`);
  assert.ok(good.members.every((m) => m.races >= 2));
  assert.ok(good.members.some((m) => m.name === 'Colton Tindle'));
  // A server: every rated driver is a member under their iRacing name, except one; two hold the role already, one of them wrongly; and a stranger holds it too.
  const [inGood, alsoGood] = good.members;
  const notGood = good.rated.at(-1);
  const absent = good.members.at(-1);
  const guild = [
    ...good.rated.filter((d) => d.custId !== absent.custId).map((d, i) => member(1000 + d.custId, `u${d.custId}`, d.name, null, d.custId === inGood.custId || d.custId === notGood.custId ? [7] : [])),
    member(1, 'stranger', 'Some Stranger', null, [7]),
    member(2, 'bot', 'Site Bot', null, [], ),
  ];
  guild[guild.length - 1].user.bot = true;
  const fetchMembers = async () => guild;
  // The proposals: one per rated driver on the server, each the exact name.
  const s = await memberSuggestions({ ...bot, members: fetchMembers });
  assert.equal(s.members.some((m) => m.name === 'Site Bot'), false);
  assert.equal(Object.keys(s.suggestions).length, good.rated.length - 1);
  assert.deepEqual(s.suggestions[inGood.custId], { id: String(1000 + inGood.custId), name: inGood.name, fit: 'exact' });
  // Nothing is linked yet: the sync adds nobody and takes the role from everyone holding it.
  const calls = [];
  const add = async ({ userId }) => calls.push(['add', userId]);
  const remove = async ({ userId }) => calls.push(['remove', userId]);
  // Explicitly empty: the test must not lean on whatever .env holds.
  await assert.rejects(syncGoodCompany({ token: '', guildId: '', roleId: '', members: fetchMembers, add, remove }), /not all set/);
  let out = await syncGoodCompany({ ...bot, now: new Date('2026-10-01T00:00:00Z'), members: fetchMembers, add, remove });
  assert.equal(out.season, 'Fall 2026');
  assert.deepEqual(out.added, []);
  assert.deepEqual(out.removed.sort(), [inGood.name, notGood.name, 'Some Stranger'].sort());
  assert.equal(out.unmatched.length, good.members.length);
  // The admin approves every proposal; then the role goes to the good drivers on the server and comes off the rest.
  for (const [custId, { id }] of Object.entries(s.suggestions)) await setLink(Number(custId), id);
  calls.length = 0;
  out = await syncGoodCompany({ ...bot, now: new Date('2026-10-01T00:00:00Z'), members: fetchMembers, add, remove });
  assert.deepEqual(out.added.sort(), good.members.filter((m) => m.custId !== inGood.custId && m.custId !== absent.custId).map((m) => m.name).sort());
  // The sync posts nothing: the results post welcomes them.
  assert.equal('post' in out, false);
  assert.deepEqual(out.removed.sort(), [notGood.name, 'Some Stranger'].sort());
  assert.deepEqual(out.unmatched, [absent.name]);
  assert.equal(out.rated, good.rated.length);
  assert.ok(calls.some(([what, id]) => what === 'add' && id === String(1000 + alsoGood.custId)));
  assert.ok(!calls.some(([, id]) => id === String(1000 + inGood.custId)));
  // In the winter, Long Beach is the season's only event so far: nobody has two, nobody is in good company, and the role comes off everyone.
  out = await syncGoodCompany({ ...bot, now: new Date('2026-12-01T00:00:00Z'), members: fetchMembers, add, remove });
  assert.deepEqual([out.season, out.members, out.added], ['Winter 26/27', [], []]);
});

test('who entered good company with an event, as the season stood then', async () => {
  useGraph(memoryGraph()); useStore(memoryStore()); forgetSnapshot();
  await setUpClub();
  for (let r = 1; r <= 6; r++) await uploadRound(r);
  await uploadLongBeach();
  const { events } = await resultsIndex('fall-2026');
  const ordered = [...events].sort((a, b) => (a.startTime ?? '').localeCompare(b.startTime ?? ''));
  // Nobody has two events after the first; everyone in good company at the end entered with some event; nobody enters twice in a row.
  assert.deepEqual(enteredGoodCompany(events, ordered[0].id).entered, []);
  const byEvent = ordered.map((e) => enteredGoodCompany(events, e.id));
  const union = new Set(byEvent.flatMap((w) => w.entered.map((m) => m.custId)));
  const final = goodCompany(events).members;
  assert.ok(final.length >= 3);
  assert.ok(final.every((m) => union.has(m.custId)));
  for (const w of byEvent) {
    assert.ok(w.entered.every((m) => w.members.some((x) => x.custId === m.custId)));
    for (let i = 1; i < w.entered.length; i++) assert.ok(w.entered[i - 1].ipc <= w.entered[i].ipc);
  }
  assert.equal(enteredGoodCompany(events, 'nope'), null);
  // The second round brought someone in; its results post carries their welcome (see discord.test.js).
  assert.ok(enteredGoodCompany(events, String(ROUNDS[1])).entered.length > 0);
});
