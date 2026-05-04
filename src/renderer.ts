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
