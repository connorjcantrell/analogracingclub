<script>
  import { invalidateAll } from '$app/navigation';
  import PageTitle from '$lib/PageTitle.svelte';
  import AdminNav from '$lib/AdminNav.svelte';
  import ConceptTip from '$lib/ConceptTip.svelte';
  import { post, api } from '$lib/api.js';
  import { driverName, fmtDate } from '$lib/format.js';

  let { data } = $props();
  const drivers = $derived(data.drivers);
  const unlinked = $derived(data.unlinked);
  const refresh = () => invalidateAll();
  const nameOf = (d) => driverName(d.displayName) || String(d.custId);
  const withAccount = $derived(drivers.filter((d) => d.account).length);

  class Msg {
    text = $state('');
    kind = $state('');
    set(text, kind = '') { this.text = text; this.kind = kind; }
  }
  const msg = new Msg(), linkMsg = new Msg();

  // The link of the invitation just made. It is shown this once: only its hash is kept.
  let fresh = $state(null);
  let copied = $state(false);
  async function invite(d) {
    msg.set('Making the invitation…');
    const res = await post('/api/admin/invitations', { driverId: d.custId });
    if (!res.ok) return msg.set(`Error: ${res.error}`, 'err');
    fresh = { name: nameOf(d), link: res.link, expiresAt: res.expiresAt };
    copied = false;
    msg.set(`Invitation made for ${nameOf(d)}. Any earlier link for them no longer works.`, 'ok');
    await refresh();
  }
  // The same invitation, with the bot sending its link to the driver's linked Discord member. When
  // the message cannot be sent the link is shown here all the same, to pass on another way.
  const canDm = (d) => data.dmReady && !d.account && Boolean(data.discord[d.custId]);
  async function inviteOnDiscord(d, { quiet = false } = {}) {
    if (!quiet) msg.set(`Making the invitation and messaging ${nameOf(d)} on Discord…`);
    const res = await post('/api/admin/invitations', { driverId: d.custId, discord: true });
    if (!res.ok) { if (!quiet) msg.set(`Error: ${res.error}`, 'err'); return { sent: false, error: res.error }; }
    if (res.dm.sent) {
      if (!quiet) msg.set(`Sent ${nameOf(d)} their invitation on Discord. Any earlier link for them no longer works.`, 'ok');
    } else {
      fresh = { name: nameOf(d), link: res.link, expiresAt: res.expiresAt };
      copied = false;
      if (!quiet) msg.set(`The message to ${nameOf(d)} did not go: ${res.dm.error}. The invitation is made, and its link is below to pass on.`, 'err');
    }
    if (!quiet) await refresh();
    return res.dm;
  }
  // Everyone with a Discord link and no account, one at a time so Discord's limits are kept.
  const toInvite = $derived(drivers.filter((d) => canDm(d) && d.invitation?.status !== 'open'));
  let sending = $state(false);
  async function inviteAllOnDiscord() {
    if (!confirm(`Message ${toInvite.length} driver${toInvite.length === 1 ? '' : 's'} on Discord with an invitation link each?`)) return;
    sending = true;
    let sent = 0;
    const failed = [];
    for (const d of toInvite) {
      msg.set(`Messaging ${nameOf(d)}… (${sent + failed.length + 1} of ${toInvite.length})`);
      const dm = await inviteOnDiscord(d, { quiet: true });
      if (dm.sent) sent += 1; else failed.push(`${nameOf(d)} (${dm.error})`);
      await new Promise((r) => setTimeout(r, 1500));
    }
    sending = false;
    msg.set(`Sent ${sent} invitation${sent === 1 ? '' : 's'} on Discord.${failed.length ? ` Not sent: ${failed.join('; ')}. Use Invite for them and pass the link on another way.` : ''}`, failed.length ? 'err' : 'ok');
    await refresh();
  }
  async function copyLink() {
    try { await navigator.clipboard.writeText(fresh.link); copied = true; } catch { copied = false; }
  }
  async function withdraw(d) {
    const res = await post(`/api/admin/invitations/${d.invitation.id}`, null, 'DELETE');
    if (!res.ok) return msg.set(`Error: ${res.error}`, 'err');
    if (fresh?.name === nameOf(d)) fresh = null;
    msg.set(`Withdrew the invitation for ${nameOf(d)}. Its link no longer works.`, 'ok');
    await refresh();
  }
  async function unlink(d) {
    if (!confirm(`Unlink ${d.account.email} from ${nameOf(d)}? The account stays, but it holds no stake points until it is linked again.`)) return;
    const res = await post(`/api/admin/accounts/${encodeURIComponent(d.account.id)}`, { driverId: null }, 'PATCH');
    if (!res.ok) return msg.set(`Error: ${res.error}`, 'err');
    msg.set(`Unlinked ${d.account.email}.`, 'ok');
    await refresh();
  }
  async function removeAccount(a, who = '') {
    if (!confirm(`Remove the account ${a.email}${who ? ` (${who})` : ''}? It is signed out everywhere and cannot sign in again. Ballots already saved stay.`)) return;
    const res = await post(`/api/admin/accounts/${encodeURIComponent(a.id)}`, null, 'DELETE');
    if (!res.ok) return (who ? msg : linkMsg).set(`Error: ${res.error}`, 'err');
    (who ? msg : linkMsg).set(`Removed ${a.email}.`, 'ok');
    await refresh();
  }

  // Who a driver is on Discord, for the Good Company role. "Find on Discord"
  // reads the server's members and proposes one for each unlinked driver by
  // name; the admin approves it, or picks another member, and the link is
  // kept. Only a link the admin made counts.
  const discordMsg = new Msg();
  let members = $state(null);        // the server's members, once read: [{ id, name, names }]
  let suggestions = $state({});      // custId → { id, name, fit }
  let pick = $state({});             // custId → the member id chosen in the row
  const memberOf = (id) => members?.find((m) => m.id === id) ?? null;
  const linkedName = (d) => memberOf(data.discord[d.custId])?.name ?? data.discord[d.custId];
  const FIT = { exact: 'same name', strong: 'name fits', likely: 'likely' };
  async function findOnDiscord() {
    discordMsg.set('Reading the server\'s members…');
    const res = await api('/api/admin/discord/members');
    if (!res.ok) return discordMsg.set(`Error: ${res.error}`, 'err');
    members = res.members;
    suggestions = res.suggestions;
    for (const d of drivers) if (!data.discord[d.custId]) pick[d.custId] = suggestions[d.custId]?.id ?? '';
    const n = Object.keys(suggestions).length;
    discordMsg.set(`${members.length} members on the server; ${n} link${n === 1 ? '' : 's'} proposed. Approve each, or pick the member yourself.`, 'ok');
  }
  async function linkDiscord(d, id) {
    const res = await post(`/api/admin/drivers/${d.custId}/discord`, { discordUserId: id || null }, 'PATCH');
    if (!res.ok) return discordMsg.set(`Error: ${res.error}`, 'err');
    discordMsg.set(res.discordUserId ? `${nameOf(d)} is ${memberOf(res.discordUserId)?.name ?? res.discordUserId} on Discord.` : `${nameOf(d)} is linked to nobody on Discord.`, 'ok');
    await refresh();
    if (members) { delete suggestions[d.custId]; pick[d.custId] = ''; }
  }

  // Linking an account that has no driver (the admin's own, for one).
  let linkTo = $state({});
  const free = $derived(drivers.filter((d) => !d.account));
  async function link(a) {
    const driverId = Number(linkTo[a.id]);
    if (!driverId) return linkMsg.set('Choose a driver first.', 'err');
    const res = await post(`/api/admin/accounts/${encodeURIComponent(a.id)}`, { driverId }, 'PATCH');
    if (!res.ok) return linkMsg.set(`Error: ${res.error}`, 'err');
    linkMsg.set(`Linked ${a.email} to ${nameOf(drivers.find((d) => d.custId === driverId))}.`, 'ok');
    await refresh();
  }
