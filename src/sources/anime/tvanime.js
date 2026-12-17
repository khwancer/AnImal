// Adaptador para TVAnime (https://tvanime.tv) — 100% compatible con Service Worker sin DOM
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

const BASE_URL = 'https://tvanime.tv';

function normalizeAnimeSlug(idOrUrl) {
  let s = String(idOrUrl || '').trim();
  s = s.replace(/^https?:\/\/(?:www\.)?tvanime\.tv/i, '');
  s = s.replace(/^\/?anime\//i, '');
  s = s.split('/episodio/')[0];
  s = s.replace(/^\/+|\/+$/g, '').split(/[?#]/)[0];
  return s;
}

function parseEpisodeNumber(epSlug, fallbackText = '') {
  const m1 = String(epSlug || '').match(/(\d+(?:\.\d+)?)/);
  if (m1) return parseFloat(m1[1]);
  const m2 = String(fallbackText || '').match(/Episodio\s+(\d+(?:\.\d+)?)/i);
  if (m2) return parseFloat(m2[1]);
  return 0;
}

function extractEpisodeCardsFromHtml(html, slug) {
  const episodes = [];
  const seen = new Set();
  const re =
    /<a\b([^>]*href\s*=\s*["']https?:\/\/tvanime\.tv\/anime\/[^/"']+\/episodio\/([^"'?#]+)["'][^>]*)>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    const attrs = m[1];
    const epId = decodeHtmlEntities(m[2]).trim();
    const inner = m[3];
    if (!/episode-card/i.test(attrs) && !/episode-number|Episodio/i.test(inner)) continue;
    if (!epId || seen.has(epId)) continue;
    seen.add(epId);

    const numText = stripTags(inner);
    const number = parseEpisodeNumber(epId, numText);
    const thumbMatch = inner.match(/<img[^>]+src\s*=\s*["']([^"']+)["']/i);
    episodes.push({
      id: epId,
      sourceId: 'tvanime',
      mangaId: slug,
      number,
      title: Number.isFinite(number) && number > 0 ? `Episodio ${number}` : epId,
      lang: detectLangTag(numText),
      cover: thumbMatch ? decodeHtmlEntities(thumbMatch[1]) : '',
      url: `${BASE_URL}/anime/${encodeURIComponent(slug)}/episodio/${encodeURIComponent(epId)}`
    });
  }
  return episodes;
}

export const tvanimeSource = {
  id: 'tvanime',
  name: 'TVAnime',
  shortName: 'TVA',
  badgeColor: '#38bdf8',
  homeUrl: `${BASE_URL}/`,

  getSearchUrl(query) {
    const q = (query || '').trim();
    return q ? `${BASE_URL}/directorio?q=${encodeURIComponent(q)}` : `${BASE_URL}/directorio`;
  },

  async getRecentEpisodes() {
    const html = await fetchHtml(`${BASE_URL}/`);
    const list = [];
    const seen = new Set();
    const re =
      /<a\b([^>]*href\s*=\s*["']https?:\/\/tvanime\.tv\/anime\/([^/"']+)\/episodio\/([^"'?#]+)["'][^>]*)>([\s\S]*?)<\/a>/gi;
    let m;
    while ((m = re.exec(html)) !== null) {
      const attrs = m[1];
      if (!/home-episode-card/i.test(attrs)) continue;
      const animeId = decodeHtmlEntities(m[2]).trim();
      const episodeId = decodeHtmlEntities(m[3]).trim();
      const inner = m[4];
      const key = `${animeId}:${episodeId}`;
      if (seen.has(key)) continue;
      seen.add(key);

      const ariaLabel = extractAttr(attrs, 'aria-label');
      const titleMatch = inner.match(/<strong[^>]*class="[^"]*home-episode-anime[^"]*"[^>]*>([\s\S]*?)<\/strong>/i);
      const rawTitle = titleMatch
        ? stripTags(titleMatch[1])
        : ariaLabel.replace(/\s*-\s*Episodio\s+[\d.]+\s*$/i, '').trim();
      const imgMatch = inner.match(/<img[^>]+src\s*=\s*["']([^"']+)["']/i);
      const thumb = imgMatch ? decodeHtmlEntities(imgMatch[1]) : '';
      const numIdMatch = thumb.match(/\/screenshots\/(\d+)\//i);
      const animeCover = numIdMatch ? `https://cdn.animeav1.com/covers/${numIdMatch[1]}.jpg` : thumb;
      const epNum = parseEpisodeNumber(episodeId, stripTags(inner));

      list.push({
        sourceId: 'tvanime',
        animeId,
        episodeId,
        episodeNumber: epNum,
        title: rawTitle || animeId,
        cover: thumb || animeCover,
        animeCover,
        langTag: detectLangTag(`${rawTitle} ${inner}`),
        url: `${BASE_URL}/anime/${animeId}/episodio/${episodeId}`,
        animeUrl: `${BASE_URL}/anime/${animeId}`
      });
    }
    return list;
  },

  async search(query) {
    const url = this.getSearchUrl(query);
    const html = await fetchHtml(url);
    const results = [];
    const seen = new Set();
    const re =
      /<a\b([^>]*class\s*=\s*["'][^"']*anime-card-image[^"']*["'][^>]*)>([\s\S]*?)<\/a>/gi;
    let m;
    while ((m = re.exec(html)) !== null) {
      const attrs = m[1];
      const inner = m[2];
      const href = extractAttr(attrs, 'href');
      const slug = normalizeAnimeSlug(href);
      if (!slug || seen.has(slug)) continue;
      seen.add(slug);

      const imgTag = inner.match(/<img\b[^>]*>/i)?.[0] || '';
      const cover = extractAttr(imgTag, 'src');
      const title = extractAttr(imgTag, 'alt') || slug;
      const typeMatch = inner.match(/<span[^>]*class="[^"]*anime-card-type[^"]*"[^>]*>([\s\S]*?)<\/span>/i);
      const status = typeMatch ? stripTags(typeMatch[1]) : '';

      results.push({
        sourceId: 'tvanime',
        id: slug,
        title,
        altTitles: [title],
        cover,
        status,
        langTag: detectLangTag(title),
        url: `${BASE_URL}/anime/${slug}`
      });
    }
    return results;
  },

  async getAnimeDetail(id) {
    const slug = normalizeAnimeSlug(id);
    if (!slug) throw new Error('Identificador de anime inválido en TVAnime.');

    const detailUrl = `${BASE_URL}/anime/${encodeURIComponent(slug)}`;
    const html = await fetchHtml(detailUrl);

    const h1Match = html.match(/<h1[^>]*class="[^"]*anime-title[^"]*"[^>]*>([\s\S]*?)<\/h1>/i);
    const title = (h1Match ? stripTags(h1Match[1]) : extractMeta(html, 'og:title')) || slug;
    const jpMatch = html.match(/<div[^>]*class="[^"]*anime-title-japanese[^"]*"[^>]*>([\s\S]*?)<\/div>/i);
    const jpTitle = jpMatch ? stripTags(jpMatch[1]) : '';
    const description = extractMeta(html, 'og:description') || 'Sin sinopsis disponible.';

    const coverMatch =
      html.match(/<img[^>]+src\s*=\s*["'](https:\/\/cdn\.animeav1\.com\/covers\/[^"']+)["']/i) ||
      html.match(/<img[^>]+src\s*=\s*["'](https:\/\/cdn\.animeav1\.com\/backdrops\/[^"']+)["']/i);
    const cover = coverMatch ? decodeHtmlEntities(coverMatch[1]) : '';

    const statusMatch = html.match(/<div[^>]*class="[^"]*anime-status[^"]*"[^>]*>([\s\S]*?)<\/div>/i);
    const status = statusMatch ? stripTags(statusMatch[1]) : '';

    const tags = [];
    const tagRe = /<a[^>]+href\s*=\s*["']https?:\/\/tvanime\.tv\/genero\/[^"']+["'][^>]*>([\s\S]*?)<\/a>/gi;
    let tm;
    while ((tm = tagRe.exec(html)) !== null) {
      const t = stripTags(tm[1]);
      if (t && !tags.includes(t)) tags.push(t);
    }

    let allEpisodes = extractEpisodeCardsFromHtml(html, slug);

    // Cargar páginas adicionales si el anime tiene más de 50 episodios
    const selectMatch = html.match(/<select[^>]*data-episode-range[^>]*>([\s\S]*?)<\/select>/i);
    if (selectMatch) {
      const pageNums = [];
      const optRe = /<option[^>]+value\s*=\s*["'](\d+)["']/gi;
      let om;
      while ((om = optRe.exec(selectMatch[1])) !== null) {
        const p = Number(om[1]);
        if (Number.isFinite(p) && p > 1 && !pageNums.includes(p)) {
          pageNums.push(p);
        }
      }
      if (pageNums.length > 0) {
        const extraPages = await mapWithConcurrency(pageNums, 4, async (page) => {
          try {
            const pageHtml = await fetchHtml(
              `${BASE_URL}/anime/${encodeURIComponent(slug)}/episodes/${page}`,
              { headers: { 'X-Requested-With': 'XMLHttpRequest' } }
            );
            return extractEpisodeCardsFromHtml(pageHtml, slug);
          } catch {
            return [];
          }
        });
        for (const list of extraPages) {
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
      sourceId: 'tvanime',
      id: slug,
      title,
      altTitles: Array.from(new Set([title, jpTitle].filter(Boolean))),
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
    const slug = normalizeAnimeSlug(id);
    const detailUrl = `${BASE_URL}/anime/${encodeURIComponent(slug)}`;
    const html = await fetchHtml(detailUrl, { timeoutMs: 8500 });

    const h1Match = html.match(/<h1[^>]*class="[^"]*anime-title[^"]*"[^>]*>([\s\S]*?)<\/h1>/i);
    const title = (h1Match ? stripTags(h1Match[1]) : extractMeta(html, 'og:title')) || slug;
    const jpMatch = html.match(/<div[^>]*class="[^"]*anime-title-japanese[^"]*"[^>]*>([\s\S]*?)<\/div>/i);
    const jpTitle = jpMatch ? stripTags(jpMatch[1]) : '';
    const coverMatch = html.match(
      /<img[^>]+src\s*=\s*["'](https:\/\/cdn\.animeav1\.com\/covers\/[^"']+)["']/i
    );
    const cover = coverMatch ? decodeHtmlEntities(coverMatch[1]) : '';

    let episodes = extractEpisodeCardsFromHtml(html, slug);
    const selectMatch = html.match(/<select[^>]*data-episode-range[^>]*>([\s\S]*?)<\/select>/i);
    let maxPage = 1;
    if (selectMatch) {
      const optRe = /<option[^>]+value\s*=\s*["'](\d+)["']/gi;
      let om;
      while ((om = optRe.exec(selectMatch[1])) !== null) {
        const p = Number(om[1]);
        if (Number.isFinite(p) && p > maxPage) maxPage = p;
      }
      if (maxPage > 1) {
        try {
          const lastHtml = await fetchHtml(
            `${BASE_URL}/anime/${encodeURIComponent(slug)}/episodes/${maxPage}`,
            { timeoutMs: 8500, headers: { 'X-Requested-With': 'XMLHttpRequest' } }
          );
          const lastEps = extractEpisodeCardsFromHtml(lastHtml, slug);
          if (lastEps.length > 0) episodes = lastEps;
        } catch {
          // Mantiene los episodios de la primera página si falla la última
        }
      }
    }

    let maxNum = 0;
    for (const ep of episodes) {
      if (Number.isFinite(ep.number) && ep.number > maxNum) maxNum = ep.number;
    }

    return {
      sourceId: 'tvanime',
      id: slug,
      title,
      altTitles: Array.from(new Set([title, jpTitle].filter(Boolean))),
      cover,
      chaptersCount: maxNum > 0 ? maxNum : episodes.length,
      latestChapter: maxNum > 0 ? maxNum : episodes.length
    };
  },

  async getEpisodeServers(animeId, episodeId) {
    const slug = normalizeAnimeSlug(animeId);
    const epSlug = String(episodeId || '').replace(/^\/+|\/+$/g, '');
    const episodeUrl = `${BASE_URL}/anime/${encodeURIComponent(slug)}/episodio/${encodeURIComponent(epSlug)}`;
    const html = await fetchHtml(episodeUrl);

    const servers = [];
    const seenUrls = new Set();
    const btnRe = /<button\b([^>]*class\s*=\s*["'][^"']*watch-server[^"']*["'][^>]*)>/gi;
    let m;
    while ((m = btnRe.exec(html)) !== null) {
      const attrs = m[1];
      const url = extractAttr(attrs, 'data-server-url');
      if (!url || !/^https?:\/\//i.test(url) || seenUrls.has(url)) continue;
      seenUrls.add(url);

      const name = extractAttr(attrs, 'data-server-name') || 'Servidor';
      const rawLang = (extractAttr(attrs, 'data-server-language') || 'SUB').toUpperCase();
      const lang = rawLang === 'DUB' || rawLang.includes('LAT') ? 'LAT' : rawLang;
      const priority = Number(extractAttr(attrs, 'data-server-priority')) || 100;
      const provider = extractAttr(attrs, 'data-server-provider') || '';

      servers.push({
        name,
        url,
        kind: 'iframe',
        lang,
        priority,
        cleanServer:
          ['hls', 'vip', 'mega'].includes(provider.toLowerCase()) ||
          isCleanEmbedServer(url, name, 'iframe')
      });
    }

    servers.sort((a, b) => {
      const langOrd = (a.lang === 'SUB' ? 0 : 1) - (b.lang === 'SUB' ? 0 : 1);
      if (langOrd !== 0) return langOrd;
      return a.priority - b.priority;
    });

    return {
      episodeUrl,
      servers
    };
  }
};
