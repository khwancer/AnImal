import { MEDIA_CONFIG, isValidMedia, normalizeMedia, getMediaConfig } from './domain.js';

const DEFAULT_MEDIA_THEME = Object.freeze({
  mascot: 'capibara',
  capibaraMikan: true,
  colorScheme: 'dark'
});

export const DEFAULT_SETTINGS = Object.freeze({
  activeMedia: 'manga',
  mascot: 'capibara',
  capibaraMikan: true,
  colorScheme: 'dark',
  mediaThemes: Object.freeze({
    manga: DEFAULT_MEDIA_THEME,
    anime: DEFAULT_MEDIA_THEME
  }),
  font: 'modern',
  density: 'M',
  motionLevel: 'full',
  animatedCovers: 'static',
  alertsEnabled: true,
  checkIntervalMinutes: 60,
  desktopNotifications: true,
  catalogUrl: '',
  // Manga preferences
  readerMode: 'vertical',
  readerWidth: 860,
  dataSaver: false,
  mangadexLangs: ['es', 'es-la', 'en'],
  manhwawebIncludeNsfw: false,
  // Anime preferences
  autoMarkWatched: true,
  autoMarkDelay: 90,
  sandboxGlobal: true,
  preferredLang: 'all',
  cinemaDefault: false,
  groupRecentEpisodes: true
});

const SHARED_SETTING_KEYS = [
  'activeMedia',
  'mascot',
  'capibaraMikan',
  'colorScheme',
  'mediaThemes',
  'font',
  'density',
  'motionLevel',
  'animatedCovers',
  'alertsEnabled',
  'checkIntervalMinutes',
  'desktopNotifications',
  'catalogUrl'
];

const MANGA_SETTING_KEYS = [
  'readerMode',
  'readerWidth',
  'dataSaver',
  'mangadexLangs',
  'manhwawebIncludeNsfw'
];

const ANIME_SETTING_KEYS = [
  'autoMarkWatched',
  'autoMarkDelay',
  'sandboxGlobal',
  'preferredLang',
  'cinemaDefault',
  'groupRecentEpisodes'
];

const MANUAL_SOURCE_ID = 'manual';
const MANUAL_SOURCE_NAME = 'Enlace manual';
const DETAIL_CACHE_VERSION = 2;

function hasChromeLocalStorage() {
  return typeof chrome !== 'undefined' && Boolean(chrome?.storage?.local);
}

async function getRaw(key, fallback) {
  if (hasChromeLocalStorage()) {
    const res = await chrome.storage.local.get(key);
    return res[key] !== undefined ? res[key] : fallback;
  }
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

async function setRaw(key, value) {
  if (hasChromeLocalStorage()) {
    await chrome.storage.local.set({ [key]: value });
  } else {
    localStorage.setItem(key, JSON.stringify(value));
  }
}

export function makeItemKey(sourceId, id) {
  return `${sourceId}:${id}`;
}

export const makeMangaKey = makeItemKey;
export const makeAnimeKey = makeItemKey;

export function safeHttpUrl(raw) {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.href;
    }
  } catch {
    // invalid or non-HTTP URL
  }
  return '';
}

function isSafeObjectKey(key) {
  return typeof key === 'string' && key !== '__proto__' && key !== 'constructor' && key !== 'prototype';
}

