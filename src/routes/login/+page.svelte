<script>
  let { data, form } = $props();
  const error = $derived(form?.error === 'locked' ? 'Too many attempts. Try again in 15 minutes.' : form?.error ? 'Wrong email or password.' : null);
  // Demo mode only: the placeholder sign-ins, and a button to fill one in.
  // svelte-ignore state_referenced_locally
  let email = $state(form?.email ?? '');
  let password = $state('');
  const fill = (a) => { email = a.email; password = data.demo.password; };
</script>

<svelte:head>
  <title>Sign in · Analog Racing Club</title>
  <meta name="robots" content="noindex">
</svelte:head>

<form class="login" method="post">
  <h2>Sign in</h2>
  {#if data.reset}<p class="ok">Your password is changed. Sign in with it.</p>{/if}
  {#if error}<p class="err">{error}</p>{/if}
  <input type="hidden" name="returnTo" value={data.returnTo}>
  <label for="email">Email</label>
  <!-- svelte-ignore a11y_autofocus -->
  <input id="email" name="email" type="email" autocomplete="username" bind:value={email} autofocus required>
  <label for="password">Password</label>
  <input id="password" name="password" type="password" autocomplete="current-password" bind:value={password} required>
  <button type="submit">Sign in</button>
  <p class="aside"><a class="link" href="/forgot-password">Forgot your password?</a></p>
</form>

{#if data.demo}
  <aside class="demo">
    <h3>Demo mode</h3>
    <p>The site is running on data held in memory. These placeholder accounts exist only here, and everything resets when the server restarts.</p>
    <ul>
      {#each data.demo.accounts as a (a.email)}
        <li><span><strong>{a.role}</strong> · {a.name}<br><code>{a.email}</code></span><button type="button" onclick={() => fill(a)}>Fill in</button></li>
      {/each}
    </ul>
    <p>Password for both: <code>{data.demo.password}</code></p>
  </aside>
{/if}

<style>
  .login { max-width: 380px; margin: 4rem auto; padding: 2rem; border: 1px solid var(--border); border-radius: 4px; background: var(--panel); }
  .login h2 { font-size: 1.4rem; margin-bottom: 1.2rem; }
  .login label { display: block; color: var(--muted); font-size: 0.85rem; margin-bottom: 0.4rem; }
  .login input { width: 100%; background: var(--bg); color: var(--text); border: 1px solid var(--border); border-radius: var(--radius); padding: 0.6rem 0.7rem; font: inherit; margin-bottom: 1rem; }
  .login button { width: 100%; background: var(--accent); color: var(--on-accent); border: 0; border-radius: var(--radius); padding: 0.65rem; font: inherit; font-weight: 600; cursor: pointer; }
  .login .err { color: var(--red); font-size: 0.9rem; margin: 0 0 1rem; }
  .login .ok { color: var(--muted); font-size: 0.9rem; margin: 0 0 1rem; }
  .login .aside { margin: 1rem 0 0; text-align: center; font-size: 0.85rem; }
  .demo { max-width: 380px; margin: -2.5rem auto 4rem; padding: 1.2rem 2rem; border: 1px dashed var(--border); border-radius: 4px; color: var(--muted); font-size: 0.9rem; }
  .demo h3 { font-size: 1rem; color: var(--text); margin-bottom: 0.5rem; }
  .demo ul { list-style: none; padding: 0; margin: 0.8rem 0; }
  .demo li { display: flex; align-items: center; justify-content: space-between; gap: 1rem; padding: 0.5rem 0; border-top: 1px solid var(--border); }
  .demo li span { color: var(--text); }
  .demo code { font-size: 0.85rem; }
  .demo button { background: none; color: var(--text); border: 1px solid var(--border); border-radius: var(--radius); padding: 0.3rem 0.7rem; font: inherit; font-size: 0.85rem; cursor: pointer; white-space: nowrap; }
</style>
