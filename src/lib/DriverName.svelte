<script>
  // A driver's name, with the clean check beside it when they wear one
  // (`clean`; see isClean in stake-rules). The pair stays on one line's
  // side: a name that wraps on a phone keeps the badge beside it.
  import CleanBadge from './CleanBadge.svelte';
  let { name, clean = false } = $props();
</script>

{#if clean}<span class="drv-name">{name}<CleanBadge /></span>{:else}{name}{/if}

<style>
  .drv-name { display: inline-flex; align-items: center; gap: 0.45rem; }
</style>
