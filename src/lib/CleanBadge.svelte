<script>
  // The circle check beside a clean driver's name, wherever a driver is
  // named: the stake rule's clean side (cleaner than the season's median)
  // with MIN_RACES championship rounds completed or more (see isClean in
  // stake-rules). Who earns it is the caller's to decide. It explains itself
  // on hover, focus or tap; the empty title keeps the row's own hover text
  // from showing on top of that. The circle is the page's green running to
  // a lighter one, corner to corner; the gradient's id is the instance's own,
  // since a table holds many.
  // Icon: Phosphor Icons, check-circle (fill), MIT License,
  // Copyright (c) 2023 Phosphor Icons.
  import InfoTip from './InfoTip.svelte';
  import { CLEAN_CHECK_TEXT } from './stake-rules.js';
  let { text = CLEAN_CHECK_TEXT } = $props();
  const id = $props.id();
  const gradient = `clean-badge-${id}`;
</script>

<span class="clean-badge" title=""><InfoTip label={text} maxWidth={230}>{#snippet button()}<svg viewBox="0 0 256 256" aria-hidden="true"><defs><linearGradient id={gradient} x1="0" y1="0" x2="1" y2="1"><stop class="from" offset="0" /><stop class="to" offset="1" /></linearGradient></defs><path fill="url(#{gradient})" d="M128 24a104 104 0 1 0 104 104A104.11 104.11 0 0 0 128 24m45.66 85.66l-56 56a8 8 0 0 1-11.32 0l-24-24a8 8 0 0 1 11.32-11.32L112 148.69l50.34-50.35a8 8 0 0 1 11.32 11.32"/></svg>{/snippet}<p>{text}</p></InfoTip></span>

<style>
  /* No line height of its own, so the check centres on the name. */
  .clean-badge { flex: none; display: inline-flex; line-height: 0; }
  svg { display: block; width: 1em; height: 1em; }
  .from { stop-color: var(--green); }
  .to { stop-color: var(--green-soft); }
</style>
