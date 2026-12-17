import { mangadexSource } from './mangadex.js';
import { manhwawebSource } from './manhwaweb.js';
import { capibaraSource } from './capibara.js';
import { nexusSource } from './nexus.js';

export const SOURCES = {
  mangadex: mangadexSource,
  manhwaweb: manhwawebSource,
  capibara: capibaraSource,
  nexus: nexusSource
};

export const SOURCE_LIST = [mangadexSource, manhwawebSource, capibaraSource, nexusSource];

export function getSource(id) {
  return SOURCES[id] || null;
}