export function normalizeTitle(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const PLACEHOLDER_TITLES = new Set([
  'sin titulo',
  'untitled',
  'unknown',
  'desconocido'
]);

export function isPlaceholderTitle(str) {
  const norm = normalizeTitle(str);
  return !norm || PLACEHOLDER_TITLES.has(norm);
}

export function getNormalizedTitleSet(obj) {
  const set = new Set();
  const candidates = [
    obj?.title,
    ...(Array.isArray(obj?.altTitles) ? obj.altTitles : []),
    ...(Array.isArray(obj?.sources) ? obj.sources.map((s) => s.title) : [])
  ];
  for (const raw of candidates) {
    const norm = normalizeTitle(raw);
    if (norm.length >= 3 && !PLACEHOLDER_TITLES.has(norm)) {
      set.add(norm);
    }
  }
  return set;
}

function setsOverlap(setA, setB) {
  for (const item of setA) {
    if (setB.has(item)) return true;
  }
  return false;
}

function normalizePersonalStatus(media, rawReadingStatus, rawLegacyStatus) {
  const activeKey = getMediaConfig(media).activeStatusKey;
  const mapActive = (val) => {
    if (val === 'reading' || val === 'watching') return activeKey;
    if (val === 'plan' || val === 'completed' || val === 'paused') return val;
    return null;
  };

  const explicit = mapActive(rawReadingStatus);
  if (explicit) return explicit;

  // Never inherit 'completed' from editorial publication status (raw.status)
  if (
    rawLegacyStatus === 'reading' ||
    rawLegacyStatus === 'watching' ||
    rawLegacyStatus === 'plan' ||
    rawLegacyStatus === 'paused'
  ) {
    return mapActive(rawLegacyStatus) || activeKey;
  }

  return activeKey;
}

function isManualSourceObj(src, parentExternalOnly = false) {
  if (!src) return parentExternalOnly;
  if (src.sourceId === MANUAL_SOURCE_ID) return true;
  if (Boolean(src.externalOnly)) return true;
  if (parentExternalOnly && !src.sourceId) return true;
  return false;
}

function normalizeSourceObj(media, src, fallback = {}) {
  const isManual = isManualSourceObj(src, Boolean(fallback.externalOnly));
  const defaultSourceId = isManual ? MANUAL_SOURCE_ID : (getMediaConfig(media).sourceIds[0] || MANUAL_SOURCE_ID);
  const resolvedSourceId = isManual ? MANUAL_SOURCE_ID : src?.sourceId || fallback.sourceId || defaultSourceId;

  return {
    ...src,
    sourceId: resolvedSourceId,
    ...(isManual ? { sourceName: MANUAL_SOURCE_NAME } : src?.sourceName ? { sourceName: src.sourceName } : {}),
    id: src?.id !== undefined && src?.id !== '' ? src.id : fallback.id || `ext_${Date.now()}`,
    title: src?.title || fallback.title || 'Sin título',
    altTitles: Array.isArray(src?.altTitles) ? src.altTitles : [],
    cover: safeHttpUrl(src?.cover || fallback.cover || ''),
    url: safeHttpUrl(src?.url || fallback.url || ''),
    chaptersCount: src?.chaptersCount,
    latestChapter: src?.latestChapter ?? src?.chaptersCount,
    externalOnly: isManual
  };
}

function recomputeEntryFields(media, entry) {
  const cfg = getMediaConfig(media);
  const sources = Array.isArray(entry.sources) ? entry.sources : [];
  let maxCount = -1;
  let maxLatest = -1;

  for (const s of sources) {
    const c = Number(s.chaptersCount);
    if (Number.isFinite(c) && c >= 0 && c > maxCount) {
      maxCount = c;
    }
    const rawLatest = s.latestChapter !== undefined ? s.latestChapter : s.chaptersCount;
    const l = Number(rawLatest);
    if (Number.isFinite(l) && l >= 0 && l > maxLatest) {
      maxLatest = l;
    }
  }

  if (maxCount >= 0) {
    entry.chaptersCount = maxCount;
  } else if (entry.chaptersCount !== undefined) {
    const manualCount = Number(entry.chaptersCount);
    entry.chaptersCount = Number.isFinite(manualCount) ? manualCount : undefined;
  }

  if (maxLatest >= 0) {
    entry.latestChapter = maxLatest;
  } else if (entry.latestChapter !== undefined) {
    const manualLatest = Number(entry.latestChapter);
    entry.latestChapter = Number.isFinite(manualLatest) ? manualLatest : entry.chaptersCount;
  } else if (entry.chaptersCount !== undefined) {
    entry.latestChapter = entry.chaptersCount;
  }

  const allExternal = sources.length > 0 && sources.every((s) => Boolean(s.externalOnly));
  entry.externalOnly = allExternal || Boolean(entry.externalOnly && sources.length === 0);

  if (entry.externalOnly) {
    entry.sourceId = MANUAL_SOURCE_ID;
    entry.sourceName = MANUAL_SOURCE_NAME;
    for (const s of sources) {
      s.sourceId = MANUAL_SOURCE_ID;
      s.sourceName = MANUAL_SOURCE_NAME;
      s.externalOnly = true;
    }
  } else {
    entry.sourceId = sources[0]?.sourceId || entry.sourceId || cfg.sourceIds[0] || MANUAL_SOURCE_ID;
    if (entry.sourceName === MANUAL_SOURCE_NAME && entry.sourceId !== MANUAL_SOURCE_ID) {
      delete entry.sourceName;
    }
  }

  entry.id = sources[0]?.id || entry.id || entry.key;

  if (!entry.title && sources[0]?.title) entry.title = sources[0].title;
  if (!entry.cover) {
    const withCover = sources.find((s) => s.cover);
    if (withCover) entry.cover = withCover.cover;
  }
  if (!entry.url && sources[0]?.url) entry.url = sources[0].url;

  const altSet = new Set(
    [
      entry.title,
      ...(Array.isArray(entry.altTitles) ? entry.altTitles : []),
      ...sources.flatMap((s) => [s.title, ...(Array.isArray(s.altTitles) ? s.altTitles : [])])
    ]
      .filter((v) => typeof v === 'string' && v.trim() && !isPlaceholderTitle(v))
      .map((v) => v.trim())
  );
  entry.altTitles = Array.from(altSet);

  return entry;
}

function normalizeEntry(media, key, raw) {
  const m = normalizeMedia(media);
  const item = { ...raw, key: raw?.key || key };
  item.cover = safeHttpUrl(item.cover || '');
  item.url = safeHttpUrl(item.url || '');

  const parentExternal = Boolean(item.externalOnly) || item.sourceId === MANUAL_SOURCE_ID || String(item.key).startsWith('manual:');

  if (!Array.isArray(item.sources) || item.sources.length === 0) {
    item.sources = [
      normalizeSourceObj(
        m,
        {
          sourceId: parentExternal ? MANUAL_SOURCE_ID : item.sourceId,
          sourceName: parentExternal ? MANUAL_SOURCE_NAME : item.sourceName,
          id: item.id || key,
          title: item.title || 'Sin título',
          altTitles: Array.isArray(item.altTitles) ? item.altTitles : [],
          cover: item.cover,
          url: item.url,
          chaptersCount: item.chaptersCount,
          latestChapter: item.latestChapter ?? item.chaptersCount,
          externalOnly: parentExternal
        },
        { externalOnly: parentExternal }
      )
    ];
  } else {
    item.sources = item.sources.map((s) =>
      normalizeSourceObj(m, s, {
        title: item.title,
        cover: item.cover,
        url: item.url,
        externalOnly: parentExternal && item.sources.length === 1
      })
    );
  }

  item.favorite = Boolean(item.favorite);
  item.readingStatus = normalizePersonalStatus(m, item.readingStatus, item.status);

  if (item.lastWatchedEpisode !== undefined && !item.lastChapter) {
    item.lastChapter = String(item.lastWatchedEpisode);
  }

  item.addedAt = Number(item.addedAt) || Date.now();
  item.updatedAt = Number(item.updatedAt) || Date.now();
  return recomputeEntryFields(m, item);
}

function mergeTwoEntries(media, primary, secondary) {
  const m = normalizeMedia(media);
  const mergedSources = [...(primary.sources || [])];

  for (const src of secondary.sources || []) {
    const idx = mergedSources.findIndex(
      (s) => s.sourceId === src.sourceId && String(s.id) === String(src.id)
    );
    if (idx === -1) {
      mergedSources.push({ ...src });
    } else {
      mergedSources[idx] = {
        ...mergedSources[idx],
        ...src,
        chaptersCount: src.chaptersCount ?? mergedSources[idx].chaptersCount,
        latestChapter: src.latestChapter ?? mergedSources[idx].latestChapter,
        cover: src.cover || mergedSources[idx].cover
      };
    }
  }

  let lastChapter = primary.lastChapter;
  let lastChapterId = primary.lastChapterId;
  let lastChapterSourceId = primary.lastChapterSourceId;

  const numA = parseFloat(primary.lastChapter);
  const numB = parseFloat(secondary.lastChapter);
  if (
    (!primary.lastChapter && secondary.lastChapter) ||
    (Number.isFinite(numB) && (!Number.isFinite(numA) || numB > numA))
  ) {
    lastChapter = secondary.lastChapter;
    lastChapterId = secondary.lastChapterId;
    lastChapterSourceId = secondary.lastChapterSourceId;
  }

  const combined = {
    ...primary,
    title: !isPlaceholderTitle(primary.title) ? primary.title : secondary.title,
    cover: primary.cover || secondary.cover,
    status: primary.status || secondary.status,
    favorite: Boolean(primary.favorite || secondary.favorite),
    readingStatus: normalizePersonalStatus(
      m,
      primary.readingStatus || secondary.readingStatus,
      null
    ),
    altTitles: [...(primary.altTitles || []), ...(secondary.altTitles || [])],
    sources: mergedSources,
    lastChapter,
    lastChapterId,
    lastChapterSourceId,
    addedAt: Math.min(primary.addedAt || Date.now(), secondary.addedAt || Date.now()),
    updatedAt: Math.max(primary.updatedAt || 0, secondary.updatedAt || 0, Date.now())
  };

  return recomputeEntryFields(m, combined);
}

function normalizeMediaThemePatch(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out = {};
  if (typeof raw.mascot === 'string' && raw.mascot) out.mascot = raw.mascot;
  if (typeof raw.capibaraMikan === 'boolean') out.capibaraMikan = raw.capibaraMikan;
  if (raw.colorScheme === 'dark' || raw.colorScheme === 'light') out.colorScheme = raw.colorScheme;
  return out;
}

function resolveMediaThemes(base = {}, incoming = {}) {
  const fallback = {
    mascot: incoming.mascot || base.mascot || DEFAULT_MEDIA_THEME.mascot,
    capibaraMikan:
      typeof incoming.capibaraMikan === 'boolean'
        ? incoming.capibaraMikan
        : typeof base.capibaraMikan === 'boolean'
          ? base.capibaraMikan
          : DEFAULT_MEDIA_THEME.capibaraMikan,
    colorScheme:
      incoming.colorScheme === 'light' || incoming.colorScheme === 'dark'
        ? incoming.colorScheme
        : base.colorScheme === 'light'
          ? 'light'
          : DEFAULT_MEDIA_THEME.colorScheme
  };

  const buildOne = (m) => ({
    ...fallback,
    ...normalizeMediaThemePatch(base.mediaThemes?.[m]),
    ...normalizeMediaThemePatch(incoming.mediaThemes?.[m])
  });

  return {
    manga: buildOne('manga'),
    anime: buildOne('anime')
  };
}

function normalizeLegacySettings(raw = {}) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const mapped = {};

  if (isValidMedia(raw.activeMedia)) mapped.activeMedia = raw.activeMedia;
  if (typeof raw.mascot === 'string' && raw.mascot) mapped.mascot = raw.mascot;
  if (typeof raw.capibaraMikan === 'boolean') mapped.capibaraMikan = raw.capibaraMikan;
  if (raw.colorScheme === 'dark' || raw.colorScheme === 'light') mapped.colorScheme = raw.colorScheme;
  if (raw.mediaThemes && typeof raw.mediaThemes === 'object' && !Array.isArray(raw.mediaThemes)) {
    const mt = {};
    const mPatch = normalizeMediaThemePatch(raw.mediaThemes.manga);
    const aPatch = normalizeMediaThemePatch(raw.mediaThemes.anime);
    if (Object.keys(mPatch).length > 0) mt.manga = mPatch;
    if (Object.keys(aPatch).length > 0) mt.anime = aPatch;
    if (Object.keys(mt).length > 0) mapped.mediaThemes = mt;
  }

  const fontVal = raw.font ?? raw.typography;
  if (['modern', 'pixelify', 'vt323'].includes(fontVal)) mapped.font = fontVal;

  if (['S', 'M', 'L'].includes(raw.density)) {
    mapped.density = raw.density;
  } else if (raw.cardSize === 'compact') {
    mapped.density = 'S';
  } else if (raw.cardSize === 'normal') {
    mapped.density = 'M';
  } else if (raw.cardSize === 'large') {
    mapped.density = 'L';
  }

  if (['full', 'subtle', 'off'].includes(raw.motionLevel)) {
    mapped.motionLevel = raw.motionLevel;
  }
  if (['static', 'hover', 'always'].includes(raw.animatedCovers)) {
    mapped.animatedCovers = raw.animatedCovers;
  }
  if (typeof raw.alertsEnabled === 'boolean') mapped.alertsEnabled = raw.alertsEnabled;
  if (Number.isFinite(Number(raw.checkIntervalMinutes))) {
    mapped.checkIntervalMinutes = Math.max(15, Number(raw.checkIntervalMinutes));
  }
  if (typeof raw.desktopNotifications === 'boolean') {
    mapped.desktopNotifications = raw.desktopNotifications;
  }
  if (typeof raw.catalogUrl === 'string') {
    mapped.catalogUrl = raw.catalogUrl.trim();
  }

  // Manga prefs
  if (['vertical', 'single'].includes(raw.readerMode)) mapped.readerMode = raw.readerMode;
  if (Number.isFinite(Number(raw.readerWidth))) {
    mapped.readerWidth = Math.max(480, Math.min(1600, Number(raw.readerWidth)));
  }
  if (typeof raw.dataSaver === 'boolean') mapped.dataSaver = raw.dataSaver;
  if (Array.isArray(raw.mangadexLangs) && raw.mangadexLangs.length > 0) {
    mapped.mangadexLangs = raw.mangadexLangs.filter((x) => typeof x === 'string');
  }
  if (typeof raw.manhwawebIncludeNsfw === 'boolean') {
    mapped.manhwawebIncludeNsfw = raw.manhwawebIncludeNsfw;
  }

  // Anime prefs
  if (typeof raw.autoMarkWatched === 'boolean') mapped.autoMarkWatched = raw.autoMarkWatched;
  const delayVal = raw.autoMarkDelay ?? raw.autoMarkDelaySeconds;
  if (Number.isFinite(Number(delayVal))) {
    mapped.autoMarkDelay = Number(delayVal);
  }
  const sandboxVal = raw.sandboxGlobal ?? raw.sandboxExternalServers;
  if (typeof sandboxVal === 'boolean') mapped.sandboxGlobal = sandboxVal;
  if (['all', 'SUB', 'LAT'].includes(raw.preferredLang)) mapped.preferredLang = raw.preferredLang;
  const cinemaVal = raw.cinemaDefault ?? raw.cinemaMode;
  if (typeof cinemaVal === 'boolean') mapped.cinemaDefault = cinemaVal;
  if (typeof raw.groupRecentEpisodes === 'boolean') {
    mapped.groupRecentEpisodes = raw.groupRecentEpisodes;
  }

  return mapped;
}

function pickKeys(obj, keys) {
  const out = {};
  for (const k of keys) {
    if (obj && obj[k] !== undefined) out[k] = obj[k];
  }
  return out;
}

export async function getSettings() {
  const saved = await getRaw('settings', {});
  const norm = normalizeLegacySettings(saved);
  const activeMedia = isValidMedia(norm.activeMedia) ? norm.activeMedia : DEFAULT_SETTINGS.activeMedia;
  const mediaThemes = resolveMediaThemes(DEFAULT_SETTINGS, norm);
  const activeTheme = mediaThemes[activeMedia];
  return {
    ...DEFAULT_SETTINGS,
    ...norm,
    activeMedia,
    mediaThemes,
    mascot: activeTheme.mascot,
    capibaraMikan: activeTheme.capibaraMikan,
    colorScheme: activeTheme.colorScheme
  };
}

