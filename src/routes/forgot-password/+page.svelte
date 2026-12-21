<script>
  let { data, form } = $props();
</script>

<svelte:head>
  <title>Forgot password · Analog Racing Club</title>
  <meta name="robots" content="noindex">
</svelte:head>

{#if !data.mail}
  <div class="reset">
    <h2>Forgot your password?</h2>
    <p class="muted">Password resets by email are not set up on this site yet. Ask the admin to set a new password for you.</p>
    <p><a class="link" href="/login">Back to sign in</a></p>
  </div>
{:else if form?.sent}
  <div class="reset">
    <h2>Check your email</h2>
    <p class="muted">If there is an account for <strong>{form.sent}</strong>, a message with a link to choose a new password is on its way to it. The link works for one hour.</p>
    <p><a class="link" href="/login">Back to sign in</a></p>
  </div>
{:else}
  <form class="reset" method="post">
    <h2>Forgot your password?</h2>
    <p class="muted">Enter your account's email address and we will send it a link to choose a new one.</p>
    {#if form?.error}<p class="err">{form.error}</p>{/if}
    <label for="email">Email</label>
    <!-- svelte-ignore a11y_autofocus -->
    <input id="email" name="email" type="email" autocomplete="username" value={form?.email ?? ''} autofocus required>
    <button type="submit">Send the link</button>
    <p class="aside"><a class="link" href="/login">Back to sign in</a></p>
  </form>
{/if}

<style>
  .reset { max-width: 380px; margin: 4rem auto; padding: 2rem; border: 1px solid var(--border); border-radius: 4px; background: var(--panel); }
  .reset h2 { font-size: 1.4rem; margin-bottom: 0.8rem; }
  .reset p { font-size: 0.92rem; line-height: 1.5; margin: 0 0 1.1rem; }
  .reset strong { color: var(--text); font-weight: 600; }
  .reset label { display: block; color: var(--muted); font-size: 0.85rem; margin-bottom: 0.4rem; }
  .reset input { width: 100%; background: var(--bg); color: var(--text); border: 1px solid var(--border); border-radius: var(--radius); padding: 0.6rem 0.7rem; font: inherit; margin-bottom: 1rem; }
  .reset button { width: 100%; background: var(--accent); color: var(--on-accent); border: 0; border-radius: var(--radius); padding: 0.65rem; font: inherit; font-weight: 600; cursor: pointer; }
  .reset .err { color: var(--red); }
  .reset .aside { margin: 1rem 0 0; text-align: center; font-size: 0.85rem; }
</style>
