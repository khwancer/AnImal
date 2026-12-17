// Conector para CapibaraTraductor (https://capibaratraductor.com)
// Búsqueda, ficha y lista de capítulos integradas en MangaHub.
// Las páginas de los capítulos están protegidas con ofuscación en su API,
// por lo que al abrir un capítulo se marca como leído aquí y se abre directo en Brave.

const BASE_URL = 'https://capibaratraductor.com';

async function fetchWithTimeout(url, options = {}, ms = 8000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function parseMangaPath(pathOrId) {
  const clean = String(pathOrId || '').replace(/^https?:\/\/[^/]+/, '');
  const parts = clean.split('/').filter(Boolean);
  const mangaIdx = parts.indexOf('manga');
  if (mangaIdx >= 1 && parts[mangaIdx + 1]) {
    return {
      isJoint: false,
      orgSlug: parts[mangaIdx - 1],
      mangaSlug: parts[mangaIdx + 1],
      path: `/${parts[mangaIdx - 1]}/manga/${parts[mangaIdx + 1]}`
    };
  }
  const jointIdx = parts.indexOf('joint');
  if (jointIdx >= 0 && parts[jointIdx + 1]) {
    return {
      isJoint: true,
      orgSlug: '',
      mangaSlug: parts[jointIdx + 1],
      path: `/joint/${parts[jointIdx + 1]}`
    };
  }
  return { isJoint: false, orgSlug: '', mangaSlug: clean, path: clean };
}

function slugToTitleHint(slug) {
  return String(slug || '')
    .replace(/[-_]+/g, ' ')
    .trim();
}

export const capibaraSource = {
  id: 'capibara',
  name: 'CapibaraTraductor',
  shortName: 'CT',
  badgeColor: '#34d399',
  homeUrl: `${BASE_URL}/`,
  externalOnly: false,
  openChaptersInTab: true,

  getSearchUrl(query) {
    const q = (query || '').trim();
    return q ? `${BASE_URL}/?s=${encodeURIComponent(q)}` : `${BASE_URL}/`;
  },

  async search(query) {
    const q = (query || '').trim();
    if (!q) return [];

    const res = await fetch(`${BASE_URL}/api/search?q=${encodeURIComponent(q)}`);
    if (!res.ok) throw new Error(`CapibaraTraductor HTTP ${res.status}`);
    const json = await res.json();
    const obras = json?.data?.obras || [];

    return obras
      .filter((o) => o && o.url)
      .map((o) => {
        const info = parseMangaPath(o.url);
        const title = (o.title || 'Sin título').trim();
        const slugHint = slugToTitleHint(info.mangaSlug);
        return {
          sourceId: 'capibara',
          id: o.url,
          title,
          altTitles: Array.from(new Set([title, o.alternativeTitle, slugHint].filter(Boolean))),
          cover: o.cover || '',
          status: o.type || '',
          url: `${BASE_URL}${o.url}`
        };
      });
  },

  async getMangaDetail(id) {
    const info = parseMangaPath(id);
    const endpoint = info.isJoint
      ? `${BASE_URL}/api/joint/${encodeURIComponent(info.mangaSlug)}`
      : `${BASE_URL}/api/manga-custom/${encodeURIComponent(info.mangaSlug)}`;

    const headers = {};
    if (info.orgSlug) {
      headers['x-organization'] = info.orgSlug;
    }

    const res = await fetch(endpoint, { headers });
    if (!res.ok) throw new Error(`CapibaraTraductor detalle HTTP ${res.status}`);
    const json = await res.json();
    const data = json?.data;
    if (!data) throw new Error('No se encontraron datos del manga en CapibaraTraductor.');

    const rawChapters = Array.isArray(data.chapters) ? data.chapters : [];
    const uniqueNums = new Set();
    let maxNum = 0;

    const chapters = rawChapters
      .filter((ch) => !ch.deletedAt && !ch.hiddenAt && !ch.isUnreleased)
      .map((ch) => {
        const num = ch.displayNumber || ch.number;
        const chTitle = ch.title ? ` — ${ch.title}` : '';
        if (num !== undefined && num !== null) {
          uniqueNums.add(String(num));
          const parsedNum = parseFloat(num);
          if (Number.isFinite(parsedNum) && parsedNum > maxNum) maxNum = parsedNum;
        }
        return {
          id: String(ch.id || ch.number),
          sourceId: 'capibara',
          mangaId: info.path,
          number: num,
          title: `Cap. ${num}${chTitle}`,
          lang: (data.language || 'ES').toUpperCase(),
          group: info.orgSlug || 'CapibaraTraductor',
          date: ch.releasedAt || ch.createdAt || '',
          url: `${BASE_URL}${info.path}/chapters/${ch.number}`
        };
      })
      .sort((a, b) => Number(b.number) - Number(a.number));

    const tags = Array.isArray(data.genres)
      ? data.genres.map((g) => g.name || g).filter(Boolean)
      : [];

    const altTitles = Array.from(
      new Set(
        [
          data.title,
          data.alternativeTitle,
          data.manga?.title,
          data.manga?.alternativeTitle,
          slugToTitleHint(info.mangaSlug)
        ]
          .filter((v) => typeof v === 'string' && v.trim())
          .map((v) => v.trim())
      )
    );

    const chaptersCount = uniqueNums.size || chapters.length;
    const latestChapter = maxNum > 0 ? maxNum : chaptersCount;

    return {
      sourceId: 'capibara',
      id: info.path,
      title: (data.title || 'Sin título').trim(),
      altTitles,
      description: data.description || data.shortDescription || 'Sin sinopsis disponible.',
      cover: data.imageUrl || '',
      status: data.status || '',
      tags,
      url: `${BASE_URL}${info.path}`,
      chaptersCount,
      latestChapter,
      chapters
    };
  },

  async checkLatest(id) {
    const info = parseMangaPath(id);
    const endpoint = info.isJoint
      ? `${BASE_URL}/api/joint/${encodeURIComponent(info.mangaSlug)}`
      : `${BASE_URL}/api/manga-custom/${encodeURIComponent(info.mangaSlug)}`;

    const headers = {};
    if (info.orgSlug) {
      headers['x-organization'] = info.orgSlug;
    }

    const res = await fetchWithTimeout(endpoint, { headers });
    if (!res.ok) throw new Error(`CapibaraTraductor detalle HTTP ${res.status}`);
    const json = await res.json();
    const data = json?.data;
    if (!data) throw new Error('No se encontraron datos del manga en CapibaraTraductor.');

    const rawChapters = Array.isArray(data.chapters) ? data.chapters : [];
    const uniqueNums = new Set();
    let maxNum = 0;

    for (const ch of rawChapters) {
      if (!ch || ch.deletedAt || ch.hiddenAt || ch.isUnreleased) continue;
      const num = ch.displayNumber || ch.number;
      if (num !== undefined && num !== null) {
        uniqueNums.add(String(num));
        const parsedNum = parseFloat(num);
        if (Number.isFinite(parsedNum) && parsedNum > maxNum) maxNum = parsedNum;
      }
    }

    const altTitles = Array.from(
      new Set(
        [
          data.title,
          data.alternativeTitle,
          data.manga?.title,
          data.manga?.alternativeTitle,
          slugToTitleHint(info.mangaSlug)
        ]
          .filter((v) => typeof v === 'string' && v.trim())
          .map((v) => v.trim())
      )
    );

    const chaptersCount = uniqueNums.size;
    const latestChapter = maxNum > 0 ? maxNum : chaptersCount;

    return {
      sourceId: 'capibara',
      id: info.path,
      title: (data.title || 'Sin título').trim(),
      altTitles,
      cover: data.imageUrl || '',
      chaptersCount,
      latestChapter
    };
  }
};
