import { getMediaConfig } from '../domain.js';
import {
  MASCOT_LIST,
  getMediaTheme,
  areMediaThemesEqual,
  renderMascotSvg
} from '../mascots.js';
import { getAllSourcesForMedia, getSourceForMedia } from '../sources/registry.js';
import { searchCoverRepos, getCoverRepoMeta } from '../coverSources.js';
import { cacheCover, hydrateSmartCovers, invalidateCoverCacheUrl } from '../covers.js';
import {
  safeHttpUrl,
  saveSettings,
  saveMediaTheme,
  parseBackupPayload,
  previewBackupImport,
  importBackupData,
  exportBackupData,
  upsertLibraryItem,
  updateLibraryEntryMeta,
  saveSourcesToLibrary,
  mergeLibraryEntries,
  markAlertRead,
  markAllAlertsRead,
  clearAlerts
} from '../storage.js';
import {
  escapeHtml,
  formatRelativeTime,
  formatUnitNumber,
  renderSmartCoverHtml
} from './utils.js';

export function openDialogById(id) {
  const dlg = document.getElementById(id);
  if (dlg && !dlg.open) dlg.showModal();
}

export function closeDialogById(id) {
  const dlg = document.getElementById(id);
  if (dlg && dlg.open) dlg.close();
}

export function renderMascotModal(app) {
  const body = document.getElementById('mascot-dialog-body');
  if (!body) return;
  const s = app.state.settings;
  const targetMedia = app.state.mascotModalMedia || app.state.media;
  const otherMedia = targetMedia === 'manga' ? 'anime' : 'manga';
  const targetTheme = getMediaTheme(s, targetMedia);
  const otherTheme = getMediaTheme(s, otherMedia);
  const isDifferent = !areMediaThemesEqual(targetTheme, otherTheme);
  const targetLabel = targetMedia === 'manga' ? 'Mangas' : 'Animes';
  const otherLabel = otherMedia === 'manga' ? 'Mangas' : 'Animes';

  const cardsHtml = MASCOT_LIST.map((m) => {
    const isActive = m.id === targetTheme.mascot;
    const previewSettings = {
      ...s,
      activeMedia: targetMedia,
      mediaThemes: {
        ...s.mediaThemes,
        [targetMedia]: { ...targetTheme, mascot: m.id }
      }
    };
    return `
      <button
        class="mascot-card-btn ${isActive ? 'active' : ''}"
        type="button"
        data-pick-mascot="${escapeHtml(m.id)}"
        aria-pressed="${isActive ? 'true' : 'false'}"
      >
        ${renderMascotSvg(previewSettings, 48, undefined, targetMedia)}
        <span>${escapeHtml(m.name)}</span>
      </button>
    `;
  }).join('');

  const mikanRow =
    targetTheme.mascot === 'capibara'
      ? `
        <label class="toggle-inline">
          <input id="modal-mikan-toggle" type="checkbox" ${targetTheme.capibaraMikan !== false ? 'checked' : ''} />
          <span>Mandarina (Mikan) en la cabeza del Capibara (${targetLabel})</span>
        </label>
      `
      : '';

  body.innerHTML = `
    <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
      <div class="segment-control" role="tablist" aria-label="Medio a personalizar">
        <button class="seg-btn ${targetMedia === 'manga' ? 'active' : ''}" type="button" role="tab" aria-selected="${targetMedia === 'manga' ? 'true' : 'false'}" data-mascot-modal-media="manga">Mangas</button>
        <button class="seg-btn ${targetMedia === 'anime' ? 'active' : ''}" type="button" role="tab" aria-selected="${targetMedia === 'anime' ? 'true' : 'false'}" data-mascot-modal-media="anime">Animes</button>
      </div>
      <div class="segment-control" role="group" aria-label="Modo de color de ${targetLabel}">
        <button class="seg-btn ${targetTheme.colorScheme !== 'light' ? 'active' : ''}" type="button" data-pick-scheme="dark">Oscuro</button>
        <button class="seg-btn ${targetTheme.colorScheme === 'light' ? 'active' : ''}" type="button" data-pick-scheme="light">Claro</button>
      </div>
    </div>
    <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
      <span style="font-size:12px;color:var(--ink-secondary);">${isDifferent ? 'Temas independientes activos (transición de color al cambiar de modo).' : `Editando tema de ${targetLabel}. Puedes elegir uno distinto para ${otherLabel}.`}</span>
      ${isDifferent ? `<button class="btn-ghost btn-sm" type="button" data-copy-theme-to="${otherMedia}">Aplicar también a ${otherLabel}</button>` : ''}
    </div>
    <div class="mascot-grid-3x3">${cardsHtml}</div>
    ${mikanRow}
  `;
}

