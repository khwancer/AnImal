import { getMediaConfig, isValidMedia } from './src/domain.js';
import { checkForNewReleases } from './src/checker.js';
import {
  getSettings,
  getLibrary,
  findLibraryEntry,
  markItemConsumed,
  recordHistory,
  getAlertsState,
  markAlertRead
} from './src/storage.js';
import { getSourceForMedia, initSourceRegistry, getTrackerHostForSource } from './src/sources/registry.js';
import { renderMascotImageData, renderMascotPngDataUrl } from './src/mascots.js';

const ALARM_NAME = 'animal_release_check';

async function openOrFocusApp(hash = '') {
  const baseUrl = chrome.runtime.getURL('app.html');
  const cleanHash = hash ? '#' + hash.replace(/^#/, '') : '';
  const targetUrl = baseUrl + cleanHash;
  const tabs = await chrome.tabs.query({ url: baseUrl + '*' });

  if (tabs.length > 0 && tabs[0].id !== undefined) {
    const updateProps = { active: true };
    if (cleanHash) {
      updateProps.url = targetUrl;
    }
    await chrome.tabs.update(tabs[0].id, updateProps);
    if (tabs[0].windowId !== undefined) {
      await chrome.windows.update(tabs[0].windowId, { focused: true });
    }
  } else {
    await chrome.tabs.create({ url: targetUrl });
  }
}

async function updateBadge() {
  try {
    const { alerts } = await getAlertsState();
    const unread = alerts.filter((a) => !a.read).length;
    await chrome.action.setBadgeText({
      text: unread > 0 ? (unread > 99 ? '99+' : String(unread)) : ''
    });
    await chrome.action.setBadgeBackgroundColor({ color: '#22c55e' });
  } catch {
    // Ignore transient startup errors
  }
}

async function syncAlarm() {
  try {
    const s = await getSettings();
    if (s.alertsEnabled === false) {
      await chrome.alarms.clear(ALARM_NAME);
      return;
    }
    const period = Math.max(15, Number(s.checkIntervalMinutes) || 60);
    const existing = await chrome.alarms.get(ALARM_NAME);
    if (!existing || existing.periodInMinutes !== period) {
      await chrome.alarms.create(ALARM_NAME, {
        delayInMinutes: period,
        periodInMinutes: period
      });
    }
  } catch {
    // Ignore if alarms API is unavailable
  }
}

async function syncActionIcon() {
  try {
    const s = await getSettings();
    const imageData = {
      16: renderMascotImageData(s, 16),
      32: renderMascotImageData(s, 32),
      48: renderMascotImageData(s, 48),
      128: renderMascotImageData(s, 128)
    };
    await chrome.action.setIcon({ imageData });
  } catch {
    // Ignore transient startup errors
  }
}

async function getNotificationIconUrl(settings, mediaOverride) {
  try {
    const opts = mediaOverride ? { ...settings, activeMedia: mediaOverride } : settings;
    return await renderMascotPngDataUrl(opts, 128);
  } catch {
    return 'icons/icon128.png';
  }
}

async function notifyDesktop(newAlerts) {
  if (!Array.isArray(newAlerts) || newAlerts.length === 0) return;
  const s = await getSettings();
  if (s.desktopNotifications === false) return;

  if (newAlerts.length === 1) {
    const a = newAlerts[0];
    const cfg = getMediaConfig(a.media);
    const iconUrl = await getNotificationIconUrl(s, cfg.id);
    const num = a.newNumber ?? a.newChapter;
    chrome.notifications.create(
      `animal_entry::${cfg.id}::${encodeURIComponent(a.entryKey)}::${a.id}`,
      {
        type: 'basic',
        iconUrl,
        title: `¡Nuevo ${cfg.unitSingular} en AnImal!`,
        message: `${a.title} — ${cfg.unitShort} ${num} disponible en ${a.sourceName}`
      }
    );
  } else {
    const iconUrl = await getNotificationIconUrl(s);
    const allManga = newAlerts.every((a) => a.media === 'manga');
    const allAnime = newAlerts.every((a) => a.media === 'anime');
    const unitLabel = allManga ? 'capítulos' : allAnime ? 'episodios' : 'estrenos';
    const preview = newAlerts
      .slice(0, 3)
      .map((a) => {
        const cfg = getMediaConfig(a.media);
        return `${a.title} (${cfg.unitShort} ${a.newNumber ?? a.newChapter})`;
      })
      .join(', ');
    const extra = newAlerts.length > 3 ? ` y ${newAlerts.length - 3} más` : '';
    chrome.notifications.create(`animal_alerts::${Date.now()}`, {
      type: 'basic',
      iconUrl,
      title: `¡${newAlerts.length} ${unitLabel} nuevos en AnImal!`,
      message: preview + extra
    });
  }
}

chrome.action.onClicked.addListener(() => {
  openOrFocusApp();
});

chrome.runtime.onInstalled.addListener(async () => {
  await initSourceRegistry({ syncRules: true });
  syncAlarm();
  updateBadge();
  syncActionIcon();
});

chrome.runtime.onStartup.addListener(async () => {
  await initSourceRegistry({ syncRules: true });
  syncAlarm();
  updateBadge();
  syncActionIcon();
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name !== ALARM_NAME) return;
  try {
    await initSourceRegistry();
    const res = await checkForNewReleases({ media: 'both', includeAllStatuses: false });
    await updateBadge();
    await notifyDesktop(res.newAlerts);
  } catch {
    // Next alarm will retry
  }
});

