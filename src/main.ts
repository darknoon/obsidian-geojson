import { Plugin } from 'obsidian';
import { GeoJSONMapView, VIEW_TYPE_GEOJSON } from './view';

export default class GeoJSONPlugin extends Plugin {
  async onload(): Promise<void> {
    this.registerView(VIEW_TYPE_GEOJSON, (leaf) => new GeoJSONMapView(leaf));
    this.registerExtensions(['geojson'], VIEW_TYPE_GEOJSON);
  }
}
