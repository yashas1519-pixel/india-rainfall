<script lang="ts">
  import * as data from '../lib/data';
  import { app } from '../lib/state.svelte';
  import { INTENSITY_COLORS } from '../lib/colors';
  import { INTENSITY_LABEL } from '../lib/domain';

  const m = data.meta;

  /** [1901, 1902, 1903, 2024] -> "1901–1903, 2024" */
  function ranges(ys: number[]): string {
    if (!ys.length) return 'none yet';
    const out: string[] = [];
    let a = ys[0], b = ys[0];
    for (const y of ys.slice(1).concat(NaN)) {
      if (y === b + 1) b = y;
      else {
        out.push(a === b ? String(a) : `${a}–${b}`);
        a = b = y;
      }
    }
    return out.join(', ');
  }
  const partial = Object.entries(m.years_partial ?? {});
  const built = (() => {
    const d = new Date(m.built_at);
    return Number.isNaN(+d) ? m.built_at : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' });
  })();

  const daily: [string, string][] = [['0', 'none'], ['0.1 – 2.4', 'very_light'], ['2.5 – 15.5', 'light'], ['15.6 – 64.4', 'moderate'], ['64.5 – 115.5', 'heavy'], ['115.6 – 204.4', 'very_heavy'], ['≥ 204.5', 'extreme']];
  const departure: [string, string][] = [
    ['≥ +60%', 'Large excess'], ['+20% to +59%', 'Excess'], ['−19% to +19%', 'Normal'], ['−20% to −59%', 'Deficient'], ['−60% to −99%', 'Large deficient'], ['−100%', 'No rain'],
  ];
</script>