</script>

<svelte:head>
  <title>Driver accounts · Admin · Analog Racing Club</title>
  <meta name="robots" content="noindex">
</svelte:head>

<div class="topbar">
  <PageTitle inline>Admin</PageTitle>
  <button class="btn sm" type="button" onclick={refresh}>↻ Refresh</button>
</div>
<AdminNav />

<section class="panel">
  <h3>Driver accounts<ConceptTip slug="driver-account" /></h3>
  <p class="desc">Every driver in the driver registry. A driver gets an account by invitation: make one, send them its link, and they choose their own email address and password. The link works once and for {data.days} days. {withAccount} of {drivers.length} drivers have an account. The Discord column links each driver to a member of the club's Discord, for the Good Company role.</p>
  {#if fresh}
    <div class="fresh">
      <p><strong>Invitation link for {fresh.name}</strong>, good until {fmtDate(fresh.expiresAt)}. Copy it now: it is not shown again.</p>
      <div class="row">
        <input type="text" readonly value={fresh.link} onfocus={(e) => e.currentTarget.select()} aria-label="Invitation link">
        <button class="btn sm primary" type="button" onclick={copyLink}>{copied ? 'Copied' : 'Copy'}</button>
      </div>
    </div>
  {/if}
  {#if !drivers.length}
    <p class="empty">No drivers yet. A driver joins the registry when an event they raced in is uploaded.</p>
  {:else}
    <table>
      <thead><tr><th>Driver</th><th>Account</th><th>Discord</th><th></th></tr></thead>
      <tbody>
        {#each drivers as d (d.custId)}
          <tr>
            <td>{nameOf(d)}</td>
            <td>
              {#if d.account}{d.account.email}{#if d.account.admin} <span class="tv-chip">Admin</span>{/if}
              {:else if d.invitation?.status === 'open'}<span class="muted">Invited, link good until {fmtDate(d.invitation.expiresAt)}</span>
              {:else if d.invitation}<span class="muted">Invitation expired</span>
              {:else}<span class="muted">None</span>{/if}
            </td>
            <td>
              <div class="row discord">
                {#if data.discord[d.custId]}
                  <span title={`Discord user ${data.discord[d.custId]}`}>{linkedName(d)}</span>
                  <button class="btn sm" type="button" onclick={() => linkDiscord(d, null)}>Unlink</button>
                {:else if members}
                  <select bind:value={pick[d.custId]} aria-label={`Discord member for ${nameOf(d)}`}>
                    <option value="">Nobody</option>
                    {#each members as m (m.id)}<option value={m.id} title={m.names}>{m.name}</option>{/each}
                  </select>
                  {#if suggestions[d.custId] && pick[d.custId] === suggestions[d.custId].id}
                    <span class="tv-chip" title={`${suggestions[d.custId].name}: ${FIT[suggestions[d.custId].fit]}`}>{FIT[suggestions[d.custId].fit]}</span>
                    <button class="btn sm primary" type="button" onclick={() => linkDiscord(d, pick[d.custId])}>Approve</button>
                  {:else if pick[d.custId]}
                    <button class="btn sm primary" type="button" onclick={() => linkDiscord(d, pick[d.custId])}>Link</button>
                  {/if}
                {:else}
                  <span class="muted">Not linked</span>
                {/if}
              </div>
            </td>
            <td>
              <div class="row end">
                {#if d.account}
                  <button class="btn sm" type="button" onclick={() => unlink(d)}>Unlink</button>
                  {#if d.account.id !== data.me}<button class="btn sm danger" type="button" onclick={() => removeAccount(d.account, nameOf(d))}>Remove</button>{/if}
                {:else}
                  {#if canDm(d)}<button class="btn sm primary" type="button" disabled={sending} onclick={() => inviteOnDiscord(d)}>{d.invitation ? 'Resend on Discord' : 'Invite on Discord'}</button>{/if}
                  <button class="btn sm" type="button" onclick={() => invite(d)}>{d.invitation ? 'New link' : 'Invite'}</button>
                  {#if d.invitation?.status === 'open'}<button class="btn sm danger" type="button" onclick={() => withdraw(d)}>Withdraw</button>{/if}
                {/if}
              </div>
            </td>
          </tr>
        {/each}
      </tbody>
    </table>
  {/if}
  <p class={['msg', msg.kind]}>{msg.text}</p>
  <div class="row foot">
    <button class="btn sm" type="button" onclick={findOnDiscord}>{members ? 'Read the server again' : 'Find drivers on Discord'}</button>
    {#if data.dmReady && toInvite.length}<button class="btn sm primary" type="button" disabled={sending} onclick={inviteAllOnDiscord}>Invite {toInvite.length} on Discord</button>{/if}
    <span class="muted">Reads the Discord server's members and proposes one for each unlinked driver by name. Approve a proposal, or pick the member yourself; the Good Company role goes only to linked drivers.</span>
  </div>
  <p class={['msg', discordMsg.kind]}>{discordMsg.text}</p>
</section>

<section class="panel">
  <h3>Accounts with no driver<ConceptTip slug="account" /></h3>
  <p class="desc">An account made from the command line, such as the admin's, is linked to no driver until you link it here. Linked, it holds that driver's stake points in polls and shows their profile.</p>
  {#if !unlinked.length}
    <p class="empty">Every account is linked to a driver.</p>
  {:else}
    <table>
      <thead><tr><th>Account</th><th>Link to driver</th><th></th></tr></thead>
      <tbody>
        {#each unlinked as a (a.id)}
          <tr>
            <td>{a.email}{#if a.admin} <span class="tv-chip">Admin</span>{/if}</td>
            <td>
              <div class="row">
                <select bind:value={linkTo[a.id]} aria-label={`Driver for ${a.email}`}>
                  <option value="">Choose a driver</option>
                  {#each free as d (d.custId)}<option value={d.custId}>{nameOf(d)}</option>{/each}
                </select>
                <button class="btn sm primary" type="button" onclick={() => link(a)}>Link</button>
              </div>
            </td>
            <td><div class="row end">{#if a.id !== data.me}<button class="btn sm danger" type="button" onclick={() => removeAccount(a)}>Remove</button>{/if}</div></td>
          </tr>
        {/each}
      </tbody>
    </table>
  {/if}
  <p class={['msg', linkMsg.kind]}>{linkMsg.text}</p>
</section>

<style>
  .fresh { border: 1px solid var(--accent); border-radius: 4px; padding: 0.9rem 1.1rem; margin: 0 0 1.2rem; }
  .fresh p { margin: 0 0 0.6rem; font-size: 0.92rem; }
  .fresh strong { font-weight: 600; }
  .fresh input { flex: 1; min-width: 16rem; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 0.82rem; }
  .row.end { justify-content: flex-end; }
  td .tv-chip { margin-left: 0.5rem; }
  .row.discord { flex-wrap: nowrap; }
  .row.discord select { max-width: 13rem; }
  .row.foot { margin-top: 1rem; align-items: center; }
  .row.foot .muted { font-size: 0.85rem; flex: 1; min-width: 12rem; }
</style>
