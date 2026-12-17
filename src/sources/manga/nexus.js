// Conector para Nexus Scanlation (https://nexusscanlation.com)
// Búsqueda, catálogo, ficha y lista de capítulos vía api.nexusscanlation.com.
// Las páginas de capítulo requieren validación de cliente en su web, por lo que
// al hacer clic en un capítulo se marca como leído aquí y se abre directo en Brave.

const API_BASE = 'https://api.nexusscanlation.com/api/v1';
const SITE_BASE = 'https://nexusscanlation.com';

async function fetchWithTimeout(url, options = {}, ms = 8000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function collectAltTitles(serie) {
  const list = [serie?.titulo];
  if (Array.isArray(serie?.titulos_alt)) {
    list.push(...serie.titulos_alt);
  } else if (typeof serie?.titulos_alt === 'string' && serie.titulos_alt.trim()) {
    list.push(...serie.titulos_alt.split(/[,;|/]+/));
  }
  return Array.from(
    new Set(
      list
        .filter((v) => typeof v === 'string' && v.trim())
        .map((v) => v.trim())
    )
  );
}

function mapCard(item) {
  const slug = item.slug || item.id;
  const count = Number(item.capitulos_count);
  const validCount = Number.isFinite(count) && count > 0 ? count : undefined;
  return {
    sourceId: 'nexus',
    id: slug,
    title: (item.titulo || 'Sin título').trim(),
    altTitles: collectAltTitles(item),
    cover: item.portada_url || '',
    status: item.estado || '',
    chaptersCount: validCount,
    latestChapter: validCount,
    url: `${SITE_BASE}/series/${slug}`
  };
}

export const nexusSource = {
  id: 'nexus',
  name: 'Nexus Scan',
  shortName: 'NX',
  badgeColor: '#f59e0b',
  homeUrl: `${SITE_BASE}/`,
  externalOnly: false,
  openChaptersInTab: true,

  async search(query, { page = 0, limit = 20 } = {}) {
    const q = (query || '').trim();
    const pageNum = page + 1;
    const url = q
      ? `${API_BASE}/catalog/search?q=${encodeURIComponent(q)}&limit=${limit}&page=${pageNum}`
      : `${API_BASE}/catalog?limit=${limit}&page=${pageNum}`;

    const res = await fetch(url);
    if (!res.ok) throw new Error(`Nexus Scan HTTP ${res.status}`);
    const json = await res.json();
    const list = Array.isArray(json?.data) ? json.data : [];
    return list.map(mapCard);
  },

  async getMangaDetail(slug) {
    const res = await fetch(`${API_BASE}/series/${encodeURIComponent(slug)}`);
    if (!res.ok) throw new Error(`Nexus Scan detalle HTTP ${res.status}`);
    const json = await res.json();
    const serie = json?.serie;
    if (!serie) throw new Error('No se encontraron datos de la serie en Nexus Scan.');

    const realSlug = serie.slug || slug;
    const rawChapters = Array.isArray(json.capitulos) ? json.capitulos : [];
    const uniqueNums = new Set();
    let maxNum = 0;

    const chapters = rawChapters
      .map((ch) => {
        const num = ch.numero;
        if (num !== undefined && num !== null) {
          uniqueNums.add(String(num));
          const parsed = parseFloat(num);
          if (Number.isFinite(parsed) && parsed > maxNum) maxNum = parsed;
        }
        const capSlug = ch.slug || `capitulo-${num}`;
        const premiumHint = ch.es_premium ? ' (Premium)' : '';
        return {
          id: String(ch.id || capSlug),
          sourceId: 'nexus',
          mangaId: realSlug,
          number: num,
          title: `Cap. ${num}${premiumHint}`,
          lang: (ch.idioma || 'ES').toUpperCase(),
          group: ch.grupo_nombre || serie.grupo_nombre || 'Nexus Scanlation',
          date: ch.published_at || ch.created_at || '',
          url: `${SITE_BASE}/series/${realSlug}/chapter/${capSlug}`,
          openInTab: true
        };
      })
      .sort((a, b) => Number(b.number) - Number(a.number));

    const tags = Array.isArray(serie.generos)
      ? serie.generos.map((g) => g?.nombre || g).filter(Boolean)
      : [];

    const reportedCount = Number(serie.capitulos_count) || 0;
    const chaptersCount = uniqueNums.size || chapters.length || reportedCount;
    const latestChapter = maxNum > 0 ? maxNum : chaptersCount;

    return {
      sourceId: 'nexus',
      id: realSlug,
      title: (serie.titulo || 'Sin título').trim(),
      altTitles: collectAltTitles(serie),
      description: serie.descripcion || 'Sin sinopsis disponible.',
      cover: serie.portada_url || '',
      status: serie.estado || '',
      tags,
      url: `${SITE_BASE}/series/${realSlug}`,
      chaptersCount,
      latestChapter,
      chapters
    };
  },

  async checkLatest(slug) {
    const res = await fetchWithTimeout(`${API_BASE}/series/${encodeURIComponent(slug)}`);
    if (!res.ok) throw new Error(`Nexus Scan detalle HTTP ${res.status}`);
    const json = await res.json();
    const serie = json?.serie;
    if (!serie) throw new Error('No se encontraron datos de la serie en Nexus Scan.');

    const realSlug = serie.slug || slug;
    const rawChapters = Array.isArray(json.capitulos) ? json.capitulos : [];
    const uniqueNums = new Set();
    let maxNum = 0;

    for (const ch of rawChapters) {
      const num = ch?.numero;
      if (num !== undefined && num !== null) {
        uniqueNums.add(String(num));
        const parsed = parseFloat(num);
        if (Number.isFinite(parsed) && parsed > maxNum) maxNum = parsed;
      }
    }

    const reportedCount = Number(serie.capitulos_count) || 0;
    const chaptersCount = uniqueNums.size || rawChapters.length || reportedCount;
    const latestChapter = maxNum > 0 ? maxNum : chaptersCount;

    return {
      sourceId: 'nexus',
      id: realSlug,
      title: (serie.titulo || 'Sin título').trim(),
      altTitles: collectAltTitles(serie),
      cover: serie.portada_url || '',
      chaptersCount,
      latestChapter
    };
  }
};
