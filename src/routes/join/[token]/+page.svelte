<script>
  import { driverName, fmtDate } from '$lib/format.js';
  let { data, form } = $props();
  const who = $derived(driverName(data.displayName) || 'a driver');
</script>

<svelte:head>
  <title>Join · Analog Racing Club</title>
  <meta name="robots" content="noindex">
  <!-- The link's token is a secret: it is never sent to another site as a referrer. (Not "no-referrer",
       which would also strip the origin from this page's own form and fail SvelteKit's cross-site check.) -->
  <meta name="referrer" content="same-origin">
</svelte:head>

{#if !data.valid}
  <div class="join">
    <h2>Invitation not valid</h2>
    <p class="muted">This invitation link has been used, has expired or was withdrawn. Ask the admin for a new one.</p>
    <p><a class="link" href="/login">Sign in</a></p>
  </div>
{:else}
  <form class="join" method="post">
    <h2>Create your account</h2>
    <p class="muted">This invitation is for <strong>{who}</strong>. The account you make here is linked to that driver: it holds their stake points in polls and shows their profile. The link works once, until {fmtDate(data.expiresAt)}.</p>
    {#if data.signedInAs}<p class="err">You are signed in as {data.signedInAs}. Carrying on makes a new, separate account for {who}.</p>{/if}
    {#if form?.error}<p class="err">{form.error}</p>{/if}
    <label for="email">Email</label>
    <!-- svelte-ignore a11y_autofocus -->
    <input id="email" name="email" type="email" autocomplete="username" value={form?.email ?? ''} autofocus required>
    <label for="password">Password</label>
    <input id="password" name="password" type="password" autocomplete="new-password" minlength="8" required>
    <label for="again">Password again</label>
    <input id="again" name="again" type="password" autocomplete="new-password" minlength="8" required>
    <button type="submit">Create account</button>
  </form>
{/if}

<style>
  .join { max-width: 420px; margin: 4rem auto; padding: 2rem; border: 1px solid var(--border); border-radius: 4px; background: var(--panel); }
  .join h2 { font-size: 1.4rem; margin-bottom: 0.8rem; }
  .join p { font-size: 0.92rem; line-height: 1.5; margin: 0 0 1.1rem; }
  .join strong { color: var(--text); font-weight: 600; }
  .join label { display: block; color: var(--muted); font-size: 0.85rem; margin-bottom: 0.4rem; }
  .join input { width: 100%; background: var(--bg); color: var(--text); border: 1px solid var(--border); border-radius: var(--radius); padding: 0.6rem 0.7rem; font: inherit; margin-bottom: 1rem; }
  .join button { width: 100%; background: var(--accent); color: var(--on-accent); border: 0; border-radius: var(--radius); padding: 0.65rem; font: inherit; font-weight: 600; cursor: pointer; }
  .join .err { color: var(--red); }
</style>
