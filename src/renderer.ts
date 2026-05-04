import maplibregl, { Map as MlMap, MapMouseEvent, Popup, StyleSpecification } from 'maplibre-gl';
import type { LayerSpecification, GeoJSONSource } from 'maplibre-gl';
import { EtagMismatch, PMTiles, Protocol } from 'pmtiles';
import type { RangeResponse, Source } from 'pmtiles';
import { layers, namedTheme } from 'protomaps-themes-base';
import maplibreCss from 'maplibre-gl/dist/maplibre-gl.css';
import { requestUrl } from 'obsidian';
import { feature, featureCollection } from '@turf/helpers';
import { bbox } from '@turf/bbox';
import type {
  Feature,
  FeatureCollection,
  Geometry,
  GeoJsonProperties,
} from 'geojson';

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

/**
 * pmtiles Source backed by Obsidian's requestUrl API. Routes range requests
 * through Electron's main process, which bypasses renderer-level CORS — the
 * Protomaps demo bucket (and many cloud-storage hosts) does not return
 * Access-Control-Allow-Origin, so renderer-level fetch is blocked.
 */
class RequestUrlSource implements Source {
  constructor(private readonly url: string) {}

  getKey(): string {
    return this.url;
  }

  async getBytes(offset: number, length: number, _signal?: AbortSignal, etag?: string): Promise<RangeResponse> {
    const headers: Record<string, string> = {
      Range: `bytes=${offset}-${offset + length - 1}`,
    };
    if (etag) headers['If-Match'] = etag;
    const resp = await requestUrl({ url: this.url, headers, throw: false });
    if (resp.status === 412 || resp.status === 416) throw new EtagMismatch();
    if (resp.status >= 400) throw new Error(`pmtiles HTTP ${resp.status} for ${this.url}`);
    const respHeaders = resp.headers as Record<string, string>;
    return {
      data: resp.arrayBuffer,
      etag: respHeaders.etag ?? respHeaders.ETag,
      cacheControl: respHeaders['cache-control'] ?? respHeaders['Cache-Control'],
      expires: respHeaders.expires ?? respHeaders.Expires,
    };
  }
}

let pmtilesProtocolRegistered = false;
function ensurePmtilesProtocol(): void {
  if (pmtilesProtocolRegistered) return;
  const protocol = new Protocol();
  protocol.add(new PMTiles(new RequestUrlSource(PMTILES_URL)));
  maplibregl.addProtocol('pmtiles', protocol.tile);
  pmtilesProtocolRegistered = true;
}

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

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderPropertiesHTML(properties: GeoJsonProperties): string {
  if (!properties || Object.keys(properties).length === 0) {
    return '<em>(no properties)</em>';
  }
  const rows = Object.entries(properties)
    .map(([k, v]) => {
      const value = typeof v === 'object' && v !== null ? JSON.stringify(v) : String(v);
      return `<dt>${escapeHtml(k)}</dt><dd>${escapeHtml(value)}</dd>`;
    })
    .join('');
  return `<dl class="geojson-popup-dl">${rows}</dl>`;
}

export class MapRenderer {
  private container: HTMLElement;
  private map: MlMap | null = null;
  private banner: HTMLDivElement | null = null;
  private currentData: FeatureCollection<Geometry, GeoJsonProperties> | null = null;
  private popup: Popup | null = null;
  private popupFeatureId: string | number | null = null;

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
        this.attachPopupHandler();
      });
      return;
    }

    const src = this.map!.getSource('geojson-data') as GeoJSONSource | undefined;
    src?.setData(data);
    this.refreshPopupAfterDataChange(data);
    // Intentionally no fitBounds on subsequent loads.
  }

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

  private closePopup(): void {
    if (this.popup) {
      this.popup.remove();
    }
    this.popupFeatureId = null;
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
