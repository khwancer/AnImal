// Adaptador para JKAnime (https://jkanime.net) — 100% compatible con Service Worker sin DOM
import {
  fetchHtml,
  decodeHtmlEntities,
  stripTags,
  extractAttr,
  extractMeta,
  decodeBase64Utf8,
  detectLangTag,
  isCleanEmbedServer
} from './utils.js';

const BASE_URL = 'https://jkanime.net';

const RESERVED_SLUGS = new Set([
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

function normalizeAnimeSlug(idOrUrl) {
  let s = String(idOrUrl || '').trim();
  s = s.replace(/^https?:\/\/(?:www\.)?jkanime\.net/i, '');
  s = s.replace(/^\/+|\/+$/g, '').split(/[?#]/)[0];
  s = s.split('/')[0];
  return s;
}

function parseSearchItems(html) {
  const results = [];
  const seen = new Set();
  const blocks = html.split(/<div[^>]+class\s*=\s*["'][^"']*anime__item["'][^>]*>/i).slice(1);

  for (const block of blocks) {
    const chunk = block.slice(0, 2200);
    const linkMatch = chunk.match(
      /<h5>\s*<a[^>]+href\s*=\s*["']https?:\/\/jkanime\.net\/([^/"'#]+)\/?["'][^>]*>([\s\S]*?)<\/a>\s*<\/h5>/i
    );
    if (!linkMatch) continue;
    const slug = normalizeAnimeSlug(linkMatch[1]);
    if (!slug || RESERVED_SLUGS.has(slug) || seen.has(slug)) continue;
    seen.add(slug);

    const title = stripTags(linkMatch[2]) || slug;
    const bgMatch =
      chunk.match(/data-setbg\s*=\s*["']([^"']+)["']/i) ||
      chunk.match(/<img[^>]+src\s*=\s*["']([^"']+)["']/i);
    const cover = bgMatch ? decodeHtmlEntities(bgMatch[1]) : '';
    const statusMatch = chunk.match(/<ul[^>]*>\s*<li>([\s\S]*?)<\/li>/i);
    const status = statusMatch ? stripTags(statusMatch[1]) : '';

    results.push({
      sourceId: 'jkanime',
      id: slug,
      title,
      altTitles: [title],
      cover,
      status,
      langTag: detectLangTag(title),
      url: `${BASE_URL}/${slug}/`
    });
  }
  return results;
}

function parseDetailMaxEpisode(html, slug) {
  const safeSlug = String(slug || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  // 1. Prioridad máxima: enlace directo al último episodio emitido (#uep)
  // En animes en emisión, "Episodios: N" muestra el total planificado de la temporada (ej. 12 o 26),
  // mientras que #uep siempre refleja el último episodio realmente publicado.
  const uepMatch =
    html.match(
      new RegExp(`href=["']https?://jkanime\\.net/${safeSlug}/(\\d+(?:\\.\\d+)?)/?["'][^>]*id=["']uep["']`, 'i')
    ) ||
    html.match(
      new RegExp(`id=["']uep["'][^>]*href=["']https?://jkanime\\.net/${safeSlug}/(\\d+(?:\\.\\d+)?)/?["']`, 'i')
    );
  if (uepMatch) {
    const n = parseFloat(uepMatch[1]);
    if (Number.isFinite(n) && n > 0) return n;
  }

  // 2. Enlaces directos de episodios presentes en la página /{slug}/{num}/
  let maxFromLinks = 0;
  const linkRe = new RegExp(`href=["']https?://jkanime\\.net/${safeSlug}/(\\d+(?:\\.\\d+)?)/?["']`, 'gi');
  let m;
  while ((m = linkRe.exec(html)) !== null) {
    const n = parseFloat(m[1]);
    if (Number.isFinite(n) && n > maxFromLinks) maxFromLinks = n;
  }
  if (maxFromLinks > 0) return maxFromLinks;

  // 3. Metadato <li><span>Episodios:</span> N</li> SOLO cuando el anime ya está concluido
  const estadoMatch = html.match(/<span>\s*Estado:\s*<\/span>[\s\S]{0,180}?<\/li>/i);
  const estadoText = estadoMatch ? stripTags(estadoMatch[0]) : '';
  const isFinished =
    /Concluido|Finalizado/i.test(estadoText) &&
    !/En\s+emisi[oó]n|Por\s+estrenar|Pr[oó]ximamente/i.test(estadoText);

  if (isFinished) {
    const metaEpMatch = html.match(/<li>\s*<span>\s*Episodios:\s*<\/span>\s*(\d+)/i);
    if (metaEpMatch) {
      const n = parseInt(metaEpMatch[1], 10);
      if (Number.isFinite(n) && n > 0) return n;
    }
    if (/Pelicula|Película|Movie|OVA/i.test(html)) {
      return 1;
    }
  }

  return 0;
}

export const jkanimeSource = {
  id: 'jkanime',
  name: 'JKAnime',
  shortName: 'JKA',
  badgeColor: '#f59e0b',
  homeUrl: `${BASE_URL}/`,

  getSearchUrl(query) {
    const q = (query || '').trim();
    if (!q) return `${BASE_URL}/directorio/`;
    return `${BASE_URL}/buscar/${encodeURIComponent(q.replace(/\s+/g, '_'))}/`;
  },

  async getRecentEpisodes() {
    const html = await fetchHtml(`${BASE_URL}/`);
    const list = [];
    const seen = new Set();
    const re =
      /<a\b([^>]*href\s*=\s*["']https?:\/\/jkanime\.net\/([^/"'#]+)\/(\d+(?:\.\d+)?)\/?["'][^>]*)>\s*<div class=["']d-thumb["']>([\s\S]*?)<\/a>/gi;
    let m;
    while ((m = re.exec(html)) !== null) {
      const animeId = normalizeAnimeSlug(m[2]);
      const epStr = m[3];
      const inner = m[4];
      if (!animeId || RESERVED_SLUGS.has(animeId)) continue;
      const key = `${animeId}:${epStr}`;
      if (seen.has(key)) continue;
      seen.add(key);

      const imgMatch = inner.match(/<img\b([^>]*)>/i);
      const imgAttrs = imgMatch ? imgMatch[1] : '';
      const animeCover = extractAttr(imgAttrs, 'data-animepic');
      const thumb = extractAttr(imgAttrs, 'src') || animeCover;
      const titleMatch = inner.match(/<h5[^>]*class\s*=\s*["'][^"']*card-title[^"']*["'][^>]*>([\s\S]*?)<\/h5>/i);
      const title = (titleMatch ? stripTags(titleMatch[1]) : extractAttr(imgAttrs, 'alt').replace(/\s*-\s*\d+\s*$/, '')) || animeId;

      list.push({
        sourceId: 'jkanime',
        animeId,
        episodeId: epStr,
        episodeNumber: parseFloat(epStr) || 0,
        title,
        cover: thumb || animeCover,
        animeCover: animeCover || thumb,
        langTag: detectLangTag(`${title} ${inner}`),
        url: `${BASE_URL}/${animeId}/${epStr}/`,
        animeUrl: `${BASE_URL}/${animeId}/`
      });
    }
    return list;
  },

  async search(query) {
    const q = (query || '').trim();
    let html = await fetchHtml(this.getSearchUrl(q));
    let items = parseSearchItems(html);

    if (items.length === 0 && q && /\s/.test(q)) {
      try {
        html = await fetchHtml(`${BASE_URL}/buscar/${encodeURIComponent(q)}/`);
        items = parseSearchItems(html);
      } catch {
        // Mantiene resultados vacíos si tampoco responde con espacios codificados
      }
    }
    return items;
  },

  async getAnimeDetail(id) {
    const slug = normalizeAnimeSlug(id);
    if (!slug) throw new Error('Identificador de anime inválido en JKAnime.');

    const detailUrl = `${BASE_URL}/${encodeURIComponent(slug)}/`;
    const html = await fetchHtml(detailUrl);

    const ogTitle = extractMeta(html, 'og:title');
    const h3Title = html.match(/<div[^>]*class\s*=\s*["'][^"']*anime__details__title[^"']*["'][^>]*>[\s\S]*?<h3[^>]*>([\s\S]*?)<\/h3>/i);
    const title =
      (h3Title ? stripTags(h3Title[1]) : '') ||
      ogTitle.replace(/\s*-\s*anime\s+[\s\S]*$/i, '').trim() ||
      slug;

    const cover = extractMeta(html, 'og:image');
    const sinopsisMatch =
      html.match(/<p[^>]*rel\s*=\s*["']sinopsis["'][^>]*>([\s\S]*?)<\/p>/i) ||
      html.match(/<div[^>]*class\s*=\s*["'][^"']*anime__details__text[^"']*["'][^>]*>[\s\S]*?<p[^>]*>([\s\S]*?)<\/p>/i);
    const description =
      (sinopsisMatch ? stripTags(sinopsisMatch[1]) : '') ||
      extractMeta(html, 'description') ||
      'Sin sinopsis disponible.';

    let status = '';
    if (/enemision|En emision|En emisión/i.test(html)) status = 'En emisión';
    else if (/Concluido|Finalizado/i.test(html)) status = 'Concluido';

    const tags = [];
    const tagRe = /<a[^>]+href\s*=\s*["']https?:\/\/jkanime\.net\/genero\/[^"']+["'][^>]*>([\s\S]*?)<\/a>/gi;
    let tm;
    while ((tm = tagRe.exec(html)) !== null) {
      const t = stripTags(tm[1]);
      if (t && !tags.includes(t)) tags.push(t);
    }

    const maxEp = parseDetailMaxEpisode(html, slug);
    const langTag = detectLangTag(title);
    const chapters = [];
    for (let n = Math.floor(maxEp); n >= 1; n--) {
      chapters.push({
        id: String(n),
        sourceId: 'jkanime',
        mangaId: slug,
        number: n,
        title: `Episodio ${n}`,
        lang: langTag,
        url: `${BASE_URL}/${encodeURIComponent(slug)}/${n}/`
      });
    }

    return {
      sourceId: 'jkanime',
      id: slug,
      title,
      altTitles: [title],
      description,
      cover,
      status,
      langTag,
      tags,
      url: detailUrl,
      chaptersCount: chapters.length,
      latestChapter: maxEp > 0 ? maxEp : chapters.length,
      chapters
    };
  },

  async checkLatest(id) {
    const slug = normalizeAnimeSlug(id);
    const detailUrl = `${BASE_URL}/${encodeURIComponent(slug)}/`;
    const html = await fetchHtml(detailUrl, { timeoutMs: 8500 });

    const ogTitle = extractMeta(html, 'og:title');
    const h3Title = html.match(/<div[^>]*class\s*=\s*["'][^"']*anime__details__title[^"']*["'][^>]*>[\s\S]*?<h3[^>]*>([\s\S]*?)<\/h3>/i);
    const title =
      (h3Title ? stripTags(h3Title[1]) : '') ||
      ogTitle.replace(/\s*-\s*anime\s+[\s\S]*$/i, '').trim() ||
      slug;
    const cover = extractMeta(html, 'og:image');
    const maxEp = parseDetailMaxEpisode(html, slug);

    return {
      sourceId: 'jkanime',
      id: slug,
      title,
      altTitles: [title],
      cover,
      chaptersCount: maxEp,
      latestChapter: maxEp
    };
  },

  async getEpisodeServers(animeId, episodeId) {
    const slug = normalizeAnimeSlug(animeId);
    const epClean = String(episodeId || '').replace(/^\/+|\/+$/g, '');
    const episodeUrl = `${BASE_URL}/${encodeURIComponent(slug)}/${encodeURIComponent(epClean)}/`;
    const html = await fetchHtml(episodeUrl);

    const servers = [];
    const seenUrls = new Set();

    // Etiquetas de botones en .bg-servers si están disponibles
    const labelById = new Map();
    const labelRe = /<a[^>]+data-id\s*=\s*["'](\d+)["'][^>]*>([\s\S]*?)<\/a>/gi;
    let lm;
    while ((lm = labelRe.exec(html)) !== null) {
      const txt = stripTags(lm[2]);
      if (txt) labelById.set(lm[1], txt);
    }

    // 1. Array inline video[i] = '<iframe ... src="...">'
    const videoRe = /video\[(\d+)\]\s*=\s*['"]<iframe[^>]+src=["']([^"']+)["'][^>]*>/gi;
    let vm;
    while ((vm = videoRe.exec(html)) !== null) {
      const idx = vm[1];
      let srcUrl = decodeHtmlEntities(vm[2]).trim();
      if (srcUrl.startsWith('/')) srcUrl = `${BASE_URL}${srcUrl}`;
      if (!/^https?:\/\//i.test(srcUrl) || seenUrls.has(srcUrl)) continue;
      seenUrls.add(srcUrl);

      const rawLabel = labelById.get(idx) || `JKPlayer ${Number(idx) + 1}`;
      servers.push({
        name: rawLabel,
        url: srcUrl,
        kind: 'iframe',
        lang: detectLangTag(rawLabel),
        cleanServer: true
      });
    }

    // 2. Array JSON var servers = [...]
    const srvMatch = html.match(/var\s+servers\s*=\s*(\[[\s\S]*?\]);/);
    if (srvMatch) {
      try {
        const parsed = JSON.parse(srvMatch[1]);
        if (Array.isArray(parsed)) {
          for (const item of parsed) {
            const name = String(item?.server || 'Servidor').trim();
            const decodedUrl = decodeBase64Utf8(item?.remote || '').trim();
            if (!decodedUrl || !/^https?:\/\//i.test(decodedUrl)) continue;
            // Omitir enlaces de descarga directa que no reproducen en iframe
            if (name.toLowerCase() === 'mediafire' || /mediafire\.com\/file\//i.test(decodedUrl)) {
              continue;
            }
            if (seenUrls.has(decodedUrl)) continue;
            seenUrls.add(decodedUrl);

            const langCode = String(item?.lang ?? '1');
            const lang = langCode === '3' ? 'LAT' : langCode === '2' ? 'ESP' : 'SUB';
            servers.push({
              name,
              url: decodedUrl,
              kind: 'iframe',
              lang,
              cleanServer: isCleanEmbedServer(decodedUrl, name, 'iframe')
            });
          }
        }
      } catch {
        // Si el JSON externo cambia, mantenemos al menos los video[] de JKPlayer
      }
    }

    servers.sort((a, b) => (b.cleanServer ? 1 : 0) - (a.cleanServer ? 1 : 0));

    return {
      episodeUrl,
      servers
    };
  }
};
