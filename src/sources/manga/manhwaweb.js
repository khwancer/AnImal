// Conector para ManhwaWeb (https://api.manhwaweb.com)

const API_BASE = 'https://api.manhwaweb.com';

async function fetchWithTimeout(url, options = {}, ms = 8000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function extractSlugFromLink(link, fallbackMangaId, chapterNum) {
  if (typeof link === 'string' && link.includes('/')) {
    const slug = link.split('/').filter(Boolean).pop();
    if (slug) return slug;
  }
  return `${fallbackMangaId}-${chapterNum}`;
}

function collectAltTitles(item) {
  return Array.from(
    new Set(
      [item?.the_real_name, item?.name_esp, item?._name, item?.name_raw]
        .filter((v) => typeof v === 'string' && v.trim())
        .map((v) => v.trim())
    )
  );
}

function mapCard(item) {
  const id = item.real_id || item._id;
  const count = Number(item._numero_cap);
  const validCount = Number.isFinite(count) && count > 0 ? count : undefined;
  return {
    sourceId: 'manhwaweb',
    id,
    title: (item.the_real_name || item.name_esp || item._name || 'Sin título').trim(),
    altTitles: collectAltTitles(item),
    cover: item._imagen || '',
    status: item._status || '',
    chaptersCount: validCount,
    latestChapter: validCount,
    url: `https://manhwaweb.com/manhwa/${id}`
  };
}

export const manhwawebSource = {
  id: 'manhwaweb',
  name: 'ManhwaWeb',
  shortName: 'MW',
  badgeColor: '#38bdf8',
  homeUrl: 'https://manhwaweb.com/',
  externalOnly: false,

  async search(query, { page = 0, includeNsfw = false } = {}) {
    const params = new URLSearchParams({
      buscar: (query || '').trim(),
      estado: '',
      tipo: '',
      erotico: includeNsfw ? '' : 'no',
      demografia: '',
      order_item: query && query.trim() ? 'alfabetico' : 'num_chapter',
      order_dir: 'desc',
      page: String(page),
      generes: ''
    });

    const res = await fetch(`${API_BASE}/manhwa/library?${params.toString()}`);
    if (!res.ok) throw new Error(`ManhwaWeb HTTP ${res.status}`);
    const json = await res.json();
    return (json.data || []).map(mapCard);
  },

  async getMangaDetail(id) {
    const res = await fetch(`${API_BASE}/manhwa/see/${encodeURIComponent(id)}`);
    if (!res.ok) throw new Error(`ManhwaWeb detalle HTTP ${res.status}`);
    const data = await res.json();
    const realId = data.real_id || data._id || id;

    const tags = (data._categoris || [])
      .map((c) => (typeof c === 'object' && c !== null ? Object.values(c)[0] : String(c)))
      .filter(Boolean);

    const rawList =
      (Array.isArray(data.chapters) && data.chapters.length > 0 && data.chapters) ||
      (Array.isArray(data.chapters_esp) && data.chapters_esp.length > 0 && data.chapters_esp) ||
      (Array.isArray(data.chapters_raw) && data.chapters_raw.length > 0 && data.chapters_raw) ||
      [];

    let maxNum = 0;
    const uniqueNums = new Set();

    const chapters = rawList
      .map((ch) => {
        const rawLink = ch.link || ch.versions?.[0]?.link || '';
        const slug = extractSlugFromLink(rawLink, realId, ch.chapter);
        const uploader =
          ch.versions?.[0]?.joint?.map((j) => j.name).filter(Boolean).join(', ') || '';
        const n = parseFloat(ch.chapter);
        if (Number.isFinite(n) && n > maxNum) maxNum = n;
        if (ch.chapter !== undefined) uniqueNums.add(String(ch.chapter));

        return {
          id: slug,
          sourceId: 'manhwaweb',
          mangaId: realId,
          number: ch.chapter,
          title: `Cap. ${ch.chapter}`,
          lang: 'ES',
          group: uploader,
          date: ch.create ? new Date(ch.create).toISOString() : '',
          url: rawLink || `https://manhwaweb.com/leer/${slug}`
        };
      })
      .sort((a, b) => Number(b.number) - Number(a.number));

    const reportedCount = Number(data._numero_cap) || 0;
    const chaptersCount = uniqueNums.size || chapters.length || reportedCount;
    const latestChapter = maxNum > 0 ? maxNum : reportedCount;

    return {
      sourceId: 'manhwaweb',
      id: realId,
      title: (data.the_real_name || data.name_esp || data._name || 'Sin título').trim(),
      altTitles: collectAltTitles(data),
      description: data._sinopsis || 'Sin sinopsis disponible.',
      cover: data._imagen || '',
      status: data._status || '',
      tags,
      url: `https://manhwaweb.com/manhwa/${realId}`,
      chaptersCount,
      latestChapter,
      chapters
    };
  },

  async checkLatest(id) {
    const res = await fetchWithTimeout(`${API_BASE}/manhwa/see/${encodeURIComponent(id)}`);
    if (!res.ok) throw new Error(`ManhwaWeb detalle HTTP ${res.status}`);
    const data = await res.json();
    const realId = data.real_id || data._id || id;

    const rawList =
      (Array.isArray(data.chapters) && data.chapters.length > 0 && data.chapters) ||
      (Array.isArray(data.chapters_esp) && data.chapters_esp.length > 0 && data.chapters_esp) ||
      (Array.isArray(data.chapters_raw) && data.chapters_raw.length > 0 && data.chapters_raw) ||
      [];

    let maxNum = 0;
    const uniqueNums = new Set();
    for (const ch of rawList) {
      if (ch?.chapter !== undefined) uniqueNums.add(String(ch.chapter));
      const n = parseFloat(ch?.chapter);
      if (Number.isFinite(n) && n > maxNum) maxNum = n;
    }

    const reportedCount = Number(data._numero_cap) || 0;
    const chaptersCount = uniqueNums.size || rawList.length || reportedCount;
    const latestChapter = maxNum > 0 ? maxNum : reportedCount;

    return {
      sourceId: 'manhwaweb',
      id: realId,
      title: (data.the_real_name || data.name_esp || data._name || 'Sin título').trim(),
      altTitles: collectAltTitles(data),
      cover: data._imagen || '',
      chaptersCount,
      latestChapter
    };
  },

  async getChapterPages(chapterSlug) {
    const candidates = [
      `${API_BASE}/chapters/see_new/${encodeURIComponent(chapterSlug)}`,
      ...(!chapterSlug.endsWith('_01')
        ? [`${API_BASE}/chapters/see_new/${encodeURIComponent(chapterSlug + '_01')}`]
        : []),
      `${API_BASE}/chapters/see/${encodeURIComponent(chapterSlug)}`
    ];

    let lastStatus = '';
    for (const url of candidates) {
      try {
        const res = await fetch(url);
        lastStatus = `HTTP ${res.status}`;
        if (!res.ok) continue;

        const text = await res.text();
        if (!text.trim().startsWith('{')) continue;

        const data = JSON.parse(text);
        const imgs = data?.img || data?.chapter?.img || [];
        if (Array.isArray(imgs) && imgs.length > 0) {
          return imgs;
        }
      } catch {
        // prueba el siguiente candidato
      }
    }

    throw new Error(
      `No se encontraron imágenes para este capítulo en ManhwaWeb (${lastStatus || 'sin respuesta'}).`
    );
  }
};