<section class="view-about" aria-labelledby="about-title">
  <div class="about-head">
    <h1 id="about-title">About this data</h1>
    <button class="tour-btn glass" onclick={() => app.startTour()}>Take the tour</button>
  </div>

  <div class="cols">
    <article class="panel glass">
      <h2>Source</h2>
      <p>{m.source}. Daily gridded rainfall at 0.25° × 0.25°, {m.first_year}–{m.last_year}, published by IMD Pune (imdpune.gov.in, “Rainfall_25_NetCDF”).</p>
      <h3>Citation</h3>
      <p class="cite">Pai D.S., Latha Sridhar, Rajeevan M., Sreejith O.P., Satbhai N.S. and Mukhopadhyay B. (2014). Development of a new high spatial resolution (0.25° × 0.25°) long period (1901–2010) daily gridded rainfall data set over India and its comparison with existing data sets over the region. <i>MAUSAM</i> 65(1), 1–18.</p>
      <h3>What a value means</h3>
      <p>Each number is the <b>average rainfall over a ~27 km (0.25°) grid cell</b>, interpolated by IMD from rain-gauge stations. It is not a single rain-gauge reading, so a local downpour can be higher than the cell average. A coastal town may fall in a sea cell; it is matched to the nearest land cell.</p>
      <p><b>Each day's value is the 24 hours ending at 8:30 am IST on that date</b> (IMD's convention). Rain that falls in the afternoon or night of one day is counted under the next day. For example, Mumbai's deluge on the afternoon of 26 July 2005 appears under 27 July.</p>
      <p>Because the grid smooths over short distances, very wet narrow strips (the Western Ghats, the Kerala coast) can read lower than station-based figures, and a cell can lean wetter or drier than the town it is named after.</p>
      <p>All-India figures are the area-weighted (cos latitude) mean of all {m.n_cells.toLocaleString('en-IN')} land cells. Normals are monthly means over {m.normal_period[0]}–{m.normal_period[1]}.</p>
    </article>

    <article class="panel glass">
      <h2>IMD categories</h2>
      <table>
        <caption class="sub">Daily rainfall intensity</caption>
        <thead><tr><th scope="col">mm per day</th><th scope="col">Category</th></tr></thead>
        <tbody>
          {#each daily as [range, key]}
            <tr>
              <td class="tabular">{range}</td>
              <td><i class="sw" style:background={INTENSITY_COLORS[key as keyof typeof INTENSITY_COLORS]}></i>{INTENSITY_LABEL[key as keyof typeof INTENSITY_LABEL]}</td>
            </tr>
          {/each}
        </tbody>
      </table>
      <table>
        <caption class="sub">Departure from normal (month or season)</caption>
        <thead><tr><th scope="col">Departure</th><th scope="col">Category</th></tr></thead>
        <tbody>
          {#each departure as [range, label]}<tr><td class="tabular">{range}</td><td>{label}</td></tr>{/each}
        </tbody>
      </table>
      <p class="sub">
        A rainy day has at least 2.5 mm. A heavy-rain day has at least 64.5 mm. The Map's Rainy days view counts them in
        IMD's unrounded values; a state's or district's figure is the area-weighted average of its grid cells' counts.
      </p>
    </article>

    <article class="panel glass">
      <h2>This build</h2>
      <dl>
        <dt>Data version</dt><dd>{m.version}</dd>
        <dt>Built</dt><dd>{built}</dd>
        <dt>Years loaded</dt><dd class="tabular">{ranges(m.years_present)}</dd>
        {#if partial.length}
          <dt>Partial years</dt><dd>{partial.map(([y, n]) => `${y} (${n} days)`).join(', ')}</dd>
        {/if}
        <dt>Normal years used</dt><dd class="tabular">{ranges(m.normal_years_used ?? [])}</dd>
        <dt>District &amp; state averages</dt><dd>{m.has_regions ? 'Available' : 'Coming soon'}</dd>
        <dt>Place-name search</dt><dd>{m.has_places ? 'GeoNames index' : 'Interim list of major cities'}</dd>
      </dl>

      <h2 class="gap">Licences &amp; credits</h2>
      <ul>
        <li>Rainfall data: India Meteorological Department (IMD), Pune. Licence terms: <span class="ph">to be confirmed</span>.</li>
        <li>Place names: GeoNames (geonames.org), CC BY 4.0.{#if !m.has_places} <span class="ph">Used once the place index ships.</span>{/if}</li>
        <li>
          District boundaries: geoBoundaries gbOpen IND ADM2, from Pathways Data Pvt. Ltd. and the Local Government Directory, ODbL 1.0.
          State boundaries: DataMeet via geoBoundaries, CC BY 2.5 IN.
        </li>
        <li>
          District and state rainfall averages are a database derived from ODbL data and are published under ODbL 1.0.
        </li>
        <li>
          Map boundaries (India's border and state lines): Survey of India (indiamaps.gov.in, 2018), as republished by DataMeet.
          The Jammu &amp; Kashmir / Ladakh line (2019) is taken from the DataMeet state boundaries above.
        </li>
        <li>Typeface: Plus Jakarta Sans, SIL Open Font License 1.1.</li>
      </ul>

      <h2 class="gap">Map disclaimer</h2>
      <p>
        India's external boundary and the state boundaries are drawn from Survey of India's boundary data, simplified to
        about 1 km, far finer than the 27 km rainfall grid. The smooth colours are interpolated between IMD's 0.25° grid
        points and clipped to India's outline; switch the map to <em>Grid</em> to see the grid cells themselves. All
        figures (cell values, counts, district and state averages) come from the grid cells, not from the smoothing.
        For India's authoritative boundaries, refer to the Survey of India.
      </p>
    </article>
  </div>
</section>

<style>
  .about-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
  }
  .tour-btn {
    height: 38px;
    padding: 0 18px;
    border-radius: 999px;
    font-size: 14px;
    font-weight: 500;
  }
  .tour-btn:hover {
    background-color: var(--glass-hover);
  }
  .view-about {
    display: flex;
    flex-direction: column;
    gap: 16px;
    width: 100%;
    height: 100%;
    overflow-y: auto;
    text-shadow: var(--shadow-text);
  }
  h1 {
    font-size: 34px;
    font-weight: 500;
    letter-spacing: -0.02em;
  }
  .cols {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
    gap: 16px;
    align-items: start;
  }
  article p {
    font-size: 14px;
    line-height: 1.55;
    color: var(--text-2);
    margin-top: 8px;
  }
  h3 {
    font-size: 14px;
    font-weight: 700;
    margin-top: 14px;
  }
  .cite {
    font-size: 13px;
  }
  .gap {
    margin-top: 18px;
  }
  table {
    width: 100%;
    border-collapse: collapse;
    margin-top: 10px;
    font-size: 13px;
  }
  caption {
    text-align: left;
    padding-bottom: 4px;
  }
  th {
    text-align: left;
    font-weight: 500;
    color: var(--text-4);
    font-size: 12px;
    padding: 4px 0;
  }
  td {
    padding: 5px 0;
    border-top: 1px solid rgba(255, 255, 255, 0.12);
  }
  .sw {
    display: inline-block;
    width: 10px;
    height: 10px;
    border-radius: 3px;
    margin-right: 8px;
    vertical-align: -1px;
    border: 1px solid rgba(255, 255, 255, 0.3);
  }
  dl {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: 6px 14px;
    margin: 10px 0 0;
    font-size: 13px;
  }
  dt {
    color: var(--text-4);
  }
  dd {
    margin: 0;
  }
  ul {
    margin: 8px 0 0;
    padding-left: 18px;
    font-size: 13px;
    line-height: 1.55;
    color: var(--text-2);
  }
</style>
