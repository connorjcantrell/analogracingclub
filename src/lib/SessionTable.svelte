<script>
  // One session, ordered by finishing position, with the columns that matter
  // for it and the points it awarded for the finish — the lap-led bonus is
  // left out here and marked on the Overall table instead. Columns with
  // nothing in them are dropped:
  // an unscored single session has no points, and a standing-start-only event
  // has no grid positions. Shared by the results page; the homepage feed's
  // per-type posts render their own tables.
  import { driverName, session, SESSION_COLS } from './format.js';
  import { roundBadges } from './badges.js';
  import DriverName from './DriverName.svelte';
  import { RESULT_CLEAN_TITLE as CLEAN_TITLE, eventCleanLevels } from './stake-rules.js';

  let { sub, kind, mult = 1, limit = Infinity, qualifyingPlaces = 0 } = $props();
  const all = $derived((session(sub, kind)?.results ?? []).slice()
    .sort((a, b) => (a.finish ?? Infinity) - (b.finish ?? Infinity)));
  const rows = $derived(all.slice(0, limit));
  const cols = $derived((SESSION_COLS[kind] ?? []).filter((c) => all.some((x) => c.cell(x, all, sub) != null)));
  const pts = (x) => x.points?.base ?? x.points?.total ?? 0;
  const scored = $derived(all.some((x) => pts(x) !== 0));
  const badges = $derived(roundBadges(sub, { qualifyingPlaces }));
  // The result's own green: drivers under the field's incidents-per-corner median in this event.
  const clean = $derived(eventCleanLevels(sub));
</script>

{#if !all.length}
  <p class="empty">No results for this session.</p>
{:else}
  <table>
    <thead>
      <tr>
        <th class="pos">Pos</th>
        <th>Driver</th>
        {#each cols as c (c.head)}<th class="num" title={c.title}>{c.head}</th>{/each}
        {#if scored}<th class="num">{mult > 1 ? 'Points 2×' : 'Points'}</th>{/if}
      </tr>
    </thead>
    <tbody>
      {#each rows as x (x.custId)}
        {@const level = clean[x.custId]}
        <tr class={{ clean: level > 0 }} style:--clean={level > 0 ? level : undefined} title={level > 0 ? CLEAN_TITLE : undefined}>
          <td class="pos"><span class="pos-box">{x.finish == null ? '—' : x.finish}</span></td>
          <td class="drv"><DriverName name={driverName(x.displayName)} keys={badges.get(x.custId)} /></td>
          {#each cols as c (c.head)}
            {@const v = c.cell(x, all, sub)}
            <td class={['num', { muted: v == null }]}>{v ?? '—'}</td>
          {/each}
          {#if scored}<td class="num total">{pts(x) * mult}</td>{/if}
        </tr>
      {/each}
    </tbody>
  </table>
{/if}