export async function saveSettings(partial) {
  const current = await getSettings();
  const norm = normalizeLegacySettings(partial);
  const activeMedia = isValidMedia(norm.activeMedia) ? norm.activeMedia : current.activeMedia;
  const topThemePatch = normalizeMediaThemePatch(norm);
  const mergedIncomingThemes = {
    ...(norm.mediaThemes || {})
  };
  if (Object.keys(topThemePatch).length > 0 && !norm.mediaThemes?.[activeMedia]) {
    mergedIncomingThemes[activeMedia] = {
      ...(mergedIncomingThemes[activeMedia] || {}),
      ...topThemePatch
    };
  }
  const mediaThemes = resolveMediaThemes(current, { mediaThemes: mergedIncomingThemes });
  const activeTheme = mediaThemes[activeMedia];
  const next = {
    ...current,
    ...norm,
    activeMedia,
    mediaThemes,
    mascot: activeTheme.mascot,
    capibaraMikan: activeTheme.capibaraMikan,
    colorScheme: activeTheme.colorScheme
  };
  await setRaw('settings', next);
  return next;
}

export async function saveMediaTheme(media, patch) {
  const m = normalizeMedia(media);
  const cleanPatch = normalizeMediaThemePatch(patch);
  if (Object.keys(cleanPatch).length === 0) return getSettings();
  return saveSettings({ mediaThemes: { [m]: cleanPatch } });
}

async function consolidateLibraryMap(media, rawLib, forceSave = false) {
  const m = normalizeMedia(media);
  const keys = getMediaConfig(m).storageKeys;
  const entries = Object.entries(rawLib || {})
    .filter(([k, v]) => isSafeObjectKey(k) && v && typeof v === 'object' && !Array.isArray(v))
    .map(([k, v]) => normalizeEntry(m, k, v));

  const consolidated = [];
  const mergedKeysMap = [];
  let mutated = forceSave;

  for (const entry of entries) {
    if (!Array.isArray(rawLib?.[entry.key]?.sources)) {
      mutated = true;
    }
    const entryTitles = getNormalizedTitleSet(entry);
    const matchIdx = consolidated.findIndex((existing) => {
      const sameSource = existing.sources.some((s1) =>
        entry.sources.some((s2) => s1.sourceId === s2.sourceId && String(s1.id) === String(s2.id))
      );
      if (sameSource) return true;
      const existingTitles = getNormalizedTitleSet(existing);
      return setsOverlap(existingTitles, entryTitles);
    });

    if (matchIdx === -1) {
      consolidated.push(entry);
    } else {
      mutated = true;
      const target = consolidated[matchIdx];
      consolidated[matchIdx] = mergeTwoEntries(m, target, entry);
      if (entry.key !== target.key) {
        mergedKeysMap.push([entry.key, target.key]);
      }
    }
  }

  const nextLib = {};
  for (const item of consolidated) {
    nextLib[item.key] = item;
  }

  if (mutated) {
    if (mergedKeysMap.length > 0) {
      const allProgress = await getRaw(keys.progress, {});
      let progressChanged = false;
      for (const [fromKey, toKey] of mergedKeysMap) {
        if (allProgress[fromKey]) {
          const combined = new Set([...(allProgress[toKey] || []), ...allProgress[fromKey]]);
          allProgress[toKey] = Array.from(combined);
          delete allProgress[fromKey];
          progressChanged = true;
        }
      }
      if (progressChanged) {
        await setRaw(keys.progress, allProgress);
      }
    }
    await setRaw(keys.library, nextLib);
  }

  return nextLib;
}

export function isEntryAffectedByPlaceholderMerge(entry) {
  if (!entry || !Array.isArray(entry.sources) || entry.sources.length <= 1) return false;
  if (isPlaceholderTitle(entry.title)) return true;
  if (Array.isArray(entry.altTitles) && entry.altTitles.some((t) => isPlaceholderTitle(t))) return true;
  return entry.sources.some((s) => isPlaceholderTitle(s?.title));
}

export async function repairMergedPlaceholderEntries(media, { getSourceAdapter } = {}) {
  const m = normalizeMedia(media);
  const keys = getMediaConfig(m).storageKeys;
  const rawLib = await getRaw(keys.library, {});
  const allProgress = await getRaw(keys.progress, {});

  const targets = Object.entries(rawLib || {}).filter(
    ([k, v]) => isSafeObjectKey(k) && v && isEntryAffectedByPlaceholderMerge(v)
  );
  if (targets.length === 0) {
    return { repairedEntries: 0, splitCount: 0, failedSources: [], backupKey: null };
  }

  // Backup completo antes de tocar la biblioteca
  const backupKey = `${keys.library}_backup_before_repair_${Date.now()}`;
  await setRaw(backupKey, { library: rawLib, progress: allProgress, createdAt: Date.now() });

  const nextRaw = { ...rawLib };
  const nextProgress = { ...allProgress };
  const failedSources = [];
  let splitCount = 0;

  for (const [oldKey, entry] of targets) {
    const oldTokens = Array.isArray(allProgress[oldKey]) ? allProgress[oldKey] : [];
    delete nextRaw[oldKey];

    for (const src of entry.sources || []) {
      const adapter = typeof getSourceAdapter === 'function' ? getSourceAdapter(m, src.sourceId) : null;
      let recoveredTitle = !isPlaceholderTitle(src.title) ? src.title : '';
      let recoveredAlts = Array.isArray(src.altTitles)
        ? src.altTitles.filter((t) => typeof t === 'string' && !isPlaceholderTitle(t))
        : [];
      let recoveredCover = src.cover || '';
      let recoveredStatus = src.status || '';

      if (adapter && !src.externalOnly && src.sourceId !== MANUAL_SOURCE_ID) {
        try {
          const detail = m === 'manga' && adapter.getMangaDetail
            ? await adapter.getMangaDetail(src.id)
            : m === 'anime' && adapter.getAnimeDetail
              ? await adapter.getAnimeDetail(src.id)
              : null;
          if (detail) {
            if (!isPlaceholderTitle(detail.title)) recoveredTitle = detail.title;
            if (Array.isArray(detail.altTitles)) {
              recoveredAlts = detail.altTitles.filter((t) => typeof t === 'string' && !isPlaceholderTitle(t));
            }
            if (detail.cover) recoveredCover = detail.cover;
            if (detail.status) recoveredStatus = detail.status;
          }
        } catch (err) {
          failedSources.push({ sourceId: src.sourceId, id: src.id, error: err?.message || 'error' });
        }
      }

      const finalTitle = recoveredTitle || `Sin título (${src.sourceId}:${src.id})`;
      const newKey = makeItemKey(src.sourceId || MANUAL_SOURCE_ID, src.id || `r_${Date.now()}_${splitCount}`);
      const rebuiltSrc = normalizeSourceObj(m, {
        ...src,
        title: finalTitle,
        altTitles: recoveredAlts.length > 0 ? recoveredAlts : (recoveredTitle ? [recoveredTitle] : []),
        cover: recoveredCover,
        status: recoveredStatus
      });

      nextRaw[newKey] = normalizeEntry(m, newKey, {
        key: newKey,
        title: finalTitle,
        altTitles: rebuiltSrc.altTitles,
        cover: recoveredCover,
        status: recoveredStatus,
        readingStatus: entry.readingStatus,
        favorite: false,
        sources: [rebuiltSrc],
        addedAt: entry.addedAt || Date.now(),
        updatedAt: Date.now()
      });

      // Reasigna tokens de progreso específicos si existen
      const matchedTokens = oldTokens.filter((tok) => String(tok).startsWith(`${src.sourceId}:`));
      if (matchedTokens.length > 0) {
        nextProgress[newKey] = Array.from(new Set([...(nextProgress[newKey] || []), ...matchedTokens]));
      }
      splitCount++;
    }
  }

  await setRaw(keys.progress, nextProgress);
  const finalLib = await consolidateLibraryMap(m, nextRaw, true);
  return {
    repairedEntries: targets.length,
    splitCount: Object.keys(finalLib).length - (Object.keys(rawLib).length - targets.length),
    failedSources,
    backupKey
  };
}

export async function getLibrary(media) {
  const m = normalizeMedia(media);
  const rawLib = await getRaw(getMediaConfig(m).storageKeys.library, {});
  return consolidateLibraryMap(m, rawLib, false);
}

export async function batchUpdateLibraryFromCheck(media, entryUpdates) {
  const m = normalizeMedia(media);
  if (!Array.isArray(entryUpdates) || entryUpdates.length === 0) {
    return getLibrary(m);
  }

  const keys = getMediaConfig(m).storageKeys;
  const rawLib = await getRaw(keys.library, {});
  const now = Date.now();
  let mutated = false;

  for (const { key, updatedSources, bumpUpdatedAt } of entryUpdates) {
    const existing = rawLib[key];
    if (!existing) continue;
    const nextEntry = recomputeEntryFields(m, {
      ...existing,
      sources: updatedSources,
      updatedAt: bumpUpdatedAt ? now : existing.updatedAt || now
    });
    rawLib[key] = nextEntry;
    mutated = true;
  }

  return consolidateLibraryMap(m, rawLib, mutated);
}

export function findLibraryEntry(lib, { sourceId, id, title, altTitles } = {}) {
  const list = Object.values(lib || {});

  if (sourceId && id !== undefined) {
    const exact = list.find((entry) =>
      (entry.sources || []).some(
        (s) => s.sourceId === sourceId && String(s.id) === String(id)
      )
    );
    if (exact) return { entry: exact, exactSource: true };
  }

  const candidateTitles = getNormalizedTitleSet({ title, altTitles });
  if (candidateTitles.size > 0) {
    const byTitle = list.find((entry) => setsOverlap(getNormalizedTitleSet(entry), candidateTitles));
    if (byTitle) return { entry: byTitle, exactSource: false };
  }

  return null;
}

