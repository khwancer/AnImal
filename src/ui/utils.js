import { getMediaConfig } from '../domain.js';
import { normalizeTitle, safeHttpUrl } from '../storage.js';
import { getCachedCoverUrlSync } from '../covers.js';

export function escapeHtml(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function debounce(fn, waitMs = 220) {
  let timer = null;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), waitMs);
  };
}

export function formatRelativeTime(ts) {
  const num = Number(ts);
  if (!Number.isFinite(num) || num <= 0) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - num) / 1000));
  if (diffSec < 60) return 'Hace un momento';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `Hace ${diffMin} min`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `Hace ${diffHr} h`;
  const diffDays = Math.floor(diffHr / 24);
  if (diffDays < 30) return `Hace ${diffDays} d`;
  try {
    return new Date(num).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });
  } catch {
    return '';
  }
}

export function formatShortDate(raw) {
  if (!raw) return '';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });
}

export function formatBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

export function parseChapterNumber(val) {
  if (val === null || val === undefined || val === '') return NaN;
  const n = parseFloat(String(val));
  return Number.isFinite(n) ? n : NaN;
}

export function formatUnitNumber(val) {
  const n = parseChapterNumber(val);
  if (!Number.isFinite(n)) return String(val || '0');
  return Number.isInteger(n) ? String(n) : String(Number(n.toFixed(2)));
}

export function getPersonalStatusLabel(media, statusKey) {
  const cfg = getMediaConfig(media);
  if (statusKey === 'plan') return 'Pendiente';
  if (statusKey === 'completed') return 'Completado';
  if (statusKey === 'paused') return 'En pausa';
  return cfg.activeStatus;
}

export function getEntryProgressStats(entry) {
  const currentNum = parseChapterNumber(entry?.lastChapter);
  const current = Number.isFinite(currentNum) && currentNum > 0 ? currentNum : 0;

  const rawTotal = entry?.latestChapter ?? entry?.chaptersCount;
  const totalNum = parseChapterNumber(rawTotal);
  const hasKnownTotal = Number.isFinite(totalNum) && totalNum > 0;
  const total = hasKnownTotal ? totalNum : 0;

  const pending = hasKnownTotal ? Math.max(0, Math.round((total - current) * 100) / 100) : 0;
  const isCaughtUp =
    entry?.readingStatus === 'completed' || (hasKnownTotal && current >= total && total > 0);
  const pct = hasKnownTotal ? Math.max(0, Math.min(100, Math.round((current / total) * 100))) : 0;
  const nextNumber = hasKnownTotal
    ? Math.min(total, Math.floor(current) + 1)
    : Math.max(1, Math.floor(current) + 1);

  return { current, total, hasKnownTotal, pending, isCaughtUp, pct, nextNumber };
}

export function renderFallbackCoverHtml(title, label = 'Sin portada') {
  const clean = String(title || '?').trim();
  const initial = clean ? clean.charAt(0).toUpperCase() : '?';
  return `<div class="poster-fallback" aria-hidden="true"><div><div class="poster-fallback-initial">${escapeHtml(initial)}</div><div class="poster-fallback-label">${escapeHtml(label)}</div></div></div>`;
}

export function renderSmartCoverHtml({
  url,
  title = '',
  persist = false,
  className = 'poster-art',
  fallbackLabel = 'Sin portada'
} = {}) {
  const cleanUrl = safeHttpUrl(url);
  if (!cleanUrl) {
    return renderFallbackCoverHtml(title, fallbackLabel);
  }
  const warmSrc = getCachedCoverUrlSync(cleanUrl);
  const srcAttr = warmSrc
    ? `src="${escapeHtml(warmSrc)}"`
    : persist
      ? ''
      : `src="${escapeHtml(cleanUrl)}"`;
  const loadingAttr = warmSrc ? '' : 'data-cover-loading="1"';

  return `${renderFallbackCoverHtml(title, fallbackLabel)}<img class="${escapeHtml(className)}" ${srcAttr} data-smart-cover="${escapeHtml(cleanUrl)}" data-cover-persist="${persist ? '1' : '0'}" ${loadingAttr} alt="${escapeHtml(title)}" loading="lazy" decoding="async" style="position:relative;z-index:1;" />`;
}

export function groupRecentEpisodes(items = []) {
  const groups = [];
  const byKey = new Map();

  for (const ep of items) {
    if (!ep) continue;
    const normTitle = normalizeTitle(ep.title || ep.animeId || '');
    const epNum = parseChapterNumber(ep.episodeNumber);
    const key = `${normTitle || ep.animeId}::${Number.isFinite(epNum) ? epNum : ep.episodeId}`;

    let group = byKey.get(key);
    if (!group) {
      group = {
        groupKey: key,
        title: ep.title || ep.animeId,
        episodeNumber: ep.episodeNumber,
        cover: ep.cover || ep.animeCover || '',
        animeCover: ep.animeCover || ep.cover || '',
        langTag: ep.langTag || 'SUB',
        variants: []
      };
      byKey.set(key, group);
      groups.push(group);
    }

    const exists = group.variants.some((v) => v.sourceId === ep.sourceId);
    if (!exists) {
      group.variants.push(ep);
      if (!group.cover && (ep.cover || ep.animeCover)) {
        group.cover = ep.cover || ep.animeCover;
      }
      if (ep.langTag === 'LAT') {
        group.hasLat = true;
      }
    }
  }

  return groups;
}

export function unifySearchResults(results = []) {
  const unified = [];
  const titleIndex = [];

  for (const item of results) {
    if (!item) continue;
    const keys = new Set();
    const candidates = [item.title, ...(Array.isArray(item.altTitles) ? item.altTitles : [])];
    for (const raw of candidates) {
      const n = normalizeTitle(raw);
      if (n.length >= 3) keys.add(n);
    }

    let matchIdx = -1;
    if (keys.size > 0) {
      matchIdx = titleIndex.findIndex((existingKeys) => {
        for (const k of keys) {
          if (existingKeys.has(k)) return true;
        }
        return false;
      });
    }

    if (matchIdx === -1) {
      unified.push({
        id: `${item.sourceId}:${item.id}`,
        title: item.title || 'Sin título',
        cover: item.cover || '',
        status: item.status || '',
        langTag: item.langTag || '',
        altTitles: Array.isArray(item.altTitles) ? [...item.altTitles] : [],
        sources: [item]
      });
      titleIndex.push(keys);
    } else {
      const target = unified[matchIdx];
      const alreadyHasSrc = target.sources.some(
        (s) => s.sourceId === item.sourceId && String(s.id) === String(item.id)
      );
      if (!alreadyHasSrc) {
        target.sources.push(item);
      }
      if (!target.cover && item.cover) target.cover = item.cover;
      if (!target.status && item.status) target.status = item.status;
      for (const k of keys) titleIndex[matchIdx].add(k);
    }
  }

  return unified;
}
