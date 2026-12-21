<script>
  // Where a poll sits in its championship: the rounds in a row, first to last,
  // with the ones being decided lit. `labels` names a round under its mark
  // (round number → a word or two).
  let { count, lit = [], labels = {}, championship = '' } = $props();
  const rounds = $derived(Array.from({ length: Math.max(count ?? 0, ...lit, 0) }, (_, i) => i + 1));
  const list = (ns) => (ns.length <= 1 ? ns.join('') : ns.every((n, i) => i === 0 || n === ns[i - 1] + 1) && ns.length > 2 ? `${ns[0]} to ${ns.at(-1)}` : `${ns.slice(0, -1).join(', ')} and ${ns.at(-1)}`);
  const summary = $derived(`Round${lit.length === 1 ? '' : 's'} ${list([...lit].sort((a, b) => a - b))} of ${rounds.length}${championship ? ` in ${championship}` : ''}`);
</script>

<ol class="strip" aria-label={summary} style={`--n:${rounds.length}`}>
  {#each rounds as r (r)}
    <li class={{ lit: lit.includes(r) }} aria-current={lit.includes(r) ? 'true' : undefined}>
      <span class="mark">{r}</span>
      {#if labels[r]}<span class="cap">{labels[r]}</span>{/if}
    </li>
  {/each}
</ol>

<style>
  /* Each round is a mark with a rule running on to the next; the last is the mark alone. */
  .strip { --mark: 2rem; display: flex; list-style: none; margin: 0; padding: 0 0 1.3rem; max-width: min(100%, calc(var(--n) * 5.5rem)); }
  li { position: relative; flex: 1 1 0; min-width: var(--mark); }
  li:last-child { flex: 0 0 var(--mark); }
  li:not(:last-child)::after { content: ''; position: absolute; top: calc(var(--mark) / 2); left: var(--mark); right: 0; height: 1px; background: var(--rule-strong); }
  /* A run of rounds decided together reads as one stretch. */
  li.lit:has(+ li.lit)::after { height: 3px; margin-top: -1px; background: var(--accent); }
  .mark {
    position: relative; z-index: 1; width: var(--mark); height: var(--mark); display: grid; place-items: center;
    border: 1px solid var(--rule-strong); border-radius: var(--radius); background: var(--bg);
    font-family: var(--display); font-size: 1.05rem; font-variant-numeric: tabular-nums; color: var(--muted);
  }
  li.lit .mark { background: var(--accent); border-color: var(--accent); color: var(--on-accent); font-weight: 600; }
  .cap {
    position: absolute; top: calc(var(--mark) + 0.35rem); left: 0; white-space: nowrap;
    font-family: var(--display); font-size: 0.72rem; letter-spacing: 0.14em; text-transform: uppercase; color: var(--muted);
  }
  li.lit .cap { color: var(--accent-ink); }
  li:last-child .cap { left: auto; right: 0; }
  @media (max-width: 480px) { .strip { --mark: 1.7rem; } .mark { font-size: 0.95rem; } }
</style>
