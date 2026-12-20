<script>
  // The "i" button for one concept: its definition and example, straight
  // from the concept graph. Shows nothing when the graph does not define it.
  import { page } from '$app/state';
  import InfoTip from './InfoTip.svelte';
  let { slug } = $props();
  const term = $derived(page.data.terms?.[slug]);
</script>

{#if term}
  <InfoTip label="What {term.label} means">
    <p>{term.definition}</p>
    {#if term.example}<p class="eg">For example: {term.example}</p>{/if}
  </InfoTip>
{/if}