export function openMascotModal(app, media = null) {
  app.state.mascotModalMedia = media === 'manga' || media === 'anime' ? media : app.state.media;
  renderMascotModal(app);
  openDialogById('mascot-dialog');
}

export function resetImportDraft(app) {
  app.state.importDraft = {
    scope: 'both',
    strategy: 'merge',
    unifiedPayload: null,
    unifiedLabel: '',
    unifiedError: '',
    mangaPayload: null,
    mangaLabel: '',
    mangaError: '',
    animePayload: null,
    animeLabel: '',
    animeError: '',
    preview: null,
    previewError: ''
  };
}

export async function recomputeImportPreview(app) {
  const d = app.state.importDraft;
  d.preview = null;
  d.previewError = '';

  const hasAny = Boolean(d.unifiedPayload || d.mangaPayload || d.animePayload);
  if (!hasAny) {
    renderImportModal(app);
    return;
  }

  try {
    const preview = await previewBackupImport({
      scope: d.scope,
      strategy: d.strategy,
      unifiedPayload: d.unifiedPayload,
      mangaPayload: d.mangaPayload,
      animePayload: d.animePayload
    });

    if (d.scope === 'manga' && !preview.hasManga) {
      d.previewError = 'El archivo seleccionado no contiene una biblioteca de Mangas.';
    } else if (d.scope === 'anime' && !preview.hasAnime) {
      d.previewError = 'El archivo seleccionado no contiene una biblioteca de Animes.';
    } else if (!preview.hasManga && !preview.hasAnime) {
      d.previewError = 'No se detectaron datos válidos para el alcance elegido.';
    } else {
      d.preview = preview;
    }
  } catch (err) {
    d.previewError = err?.message || 'Error al analizar el respaldo.';
  }

  renderImportModal(app);
}

