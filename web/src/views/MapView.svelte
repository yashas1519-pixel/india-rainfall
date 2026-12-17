<script lang="ts">
  import * as data from '../lib/data';
  import { cellLat, cellLon } from '../lib/grid';
  import { app, placeData, type MapMode, type MapShow } from '../lib/state.svelte';
  import { regionTitle, type RegionInfo } from '../lib/regions';
  import {
    DEPARTURE_COLORS, DEPARTURE_LEGEND, INTENSITY_LEGEND, intensityColor, MISSING_FILL, mmStepColor, MONTH_STEPS, RAINY_LEGEND, RAINY_STEPS,
    stepLegend, YEAR_STEPS,
  } from '../lib/colors';
  import {
    annualDeparture, dateFromIndex, MEAN_YEARS, dayIndex, daysInMonth, DEPARTURE_LABEL, departureCategory, fmtMm, fmtPct, formatDate, INTENSITY_LABEL,
    intensityOf, MIN_ANNUAL_MEAN, MISSING, MONTHS,
  } from '../lib/domain';
  import { dilate, parseColor, rasterize, type RGBA } from '../lib/smooth';
  import StateTable from '../components/StateTable.svelte';
  import RainyDaysChart from '../components/RainyDaysChart.svelte';
  import { meanOfYearsBefore } from '../lib/stateTable';

  type Mode = MapMode;
  const mode = $derived(app.mapMode); // in app state so links can open a given map (?map=year-vs-mean)
  /** Year mode only: plain totals, or each cell's departure from its 100-year mean. */
  const show = $derived(app.mapShow);
  const dep = $derived(mode === 'year' && show === 'mean');
  /** Year mode: each cell's number of rainy days (IMD: at least 2.5 mm), from maps/rainy_days.bin. */
  const rainy = $derived(mode === 'year' && show === 'rainy');
  const showOptions: [MapShow, string][] = [['total', 'Total'], ['mean', 'vs 100-yr mean'], ...(data.meta.has_rainy_days ? [['rainy', 'Rainy days'] as [MapShow, string]] : [])];
  const period = $derived(data.meanPeriod(dateFromIndex(app.day).y)); // the 100 years before the selected year
  const firstComparable = data.meta.first_year + MEAN_YEARS;
  const sel = $derived(dateFromIndex(app.day));
  const states = data.mapStates(); // the Region menu: states with IMD grid cells
  const areaRef = $derived(app.mapArea ? (states.find((st) => st.code === app.mapArea) ?? null) : null);

  // ------------------------------------------------------------ load the field for the period
  let values = $state.raw<Uint16Array | null>(null);
  let means = $state.raw<Float32Array | null>(null); // per-cell 100-year mean (mm), loaded for the "vs mean" map
  let status = $state<'loading' | 'ready' | 'missing' | 'error'>('loading');
  let token = 0;
  let kind = ''; // what `values` holds (day tenths, month/year mm, rainy days): cleared when that changes

  $effect(() => {
    const m = mode, day = app.day, { y, m: mo } = dateFromIndex(day);
    const t = ++token;
    status = 'loading';
    const k = m === 'year' && rainy ? 'rainy' : m;
    if (k !== kind) {
      kind = k;
      values = null; // don't show totals in rainy-day colours (or mm as days) while the new file loads
      means = null;
    }
    const p = m === 'day' ? data.loadDayMap(day) : m === 'month' ? data.loadMonthMap(y, mo) : rainy ? data.loadRainyDaysMap(y) : data.loadYearMap(y);
    const withMean = dep && data.meanPeriod(y) != null;
    Promise.all([p, withMean ? data.loadAnnualMean(y) : null]).then(
      ([v, mn]) => {
        if (t !== token) return;
        values = v;
        means = mn;
        status = 'ready';
      },
      (e) => {
        if (t !== token) return;
        values = null;
        status = e instanceof data.NotFoundError || !data.hasYear(y) ? 'missing' : 'error';
      },
    );
  });

  const title = $derived(
    (areaRef ? `${areaRef.name} · ` : '') +
    (mode === 'day'
      ? `Rainfall on ${formatDate(app.day, 'long')}`
      : mode === 'month'
        ? `${MONTHS[sel.m - 1]} ${sel.y} total`
        : rainy
          ? `${sel.y}: rainy days (days with at least 2.5 mm)`
          : dep
          ? period
            ? `${sel.y} annual total against the 100 years before it (${period[0]}–${period[1]})`
            : `${sel.y}: no 100-year comparison (the record starts in ${data.meta.first_year})`
          : `${sel.y} annual total`),
  );
  const legend = $derived(
    rainy
      ? RAINY_LEGEND
      : dep
      ? DEPARTURE_LEGEND
      : mode === 'day'
      ? INTENSITY_LEGEND.map((l) => ({ label: l.label.replace(' rain', ''), color: l.color }))
      : stepLegend(mode === 'month' ? MONTH_STEPS : YEAR_STEPS),
  );

  const pctOf = (i: number) => (values && means ? annualDeparture(values[i], means[i]) : null);

  function colorOf(v: Uint16Array, i: number): string | null {
    if (v[i] === MISSING) return null;
    if (dep) {
      const p = pctOf(i);
      return p == null ? MISSING_FILL : DEPARTURE_COLORS[departureCategory(p)];
    }
    if (mode === 'day') return intensityColor(v[i]);
    return mmStepColor(v[i], steps);
  }
  const steps = $derived(rainy ? RAINY_STEPS : mode === 'month' ? MONTH_STEPS : YEAR_STEPS);

  /** How many cells (with a reliable mean) were at least 20% below it: IMD's "deficient" line. */
  const deficit = $derived.by(() => {
    if (!dep || !values || !means || status !== 'ready') return null;
    let low = 0, n = 0;
    for (let i = 0; i < values.length; i++) {
      if (areaCells && !areaCells.has(i)) continue;
      const p = annualDeparture(values[i], means[i]);
      if (p == null) continue;
      n++;
      if (p <= -20) low++;
    }
    return n ? { low, n, pct: Math.round((low / n) * 100) } : null;
  });
  const mmOf = (v: number) => (mode === 'day' ? v / 10 : v);

  function stepPeriod(n: number) {
    const { y, m, d } = sel;
    if (mode === 'day') return app.step(n);
    if (mode === 'month') {
      const t = y * 12 + (m - 1) + n, ny = Math.floor(t / 12), nm = (t % 12) + 1;
      return app.setDay(dayIndex(ny, nm, Math.min(d, daysInMonth(ny, nm))));
    }
    setYear(y + n);
  }

  /** Jump to a year, keeping the month and day (clamped, e.g. 29 Feb -> 28 Feb). */
  const years = [...data.meta.years_present].reverse(); // newest first
  function setYear(y: number) {
    const { m, d } = sel;
    app.setDay(dayIndex(y, m, Math.min(d, daysInMonth(y, m))));
  }

  // ------------------------------------------------------------ rainy days: All India / state yearly averages (chart, headline)
  let rainyAll = $state.raw<Uint16Array | null>(null);
  $effect(() => {
    if (rainy && !rainyAll && data.meta.has_regions) data.loadRainyRegions().then((a) => (rainyAll = a), () => {});
  });
  const rainyName = $derived(areaRef?.name ?? 'All India');
  const rainySeries = $derived(
    rainy && rainyAll ? data.rainyDaysOf(rainyAll, app.mapArea ? { kind: 'state', code: app.mapArea } : null) : null,
  );
  const rainyNow = $derived(
    rainySeries ? { value: rainySeries[sel.y - data.meta.first_year] ?? null, mean: meanOfYearsBefore(rainySeries, sel.y) } : null,
  );

  // ------------------------------------------------------------ projection
  const g = data.grid;
  const indiaBounds = (() => {
    let r0 = Infinity, r1 = -Infinity, c0 = Infinity, c1 = -Infinity;
    for (let i = 0; i < g.nCells; i++) {
      r0 = Math.min(r0, g.rowOf[i]); r1 = Math.max(r1, g.rowOf[i]);
      c0 = Math.min(c0, g.colOf[i]); c1 = Math.max(c1, g.colOf[i]);
    }
    // also fit India's whole outline (islands and the far north have few or no grid cells): 68.0-97.5°E, 6.6-37.2°N
    const { lat0, lon0, step } = g.spec;
    r0 = Math.min(r0, Math.floor((6.6 - lat0) / step)); r1 = Math.max(r1, Math.ceil((37.2 - lat0) / step));
    c0 = Math.min(c0, Math.floor((68.0 - lon0) / step)); c1 = Math.max(c1, Math.ceil((97.5 - lon0) / step));
    return { r0, r1, c0, c1 };
  })();

  // ------------------------------------------------------------ zoom to a state (?area=KA)
  const areaInfo = $derived(app.mapArea ? data.resolveRegion({ kind: 'state', code: app.mapArea }) : null);
  /** The state's grid cells (mostly inside it): the ones counted in the headline. */
  const areaCells = $derived(areaInfo ? new Set(data.cellsOf(areaInfo)) : null);
  /** A UT smaller than the grid (Chandigarh, Delhi, Puducherry): no cell lies mostly inside it, so nothing to count. */
  const tinyArea = $derived(!!areaRef && areaCells?.size === 0);
  let areaGeo = $state.raw<data.StateGeo | null>(null);
  $effect(() => {
    const code = app.mapArea;
    areaGeo = null;
    if (code) data.loadStateGeo(code).then((gg) => { if (app.mapArea === code) areaGeo = gg; });
  });

  const bounds = $derived.by(() => {
    const { lat0, lon0, step, nlat, nlon } = g.spec;
    let { r0, r1, c0, c1 } = indiaBounds;
    if (areaRef) {
      const [x0, y0, x1, y1] = areaRef.bbox;
      r0 = Math.floor((y0 - lat0) / step) - 1; r1 = Math.ceil((y1 - lat0) / step) + 1;
      c0 = Math.floor((x0 - lon0) / step) - 1; c1 = Math.ceil((x1 - lon0) / step) + 1;
      const MIN = 8; // at least 2° each way, so a small state keeps some surroundings
      if (r1 - r0 < MIN) { const m = (r0 + r1) / 2; r0 = Math.floor(m - MIN / 2); r1 = Math.ceil(m + MIN / 2); }
      if (c1 - c0 < MIN) { const m = (c0 + c1) / 2; c0 = Math.floor(m - MIN / 2); c1 = Math.ceil(m + MIN / 2); }
      r0 = Math.max(0, r0); r1 = Math.min(nlat - 1, r1); c0 = Math.max(0, c0); c1 = Math.min(nlon - 1, c1);
    }
    const midLat = lat0 + ((r0 + r1) / 2) * step;
    return { r0, r1, c0, c1, kx: Math.cos((midLat * Math.PI) / 180) };
  });

  let host: HTMLDivElement;
  let canvas: HTMLCanvasElement;
  let W = $state(0), H = $state(0);

  const proj = $derived.by(() => {
    const { r0, r1, c0, c1, kx } = bounds;
    const uw = (c1 - c0 + 1) * kx, uh = r1 - r0 + 1;
    const pad = 12;
    const s = Math.max(0.1, Math.min((W - 2 * pad) / uw, (H - 2 * pad) / uh));
    const sx = s * kx, sy = s;
    return { sx, sy, ox: (W - uw * s) / 2, oy: (H - uh * s) / 2 };
  });
  const xOf = (col: number) => proj.ox + (col - bounds.c0) * proj.sx;
  const yOf = (row: number) => proj.oy + (bounds.r1 - row) * proj.sy;

  // ------------------------------------------------------------ smooth shading + Survey of India boundaries
  const smooth = $derived(app.mapStyle === 'smooth');
  let geo = $state.raw<data.Boundaries | null>(null);
  data.loadBoundaries().then((b) => (geo = b));

  // Cells outside IMD's land grid may be filled from neighbours (so shading reaches the coast); land cells without
  // data for the period never are, and their pixels stay unshaded.
  const outsideGrid = (() => {
    const m = new Uint8Array(g.spec.nlat * g.spec.nlon);
    for (let k = 0; k < m.length; k++) m[k] = g.index[k] < 0 ? 1 : 0;
    return m;
  })();

  /** The period's values on the full lat x lon grid (NaN = no data), grown 2 cells past the coast. */
  const field = $derived.by(() => {
    if (!smooth || !values) return null;
    const { nlat, nlon } = g.spec;
    const f = new Float32Array(nlat * nlon).fill(NaN);
    const blank = new Uint8Array(nlat * nlon);
    for (let i = 0; i < g.nCells; i++) {
      const x = values[i], k = g.rowOf[i] * nlon + g.colOf[i];
      const mn = dep ? (means?.[i] ?? NaN) : NaN;
      if (x === MISSING || (dep && !(mn >= MIN_ANNUAL_MEAN))) {
        blank[k] = 1;
        continue;
      }
      // unrounded % departure, so class edges fall in the right place between cells
      f[k] = dep ? ((x - mn) / mn) * 100 : x;
    }
    return { values: dilate(f, nlat, nlon, 2, outsideGrid), blank };
  });

  const palette = new Map<string, RGBA>();
  const rgba = (css: string) => palette.get(css) ?? palette.set(css, parseColor(css)).get(css)!;
  /** Colour for an interpolated value: the same categories and steps as the grid squares. */
  function smoothColor(v: number): RGBA | null {
    if (dep) return rgba(DEPARTURE_COLORS[departureCategory(Math.round(v))]);
    if (mode === 'day') {
      const c = intensityColor(Math.round(v));
      return c ? rgba(c) : null;
    }
    return rgba(mmStepColor(v, steps));
  }

  /** The shaded raster for the current field and map size (recomputed only when those change, not on hover). */
  const shade = $derived.by(() => {
    const f = field;
    if (!f || W < 10 || H < 10) return null;
    const { sx, sy, ox, oy } = proj, { r1, c0 } = bounds;
    // the whole canvas (not just the bounds), so a zoomed state's surroundings are shaded too; outside the grid is NaN
    const x0 = 0, y0 = 0, cw = Math.ceil(W), ch = Math.ceil(H);
    const k = Math.min(window.devicePixelRatio || 1, 1.5); // raster pixels per CSS pixel
    const w = Math.max(1, Math.round(cw * k)), h = Math.max(1, Math.round(ch * k));
    const px = rasterize(f.values, g.spec.nlat, g.spec.nlon, w, h, {
      col0: c0 - 0.5 + (x0 - ox) / sx, dcol: cw / w / sx,
      row0: r1 + 0.5 - (y0 - oy) / sy, drow: -(ch / h) / sy,
    }, smoothColor, f.blank);
    const img = document.createElement('canvas');
    img.width = w;
    img.height = h;
    img.getContext('2d')!.putImageData(new ImageData(px, w, h), 0, 0);
    return { img, x: x0, y: y0, w: cw, h: ch };
  });

  /** Flat [lon, lat, ...] lines -> a canvas path in the current projection. */
  function toPath(lines: number[][], close: boolean): Path2D {
    const { sx, sy, ox, oy } = proj, { lon0, lat0, step } = g.spec, { c0, r1 } = bounds;
    const p = new Path2D();
    for (const l of lines) {
      for (let i = 0; i < l.length; i += 2) {
        const x = ox + ((l[i] - lon0) / step - c0 + 0.5) * sx, y = oy + (r1 - (l[i + 1] - lat0) / step + 0.5) * sy;
        if (i) p.lineTo(x, y);
        else p.moveTo(x, y);
      }
      if (close) p.closePath();
    }
    return p;
  }

  /** India's outline (for clipping and the border line) and the state lines, projected to the canvas. */
  const geoPaths = $derived.by(() => {
    const b = geo;
    if (!b || W < 10 || H < 10) return null;
    return { outline: toPath(b.outline, true), states: toPath(b.states, false) };
  });

  /** The zoomed state's outline and district lines. */
  const areaPaths = $derived.by(() => {
    const a = areaGeo;
    if (!a || !app.mapArea || W < 10 || H < 10) return null;
    return { outline: toPath(a.outline, true), districts: toPath(a.districts, false) };
  });

  function cellAtPx(px: number, py: number): { row: number; col: number; id: number | null } {
    const col = bounds.c0 + Math.floor((px - proj.ox) / proj.sx);
    const row = bounds.r1 - Math.floor((py - proj.oy) / proj.sy);
    const { nlat, nlon } = g.spec;
    const id = row >= 0 && row < nlat && col >= 0 && col < nlon ? g.index[row * nlon + col] : -1;
    return { row, col, id: id >= 0 ? id : null };
  }

  $effect(() => {
    const ro = new ResizeObserver(() => {
      W = host.clientWidth;
      H = host.clientHeight;
    });
    ro.observe(host);
    return () => ro.disconnect();
  });

  // ------------------------------------------------------------ hover / keyboard cursor
  let hover = $state<{ id: number; x: number; y: number } | null>(null);
  let tipW = $state(230);
  let kb = $state<{ row: number; col: number } | null>(null);
  let dwell = 0;

  function onMove(e: PointerEvent) {
    const r = canvas.getBoundingClientRect();
    const px = e.clientX - r.left, py = e.clientY - r.top;
    const c = cellAtPx(px, py);
    if (c.id == null) {
      hover = null;
      return;
    }
    if (hover?.id !== c.id) {
      clearTimeout(dwell);
      const id = c.id;
      dwell = window.setTimeout(() => data.prefetchCell(id), 180);
    }
    hover = { id: c.id, x: px, y: py };
  }
  function onLeave() {
    hover = null;
    clearTimeout(dwell);
  }
  function selectCell(id: number) {
    app.setPlace({ lat: cellLat(g, id), lon: cellLon(g, id), name: null });
    app.view = 'overview';
  }
  function onClick(e: MouseEvent) {
    const r = canvas.getBoundingClientRect();
    const c = cellAtPx(e.clientX - r.left, e.clientY - r.top);
    if (c.id != null) selectCell(c.id);
  }
  function onKey(e: KeyboardEvent) {
    const d: Record<string, [number, number]> = { ArrowUp: [1, 0], ArrowDown: [-1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
    const start = kb ?? (placeData.cellId != null ? { row: g.rowOf[placeData.cellId], col: g.colOf[placeData.cellId] } : { row: 50, col: 50 });
    if (e.key in d) {
      e.preventDefault();
      const [dr, dc] = d[e.key];
      const k = e.shiftKey ? 4 : 1;
      kb = {
        row: Math.max(bounds.r0, Math.min(bounds.r1, start.row + dr * k)),
        col: Math.max(bounds.c0, Math.min(bounds.c1, start.col + dc * k)),
      };
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      const id = g.index[start.row * g.spec.nlon + start.col];
      if (id >= 0) selectCell(id);
    }
  }
  const kbId = $derived(kb ? g.index[kb.row * g.spec.nlon + kb.col] : -1);

  const info = $derived.by(() => {
    const id = hover?.id ?? (kbId >= 0 ? kbId : null);
    if (id == null) return kb ? { text: 'No data here (sea or outside the grid)', id: null } : null;
    const lat = cellLat(g, id), lon = cellLon(g, id);
    const v = values ? values[id] : MISSING;
    let val = 'no data';
    if (dep && v !== MISSING) {
      const p = pctOf(id), mean = means?.[id];
      val = p == null
        ? `${fmtMm(v, 0)} mm · ${period ? 'no reliable 100-year record here' : 'no 100-year comparison'}`
        : `${fmtMm(v, 0)} mm, 100-yr mean ${fmtMm(mean!, 0)} · ${fmtPct(p)} ${DEPARTURE_LABEL[departureCategory(p)]}`;
    } else if (v !== MISSING) {
      const mm = mmOf(v);
      val = rainy ? `${v} rainy day${v === 1 ? '' : 's'}` : mode === 'day' ? `${fmtMm(mm)} mm · ${INTENSITY_LABEL[intensityOf(mm)]}` : `${fmtMm(mm, 0)} mm`;
    }
    const where = data.regionIndex ? whereOf(id) : '';
    return { text: `${lat.toFixed(2)}°N, ${lon.toFixed(2)}°E${where ? ` (${where})` : ''} — ${val}`, id };
  });

  // ------------------------------------------------------------ region focus (cells only: no boundary lines)
  // A selected district/state is shown by its own grid cells; a selected place faintly shows its district.
  const focus = $derived.by((): { r: RegionInfo; strong: boolean; cells: Set<number> } | null => {
    let r: RegionInfo | null = null, strong = false;
    if (app.place.region && placeData.region) {
      r = placeData.region;
      strong = true;
    } else if (placeData.cellId != null) r = data.regionsForCell(placeData.cellId).district;
    return r ? { r, strong, cells: new Set(data.cellsOf(r)) } : null;
  });
  const focusNote = $derived(
    focus?.strong
      ? focus.cells.size
        ? `Highlighting ${regionTitle(focus.r)} · ${focus.cells.size} cells mostly inside it`
        : `${regionTitle(focus.r)} has no IMD grid cells`
      : '',
  );
  const whereOf = (id: number) => {
    const { district, state } = data.regionsForCell(id);
    return district ? `${district.ref.name}, ${state?.ref.name ?? ''}` : (state?.ref.name ?? '');
  };

  // ------------------------------------------------------------ draw
  $effect(() => {
    if (!canvas || W < 10 || H < 10) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    const ctx = canvas.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    const v = values;
    const { sx, sy } = proj;
    const w = Math.ceil(sx * dpr + 0.5) / dpr, h = Math.ceil(sy * dpr + 0.5) / dpr;
    const gp = geoPaths;
    if (smooth) {
      // land first (so areas without data still read as India), then the shading clipped to the outline
      if (gp) {
        ctx.fillStyle = 'rgba(255,255,255,0.08)';
        ctx.fill(gp.outline, 'evenodd');
      }
      const sh = shade;
      if (sh) {
        ctx.save();
        if (gp) ctx.clip(gp.outline, 'evenodd');
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(sh.img, sh.x, sh.y, sh.w, sh.h);
        ctx.restore();
      }
    } else {
      // grid squares, batched by colour
      const byColor = new Map<string, number[]>();
      for (let i = 0; i < g.nCells; i++) {
        const c = v ? colorOf(v, i) : 'rgba(255,255,255,0.08)';
        if (!c) continue;
        let arr = byColor.get(c);
        if (!arr) byColor.set(c, (arr = []));
        arr.push(i);
      }
      for (const [c, ids] of byColor) {
        ctx.fillStyle = c;
        ctx.beginPath();
        for (const i of ids) ctx.rect(xOf(g.colOf[i]), yOf(g.rowOf[i]), w, h);
        ctx.fill();
      }
    }
    // zoomed to a state: dim everything outside it
    const ap = areaPaths;
    if (ap) {
      const outside = new Path2D();
      outside.rect(0, 0, W, H);
      outside.addPath(ap.outline);
      ctx.fillStyle = 'rgba(8,26,32,0.55)';
      ctx.fill(outside, 'evenodd');
    }
    // Survey of India boundaries: state lines, then India's border on top (each with a dark halo for contrast)
    if (gp) {
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.strokeStyle = 'rgba(0,20,28,0.55)';
      ctx.lineWidth = 2.6;
      ctx.stroke(gp.states);
      ctx.strokeStyle = 'rgba(255,255,255,0.95)';
      ctx.lineWidth = 1.1;
      ctx.stroke(gp.states);
      ctx.strokeStyle = 'rgba(0,20,28,0.55)';
      ctx.lineWidth = 3.2;
      ctx.stroke(gp.outline);
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 1.4;
      ctx.stroke(gp.outline);
    }
    if (ap) {
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.strokeStyle = 'rgba(0,20,28,0.35)';
      ctx.lineWidth = 1.8;
      ctx.stroke(ap.districts);
      ctx.strokeStyle = 'rgba(255,255,255,0.75)';
      ctx.lineWidth = 0.8;
      ctx.stroke(ap.districts);
      ctx.strokeStyle = 'rgba(0,20,28,0.6)';
      ctx.lineWidth = 4;
      ctx.stroke(ap.outline);
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2;
      ctx.stroke(ap.outline);
    }
    const ring = (id: number, r: number, width: number) => {
      const cx = xOf(g.colOf[id]) + sx / 2, cy = yOf(g.rowOf[id]) + sy / 2;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.lineWidth = width + 2;
      ctx.strokeStyle = 'rgba(0,24,32,0.55)';
      ctx.stroke();
      ctx.lineWidth = width;
      ctx.strokeStyle = '#fff';
      ctx.stroke();
    };
    const hl = (row: number, col: number) => {
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = '#fff';
      ctx.strokeRect(xOf(col) - 0.5, yOf(row) - 0.5, sx + 1, sy + 1);
    };
    // region focus: dim everything else (strong), then trace the outer edges of the cell set with a glow
    const f = focus;
    if (f && f.cells.size && !ap && (f.strong || !smooth)) {
      if (f.strong) {
        ctx.fillStyle = 'rgba(8,26,32,0.38)';
        ctx.beginPath();
        for (let i = 0; i < g.nCells; i++) if (!f.cells.has(i)) ctx.rect(xOf(g.colOf[i]), yOf(g.rowOf[i]), w, h);
        ctx.fill();
      }
      const nl = g.spec.nlon;
      const inSet = (r: number, c: number) => {
        const id = r >= 0 && r < g.spec.nlat && c >= 0 && c < nl ? g.index[r * nl + c] : -1;
        return id >= 0 && f.cells.has(id);
      };
      ctx.beginPath();
      for (const i of f.cells) {
        const r = g.rowOf[i], c = g.colOf[i], x = xOf(c), y = yOf(r);
        if (!inSet(r + 1, c)) { ctx.moveTo(x, y); ctx.lineTo(x + sx, y); }
        if (!inSet(r - 1, c)) { ctx.moveTo(x, y + sy); ctx.lineTo(x + sx, y + sy); }
        if (!inSet(r, c - 1)) { ctx.moveTo(x, y); ctx.lineTo(x, y + sy); }
        if (!inSet(r, c + 1)) { ctx.moveTo(x + sx, y); ctx.lineTo(x + sx, y + sy); }
      }
      ctx.lineCap = 'round';
      if (f.strong) {
        ctx.shadowColor = 'rgba(255,255,255,0.9)';
        ctx.shadowBlur = 8;
        ctx.lineWidth = 1.6;
        ctx.strokeStyle = 'rgba(255,255,255,0.95)';
      } else {
        ctx.lineWidth = 1.2;
        ctx.strokeStyle = 'rgba(255,255,255,0.6)';
      }
      ctx.stroke();
      ctx.shadowBlur = 0;
    }
    if (placeData.cellId != null) ring(placeData.cellId, Math.max(7, sx * 1.6), 2);
    if (hover) hl(g.rowOf[hover.id], g.colOf[hover.id]);
    if (kb) hl(kb.row, kb.col);
  });
</script>

<section class="view-map" aria-labelledby="map-title">
  <div class="screen">
  <header class="top">
    <div>
      <h1 id="map-title">Map</h1>
      <p class="sub">{title}{#if focusNote}<span class="focus"> · {focusNote}</span>{/if}</p>
      {#if deficit}
        <p class="headline">
          <strong class="tabular">{deficit.low.toLocaleString('en-IN')}</strong> of {deficit.n.toLocaleString('en-IN')} grid cells{areaRef
            ? ` in ${areaRef.name}`
            : ''} ({deficit.pct}%) got at least 20% less rain than their 100-year average
        </p>
      {:else if rainy && rainyNow}
        <p class="headline">
          {#if rainyNow.value != null}
            {rainyName} averaged <strong class="tabular">{rainyNow.value.toFixed(1)}</strong> rainy days in {sel.y}{#if rainyNow.mean != null}{' · '}<span
                class="tabular">{rainyNow.mean.toFixed(1)} on average in the 100 years before ({sel.y - 100}–{sel.y - 1})</span>{/if}
          {:else}
            No {rainyName} average for {sel.y}: IMD's grid is missing a day for too many of its cells.
          {/if}
        </p>
      {:else if dep && tinyArea && period}
        <p class="headline small">
          {areaRef?.name} is smaller than the 27 km grid, so no grid cell lies mostly inside it. Its area-weighted average
          is in the table below.
        </p>
      {/if}
    </div>
    <div class="controls">
      <label class="glass year-pick area-pick">
        <select aria-label="Region" value={app.mapArea ?? ''} onchange={(e) => (app.mapArea = e.currentTarget.value || null)}>
          <option value="">All India</option>
          {#each states as st (st.code)}
            <option value={st.code}>{st.name}</option>
          {/each}
        </select>
      </label>
      <div class="seg glass" role="group" aria-label="Period">
        {#each [['day', 'Day'], ['month', 'Month'], ['year', 'Year']] as [k, label]}
          <button type="button" aria-pressed={mode === k} onclick={() => (app.mapMode = k as Mode)}>{label}</button>
        {/each}
      </div>
      {#if mode === 'year'}
        <div class="seg glass" role="group" aria-label="Show">
          {#each showOptions as [k, label]}
            <button type="button" aria-pressed={show === k} onclick={() => (app.mapShow = k)}>{label}</button>
          {/each}
        </div>
      {/if}
      <div class="steps">
        <button class="glass step" type="button" aria-label="Previous {mode}" onclick={() => stepPeriod(-1)}>
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="m15 18-6-6 6-6" /></svg>
        </button>
        <label class="glass year-pick">
          <select aria-label="Year" value={sel.y} onchange={(e) => setYear(Number(e.currentTarget.value))}>
            {#each years as y (y)}
              <option value={y} disabled={dep && y < firstComparable}>{y}</option>
            {/each}
          </select>
        </label>
        <button class="glass step" type="button" aria-label="Next {mode}" onclick={() => stepPeriod(1)}>
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="m9 18 6-6-6-6" /></svg>
        </button>
      </div>
    </div>
  </header>

  <div class="body">
    <div class="panel glass map-panel">
      <div class="map" bind:this={host}>
        <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_interactive_element_to_noninteractive_role -->
        <canvas
          bind:this={canvas}
          tabindex="0"
          role="application"
          aria-label="{title}. Rainfall map of India's grid cells. Arrow keys move a cursor, Enter selects the cell."
          aria-describedby="map-info"
          onpointermove={onMove}
          onpointerleave={onLeave}
          onclick={onClick}
          onkeydown={onKey}
          onblur={() => (kb = null)}
          style:cursor={hover ? 'pointer' : 'default'}
        ></canvas>
        {#if status === 'loading' && !values}
          <p class="overlay">Loading map…</p>
        {:else if dep && !period && status === 'ready'}
          <p class="overlay">The 100-year comparison starts in {firstComparable}</p>
        {:else if status === 'missing'}
          <p class="overlay">No data for this period yet</p>
        {:else if status === 'error'}
          <p class="overlay">Could not load this map.</p>
        {/if}
        {#if hover && info}
          <div class="tip glass" bind:clientWidth={tipW} style:transform="translate({Math.max(0, Math.min(hover.x + 14, W - tipW))}px, {Math.max(0, hover.y - 46)}px)">
            {info.text}
          </div>
        {/if}
      </div>
      <p id="map-info" class="caption" aria-live="polite">
        {#if kb && info}{info.text}{:else if smooth}Boundaries: Survey of India. Colours are smoothed between IMD's ~27 km grid points.{:else}Each square is one IMD grid cell (~27 km average). Boundaries: Survey of India.{/if}
      </p>
    </div>

    <aside class="panel glass legend-panel" aria-label="Legend">
      <h2>{rainy ? 'Rainy days' : dep ? 'Against the mean' : mode === 'day' ? 'Daily rain' : mode === 'month' ? 'Monthly total' : 'Annual total'}</h2>
      <p class="sub">{rainy ? 'days in the year with at least 2.5 mm' : dep ? (period ? `% from the ${period[0]}–${period[1]} mean` : `Available from ${firstComparable}`) : mode === 'day' ? 'IMD categories' : 'millimetres'}</p>
      <ul>
        {#each legend as l}
          <li>
            <i style:background={l.color}></i>
            <span class="tabular">{l.label}{#if 'range' in l}<small>{l.range}</small>{/if}</span>
          </li>
        {/each}
      </ul>
      {#if dep && !period}
        <p class="summary">
          A year is compared with the 100 years just before it, and the record begins in {data.meta.first_year}, so this view
          starts in {firstComparable}.
        </p>
      {/if}
      <div class="seg glass style-seg" role="group" aria-label="Map style">
        {#each [['smooth', 'Smooth'], ['grid', 'Grid']] as [k, label]}
          <button type="button" aria-pressed={app.mapStyle === k} onclick={() => (app.mapStyle = k as 'smooth' | 'grid')}>{label}</button>
        {/each}
      </div>
      <button class="glass jump" type="button" onclick={() => document.getElementById(rainySeries ? 'rainy-chart' : 'state-averages')?.scrollIntoView({ behavior: 'smooth' })}>
        {rainySeries ? (app.mapArea ? 'Chart & districts ↓' : 'Chart & states ↓') : app.mapArea ? 'District averages ↓' : 'State averages ↓'}
      </button>
      <p class="hint">Click the map to open that place in Overview.</p>
    </aside>
  </div>
  </div>

  {#if rainySeries}
    <div id="rainy-chart">
      <RainyDaysChart values={rainySeries} year={sel.y} name={rainyName} onpick={setYear} />
    </div>
  {/if}
  <StateTable {mode} {show} day={app.day} area={app.mapArea} />
</section>

<style>
  .focus {
    color: var(--text-2);
  }
  .view-map {
    display: flex;
    flex-direction: column;
    gap: 16px;
    width: 100%;
    height: 100%;
    overflow-y: auto;
    text-shadow: var(--shadow-text);
  }
  .top {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: flex-end;
    gap: 12px;
  }
  h1 {
    font-size: 34px;
    font-weight: 500;
    letter-spacing: -0.02em;
  }
  .controls {
    display: flex;
    gap: 10px;
    align-items: center;
    flex-wrap: wrap;
  }
  .steps {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .year-pick {
    display: grid;
    height: 38px;
    border-radius: 999px;
  }
  .year-pick select {
    appearance: none;
    height: 100%;
    padding: 0 30px 0 16px;
    border: 0;
    border-radius: 999px;
    color: inherit;
    font: inherit;
    font-size: 15px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    cursor: pointer;
    background: transparent
      url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' width='14' height='14' fill='none' stroke='white' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E")
      no-repeat right 11px center;
  }
  .area-pick select {
    max-width: 16em;
    text-overflow: ellipsis;
  }
  .year-pick option {
    color: #10343a;
    background: #fff;
  }
  .step {
    display: grid;
    place-items: center;
    width: 38px;
    height: 38px;
    border-radius: 50%;
  }
  .step svg {
    fill: none;
    stroke: currentColor;
    stroke-width: 1.8;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .body {
    flex: 1;
    min-height: 0;
    display: grid;
    grid-template-columns: minmax(0, 1fr) 200px;
    gap: 16px;
  }
  @media (max-width: 800px) {
    .body {
      grid-template-columns: 1fr;
    }
  }
  .map-panel {
    display: flex;
    flex-direction: column;
    min-height: 360px;
    padding: 14px;
  }
  .map {
    position: relative;
    flex: 1;
    min-height: 320px;
  }
  canvas {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    border-radius: 16px;
    touch-action: manipulation;
  }
  .overlay {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    font-size: 15px;
    color: var(--text-2);
    pointer-events: none;
  }
  .tip {
    position: absolute;
    left: 0;
    top: 0;
    padding: 7px 11px;
    border-radius: 10px;
    font-size: 12px;
    max-width: min(300px, 100%);
    pointer-events: none;
  }
  .caption {
    margin-top: 8px;
    font-size: 12px;
    color: var(--text-3);
  }
  .legend-panel ul {
    list-style: none;
    margin: 12px 0 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .legend-panel li {
    display: flex;
    align-items: center;
    gap: 10px;
    font-size: 13px;
  }
  .legend-panel small {
    display: block;
    font-size: 11.5px;
    color: var(--text-2);
  }
  .legend-panel i {
    width: 18px;
    height: 14px;
    border-radius: 4px;
    border: 1px solid rgba(255, 255, 255, 0.25);
    flex: none;
  }
  .summary {
    margin-top: 14px;
    font-size: 13px;
    line-height: 1.4;
  }
  .headline {
    margin-top: 6px;
    font-size: 15px;
  }
  .headline.small {
    font-size: 14px;
    max-width: 60ch;
  }
  .headline strong {
    font-size: 22px;
    color: #f8a868;
  }
  .style-seg {
    margin-top: 16px;
  }
  .screen {
    flex: none;
    min-height: 100%;
    display: flex;
    flex-direction: column;
    gap: 16px;
  }
  .jump {
    display: block;
    margin-top: 12px;
    height: 34px;
    padding: 0 14px;
    border-radius: 999px;
    font-size: 13px;
    font-weight: 600;
  }
  .hint {
    margin-top: 14px;
    font-size: 12px;
    color: var(--text-3);
  }
</style>
