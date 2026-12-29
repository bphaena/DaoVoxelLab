/** Places: named points with a goods bin and an integrity score reported by the world. */
import type { PlaceId, VillageLayout } from './layout';
import type { PlaceState, SimConfig, Stock } from './types';
import { cloneStock, emptyStock } from './goods';

export function createPlaces(layout: VillageLayout, cfg: SimConfig): Record<string, PlaceState> {
  const places: Record<string, PlaceState> = {};
  for (let i = 0; i < layout.places.length; i++) {
    const id = layout.places[i].id;
    let bin: Stock = emptyStock();
    if (id === 'barn') bin = cloneStock(cfg.initialBarn);
    else if (id === 'inn') bin = cloneStock(cfg.initialInn);
    else if (id === 'bakery') bin = cloneStock(cfg.initialBakery);
    else if (id === 'forge') bin = cloneStock(cfg.initialForge);
    places[id] = { bin, integrity: 1000, operational: true };
  }
  return places;
}

export function placeName(layout: VillageLayout, id: PlaceId | string): string {
  for (let i = 0; i < layout.places.length; i++) if (layout.places[i].id === id) return layout.places[i].name;
  return String(id);
}

export function placePos(layout: VillageLayout, id: PlaceId): { x: number; z: number } {
  for (let i = 0; i < layout.places.length; i++) if (layout.places[i].id === id) return layout.places[i];
  return layout.places[0];
}
