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
