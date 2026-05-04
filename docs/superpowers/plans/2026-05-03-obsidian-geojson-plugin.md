# Obsidian GeoJSON Plugin Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship v1 of an Obsidian plugin that takes over `.geojson` files and renders them as a MapLibre map with a Protomaps PMTiles basemap, read-only, reacting live to external edits.

**Architecture:** Three-unit decomposition: `main.ts` registers the view and extension; `view.ts` (a `TextFileView`) owns the container DOM and forwards file text to the renderer; `renderer.ts` is an Obsidian-agnostic wrapper around MapLibre that handles the basemap, GeoJSON source, layers, popups, and error banner. Build with Bun (`Bun.build()` in a `build.ts` script with watch+production modes); type-check with `tsgo`. No automated tests in v1 — every functional task includes a manual smoke test in Obsidian.

**Tech Stack:** TypeScript, Bun (bundler + runtime), `@typescript/native-preview` (tsgo), MapLibre GL JS, pmtiles, protomaps-themes-base, @turf/bbox, @turf/helpers, Obsidian API.

**Spec:** [`docs/superpowers/specs/2026-05-03-obsidian-geojson-plugin-design.md`](../specs/2026-05-03-obsidian-geojson-plugin-design.md)

---

## File Structure

Files created over the course of this plan:

| Path | Responsibility |
| --- | --- |
| `manifest.json` | Obsidian plugin manifest (id, name, version, minAppVersion). |
| `package.json` | npm/bun manifest, scripts, deps. |
| `tsconfig.json` | TS compiler config; `noEmit: true`, used by tsgo + LSP. |
| `build.ts` | Bun bundler entry; one-shot, `--watch`, and `--production` modes. |
| `.gitignore` | Standard ignores + `main.js` + `cache/`. |
| `styles.css` | Plugin-owned CSS (error banner, popup styling); MapLibre's CSS is bundled inline. |
| `src/main.ts` | `GeoJSONPlugin extends Plugin`; registers view + `.geojson` extension. |
| `src/view.ts` | `GeoJSONMapView extends TextFileView`; owns the container, debounces, forwards text to the renderer. |
| `src/renderer.ts` | `MapRenderer` class; MapLibre + PMTiles + GeoJSON layers + popup + banner. Knows nothing about Obsidian. |
| `test-fixtures/cities.geojson` | Manual smoke-test fixture (a few cities). |
| `bun.lock` | Bun's binary lockfile, committed. |
| `main.js` | Build output, gitignored. |

---

## Task 1: Project scaffolding

Create the package manifest, plugin manifest, tsconfig, gitignore, and initialize git. No code yet.

**Files:**
- Create: `package.json`
- Create: `manifest.json`
- Create: `tsconfig.json`
- Create: `.gitignore`

- [ ] **Step 1: Initialize git**

```bash
cd "/Users/andrew/Documents/Obsidian Vault/.obsidian/plugins/obsidian-geojson"
git init
git config commit.gpgsign false
```

Expected: `Initialized empty Git repository in .../obsidian-geojson/.git/`.

- [ ] **Step 2: Write `package.json`**

```json
{
  "name": "obsidian-geojson",
  "version": "0.1.0",
  "description": "View .geojson files as a map in Obsidian.",
  "private": true,
  "scripts": {
    "dev": "bun run build.ts --watch",
    "typecheck": "bunx tsgo --noEmit",
    "build": "bun run build.ts --production"
  },
  "devDependencies": {
    "@typescript/native-preview": "latest",
    "@types/node": "latest",
    "bun-types": "latest",
    "obsidian": "latest"
  },
  "dependencies": {
    "maplibre-gl": "latest",
    "pmtiles": "latest",
    "protomaps-themes-base": "latest",
    "@turf/bbox": "latest",
    "@turf/helpers": "latest"
  }
}
```

- [ ] **Step 3: Write `manifest.json`**

```json
{
  "id": "obsidian-geojson",
  "name": "GeoJSON",
  "version": "0.1.0",
  "minAppVersion": "1.5.0",
  "description": "View .geojson files as a map.",
  "author": "Andrew",
  "isDesktopOnly": false
}
```

- [ ] **Step 4: Write `tsconfig.json`**

```json
{
  "compilerOptions": {
    "target": "ES2020",
    "module": "ESNext",
    "moduleResolution": "bundler",
    "lib": ["DOM", "DOM.Iterable", "ES2020"],
    "strict": true,
    "noEmit": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "resolveJsonModule": true,
    "isolatedModules": true,
    "types": ["bun-types"]
  },
  "include": ["src/**/*", "build.ts"]
}
```

- [ ] **Step 5: Write `.gitignore`**

```
node_modules/
main.js
*.log
.DS_Store
cache/
```

(Note: `bun.lock` is intentionally NOT ignored — it must be committed.)

- [ ] **Step 6: Install dependencies**

Run: `bun install`

Expected: `node_modules/` populated, `bun.lock` created.

- [ ] **Step 7: Commit**

```bash
git add package.json manifest.json tsconfig.json .gitignore bun.lock
git commit -m "chore: scaffold obsidian-geojson plugin"
```

---

## Task 2: Build script (`build.ts`)