export async function saveSourcesToLibrary(media, sourcesList, meta = {}, { targetKey = null } = {}) {
  const m = normalizeMedia(media);
  const keys = getMediaConfig(m).storageKeys;
  const lib = await getLibrary(m);

  const cleanSources = (sourcesList || []).map((s) =>
    normalizeSourceObj(m, s, {
      title: meta.title,
      cover: meta.cover,
      url: meta.url,
      externalOnly: Boolean(s?.externalOnly || meta.externalOnly)
    })
  );

  let targetEntry = targetKey && lib[targetKey] ? lib[targetKey] : null;
  let wasMerged = false;

  if (!targetEntry) {
    for (const s of cleanSources) {
      const found = findLibraryEntry(lib, {
        sourceId: s.sourceId,
        id: s.id,
        title: s.title,
        altTitles: [...(s.altTitles || []), ...(meta.altTitles || [])]
      });
      if (found) {
        targetEntry = found.entry;
        wasMerged = !found.exactSource || (targetEntry.sources?.length || 0) > 1;
        break;
      }
    }
  } else {
    wasMerged = true;
  }

  const firstSrc = cleanSources[0];
  const fallbackSourceId = firstSrc?.sourceId || (meta.externalOnly ? MANUAL_SOURCE_ID : (getMediaConfig(m).sourceIds[0] || MANUAL_SOURCE_ID));
  const tempKey =
    targetEntry?.key ||
    meta.key ||
    makeItemKey(fallbackSourceId, firstSrc?.id || `u_${Date.now()}`);

  const incomingEntry = normalizeEntry(m, tempKey, {
    key: tempKey,
    title: meta.title || firstSrc?.title || 'Sin título',
    altTitles: meta.altTitles || [],
    cover: safeHttpUrl(meta.cover || firstSrc?.cover || ''),
    status: meta.status || '',
    readingStatus: meta.readingStatus,
    lastChapter: meta.lastChapter,
    chaptersCount: meta.chaptersCount,
    externalOnly: Boolean(meta.externalOnly),
    sources: cleanSources,
    updatedAt: Date.now()
  });

  const allProgress = await getRaw(keys.progress, {});
  let progressChanged = false;

  if (targetEntry) {
    for (const other of Object.values(lib)) {
      if (other.key === targetEntry.key) continue;
      const sharesSource = other.sources.some((os) =>
        cleanSources.some((cs) => os.sourceId === cs.sourceId && String(os.id) === String(cs.id))
      );
      if (sharesSource) {
        targetEntry = mergeTwoEntries(m, targetEntry, other);
        if (allProgress[other.key]) {
          allProgress[targetEntry.key] = Array.from(
            new Set([...(allProgress[targetEntry.key] || []), ...allProgress[other.key]])
          );
          delete allProgress[other.key];
          progressChanged = true;
        }
        delete lib[other.key];
      }
    }

    const merged = mergeTwoEntries(m, targetEntry, incomingEntry);
    lib[merged.key] = merged;
    targetEntry = merged;
  } else {
    lib[incomingEntry.key] = incomingEntry;
    targetEntry = incomingEntry;
  }

  for (const s of targetEntry.sources) {
    const rawSourceKey = makeItemKey(s.sourceId, s.id);
    if (rawSourceKey !== targetEntry.key && allProgress[rawSourceKey]) {
      allProgress[targetEntry.key] = Array.from(
        new Set([...(allProgress[targetEntry.key] || []), ...allProgress[rawSourceKey]])
      );
      delete allProgress[rawSourceKey];
      progressChanged = true;
    }
  }

  if (progressChanged) {
    await setRaw(keys.progress, allProgress);
  }
  await setRaw(keys.library, lib);
  return { entry: targetEntry, merged: wasMerged };
}

export async function upsertLibraryItem(media, item) {
  const m = normalizeMedia(media);
  const keys = getMediaConfig(m).storageKeys;
  const lib = await getLibrary(m);
  const isManual = Boolean(item?.externalOnly) || item?.sourceId === MANUAL_SOURCE_ID;
  const defaultSrcId = isManual ? MANUAL_SOURCE_ID : (getMediaConfig(m).sourceIds[0] || MANUAL_SOURCE_ID);
  const key =
    item.key ||
    makeItemKey(
      isManual ? MANUAL_SOURCE_ID : item.sourceId || defaultSrcId,
      item.id || `ext_${Date.now()}`
    );
  const existing = lib[key];

  const next = normalizeEntry(m, key, {
    ...(existing || {}),
    ...item,
    ...(isManual ? { sourceId: MANUAL_SOURCE_ID, sourceName: MANUAL_SOURCE_NAME, externalOnly: true } : {}),
    key,
    addedAt: existing?.addedAt || Date.now(),
    updatedAt: Date.now()
  });

  lib[key] = next;
  await setRaw(keys.library, lib);
  return next;
}

export async function removeLibraryItem(media, key) {
  const m = normalizeMedia(media);
  const keys = getMediaConfig(m).storageKeys;
  const lib = await getLibrary(m);
  delete lib[key];
  await setRaw(keys.library, lib);
  return lib;
}

export async function updateLibraryEntryMeta(media, entryKey, patch = {}) {
  const m = normalizeMedia(media);
  const keys = getMediaConfig(m).storageKeys;
  const lib = await getLibrary(m);
  const entry = lib[entryKey];
  if (!entry) return null;

  const next = { ...entry };
  if (patch.favorite !== undefined) {
    next.favorite = Boolean(patch.favorite);
  }
  if (patch.readingStatus) {
    next.readingStatus = normalizePersonalStatus(m, patch.readingStatus, null);
  }
  if (patch.cover !== undefined) {
    const cleanCover = safeHttpUrl(patch.cover);
    if (cleanCover) {
      next.cover = cleanCover;
    }
  }
  if (typeof patch.title === 'string' && patch.title.trim()) {
    next.title = patch.title.trim();
  }
  if (patch.url !== undefined) {
    const cleanUrl = safeHttpUrl(patch.url);
    if (cleanUrl) next.url = cleanUrl;
  }

  lib[entryKey] = next;
  await setRaw(keys.library, lib);
  return next;
}

export async function mergeLibraryEntries(media, targetKey, sourceKey) {
  const m = normalizeMedia(media);
  if (!targetKey || !sourceKey || targetKey === sourceKey) return null;
  const keys = getMediaConfig(m).storageKeys;
  const lib = await getLibrary(m);
  const target = lib[targetKey];
  const source = lib[sourceKey];
  if (!target || !source) return null;

  const merged = mergeTwoEntries(m, target, source);
  lib[targetKey] = merged;
  delete lib[sourceKey];

  const allProgress = await getRaw(keys.progress, {});
  if (allProgress[sourceKey]) {
    allProgress[targetKey] = Array.from(
      new Set([...(allProgress[targetKey] || []), ...allProgress[sourceKey]])
    );
    delete allProgress[sourceKey];
    await setRaw(keys.progress, allProgress);
  }

  await setRaw(keys.library, lib);
  return merged;
}

export async function unlinkSourceFromEntry(media, entryKey, sourceId, id) {
  const m = normalizeMedia(media);
  const keys = getMediaConfig(m).storageKeys;
  const lib = await getLibrary(m);
  const entry = lib[entryKey];
  if (!entry) return null;

  entry.sources = (entry.sources || []).filter(
    (s) => !(s.sourceId === sourceId && String(s.id) === String(id))
  );

  if (entry.sources.length === 0) {
    delete lib[entryKey];
    await setRaw(keys.library, lib);
    return null;
  }

  entry.updatedAt = Date.now();
  recomputeEntryFields(m, entry);
  lib[entryKey] = entry;
  await setRaw(keys.library, lib);
  return entry;
}

export async function getProgressMap(media) {
  const m = normalizeMedia(media);
  const map = await getRaw(getMediaConfig(m).storageKeys.progress, {});
  return map && typeof map === 'object' && !Array.isArray(map) ? map : {};
}

export async function getProgressTokens(media, entryKeyOrSourceKey, sources = []) {
  const all = await getProgressMap(media);
  const tokens = new Set(all[entryKeyOrSourceKey] || []);
  for (const s of sources) {
    const sk = makeItemKey(s.sourceId, s.id);
    for (const t of all[sk] || []) tokens.add(t);
  }
  return tokens;
}

export function isItemConsumed(progressSet, item) {
  if (!progressSet || !item) return false;
  if (item.sourceId && progressSet.has(`${item.sourceId}:${item.id}`)) return true;
  if (item.id !== undefined && progressSet.has(String(item.id))) return true;
  const num = parseFloat(item.number);
  if (Number.isFinite(num) && progressSet.has(`num:${num}`)) return true;
  return false;
}

function computeHighestConsumedNumber(tokenIterable) {
  let max = -Infinity;
  for (const tok of tokenIterable) {
    if (typeof tok === 'string' && tok.startsWith('num:')) {
      const n = parseFloat(tok.slice(4));
      if (Number.isFinite(n) && n > max) max = n;
    }
  }
  return max > -Infinity ? max : null;
}

export async function markItemConsumed(media, payload = {}) {
  const m = normalizeMedia(media);
  const keys = getMediaConfig(m).storageKeys;
  const { entryKey, sourceId } = payload;
  const itemId = payload.itemId ?? payload.animeId ?? payload.mangaId;
  const unitId = payload.unitId ?? payload.episodeId ?? payload.chapterId;
  const unitNumber = payload.unitNumber ?? payload.episodeNumber ?? payload.chapterNumber;

  const lib = await getLibrary(m);
  let resolvedEntry = entryKey && lib[entryKey] ? lib[entryKey] : null;
  if (!resolvedEntry && sourceId && itemId !== undefined) {
    const found = findLibraryEntry(lib, { sourceId, id: itemId });
    if (found?.exactSource) resolvedEntry = found.entry;
  }

  const storageKey = resolvedEntry ? resolvedEntry.key : makeItemKey(sourceId, itemId);
  const all = await getProgressMap(m);
  const set = new Set(all[storageKey] || []);

  if (sourceId && unitId !== undefined) {
    set.add(`${sourceId}:${unitId}`);
  }
  if (unitId !== undefined) {
    set.add(String(unitId));
  }
  const num = parseFloat(unitNumber);
  if (Number.isFinite(num)) {
    set.add(`num:${num}`);
  }

  all[storageKey] = Array.from(set);
  await setRaw(keys.progress, all);

  if (resolvedEntry) {
    const prevNum = parseFloat(resolvedEntry.lastChapter);
    if (!Number.isFinite(prevNum) || !Number.isFinite(num) || num >= prevNum) {
      resolvedEntry.lastChapter =
        unitNumber !== undefined && unitNumber !== '?'
          ? String(unitNumber)
          : String(unitId);
    }
    resolvedEntry.lastChapterId = String(unitId);
    resolvedEntry.lastChapterSourceId = sourceId;
    resolvedEntry.updatedAt = Date.now();
    lib[resolvedEntry.key] = resolvedEntry;
    await setRaw(keys.library, lib);
  }

  return set;
}

