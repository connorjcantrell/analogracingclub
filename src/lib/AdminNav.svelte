<script>
  // The admin area's sections, shown at the top of each of its pages.
  import { page } from '$app/state';
  const SECTIONS = [
    { href: '/admin', label: 'Events and championships' },
    { href: '/admin/polls', label: 'Polls' },
    { href: '/admin/videos', label: 'Videos' },
    { href: '/admin/accounts', label: 'Driver accounts' },
  ];
  const here = $derived(page.url.pathname.replace(/\/+$/, '') || '/');
</script>

<nav class="admin-nav" aria-label="Admin sections">
  {#each SECTIONS as s (s.href)}
    <a href={s.href} class={{ active: here === s.href }} aria-current={here === s.href ? 'page' : undefined}>{s.label}</a>
  {/each}
</nav>

<style>
  .admin-nav { display: flex; gap: 1.6rem; flex-wrap: wrap; border-bottom: var(--rule); margin: 0 0 1.6rem; }
  .admin-nav a {
    padding: 0.55rem 0; margin-bottom: -1px; border-bottom: 2px solid transparent; color: var(--muted); text-decoration: none;
    font-family: var(--display); font-size: 0.9rem; font-weight: 500; text-transform: uppercase; letter-spacing: 0.12em;
  }
  .admin-nav a:hover { color: var(--text); }
  .admin-nav a.active { color: var(--text); border-bottom-color: var(--accent); }
</style>