export function renderImportModal(app) {
  const body = document.getElementById('import-dialog-body');
  const confirmBtn = document.getElementById('btn-confirm-import');
  if (!body || !confirmBtn) return;

  const d = app.state.importDraft;

  let fileAreaHtml = '';
  if (d.scope === 'both') {
    fileAreaHtml = `
      <div class="import-drop-zone">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
          <div>
            <strong style="font-size:13px;">Opción A: 1 archivo unificado de AnImal (v3)</strong>
            <div class="file-slot-status ${d.unifiedError ? 'is-error' : ''}">
              ${escapeHtml(d.unifiedError || d.unifiedLabel || 'Ningún archivo seleccionado')}
            </div>
          </div>
          <label class="btn-ghost btn-sm" style="cursor:pointer;">
            Elegir JSON unificado
            <input id="import-file-unified" type="file" accept=".json,application/json" hidden />
          </label>
        </div>

        <div style="text-align:center;font-size:11.5px;color:var(--ink-tertiary);">— o migra tus 2 respaldos heredados por separado —</div>

        <div class="dual-file-slots">
          <div class="file-slot">
            <span class="file-slot-title">Respaldo Mangas (AnimalReader)</span>
            <span class="file-slot-status ${d.mangaError ? 'is-error' : ''}">
              ${escapeHtml(d.mangaError || d.mangaLabel || 'Opcional si usas archivo unificado')}
            </span>
            <label class="btn-ghost btn-sm" style="cursor:pointer;align-self:flex-start;">
              Elegir JSON Mangas
              <input id="import-file-manga" type="file" accept=".json,application/json" hidden />
            </label>
          </div>
          <div class="file-slot">
            <span class="file-slot-title">Respaldo Animes (AnimalViewer)</span>
            <span class="file-slot-status ${d.animeError ? 'is-error' : ''}">
              ${escapeHtml(d.animeError || d.animeLabel || 'Opcional si usas archivo unificado')}
            </span>
            <label class="btn-ghost btn-sm" style="cursor:pointer;align-self:flex-start;">
              Elegir JSON Animes
              <input id="import-file-anime" type="file" accept=".json,application/json" hidden />
            </label>
          </div>
        </div>
      </div>
    `;
  } else {
    const isManga = d.scope === 'manga';
    const label = isManga ? d.mangaLabel || d.unifiedLabel : d.animeLabel || d.unifiedLabel;
    const err = isManga ? d.mangaError || d.unifiedError : d.animeError || d.unifiedError;
    fileAreaHtml = `
      <div class="import-drop-zone">
        <strong style="font-size:13px;">Selecciona un JSON de ${isManga ? 'AnimalReader o AnImal v3' : 'AnimalViewer o AnImal v3'}</strong>
        <div class="file-slot-status ${err ? 'is-error' : ''}">
          ${escapeHtml(err || label || 'Ningún archivo seleccionado')}
        </div>
        <label class="btn-ghost btn-sm" style="cursor:pointer;align-self:flex-start;">
          Elegir archivo JSON
          <input id="import-file-single" type="file" accept=".json,application/json" hidden />
        </label>
      </div>
    `;
  }

  let previewHtml = '';
  if (d.previewError) {
    previewHtml = `
      <div class="import-preview-card" style="border-color:var(--danger);">
        <strong style="color:var(--danger);">No se puede importar</strong>
        <span>${escapeHtml(d.previewError)}</span>
      </div>
    `;
  } else if (d.preview) {
    const p = d.preview;
    const parts = [];
    if (p.hasManga) {
      parts.push(
        `Mangas: +${p.addedManga} nuevos, ${p.updatedManga} actualizados${p.removedManga ? `, ${p.removedManga} reemplazados` : ''}`
      );
    }
    if (p.hasAnime) {
      parts.push(
        `Animes: +${p.addedAnime} nuevos, ${p.updatedAnime} actualizados${p.removedAnime ? `, ${p.removedAnime} reemplazados` : ''}`
      );
    }
    if (p.historyCount > 0) {
      parts.push(`Historial: ${p.historyCount} entradas`);
    }
    previewHtml = `
      <div class="import-preview-card">
        <strong>Vista previa de importación (${d.strategy === 'replace' ? 'Reemplazar' : 'Combinar'})</strong>
        <div class="import-stats-row tabular">${parts.map((x) => `<span>${escapeHtml(x)}</span>`).join('')}</div>
      </div>
    `;
  }

  body.innerHTML = `
    <div class="import-scope-grid" role="radiogroup" aria-label="Qué deseas importar">
      <button class="import-scope-card ${d.scope === 'manga' ? 'active' : ''}" type="button" data-import-scope="manga">
        <strong>Solo Mangas</strong>
        <span>AnimalReader v1/v2 o sección de AnImal</span>
      </button>
      <button class="import-scope-card ${d.scope === 'anime' ? 'active' : ''}" type="button" data-import-scope="anime">
        <strong>Solo Animes</strong>
        <span>AnimalViewer v1/v2 o sección de AnImal</span>
      </button>
      <button class="import-scope-card ${d.scope === 'both' ? 'active' : ''}" type="button" data-import-scope="both">
        <strong>Mangas + Animes</strong>
        <span>1 JSON unificado o 2 JSON heredados</span>
      </button>
    </div>

    ${fileAreaHtml}

    <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
      <span style="font-size:12.5px;color:var(--ink-secondary);">Estrategia</span>
      <div class="segment-control" role="group" aria-label="Estrategia de importación">
        <button class="seg-btn ${d.strategy === 'merge' ? 'active' : ''}" type="button" data-import-strategy="merge">Combinar (Recomendado)</button>
        <button class="seg-btn ${d.strategy === 'replace' ? 'active' : ''}" type="button" data-import-strategy="replace">Reemplazar</button>
      </div>
    </div>

    ${previewHtml}
  `;

  confirmBtn.disabled = !d.preview;
}

export function openImportModal(app, initialScope = 'both') {
  resetImportDraft(app);
  app.state.importDraft.scope = initialScope;
  renderImportModal(app);
  openDialogById('import-dialog');
}