export async function unmarkItemConsumed(media, { entryKey, variants = [] } = {}) {
  const m = normalizeMedia(media);
  const keys = getMediaConfig(m).storageKeys;
  const lib = await getLibrary(m);
  let resolvedEntry = entryKey && lib[entryKey] ? lib[entryKey] : null;

  if (!resolvedEntry) {
    for (const v of variants) {
      const targetId = v?.itemId ?? v?.animeId ?? v?.mangaId;
      if (v?.sourceId && targetId !== undefined) {
        const found = findLibraryEntry(lib, { sourceId: v.sourceId, id: targetId });
        if (found?.exactSource) {
          resolvedEntry = found.entry;
          break;
        }
      }
    }
  }

  const tokensToRemove = new Set();
  const keysToClean = new Set();
  if (resolvedEntry) {
    keysToClean.add(resolvedEntry.key);
    for (const s of resolvedEntry.sources || []) {
      keysToClean.add(makeItemKey(s.sourceId, s.id));
    }
  }

  for (const v of variants) {
    if (!v) continue;
    const targetId = v.itemId ?? v.animeId ?? v.mangaId;
    if (v.sourceId && targetId !== undefined) {
      keysToClean.add(makeItemKey(v.sourceId, targetId));
    }
    if (v.sourceId && v.id !== undefined) {
      tokensToRemove.add(`${v.sourceId}:${v.id}`);
    }
    if (v.id !== undefined) {
      tokensToRemove.add(String(v.id));
    }
    const num = parseFloat(v.number);
    if (Number.isFinite(num)) {
      tokensToRemove.add(`num:${num}`);
    }
  }

  const all = await getProgressMap(m);
  const remainingCombined = new Set();

  for (const k of keysToClean) {
    if (Array.isArray(all[k])) {
      const filtered = all[k].filter((t) => !tokensToRemove.has(t));
      if (filtered.length > 0) {
        all[k] = filtered;
        filtered.forEach((t) => remainingCombined.add(t));
      } else {
        delete all[k];
      }
    }
  }
  await setRaw(keys.progress, all);

  if (resolvedEntry) {
    const highestLeft = computeHighestConsumedNumber(remainingCombined);
    if (highestLeft !== null) {
      resolvedEntry.lastChapter = String(highestLeft);
    } else {
      resolvedEntry.lastChapter = '';
      resolvedEntry.lastChapterId = '';
      resolvedEntry.lastChapterSourceId = '';
    }
    resolvedEntry.updatedAt = Date.now();
    lib[resolvedEntry.key] = resolvedEntry;
    await setRaw(keys.library, lib);
  }

  return remainingCombined;
}

export async function markUpToNumber(media, { entryKey, items, chapters, episodes, targetNumber } = {}) {
  const m = normalizeMedia(media);
  const keys = getMediaConfig(m).storageKeys;
  const list = items || chapters || episodes || [];
  const limitNum = parseFloat(targetNumber);
  if (!Number.isFinite(limitNum)) return null;

  const lib = await getLibrary(m);
  let resolvedEntry = entryKey && lib[entryKey] ? lib[entryKey] : null;
  const firstItemId = list[0]?.itemId ?? list[0]?.animeId ?? list[0]?.mangaId;
  if (!resolvedEntry && list[0]?.sourceId && firstItemId !== undefined) {
    const found = findLibraryEntry(lib, {
      sourceId: list[0].sourceId,
      id: firstItemId
    });
    if (found?.exactSource) resolvedEntry = found.entry;
  }

  const storageKey = resolvedEntry
    ? resolvedEntry.key
    : makeItemKey(list[0]?.sourceId || getMediaConfig(m).sourceIds[0] || MANUAL_SOURCE_ID, firstItemId || 'unknown');
  const all = await getProgressMap(m);
  const set = new Set(all[storageKey] || []);

  let highest = null;
  for (const unit of list) {
    const n = parseFloat(unit?.number);
    if (!Number.isFinite(n) || n > limitNum) continue;
    if (unit.sourceId && unit.id !== undefined) set.add(`${unit.sourceId}:${unit.id}`);
    if (unit.id !== undefined) set.add(String(unit.id));
    set.add(`num:${n}`);
    if (!highest || n >= parseFloat(highest.number)) {
      highest = unit;
    }
  }

  all[storageKey] = Array.from(set);
  await setRaw(keys.progress, all);

  if (resolvedEntry) {
    const prevNum = parseFloat(resolvedEntry.lastChapter);
    if (!Number.isFinite(prevNum) || limitNum >= prevNum) {
      resolvedEntry.lastChapter = String(limitNum);
      if (highest) {
        resolvedEntry.lastChapterId = String(highest.id);
        resolvedEntry.lastChapterSourceId = highest.sourceId;
      }
    }
    resolvedEntry.updatedAt = Date.now();
    lib[resolvedEntry.key] = resolvedEntry;
    await setRaw(keys.library, lib);
  }

  return set;
}

export async function unmarkAllForEntry(media, entryKey, sources = []) {
  const m = normalizeMedia(media);
  const keys = getMediaConfig(m).storageKeys;
  const lib = await getLibrary(m);
  const resolvedEntry = entryKey && lib[entryKey] ? lib[entryKey] : null;
  const all = await getProgressMap(m);

  if (resolvedEntry) {
    delete all[resolvedEntry.key];
    for (const s of resolvedEntry.sources || []) {
      delete all[makeItemKey(s.sourceId, s.id)];
    }
    resolvedEntry.lastChapter = '';
    resolvedEntry.lastChapterId = '';
    resolvedEntry.lastChapterSourceId = '';
    resolvedEntry.updatedAt = Date.now();
    lib[resolvedEntry.key] = resolvedEntry;
    await setRaw(keys.library, lib);
  } else if (entryKey) {
    delete all[entryKey];
  }

  for (const s of sources) {
    if (s?.sourceId && s?.id !== undefined) {
      delete all[makeItemKey(s.sourceId, s.id)];
    }
  }

  await setRaw(keys.progress, all);
  return new Set();
}

export async function getHistory(media) {
  const m = normalizeMedia(media);
  const list = await getRaw(getMediaConfig(m).storageKeys.history, []);
  return Array.isArray(list) ? list : [];
}

function normalizeHistoryEntry(media, h) {
  const m = normalizeMedia(media);
  const cfg = getMediaConfig(m);
  const rawId =
    m === 'anime'
      ? h.animeId ?? h.itemId ?? h.mangaId ?? ''
      : h.mangaId ?? h.itemId ?? h.animeId ?? '';
  const unitNum =
    m === 'anime'
      ? h.episodeNumber ?? h.unitNumber ?? h.chapterNumber ?? '?'
      : h.chapterNumber ?? h.unitNumber ?? h.episodeNumber ?? '?';
  const unitTitle =
    m === 'anime'
      ? h.episodeTitle || h.unitTitle || h.chapterTitle || `${cfg.unitShort} ${unitNum}`
      : h.chapterTitle || h.unitTitle || h.episodeTitle || `${cfg.unitShort} ${unitNum}`;
  const ts = Number(h.timestamp || h.watchedAt || h.readAt) || Date.now();
  const sourceId = typeof h.sourceId === 'string' ? h.sourceId : '';
  const entryKey =
    typeof h.entryKey === 'string' && h.entryKey
      ? h.entryKey
      : makeItemKey(sourceId, String(rawId));

  const base = {
    media: m,
    entryKey,
    sourceId,
    itemId: String(rawId),
    title: typeof h.title === 'string' && h.title.trim() ? h.title.trim() : cfg.singular,
    cover: safeHttpUrl(h.cover || ''),
    unitNumber: unitNum,
    unitTitle,
    sourceName: typeof h.sourceName === 'string' ? h.sourceName : sourceId,
    external: Boolean(h.external),
    timestamp: ts
  };

  if (m === 'anime') {
    return {
      ...base,
      animeId: String(rawId),
      episodeNumber: unitNum,
      episodeTitle: unitTitle,
      watchedAt: ts
    };
  }
  return {
    ...base,
    mangaId: String(rawId),
    chapterNumber: unitNum,
    chapterTitle: unitTitle,
    readAt: ts
  };
}

export async function recordHistory(media, item) {
  const m = normalizeMedia(media);
  if (!item) return [];
  const keys = getMediaConfig(m).storageKeys;
  const current = await getHistory(m);
  const normalized = normalizeHistoryEntry(m, { ...item, timestamp: Date.now() });
  const numStr = String(normalized.unitNumber ?? '');

  const filtered = current.filter((h) => {
    const existingNum = String(h.unitNumber ?? h.episodeNumber ?? h.chapterNumber ?? '');
    return !(h.entryKey === normalized.entryKey && existingNum === numStr);
  });

  const next = [normalized, ...filtered].slice(0, 80);
  await setRaw(keys.history, next);
  return next;
}

export async function clearHistory(media) {
  const m = normalizeMedia(media);
  await setRaw(getMediaConfig(m).storageKeys.history, []);
  return [];
}

export async function getChapterPosition(entryOrSourceKey, chapterId) {
  if (!entryOrSourceKey || chapterId === undefined) return null;
  const map = await getRaw(MEDIA_CONFIG.manga.storageKeys.positions, {});
  return map[`${entryOrSourceKey}:${chapterId}`] || null;
}

