import type { DrugFull } from '../types/pharmacology';

export function compareDrugsMarketAvailabilityFirst(
  a: Pick<DrugFull, 'isMarketAvailable'>,
  b: Pick<DrugFull, 'isMarketAvailable'>
): number {
  return Number(Boolean(b.isMarketAvailable)) - Number(Boolean(a.isMarketAvailable));
}

export function sortDrugsMarketAvailableFirst<T extends Pick<DrugFull, 'isMarketAvailable'>>(
  drugs: readonly T[]
): T[] {
  return [...drugs].sort(compareDrugsMarketAvailabilityFirst);
}