export async function handleImportFileSelection(app, slot, file) {
  if (!file) return;
  const d = app.state.importDraft;
  const text = await file.text();

  try {
    const fallback = slot === 'manga' ? 'manga' : slot === 'anime' ? 'anime' : null;
    const parsed = parseBackupPayload(text, fallback);

    if (slot === 'unified') {
      d.unifiedPayload = parsed;
      d.unifiedLabel = `${file.name} (${parsed.format})`;
      d.unifiedError = '';
      d.mangaPayload = null;
      d.mangaLabel = '';
      d.animePayload = null;
      d.animeLabel = '';
    } else if (slot === 'manga') {
      if (!parsed.hasManga) throw new Error('Este JSON no contiene biblioteca de Mangas.');
      d.mangaPayload = parsed;
      d.mangaLabel = `${file.name} (${Object.keys(parsed.manga?.library || {}).length} obras)`;
      d.mangaError = '';
      d.unifiedPayload = null;
      d.unifiedLabel = '';
    } else if (slot === 'anime') {
      if (!parsed.hasAnime) throw new Error('Este JSON no contiene biblioteca de Animes.');
      d.animePayload = parsed;
      d.animeLabel = `${file.name} (${Object.keys(parsed.anime?.library || {}).length} obras)`;
      d.animeError = '';
      d.unifiedPayload = null;
      d.unifiedLabel = '';
    } else if (slot === 'single') {
      d.unifiedPayload = parsed;
      d.unifiedLabel = `${file.name} (${parsed.format})`;
      d.unifiedError = '';
      d.mangaPayload = null;
      d.animePayload = null;
    }
  } catch (err) {
    const msg = err?.message || 'Archivo JSON inválido';
    if (slot === 'manga') {
      d.mangaPayload = null;
      d.mangaError = msg;
    } else if (slot === 'anime') {
      d.animePayload = null;
      d.animeError = msg;
    } else {
      d.unifiedPayload = null;
      d.unifiedError = msg;
    }
  }

  await recomputeImportPreview(app);
}

export async function confirmBackupImport(app) {
  const d = app.state.importDraft;
  if (!d.preview) return;

  const preSnapshotJson = await exportBackupData('both');

  const res = await importBackupData({
    scope: d.scope,
    strategy: d.strategy,
    unifiedPayload: d.unifiedPayload,
    mangaPayload: d.mangaPayload,
    animePayload: d.animePayload
  });

  closeDialogById('import-dialog');
  await app.reloadAllFromStorage();

  const summary = [];
  if (res.addedManga || res.updatedManga) {
    summary.push(`Mangas: +${res.addedManga} / ${res.updatedManga} act.`);
  }
  if (res.addedAnime || res.updatedAnime) {
    summary.push(`Animes: +${res.addedAnime} / ${res.updatedAnime} act.`);
  }

  app.showSnackbar(`Respaldo importado (${summary.join(' · ') || 'listo'})`, {
    undoLabel: 'Deshacer',
    durationMs: 5500,
    onUndo: async () => {
      await importBackupData({
        scope: 'both',
        strategy: 'replace',
        unifiedPayload: preSnapshotJson
      });
      await app.reloadAllFromStorage();
      app.showSnackbar('Importación deshecha');
    }
  });
}

export function openExternalModal(app, entry = null) {
  const media = entry ? app.state.media : app.state.media;
  const cfg = getMediaConfig(media);

  document.getElementById('external-dialog-title').textContent = entry
    ? 'Editar enlace manual'
    : 'Agregar enlace manual';
  document.getElementById('ext-key').value = entry?.key || '';
  const mediaSel = document.getElementById('ext-media');
  mediaSel.value = media;
  mediaSel.disabled = Boolean(entry);
  document.getElementById('ext-title').value = entry?.title || '';
  document.getElementById('ext-url').value = entry?.url || '';
  document.getElementById('ext-cover').value = entry?.cover || '';
  document.getElementById('ext-current').value = entry?.lastChapter || '0';
  document.getElementById('ext-total').value =
    entry?.latestChapter ?? entry?.chaptersCount ?? '';

  syncExternalModalLabels(media, entry?.readingStatus || cfg.activeStatusKey);
  openDialogById('external-dialog');
}

