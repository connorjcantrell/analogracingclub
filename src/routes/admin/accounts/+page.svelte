<script>
  import { invalidateAll } from '$app/navigation';
  import PageTitle from '$lib/PageTitle.svelte';
  import AdminNav from '$lib/AdminNav.svelte';
  import ConceptTip from '$lib/ConceptTip.svelte';
  import { post } from '$lib/api.js';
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
  <p class="desc">Every driver in the driver registry. A driver gets an account by invitation: make one, send them its link, and they choose their own email address and password. The link works once and for {data.days} days. {withAccount} of {drivers.length} drivers have an account.</p>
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
      <thead><tr><th>Driver</th><th>Account</th><th></th></tr></thead>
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
              <div class="row end">
                {#if d.account}
                  <button class="btn sm" type="button" onclick={() => unlink(d)}>Unlink</button>
                  {#if d.account.id !== data.me}<button class="btn sm danger" type="button" onclick={() => removeAccount(d.account, nameOf(d))}>Remove</button>{/if}
                {:else}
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
</style>
