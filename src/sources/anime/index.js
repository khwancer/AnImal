import { tvanimeSource } from './tvanime.js';
import { jkanimeSource } from './jkanime.js';
import { animeytSource } from './animeyt.js';

export const SOURCES = {
  tvanime: tvanimeSource,
  jkanime: jkanimeSource,
  animeyt: animeytSource
};

export const SOURCE_LIST = [tvanimeSource, jkanimeSource, animeytSource];

export function getSource(id) {
  return SOURCES[id] || null;
}