export function syncExternalModalLabels(media, currentStatus) {
  const cfg = getMediaConfig(media);
  const curLabel = document.getElementById('ext-current-label');
  const statusSel = document.getElementById('ext-status');
  if (curLabel) {
    curLabel.textContent =
      media === 'anime' ? 'Último episodio visto' : 'Último capítulo leído';
  }
  if (statusSel) {
    const activeOpt = statusSel.querySelector('option[value="active"]');
    if (activeOpt) activeOpt.textContent = cfg.activeStatus;
    if (currentStatus) {
      statusSel.value =
        currentStatus === 'reading' || currentStatus === 'watching'
          ? 'active'
          : currentStatus;
    }
  }
}

export async function submitExternalForm(app) {
  const key = document.getElementById('ext-key').value.trim();
  const media = document.getElementById('ext-media').value === 'anime' ? 'anime' : 'manga';
  const cfg = getMediaConfig(media);
  const title = document.getElementById('ext-title').value.trim();
  const rawUrl = document.getElementById('ext-url').value.trim();
  const rawCover = document.getElementById('ext-cover').value.trim();
  const currentVal = document.getElementById('ext-current').value.trim();
  const totalVal = document.getElementById('ext-total').value.trim();
  const rawStatus = document.getElementById('ext-status').value;

  const cleanUrl = safeHttpUrl(rawUrl);
  if (!title || !cleanUrl) {
    app.showSnackbar('Ingresa un título y una URL http/https válida');
    return;
  }

  const readingStatus = rawStatus === 'active' ? cfg.activeStatusKey : rawStatus;
  const totalNum = totalVal ? parseFloat(totalVal) : undefined;
  const cleanCover = safeHttpUrl(rawCover);

  const saved = await upsertLibraryItem(media, {
    ...(key ? { key } : {}),
    title,
    url: cleanUrl,
    cover: cleanCover,
    lastChapter: currentVal || '0',
    chaptersCount: Number.isFinite(totalNum) && totalNum > 0 ? totalNum : undefined,
    latestChapter: Number.isFinite(totalNum) && totalNum > 0 ? totalNum : undefined,
    readingStatus,
    externalOnly: true,
    sourceId: 'manual'
  });

  closeDialogById('external-dialog');
  await app.refreshLibraries(media);
  if (app.state.media !== media) {
    await app.setMedia(media);
  }
  await app.openDetail(saved.key);
  app.showSnackbar(key ? 'Enlace manual actualizado' : 'Enlace manual guardado');
}

export function renderAlertsModal(app) {
  const body = document.getElementById('alerts-dialog-body');
  if (!body) return;
  const filter = app.state.alertsFilter || 'all';
  const allAlerts = app.state.alertsState?.alerts || [];
  const filtered =
    filter === 'all' ? allAlerts : allAlerts.filter((a) => a.media === filter);
  const lastCheck = app.state.alertsState?.lastCheckAt
    ? formatRelativeTime(app.state.alertsState.lastCheckAt)
    : 'Nunca';

  const listHtml =
    filtered.length === 0
      ? `<div class="empty-state" style="margin:18px auto;"><p>Sin alertas de estrenos${filter !== 'all' ? ' en esta categoría' : ''}.</p></div>`
      : filtered
          .map((al) => {
            const cfg = getMediaConfig(al.media);
            const prev = al.prevNumber ?? al.prevChapter ?? '?';
            const next = al.newNumber ?? al.newChapter ?? '?';
            return `
              <button
                class="alert-row ${al.read ? '' : 'unread'}"
                type="button"
                data-open-alert="${escapeHtml(al.id)}"
              >
                <div class="alert-main">
                  <div class="alert-thumb">
                    ${renderSmartCoverHtml({ url: al.cover, title: al.title, persist: true, fallbackLabel: '' })}
                  </div>
                  <div style="min-width:0;">
                    <div style="font-weight:700;font-size:13.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(al.title)}</div>
                    <div style="font-size:12px;color:var(--ink-secondary);">
                      ${escapeHtml(cfg.label)} · ${escapeHtml(cfg.unitShort)} ${escapeHtml(String(prev))} → <strong>${escapeHtml(String(next))}</strong> · ${escapeHtml(al.sourceName || al.sourceId || '')}
                    </div>
                  </div>
                </div>
                <span style="font-size:11.5px;color:var(--ink-tertiary);white-space:nowrap;">${escapeHtml(formatRelativeTime(al.createdAt))}</span>
              </button>
            `;
          })
          .join('');

  body.innerHTML = `
    <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
      <div class="segment-control">
        <button class="seg-btn ${filter === 'all' ? 'active' : ''}" type="button" data-alerts-filter="all">Todas (${allAlerts.length})</button>
        <button class="seg-btn ${filter === 'manga' ? 'active' : ''}" type="button" data-alerts-filter="manga">Mangas</button>
        <button class="seg-btn ${filter === 'anime' ? 'active' : ''}" type="button" data-alerts-filter="anime">Animes</button>
      </div>
      <span style="font-size:12px;color:var(--ink-tertiary);">Última revisión: ${escapeHtml(lastCheck)}</span>
    </div>
    <div style="display:flex;flex-direction:column;gap:8px;">${listHtml}</div>
  `;

  hydrateSmartCovers(body, app.state.settings.animatedCovers || 'static');
}

