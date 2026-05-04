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
