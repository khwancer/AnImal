// Conector oficial para MangaDex (https://api.mangadex.org)

const API_BASE = 'https://api.mangadex.org';

async function fetchWithTimeout(url, options = {}, ms = 8000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function computeTopChapterNumber(rawData) {
  const numericSet = new Set();
  for (const ch of rawData || []) {
    const chNum = ch?.attributes?.chapter;
    if (chNum !== undefined && chNum !== '?') {
      const n = parseFloat(chNum);
      if (Number.isFinite(n) && n > 0) {
        numericSet.add(n);
      }
    }
  }
  const nums = Array.from(numericSet).sort((a, b) => b - a);
  while (nums.length > 1 && nums[0] - nums[1] > 200) {
    nums.shift();
  }
  return nums.length > 0 ? nums[0] : undefined;
}

function pickLocalizedText(obj, preferred = ['es', 'es-la', 'en', 'ja-ro']) {
  if (!obj || typeof obj !== 'object') return '';
  for (const lang of preferred) {
    if (obj[lang]) return obj[lang];
  }
  const first = Object.values(obj).find((v) => typeof v === 'string' && v.trim());
  return first || '';
}

function collectAltTitles(attributes) {
  const set = new Set();
  if (attributes?.title && typeof attributes.title === 'object') {
    Object.values(attributes.title).forEach((t) => {
      if (typeof t === 'string' && t.trim()) set.add(t.trim());
    });
  }
  if (Array.isArray(attributes?.altTitles)) {
    for (const entry of attributes.altTitles) {
      if (entry && typeof entry === 'object') {
        Object.values(entry).forEach((t) => {
          if (typeof t === 'string' && t.trim()) set.add(t.trim());
        });
      }
    }
  }
  return Array.from(set);
}

function getCoverUrl(manga) {
  const coverRel = (manga.relationships || []).find((r) => r.type === 'cover_art');
  const fileName = coverRel?.attributes?.fileName;
  if (!fileName) return '';
  return `https://uploads.mangadex.org/covers/${manga.id}/${fileName}.256.jpg`;
}

function mapMangaCard(m) {
  const title = pickLocalizedText(m.attributes?.title) || 'Sin título';
  const lastCh = Number(m.attributes?.lastChapter);
  const validLast = Number.isFinite(lastCh) && lastCh > 0 ? lastCh : undefined;
  return {
    sourceId: 'mangadex',
    id: m.id,
    title,
    altTitles: collectAltTitles(m.attributes),
    cover: getCoverUrl(m),
    status: m.attributes?.status || '',
    chaptersCount: validLast,
    latestChapter: validLast,
    url: `https://mangadex.org/title/${m.id}`
  };
}

export const mangadexSource = {
  id: 'mangadex',
  name: 'MangaDex',
  shortName: 'MD',
  badgeColor: '#ff6740',
  homeUrl: 'https://mangadex.org/',
  externalOnly: false,

  async search(query, { page = 0, limit = 18 } = {}) {
    const params = new URLSearchParams();
    params.set('limit', String(limit));
    params.set('offset', String(page * limit));
    params.append('includes[]', 'cover_art');
    params.append('contentRating[]', 'safe');
    params.append('contentRating[]', 'suggestive');
    params.append('contentRating[]', 'erotica');

    if (query && query.trim()) {
      params.set('title', query.trim());
      params.set('order[relevance]', 'desc');
    } else {
      params.set('order[followedCount]', 'desc');
    }

    const res = await fetch(`${API_BASE}/manga?${params.toString()}`);
    if (!res.ok) throw new Error(`MangaDex HTTP ${res.status}`);
    const json = await res.json();
    return (json.data || []).map(mapMangaCard);
  },

  async getMangaDetail(id, { langs = ['es', 'es-la', 'en'] } = {}) {
    const langParams = langs.map((l) => ['translatedLanguage[]', l]);
    const [detailRes, feedRes] = await Promise.all([
      fetch(`${API_BASE}/manga/${id}?includes[]=cover_art&includes[]=author`),
      fetch(
        `${API_BASE}/manga/${id}/feed?` +
          new URLSearchParams([
            ...langParams,
            ['order[chapter]', 'desc'],
            ['order[volume]', 'desc'],
            ['limit', '500'],
            ['includes[]', 'scanlation_group'],
            ['contentRating[]', 'safe'],
            ['contentRating[]', 'suggestive'],
            ['contentRating[]', 'erotica'],
            ['contentRating[]', 'pornographic']
          ]).toString()
      )
    ]);

    if (!detailRes.ok) throw new Error(`MangaDex detalle HTTP ${detailRes.status}`);
    const detailJson = await detailRes.json();
    const m = detailJson.data;

    const coverRel = (m.relationships || []).find((r) => r.type === 'cover_art');
    const coverFile = coverRel?.attributes?.fileName;
    const cover = coverFile
      ? `https://uploads.mangadex.org/covers/${m.id}/${coverFile}.512.jpg`
      : '';

    const tags = (m.attributes?.tags || [])
      .map((t) => pickLocalizedText(t.attributes?.name, ['es', 'en']))
      .filter(Boolean)
      .slice(0, 10);

    let chapters = [];
    if (feedRes.ok) {
      const feedJson = await feedRes.json();
      const rawData = feedJson.data || [];
      chapters = rawData.map((ch) => {
        const groupRel = (ch.relationships || []).find((r) => r.type === 'scanlation_group');
        const chNum = ch.attributes?.chapter ?? '?';
        const chTitle = ch.attributes?.title ? ` — ${ch.attributes.title}` : '';
        const externalUrl = ch.attributes?.externalUrl || '';
        return {
          id: ch.id,
          sourceId: 'mangadex',
          mangaId: m.id,
          number: chNum,
          title: `Cap. ${chNum}${chTitle}`,
          lang: (ch.attributes?.translatedLanguage || '').toUpperCase(),
          group: groupRel?.attributes?.name || (externalUrl ? 'Externo' : ''),
          date: ch.attributes?.publishAt || '',
          url: externalUrl || `https://mangadex.org/chapter/${ch.id}`,
          openInTab: Boolean(externalUrl)
        };
      });
    }

    // Calcula el número de capítulo más alto real del feed (descarta saltos espurios > 200 como especiales 9999)
    const uniqueNums = new Set();
    const numericSet = new Set();

    for (const ch of chapters) {
      if (ch.number !== undefined && ch.number !== '?') {
        uniqueNums.add(String(ch.number));
        const n = parseFloat(ch.number);
        if (Number.isFinite(n) && n > 0) {
          numericSet.add(n);
        }
      }
    }

    const nums = Array.from(numericSet).sort((a, b) => b - a);
    while (nums.length > 1 && nums[0] - nums[1] > 200) {
      nums.shift();
    }

    const chaptersCount = uniqueNums.size || chapters.length;
    const latestChapter = nums.length > 0 ? nums[0] : chaptersCount;

    return {
      sourceId: 'mangadex',
      id: m.id,
      title: pickLocalizedText(m.attributes?.title) || 'Sin título',
      altTitles: collectAltTitles(m.attributes),
      description: pickLocalizedText(m.attributes?.description) || 'Sin sinopsis disponible.',
      cover,
      status: m.attributes?.status || '',
      tags,
      url: `https://mangadex.org/title/${m.id}`,
      chaptersCount,
      latestChapter,
      chapters
    };
  },

  async checkLatest(id, { langs = ['es', 'es-la', 'en'], hasMeta = false } = {}) {
    const langParams = langs.map((l) => ['translatedLanguage[]', l]);
    const feedUrl =
      `${API_BASE}/manga/${id}/feed?` +
      new URLSearchParams([
        ...langParams,
        ['order[chapter]', 'desc'],
        ['order[volume]', 'desc'],
        ['limit', '50'],
        ['contentRating[]', 'safe'],
        ['contentRating[]', 'suggestive'],
        ['contentRating[]', 'erotica'],
        ['contentRating[]', 'pornographic']
      ]).toString();

    const [feedRes, detailRes] = await Promise.all([
      fetchWithTimeout(feedUrl),
      hasMeta ? Promise.resolve(null) : fetchWithTimeout(`${API_BASE}/manga/${id}?includes[]=cover_art`)
    ]);

    let latestChapter;
    if (feedRes && feedRes.ok) {
      const feedJson = await feedRes.json();
      latestChapter = computeTopChapterNumber(feedJson.data);
    }

    const out = {
      sourceId: 'mangadex',
      id,
      chaptersCount: latestChapter,
      latestChapter
    };

    if (detailRes) {
      if (!detailRes.ok) throw new Error(`MangaDex detalle HTTP ${detailRes.status}`);
      const detailJson = await detailRes.json();
      const m = detailJson.data;
      const coverRel = (m.relationships || []).find((r) => r.type === 'cover_art');
      const coverFile = coverRel?.attributes?.fileName;
      out.title = pickLocalizedText(m.attributes?.title) || 'Sin título';
      out.altTitles = collectAltTitles(m.attributes);
      out.cover = coverFile ? `https://uploads.mangadex.org/covers/${m.id}/${coverFile}.512.jpg` : '';
      if (out.latestChapter === undefined) {
        const lastCh = Number(m.attributes?.lastChapter);
        if (Number.isFinite(lastCh) && lastCh > 0) {
          out.latestChapter = lastCh;
          out.chaptersCount = lastCh;
        }
      }
    } else if (!feedRes?.ok) {
      throw new Error(`MangaDex feed HTTP ${feedRes?.status || 'timeout'}`);
    }

    return out;
  },

  async getChapterPages(chapterId, { dataSaver = false } = {}) {
    const res = await fetch(`${API_BASE}/at-home/server/${chapterId}`);
    if (!res.ok) throw new Error(`MangaDex at-home HTTP ${res.status}`);
    const json = await res.json();
    const baseUrl = json.baseUrl;
    const hash = json.chapter?.hash;
    const files = dataSaver ? json.chapter?.dataSaver || [] : json.chapter?.data || [];
    const qualityPath = dataSaver ? 'data-saver' : 'data';

    if (!baseUrl || !hash || files.length === 0) {
      throw new Error('Este capítulo no tiene páginas disponibles en MangaDex.');
    }

    return files.map((file) => `${baseUrl}/${qualityPath}/${hash}/${file}`);
  }
};
