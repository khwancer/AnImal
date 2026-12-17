// Adaptador para AnimeYT (https://animeyt.cc) y su contenedor Mytsumi — 100% compatible con Service Worker sin DOM
import {
  fetchHtml,
  decodeHtmlEntities,
  stripTags,
  extractAttr,
  extractMeta,
  detectLangTag,
  isCleanEmbedServer,
  mapWithConcurrency
} from './utils.js';

const BASE_URL = 'https://animeyt.cc';

function normalizeAnimePath(idOrUrl) {
  let s = String(idOrUrl || '').trim();
  s = s.replace(/^https?:\/\/(?:www\.)?animeyt\.cc/i, '');
  s = s.replace(/^\/+|\/+$/g, '').split(/[?#]/)[0];
  if (!s) return '';
  if (!/^(?:tv|pelicula|ova|especial)\//i.test(s)) {
    s = `tv/${s}`;
  }
  return s;
}

function normalizeEpisodePath(epIdOrUrl) {
  let s = String(epIdOrUrl || '').trim();
  s = s.replace(/^https?:\/\/(?:www\.)?animeyt\.cc/i, '');
  s = s.replace(/^\/+|\/+$/g, '').split(/[?#]/)[0];
  return s;
}

function parseEpisodeNumberFromCard(cardHtml, epPath) {
  const codeMatch = cardHtml.match(
    /<span[^>]*class\s*=\s*["'][^"']*aniyt-card-code[^"']*["'][^>]*>\s*EP\s*(\d+(?:\.\d+)?)\s*<\/span>/i
  );
  if (codeMatch) return parseFloat(codeMatch[1]);
  const chipMatch = cardHtml.match(/EP\s+(\d+(?:\.\d+)?)/i);
  if (chipMatch) return parseFloat(chipMatch[1]);
  const slugMatch = String(epPath || '').match(/-capitulo-(\d+(?:\.\d+)?)/i);
  if (slugMatch) return parseFloat(slugMatch[1]);
  return 0;
}

function extractEpisodesFromDetailHtml(html, animePath) {
  const episodes = [];
  const seen = new Set();
  const re =
    /<article[^>]*class\s*=\s*["'][^"']*aniyt-episode-card[^"']*["'][^>]*>([\s\S]*?)<\/article>/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    const block = m[1];
    const hrefMatch = block.match(/href\s*=\s*["']https?:\/\/animeyt\.cc\/(\d+\/anime\/[^/?#"']+)\/?["']/i);
    if (!hrefMatch) continue;
    const epId = decodeHtmlEntities(hrefMatch[1]).replace(/^\/+|\/+$/g, '');
    if (!epId || seen.has(epId)) continue;
    seen.add(epId);

    const num = parseEpisodeNumberFromCard(block, epId);
    const titleMatch = block.match(/<h3[^>]*class\s*=\s*["'][^"']*aniyt-episode-card-title[^"']*["'][^>]*>[\s\S]*?<a[^>]*>([\s\S]*?)<\/a>/i);
    const epSubTitle = titleMatch ? stripTags(titleMatch[1]) : '';
    const displayTitle =
      num > 0
        ? epSubTitle && !/^episodio\s+\d+/i.test(epSubTitle)
          ? `Episodio ${num} — ${epSubTitle}`
          : `Episodio ${num}`
        : epSubTitle || epId;

    episodes.push({
      id: epId,
      sourceId: 'animeyt',
      mangaId: animePath,
      number: num,
      title: displayTitle,
      lang: detectLangTag(`${epSubTitle} ${block}`),
      url: `${BASE_URL}/${epId}/`
    });
  }
  return episodes;
}

async function fetchDetailHtmlWithFallback(animePath) {
  const clean = normalizeAnimePath(animePath);
  try {
    const html = await fetchHtml(`${BASE_URL}/${clean}/`);
    return { html, resolvedPath: clean };
  } catch (err) {
    if (err.status === 404 && clean.startsWith('tv/')) {
      const slug = clean.slice(3);
      for (const prefix of ['pelicula', 'ova', 'especial']) {
        const candidate = `${prefix}/${slug}`;
        try {
          const html = await fetchHtml(`${BASE_URL}/${candidate}/`);
          return { html, resolvedPath: candidate };
        } catch {
          // sigue probando el siguiente prefijo
        }
      }
    }
    throw err;
  }
}

export const animeytSource = {
  id: 'animeyt',
  name: 'AnimeYT',
  shortName: 'AYT',
  badgeColor: '#ec4899',
  homeUrl: `${BASE_URL}/`,

  getSearchUrl(query) {
    const q = (query || '').trim();
    return q ? `${BASE_URL}/?s=${encodeURIComponent(q)}` : `${BASE_URL}/tv/`;
  },

  async getRecentEpisodes() {
    let html = '';
    try {
      const jsonText = await fetchHtml(`${BASE_URL}/wp-json/aniyt/v1/home/episodes`, {
        headers: { Accept: 'application/json' }
      });
      const parsed = JSON.parse(jsonText);
      html = parsed?.html || '';
    } catch {
      html = await fetchHtml(`${BASE_URL}/`);
    }

    const list = [];
    const seen = new Set();
    const re =
      /<article[^>]*class\s*=\s*["'][^"']*aniyt-episode-card[^"']*["'][^>]*>([\s\S]*?)<\/article>/gi;
    let m;
    while ((m = re.exec(html)) !== null) {
      const block = m[1];
      const hrefMatch = block.match(
        /href\s*=\s*["']https?:\/\/animeyt\.cc\/(\d+\/anime\/([^/?#"']+))\/?["']/i
      );
      if (!hrefMatch) continue;
      const episodeId = decodeHtmlEntities(hrefMatch[1]).replace(/^\/+|\/+$/g, '');
      const epSlug = decodeHtmlEntities(hrefMatch[2]);
      if (!episodeId || seen.has(episodeId)) continue;
      seen.add(episodeId);

      const epNum = parseEpisodeNumberFromCard(block, episodeId);
      const titleMatch = block.match(
        /<h3[^>]*class\s*=\s*["'][^"']*aniyt-episode-card-title[^"']*["'][^>]*>\s*<a[^>]*>([\s\S]*?)<\/a>/i
      );
      const title = (titleMatch ? stripTags(titleMatch[1]) : epSlug) || epSlug;
      const imgMatch = block.match(/<img[^>]+src\s*=\s*["']([^"']+)["']/i);
      const cover = imgMatch ? decodeHtmlEntities(imgMatch[1]) : '';
      const baseSlug = epSlug.replace(/-capitulo-\d+(?:-\d+)?(?:-\d{4})?$/i, '');
      const animeIdHint = `tv/${baseSlug}`;

      list.push({
        sourceId: 'animeyt',
        animeId: animeIdHint,
        episodeId,
        episodeNumber: epNum,
        title,
        cover,
        animeCover: cover,
        langTag: detectLangTag(`${title} ${block}`),
        url: `${BASE_URL}/${episodeId}/`,
        animeUrl: `${BASE_URL}/${animeIdHint}/`
      });
    }
    return list;
  },

  async search(query) {
    const html = await fetchHtml(this.getSearchUrl(query));
    const results = [];
    const seen = new Set();
    const re =
      /<article[^>]*class\s*=\s*["'][^"']*aniyt-anime-card[^"']*["'][^>]*>([\s\S]*?)<\/article>/gi;
    let m;
    while ((m = re.exec(html)) !== null) {
      const block = m[1];
      const hrefMatch = block.match(
        /href\s*=\s*["']https?:\/\/animeyt\.cc\/((?:tv|pelicula|ova|especial)\/[^/?#"']+)\/?["']/i
      );
      if (!hrefMatch) continue;
      const id = decodeHtmlEntities(hrefMatch[1]).replace(/^\/+|\/+$/g, '');
      if (!id || seen.has(id)) continue;
      seen.add(id);

      const imgMatch = block.match(/<img[^>]+src\s*=\s*["']([^"']+)["']/i);
      const cover = imgMatch ? decodeHtmlEntities(imgMatch[1]) : '';
      const titleMatch = block.match(/<h3[^>]*>\s*<a[^>]*>([\s\S]*?)<\/a>\s*<\/h3>/i);
      const title = (titleMatch ? stripTags(titleMatch[1]) : id) || id;
      const statusMatch = block.match(/<p[^>]*>([\s\S]*?)<\/p>/i);
      const status = statusMatch ? stripTags(statusMatch[1]) : '';

      results.push({
        sourceId: 'animeyt',
        id,
        title,
        altTitles: [title],
        cover,
        status,
        langTag: detectLangTag(`${title} ${status}`),
        url: `${BASE_URL}/${id}/`
      });
    }
    return results;
  },

  async getAnimeDetail(id) {
    const { html, resolvedPath } = await fetchDetailHtmlWithFallback(id);
    const detailUrl = `${BASE_URL}/${resolvedPath}/`;

    const title = extractMeta(html, 'og:title') || resolvedPath;
    const description = extractMeta(html, 'og:description') || 'Sin sinopsis disponible.';
    const cover = extractMeta(html, 'og:image');

    let status = '';
    if (/En emisión/i.test(html)) status = 'En emisión';
    else if (/Finalizado/i.test(html)) status = 'Finalizado';

    const tags = [];
    const tagRe = /<a[^>]+href\s*=\s*["']https?:\/\/animeyt\.cc\/genero\/[^"']+["'][^>]*>([\s\S]*?)<\/a>/gi;
    let tm;
    while ((tm = tagRe.exec(html)) !== null) {
      const t = stripTags(tm[1]);
      if (t && !tags.includes(t)) tags.push(t);
    }

    const allEpisodes = extractEpisodesFromDetailHtml(html, resolvedPath);

    // Cargar bloques adicionales de episodios si existen (ep_bloque=1, 2, ...)
    const selectMatch = html.match(/<select[^>]*name\s*=\s*["']ep_bloque["'][^>]*>([\s\S]*?)<\/select>/i);
    if (selectMatch) {
      const blocks = [];
      const optRe = /<option[^>]+value\s*=\s*["'](\d+)["']/gi;
      let om;
      while ((om = optRe.exec(selectMatch[1])) !== null) {
        const b = Number(om[1]);
        if (Number.isFinite(b) && b > 0 && !blocks.includes(b)) {
          blocks.push(b);
        }
      }
      if (blocks.length > 0) {
        const extra = await mapWithConcurrency(blocks, 4, async (blk) => {
          try {
            const blkHtml = await fetchHtml(`${detailUrl}?ep_bloque=${blk}`);
            return extractEpisodesFromDetailHtml(blkHtml, resolvedPath);
          } catch {
            return [];
          }
        });
        for (const list of extra) {
          allEpisodes.push(...list);
        }
      }
    }

    const dedup = new Map();
    for (const ep of allEpisodes) {
      if (!dedup.has(ep.id)) dedup.set(ep.id, ep);
    }
    const chapters = Array.from(dedup.values()).sort((a, b) => b.number - a.number);
    const latestChapter = chapters.length > 0 ? chapters[0].number : 0;

    return {
      sourceId: 'animeyt',
      id: resolvedPath,
      title,
      altTitles: [title],
      description,
      cover,
      status,
      langTag: detectLangTag(title),
      tags,
      url: detailUrl,
      chaptersCount: chapters.length,
      latestChapter,
      chapters
    };
  },

  async checkLatest(id) {
    const clean = normalizeAnimePath(id);
    const detailUrl = `${BASE_URL}/${clean}/`;
    const html = await fetchHtml(detailUrl, { timeoutMs: 8500 });

    const title = extractMeta(html, 'og:title') || clean;
    const cover = extractMeta(html, 'og:image');
    const episodes = extractEpisodesFromDetailHtml(html, clean);
    let maxNum = 0;
    for (const ep of episodes) {
      if (Number.isFinite(ep.number) && ep.number > maxNum) maxNum = ep.number;
    }

    return {
      sourceId: 'animeyt',
      id: clean,
      title,
      altTitles: [title],
      cover,
      chaptersCount: maxNum > 0 ? maxNum : episodes.length,
      latestChapter: maxNum > 0 ? maxNum : episodes.length
    };
  },

  async getEpisodeServers(_animeId, episodeId) {
    const epClean = normalizeEpisodePath(episodeId);
    const episodeUrl = `${BASE_URL}/${epClean}/`;
    const html = await fetchHtml(episodeUrl);

    const seriesLinkMatch = html.match(
      /href\s*=\s*["']https?:\/\/animeyt\.cc\/((?:tv|pelicula|ova|especial)\/[^/?#"']+)\/?(?:#episodios)?["']/i
    );
    const seriesAnimeId = seriesLinkMatch ? decodeHtmlEntities(seriesLinkMatch[1]) : '';

    // Extraer URLs de contenedores Mytsumi embebidos en el episodio
    const containerUrls = [];
    const seenContainers = new Set();
    const mytRe = /https?:\/\/mytsumi\.com\/container\.php\?[^"'\s<>]+/gi;
    let mm;
    while ((mm = mytRe.exec(html)) !== null) {
      const cleanUrl = decodeHtmlEntities(mm[0]).replace(/#.*$/, '');
      if (!seenContainers.has(cleanUrl)) {
        seenContainers.add(cleanUrl);
        containerUrls.push(cleanUrl);
      }
    }

    const servers = [];
    const seenServerUrls = new Set();

    for (const cUrl of containerUrls) {
      let openUrl = cUrl;
      try {
        const u = new URL(cUrl);
        u.searchParams.set('open', '1');
        openUrl = u.href;
      } catch {
        openUrl = cUrl.includes('open=1') ? cUrl : `${cUrl}&open=1`;
      }

      try {
        const cHtml = await fetchHtml(openUrl, {
          headers: { Referer: `${BASE_URL}/` }
        });
        const langMatch = cHtml.match(/data-language\s*=\s*["']([^"']+)["']/i);
        const containerLang = langMatch
          ? detectLangTag(langMatch[1]) === 'LAT'
            ? 'LAT'
            : langMatch[1].toUpperCase()
          : 'SUB';

        const tabRe = /<button\b([^>]*class\s*=\s*["'][^"']*mytsumi-tab[^"']*["'][^>]*)>/gi;
        let tm;
        while ((tm = tabRe.exec(cHtml)) !== null) {
          const attrs = tm[1];
          const url = extractAttr(attrs, 'data-player-url');
          if (!url || !/^https?:\/\//i.test(url) || seenServerUrls.has(url)) continue;
          seenServerUrls.add(url);

          const kind = (extractAttr(attrs, 'data-player-kind') || 'iframe').toLowerCase() === 'video'
            ? 'video'
            : 'iframe';
          const name = extractAttr(attrs, 'data-player-label') || 'Servidor';

          servers.push({
            name,
            url,
            kind,
            lang: containerLang,
            cleanServer: isCleanEmbedServer(url, name, kind)
          });
        }

        // Contenedor original como respaldo adicional
        if (!seenServerUrls.has(cUrl)) {
          seenServerUrls.add(cUrl);
          servers.push({
            name: 'Mytsumi (Contenedor)',
            url: cUrl,
            kind: 'iframe',
            lang: containerLang,
            cleanServer: true,
            isFallbackContainer: true
          });
        }
      } catch {
        if (!seenServerUrls.has(cUrl)) {
          seenServerUrls.add(cUrl);
          servers.push({
            name: 'Mytsumi',
            url: cUrl,
            kind: 'iframe',
            lang: 'SUB',
            cleanServer: true
          });
        }
      }
    }

    servers.sort((a, b) => {
      if (a.isFallbackContainer !== b.isFallbackContainer) {
        return a.isFallbackContainer ? 1 : -1;
      }
      if ((a.kind === 'video') !== (b.kind === 'video')) {
        return a.kind === 'video' ? -1 : 1;
      }
      return (b.cleanServer ? 1 : 0) - (a.cleanServer ? 1 : 0);
    });

    return {
      episodeUrl,
      seriesAnimeId,
      servers
    };
  }
};
