import { MEDIA_IDS, getMediaConfig, isValidMedia } from './domain.js';
import { getSourceForMedia } from './sources/registry.js';
import {
  makeItemKey,
  getSettings,
  getLibrary,
  findLibraryEntry,
  batchUpdateLibraryFromCheck,
  addAlerts,
  recordCheckTimestamp
} from './storage.js';

const activeChecks = new Map();

const DEFAULT_HOST_CONCURRENCY = 3;
const DEFAULT_HOST_PACING_MS = 80;

const PLACEHOLDER_CHECKER_TITLES = new Set(['sin titulo', 'untitled', 'unknown', 'desconocido']);

function isRealTitle(raw) {
  const norm = String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return norm.length > 0 && !PLACEHOLDER_CHECKER_TITLES.has(norm);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function runHostQueue(media, sourceId, tasks, settings, resultsMap) {
  const src = getSourceForMedia(media, sourceId);
  if (!src || tasks.length === 0) return;

  const workerCount = Math.min(Number(src.checker?.concurrency) || DEFAULT_HOST_CONCURRENCY, tasks.length);
  const pacingMs = Number(src.checker?.pacingMs) || DEFAULT_HOST_PACING_MS;
  let cursor = 0;

  async function worker() {
    while (true) {
      const idx = cursor++;
      if (idx >= tasks.length) return;
      const task = tasks[idx];

      try {
        let res = null;
        if (media === 'manga') {
          res = src.checkLatest
            ? await src.checkLatest(task.id, { langs: settings.mangadexLangs, hasMeta: task.hasMeta })
            : await src.getMangaDetail(task.id, { langs: settings.mangadexLangs });
        } else {
          res = src.checkLatest
            ? await src.checkLatest(task.id)
            : await src.getAnimeDetail(task.id);
        }
        if (res) {
          resultsMap.set(task.taskKey, res);
        }
      } catch {
        // Ignore individual network or anti-bot errors without blocking other entries
      }

      if (cursor < tasks.length && pacingMs > 0) {
        await sleep(pacingMs);
      }
    }
  }

  await Promise.all(Array.from({ length: workerCount }, () => worker()));
}

function resolveUpdatedEntry(savedLib, fallbackKey, updatedSources, title, altTitles) {
  if (savedLib[fallbackKey]) return savedLib[fallbackKey];
  const ref = updatedSources[0];
  const found = findLibraryEntry(savedLib, {
    sourceId: ref?.sourceId,
    id: ref?.id,
    title,
    altTitles
  });
  return found?.entry || null;
}

async function runMediaCheck(media, settings, { onlyMissing = false, includeAllStatuses = false } = {}) {
  const cfg = getMediaConfig(media);
  const lib = await getLibrary(media);
  const entries = Object.values(lib);

  const tasksBySource = new Map();
  const seenKeys = new Set();

  for (const entry of entries) {
    if (media === 'anime') {
      const watchStatus = entry.readingStatus || 'watching';
      if (!onlyMissing && !includeAllStatuses && watchStatus !== 'watching') {
        continue;
      }
    }

    for (const s of entry.sources || []) {
      if (s.externalOnly || s.sourceId === 'manual') continue;
      if (onlyMissing && s.latestChapter !== undefined) continue;

      const taskKey = makeItemKey(s.sourceId, s.id);
      if (seenKeys.has(taskKey)) continue;
      seenKeys.add(taskKey);

      const hasMeta = Boolean(isRealTitle(s.title) && s.cover && Array.isArray(s.altTitles) && s.altTitles.some(isRealTitle));
      if (!tasksBySource.has(s.sourceId)) {
        tasksBySource.set(s.sourceId, []);
      }
      tasksBySource.get(s.sourceId).push({
        taskKey,
        sourceId: s.sourceId,
        id: s.id,
        hasMeta
      });
    }
  }

  const resultsMap = new Map();
  if (tasksBySource.size > 0) {
    await Promise.all(
      Array.from(tasksBySource.entries()).map(([sourceId, tasks]) =>
        runHostQueue(media, sourceId, tasks, settings, resultsMap)
      )
    );
  }

  const entryUpdates = [];
  const pendingAlerts = [];

  for (const entry of entries) {
    const prevLatest = parseFloat(entry.latestChapter ?? entry.chaptersCount);
    let sourceUpdated = false;

    const updatedSources = (entry.sources || []).map((s) => {
      const taskKey = makeItemKey(s.sourceId, s.id);
      const d = resultsMap.get(taskKey);
      if (!d) return s;

      sourceUpdated = true;
      const nextCount = d.chaptersCount !== undefined ? d.chaptersCount : s.chaptersCount;
      const nextLatest = d.latestChapter !== undefined ? d.latestChapter : s.latestChapter;
      const cleanIncomingAlts = Array.isArray(d.altTitles) ? d.altTitles.filter(isRealTitle) : [];
      const cleanExistingAlts = Array.isArray(s.altTitles) ? s.altTitles.filter(isRealTitle) : [];
      return {
        ...s,
        title: isRealTitle(d.title) ? d.title : s.title,
        altTitles: cleanIncomingAlts.length > 0 ? cleanIncomingAlts : cleanExistingAlts,
        cover: s.cover || d.cover || '',
        chaptersCount: nextCount,
        latestChapter: nextLatest
      };
    });

    if (!sourceUpdated) continue;

    let maxLatest = -1;
    let bestSrc = updatedSources[0];
    for (const s of updatedSources) {
      const raw = s.latestChapter !== undefined ? s.latestChapter : s.chaptersCount;
      const num = parseFloat(raw);
      if (Number.isFinite(num) && num > maxLatest) {
        maxLatest = num;
        bestSrc = s;
      }
    }

    const hasNewRelease =
      !onlyMissing &&
      Number.isFinite(prevLatest) &&
      prevLatest > 0 &&
      maxLatest > 0 &&
      maxLatest > prevLatest;

    entryUpdates.push({
      key: entry.key,
      updatedSources,
      bumpUpdatedAt: hasNewRelease
    });

    if (hasNewRelease) {
      const sourceAdapter = getSourceForMedia(media, bestSrc?.sourceId);
      pendingAlerts.push({
        id: `al_${media}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        media,
        unitShort: cfg.unitShort,
        entryKey: entry.key,
        updatedSources,
        title: entry.title,
        altTitles: entry.altTitles,
        cover: entry.cover || bestSrc?.cover || '',
        prevChapter: prevLatest,
        prevNumber: prevLatest,
        newChapter: maxLatest,
        newNumber: maxLatest,
        sourceId: bestSrc?.sourceId || entry.sourceId,
        sourceName: sourceAdapter?.name || bestSrc?.sourceId || '',
        createdAt: Date.now(),
        read: false
      });
    }
  }

  let newAlerts = [];
  if (entryUpdates.length > 0) {
    const savedLib = await batchUpdateLibraryFromCheck(media, entryUpdates);
    newAlerts = pendingAlerts.map((al) => {
      const resolved = resolveUpdatedEntry(
        savedLib,
        al.entryKey,
        al.updatedSources,
        al.title,
        al.altTitles
      );
      return {
        id: al.id,
        media: al.media,
        unitShort: al.unitShort,
        entryKey: resolved?.key || al.entryKey,
        title: resolved?.title || al.title,
        cover: resolved?.cover || al.cover,
        prevChapter: al.prevChapter,
        prevNumber: al.prevNumber,
        newChapter: al.newChapter,
        newNumber: al.newNumber,
        sourceId: al.sourceId,
        sourceName: al.sourceName,
        createdAt: al.createdAt,
        read: false
      };
    });
  }

  return newAlerts;
}

export async function checkForNewReleases({
  media = 'both',
  onlyMissing = false,
  includeAllStatuses = false
} = {}) {
  const scopeKey = `${media}:${onlyMissing ? 'm' : 'f'}:${includeAllStatuses ? 'a' : 's'}`;
  if (activeChecks.has(scopeKey)) return activeChecks.get(scopeKey);

  const task = (async () => {
    const settings = await getSettings();
    const targetMedias = isValidMedia(media) ? [media] : MEDIA_IDS;

    const results = await Promise.all(
      targetMedias.map((m) => runMediaCheck(m, settings, { onlyMissing, includeAllStatuses }))
    );
    const newAlerts = results.flat();
    const checkedAt = Date.now();

    if (!onlyMissing) {
      if (newAlerts.length > 0) {
        await addAlerts(newAlerts, checkedAt);
      } else {
        await recordCheckTimestamp(checkedAt);
      }
    }

    return { checkedAt, newAlerts };
  })().finally(() => {
    activeChecks.delete(scopeKey);
  });

  activeChecks.set(scopeKey, task);
  return task;
}
