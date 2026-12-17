import { normalizeMedia } from '../domain.js';
import { SOURCES as MANGA_SOURCES, SOURCE_LIST as MANGA_SOURCE_LIST } from './manga/index.js';
import { SOURCES as ANIME_SOURCES, SOURCE_LIST as ANIME_SOURCE_LIST } from './anime/index.js';

const SOURCES_BY_MEDIA = Object.freeze({
  manga: MANGA_SOURCES,
  anime: ANIME_SOURCES
});

const SOURCE_LIST_BY_MEDIA = Object.freeze({
  manga: MANGA_SOURCE_LIST,
  anime: ANIME_SOURCE_LIST
});

export function getSourcesForMedia(media) {
  return SOURCES_BY_MEDIA[normalizeMedia(media)];
}

export function getSourceForMedia(media, sourceId) {
  if (!sourceId) return null;
  return SOURCES_BY_MEDIA[normalizeMedia(media)][sourceId] || null;
}

export function getAllSourcesForMedia(media) {
  return SOURCE_LIST_BY_MEDIA[normalizeMedia(media)];
}

export function findSourceMedia(sourceId) {
  if (!sourceId) return null;
  if (MANGA_SOURCES[sourceId]) return 'manga';
  if (ANIME_SOURCES[sourceId]) return 'anime';
  return null;
}

export function getSourceById(sourceId) {
  if (!sourceId) return null;
  if (MANGA_SOURCES[sourceId]) return { media: 'manga', source: MANGA_SOURCES[sourceId] };
  if (ANIME_SOURCES[sourceId]) return { media: 'anime', source: ANIME_SOURCES[sourceId] };
  return null;
}
