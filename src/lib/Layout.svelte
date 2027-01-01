<script>
  // Site chrome shared by every page: brand, page links (behind a hamburger on
  // narrow screens), the account control (a profile icon for whoever is
  // signed in, else a sign-in link), an optional page-supplied `right`
  // snippet, the <main> wrapper and the footer with the platform links.
  import { DISCORD_URL, IRACING_URL } from './links.js';

  let { active = null, mainClass = '', links = 'site', account = null, right, children } = $props();

  const SITE = [
    { id: 'results', href: '/results', label: 'Results' },
    { id: 'standings', href: '/standings', label: 'Standings' },
    { id: 'stake', href: '/stake', label: 'Stake' },
    { id: 'polls', href: '/polls', label: 'Polls' },
    { id: 'videos', href: '/videos', label: 'Videos' },
    { id: 'about', href: '/about', label: 'About' },
  ];
  const ADMIN = [...SITE.filter((l) => ['results', 'standings', 'stake'].includes(l.id)), { id: 'admin', href: '/admin', label: 'Admin' }];
  const pages = $derived(links === 'admin' ? ADMIN : links === 'site' ? SITE : []);
  // On a phone the account control is one more line of the menu; on a wide
  // screen it is the icon (or the sign-in link) at the right of the bar.
  const accountItem = $derived(account ? { id: 'profile', href: '/profile', label: 'Profile', narrow: true } : { id: 'login', href: '/login', label: 'Sign in', narrow: true });
  const items = $derived(pages.length ? [...pages, accountItem] : []);

  // The phone menu, closed until its button is tapped. Where the page stood
  // when it opened: the menu folds once the page has scrolled away from there.
  let open = $state(false);
  let openedAt = 0;
  const toggle = () => { open = !open; if (open) openedAt = window.scrollY; };
  let header;
  // The header's height, published as --header-h so in-page anchors can land
  // beneath the sticky bar.
  let headerH = $state(0);
  $effect(() => { document.documentElement.style.setProperty('--header-h', `${headerH}px`); });
</script>

<!-- The menu closes on an outside tap or Escape so it never lingers over the
     page. On a phone the open menu is part of the sticky bar, so it folds as soon
     as the page scrolls on rather than riding along over the content. The
     bar growing to show the menu can itself raise a scroll event, and the
     page may already be scrolled, so only a real move from where it opened
     counts. -->
<svelte:document
  onclick={(e) => { if (open && !header.contains(e.target)) open = false; }}
  onkeydown={(e) => { if (e.key === 'Escape') open = false; }} />
<svelte:window onscroll={() => { if (open && Math.abs(window.scrollY - openedAt) > 24) open = false; }} />

<header class={{ 'nav-open': open }} bind:this={header} bind:clientHeight={headerH}>
  <a class="brand" href="/" aria-label="Analog Racing Club">
    <img class="brand-logo" src="/assets/analog_sq.png" alt="Analog Racing Club">
  </a>
  {#if items.length}
    <button class="nav-toggle" type="button" aria-label="Menu" aria-expanded={open} aria-controls="siteNav"
      onclick={toggle}><span></span><span></span><span></span></button>
    <nav id="siteNav">
      {#each items as l (l.id)}
        <a href={l.href} class={{ active: l.id === active, 'narrow-only': l.narrow }} onclick={() => (open = false)}>{l.label}</a>
      {/each}
    </nav>
  {/if}
  {#if right}
    {@render right()}
  {/if}
  {#if links !== 'none'}
    {#if account}
      <a class={['account-slot', 'profile-btn', { active: active === 'profile' }]} href="/profile" aria-label="Your profile" title={account.name ? `Profile: ${account.name}` : 'Your profile'}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7"/></svg>
      </a>
    {:else}
      <a class="account-slot signin" href="/login">Sign in</a>
    {/if}
  {/if}
</header>
<main class={mainClass}>
  {@render children?.()}
</main>
<footer>
  <img class="footer-mark" src="/assets/logo.png" alt="Analog Racing Club">
  <span class="footer-links">
    <a href={DISCORD_URL} target="_blank" rel="noopener" aria-label="Join our Discord"><img class="on-dark" src="/assets/Discord-Symbol-White.svg" alt="Discord"><img class="on-light" src="/assets/Discord-Symbol-Black.svg" alt="Discord"></a>
    <a href={IRACING_URL} target="_blank" rel="noopener" aria-label="Join iRacing"><img class="mark-mono" src="/assets/iracing.png" alt="iRacing"></a>
  </span>
</footer>
