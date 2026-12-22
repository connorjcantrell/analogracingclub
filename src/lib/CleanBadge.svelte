<script>
  // The circle check beside a clean driver's name: the cleaner half of the
  // club, under the median rate. Who earns it is the caller's to decide. It
  // explains itself on hover, focus or tap; the empty title keeps the row's
  // own hover text from showing on top of that.
  // Icon: Phosphor Icons, check-circle (fill), MIT License,
  // Copyright (c) 2023 Phosphor Icons.
  import InfoTip from './InfoTip.svelte';
  let { text = 'Clean driver: in the cleaner half of the club this season.' } = $props();
</script>

<span class="clean-badge" title=""><InfoTip label={text} maxWidth={230}>{#snippet button()}<svg viewBox="0 0 256 256" aria-hidden="true"><path d="M128 24a104 104 0 1 0 104 104A104.11 104.11 0 0 0 128 24m45.66 85.66l-56 56a8 8 0 0 1-11.32 0l-24-24a8 8 0 0 1 11.32-11.32L112 148.69l50.34-50.35a8 8 0 0 1 11.32 11.32"/></svg>{/snippet}<p>{text}</p></InfoTip></span>

<style>
  /* No line height of its own, so the check centres on the name. */
  .clean-badge { flex: none; display: inline-flex; line-height: 0; }
  svg { display: block; width: 1.2em; height: 1.2em; fill: var(--green); }
</style>
