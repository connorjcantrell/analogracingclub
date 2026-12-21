<script>
  let { data, form } = $props();
  const valid = $derived(data.valid && !form?.gone);
</script>

<svelte:head>
  <title>New password · Analog Racing Club</title>
  <meta name="robots" content="noindex">
  <!-- The link's token is a secret: it is never sent to another site as a referrer. (Not "no-referrer",
       which would also strip the origin from this page's own form and fail SvelteKit's cross-site check.) -->
  <meta name="referrer" content="same-origin">
</svelte:head>

{#if !valid}
  <div class="reset">
    <h2>Link not valid</h2>
    <p class="muted">This link has been used, has passed its hour or was never real. <a class="link" href="/forgot-password">Ask for a new one</a>.</p>
    <p><a class="link" href="/login">Sign in</a></p>
  </div>
{:else}
  <form class="reset" method="post">
    <h2>Choose a new password</h2>
    <p class="muted">At least 8 characters. Everywhere else this account is signed in is signed out.</p>
    {#if form?.error}<p class="err">{form.error}</p>{/if}
    <label for="password">New password</label>
    <!-- svelte-ignore a11y_autofocus -->
    <input id="password" name="password" type="password" autocomplete="new-password" minlength="8" autofocus required>
    <label for="again">New password again</label>
    <input id="again" name="again" type="password" autocomplete="new-password" minlength="8" required>
    <button type="submit">Change password</button>
  </form>
{/if}

<style>
  .reset { max-width: 380px; margin: 4rem auto; padding: 2rem; border: 1px solid var(--border); border-radius: 4px; background: var(--panel); }
  .reset h2 { font-size: 1.4rem; margin-bottom: 0.8rem; }
  .reset p { font-size: 0.92rem; line-height: 1.5; margin: 0 0 1.1rem; }
  .reset label { display: block; color: var(--muted); font-size: 0.85rem; margin-bottom: 0.4rem; }
  .reset input { width: 100%; background: var(--bg); color: var(--text); border: 1px solid var(--border); border-radius: var(--radius); padding: 0.6rem 0.7rem; font: inherit; margin-bottom: 1rem; }
  .reset button { width: 100%; background: var(--accent); color: var(--on-accent); border: 0; border-radius: var(--radius); padding: 0.65rem; font: inherit; font-weight: 600; cursor: pointer; }
  .reset .err { color: var(--red); }
</style>