export async function saveChapterPosition(
  entryOrSourceKey,
  chapterId,
  { scrollPct = 0, pageIndex = 0 } = {}
) {
  if (!entryOrSourceKey || chapterId === undefined) return;
  const key = `${entryOrSourceKey}:${chapterId}`;
  if (!isSafeObjectKey(key)) return;
  const map = await getRaw(MEDIA_CONFIG.manga.storageKeys.positions, {});
  map[key] = {
    scrollPct: Math.max(0, Math.min(1, Number(scrollPct) || 0)),
    pageIndex: Math.max(0, Number(pageIndex) || 0),
    updatedAt: Date.now()
  };

  const keys = Object.keys(map);
  if (keys.length > 120) {
    keys.sort((a, b) => (map[b]?.updatedAt || 0) - (map[a]?.updatedAt || 0));
    for (const oldKey of keys.slice(120)) {
      delete map[oldKey];
    }
  }
  await setRaw(MEDIA_CONFIG.manga.storageKeys.positions, map);
}

export async function getPreferredServer(sourceId) {
  if (!sourceId) return '';
  const map = await getRaw(MEDIA_CONFIG.anime.storageKeys.preferredServers, {});
  return typeof map[sourceId] === 'string' ? map[sourceId] : '';
}

export async function savePreferredServer(sourceId, serverName) {
  if (!sourceId || !serverName || !isSafeObjectKey(sourceId)) return;
  const map = await getRaw(MEDIA_CONFIG.anime.storageKeys.preferredServers, {});
  map[sourceId] = String(serverName);
  await setRaw(MEDIA_CONFIG.anime.storageKeys.preferredServers, map);
}

export async function getCachedAnimeDetails(refs = []) {
  const cache = await getRaw(MEDIA_CONFIG.anime.storageKeys.detailCache, {});
  const result = new Map();
  for (const ref of refs || []) {
    if (!ref?.sourceId || ref.id === undefined) continue;
    const key = makeItemKey(ref.sourceId, ref.id);
    const raw = cache[key];
    if (!raw || typeof raw !== 'object' || raw.cacheVersion !== DETAIL_CACHE_VERSION) continue;
    result.set(key, {
      ...raw,
      chapters: Array.isArray(raw.chapters)
        ? raw.chapters.map((c) => ({
            ...c,
            sourceId: raw.sourceId,
            mangaId: raw.id
          }))
        : []
    });
  }
  return result;
}

export async function saveCachedAnimeDetails(detailsList = []) {
  if (!Array.isArray(detailsList) || detailsList.length === 0) return;
  const keys = MEDIA_CONFIG.anime.storageKeys;
  const [cache, rawLib] = await Promise.all([
    getRaw(keys.detailCache, {}),
    getRaw(keys.library, {})
  ]);
  const pinnedKeys = new Set();

  for (const entry of Object.values(rawLib || {})) {
    for (const s of entry?.sources || []) {
      if (s?.sourceId && s?.id !== undefined) {
        pinnedKeys.add(makeItemKey(s.sourceId, s.id));
      }
    }
  }

  const now = Date.now();
  let changed = false;

  for (const d of detailsList) {
    if (!d?.sourceId || d?.id === undefined) continue;
    const key = makeItemKey(d.sourceId, d.id);
    if (!isSafeObjectKey(key)) continue;
    cache[key] = {
      sourceId: d.sourceId,
      id: d.id,
      title: d.title || 'Sin título',
      altTitles: Array.isArray(d.altTitles) ? d.altTitles : [],
      description: d.description || '',
      cover: safeHttpUrl(d.cover || ''),
      status: d.status || '',
      langTag: d.langTag || 'SUB',
      tags: Array.isArray(d.tags) ? d.tags : [],
      url: safeHttpUrl(d.url || ''),
      chaptersCount: d.chaptersCount,
      latestChapter: d.latestChapter,
      chapters: (d.chapters || []).map((c) => ({
        id: c.id,
        number: c.number,
        title: c.title,
        lang: c.lang || 'SUB',
        url: safeHttpUrl(c.url || '')
      })),
      cacheVersion: DETAIL_CACHE_VERSION,
      cachedAt: now
    };
    changed = true;
  }

  if (!changed) return;

  const unpinnedEntries = Object.entries(cache).filter(([k]) => !pinnedKeys.has(k));
  if (unpinnedEntries.length > 25) {
    unpinnedEntries.sort((a, b) => (b[1]?.cachedAt || 0) - (a[1]?.cachedAt || 0));
    for (const [oldKey] of unpinnedEntries.slice(25)) {
      delete cache[oldKey];
    }
  }

  await setRaw(keys.detailCache, cache);
}

export async function getAlertsState() {
  const s = await getRaw('alertsState', {});
  const rawAlerts = Array.isArray(s?.alerts) ? s.alerts : [];
  return {
    alerts: rawAlerts.map((a) => ({
      ...a,
      media: isValidMedia(a?.media) ? a.media : 'manga'
    })),
    lastCheckAt: s?.lastCheckAt || null
  };
}

export async function addAlerts(newAlerts, checkedAt = Date.now()) {
  const current = await getAlertsState();
  const merged = [...current.alerts];

  for (const rawAl of newAlerts || []) {
    if (!rawAl) continue;
    const al = {
      ...rawAl,
      media: normalizeMedia(rawAl.media)
    };
    const newNumStr = String(al.newNumber ?? al.newChapter ?? '');
    const dup = merged.some(
      (existing) =>
        !existing.read &&
        existing.media === al.media &&
        existing.entryKey === al.entryKey &&
        String(existing.newNumber ?? existing.newChapter ?? '') === newNumStr
    );
    if (!dup) {
      merged.unshift(al);
    }
  }

  const next = {
    alerts: merged.slice(0, 80),
    lastCheckAt: checkedAt
  };
  await setRaw('alertsState', next);
  return next;
}

export const appendAlerts = addAlerts;

export async function recordCheckTimestamp(checkedAt = Date.now()) {
  const current = await getAlertsState();
  const next = {
    ...current,
    lastCheckAt: checkedAt
  };
  await setRaw('alertsState', next);
  return next;
}

export async function markAlertRead(alertId) {
  const current = await getAlertsState();
  const next = {
    ...current,
    alerts: current.alerts.map((a) => (a.id === alertId ? { ...a, read: true } : a))
  };
  await setRaw('alertsState', next);
  return next;
}

export async function markAllAlertsRead(media = null) {
  const current = await getAlertsState();
  const filterMedia = isValidMedia(media) ? media : null;
  const next = {
    ...current,
    alerts: current.alerts.map((a) =>
      !filterMedia || a.media === filterMedia ? { ...a, read: true } : a
    )
  };
  await setRaw('alertsState', next);
  return next;
}

export async function clearAlerts(media = null) {
  const current = await getAlertsState();
  const filterMedia = isValidMedia(media) ? media : null;
  const next = {
    alerts: filterMedia ? current.alerts.filter((a) => a.media !== filterMedia) : [],
    lastCheckAt: current.lastCheckAt
  };
  await setRaw('alertsState', next);
  return next;
}

export const clearAllAlerts = clearAlerts;

// =========================================================================
// Unified Backup Export & Import (AnImal v3 + AnimalReader/AnimalViewer v1/v2)
// =========================================================================

function sanitizeRecordMap(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [k, v] of Object.entries(raw)) {
    if (isSafeObjectKey(k) && v && typeof v === 'object' && !Array.isArray(v)) {
      out[k] = v;
    }
  }
  return out;
}

function sanitizeProgressMap(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [k, v] of Object.entries(raw)) {
    if (isSafeObjectKey(k) && Array.isArray(v)) {
      out[k] = v.filter((x) => typeof x === 'string');
    }
  }
  return out;
}

function sanitizeStringMap(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [k, v] of Object.entries(raw)) {
    if (isSafeObjectKey(k) && typeof v === 'string') {
      out[k] = v;
    }
  }
  return out;
}

function sanitizeChapterPositions(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const entries = [];
  for (const [k, v] of Object.entries(raw)) {
    if (isSafeObjectKey(k) && v && typeof v === 'object' && !Array.isArray(v)) {
      entries.push([
        k,
        {
          scrollPct: Math.max(0, Math.min(1, Number(v.scrollPct) || 0)),
          pageIndex: Math.max(0, Number(v.pageIndex) || 0),
          updatedAt: Number(v.updatedAt) || Date.now()
        }
      ]);
    }
  }
  entries.sort((a, b) => b[1].updatedAt - a[1].updatedAt);
  return Object.fromEntries(entries.slice(0, 120));
}

function sanitizeHistoryArray(media, raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(0, 80)
    .filter((h) => h && typeof h === 'object' && !Array.isArray(h))
    .map((h) => normalizeHistoryEntry(media, h));
}

function inferMediaFromLibrary(rawLib) {
  const animeSources = new Set(['tvanime', 'jkanime', 'animeyt', ...MEDIA_CONFIG.anime.sourceIds]);
  const mangaSources = new Set(['mangadex', 'manhwaweb', 'capibara', 'nexus', ...MEDIA_CONFIG.manga.sourceIds]);
  let animeHits = 0;
  let mangaHits = 0;

  for (const [k, entry] of Object.entries(rawLib || {})) {
    const prefix = String(k).split(':')[0];
    if (animeSources.has(prefix)) animeHits++;
    if (mangaSources.has(prefix)) mangaHits++;
    for (const s of entry?.sources || []) {
      if (animeSources.has(s?.sourceId)) animeHits++;
      if (mangaSources.has(s?.sourceId)) mangaHits++;
    }
  }
  if (animeHits > mangaHits) return 'anime';
  if (mangaHits > animeHits) return 'manga';
  return null;
}

function buildSectionFromRaw(media, raw) {
  const m = normalizeMedia(media);
  const library = sanitizeRecordMap(raw.library);
  const progress = sanitizeProgressMap(
    m === 'anime' ? raw.watchedEpisodes ?? raw.readChapters : raw.readChapters ?? raw.watchedEpisodes
  );
  const history = sanitizeHistoryArray(
    m,
    m === 'anime' ? raw.watchHistory ?? raw.readingHistory : raw.readingHistory ?? raw.watchHistory
  );
  const normalizedSettings = normalizeLegacySettings(raw.settings || {});

  if (m === 'anime') {
    return {
      library,
      watchedEpisodes: progress,
      watchHistory: history,
      preferredServers: sanitizeStringMap(raw.preferredServers),
      settings: pickKeys(normalizedSettings, ANIME_SETTING_KEYS)
    };
  }
  return {
    library,
    readChapters: progress,
    readingHistory: history,
    chapterPositions: sanitizeChapterPositions(raw.chapterPositions),
    settings: pickKeys(normalizedSettings, MANGA_SETTING_KEYS)
  };
}

