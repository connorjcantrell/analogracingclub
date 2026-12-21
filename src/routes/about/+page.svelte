<script>
  import { IPC_WATCH, IPC_LIMIT, IPC_GRACE_RACES } from '$lib/stake-rules.js';
  import { DISCORD_URL } from '$lib/links.js';
  import FormatExplainer from '$lib/FormatExplainer.svelte';
  import { FORMAT_SECTIONS } from '$lib/format-sections.js';

  // The contents: each section, and under Format its subsections.
  const SECTIONS = [
    ['general', 'General'],
    ['culture', 'Culture'],
    ['stake', 'Stake'],
    ['format', 'Format', FORMAT_SECTIONS],
    ['apply', 'How to Apply'],
    ['logos', 'Logos'],
  ];
  // The club's marks, each a PNG on a transparent ground.
  const LOGOS = [
    { file: 'analog_sq.png', name: 'Stacked mark', note: 'Amber · 450 × 450' },
    { file: 'logo.png', name: 'Wordmark', note: 'Amber · 788 × 246' },
    { file: 'logo_cream.png', name: 'Wordmark, cream', note: 'For dark grounds · 788 × 246' },
  ];
  // The driving rules. The lead-in is the short sentence shown in bold.
  const RULES = [
    ['Stay clear of drivers on a hot lap in qualifying.', 'If you are on an out lap, in lap, or cool down lap, stay off the racing line and do not impede anyone on a hot lap.'],
    ['The overtaking car owns the pass.', 'The driver behind is responsible for making a clean move, and must have meaningful overlap before the turn-in point to claim the corner.'],
    ['Defend with one move.', 'The lead driver may choose a defensive line, but must commit to it before the braking zone and may make only one move.'],
    ['Leave a car width when side by side.', 'Give the other driver at least one full car width on their side until one of you is clear.'],
    ['Give the place back.', 'If you gain a position through contact, hand it back on track as soon as it is safe to do so.'],
    ['Lapped cars must not impede.', 'A driver being lapped holds a predictable line and lets the faster car through at the first safe opportunity, without defending the position.'],
  ];
</script>

<svelte:head><title>About · Analog Racing Club</title></svelte:head>

<h2>About</h2>

<!-- The page is the club’s reference, in six sections; this jumps to each. -->
<nav class="toc" aria-label="On this page">
  <ol>
    {#each SECTIONS as [id, label, subs] (id)}
      <li>
        <a class="link" href="#{id}">{label}</a>
        {#if subs}<ol>{#each subs as [sid, slabel] (sid)}<li><a class="link" href="#{sid}">{slabel}</a></li>{/each}</ol>{/if}
      </li>
    {/each}
  </ol>
</nav>

<section class="about-block" id="general">
  <h3>General</h3>
  <p class="lede">Analog Racing Club is an iRacing community built on one premise: if a car has TC or ABS, we don’t race it. We race stock cars, Australian Supercars, vintage GT, and vintage formula. We prefer road courses but aren’t opposed to ovals.</p>
</section>

<section class="about-block" id="culture">
  <h3>Culture</h3>
  <p>We are a club with no race officials and no penalties, so respect for each other comes first. Race hard, but treat other drivers like teammates. Avoiding contact matters more than gaining a position. Settle incidents directly and respectfully after the race. The one hard line is incidents per corner: a driver at or over {IPC_LIMIT.toFixed(3)} in the championship standings is driving more aggressively than the club allows, has {IPC_GRACE_RACES} races to bring it under, and sits out the rest of the season if still over, welcome back the next. The site shows the rate on every result, in the standings and on the Stake page, yellow from {IPC_WATCH.toFixed(3)} and red at the limit.</p>
  <ol class="rules">
    {#each RULES as [lead, rest] (lead)}<li><strong>{lead}</strong> {rest}</li>{/each}
  </ol>
</section>

<section class="about-block" id="stake">
  <h3>Stake</h3>
  <p>What we drive and where we race is decided by the club’s stakeholders, and anyone who drives becomes one. How much say you have is your <a class="link" href="/stake">Stake</a>, and it is earned one season at a time.</p>
  <p>Seasons follow the calendar: Spring, Summer, Fall, and Winter. Each has an official championship, plus single sessions and special events open to anyone in the club. All of them pay points, and your Stake is your share of every point paid out that season.</p>
  <p>As a season nears its end, <a class="link" href="/polls">voting opens</a>, and your Stake becomes your weight in it. The car vote decides what the next championship races. The schedule is set round by round, each track chosen by a top driver in the championship or by community vote. Then Stake resets to zero and everyone starts the new season level.</p>
</section>

<section class="about-block" id="format">
  <h3>Format</h3>
  <FormatExplainer />
</section>

<section class="about-block" id="apply">
  <h3>How to Apply</h3>
  <p>There are two ways in. Either one is enough.</p>
  <ul class="rules">
    <li><strong>An iRacing Class A road license</strong> with a safety rating of 4.5 or higher.</li>
    <li><strong>A referral from an existing member</strong> who can vouch for you.</li>
  </ul>
  <p>To apply, <a class="link" href={DISCORD_URL} target="_blank" rel="noopener">join the Discord</a> and either share your iRacing profile or tell us who referred you.</p>
  <div class="join-grid">
    <dl class="join-id">
      <div><dt>League name</dt><dd>Analog Racing Club</dd></div>
      <div><dt>League ID</dt><dd>#12980</dd></div>
    </dl>
    <ol class="join-steps">
      <li>In the iRacing membersite, go to <strong>Racing → Leagues → Find a League</strong>.</li>
      <li>Search for <strong>Analog Racing Club</strong> or League ID <strong>12980</strong>.</li>
      <li>Open the league page and click <strong>Request to Join</strong>.</li>
    </ol>
  </div>
</section>

<section class="about-block" id="logos">
  <h3>Logos</h3>
  <p>The club’s marks, for stream overlays, liveries and the like. Each is a PNG with a transparent background.</p>
  <ul class="logo-grid">
    {#each LOGOS as l (l.file)}
      <li class="logo-card">
        <div class="logo-tile"><img src="/assets/{l.file}" alt="Analog Racing Club {l.name.toLowerCase()}"></div>
        <div class="logo-meta">
          <span class="logo-name">{l.name}</span>
          <span class="logo-note">{l.note}</span>
          <a class="link logo-dl" href="/assets/{l.file}" download>Download PNG ↓</a>
        </div>
      </li>
    {/each}
  </ul>
</section>

<style>
  .logo-grid { list-style: none; margin: 1.5rem 0 0; padding: 0; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 1.5rem; }
  .logo-card { display: grid; gap: 0.7rem; }
  /* An open tile: just a rounded rule around the mark, no fill. */
  .logo-tile {
    display: flex; align-items: center; justify-content: center; min-width: 0;
    aspect-ratio: 4 / 3; padding: 1.5rem; border: var(--rule); border-radius: 12px;
  }
  .logo-tile img { max-width: 100%; max-height: 100%; width: auto; height: auto; display: block; }
  .logo-meta { display: grid; gap: 0.15rem; }
  .logo-name { font-family: var(--display); font-weight: 500; letter-spacing: 0.02em; font-size: 1.05rem; }
  .logo-note { color: var(--muted); font-size: 0.86rem; }
  .logo-dl { margin-top: 0.35rem; font-size: 0.95rem; }
  @media (max-width: 640px) {
    .logo-grid { grid-template-columns: 1fr; }
  }
</style>
