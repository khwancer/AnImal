export const MEDIA_IDS = Object.freeze(['manga', 'anime']);

export const MEDIA_CONFIG = Object.freeze({
  manga: Object.freeze({
    id: 'manga',
    label: 'Mangas',
    singular: 'Manga',
    legacyApp: 'AnimalReader',
    unitShort: 'Cap.',
    unitSingular: 'capítulo',
    unitPlural: 'capítulos',
    pendingLabel: 'Por leer',
    activeStatus: 'Leyendo',
    activeStatusKey: 'reading',
    doneVerb: 'Leído',
    unreadVerb: 'No leído',
    supportsHdCovers: true,
    sourceIds: Object.freeze(['mangadex', 'manhwaweb', 'capibara', 'nexus']),
    storageKeys: Object.freeze({
      library: 'manga_library',
      progress: 'manga_readChapters',
      history: 'manga_readingHistory',
      positions: 'manga_chapterPositions'
    })
  }),
  anime: Object.freeze({
    id: 'anime',
    label: 'Animes',
    singular: 'Anime',
    legacyApp: 'AnimalViewer',
    unitShort: 'Ep.',
    unitSingular: 'episodio',
    unitPlural: 'episodios',
    pendingLabel: 'Por ver',
    activeStatus: 'Viendo',
    activeStatusKey: 'watching',
    doneVerb: 'Visto',
    unreadVerb: 'No visto',
    supportsHdCovers: false,
    sourceIds: Object.freeze(['tvanime', 'jkanime', 'animeyt']),
    storageKeys: Object.freeze({
      library: 'anime_library',
      progress: 'anime_watchedEpisodes',
      history: 'anime_watchHistory',
      preferredServers: 'anime_preferredServers',
      detailCache: 'anime_detailCache'
    })
  })
});

export function isValidMedia(media) {
  return media === 'manga' || media === 'anime';
}

export function normalizeMedia(media, fallback = 'manga') {
  if (isValidMedia(media)) return media;
  return isValidMedia(fallback) ? fallback : 'manga';
}

export function getMediaConfig(media) {
  return MEDIA_CONFIG[normalizeMedia(media)];
}
