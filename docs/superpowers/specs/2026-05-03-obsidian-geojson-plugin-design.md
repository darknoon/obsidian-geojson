# Obsidian GeoJSON Plugin — Design

**Date:** 2026-05-03
**Status:** Approved (pending user spec review)
**Scope:** v1, read-only

## Goal

A small Obsidian plugin that takes over `.geojson` files and renders them as
a map using MapLibre GL JS with a Protomaps PMTiles basemap. Read-only in v1:
the file is never mutated by the plugin. The view reacts to external edits
(e.g. another editor, sync, or an AI agent invoking `Edit` on the file)
without losing the user's pan/zoom.

## Non-goals (v1)

- No editing, drawing, or property mutation.
- No basemap configurability (URL, theme) — light theme, hardcoded demo
  PMTiles URL.
- No simplestyle-spec rendering — fixed default styles only.
- No persistent on-disk tile cache (relying on browser HTTP cache + the
  pmtiles.js in-memory directory cache).
- No `.json` takeover, no fenced ```` ```geojson ```` block rendering in
  Markdown notes, no settings tab.
- No automated tests.
- No community-plugin registry submission.

## User-visible behavior

- Opening a `.geojson` file (double-click in the file explorer, quick switcher,
  link, etc.) opens the GeoJSON map view instead of the default text view.
- The view shows a Protomaps light basemap with the file's features rendered
  on top, auto-fit to the data's bounds on first open.
- Clicking a feature opens a popup showing its `properties` as a key/value
  list. Clicking elsewhere closes the popup.
- If the file changes on disk while the view is open, the rendered features
  update in place. The user's current pan/zoom is preserved.
- If the new file contents are invalid JSON or invalid GeoJSON, the previous
  valid map state stays on screen and a non-blocking banner appears
  ("Invalid GeoJSON — showing last valid version"). The banner clears on the
  next successful parse.
- Offline behavior: tiles previously fetched in this or recent sessions render
  from the browser HTTP cache; uncached tiles fail silently (blank), GeoJSON
  features still render.

## Architecture

Three units, each with a single clear responsibility.

### `main.ts` — `GeoJSONPlugin extends Plugin`

- `onload`:
  - `this.registerView('geojson-map', leaf => new GeoJSONMapView(leaf))`
  - `this.registerExtensions(['geojson'], 'geojson-map')`
- `onunload`: Obsidian tears down views; we do nothing extra.
- No settings tab, no commands.

### `view.ts` — `GeoJSONMapView extends TextFileView`

- `getViewType()` → `'geojson-map'`
- `getIcon()` → `'map'`
- `getDisplayText()` → `this.file?.basename ?? 'GeoJSON'`
- `canAcceptExtension(ext)` → `ext === 'geojson'`
- Owns one container `<div>` in `this.contentEl`, instantiates a
  `MapRenderer` against it on first `setViewData`, calls
  `renderer.load(text)` on every `setViewData`, calls `renderer.destroy()`
  on `onClose`.
- `setViewData(data, clear)`:
  - If `clear`, dispose any existing renderer first (file switched).
  - Stash `data` (so `getViewData` can return it untouched).
  - Debounce the call to `renderer.load(data)` by ~50ms to coalesce bursts
    of external writes.
- `getViewData()`: returns the cached text untouched. The plugin never
  mutates the file.

### `renderer.ts` — `MapRenderer`

A pure-ish wrapper around MapLibre. Knows nothing about Obsidian.

```ts
class MapRenderer {
  constructor(container: HTMLElement);
  load(geojsonText: string): void;
  destroy(): void;
}
```

Internal state machine:

- **Uninitialized** (constructor): container is set, no map yet.
- **Initialized** (after first successful `load`): map exists, basemap +
  GeoJSON source + 3 layers added, popup handler attached.

`load(text)`:

1. Parse JSON. On failure → error banner, keep prior state, return.
2. Validate GeoJSON structurally (see "GeoJSON handling" below). On failure
   → error banner, keep prior state, return.
3. Normalize bare `Geometry` to a single-feature `FeatureCollection`
   (RFC 7946 allows bare Geometry as a top-level GeoJSON object;
   normalization is purely so the MapLibre source has uniform input).
4. If uninitialized: build the map (basemap + layers, see "Basemap"),
   set the `geojson-data` source data, attach popup click handler, fit
   bounds, transition to initialized.
5. If initialized: call `getSource('geojson-data').setData(...)`. Do **not**
   re-fit bounds (avoids yanking the viewport during external edits). If
   a popup is open and its feature is no longer present in the new data,
   close it; if still present, refresh its content.
6. Clear any error banner.

`destroy()`: calls `map.remove()`, removes the container's children.

The `pmtiles://` MapLibre protocol is registered exactly once per process,
guarded by a module-level boolean. Never unregistered (Obsidian doesn't
reload our module between view opens, and unregistering would break other
open views).