Create the Bun bundler script. Supports one-shot, `--watch`, and `--production` modes. Watch mode uses `fs.watch` over `src/` (Bun's `--watch` for run scripts only watches the script itself, not its dependencies, so we implement watching explicitly).

**Files:**
- Create: `build.ts`

- [ ] **Step 1: Write `build.ts`**

```ts
import { watch } from 'node:fs';
import { resolve } from 'node:path';

const args = new Set(process.argv.slice(2));
const isProduction = args.has('--production');
const isWatch = args.has('--watch');

const EXTERNALS = [
  'obsidian',
  'electron',
  '@codemirror/state',
  '@codemirror/view',
  '@codemirror/language',
  '@lezer/common',
  '@lezer/highlight',
  '@lezer/lr',
  'fs',
  'path',
  'os',
  'crypto',
  'http',
  'https',
  'stream',
  'url',
  'util',
  'zlib',
];

async function build(): Promise<void> {
  const start = performance.now();
  const result = await Bun.build({
    entrypoints: ['src/main.ts'],
    outdir: '.',
    naming: 'main.js',
    target: 'browser',
    format: 'cjs',
    external: EXTERNALS,
    loader: { '.css': 'text' },
    minify: isProduction,
    sourcemap: isProduction ? 'none' : 'inline',
  });

  if (!result.success) {
    console.error('Build failed:');
    for (const log of result.logs) console.error(log);
    if (!isWatch) process.exit(1);
    return;
  }

  const ms = (performance.now() - start).toFixed(0);
  console.log(`[build] main.js (${isProduction ? 'prod' : 'dev'}) in ${ms}ms`);
}

await build();

if (isWatch) {
  let pending: ReturnType<typeof setTimeout> | null = null;
  const trigger = (): void => {
    if (pending) clearTimeout(pending);
    pending = setTimeout(() => {
      pending = null;
      build().catch((err) => console.error('[build] error:', err));
    }, 50);
  };
  watch(resolve('src'), { recursive: true }, trigger);
  console.log('[build] watching src/ for changes...');
}
```

- [ ] **Step 2: Create empty entry stub so the build can run**

Create `src/main.ts` with a single line so the bundler has something to chew on:

```ts
export default {};
```

- [ ] **Step 3: Run a one-shot build**

Run: `bun run build.ts`

Expected output:
```
[build] main.js (dev) in <NN>ms
```

And `main.js` exists in the plugin root.

- [ ] **Step 4: Run a production build**

Run: `bun run build`

Expected: same plus the bundle is minified (single-line, no whitespace).

- [ ] **Step 5: Commit**

```bash
git add build.ts src/main.ts
git commit -m "build: add Bun bundler script"
```

---

## Task 3: Plugin entry and minimal view

Wire up `GeoJSONPlugin` to register the view + extension. Write `view.ts` as a `TextFileView` that just shows the raw file text in a `<pre>` for now. This is the first end-to-end vertical slice — we want to confirm Obsidian opens `.geojson` files in our view before introducing MapLibre.

**Files:**
- Modify: `src/main.ts`
- Create: `src/view.ts`
- Create: `test-fixtures/cities.geojson`

- [ ] **Step 1: Replace `src/main.ts` with the real plugin entry**

```ts
import { Plugin } from 'obsidian';
import { GeoJSONMapView, VIEW_TYPE_GEOJSON } from './view';

export default class GeoJSONPlugin extends Plugin {
  async onload(): Promise<void> {
    this.registerView(VIEW_TYPE_GEOJSON, (leaf) => new GeoJSONMapView(leaf));
    this.registerExtensions(['geojson'], VIEW_TYPE_GEOJSON);
  }
}
```

- [ ] **Step 2: Write `src/view.ts` (text-only stub)**

```ts
import { TextFileView, WorkspaceLeaf } from 'obsidian';

export const VIEW_TYPE_GEOJSON = 'geojson-map';

export class GeoJSONMapView extends TextFileView {
  private data = '';
  private pre: HTMLPreElement | null = null;

  constructor(leaf: WorkspaceLeaf) {
    super(leaf);
  }

  getViewType(): string {
    return VIEW_TYPE_GEOJSON;
  }

  getIcon(): string {
    return 'map';
  }

  getDisplayText(): string {
    return this.file?.basename ?? 'GeoJSON';
  }

  canAcceptExtension(ext: string): boolean {
    return ext === 'geojson';
  }

  getViewData(): string {
    return this.data;
  }

  setViewData(data: string, _clear: boolean): void {
    this.data = data;
    if (!this.pre) {
      this.pre = this.contentEl.createEl('pre');
    }
    this.pre.setText(data);
  }

  clear(): void {
    this.data = '';
    if (this.pre) this.pre.setText('');
  }

  async onClose(): Promise<void> {
    this.contentEl.empty();
    this.pre = null;
  }
}
```

- [ ] **Step 3: Create the smoke-test fixture**

Create `test-fixtures/cities.geojson` with three cities:

```json
{
  "type": "FeatureCollection",
  "features": [
    { "type": "Feature", "properties": { "name": "San Francisco" }, "geometry": { "type": "Point", "coordinates": [-122.4194, 37.7749] } },
    { "type": "Feature", "properties": { "name": "New York" }, "geometry": { "type": "Point", "coordinates": [-74.0060, 40.7128] } },
    { "type": "Feature", "properties": { "name": "London" }, "geometry": { "type": "Point", "coordinates": [-0.1276, 51.5074] } }
  ]
}
```

- [ ] **Step 4: Type-check**

Run: `bun run typecheck`

Expected: no errors. (`obsidian` types resolve; `WorkspaceLeaf`, `Plugin`, `TextFileView` all valid.)

- [ ] **Step 5: Build**

Run: `bun run build.ts`

Expected: `main.js` produced with no errors.

- [ ] **Step 6: Smoke test in Obsidian**

1. Restart Obsidian (or use the Hot Reload plugin to reload).
2. In Settings → Community plugins, enable **GeoJSON**.
3. Open `test-fixtures/cities.geojson` from the file explorer.

Expected: the file opens in our view (icon: map; tab title: `cities`); the file's JSON is shown verbatim in a `<pre>`. Switching to another note and back keeps the content.

- [ ] **Step 7: Commit**

```bash
git add src/main.ts src/view.ts test-fixtures/cities.geojson
git commit -m "feat: register .geojson view with text stub"
```

---

## Task 4: Renderer skeleton + MapLibre CSS injection

Introduce `MapRenderer` with constructor / `load` / `destroy` signatures. `load` is a no-op for now; we'll fill it in over the next tasks. Inject MapLibre's stylesheet text once on first construction.

**Files:**
- Create: `src/renderer.ts`
- Create: `styles.css`
- Modify: `src/view.ts`

- [ ] **Step 1: Write `styles.css`**

```css
.geojson-map-container {
  width: 100%;
  height: 100%;
  position: relative;
}

.geojson-map-banner {
  position: absolute;
  top: 8px;
  left: 50%;
  transform: translateX(-50%);
  padding: 6px 12px;
  background: var(--background-modifier-error);
  color: var(--text-on-accent);
  border-radius: 6px;
  font-size: 12px;
  z-index: 10;
  pointer-events: none;
}

.geojson-popup-dl {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 4px 12px;
  margin: 0;
  font-size: 12px;
}
.geojson-popup-dl dt { font-weight: 600; }
.geojson-popup-dl dd { margin: 0; word-break: break-word; }
```

- [ ] **Step 2: Write `src/renderer.ts` (skeleton)**

```ts
import maplibreCss from 'maplibre-gl/dist/maplibre-gl.css';

let cssInjected = false;
function ensureCssInjected(): void {
  if (cssInjected) return;
  const style = document.createElement('style');
  style.setAttribute('data-obsidian-geojson', '');
  style.textContent = maplibreCss;
  document.head.appendChild(style);
  cssInjected = true;
}

export class MapRenderer {
  private container: HTMLElement;

  constructor(container: HTMLElement) {
    ensureCssInjected();
    this.container = container;
    this.container.classList.add('geojson-map-container');
  }

  load(_geojsonText: string): void {
    // Filled in by later tasks.
  }

  destroy(): void {
    this.container.empty();
    this.container.classList.remove('geojson-map-container');
  }
}
```

- [ ] **Step 3: Wire the view to the renderer**

Replace `src/view.ts` with the renderer-aware version. Note: `setViewData(data, clear)` debounces by 50ms; `clear=true` disposes any existing renderer (file switched).

```ts
import { TextFileView, WorkspaceLeaf } from 'obsidian';
import { MapRenderer } from './renderer';

export const VIEW_TYPE_GEOJSON = 'geojson-map';

export class GeoJSONMapView extends TextFileView {
  private rawText = '';
  private renderer: MapRenderer | null = null;
  private pendingTimer: number | null = null;

  constructor(leaf: WorkspaceLeaf) {
    super(leaf);
  }

  getViewType(): string {
    return VIEW_TYPE_GEOJSON;
  }

  getIcon(): string {
    return 'map';
  }

  getDisplayText(): string {
    return this.file?.basename ?? 'GeoJSON';
  }

  canAcceptExtension(ext: string): boolean {
    return ext === 'geojson';
  }

  getViewData(): string {
    return this.rawText;
  }

  setViewData(data: string, clear: boolean): void {
    this.rawText = data;

    if (clear) this.disposeRenderer();
    if (!this.renderer) {
      this.renderer = new MapRenderer(this.contentEl);
    }

    if (this.pendingTimer !== null) window.clearTimeout(this.pendingTimer);
    this.pendingTimer = window.setTimeout(() => {
      this.pendingTimer = null;
      this.renderer?.load(this.rawText);
    }, 50);
  }

  clear(): void {
    this.rawText = '';
  }

  async onClose(): Promise<void> {
    if (this.pendingTimer !== null) {
      window.clearTimeout(this.pendingTimer);
      this.pendingTimer = null;
    }
    this.disposeRenderer();
  }

  private disposeRenderer(): void {
    if (this.renderer) {
      this.renderer.destroy();
      this.renderer = null;
    }
    this.contentEl.empty();
  }
}
```

- [ ] **Step 4: Type-check and build**

Run: `bun run typecheck && bun run build.ts`

Expected: no errors. (The `maplibre-gl/dist/maplibre-gl.css` import resolves via the `.css` text loader in `build.ts`. If TS complains about the CSS import not having a type declaration, see Step 5.)

- [ ] **Step 5: If the CSS import errors in tsgo, add a module declaration**

If the previous step produced `Cannot find module 'maplibre-gl/dist/maplibre-gl.css'`, create `src/types.d.ts`:

```ts
declare module '*.css' {
  const css: string;
  export default css;
}
```

Re-run typecheck. Expected: passes.

- [ ] **Step 6: Smoke test in Obsidian**

Reload plugin, open `cities.geojson`.

Expected: an empty container fills the tab area (no visible content yet), and DevTools (Cmd+Opt+I) shows a `<style data-obsidian-geojson>` tag in `<head>`. No console errors.

- [ ] **Step 7: Commit**

```bash
git add styles.css src/renderer.ts src/view.ts src/types.d.ts
git commit -m "feat: add MapRenderer skeleton wired to view"
```

---

## Task 5: Basemap (PMTiles + protomaps light theme)

Initialize MapLibre with the Protomaps demo PMTiles archive and the `light` theme from `protomaps-themes-base`. Register the `pmtiles://` protocol exactly once at module scope. The map shows; no GeoJSON yet.

**Files:**
- Modify: `src/renderer.ts`

- [ ] **Step 1: Add basemap constants and protocol registration**

Replace `src/renderer.ts` with:

```ts
import maplibregl, { Map as MlMap, StyleSpecification } from 'maplibre-gl';
import { Protocol } from 'pmtiles';
import { layers, namedTheme } from 'protomaps-themes-base';
import maplibreCss from 'maplibre-gl/dist/maplibre-gl.css';

const PMTILES_URL = 'https://demo-bucket.protomaps.com/v4.pmtiles';
const GLYPHS_URL =
  'https://protomaps.github.io/basemaps-assets/fonts/{fontstack}/{range}.pbf';
const PROTOMAPS_ATTRIBUTION =
  '<a href="https://protomaps.com">Protomaps</a> © <a href="https://openstreetmap.org">OpenStreetMap</a>';

let cssInjected = false;
function ensureCssInjected(): void {
  if (cssInjected) return;
  const style = document.createElement('style');
  style.setAttribute('data-obsidian-geojson', '');
  style.textContent = maplibreCss;
  document.head.appendChild(style);
  cssInjected = true;
}

let pmtilesProtocolRegistered = false;
function ensurePmtilesProtocol(): void {
  if (pmtilesProtocolRegistered) return;
  const protocol = new Protocol();
  maplibregl.addProtocol('pmtiles', protocol.tile);
  pmtilesProtocolRegistered = true;
}

function buildStyle(): StyleSpecification {
  return {
    version: 8,
    glyphs: GLYPHS_URL,
    sources: {
      protomaps: {
        type: 'vector',
        url: 'pmtiles://' + PMTILES_URL,
        attribution: PROTOMAPS_ATTRIBUTION,
      },
      'geojson-data': {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      },
    },
    layers: [
      ...layers('protomaps', namedTheme('light')),
      // GeoJSON layers appended in Task 7.
    ],
  };
}

export class MapRenderer {
  private container: HTMLElement;
  private map: MlMap | null = null;

  constructor(container: HTMLElement) {
    ensureCssInjected();
    ensurePmtilesProtocol();
    this.container = container;
    this.container.classList.add('geojson-map-container');
  }

  load(_geojsonText: string): void {
    if (!this.map) {
      this.map = new maplibregl.Map({
        container: this.container,
        style: buildStyle(),
        center: [0, 20],
        zoom: 1.5,
      });
    }
  }

  destroy(): void {
    if (this.map) {
      this.map.remove();
      this.map = null;
    }
    this.container.empty();
    this.container.classList.remove('geojson-map-container');
  }
}
```

- [ ] **Step 2: Type-check and build**

Run: `bun run typecheck && bun run build.ts`

Expected: no errors. If `protomaps-themes-base` lacks types, declare in `src/types.d.ts`:

```ts
declare module 'protomaps-themes-base' {
  import type { LayerSpecification } from 'maplibre-gl';
  export default function layers(sourceName: string, theme: string): LayerSpecification[];
}
```

- [ ] **Step 3: Smoke test in Obsidian**

Reload plugin. Open `cities.geojson`.

Expected: a Protomaps light basemap fills the view, attribution shows in the bottom-right. No GeoJSON markers yet (Task 7). Pan/zoom works. DevTools console is clean (network tab shows PMTiles range requests succeeding).

- [ ] **Step 4: Commit**

```bash
git add src/renderer.ts src/types.d.ts
git commit -m "feat: render Protomaps light basemap"
```

---

## Task 6: GeoJSON parsing, normalization, validation, error banner

Add a pure-ish parsing step that accepts `FeatureCollection`, `Feature`, or bare `Geometry`, normalizes to a single `FeatureCollection`, and surfaces a non-blocking banner on invalid input. No new layers yet — we just compute the normalized data and store it.

**Files:**
- Modify: `src/renderer.ts`

- [ ] **Step 1: Add parsing/normalization/banner logic**

Add these helpers at the top of `src/renderer.ts` (below the existing constants), and update `MapRenderer` to use them:

```ts
import { feature, featureCollection } from '@turf/helpers';
import type {
  Feature,
  FeatureCollection,
  Geometry,
  GeoJsonProperties,
} from 'geojson';

const GEOMETRY_TYPES = new Set([
  'Point',
  'LineString',
  'Polygon',
  'MultiPoint',
  'MultiLineString',
  'MultiPolygon',
  'GeometryCollection',
]);

type ParseResult =
  | { ok: true; data: FeatureCollection<Geometry, GeoJsonProperties> }
  | { ok: false; reason: string };

function parseGeoJSON(text: string): ParseResult {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, reason: 'Invalid JSON' };
  }
  if (!raw || typeof raw !== 'object') {
    return { ok: false, reason: 'Not a GeoJSON object' };
  }
  const obj = raw as { type?: unknown };
  const type = obj.type;

  if (type === 'FeatureCollection') {
    const fc = raw as FeatureCollection;
    if (!Array.isArray(fc.features)) return { ok: false, reason: 'Missing features array' };
    return { ok: true, data: fc };
  }
  if (type === 'Feature') {
    const f = raw as Feature;
    if (!f.geometry) return { ok: false, reason: 'Feature missing geometry' };
    return { ok: true, data: featureCollection([f]) };
  }
  if (typeof type === 'string' && GEOMETRY_TYPES.has(type)) {
    const g = raw as Geometry;
    return { ok: true, data: featureCollection([feature(g)]) };
  }
  return { ok: false, reason: `Unsupported type: ${String(type)}` };
}
```

- [ ] **Step 2: Add banner state + helpers to `MapRenderer`**

Update the class to track a banner element and the last-good data; `load` parses and either updates state or shows the banner.

```ts
export class MapRenderer {
  private container: HTMLElement;
  private map: MlMap | null = null;
  private banner: HTMLDivElement | null = null;
  private currentData: FeatureCollection<Geometry, GeoJsonProperties> | null = null;

  constructor(container: HTMLElement) {
    ensureCssInjected();
    ensurePmtilesProtocol();
    this.container = container;
    this.container.classList.add('geojson-map-container');
  }

  load(geojsonText: string): void {
    const parsed = parseGeoJSON(geojsonText);
    if (!parsed.ok) {
      this.showBanner(`${parsed.reason} — showing last valid version`);
      return;
    }

    this.clearBanner();
    this.currentData = parsed.data;

    if (!this.map) {
      this.map = new maplibregl.Map({
        container: this.container,
        style: buildStyle(),
        center: [0, 20],
        zoom: 1.5,
      });
    }
    // Source/layer/fitBounds wiring added in Task 7.
  }

  destroy(): void {
    if (this.map) {
      this.map.remove();
      this.map = null;
    }
    this.clearBanner();
    this.currentData = null;
    this.container.empty();
    this.container.classList.remove('geojson-map-container');
  }

  private showBanner(message: string): void {
    if (!this.banner) {
      this.banner = this.container.createDiv({ cls: 'geojson-map-banner' });
    }
    this.banner.setText(message);
  }

  private clearBanner(): void {
    if (this.banner) {
      this.banner.remove();
      this.banner = null;
    }
  }
}
```

- [ ] **Step 3: Type-check and build**

Run: `bun run typecheck && bun run build.ts`

Expected: no errors. (`@types/geojson` is bundled with `maplibre-gl`'s deps; if not, run `bun add -d @types/geojson` and re-typecheck.)

- [ ] **Step 4: Smoke test in Obsidian**

1. Open `cities.geojson` — basemap renders, no banner, no console errors.
2. In another editor, replace the file content with `not json at all`. Save.
3. Switch back to Obsidian.

Expected: a red banner appears reading `Invalid JSON — showing last valid version`. Basemap still visible.

4. Restore the file content. Save.

Expected: banner clears.

5. Try `{ "type": "Bogus" }` — banner shows `Unsupported type: Bogus`.
6. Try a bare Point: `{ "type": "Point", "coordinates": [0, 0] }` — banner clears (no error).

- [ ] **Step 5: Commit**

```bash
git add src/renderer.ts
git commit -m "feat: parse + validate GeoJSON with error banner"
```

---

## Task 7: GeoJSON source, layers, and fitBounds

Wire the parsed `FeatureCollection` into the `geojson-data` MapLibre source, add the three layers (fill, line, point), and fit bounds on first successful load. Subsequent loads update the source data only — no re-fit (this preserves user pan/zoom under external edits).

**Files:**
- Modify: `src/renderer.ts`

- [ ] **Step 1: Add layer specs and bbox computation**

Add at the top of `src/renderer.ts` (after the existing imports / constants):

```ts
import { bbox } from '@turf/bbox';
import type { LayerSpecification, GeoJSONSource } from 'maplibre-gl';

const GEOJSON_LAYERS: LayerSpecification[] = [
  {
    id: 'gj-fill',
    type: 'fill',
    source: 'geojson-data',
    filter: ['==', ['geometry-type'], 'Polygon'],
    paint: {
      'fill-color': '#3b82f6',
      'fill-opacity': 0.25,
    },
  },
  {
    id: 'gj-line',
    type: 'line',
    source: 'geojson-data',
    filter: [
      'in',
      ['geometry-type'],
      ['literal', ['Polygon', 'LineString']],
    ],
    paint: {
      'line-color': '#1d4ed8',
      'line-width': 2,
    },
  },
  {
    id: 'gj-point',
    type: 'circle',
    source: 'geojson-data',
    filter: ['==', ['geometry-type'], 'Point'],
    paint: {
      'circle-radius': 5,
      'circle-color': '#ef4444',
      'circle-stroke-color': '#ffffff',
      'circle-stroke-width': 1.5,
    },
  },
];
```

Update `buildStyle()` to append the layers:

```ts
function buildStyle(): StyleSpecification {
  return {
    version: 8,
    glyphs: GLYPHS_URL,
    sources: {
      protomaps: {
        type: 'vector',
        url: 'pmtiles://' + PMTILES_URL,
        attribution: PROTOMAPS_ATTRIBUTION,
      },
      'geojson-data': {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      },
    },
    layers: [...layers('protomaps', namedTheme('light')), ...GEOJSON_LAYERS],
  };
}
```

- [ ] **Step 2: Update `MapRenderer.load` to push data and fit bounds on first load**

Replace the `load` method body with:

```ts
  load(geojsonText: string): void {
    const parsed = parseGeoJSON(geojsonText);
    if (!parsed.ok) {
      this.showBanner(`${parsed.reason} — showing last valid version`);
      return;
    }

    this.clearBanner();
    const data = parsed.data;
    const isFirstLoad = this.map === null;
    this.currentData = data;

    if (isFirstLoad) {
      this.map = new maplibregl.Map({
        container: this.container,
        style: buildStyle(),
        center: [0, 20],
        zoom: 1.5,
      });
      this.map.once('load', () => {
        const src = this.map?.getSource('geojson-data') as GeoJSONSource | undefined;
        src?.setData(data);
        this.fitToData(data);
      });
      return;
    }

    const src = this.map!.getSource('geojson-data') as GeoJSONSource | undefined;
    src?.setData(data);
    // Intentionally no fitBounds on subsequent loads.
  }

  private fitToData(data: FeatureCollection<Geometry, GeoJsonProperties>): void {
    if (!this.map) return;
    if (data.features.length === 0) {
      this.showBanner('No features');
      return;
    }
    const [minX, minY, maxX, maxY] = bbox(data) as [number, number, number, number];
    if (!Number.isFinite(minX) || !Number.isFinite(minY) || !Number.isFinite(maxX) || !Number.isFinite(maxY)) {
      return;
    }
    const isPoint = minX === maxX && minY === maxY;
    if (isPoint) {
      this.map.flyTo({ center: [minX, minY], zoom: 14, animate: false });
    } else {
      this.map.fitBounds(
        [
          [minX, minY],
          [maxX, maxY],
        ],
        { padding: 40, maxZoom: 16, animate: false },
      );
    }
  }
```

- [ ] **Step 3: Type-check and build**

Run: `bun run typecheck && bun run build.ts`

Expected: no errors.

- [ ] **Step 4: Smoke test in Obsidian**

1. Open `test-fixtures/cities.geojson`.

Expected: the three city points render as red circles with a white outline, and the map fits to a bounding box covering all three (visible together at world / continental zoom).

2. Replace `cities.geojson` with a single-point file (one feature) and reopen.

Expected: map flies to the point at zoom 14.

3. Replace with an empty FeatureCollection (`{ "type": "FeatureCollection", "features": [] }`).

Expected: basemap at default world view, banner reads `No features`.

4. Replace with a polygon feature.

Expected: polygon fills (blue 25% opacity), outline (darker blue), fits.

- [ ] **Step 5: Commit**

```bash
git add src/renderer.ts
git commit -m "feat: render GeoJSON layers with first-load fit"
```

---

## Task 8: External-edit refresh (no viewport jump)

Verify the existing `setViewData` → debounced `renderer.load` path correctly handles external edits without re-fitting bounds. This task is mostly verification; if the smoke test fails, fix `view.ts`.

**Files:**
- Modify (if needed): `src/view.ts`

- [ ] **Step 1: Smoke test the external-edit path**

1. Open `cities.geojson` in Obsidian.
2. Pan and zoom into Europe.
3. In a separate text editor (or via `bun -e "await Bun.write(...)"`), edit the file: add a fourth city, e.g.:

```json
{ "type": "Feature", "properties": { "name": "Tokyo" }, "geometry": { "type": "Point", "coordinates": [139.6503, 35.6762] } }
```

Save the file.

Expected: within ~50ms after save, a fourth red dot appears (Tokyo). The Europe viewport is **preserved** — no zoom-out, no fly. Pan/zoom continues to feel uninterrupted.

4. Save the file again with no changes.

Expected: no flicker, no viewport change.

- [ ] **Step 2: If the viewport jumps**

This indicates `fitToData` is being called on subsequent loads. Re-check Task 7 Step 2 — the `else` branch in `load()` must not call `fitToData`. Fix and re-run the smoke test.

- [ ] **Step 3: Smoke test rapid-edit coalescing**

Make 5 quick saves to the file in succession (within ~100ms total). Expected: a single re-render, no console errors, banner stays clear.

- [ ] **Step 4: Commit (only if changes were needed)**

If you fixed something in Step 2:

```bash
git add src/view.ts src/renderer.ts
git commit -m "fix: preserve viewport on external edits"
```

Otherwise: no commit.

---

## Task 9: Click popups

Reusable popup; click anywhere on the map → topmost feature in our layers → popup with `properties` as a `<dl>`. Click on empty space → popup closes.

**Files:**
- Modify: `src/renderer.ts`

- [ ] **Step 1: Add popup state and click handler**

Add to imports:

```ts
import maplibregl, { Map as MlMap, MapMouseEvent, Popup } from 'maplibre-gl';
```

Add a method that builds popup HTML from a feature's properties:

```ts
function renderPropertiesHTML(properties: GeoJsonProperties): string {
  if (!properties || Object.keys(properties).length === 0) {
    return '<em>(no properties)</em>';
  }
  const rows = Object.entries(properties)
    .map(([k, v]) => {
      const value = typeof v === 'object' && v !== null ? JSON.stringify(v) : String(v);
      const safeKey = escapeHtml(k);
      const safeValue = escapeHtml(value);
      return `<dt>${safeKey}</dt><dd>${safeValue}</dd>`;
    })
    .join('');
  return `<dl class="geojson-popup-dl">${rows}</dl>`;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
```

Add `popup` field to `MapRenderer`:

```ts
  private popup: Popup | null = null;
  private popupFeatureId: string | number | null = null;
```

Attach the click handler inside the `map.once('load', ...)` callback in `load()` (just after the source's first `setData`). Update that block:

```ts
      this.map.once('load', () => {
        const src = this.map?.getSource('geojson-data') as GeoJSONSource | undefined;
        src?.setData(data);
        this.fitToData(data);
        this.attachPopupHandler();
      });
```

And add:

```ts
  private attachPopupHandler(): void {
    if (!this.map) return;
    this.map.on('click', (e: MapMouseEvent) => this.handleMapClick(e));
  }

  private handleMapClick(e: MapMouseEvent): void {
    if (!this.map) return;
    const hits = this.map.queryRenderedFeatures(e.point, {
      layers: ['gj-fill', 'gj-line', 'gj-point'],
    });
    if (hits.length === 0) {
      this.closePopup();
      return;
    }
    const feature = hits[0];
    this.openPopupAt(e.lngLat, feature.properties as GeoJsonProperties, feature.id ?? null);
  }

  private openPopupAt(
    lngLat: maplibregl.LngLat | maplibregl.LngLatLike,
    properties: GeoJsonProperties,
    featureId: string | number | null,
  ): void {
    if (!this.map) return;
    if (!this.popup) {
      this.popup = new maplibregl.Popup({ closeButton: true, closeOnClick: false });
    }
    this.popup
      .setLngLat(lngLat)
      .setHTML(renderPropertiesHTML(properties))
      .addTo(this.map);
    this.popupFeatureId = featureId;
  }

  private closePopup(): void {
    if (this.popup) {
      this.popup.remove();
    }
    this.popupFeatureId = null;
  }
```

Update `destroy()` to also remove the popup:

```ts
  destroy(): void {
    this.closePopup();
    if (this.map) {
      this.map.remove();
      this.map = null;
    }
    this.clearBanner();
    this.currentData = null;
    this.container.empty();
    this.container.classList.remove('geojson-map-container');
  }
```

- [ ] **Step 2: Type-check and build**

Run: `bun run typecheck && bun run build.ts`

Expected: no errors.

- [ ] **Step 3: Smoke test in Obsidian**

1. Open `cities.geojson`. Click San Francisco.

Expected: popup near the dot, content `name | San Francisco` in a 2-column grid. Close button visible.

2. Click empty ocean.

Expected: popup closes.

3. Replace one city's `properties` with `{}` and re-click that city.

Expected: popup says `(no properties)`.

4. Add a feature with object-valued property like `{ "tags": ["a", "b"] }` and click it.

Expected: popup row shows `tags | ["a","b"]` (JSON-stringified, HTML-escaped).

5. Try a feature whose `properties.name` contains `<script>` — confirm it renders as text, not as a tag.

- [ ] **Step 4: Commit**

```bash
git add src/renderer.ts
git commit -m "feat: feature popups with property table"
```

---

## Task 10: Popup refresh on external edit

When the open popup's underlying feature has a top-level `id` and is still present in the new data, refresh the popup HTML in place. If the feature has no `id`, or it's no longer in the new data, close the popup.

**Files:**
- Modify: `src/renderer.ts`

- [ ] **Step 1: Refactor `load()` to refresh the popup after data updates**

Change the post-update branch in `load()` to call a new `refreshPopupAfterDataChange` method.

For the **first-load** branch (inside `map.once('load')`), no popup can be open yet, so no change.

For the **subsequent-load** branch:

```ts
    const src = this.map!.getSource('geojson-data') as GeoJSONSource | undefined;
    src?.setData(data);
    this.refreshPopupAfterDataChange(data);
```

- [ ] **Step 2: Implement `refreshPopupAfterDataChange`**

```ts
  private refreshPopupAfterDataChange(
    data: FeatureCollection<Geometry, GeoJsonProperties>,
  ): void {
    if (!this.popup || !this.popup.isOpen()) return;

    if (this.popupFeatureId === null) {
      this.closePopup();
      return;
    }

    const matching = data.features.find((f) => f.id === this.popupFeatureId);
    if (!matching) {
      this.closePopup();
      return;
    }

    this.popup.setHTML(renderPropertiesHTML(matching.properties ?? null));
  }
```

- [ ] **Step 3: Type-check and build**

Run: `bun run typecheck && bun run build.ts`

Expected: no errors.

- [ ] **Step 4: Smoke test — popup with id**

1. Edit `cities.geojson` so each feature has a top-level `id` (e.g. `"id": "sf"`, `"id": "nyc"`, `"id": "lon"`).
2. Open in Obsidian, click San Francisco — popup opens.
3. In another editor, edit SF's `properties.name` to `"San Francisco, CA"`. Save.

Expected: popup updates in place to show the new name; popup stays open at the same lat/lng.

4. Edit the file to remove the SF feature entirely. Save.

Expected: popup closes.

- [ ] **Step 5: Smoke test — popup without id**

1. Edit `cities.geojson` to remove all `id` fields.
2. Open, click San Francisco — popup opens.
3. Save the file (any modification).

Expected: popup closes (we can't reliably re-identify it).

- [ ] **Step 6: Commit**

```bash
git add src/renderer.ts
git commit -m "feat: refresh popup content on external edit"
```

---

## Task 11: Offline / network-failure resilience check

Make sure the plugin degrades gracefully when tile fetches fail. No code changes expected — this is a verification task. If something breaks, fix it.

**Files:**
- Modify (if needed): `src/renderer.ts`

- [ ] **Step 1: Smoke test — offline mode**

1. Open `cities.geojson` while online; let the basemap fully render. Pan around to populate the cache.
2. Disable Wi-Fi / disconnect from network.
3. Restart Obsidian; reopen `cities.geojson`.

Expected: tiles previously cached render; uncached areas appear blank or partially rendered. GeoJSON features (red dots) still render. No JS errors in console (network errors in the network tab are OK and expected).

- [ ] **Step 2: Smoke test — bad PMTiles URL**

Temporarily change `PMTILES_URL` to a 404 URL (e.g. append `-bogus` to the bucket). Rebuild, reopen file.

Expected: basemap is blank (no labels, no tiles), but **GeoJSON features still render** at their world coordinates, and the app does not crash. Revert the URL.

- [ ] **Step 3: If anything crashed in Step 1 or 2**

Add try/catch around the map creation if needed, or surface a banner:

```ts
this.showBanner('Basemap failed to load — features only');
```

This is unlikely; MapLibre handles network failures gracefully by default. Only fix if Step 1/2 actually broke.

- [ ] **Step 4: Commit (only if changes were needed)**

```bash
git add src/renderer.ts
git commit -m "fix: graceful offline degradation"
```

---

## Task 12: Bundle size + production build verification

Confirm the production bundle is reasonable and works end-to-end.

**Files:** none modified.

- [ ] **Step 1: Run a full clean build**

```bash
rm -f main.js
bun run build
```

Expected: `main.js` produced; output mentions `(prod)`; no errors.

- [ ] **Step 2: Inspect bundle size**

```bash
wc -c main.js
ls -lh main.js
```

Expected: under ~1.5 MB (target ≈700 KB minified per spec). If much larger, inspect with `bun build src/main.ts --analyze` (or check whether `@turf/turf` was accidentally pulled in instead of sub-packages).

- [ ] **Step 3: Smoke test the production build**

In Obsidian, reload the plugin. Open `cities.geojson`.

Expected: identical behavior to the dev build — basemap renders, points appear, popup works, external edits update the view.

- [ ] **Step 4: Final typecheck**

```bash
bun run typecheck
```

Expected: zero errors.

- [ ] **Step 5: Tag the release**

```bash
git tag v0.1.0
```

(No push — local tag only. The user can decide where this goes later.)

---

## Self-Review

The following checks were run against this plan after writing it:

**Spec coverage:**
- Goal & non-goals → covered (no editing/drawing in any task; no settings tab; no tests; no `.json` takeover).
- User-visible behavior — file open / map render / fit / popups / external edits / banners / offline → Tasks 3, 5, 7, 8, 9, 10, 11.
- `main.ts` / `view.ts` / `renderer.ts` architecture → Tasks 3, 4 (view + renderer skeleton), 5–10 (renderer fill-in).
- GeoJSON handling (FC/Feature/Geometry, structural validation, normalize via turf, bbox) → Task 6 + Task 7.
- Three-layer rendering with the specified colors/expressions → Task 7.
- Popups: queryRenderedFeatures, properties dl, JSON-stringify objects, "(no properties)", refresh-by-id → Tasks 9 + 10.
- Basemap: PMTiles URL, glyphs URL, light theme, attribution, single protocol registration → Task 5.
- External-edit handling: 50ms debounce, no re-fit, popup refresh → Task 4 (debounce), Task 8 (verify), Task 10 (popup refresh).
- Build & deployment: Bun, build.ts modes, externals, CSS text loader, scripts → Tasks 1 + 2.
- Dev loop: Hot Reload picks up `main.js` → covered in Task 3 smoke test.
- File layout / .gitignore / bun.lock committed → Task 1.

**Placeholder scan:** none — every step has either concrete code, an exact command, or a specific smoke test.

**Type consistency:** `MapRenderer` constructor / `load(text: string): void` / `destroy(): void` consistent across Tasks 4–10. `parseGeoJSON` return type stable. `closePopup` / `popupFeatureId` consistent across Tasks 9–10.

---

## Execution Handoff

Plan complete and saved to `docs/superpowers/plans/2026-05-03-obsidian-geojson-plugin.md`.
