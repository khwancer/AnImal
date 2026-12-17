// Lightweight tracker for external manga (CapibaraTraductor, Nexus Scan)
// and anime (TVAnime, JKAnime, AnimeYT) URLs to update progress in AnImal.

(function () {
  let lastReportedUrl = '';

  const JKANIME_RESERVED = new Set([
    'buscar',
    'directorio',
    'genero',
    'letra',
    'usuario',
    'dash',
    'jkplayer',
    'ajax',
    'guardado',
    'historial',
    'notificaciones',
    'salir',
    'login',
    'registro',
    'horario',
    'emision'
  ]);

  function parseNexusChapterNumber(capSlug) {
    const clean = String(capSlug || '').trim();
    const direct = clean.match(/^(?:cap(?:itulo)?|chapter|ep)[-_]+(\d+(?:[.-]\d+)?)/i);
    if (direct) return direct[1].replace('-', '.');
    const bare = clean.match(/^(\d+(?:[.-]\d+)?)$/);
    if (bare) return bare[1].replace('-', '.');
    const anyNum = clean.match(/(\d+(?:\.\d+)?)/);
    return anyNum ? anyNum[1] : null;
  }

  function parseEpisodeNumber(raw) {
    const m = String(raw || '').match(/(\d+(?:\.\d+)?)/);
    return m ? m[1] : null;
  }

  function parseCurrentLocation(href) {
    let url;
    try {
      url = new URL(href);
    } catch {
      return null;
    }

    const host = url.hostname.replace(/^www\./, '');
    const parts = url.pathname.split('/').filter(Boolean);

    // Manga: CapibaraTraductor
    if (host === 'capibaratraductor.com') {
      if (parts.length >= 5 && parts[1] === 'manga' && parts[3] === 'chapters') {
        return {
          type: 'EXTERNAL_CHAPTER_VISITED',
          sourceId: 'capibara',
          mangaId: `/${parts[0]}/manga/${parts[2]}`,
          chapterId: parts[4],
          chapterNumber: parts[4]
        };
      }
      if (parts.length >= 4 && parts[0] === 'joint' && parts[2] === 'chapters') {
        return {
          type: 'EXTERNAL_CHAPTER_VISITED',
          sourceId: 'capibara',
          mangaId: `/joint/${parts[1]}`,
          chapterId: parts[3],
          chapterNumber: parts[3]
        };
      }
    }

    // Manga: Nexus Scan
    if (host === 'nexusscanlation.com') {
      if (parts.length >= 4 && parts[0] === 'series' && parts[2] === 'chapter') {
        const chNum = parseNexusChapterNumber(parts[3]);
        if (chNum !== null) {
          return {
            type: 'EXTERNAL_CHAPTER_VISITED',
            sourceId: 'nexus',
            mangaId: parts[1],
            chapterId: parts[3],
            chapterNumber: chNum
          };
        }
      }
    }

    // Anime: TVAnime
    if (host === 'tvanime.tv') {
      if (parts.length >= 4 && parts[0] === 'anime' && parts[2] === 'episodio') {
        const epNum = parseEpisodeNumber(parts[3]);
        if (epNum !== null) {
          return {
            type: 'EXTERNAL_EPISODE_VISITED',
            sourceId: 'tvanime',
            animeId: parts[1],
            episodeId: parts[3],
            episodeNumber: epNum
          };
        }
      }
    }

    // Anime: JKAnime
    if (host === 'jkanime.net') {
      if (parts.length === 2 && !JKANIME_RESERVED.has(parts[0].toLowerCase())) {
        if (/^\d+(?:\.\d+)?$/.test(parts[1])) {
          return {
            type: 'EXTERNAL_EPISODE_VISITED',
            sourceId: 'jkanime',
            animeId: parts[0],
            episodeId: parts[1],
            episodeNumber: parts[1]
          };
        }
      }
    }

    // Anime: AnimeYT
    if (host === 'animeyt.cc') {
      if (parts.length >= 3 && /^\d+$/.test(parts[0]) && parts[1] === 'anime') {
        const epSlug = parts[2];
        const capMatch = epSlug.match(/-capitulo-(\d+(?:\.\d+)?)/i);
        const epNum = capMatch ? capMatch[1] : parseEpisodeNumber(epSlug);
        if (epNum !== null) {
          let seriesPath = '';
          const link = document.querySelector(
            'a[href*="animeyt.cc/tv/"], a[href*="animeyt.cc/pelicula/"], a[href*="animeyt.cc/ova/"], a[href*="animeyt.cc/especial/"]'
          );
          if (link?.href) {
            try {
              const p = new URL(link.href).pathname.replace(/^\/+|\/+$/g, '');
              if (/^(?:tv|pelicula|ova|especial)\//i.test(p)) {
                seriesPath = p;
              }
            } catch {
              // ignore invalid href
            }
          }
          const baseSlug = epSlug.replace(/-capitulo-\d+(?:-\d+)?(?:-\d{4})?$/i, '');
          const fallbackAnimeId = `tv/${baseSlug}`;
          return {
            type: 'EXTERNAL_EPISODE_VISITED',
            sourceId: 'animeyt',
            animeId: seriesPath || fallbackAnimeId,
            fallbackAnimeId,
            episodeId: `${parts[0]}/anime/${epSlug}`,
            episodeNumber: epNum
          };
        }
      }
    }

    return null;
  }

  function reportCurrentLocation() {
    const href = location.href;
    if (href === lastReportedUrl) return;
    const parsed = parseCurrentLocation(href);
    if (!parsed) return;

    lastReportedUrl = href;

    try {
      if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
        if (parsed.type === 'EXTERNAL_CHAPTER_VISITED') {
          chrome.runtime
            .sendMessage({
              type: 'EXTERNAL_CHAPTER_VISITED',
              sourceId: parsed.sourceId,
              mangaId: parsed.mangaId,
              chapterId: parsed.chapterId || parsed.chapterNumber,
              chapterNumber: parsed.chapterNumber,
              chapterUrl: href
            })
            .catch(() => {});
        } else {
          const titleHint = document.title
            .replace(/\s*[-–|·]\s*(TVAnime|JkAnime|AnimeYT|Ver Anime).*$/i, '')
            .replace(/\s*(Episodio|Cap[ií]tulo)\s+\d+.*$/i, '')
            .trim();
          chrome.runtime
            .sendMessage({
              type: 'EXTERNAL_EPISODE_VISITED',
              sourceId: parsed.sourceId,
              animeId: parsed.animeId,
              fallbackAnimeId: parsed.fallbackAnimeId || '',
              animeTitle: titleHint,
              episodeId: parsed.episodeId || parsed.episodeNumber,
              episodeNumber: parsed.episodeNumber,
              episodeUrl: href
            })
            .catch(() => {});
        }
      }
    } catch {
      // Ignore if extension context reloaded
    }
  }

  window.addEventListener('popstate', reportCurrentLocation);
  window.addEventListener('hashchange', reportCurrentLocation);
  setInterval(reportCurrentLocation, 1500);
  reportCurrentLocation();
})();