chrome.notifications.onClicked.addListener(async (notifId) => {
  chrome.notifications.clear(notifId);
  if (notifId.startsWith('animal_entry::')) {
    const parts = notifId.split('::');
    const media = isValidMedia(parts[1]) ? parts[1] : 'manga';
    const encodedKey = parts[2];
    const alertId = parts[3];
    if (alertId) {
      await markAlertRead(alertId);
      await updateBadge();
    }
    if (encodedKey) {
      await openOrFocusApp(`/${media}/detail/${encodedKey}`);
      return;
    }
  }
  await openOrFocusApp('/alerts');
});

chrome.storage.onChanged.addListener(async (changes, area) => {
  if (area !== 'local') return;
  if (changes.installedSources) {
    await initSourceRegistry({ syncRules: true });
  }
  if (changes.settings) {
    syncAlarm();
    syncActionIcon();
  }
  if (changes.alertsState) updateBadge();
});

function isExtensionPageSender(sender) {
  return (
    sender?.id === chrome.runtime.id &&
    typeof sender.url === 'string' &&
    sender.url.startsWith(chrome.runtime.getURL(''))
  );
}

function isAllowedTrackerSender(sender, media, sourceId) {
  if (sender?.id !== chrome.runtime.id || typeof sender.url !== 'string') {
    return false;
  }
  const expectedHost = getTrackerHostForSource(media, sourceId);
  if (!expectedHost) return false;
  try {
    const parsed = new URL(sender.url);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.replace(/^www\./, '');
    return host === expectedHost;
  } catch {
    return false;
  }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (sender?.id !== chrome.runtime.id) {
    sendResponse({ ok: false, error: 'Remitente no autorizado' });
    return false;
  }

  if (msg?.type === 'EXTERNAL_CHAPTER_VISITED') {
    if (!msg.mangaId || !msg.chapterNumber) {
      sendResponse({ ok: false, error: 'Datos incompletos' });
      return false;
    }
    (async () => {
      await initSourceRegistry();
      if (!isAllowedTrackerSender(sender, 'manga', msg.sourceId)) {
        sendResponse({ ok: false, error: 'Remitente no autorizado' });
        return;
      }
      const lib = await getLibrary('manga');
      const found = findLibraryEntry(lib, { sourceId: msg.sourceId, id: msg.mangaId });
      if (!found?.entry) {
        sendResponse({ ok: true, tracked: false });
        return;
      }
      const entry = found.entry;
      await markItemConsumed('manga', {
        entryKey: entry.key,
        sourceId: msg.sourceId,
        mangaId: msg.mangaId,
        chapterId: msg.chapterId || msg.chapterNumber,
        chapterNumber: msg.chapterNumber
      });
      const src = getSourceForMedia('manga', msg.sourceId);
      await recordHistory('manga', {
        entryKey: entry.key,
        sourceId: msg.sourceId,
        mangaId: msg.mangaId,
        title: entry.title,
        cover: entry.cover || '',
        chapterNumber: msg.chapterNumber,
        chapterTitle: `Cap. ${msg.chapterNumber}`,
        sourceName: src?.name || msg.sourceId,
        external: true
      });
      sendResponse({ ok: true, tracked: true });
    })().catch(() => sendResponse({ ok: false }));
    return true;
  }

  if (msg?.type === 'EXTERNAL_EPISODE_VISITED') {
    const animeId = msg.animeId;
    const episodeNumber = msg.episodeNumber;
    const episodeId = msg.episodeId || episodeNumber;

    if (!animeId || !episodeNumber) {
      sendResponse({ ok: false, error: 'Datos incompletos' });
      return false;
    }
    (async () => {
      await initSourceRegistry();
      if (!isAllowedTrackerSender(sender, 'anime', msg.sourceId)) {
        sendResponse({ ok: false, error: 'Remitente no autorizado' });
        return;
      }
      const lib = await getLibrary('anime');
      let found = findLibraryEntry(lib, {
        sourceId: msg.sourceId,
        id: animeId,
        title: msg.animeTitle
      });
      if (!found?.entry && msg.fallbackAnimeId) {
        found = findLibraryEntry(lib, {
          sourceId: msg.sourceId,
          id: msg.fallbackAnimeId,
          title: msg.animeTitle
        });
      }
      if (!found?.entry) {
        sendResponse({ ok: true, tracked: false });
        return;
      }
      const entry = found.entry;
      const matchedSource = (entry.sources || []).find((s) => s.sourceId === msg.sourceId);
      const resolvedAnimeId = matchedSource?.id || animeId;

      await markItemConsumed('anime', {
        entryKey: entry.key,
        sourceId: msg.sourceId,
        animeId: resolvedAnimeId,
        episodeId,
        episodeNumber
      });
      const src = getSourceForMedia('anime', msg.sourceId);
      await recordHistory('anime', {
        entryKey: entry.key,
        sourceId: msg.sourceId,
        animeId: resolvedAnimeId,
        title: entry.title,
        cover: entry.cover || '',
        episodeNumber,
        episodeTitle: `Ep. ${episodeNumber}`,
        sourceName: src?.name || msg.sourceId,
        external: true
      });
      sendResponse({ ok: true, tracked: true });
    })().catch(() => sendResponse({ ok: false }));
    return true;
  }

  if (msg?.type === 'SYNC_ACTION_ICON') {
    if (!isExtensionPageSender(sender)) {
      sendResponse({ ok: false, error: 'Remitente no autorizado' });
      return false;
    }
    syncActionIcon()
      .then(() => sendResponse({ ok: true }))
      .catch(() => sendResponse({ ok: false }));
    return true;
  }

  if (msg?.type === 'RUN_RELEASE_CHECK') {
    if (!isExtensionPageSender(sender)) {
      sendResponse({ ok: false, error: 'Remitente no autorizado' });
      return false;
    }
    const media = isValidMedia(msg.media) ? msg.media : 'both';
    const includeAllStatuses = msg.includeAllStatuses !== undefined ? Boolean(msg.includeAllStatuses) : true;
    checkForNewReleases({ media, includeAllStatuses })
      .then(async (res) => {
        await updateBadge();
        await notifyDesktop(res.newAlerts);
        sendResponse({ ok: true, ...res });
      })
      .catch((err) => {
        sendResponse({ ok: false, error: err?.message || 'Error al revisar estrenos' });
      });
    return true;
  }

  if (msg?.type === 'TEST_NOTIFICATION') {
    if (!isExtensionPageSender(sender)) {
      sendResponse({ ok: false, error: 'Remitente no autorizado' });
      return false;
    }
    getSettings()
      .then((s) => getNotificationIconUrl(s))
      .then((iconUrl) => {
        chrome.notifications.create(`animal_test::${Date.now()}`, {
          type: 'basic',
          iconUrl,
          title: 'Alertas de AnImal activas',
          message: 'Revisión automática configurada para mangas y animes. Te avisaremos cuando haya estrenos.'
        });
        sendResponse({ ok: true });
      })
      .catch(() => sendResponse({ ok: false }));
    return true;
  }
});

syncAlarm();
updateBadge();
syncActionIcon();