## File layout

```
.obsidian/plugins/obsidian-geojson/
├── manifest.json
├── package.json
├── tsconfig.json
├── build.ts
├── bun.lock
├── .gitignore
├── src/
│   ├── main.ts
│   ├── view.ts
│   └── renderer.ts
├── styles.css
├── test-fixtures/
│   └── cities.geojson         (small manual smoke-test fixture)
└── main.js                    (build output, gitignored)
```

`docs/superpowers/specs/` lives inside the plugin folder for now (this file).

## GeoJSON handling

**Accepted top-level shapes** (per RFC 7946 §3):

- `FeatureCollection` — primary case.
- `Feature` — wrapped into a single-feature collection internally.
- `Geometry` (Point / LineString / Polygon / MultiPoint / MultiLineString /
  MultiPolygon / GeometryCollection) — wrapped as a `Feature` with empty
  `properties`, then into a single-feature collection.

Anything else → invalid, error banner.

**Validation:** structural only — `type` is one of the expected strings, and
`coordinates` / `geometry` / `features` exists where required. We do not
validate winding order, coordinate ranges, or geometric validity. MapLibre
is tolerant of slightly malformed geometry.

**Bounds:** computed via `@turf/bbox`. `map.fitBounds(bbox, { padding: 40,
maxZoom: 16, animate: false })` on first load. Single-point edge case:
`flyTo({ center, zoom: 14 })`. Empty collection: leave the basemap at the
default view, show a "No features" banner.

**Normalization:** uses `@turf/helpers` (`feature(geometry)`,
`featureCollection(features)`).

## Rendering

**Single MapLibre source** named `geojson-data`, type `geojson`.

**Three layers**, added once on first load:

| Layer id   | Type     | Filter                                 | Style                                      |
| ---------- | -------- | -------------------------------------- | ------------------------------------------ |
| `gj-fill`  | `fill`   | `['==', ['geometry-type'], 'Polygon']` | fill `#3b82f6` @ 0.25 opacity              |
| `gj-line`  | `line`   | geometry-type in `['Polygon','LineString']` (covers polygon outlines too) | stroke `#1d4ed8`, width 2 |
| `gj-point` | `circle` | `['==', ['geometry-type'], 'Point']`   | radius 5, fill `#ef4444`, white stroke 1.5 |

Multi-geometry types (`MultiPolygon`, etc.) are matched by MapLibre's
`geometry-type` expression returning the singular form, so no extra filter
work is needed.

Colors are exposed as CSS custom properties in `styles.css` for future
theming, but values are hardcoded constants in v1.

## Popups

One reusable `maplibregl.Popup` instance.

- On `click` anywhere on the map, `map.queryRenderedFeatures(point, { layers:
  ['gj-fill', 'gj-line', 'gj-point'] })`.