export function parseBackupPayload(jsonTextOrObj, fallbackMedia = null) {
  let parsed;
  if (typeof jsonTextOrObj === 'string') {
    try {
      parsed = JSON.parse(jsonTextOrObj);
    } catch {
      throw new Error('El archivo no contiene JSON válido');
    }
  } else if (jsonTextOrObj && typeof jsonTextOrObj === 'object' && !Array.isArray(jsonTextOrObj)) {
    if (jsonTextOrObj.format && (jsonTextOrObj.hasManga !== undefined || jsonTextOrObj.hasAnime !== undefined)) {
      return jsonTextOrObj;
    }
    parsed = jsonTextOrObj;
  } else {
    throw new Error('Formato de backup inválido');
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Archivo JSON inválido');
  }

  // Detect AnImal v3 unified backup
  const isUnifiedV3 =
    parsed.app === 'AnImal' ||
    (Number(parsed.version) >= 3 && (parsed.manga || parsed.anime));

  if (isUnifiedV3) {
    const manga =
      parsed.manga && typeof parsed.manga === 'object' && !Array.isArray(parsed.manga)
        ? buildSectionFromRaw('manga', parsed.manga)
        : null;
    const anime =
      parsed.anime && typeof parsed.anime === 'object' && !Array.isArray(parsed.anime)
        ? buildSectionFromRaw('anime', parsed.anime)
        : null;

    if (!manga && !anime) {
      throw new Error('El backup AnImal v3 no contiene secciones de manga ni anime');
    }

    const sharedRaw = normalizeLegacySettings(parsed.sharedSettings || parsed.settings || {});
    return {
      format: 'animal-v3',
      app: 'AnImal',
      version: Number(parsed.version) || 3,
      exportedAt: typeof parsed.exportedAt === 'string' ? parsed.exportedAt : null,
      hasManga: Boolean(manga),
      hasAnime: Boolean(anime),
      sharedSettings: pickKeys(sharedRaw, SHARED_SETTING_KEYS),
      manga,
      anime
    };
  }

  // Detect legacy AnimalReader (v1/v2) vs AnimalViewer (v1/v2)
  let detectedMedia = null;
  if (parsed.app === 'AnimalReader' || parsed.app === 'MangaHub') {
    detectedMedia = 'manga';
  } else if (parsed.app === 'AnimalViewer') {
    detectedMedia = 'anime';
  } else if (parsed.watchedEpisodes || parsed.watchHistory || parsed.preferredServers) {
    detectedMedia = 'anime';
  } else if (parsed.readChapters || parsed.readingHistory || parsed.chapterPositions) {
    detectedMedia = 'manga';
  } else if (parsed.library && typeof parsed.library === 'object') {
    detectedMedia = inferMediaFromLibrary(parsed.library);
  }

  if (!detectedMedia && isValidMedia(fallbackMedia)) {
    detectedMedia = fallbackMedia;
  }

  if (!detectedMedia) {
    throw new Error('No se pudo identificar si el backup es de Manga (AnimalReader) o Anime (AnimalViewer)');
  }

  const hasData =
    Boolean(parsed.library) ||
    Boolean(parsed.readChapters) ||
    Boolean(parsed.watchedEpisodes) ||
    Boolean(parsed.readingHistory) ||
    Boolean(parsed.watchHistory);
  if (!hasData) {
    throw new Error('El archivo no contiene datos reconocibles de biblioteca o progreso');
  }

  const legacySettings = normalizeLegacySettings(parsed.settings || {});
  const section = buildSectionFromRaw(detectedMedia, parsed);
  const legacyThemePatch = normalizeMediaThemePatch(legacySettings);
  const scopedShared = pickKeys(legacySettings, SHARED_SETTING_KEYS);
  delete scopedShared.mascot;
  delete scopedShared.capibaraMikan;
  delete scopedShared.colorScheme;
  if (Object.keys(legacyThemePatch).length > 0) {
    scopedShared.mediaThemes = { [detectedMedia]: legacyThemePatch };
  }

  return {
    format: detectedMedia === 'manga' ? 'animalreader-legacy' : 'animalviewer-legacy',
    app: parsed.app || getMediaConfig(detectedMedia).legacyApp,
    version: Number(parsed.version) || (parsed.readChapters || parsed.watchedEpisodes ? 2 : 1),
    exportedAt: typeof parsed.exportedAt === 'string' ? parsed.exportedAt : null,
    hasManga: detectedMedia === 'manga',
    hasAnime: detectedMedia === 'anime',
    sharedSettings: scopedShared,
    manga: detectedMedia === 'manga' ? section : null,
    anime: detectedMedia === 'anime' ? section : null
  };
}

function buildLegacyExportSettings(media, settings) {
  const m = normalizeMedia(media);
  const mt = settings.mediaThemes?.[m] || settings;
  const cardSize = settings.density === 'S' ? 'compact' : settings.density === 'L' ? 'large' : 'normal';
  const shared = {
    mascot: mt.mascot || settings.mascot,
    capibaraMikan: typeof mt.capibaraMikan === 'boolean' ? mt.capibaraMikan : settings.capibaraMikan,
    colorScheme: mt.colorScheme || settings.colorScheme,
    typography: settings.font,
    font: settings.font,
    cardSize,
    density: settings.density,
    animatedCovers: settings.animatedCovers,
    alertsEnabled: settings.alertsEnabled,
    checkIntervalMinutes: settings.checkIntervalMinutes,
    desktopNotifications: settings.desktopNotifications
  };
  if (media === 'anime') {
    return {
      ...shared,
      autoMarkWatched: settings.autoMarkWatched,
      autoMarkDelaySeconds: settings.autoMarkDelay,
      autoMarkDelay: settings.autoMarkDelay,
      sandboxExternalServers: settings.sandboxGlobal,
      sandboxGlobal: settings.sandboxGlobal,
      preferredLang: settings.preferredLang,
      cinemaMode: settings.cinemaDefault,
      cinemaDefault: settings.cinemaDefault,
      groupRecentEpisodes: settings.groupRecentEpisodes
    };
  }
  return {
    ...shared,
    readerMode: settings.readerMode,
    readerWidth: settings.readerWidth,
    dataSaver: settings.dataSaver,
    mangadexLangs: settings.mangadexLangs,
    manhwawebIncludeNsfw: settings.manhwawebIncludeNsfw
  };
}

export async function exportBackupData(scope = 'both') {
  const settings = await getSettings();
  const exportedAt = new Date().toISOString();

  if (scope === 'manga') {
    const [library, readChapters, readingHistory, chapterPositions] = await Promise.all([
      getLibrary('manga'),
      getProgressMap('manga'),
      getHistory('manga'),
      getRaw(MEDIA_CONFIG.manga.storageKeys.positions, {})
    ]);
    return JSON.stringify(
      {
        app: 'AnimalReader',
        version: 2,
        exportedAt,
        library,
        readChapters,
        settings: buildLegacyExportSettings('manga', settings),
        readingHistory,
        chapterPositions
      },
      null,
      2
    );
  }

  if (scope === 'anime') {
    const [library, watchedEpisodes, watchHistory, preferredServers] = await Promise.all([
      getLibrary('anime'),
      getProgressMap('anime'),
      getHistory('anime'),
      getRaw(MEDIA_CONFIG.anime.storageKeys.preferredServers, {})
    ]);
    return JSON.stringify(
      {
        app: 'AnimalViewer',
        version: 2,
        exportedAt,
        library,
        watchedEpisodes,
        settings: buildLegacyExportSettings('anime', settings),
        watchHistory,
        preferredServers
      },
      null,
      2
    );
  }

  const [
    mangaLib,
    mangaProgress,
    mangaHistory,
    mangaPositions,
    animeLib,
    animeProgress,
    animeHistory,
    animeServers
  ] = await Promise.all([
    getLibrary('manga'),
    getProgressMap('manga'),
    getHistory('manga'),
    getRaw(MEDIA_CONFIG.manga.storageKeys.positions, {}),
    getLibrary('anime'),
    getProgressMap('anime'),
    getHistory('anime'),
    getRaw(MEDIA_CONFIG.anime.storageKeys.preferredServers, {})
  ]);

  return JSON.stringify(
    {
      app: 'AnImal',
      version: 3,
      exportedAt,
      sharedSettings: pickKeys(settings, SHARED_SETTING_KEYS),
      manga: {
        library: mangaLib,
        readChapters: mangaProgress,
        readingHistory: mangaHistory,
        chapterPositions: mangaPositions,
        settings: pickKeys(settings, MANGA_SETTING_KEYS)
      },
      anime: {
        library: animeLib,
        watchedEpisodes: animeProgress,
        watchHistory: animeHistory,
        preferredServers: animeServers,
        settings: pickKeys(settings, ANIME_SETTING_KEYS)
      }
    },
    null,
    2
  );
}

function resolveImportSections({ scope = 'both', unifiedPayload = null, mangaPayload = null, animePayload = null } = {}) {
  const parsedUnified = unifiedPayload ? parseBackupPayload(unifiedPayload) : null;
  const parsedManga = mangaPayload ? parseBackupPayload(mangaPayload, 'manga') : null;
  const parsedAnime = animePayload ? parseBackupPayload(animePayload, 'anime') : null;

  const includeManga = scope === 'manga' || scope === 'both';
  const includeAnime = scope === 'anime' || scope === 'both';

  const mangaSection = includeManga ? parsedManga?.manga || parsedUnified?.manga || null : null;
  const animeSection = includeAnime ? parsedAnime?.anime || parsedUnified?.anime || null : null;

  const mergedMediaThemes = {
    ...(parsedUnified?.sharedSettings?.mediaThemes || {}),
    ...(includeManga && parsedManga?.sharedSettings?.mediaThemes ? parsedManga.sharedSettings.mediaThemes : {}),
    ...(includeAnime && parsedAnime?.sharedSettings?.mediaThemes ? parsedAnime.sharedSettings.mediaThemes : {})
  };

  const sharedSettings = {
    ...(parsedUnified?.sharedSettings || {}),
    ...(includeManga && parsedManga?.sharedSettings ? parsedManga.sharedSettings : {}),
    ...(includeAnime && parsedAnime?.sharedSettings ? parsedAnime.sharedSettings : {}),
    ...(Object.keys(mergedMediaThemes).length > 0 ? { mediaThemes: mergedMediaThemes } : {})
  };

  return { mangaSection, animeSection, sharedSettings };
}