export function openAlertsModal(app) {
  renderAlertsModal(app);
  openDialogById('alerts-dialog');
}

export async function handleAlertClick(app, alertId) {
  const al = (app.state.alertsState?.alerts || []).find((a) => a.id === alertId);
  if (!al) return;
  app.state.alertsState = await markAlertRead(alertId);
  app.syncAlertsBadge();
  closeDialogById('alerts-dialog');
  if (app.state.media !== al.media) {
    await app.setMedia(al.media);
  }
  app.state.view = 'library';
  await app.openDetail(al.entryKey);
}

export async function handleAlertsMarkAll(app) {
  app.state.alertsState = await markAllAlertsRead();
  app.syncAlertsBadge();
  renderAlertsModal(app);
  app.showSnackbar('Todas las alertas marcadas como leídas');
}

export async function handleAlertsClear(app) {
  app.state.alertsState = await clearAlerts();
  app.syncAlertsBadge();
  renderAlertsModal(app);
  app.showSnackbar('Alertas limpiadas');
}

export async function openCoverPickerModal(app, entryKey) {
  const entry = app.state.libraries.manga?.[entryKey];
  if (!entry) return;
  app.state.coverPicker = {
    entryKey,
    query: entry.title,
    loading: true,
    results: [],
    error: ''
  };
  renderCoverPickerModal(app);
  openDialogById('cover-dialog');
  await runCoverRepoSearch(app, entry.title);
}

export async function runCoverRepoSearch(app, query) {
  const cp = app.state.coverPicker;
  if (!cp) return;
  cp.query = String(query || '').trim();
  cp.loading = true;
  cp.error = '';
  renderCoverPickerModal(app);

  try {
    const results = await searchCoverRepos(cp.query);
    cp.results = results;
  } catch (err) {
    cp.error = err?.message || 'Error al buscar portadas';
    cp.results = [];
  } finally {
    cp.loading = false;
    renderCoverPickerModal(app);
  }
}

