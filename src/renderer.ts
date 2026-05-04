import maplibregl, { Map as MlMap, StyleSpecification } from 'maplibre-gl';
import { Protocol } from 'pmtiles';
import { layers, namedTheme } from 'protomaps-themes-base';
import maplibreCss from 'maplibre-gl/dist/maplibre-gl.css';
import { feature, featureCollection } from '@turf/helpers';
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
