// Buscador dedicado de portadas en repositorios estables y sin API key:
// AniList (GraphQL), Kitsu (JSON:API) y MangaUpdates (v1).

const COVER_REPO_TIMEOUT_MS = 6500;

export const COVER_REPO_LIST = [
  { id: 'anilist', name: 'AniList', shortName: 'AniList', badgeColor: '#02a9ff' },
  { id: 'kitsu', name: 'Kitsu', shortName: 'Kitsu', badgeColor: '#f75239' },
  { id: 'mangaupdates', name: 'MangaUpdates', shortName: 'MU', badgeColor: '#ea580c' }
];

const REPO_MAP = new Map(COVER_REPO_LIST.map((r) => [r.id, r]));

export function getCoverRepoMeta(id) {
  return REPO_MAP.get(id) || null;
}

async function fetchJsonWithTimeout(url, options = {}) {
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), COVER_REPO_TIMEOUT_MS) : null;
  try {
    const res = await fetch(url, {
      ...options,
      signal: ctrl?.signal
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return await res.json();
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function searchAniList(query) {
  const gql = `
    query ($search: String) {
      Page(page: 1, perPage: 10) {
        media(search: $search, type: MANGA, sort: SEARCH_MATCH) {
          id
          title {
            english
            romaji
            native
          }
          coverImage {
            extraLarge
            large
          }
        }
      }
    }
  `;

  const data = await fetchJsonWithTimeout('https://graphql.anilist.co', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json'
    },
    body: JSON.stringify({ query: gql, variables: { search: query } })
  });

  const list = data?.data?.Page?.media || [];
  return list
    .map((m) => ({
      sourceId: 'anilist',
      title: m?.title?.english || m?.title?.romaji || m?.title?.native || query,
      cover: m?.coverImage?.extraLarge || m?.coverImage?.large || ''
    }))
    .filter((x) => Boolean(x.cover));
}

async function searchKitsu(query) {
  const url = `https://kitsu.io/api/edge/manga?filter[text]=${encodeURIComponent(query)}&page[limit]=10`;
  const data = await fetchJsonWithTimeout(url, {
    headers: { Accept: 'application/vnd.api+json' }
  });

  const list = data?.data || [];
  return list
    .map((m) => {
      const attrs = m?.attributes || {};
      const img = attrs.posterImage || {};
      const cover = img.large || img.original || img.medium || '';
      const title =
        attrs.canonicalTitle ||
        attrs.titles?.en ||
        attrs.titles?.en_jp ||
        query;
      return {
        sourceId: 'kitsu',
        title,
        cover
      };
    })
    .filter((x) => Boolean(x.cover));
}

async function searchMangaUpdates(query) {
  const data = await fetchJsonWithTimeout('https://api.mangaupdates.com/v1/series/search', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json'
    },
    body: JSON.stringify({
      search: query,
      perpage: 10
    })
  });

  const list = data?.results || [];
  return list
    .map((r) => {
      const rec = r?.record || {};
      const cover = rec?.image?.url?.original || rec?.image?.url?.thumb || '';
      return {
        sourceId: 'mangaupdates',
        title: rec?.title || r?.hit_title || query,
        cover
      };
    })
    .filter((x) => Boolean(x.cover));
}

export async function searchCoverRepos(query) {
  const cleanQuery = String(query || '').trim();
  if (!cleanQuery) return [];

  const settled = await Promise.allSettled([
    searchAniList(cleanQuery),
    searchKitsu(cleanQuery),
    searchMangaUpdates(cleanQuery)
  ]);

  const buckets = settled.map((r) => (r.status === 'fulfilled' ? r.value : []));

  // Intercala los resultados (1º de cada repo, 2º de cada repo...) para mostrar variedad arriba
  const merged = [];
  const maxLen = Math.max(0, ...buckets.map((b) => b.length));
  for (let i = 0; i < maxLen; i++) {
    for (const b of buckets) {
      if (b[i]) merged.push(b[i]);
    }
  }
  return merged;
}