export function renderCoverPickerModal(app) {
  const body = document.getElementById('cover-dialog-body');
  const cp = app.state.coverPicker;
  if (!body || !cp) return;
  const entry = app.state.libraries.manga?.[cp.entryKey];

  let resultsHtml = '';
  if (cp.loading) {
    resultsHtml = `<div style="display:flex;align-items:center;gap:10px;padding:12px 0;"><div class="spinner"></div><span>Buscando portadas en AniList, Kitsu y MangaUpdates...</span></div>`;
  } else if (cp.error) {
    resultsHtml = `<p style="color:var(--danger);margin:0;">${escapeHtml(cp.error)}</p>`;
  } else if (cp.results.length === 0) {
    resultsHtml = `<p style="color:var(--ink-secondary);margin:0;">Sin portadas encontradas. Prueba con el título en inglés o japonés.</p>`;
  } else {
    resultsHtml = `
      <div class="hd-covers-grid">
        ${cp.results
          .slice(0, 18)
          .map((item) => {
            const repo = getCoverRepoMeta(item.sourceId);
            const active = entry?.cover === item.cover;
            return `
              <button
                class="hd-cover-option ${active ? 'active' : ''}"
                type="button"
                data-apply-cover="${escapeHtml(item.cover)}"
                title="${escapeHtml(item.title)}"
              >
                <div class="hd-cover-thumb">
                  ${renderSmartCoverHtml({ url: item.cover, title: item.title, persist: false, fallbackLabel: '' })}
                </div>
                <span>${escapeHtml(repo?.name || item.sourceId)} · ${escapeHtml(item.title)}</span>
              </button>
            `;
          })
          .join('')}
      </div>
    `;
  }

  body.innerHTML = `
    <form id="cover-search-form" class="inline-form-row">
      <input id="cover-search-input" type="search" aria-label="Buscar portada en AniList, Kitsu y MangaUpdates" value="${escapeHtml(cp.query)}" placeholder="Buscar título en AniList / Kitsu / MU" />
      <button class="btn-primary btn-sm" type="submit">Buscar</button>
    </form>
    <form id="cover-custom-form" class="inline-form-row">
      <input id="cover-custom-url" type="url" aria-label="URL directa de portada" placeholder="O pega una URL directa de portada (https://...)" />
      <button class="btn-ghost btn-sm" type="submit">Usar URL</button>
    </form>
    ${resultsHtml}
  `;

  hydrateSmartCovers(body, 'static');
}

export async function applySelectedCover(app, rawUrl) {
  const cp = app.state.coverPicker;
  if (!cp) return;
  const clean = safeHttpUrl(rawUrl);
  if (!clean) {
    app.showSnackbar('URL de portada no válida');
    return;
  }
  const entry = app.state.libraries.manga?.[cp.entryKey];
  if (!entry) return;
  const oldCover = entry.cover;
  if (oldCover && oldCover !== clean) {
    await invalidateCoverCacheUrl(oldCover);
  }
  await cacheCover(clean, { needHero: true, persist: true });
  await updateLibraryEntryMeta('manga', cp.entryKey, { cover: clean });
  await app.refreshLibraries('manga');
  closeDialogById('cover-dialog');
  app.renderAll();
  app.showSnackbar('Portada HD actualizada');
}

export async function openLinkModal(app, entryKey) {
  const media = app.state.media;
  const entry = app.state.libraries[media]?.[entryKey];
  if (!entry) return;

  app.state.linkModal = {
    media,
    entryKey,
    query: entry.title,
    loading: true,
    results: [],
    error: ''
  };
  renderLinkModal(app);
  openDialogById('link-dialog');
  await runLinkModalSearch(app, entry.title);
}

export async function runLinkModalSearch(app, query) {
  const lm = app.state.linkModal;
  if (!lm) return;
  lm.query = String(query || '').trim();
  lm.loading = true;
  lm.error = '';
  renderLinkModal(app);

  const sources = getAllSourcesForMedia(lm.media);
  const settled = await Promise.allSettled(
    sources.map((src) =>
      lm.media === 'manga' && src.capabilities?.includeNsfw
        ? src.search(lm.query, { includeNsfw: Boolean(app.state.settings.manhwawebIncludeNsfw) })
        : src.search(lm.query)
    )
  );

  const merged = [];
  settled.forEach((res) => {
    if (res.status === 'fulfilled' && Array.isArray(res.value)) {
      merged.push(...res.value.slice(0, 6));
    }
  });
  lm.results = merged;
  lm.loading = false;
  renderLinkModal(app);
}