function planMediaImport(media, existingLib, section, strategy) {
  const m = normalizeMedia(media);
  const incomingEntries = Object.entries(section.library || {}).map(([k, v]) =>
    normalizeEntry(m, k, v)
  );

  if (strategy === 'replace') {
    return {
      added: incomingEntries.length,
      updated: 0,
      removed: Object.keys(existingLib || {}).length,
      historyCount: (m === 'anime' ? section.watchHistory : section.readingHistory)?.length || 0
    };
  }

  let added = 0;
  let updated = 0;
  const workingLib = { ...existingLib };

  for (const incoming of incomingEntries) {
    let matched = workingLib[incoming.key] || null;
    if (!matched) {
      for (const s of incoming.sources || []) {
        const found = findLibraryEntry(workingLib, {
          sourceId: s.sourceId,
          id: s.id,
          title: incoming.title,
          altTitles: incoming.altTitles
        });
        if (found?.entry) {
          matched = found.entry;
          break;
        }
      }
    }
    if (matched) {
      updated++;
    } else {
      added++;
      workingLib[incoming.key] = incoming;
    }
  }

  return {
    added,
    updated,
    removed: 0,
    historyCount: (m === 'anime' ? section.watchHistory : section.readingHistory)?.length || 0
  };
}

export async function previewBackupImport({
  scope = 'both',
  strategy = 'merge',
  unifiedPayload = null,
  mangaPayload = null,
  animePayload = null
} = {}) {
  const { mangaSection, animeSection } = resolveImportSections({
    scope,
    unifiedPayload,
    mangaPayload,
    animePayload
  });

  const [existingManga, existingAnime] = await Promise.all([
    mangaSection ? getLibrary('manga') : Promise.resolve({}),
    animeSection ? getLibrary('anime') : Promise.resolve({})
  ]);

  const mangaPlan = mangaSection
    ? planMediaImport('manga', existingManga, mangaSection, strategy)
    : { added: 0, updated: 0, removed: 0, historyCount: 0 };
  const animePlan = animeSection
    ? planMediaImport('anime', existingAnime, animeSection, strategy)
    : { added: 0, updated: 0, removed: 0, historyCount: 0 };

  return {
    scope,
    strategy,
    hasManga: Boolean(mangaSection),
    hasAnime: Boolean(animeSection),
    addedManga: mangaPlan.added,
    updatedManga: mangaPlan.updated,
    removedManga: mangaPlan.removed,
    addedAnime: animePlan.added,
    updatedAnime: animePlan.updated,
    removedAnime: animePlan.removed,
    historyCount: mangaPlan.historyCount + animePlan.historyCount
  };
}

function syncEntriesLastChapterFromProgress(lib, progressMap) {
  if (!lib || !progressMap) return;
  for (const entry of Object.values(lib)) {
    if (!entry || entry.externalOnly) continue;
    const tokens = new Set(progressMap[entry.key] || []);
    for (const s of entry.sources || []) {
      const sk = makeItemKey(s.sourceId, s.id);
      for (const tok of progressMap[sk] || []) tokens.add(tok);
    }
    const highest = computeHighestConsumedNumber(tokens);
    if (highest !== null) {
      const prev = parseFloat(entry.lastChapter);
      if (!Number.isFinite(prev) || highest > prev) {
        entry.lastChapter = String(highest);
      }
    }
  }
}

async function applyMediaImport(media, section, strategy) {
  const m = normalizeMedia(media);
  const keys = getMediaConfig(m).storageKeys;
  const incomingProgress = m === 'anime' ? section.watchedEpisodes || {} : section.readChapters || {};
  const incomingHistory = m === 'anime' ? section.watchHistory || [] : section.readingHistory || [];

  if (strategy === 'replace') {
    const cleanLib = {};
    for (const [k, v] of Object.entries(section.library || {})) {
      cleanLib[k] = normalizeEntry(m, k, v);
    }
    syncEntriesLastChapterFromProgress(cleanLib, incomingProgress);
    await setRaw(keys.progress, incomingProgress);
    await setRaw(keys.library, cleanLib);
    const finalLib = await consolidateLibraryMap(m, cleanLib, true);
    await setRaw(keys.history, incomingHistory.slice(0, 80));

    if (m === 'manga') {
      await setRaw(keys.positions, section.chapterPositions || {});
    } else {
      await setRaw(keys.preferredServers, section.preferredServers || {});
    }

    return {
      added: Object.keys(finalLib).length,
      updated: 0,
      historyCount: incomingHistory.length
    };
  }

  // Merge strategy
  const existingLib = await getLibrary(m);
  const existingProgress = await getProgressMap(m);
  const nextProgress = {};
  for (const [k, arr] of Object.entries(existingProgress)) {
    nextProgress[k] = Array.isArray(arr) ? [...arr] : [];
  }

  const keyRemap = new Map();
  let added = 0;
  let updated = 0;

  for (const [rawKey, rawEntry] of Object.entries(section.library || {})) {
    const incoming = normalizeEntry(m, rawKey, rawEntry);
    let target = existingLib[incoming.key] || null;

    if (!target) {
      for (const s of incoming.sources || []) {
        const found = findLibraryEntry(existingLib, {
          sourceId: s.sourceId,
          id: s.id,
          title: incoming.title,
          altTitles: incoming.altTitles
        });
        if (found?.entry) {
          target = found.entry;
          break;
        }
      }
    }

    if (target) {
      const merged = mergeTwoEntries(m, target, incoming);
      existingLib[merged.key] = merged;
      if (incoming.key !== merged.key) {
        keyRemap.set(incoming.key, merged.key);
      }
      if (rawKey !== merged.key) {
        keyRemap.set(rawKey, merged.key);
      }
      updated++;
    } else {
      existingLib[incoming.key] = incoming;
      added++;
    }
  }

  for (const [pKey, tokens] of Object.entries(incomingProgress)) {
    const destKey = keyRemap.get(pKey) || pKey;
    const combined = new Set([...(nextProgress[destKey] || []), ...tokens]);
    nextProgress[destKey] = Array.from(combined);
  }

  syncEntriesLastChapterFromProgress(existingLib, nextProgress);
  await setRaw(keys.progress, nextProgress);
  await consolidateLibraryMap(m, existingLib, true);

  // Merge history deduplicated by entryKey + unitNumber
  const existingHistory = await getHistory(m);
  const historyMap = new Map();
  for (const h of [...existingHistory, ...incomingHistory]) {
    const norm = normalizeHistoryEntry(m, h);
    const remappedKey = keyRemap.get(norm.entryKey) || norm.entryKey;
    norm.entryKey = remappedKey;
    const dedupId = `${remappedKey}::${norm.unitNumber}`;
    const prev = historyMap.get(dedupId);
    if (!prev || norm.timestamp > prev.timestamp) {
      historyMap.set(dedupId, norm);
    }
  }
  const mergedHistory = Array.from(historyMap.values())
    .sort((a, b) => b.timestamp - a.timestamp)
    .slice(0, 80);
  await setRaw(keys.history, mergedHistory);

  if (m === 'manga' && section.chapterPositions) {
    const existingPos = await getRaw(keys.positions, {});
    const mergedPos = { ...existingPos };
    for (const [pk, pv] of Object.entries(section.chapterPositions)) {
      if (!mergedPos[pk] || (pv.updatedAt || 0) >= (mergedPos[pk].updatedAt || 0)) {
        mergedPos[pk] = pv;
      }
    }
    const sorted = Object.entries(mergedPos)
      .sort((a, b) => (b[1]?.updatedAt || 0) - (a[1]?.updatedAt || 0))
      .slice(0, 120);
    await setRaw(keys.positions, Object.fromEntries(sorted));
  }

  if (m === 'anime' && section.preferredServers) {
    const existingServers = await getRaw(keys.preferredServers, {});
    await setRaw(keys.preferredServers, { ...existingServers, ...section.preferredServers });
  }

  return {
    added,
    updated,
    historyCount: incomingHistory.length
  };
}

export async function importBackupData({
  scope = 'both',
  strategy = 'merge',
  unifiedPayload = null,
  mangaPayload = null,
  animePayload = null
} = {}) {
  if (!['manga', 'anime', 'both'].includes(scope)) {
    throw new Error(`Scope de importación inválido: ${scope}`);
  }
  if (!['merge', 'replace'].includes(strategy)) {
    throw new Error(`Estrategia de importación inválida: ${strategy}`);
  }

  const { mangaSection, animeSection, sharedSettings } = resolveImportSections({
    scope,
    unifiedPayload,
    mangaPayload,
    animePayload
  });

  if (!mangaSection && !animeSection) {
    throw new Error('No hay datos válidos para el alcance seleccionado');
  }

  let addedManga = 0;
  let updatedManga = 0;
  let addedAnime = 0;
  let updatedAnime = 0;
  let historyCount = 0;

  if (mangaSection) {
    const res = await applyMediaImport('manga', mangaSection, strategy);
    addedManga = res.added;
    updatedManga = res.updated;
    historyCount += res.historyCount;
  }

  if (animeSection) {
    const res = await applyMediaImport('anime', animeSection, strategy);
    addedAnime = res.added;
    updatedAnime = res.updated;
    historyCount += res.historyCount;
  }

  const settingsPatch = {
    ...sharedSettings,
    ...(mangaSection?.settings || {}),
    ...(animeSection?.settings || {})
  };
  if (Object.keys(settingsPatch).length > 0) {
    await saveSettings(settingsPatch);
  }

  return {
    addedManga,
    updatedManga,
    addedAnime,
    updatedAnime,
    historyCount
  };
}
