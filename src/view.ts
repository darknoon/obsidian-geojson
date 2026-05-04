import { TextFileView, WorkspaceLeaf } from 'obsidian';

export const VIEW_TYPE_GEOJSON = 'geojson-map';

export class GeoJSONMapView extends TextFileView {
  private rawText = '';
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
    return this.rawText;
  }

  setViewData(data: string, _clear: boolean): void {
    this.rawText = data;
    if (!this.pre) {
      this.pre = this.contentEl.createEl('pre');
    }
    this.pre.setText(data);
  }

  clear(): void {
    this.rawText = '';
    if (this.pre) this.pre.setText('');
  }

  async onClose(): Promise<void> {
    this.contentEl.empty();
    this.pre = null;
  }
}