export function renderLinkModal(app) {
  const body = document.getElementById('link-dialog-body');
  const lm = app.state.linkModal;
  if (!body || !lm) return;
  const entry = app.state.libraries[lm.media]?.[lm.entryKey];
  if (!entry) return;

  const otherEntries = Object.values(app.state.libraries[lm.media] || {})
    .filter((e) => e.key !== lm.entryKey)
    .slice(0, 20);

  const existingSet = new Set((entry.sources || []).map((s) => `${s.sourceId}:${s.id}`));

  let resultsHtml = '';
  if (lm.loading) {
    resultsHtml = `<div style="display:flex;align-items:center;gap:10px;"><div class="spinner"></div><span>Buscando en fuentes...</span></div>`;
  } else if (lm.results.length === 0) {
    resultsHtml = `<p style="margin:0;color:var(--ink-secondary);font-size:13px;">Sin resultados para "${escapeHtml(lm.query)}".</p>`;
  } else {
    resultsHtml = lm.results
      .map((item, idx) => {
        const src = getSourceForMedia(lm.media, item.sourceId);
        const linked = existingSet.has(`${item.sourceId}:${item.id}`);
        return `
          <div class="link-result-row">
            <div class="link-result-info">
              <div class="alert-thumb">
                ${renderSmartCoverHtml({ url: item.cover, title: item.title, persist: false, fallbackLabel: '' })}
              </div>
              <div style="min-width:0;">
                <div style="font-weight:600;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(item.title)}</div>
                <div style="font-size:11.5px;color:var(--ink-secondary);">${escapeHtml(src?.name || item.sourceId)}${item.chaptersCount ? ` · ${formatUnitNumber(item.chaptersCount)}` : ''}</div>
              </div>
            </div>
            <button
              class="${linked ? 'btn-ghost btn-sm' : 'btn-primary btn-sm'}"
              type="button"
              data-link-result-idx="${idx}"
              ${linked ? 'disabled' : ''}
            >${linked ? 'Vinculada' : '+ Vincular'}</button>
          </div>
        `;
      })
      .join('');
  }

  const mergeHtml =
    otherEntries.length > 0
      ? `
        <div class="field" style="padding-top:10px;border-top:1px solid var(--hairline);">
          <label for="merge-entry-select">O unificar con otra ficha de tu biblioteca</label>
          <div class="inline-form-row">
            <select id="merge-entry-select" class="clean-select" style="flex:1;height:36px;">
              <option value="">Selecciona una obra para fusionar...</option>
              ${otherEntries.map((e) => `<option value="${escapeHtml(e.key)}">${escapeHtml(e.title)}</option>`).join('')}
            </select>
            <button id="btn-merge-entries" class="btn-ghost btn-sm" type="button">Unificar</button>
          </div>
        </div>
      `
      : '';

  body.innerHTML = `
    <form id="link-search-form" class="inline-form-row">
      <input id="link-search-input" type="search" aria-label="Buscar obra en todas las fuentes" value="${escapeHtml(lm.query)}" placeholder="Buscar en todas las fuentes..." />
      <button class="btn-primary btn-sm" type="submit">Buscar</button>
    </form>
    <div style="display:flex;flex-direction:column;gap:8px;">${resultsHtml}</div>
    ${mergeHtml}
  `;

  hydrateSmartCovers(body, 'static');
}

export async function linkSearchResultToEntry(app, idx) {
  const lm = app.state.linkModal;
  if (!lm) return;
  const item = lm.results[idx];
  if (!item) return;
  await saveSourcesToLibrary(lm.media, [item], { title: item.title, cover: item.cover }, { targetKey: lm.entryKey });
  await app.refreshLibraries(lm.media);
  closeDialogById('link-dialog');
  await app.openDetail(lm.entryKey, { forceRefresh: true });
  app.showSnackbar(`Fuente vinculada a la ficha`);
}

export async function mergeWithSelectedEntry(app) {
  const lm = app.state.linkModal;
  const sel = document.getElementById('merge-entry-select');
  if (!lm || !sel || !sel.value) return;
  await mergeLibraryEntries(lm.media, lm.entryKey, sel.value);
  await app.refreshLibraries(lm.media);
  closeDialogById('link-dialog');
  await app.openDetail(lm.entryKey, { forceRefresh: true });
  app.showSnackbar('Fichas unificadas correctamente');
}

export async function syncMascotSettingsAndIcon(app, patch, targetMedia = null) {
  const m = targetMedia || app.state.mascotModalMedia || app.state.media;
  const prevActiveTheme = getMediaTheme(app.state.settings, app.state.media);
  app.state.settings = await saveMediaTheme(m, patch);
  const nextActiveTheme = getMediaTheme(app.state.settings, app.state.media);
  const shouldAnimate = m === app.state.media && !areMediaThemesEqual(prevActiveTheme, nextActiveTheme);
  app.applyThemeAndBrand({ animate: shouldAnimate });
  renderMascotModal(app);
  if (app.state.view === 'settings') {
    app.renderMainOnly();
  }
}