- If hits: take the topmost feature, render its `properties` into the popup
  body as a 2-column `<dl>` (key / value, value JSON-stringified for objects
  and arrays). If `properties` is missing or empty: show "(no properties)".
- If no hits: close any open popup.
- On external-edit refresh: if the open popup's feature has a top-level
  `id`, look it up in the new data and refresh the popup content if it's
  still present, else close. If the feature has no `id`, close the popup
  unconditionally (we can't reliably re-identify it).
- **Caveat:** MapLibre's GeoJSON source preserves numeric `Feature.id`
  values exactly, but converts string ids to internal numeric indices
  when rendering tiles. As a result, popup-refresh-in-place only works
  for features with numeric ids; features with string ids will have the
  popup close on the first external edit (because the rendered
  `feature.id` won't match the original string id in `currentData`).
  Acceptable for v1 — numeric ids are the common case for editor
  workflows. v1.1 could `promoteId` from a property if needed.

## Basemap

**Source:** Protomaps demo PMTiles, hardcoded constant:

- URL: `https://demo-bucket.protomaps.com/v4.pmtiles`
- Glyphs: `https://protomaps.github.io/basemaps-assets/fonts/{fontstack}/{range}.pbf`
- Theme: `light` from `protomaps-themes-base`.

**CORS:** the demo PMTiles bucket does **not** set
`Access-Control-Allow-Origin`, so renderer-level `fetch` (the default the
`pmtiles` library uses) is blocked by the browser. We work around this by
implementing a custom `pmtiles` `Source` backed by Obsidian's `requestUrl`
API, which routes the request through Electron's main process and bypasses
browser CORS. The custom source is registered with the protocol via
`protocol.add(new PMTiles(new RequestUrlSource(URL)))` before
`maplibregl.addProtocol('pmtiles', protocol.tile)`. The glyphs URL hosted
on GitHub Pages does set `Access-Control-Allow-Origin: *`, so glyphs go
through MapLibre's normal `fetch` path. If we ever swap to a different
PMTiles host with permissive CORS, we can drop the wrapper.

**Style construction:**

```ts
const style = {
  version: 8,
  glyphs: GLYPHS_URL,
  sources: {
    protomaps: {
      type: 'vector',
      url: 'pmtiles://' + PMTILES_URL,
      attribution: '<a href="https://protomaps.com">Protomaps</a> © <a href="https://openstreetmap.org">OpenStreetMap</a>',
    },
    'geojson-data': { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
  },
  layers: [
    ...layers('protomaps', 'light'),
    // gj-fill, gj-line, gj-point appended here
  ],
};
```

The GeoJSON source and our 3 layers are merged into the style up-front (not
appended after `map.load`) to avoid a flicker.

**Attribution:** rendered by MapLibre's built-in attribution control from
the source's `attribution` field. No custom UI.

**Offline / caching:**

- Browser HTTP cache (Electron) caches PMTiles range responses per the demo
  bucket's `Cache-Control` headers. Survives sessions until evicted.
- pmtiles.js's `SharedPromiseCache` (default-on) caches the archive's
  directory entries within a session.
- No persistent on-disk tile cache in v1. Tile fetch failures are silent
  (MapLibre default); GeoJSON layers still render on whatever tiles are
  available (or blank).

## External-edit handling

`TextFileView.setViewData(data, clear)` is invoked by Obsidian whenever the
underlying file changes — including writes from AI agents using `Edit`.
The view debounces by ~50ms and forwards the new text to
`renderer.load(text)`, which is idempotent and incremental:

- Initialized path: update the source via `setData` only. Do not re-fit
  bounds. Refresh or close the popup as described above.
- Invalid intermediate state during agent multi-edit: error banner, keep
  prior valid map state. Cleared on next successful parse.
- File switched (`clear=true`): dispose renderer, rebuild on the next
  `setViewData`.

## Build & deployment

**Toolchain:** TypeScript + Bun (install + bundler + script runtime). Type
checking via `tsgo` (`@typescript/native-preview`), run manually, not as part
of the build.

**`build.ts`** — uses `Bun.build()`:

- Entry `src/main.ts` → output `main.js`.
- `format: 'cjs'`, `target: 'browser'`.
- Externals: `obsidian`, `electron`, `@codemirror/state`, `@codemirror/view`,
  `@codemirror/language`, `@lezer/common`, `@lezer/highlight`, `@lezer/lr`,
  plus Node builtins.
- `loader: { '.css': 'text' }` — `maplibre-gl/dist/maplibre-gl.css` imported
  as a string and injected via a `<style>` element on first view open.
- Dev (`--watch`): rebuild on change, no minify, inline source maps.
- Prod (`--production`): minified, no source maps.

**`package.json` scripts:**

```json
{
  "dev": "bun run build.ts --watch",
  "typecheck": "bunx tsgo --noEmit",
  "build": "bun run build.ts --production"
}
```

`typecheck` is run manually (or wired to the editor LSP). `dev` and `build`
do not gate on it, so watch rebuilds stay instant.

**Dependencies:**

- runtime: `maplibre-gl`, `pmtiles`, `protomaps-themes-base`, `@turf/bbox`,
  `@turf/helpers`.
- dev: `obsidian` (types), `@typescript/native-preview`, `@types/node`,
  `bun-types`.

No `typescript` package, no `esbuild`. Bun handles TS transpile during
bundling; `tsgo` handles type checking.

**`tsconfig.json`:** standard Obsidian template config (`target: ES2020`,
`module: ESNext`, `moduleResolution: bundler`, `strict: true`, `noEmit: true`),
plus `"types": ["bun-types"]` so `Bun.build` types resolve in `build.ts`.

Sub-package turf imports (`@turf/bbox`, `@turf/helpers`) rather than the
umbrella `@turf/turf` to keep the bundle tight. Future v1.1+ work that
needs other turf utilities adds the corresponding sub-package.

**`manifest.json`:**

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

## Dev loop

- Plugin folder lives at `.obsidian/plugins/obsidian-geojson/`. `npm run
  dev` watches sources and writes `main.js` in place.
- Hot Reload community plugin (already installed) picks up `main.js`
  changes and reloads the plugin automatically.
- Manual smoke test: open `test-fixtures/cities.geojson` in the vault.
- Plugin folder is under `.obsidian/` so Obsidian does not index its
  contents as notes.

## Git

Plugin folder is its own git repository.

`bun.lock` is committed (Bun's binary lockfile, equivalent to
`package-lock.json`).

`.gitignore`:

```
node_modules/
main.js
*.log
.DS_Store
cache/        # reserved for future on-disk tile cache
```

## Risks / open questions

- **Bundle size.** MapLibre + protomaps-themes-base ≈ 700KB minified. Within
  norms for plugins that ship a map, but worth measuring once.
- **Tile cache evictions.** Electron's HTTP cache size is shared with the
  rest of Obsidian's network usage; offline behavior is best-effort. If
  this is unsatisfying in practice, v1.1 adds the `app.vault.adapter`-based
  on-disk cache (architecture supports this without restructuring — just
  swap the pmtiles `Source`).
- **Glyphs URL availability.** A second network dep beyond the PMTiles URL.
  If protomaps' assets host is down, labels disappear but the basemap
  geometry still renders. Acceptable.

## v1.1 candidates (out of scope, listed for sequencing)

- Persistent tile cache via `app.vault.adapter`.
- Dark theme tied to Obsidian's theme.
- simplestyle-spec support for per-feature `marker-color`, `stroke`, `fill`.
- Settings tab: PMTiles URL, theme, default zoom.
- Re-fit bounds on external edit only when new data is fully outside the
  current viewport.
- ```` ```geojson ```` fenced-block rendering in Markdown notes.
- Settings, registry submission, README.
