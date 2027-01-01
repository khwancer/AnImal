// Registro dinámico de fuentes activas en AnImal.
// Inicia en blanco ({} / []) hasta que el usuario active fuentes desde el catálogo o importe un .json.
import { normalizeMedia } from '../domain.js';
import { createSourceFromManifest } from './engine.js';
import { getInstalledSourcesMap, syncDynamicDnrRules, syncDynamicTrackerScripts } from './catalog.js';

let SOURCES_BY_MEDIA = {
  manga: {},
  anime: {}
};

let SOURCE_LIST_BY_MEDIA = {
  manga: [],
  anime: []
};

let TRACKER_HOSTS_BY_MEDIA = {
  manga: {},
  anime: {}
};

let registryInitialized = false;

export function syncRegistryFromInstalledSources(installedMap = {}) {
  const nextByMedia = { manga: {}, anime: {} };
  const nextLists = { manga: [], anime: [] };
  const nextTrackers = { manga: {}, anime: {} };

  for (const item of Object.values(installedMap || {})) {
    if (!item || item.enabled === false || !item.manifest) continue;
    try {
      const src = createSourceFromManifest(item.manifest);
      const m = normalizeMedia(src.media);
      nextByMedia[m][src.id] = src;
      nextLists[m].push(src);
      if (Array.isArray(src.trackerHosts) && src.trackerHosts[0]) {
        nextTrackers[m][src.id] = src.trackerHosts[0].replace(/^www\./i, '').toLowerCase();
      }
    } catch {
      // Omite manifiestos corruptos sin romper el resto del registro
    }
  }

  for (const m of ['manga', 'anime']) {
    nextLists[m].sort((a, b) => (b.priority || 0) - (a.priority || 0));
  }

  SOURCES_BY_MEDIA = nextByMedia;
  SOURCE_LIST_BY_MEDIA = nextLists;
  TRACKER_HOSTS_BY_MEDIA = nextTrackers;
  registryInitialized = true;
}

export async function initSourceRegistry({ syncRules = false } = {}) {
  const map = await getInstalledSourcesMap();
  syncRegistryFromInstalledSources(map);
  if (syncRules) {
    try {
      await syncDynamicDnrRules(map);
      await syncDynamicTrackerScripts(map);
    } catch {
      // Ignore DNR/scripting sync errors outside extension context
    }
  }
  return map;
}

export function isRegistryInitialized() {
  return registryInitialized;
}

export function getTrackerHostForSource(media, sourceId) {
  if (!sourceId) return null;
  return TRACKER_HOSTS_BY_MEDIA[normalizeMedia(media)][sourceId] || null;
}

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
  if (SOURCES_BY_MEDIA.manga[sourceId]) return 'manga';
  if (SOURCES_BY_MEDIA.anime[sourceId]) return 'anime';
  return null;
}

export function getSourceById(sourceId) {
  if (!sourceId) return null;
  if (SOURCES_BY_MEDIA.manga[sourceId]) return { media: 'manga', source: SOURCES_BY_MEDIA.manga[sourceId] };
  if (SOURCES_BY_MEDIA.anime[sourceId]) return { media: 'anime', source: SOURCES_BY_MEDIA.anime[sourceId] };
  return null;
}
