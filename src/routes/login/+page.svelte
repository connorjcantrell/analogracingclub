<script>
  let { data, form } = $props();
  const error = $derived(form?.error === 'locked' ? 'Too many attempts. Try again in 15 minutes.' : form?.error ? 'Wrong email or password.' : null);
</script>

<svelte:head>
  <title>Sign in · Analog Racing Club</title>
  <meta name="robots" content="noindex">
</svelte:head>

<form class="login" method="post">
  <h2>Sign in</h2>
  {#if error}<p class="err">{error}</p>{/if}
  <input type="hidden" name="returnTo" value={data.returnTo}>
  <label for="email">Email</label>
  <!-- svelte-ignore a11y_autofocus -->
  <input id="email" name="email" type="email" autocomplete="username" value={form?.email ?? ''} autofocus required>
  <label for="password">Password</label>
  <input id="password" name="password" type="password" autocomplete="current-password" required>
  <button type="submit">Sign in</button>
</form>

<style>
  .login { max-width: 380px; margin: 4rem auto; padding: 2rem; border: 1px solid var(--border); border-radius: 4px; background: var(--panel); }
  .login h2 { font-size: 1.4rem; margin-bottom: 1.2rem; }
  .login label { display: block; color: var(--muted); font-size: 0.85rem; margin-bottom: 0.4rem; }
  .login input { width: 100%; background: var(--bg); color: var(--text); border: 1px solid var(--border); border-radius: var(--radius); padding: 0.6rem 0.7rem; font: inherit; margin-bottom: 1rem; }
  .login button { width: 100%; background: var(--accent); color: var(--on-accent); border: 0; border-radius: var(--radius); padding: 0.65rem; font: inherit; font-weight: 600; cursor: pointer; }
  .login .err { color: var(--red); font-size: 0.9rem; margin: 0 0 1rem; }
</style>
