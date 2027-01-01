import { getMediaConfig, isValidMedia, normalizeMedia } from './domain.js';
import {
  getMediaTheme,
  areMediaThemesEqual,
  resolveMascotTheme,
  renderMascotSvg,
  renderMascotSvgDataUrl,
  hexToRgb
} from './mascots.js';
import {
  DEFAULT_SETTINGS,
  getSettings,
  saveSettings,
  saveMediaTheme,
  getLibrary,
  getHistory,
  getAlertsState,
  findLibraryEntry,
  saveSourcesToLibrary,
  upsertLibraryItem,
  removeLibraryItem,
  updateLibraryEntryMeta,
  unlinkSourceFromEntry,
  markItemConsumed,
  unmarkItemConsumed,
  markUpToNumber,
  unmarkAllForEntry,
  isItemConsumed,
  repairMergedPlaceholderEntries
} from './storage.js';
import { initSourceRegistry, syncRegistryFromInstalledSources, getSourceForMedia } from './sources/registry.js';
import {
  DEFAULT_CATALOG_URL,
  fetchCatalogIndex,
  fetchSourceManifest,
  installSourceManifest,
  toggleInstalledSource,
  removeInstalledSource
} from './sources/catalog.js';
import { hydrateSmartCovers, preloadCoverCache } from './covers.js';
import { checkForNewReleases } from './checker.js';
import { debounce, parseChapterNumber } from './ui/utils.js';
import {
  animatePosterFlip,
  capturePosterRects,
  getFilteredLibrary,
  renderLibraryFilterStrip,
  renderLibraryView,
  spawnExitingPosterGhost
} from './ui/library.js';
import {
  buildUnifiedUnits,
  findNextUnreadGroup,
  flattenBestUnitsDesc,
  loadDetailIntoPane,
  renderDetailPane
} from './ui/detail.js';
import {
  loadExploreData,
  renderExploreFilterStrip,
  renderExploreView
} from './ui/explore.js';
import {
  openMangaStage,
  openAnimeStage,
  renderStageOverlay,
  handleStageInteraction,
  switchAnimePlayerSource,
  navigateMangaSinglePage,
  stopStageTimers,
  toggleFullscreen
} from './ui/stage.js';
import {
  closeDialogById,
  openMascotModal,
  renderMascotModal,
  openImportModal,
  renderImportModal,
  recomputeImportPreview,
  handleImportFileSelection,
  confirmBackupImport,
  openExternalModal,
  syncExternalModalLabels,
  submitExternalForm,
  openAlertsModal,
  renderAlertsModal,
  handleAlertClick,
  handleAlertsMarkAll,
  handleAlertsClear,
  openCoverPickerModal,
  runCoverRepoSearch,
  applySelectedCover,
  openLinkModal,
  runLinkModalSearch,
  linkSearchResultToEntry,
  mergeWithSelectedEntry,
  syncMascotSettingsAndIcon
} from './ui/modals.js';
import {
  renderHistoryFilterStrip,
  renderHistoryView,
  handleClearHistory,
  downloadBackupFile,
  handleClearCoverCache,
  renderSettingsView
} from './ui/settings.js';

const state = {
  media: 'manga',
  view: 'library',
  settings: { ...DEFAULT_SETTINGS },
  libraries: { manga: {}, anime: {} },
  histories: { manga: [], anime: [] },
  alertsState: { alerts: [], lastCheckAt: null },
  alertsFilter: 'all',
  loadingLibrary: true,
  omnibarQuery: '',
  omnibarScope: 'library',
  paneOpen: false,
  paneExpanded: false,
  selectedKey: { manga: null, anime: null },
  filters: {
    manga: { progress: 'all', source: 'all', status: 'all', sort: 'priority' },
    anime: { progress: 'all', source: 'all', status: 'all', sort: 'priority' }
  },
  explore: {
    manga: {
      source: 'all',
      unify: true,
      loading: false,
      searchRaw: [],
      resultsLoaded: false,
      lastQuery: null,
      lastSource: null,
      errors: [],
      loadToken: 0,
      _renderedSearchMap: new Map()
    },
    anime: {
      source: 'all',
      unify: true,
      animeLang: 'all',
      loading: false,
      recentRaw: [],
      recentLoaded: false,
      selectedRecentVariant: {},
      searchRaw: [],
      resultsLoaded: false,
      lastQuery: null,
      lastSource: null,
      errors: [],
      loadToken: 0,
      _renderedRecentMap: new Map(),
      _renderedSearchMap: new Map()
    }
  },
  detail: {
    loadToken: 0,
    media: 'manga',
    entryKey: null,
    previewSources: null,
    details: [],
    errors: [],
    progressSet: new Set(),
    sourceFilter: 'all',
    sortDir: 'desc',
    loading: false,
    revalidating: false
  },
  historyScope: 'active',
  installedSources: {},
  catalog: {
    loading: false,
    loaded: false,
    origin: '',
    baseUrl: '',
    sources: [],
    error: ''
  },
  mascotModalMedia: 'manga',
  themeTransitionTimer: null,
  mascotHopTimer: null,
  paneClearTimer: null,
  animateStagger: false,
  favBurstKey: null,
  stage: null,
  importDraft: null,
  coverPicker: null,
  linkModal: null,
  checkingReleases: false,
  snackbarTimer: null,
  undoCallback: null
};

const dom = {
  shell: document.getElementById('hub-shell'),
  favicon: document.getElementById('app-favicon'),
  mascotBtn: document.getElementById('btn-mascot-picker'),
  mobileMascotBtn: document.getElementById('btn-mobile-mascot'),
  viewTitle: document.getElementById('view-title'),
  mediaPillTag: document.getElementById('media-pill-tag'),
  viewCount: document.getElementById('view-count'),
  omnibarForm: document.getElementById('omnibar-form'),
  omnibarInput: document.getElementById('omnibar-input'),
  densityGroup: document.getElementById('density-group'),
  btnRefresh: document.getElementById('btn-refresh'),
  btnRefreshLabel: document.getElementById('btn-refresh-label'),
  filterStrip: document.getElementById('filter-strip'),
  canvasScroll: document.getElementById('canvas-scroll'),
  detailPane: document.getElementById('detail-pane'),
  paneScroll: document.getElementById('pane-scroll'),
  alertsBadge: document.getElementById('alerts-badge'),
  themeIconSvg: document.getElementById('theme-icon-svg'),
  snackbar: document.getElementById('snackbar')
};

function sendRuntimeMessage(msg) {
  if (typeof chrome !== 'undefined' && chrome?.runtime?.sendMessage) {
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage(msg, (res) => {
          resolve(res || { ok: false });
        });
      } catch {
        resolve({ ok: false });
      }
    });
  }
  return Promise.resolve({ ok: false });
}

function rgbaFromHex(hex, alpha) {
  const { r, g, b } = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

const app = {
  state,

  getMotionLevel() {
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return 'off';
    }
    return state.settings.motionLevel || 'full';
  },

  animateMascotHop() {
    if (this.getMotionLevel() !== 'full') return;
    const btns = [dom.mascotBtn, dom.mobileMascotBtn].filter(Boolean);
    if (state.mascotHopTimer) clearTimeout(state.mascotHopTimer);
    for (const b of btns) {
      b.classList.remove('mascot-hop');
      void b.offsetWidth;
      b.classList.add('mascot-hop');
    }
    state.mascotHopTimer = setTimeout(() => {
      for (const b of btns) b.classList.remove('mascot-hop');
      state.mascotHopTimer = null;
    }, 440);
  },

  runThemeChangeTransition(originEl, applyUpdates) {
    const level = this.getMotionLevel();
    if (level === 'off') {
      applyUpdates();
      return;
    }
    if (level === 'full' && typeof document.startViewTransition === 'function') {
      const rect = originEl?.getBoundingClientRect?.();
      const x = rect && rect.width > 0 ? rect.left + rect.width / 2 : 38;
      const y = rect && rect.height > 0 ? rect.top + rect.height / 2 : 120;
      const maxR = Math.hypot(
        Math.max(x, window.innerWidth - x),
        Math.max(y, window.innerHeight - y)
      );
      const vt = document.startViewTransition(() => {
        applyUpdates();
      });
      vt.ready
        .then(() => {
          document.documentElement.animate(
            {
              clipPath: [
                `circle(0px at ${x}px ${y}px)`,
                `circle(${Math.ceil(maxR)}px at ${x}px ${y}px)`
              ]
            },
            {
              duration: 460,
              easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
              pseudoElement: '::view-transition-new(root)'
            }
          );
        })
        .catch(() => {});
      return;
    }
    this.triggerThemeTransition();
    applyUpdates();
  },

  triggerThemeTransition() {
    if (this.getMotionLevel() === 'off') return;
    const root = document.documentElement;
    if (state.themeTransitionTimer) {
      clearTimeout(state.themeTransitionTimer);
      state.themeTransitionTimer = null;
    }
    root.classList.remove('theme-transitioning');
    void root.offsetWidth;
    root.classList.add('theme-transitioning');
    state.themeTransitionTimer = setTimeout(() => {
      root.classList.remove('theme-transitioning');
      state.themeTransitionTimer = null;
    }, 460);
  },

  applyThemeAndBrand({ animate = false, originEl = null } = {}) {
    const applyTokens = () => {
      const s = state.settings;
      const media = normalizeMedia(state.media);
      const mediaTheme = getMediaTheme(s, media);
      const scheme = mediaTheme.colorScheme;
      const theme = resolveMascotTheme(s, media);

      const root = document.documentElement;
      root.setAttribute('data-theme', scheme);
      root.setAttribute('data-media', media);
      root.setAttribute('data-font', s.font || 'modern');
      root.setAttribute('data-motion', s.motionLevel || 'full');

      root.style.setProperty('--canvas', theme.bg);
      root.style.setProperty('--surface-pane', theme.surface);
      root.style.setProperty('--surface-elevated', theme.surface2);
      root.style.setProperty('--surface-rail', rgbaFromHex(theme.surface, scheme === 'light' ? 0.92 : 0.88));
      root.style.setProperty('--ink-primary', theme.text);
      root.style.setProperty('--ink-secondary', theme.muted);
      root.style.setProperty('--accent', theme.accent);
      root.style.setProperty('--accent-hover', theme.accentHover);
      root.style.setProperty('--accent-ink', theme.accentInk);
      root.style.setProperty('--accent-text', theme.accentText);
      root.style.setProperty('--accent-soft', theme.accentSoft);
      root.style.setProperty('--accent-glow', theme.accentGlow);
      root.style.setProperty('--status-done', theme.statusUnread);
      root.style.setProperty('--status-unread', theme.statusUnread || '#4ade80');
      root.style.setProperty('--status-caught-up', theme.statusCaughtUp || '#ef4444');
      root.style.setProperty(
        '--pane-backdrop-fade',
        `linear-gradient(180deg, ${rgbaFromHex(theme.surface, 0.28)} 0%, ${rgbaFromHex(theme.surface, 0.9)} 65%, ${theme.surface} 100%)`
      );

      const svgDesktop = renderMascotSvg({ ...s, activeMedia: media }, 40, undefined, media);
      const svgMobile = renderMascotSvg({ ...s, activeMedia: media }, 34, undefined, media);
      if (dom.mascotBtn) dom.mascotBtn.innerHTML = svgDesktop;
      if (dom.mobileMascotBtn) dom.mobileMascotBtn.innerHTML = svgMobile;

      if (dom.favicon) {
        dom.favicon.href = renderMascotSvgDataUrl({ ...s, activeMedia: media }, undefined, media);
      }

      if (dom.themeIconSvg) {
        dom.themeIconSvg.innerHTML =
          scheme === 'light'
            ? '<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>'
            : '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"/>';
      }

      document.querySelectorAll('[data-set-media]').forEach((btn) => {
        const active = btn.dataset.setMedia === media;
        btn.classList.toggle('active', active);
        if (btn.getAttribute('role') === 'radio') {
          btn.setAttribute('aria-checked', active ? 'true' : 'false');
        }
      });

      sendRuntimeMessage({ type: 'SYNC_ACTION_ICON' });
    };

    if (animate) {
      this.runThemeChangeTransition(originEl, applyTokens);
    } else {
      applyTokens();
    }
  },

  syncAlertsBadge() {
    if (!dom.alertsBadge) return;
    const unread = (state.alertsState?.alerts || []).filter((a) => !a.read).length;
    dom.alertsBadge.textContent = unread > 99 ? '99+' : String(unread);
    dom.alertsBadge.classList.toggle('hidden', unread === 0);
  },

  syncHash() {
    const media = state.media;
    const view = state.view;
    let nextHash = `#/${media}/${view}`;
    if (state.paneOpen && state.detail.entryKey && state.detail.media === media && view === 'library') {
      nextHash = `#/${media}/detail/${encodeURIComponent(state.detail.entryKey)}`;
    }
    if (window.location.hash !== nextHash) {
      history.replaceState(null, '', nextHash);
    }
  },

  syncShellPaneClasses() {
    if (!dom.shell) return;
    dom.shell.classList.toggle('pane-closed', !state.paneOpen);
    dom.shell.classList.toggle('pane-expanded', Boolean(state.paneOpen && state.paneExpanded));
    if (dom.detailPane) dom.detailPane.inert = !state.paneOpen;
  },

  cancelPaneClear() {
    if (state.paneClearTimer) {
      clearTimeout(state.paneClearTimer);
      state.paneClearTimer = null;
    }
  },

  schedulePaneClear() {
    this.cancelPaneClear();
    if (this.getMotionLevel() === 'off') {
      dom.paneScroll.innerHTML = '';
      return;
    }
    if (!dom.paneScroll.innerHTML) return;
    state.paneClearTimer = setTimeout(() => {
      state.paneClearTimer = null;
      if (!state.paneOpen) {
        dom.paneScroll.innerHTML = '';
      }
    }, 300);
  },

  syncHeaderChrome() {
    const cfg = getMediaConfig(state.media);
    const titles = {
      library: 'Biblioteca',
      explore: 'Explorar',
      history: 'Historial',
      settings: 'Ajustes'
    };
    if (dom.viewTitle) dom.viewTitle.textContent = titles[state.view] || 'Biblioteca';
    if (dom.mediaPillTag) dom.mediaPillTag.textContent = cfg.label;

    if (dom.viewCount) {
      if (state.view === 'library') {
        const count = getFilteredLibrary(state).length;
        dom.viewCount.textContent = `${count} ${count === 1 ? 'obra' : 'obras'}`;
      } else if (state.view === 'history') {
        const count =
          state.historyScope === 'both'
            ? (state.histories.manga?.length || 0) + (state.histories.anime?.length || 0)
            : state.histories[state.media]?.length || 0;
        dom.viewCount.textContent = `${count} recientes`;
      } else {
        dom.viewCount.textContent = '';
      }
    }

    document.querySelectorAll('[data-nav]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.nav === state.view);
    });

    document.querySelectorAll('[data-scope]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.scope === state.omnibarScope);
    });

    if (dom.densityGroup) {
      const showDensity = state.view === 'library' || state.view === 'explore';
      dom.densityGroup.classList.toggle('hidden', !showDensity);
      dom.densityGroup.querySelectorAll('[data-density]').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.density === (state.settings.density || 'M'));
      });
    }

    if (dom.btnRefresh && dom.btnRefreshLabel) {
      dom.btnRefresh.disabled = state.checkingReleases;
      dom.btnRefreshLabel.textContent = state.checkingReleases
        ? 'Revisando…'
        : state.view === 'explore'
          ? 'Recargar'
          : 'Actualizar';
    }
  },

  renderMainOnly() {
    const shouldFlip =
      state.view === 'library' &&
      !state.animateStagger &&
      this.getMotionLevel() !== 'off' &&
      dom.canvasScroll?.dataset.gridMedia === state.media &&
      Boolean(dom.canvasScroll.querySelector('.poster-grid .poster-item[data-entry-key]'));
    const prevRects = shouldFlip ? capturePosterRects(dom.canvasScroll) : null;

    this.syncHeaderChrome();
    this.syncShellPaneClasses();

    if (state.view === 'library') {
      renderLibraryFilterStrip(state, dom.filterStrip);
      renderLibraryView(state, dom.canvasScroll);
    } else if (state.view === 'explore') {
      renderExploreFilterStrip(state, dom.filterStrip);
      renderExploreView(state, dom.canvasScroll);
    } else if (state.view === 'history') {
      renderHistoryFilterStrip(state, dom.filterStrip);
      renderHistoryView(state, dom.canvasScroll);
    } else if (state.view === 'settings') {
      dom.filterStrip.innerHTML = '';
      renderSettingsView(state, dom.canvasScroll);
    }

    if (dom.canvasScroll) {
      dom.canvasScroll.dataset.gridMedia = state.view === 'library' ? state.media : '';
    }
    hydrateSmartCovers(dom.canvasScroll, state.settings.animatedCovers || 'static');
    if (prevRects && prevRects.size > 0) {
      animatePosterFlip(dom.canvasScroll, prevRects);
    }
    state.animateStagger = false;
    state.favBurstKey = null;
    this.syncHash();
  },

  renderDetailOnly() {
    this.syncShellPaneClasses();
    if (!state.paneOpen) {
      if (this.getMotionLevel() === 'off') {
        this.cancelPaneClear();
        dom.paneScroll.innerHTML = '';
      }
      return;
    }
    this.cancelPaneClear();
    renderDetailPane(state, dom.paneScroll);
    hydrateSmartCovers(dom.paneScroll, state.settings.animatedCovers || 'static');
    this.syncHash();
  },

  renderAll() {
    this.renderMainOnly();
    this.renderDetailOnly();
    this.syncAlertsBadge();
  },

  showSnackbar(message, { undoLabel = '', onUndo = null, durationMs = 3400 } = {}) {
    clearTimeout(state.snackbarTimer);
    state.undoCallback = onUndo;
    if (!dom.snackbar) return;
    dom.snackbar.innerHTML = '';
    const span = document.createElement('span');
    span.textContent = message;
    dom.snackbar.appendChild(span);

    if (undoLabel && typeof onUndo === 'function') {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'snackbar-undo';
      btn.textContent = undoLabel;
      btn.addEventListener('click', async () => {
        clearTimeout(state.snackbarTimer);
        dom.snackbar.classList.add('hidden');
        const cb = state.undoCallback;
        state.undoCallback = null;
        if (cb) await cb();
      });
      dom.snackbar.appendChild(btn);
    }

    dom.snackbar.style.setProperty('--snackbar-ms', `${durationMs}ms`);
    dom.snackbar.classList.remove('hidden', 'snackbar-enter');
    void dom.snackbar.offsetWidth;
    dom.snackbar.classList.add('snackbar-enter');
    state.snackbarTimer = setTimeout(() => {
      dom.snackbar.classList.add('hidden');
      dom.snackbar.classList.remove('snackbar-enter');
      state.undoCallback = null;
    }, durationMs);
  },

  async refreshLibraries(scope = 'both') {
    if (scope === 'manga' || scope === 'both') {
      state.libraries.manga = await getLibrary('manga');
      state.histories.manga = await getHistory('manga');
    }
    if (scope === 'anime' || scope === 'both') {
      state.libraries.anime = await getLibrary('anime');
      state.histories.anime = await getHistory('anime');
    }
  },

  async reloadAllFromStorage() {
    const [settings, mangaLib, animeLib, mangaHist, animeHist, alertsState, installedSources] = await Promise.all([
      getSettings(),
      getLibrary('manga'),
      getLibrary('anime'),
      getHistory('manga'),
      getHistory('anime'),
      getAlertsState(),
      initSourceRegistry({ syncRules: true })
    ]);

    state.settings = settings;
    state.media = normalizeMedia(settings.activeMedia);
    state.libraries = { manga: mangaLib, anime: animeLib };
    state.histories = { manga: mangaHist, anime: animeHist };
    state.alertsState = alertsState;
    state.installedSources = installedSources || {};
    state.loadingLibrary = false;

    const allCovers = [
      ...Object.values(mangaLib).map((e) => e.cover),
      ...Object.values(animeLib).map((e) => e.cover)
    ].filter(Boolean);
    await preloadCoverCache(allCovers);

    this.applyThemeAndBrand();
    this.renderAll();
  },

  resetExploreCache() {
    for (const m of ['manga', 'anime']) {
      state.explore[m].recentLoaded = false;
      state.explore[m].resultsLoaded = false;
      state.explore[m].lastQuery = null;
      state.explore[m].lastSource = null;
      state.explore[m].recentRaw = [];
      state.explore[m].searchRaw = [];
      state.explore[m].source = 'all';
    }
  },

  async refreshCatalog({ force = false } = {}) {
    if (state.catalog.loading) return;
    if (!force && state.catalog.loaded) return;
    state.catalog.loading = true;
    state.catalog.error = '';
    if (state.view === 'settings') this.renderMainOnly();
    try {
      const url = state.settings.catalogUrl || DEFAULT_CATALOG_URL;
      const res = await fetchCatalogIndex(url);
      state.catalog = {
        loading: false,
        loaded: true,
        origin: res.origin,
        baseUrl: res.baseUrl,
        sources: res.sources,
        error: ''
      };
    } catch (err) {
      state.catalog = {
        ...state.catalog,
        loading: false,
        loaded: true,
        error: err?.message || 'No se pudo cargar el catálogo.'
      };
    }
    if (state.view === 'settings') this.renderMainOnly();
  },

  async setMedia(nextMedia, originEl = null) {
    const m = normalizeMedia(nextMedia);
    if (state.media === m) return;
    const prevTheme = getMediaTheme(state.settings, state.media);
    const nextTheme = getMediaTheme(state.settings, m);
    const shouldAnimate = !areMediaThemesEqual(prevTheme, nextTheme);
    state.media = m;
    state.paneOpen = false;
    state.paneExpanded = false;
    this.schedulePaneClear();
    state.settings = await saveSettings({ activeMedia: m });

    const commitSwitch = () => {
      state.animateStagger = this.getMotionLevel() === 'full';
      this.applyThemeAndBrand({ animate: false });
      this.renderAll();
    };

    if (shouldAnimate) {
      const anchor = originEl || document.getElementById(`switch-${m}`) || document.getElementById('rail-media-switch');
      this.runThemeChangeTransition(anchor, commitSwitch);
    } else {
      commitSwitch();
    }
    this.animateMascotHop();

    if (state.view === 'explore') {
      loadExploreData(this);
    }
  },

  async setView(nextView) {
    state.view = nextView;
    state.animateStagger = this.getMotionLevel() === 'full';
    if (nextView === 'explore') {
      state.omnibarScope = 'sources';
    } else if (nextView === 'library') {
      state.omnibarScope = 'library';
    }
    this.renderAll();
    if (nextView === 'explore') {
      await loadExploreData(this);
    }
  },

  async openDetail(entryKey, { previewSources = null, forceRefresh = false } = {}) {
    const media = state.media;
    this.cancelPaneClear();
    state.paneOpen = true;
    if (entryKey) {
      state.selectedKey[media] = entryKey;
    }
    this.renderMainOnly();
    await loadDetailIntoPane(this, { media, entryKey, previewSources, forceRefresh });
  },

  closePane() {
    state.paneOpen = false;
    state.paneExpanded = false;
    this.schedulePaneClear();
    this.renderAll();
  },

  closeStage() {
    stopStageTimers();
    state.stage = null;
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    }
    renderStageOverlay(this);
    this.renderAll();
  },

  async quickResumeEntry(entryKey) {
    const media = state.media;
    const entry = state.libraries[media]?.[entryKey];
    if (!entry) return;
    await this.openDetail(entryKey);
    const groups = buildUnifiedUnits(media, state.detail.details, {
      sourceFilter: 'all',
      sortDir: 'desc',
      preferredLang: state.settings.preferredLang
    });
    const nextGroup = findNextUnreadGroup(groups, state.detail.progressSet);
    if (!nextGroup?.best) {
      this.showSnackbar('Abre una capítulo o episodio desde la ficha');
      return;
    }
    await this.openStageFromGroup(nextGroup.groupKey, 0);
  },

  async openStageFromGroup(groupKey, variantIdx = 0) {
    const detail = state.detail;
    const media = detail.media || state.media;
    const groups = buildUnifiedUnits(media, detail.details, {
      sourceFilter: detail.sourceFilter,
      sortDir: 'desc',
      preferredLang: state.settings.preferredLang
    });
    const group = groups.find((g) => g.groupKey === groupKey);
    if (!group) return;
    const chosen = group.variants[variantIdx] || group.best;
    if (!chosen) return;

    const chapters = flattenBestUnitsDesc(groups);
    let chapterIndex = chapters.findIndex(
      (c) => c.sourceId === chosen.sourceId && String(c.id) === String(chosen.id)
    );
    if (chapterIndex === -1) {
      const groupIdx = groups.findIndex((g) => g.groupKey === groupKey);
      if (groupIdx !== -1) {
        chapters[groupIdx] = chosen;
        chapterIndex = groupIdx;
      } else {
        chapters.unshift(chosen);
        chapterIndex = 0;
      }
    }

    const entry = detail.entryKey ? state.libraries[media]?.[detail.entryKey] : null;
    const title = entry?.title || detail.details[0]?.title || 'Obra';
    const cover = entry?.cover || detail.details.find((d) => d.cover)?.cover || '';

    if (media === 'manga') {
      await openMangaStage(this, {
        chapters,
        chapterIndex,
        entryKey: detail.entryKey,
        title,
        cover
      });
    } else {
      await openAnimeStage(this, {
        chapters,
        chapterIndex,
        entryKey: detail.entryKey,
        title,
        cover
      });
    }
  },

  async runManualReleaseCheck() {
    if (state.checkingReleases) return;
    state.checkingReleases = true;
    this.syncHeaderChrome();
    try {
      let res = await sendRuntimeMessage({
        type: 'RUN_RELEASE_CHECK',
        media: 'both',
        includeAllStatuses: true
      });
      if (!res?.ok) {
        const direct = await checkForNewReleases({ media: 'both', includeAllStatuses: true });
        res = { ok: true, ...direct };
      }
      await this.refreshLibraries('both');
      state.alertsState = await getAlertsState();
      this.renderAll();
      if (document.getElementById('alerts-dialog')?.open) {
        renderAlertsModal(this);
      }
      const n = res.newAlerts?.length || 0;
      this.showSnackbar(
        n > 0 ? `¡${n} nuevo(s) estreno(s) encontrado(s)!` : 'Todo está al día'
      );
    } catch {
      this.showSnackbar('Error al revisar estrenos');
    } finally {
      state.checkingReleases = false;
      this.syncHeaderChrome();
    }
  }
};

async function handleRecentPlayOrFicha(groupKey, playDirectly) {
  const exp = state.explore.anime;
  const card = exp._renderedRecentMap?.get(groupKey);
  if (!card) return;
  const vIdx = exp.selectedRecentVariant[groupKey] || 0;
  const ep = card.variants[vIdx] || card.variants[0];
  if (!ep) return;

  const existing = findLibraryEntry(state.libraries.anime, {
    sourceId: ep.sourceId,
    id: ep.animeId,
    title: ep.title
  });

  const previewSources = card.variants.map((v) => ({
    sourceId: v.sourceId,
    id: v.animeId,
    title: v.title,
    cover: v.animeCover || v.cover,
    url: v.animeUrl
  }));

  if (!playDirectly) {
    await app.openDetail(existing?.entry?.key || null, { previewSources });
    return;
  }

  const singleEp = {
    id: ep.episodeId,
    sourceId: ep.sourceId,
    mangaId: ep.animeId,
    number: ep.episodeNumber,
    title: `Episodio ${ep.episodeNumber}`,
    lang: ep.langTag || 'SUB',
    url: ep.url
  };

  await openAnimeStage(app, {
    chapters: [singleEp],
    chapterIndex: 0,
    entryKey: existing?.entry?.key || null,
    title: ep.title,
    cover: ep.animeCover || ep.cover || ''
  });

  loadDetailIntoPane(app, {
    media: 'anime',
    entryKey: existing?.entry?.key || null,
    previewSources
  }).then(() => {
    const st = state.stage;
    if (!st || st.media !== 'anime' || st.title !== ep.title) return;
    const d = state.detail.details.find((x) => x.sourceId === ep.sourceId);
    if (d?.chapters?.length > 1) {
      const sorted = [...d.chapters].sort(
        (a, b) => parseChapterNumber(b.number) - parseChapterNumber(a.number)
      );
      const matchIdx = sorted.findIndex(
        (c) => parseChapterNumber(c.number) === parseChapterNumber(ep.episodeNumber)
      );
      if (matchIdx !== -1) {
        st.chapters = sorted;
        st.chapterIndex = matchIdx;
        const sel = document.getElementById('stage-unit-select');
        if (sel) {
          renderStageOverlay(app);
        }
      }
    }
  });
}

async function applyHashRoute() {
  const raw = (window.location.hash || '').replace(/^#\/?/, '');
  if (!raw) return;
  const parts = raw.split('/').filter(Boolean);
  if (parts[0] === 'alerts') {
    openAlertsModal(app);
    return;
  }

  let idx = 0;
  if (isValidMedia(parts[0])) {
    if (state.media !== parts[0]) {
      state.media = parts[0];
      state.settings = await saveSettings({ activeMedia: parts[0] });
      app.applyThemeAndBrand();
    }
    idx = 1;
  }

  const section = parts[idx];
  if (section === 'detail' && parts[idx + 1]) {
    const key = decodeURIComponent(parts[idx + 1]);
    state.view = 'library';
    if (state.libraries[state.media]?.[key]) {
      await app.openDetail(key);
    }
  } else if (['library', 'explore', 'history', 'settings'].includes(section)) {
    await app.setView(section);
  }
}

const debouncedLibrarySearch = debounce(() => {
  if (state.omnibarScope === 'library') {
    app.renderMainOnly();
  }
}, 140);

let backdropPressDialog = null;

function isOutsideDialogRect(dialog, clientX, clientY) {
  const r = dialog.getBoundingClientRect();
  return clientX < r.left || clientX > r.right || clientY < r.top || clientY > r.bottom;
}

document.addEventListener('pointerdown', (e) => {
  const target = e.target;
  backdropPressDialog =
    target instanceof HTMLDialogElement &&
    target.matches('dialog.modal[open]') &&
    isOutsideDialogRect(target, e.clientX, e.clientY)
      ? target
      : null;
});

document.addEventListener('pointercancel', () => {
  backdropPressDialog = null;
});

document.addEventListener('click', async (e) => {
  const target = e.target;
  if (
    backdropPressDialog &&
    target === backdropPressDialog &&
    target instanceof HTMLDialogElement &&
    target.matches('dialog.modal[open]') &&
    e.detail !== 0 &&
    isOutsideDialogRect(target, e.clientX, e.clientY)
  ) {
    const dialogId = target.id;
    backdropPressDialog = null;
    closeDialogById(dialogId);
    return;
  }
  backdropPressDialog = null;
  if (!(target instanceof Element)) return;

  if (state.stage && target.closest('#stage-overlay')) {
    const handled = await handleStageInteraction(app, target);
    if (handled) return;
  }

  const closeDlgBtn = target.closest('[data-close-dialog]');
  if (closeDlgBtn) {
    closeDialogById(closeDlgBtn.dataset.closeDialog);
    return;
  }

  const openMascotMediaBtn = target.closest('[data-open-mascot-media]');
  if (openMascotMediaBtn) {
    openMascotModal(app, openMascotMediaBtn.dataset.openMascotMedia);
    return;
  }

  if (target.closest('#btn-mascot-picker') || target.closest('#btn-mobile-mascot') || target.closest('[data-open-mascot]')) {
    openMascotModal(app, state.media);
    return;
  }

  const setMediaBtn = target.closest('[data-set-media]');
  if (setMediaBtn) {
    await app.setMedia(setMediaBtn.dataset.setMedia, setMediaBtn);
    return;
  }

  const navBtn = target.closest('[data-nav]');
  if (navBtn) {
    await app.setView(navBtn.dataset.nav);
    return;
  }

  if (target.closest('#btn-rail-import') || target.closest('[data-open-import]')) {
    openImportModal(app, 'both');
    return;
  }

  if (target.closest('#btn-alerts')) {
    openAlertsModal(app);
    return;
  }

  if (target.closest('#btn-quick-theme')) {
    const btn = target.closest('#btn-quick-theme');
    const curTheme = getMediaTheme(state.settings, state.media);
    const nextScheme = curTheme.colorScheme === 'light' ? 'dark' : 'light';
    state.settings = await saveMediaTheme(state.media, { colorScheme: nextScheme });
    app.applyThemeAndBrand({ animate: true, originEl: btn });
    if (state.view === 'settings') {
      app.renderMainOnly();
    }
    return;
  }

  if (target.closest('#btn-add-external') || target.closest('[data-open-external]')) {
    openExternalModal(app, null);
    return;
  }

  const scopeBtn = target.closest('[data-scope]');
  if (scopeBtn) {
    state.omnibarScope = scopeBtn.dataset.scope;
    app.syncHeaderChrome();
    if (state.omnibarScope === 'sources') {
      state.view = 'explore';
      await loadExploreData(app, { force: true });
    } else {
      state.view = 'library';
      app.renderMainOnly();
    }
    return;
  }

  const motionBtn = target.closest('button[data-motion-level]');
  if (motionBtn) {
    state.settings = await saveSettings({ motionLevel: motionBtn.dataset.motionLevel });
    app.applyThemeAndBrand({ animate: false });
    app.renderMainOnly();
    return;
  }

  const densityBtn = target.closest('button[data-density]');
  if (densityBtn) {
    state.settings = await saveSettings({ density: densityBtn.dataset.density });
    app.renderMainOnly();
    return;
  }

  if (target.closest('#btn-refresh')) {
    if (state.view === 'explore') {
      await loadExploreData(app, { force: true });
    } else {
      await app.runManualReleaseCheck();
    }
    return;
  }

  const progBtn = target.closest('[data-filter-progress]');
  if (progBtn) {
    state.filters[state.media].progress = progBtn.dataset.filterProgress;
    app.renderMainOnly();
    return;
  }

  if (target.closest('[data-reset-filters]')) {
    state.omnibarQuery = '';
    if (dom.omnibarInput) dom.omnibarInput.value = '';
    state.filters[state.media] = { progress: 'all', source: 'all', status: 'all', sort: 'priority' };
    app.renderMainOnly();
    return;
  }

  if (target.closest('[data-search-in-sources]')) {
    state.omnibarScope = 'sources';
    state.view = 'explore';
    app.renderMainOnly();
    await loadExploreData(app, { force: true });
    return;
  }

  const openDetailBtn = target.closest('[data-open-detail]');
  if (openDetailBtn) {
    await app.openDetail(openDetailBtn.dataset.openDetail);
    return;
  }

  const quickResumeBtn = target.closest('[data-quick-resume]');
  if (quickResumeBtn) {
    await app.quickResumeEntry(quickResumeBtn.dataset.quickResume);
    return;
  }

  const toggleFavBtn = target.closest('[data-toggle-fav]');
  if (toggleFavBtn) {
    const key = toggleFavBtn.dataset.toggleFav;
    const entry = state.libraries[state.media]?.[key];
    if (entry) {
      const nextFav = !entry.favorite;
      if (nextFav && app.getMotionLevel() !== 'off') {
        state.favBurstKey = key;
      }
      await updateLibraryEntryMeta(state.media, key, { favorite: nextFav });
      await app.refreshLibraries(state.media);
      app.renderAll();
    }
    return;
  }

  const manualStepBtn = target.closest('[data-manual-step]');
  if (manualStepBtn) {
    const key = manualStepBtn.dataset.entryKey;
    const step = Number(manualStepBtn.dataset.manualStep) || 0;
    const entry = state.libraries[state.media]?.[key];
    if (entry) {
      const cur = parseChapterNumber(entry.lastChapter);
      const next = Math.max(0, (Number.isFinite(cur) ? cur : 0) + step);
      await upsertLibraryItem(state.media, { ...entry, lastChapter: String(next) });
      await app.refreshLibraries(state.media);
      app.renderAll();
    }
    return;
  }

  const manualEditBtn = target.closest('[data-manual-edit]');
  if (manualEditBtn) {
    const entry = state.libraries[state.media]?.[manualEditBtn.dataset.manualEdit];
    if (entry) openExternalModal(app, entry);
    return;
  }

  if (target.closest('[data-pane-close]')) {
    app.closePane();
    return;
  }

  if (target.closest('[data-pane-expand]')) {
    state.paneExpanded = !state.paneExpanded;
    app.renderDetailOnly();
    return;
  }

  if (target.closest('[data-pane-reload]')) {
    await loadDetailIntoPane(app, {
      media: state.detail.media,
      entryKey: state.detail.entryKey,
      previewSources: state.detail.previewSources,
      forceRefresh: true
    });
    return;
  }

  const detailSrcBtn = target.closest('[data-detail-src]');
  if (detailSrcBtn) {
    state.detail.sourceFilter = detailSrcBtn.dataset.detailSrc;
    app.renderDetailOnly();
    return;
  }

  if (target.closest('[data-detail-sort-toggle]')) {
    state.detail.sortDir = state.detail.sortDir === 'desc' ? 'asc' : 'desc';
    app.renderDetailOnly();
    return;
  }

  const openUnitGroupBtn = target.closest('[data-open-unit-group]');
  if (openUnitGroupBtn) {
    await app.openStageFromGroup(openUnitGroupBtn.dataset.openUnitGroup, 0);
    return;
  }

  const openVariantBtn = target.closest('[data-open-unit-variant]');
  if (openVariantBtn) {
    await app.openStageFromGroup(
      openVariantBtn.dataset.openUnitVariant,
      Number(openVariantBtn.dataset.variantIdx) || 0
    );
    return;
  }

  const toggleUnitBtn = target.closest('[data-toggle-unit]');
  if (toggleUnitBtn) {
    const groupKey = toggleUnitBtn.dataset.toggleUnit;
    const media = state.detail.media || state.media;
    const groups = buildUnifiedUnits(media, state.detail.details, {
      sourceFilter: state.detail.sourceFilter,
      sortDir: state.detail.sortDir,
      preferredLang: state.settings.preferredLang
    });
    const group = groups.find((g) => g.groupKey === groupKey);
    if (!group) return;
    const wasRead = group.variants.some((v) => isItemConsumed(state.detail.progressSet, v));
    if (wasRead) {
      state.detail.progressSet = await unmarkItemConsumed(media, {
        entryKey: state.detail.entryKey,
        variants: group.variants
      });
    } else {
      const best = group.best;
      state.detail.progressSet = await markItemConsumed(media, {
        entryKey: state.detail.entryKey,
        sourceId: best.sourceId,
        itemId: best.mangaId,
        unitId: best.id,
        unitNumber: best.number
      });
    }
    await app.refreshLibraries(media);
    app.renderAll();
    return;
  }

  const markUntilBtn = target.closest('[data-mark-until]');
  if (markUntilBtn) {
    const limitNum = parseFloat(markUntilBtn.dataset.markUntil);
    const media = state.detail.media || state.media;
    const allUnits = state.detail.details.flatMap((d) => d.chapters || []);
    const nextSet = await markUpToNumber(media, {
      entryKey: state.detail.entryKey,
      items: allUnits,
      targetNumber: limitNum
    });
    if (nextSet) state.detail.progressSet = nextSet;
    await app.refreshLibraries(media);
    app.renderAll();
    app.showSnackbar(`Marcado hasta ${getMediaConfig(media).unitShort} ${limitNum}`);
    return;
  }

  if (target.closest('[data-unmark-all]')) {
    const media = state.detail.media || state.media;
    state.detail.progressSet = await unmarkAllForEntry(
      media,
      state.detail.entryKey,
      state.detail.details
    );
    await app.refreshLibraries(media);
    app.renderAll();
    app.showSnackbar('Progreso reiniciado para esta obra');
    return;
  }

  if (target.closest('[data-save-preview-detail]')) {
    const media = state.detail.media || state.media;
    const list = state.detail.details.length > 0 ? state.detail.details : state.detail.previewSources || [];
    if (list.length === 0) return;
    const first = list[0];
    const { entry } = await saveSourcesToLibrary(media, list, {
      title: first.title,
      altTitles: first.altTitles,
      cover: list.find((x) => x.cover)?.cover || ''
    });
    await app.refreshLibraries(media);
    state.detail.entryKey = entry.key;
    state.selectedKey[media] = entry.key;
    app.renderAll();
    app.showSnackbar(`"${entry.title}" guardado en tu biblioteca`);
    return;
  }

  const removeEntryBtn = target.closest('[data-remove-entry]');
  if (removeEntryBtn) {
    const key = removeEntryBtn.dataset.removeEntry;
    const media = state.detail.media || state.media;
    const snapshot = state.libraries[media]?.[key];
    if (!snapshot) return;
    if (app.getMotionLevel() !== 'off') {
      const removedEl = dom.canvasScroll?.querySelector(
        `.poster-item[data-entry-key="${CSS.escape(key)}"]`
      );
      if (removedEl) spawnExitingPosterGhost(removedEl);
    }
    await removeLibraryItem(media, key);
    await app.refreshLibraries(media);
    app.closePane();
    app.showSnackbar(`"${snapshot.title}" quitado de tu biblioteca`, {
      undoLabel: 'Deshacer',
      durationMs: 5000,
      onUndo: async () => {
        await upsertLibraryItem(media, snapshot);
        await app.refreshLibraries(media);
        await app.openDetail(snapshot.key);
      }
    });
    return;
  }

  const unlinkBtn = target.closest('[data-unlink-source]');
  if (unlinkBtn) {
    const media = state.detail.media || state.media;
    const updated = await unlinkSourceFromEntry(
      media,
      state.detail.entryKey,
      unlinkBtn.dataset.unlinkSource,
      unlinkBtn.dataset.unlinkId
    );
    await app.refreshLibraries(media);
    if (updated) {
      await app.openDetail(updated.key, { forceRefresh: true });
    } else {
      app.closePane();
    }
    app.showSnackbar('Fuente desvinculada');
    return;
  }

  const openCoverBtn = target.closest('[data-open-cover-picker]');
  if (openCoverBtn) {
    await openCoverPickerModal(app, openCoverBtn.dataset.openCoverPicker);
    return;
  }

  const openLinkBtn = target.closest('[data-open-link-modal]');
  if (openLinkBtn) {
    await openLinkModal(app, openLinkBtn.dataset.openLinkModal);
    return;
  }

  const exploreSrcBtn = target.closest('[data-explore-source]');
  if (exploreSrcBtn) {
    state.explore[state.media].source = exploreSrcBtn.dataset.exploreSource;
    const query = state.omnibarScope === 'sources' ? state.omnibarQuery.trim() : '';
    if (state.media === 'anime' && !query) {
      app.renderMainOnly();
    } else {
      await loadExploreData(app, { force: true });
    }
    return;
  }

  const exploreLangBtn = target.closest('[data-explore-lang]');
  if (exploreLangBtn) {
    state.explore.anime.animeLang = exploreLangBtn.dataset.exploreLang;
    app.renderMainOnly();
    return;
  }

  if (target.closest('[data-explore-retry]')) {
    await loadExploreData(app, { force: true });
    return;
  }

  const pickRecentSrcBtn = target.closest('[data-recent-pick-source]');
  if (pickRecentSrcBtn) {
    state.explore.anime.selectedRecentVariant[pickRecentSrcBtn.dataset.recentPickSource] =
      Number(pickRecentSrcBtn.dataset.variantIdx) || 0;
    app.renderMainOnly();
    return;
  }

  const recentPlayBtn = target.closest('[data-recent-play]');
  if (recentPlayBtn) {
    await handleRecentPlayOrFicha(recentPlayBtn.dataset.recentPlay, true);
    return;
  }

  const recentFichaBtn = target.closest('[data-recent-ficha]');
  if (recentFichaBtn) {
    await handleRecentPlayOrFicha(recentFichaBtn.dataset.recentFicha, false);
    return;
  }

  const openSearchCardBtn = target.closest('[data-open-search-card]');
  if (openSearchCardBtn) {
    const card = state.explore[state.media]._renderedSearchMap?.get(openSearchCardBtn.dataset.openSearchCard);
    if (!card) return;
    const existing = card.sources
      .map((s) => findLibraryEntry(state.libraries[state.media], { sourceId: s.sourceId, id: s.id, title: card.title, altTitles: card.altTitles }))
      .find(Boolean);
    await app.openDetail(existing?.entry?.key || null, { previewSources: card.sources });
    return;
  }

  const saveSearchCardBtn = target.closest('[data-save-search-card]');
  if (saveSearchCardBtn) {
    const card = state.explore[state.media]._renderedSearchMap?.get(saveSearchCardBtn.dataset.saveSearchCard);
    if (!card) return;
    const { entry } = await saveSourcesToLibrary(state.media, card.sources, {
      title: card.title,
      altTitles: card.altTitles,
      cover: card.cover
    });
    await app.refreshLibraries(state.media);
    app.renderMainOnly();
    app.showSnackbar(`"${entry.title}" añadido a tu biblioteca`);
    return;
  }

  const modalMediaBtn = target.closest('[data-mascot-modal-media]');
  if (modalMediaBtn) {
    state.mascotModalMedia = normalizeMedia(modalMediaBtn.dataset.mascotModalMedia);
    renderMascotModal(app);
    return;
  }

  const copyThemeBtn = target.closest('[data-copy-theme-to]');
  if (copyThemeBtn) {
    const destMedia = normalizeMedia(copyThemeBtn.dataset.copyThemeTo);
    const srcMedia = state.mascotModalMedia || state.media;
    const srcTheme = getMediaTheme(state.settings, srcMedia);
    await syncMascotSettingsAndIcon(app, srcTheme, destMedia);
    app.showSnackbar(`Tema aplicado también a ${destMedia === 'manga' ? 'Mangas' : 'Animes'}`);
    return;
  }

  const pickMascotBtn = target.closest('[data-pick-mascot]');
  if (pickMascotBtn) {
    await syncMascotSettingsAndIcon(app, { mascot: pickMascotBtn.dataset.pickMascot });
    app.animateMascotHop();
    return;
  }

  const pickSchemeBtn = target.closest('[data-pick-scheme]');
  if (pickSchemeBtn) {
    await syncMascotSettingsAndIcon(app, { colorScheme: pickSchemeBtn.dataset.pickScheme });
    return;
  }

  const importScopeBtn = target.closest('[data-import-scope]');
  if (importScopeBtn) {
    state.importDraft.scope = importScopeBtn.dataset.importScope;
    await recomputeImportPreview(app);
    return;
  }

  const importStratBtn = target.closest('[data-import-strategy]');
  if (importStratBtn) {
    state.importDraft.strategy = importStratBtn.dataset.importStrategy;
    await recomputeImportPreview(app);
    return;
  }

  if (target.closest('#btn-confirm-import')) {
    await confirmBackupImport(app);
    return;
  }

  const alertFilterBtn = target.closest('[data-alerts-filter]');
  if (alertFilterBtn) {
    state.alertsFilter = alertFilterBtn.dataset.alertsFilter;
    renderAlertsModal(app);
    return;
  }

  const openAlertBtn = target.closest('[data-open-alert]');
  if (openAlertBtn) {
    await handleAlertClick(app, openAlertBtn.dataset.openAlert);
    return;
  }

  if (target.closest('#btn-alerts-check') || target.closest('[data-run-release-check]')) {
    await app.runManualReleaseCheck();
    return;
  }

  if (target.closest('#btn-alerts-mark-all')) {
    await handleAlertsMarkAll(app);
    return;
  }

  if (target.closest('#btn-clear-alerts')) {
    await handleAlertsClear(app);
    return;
  }

  const applyCoverBtn = target.closest('[data-apply-cover]');
  if (applyCoverBtn) {
    await applySelectedCover(app, applyCoverBtn.dataset.applyCover);
    return;
  }

  const linkResBtn = target.closest('[data-link-result-idx]');
  if (linkResBtn) {
    await linkSearchResultToEntry(app, Number(linkResBtn.dataset.linkResultIdx));
    return;
  }

  if (target.closest('#btn-merge-entries')) {
    await mergeWithSelectedEntry(app);
    return;
  }

  const histScopeBtn = target.closest('[data-history-scope]');
  if (histScopeBtn) {
    state.historyScope = histScopeBtn.dataset.historyScope;
    app.renderMainOnly();
    return;
  }

  if (target.closest('[data-clear-history]')) {
    await handleClearHistory(app);
    return;
  }

  const openHistRow = target.closest('[data-open-history-idx]');
  if (openHistRow) {
    const media = openHistRow.dataset.historyMedia === 'anime' ? 'anime' : 'manga';
    const key = openHistRow.dataset.historyEntryKey;
    if (state.media !== media) {
      await app.setMedia(media);
    }
    const existing = key && state.libraries[media]?.[key] ? state.libraries[media][key] : null;
    if (existing) {
      await app.openDetail(existing.key);
    } else if (openHistRow.dataset.historySourceId && openHistRow.dataset.historyItemId) {
      await app.openDetail(null, {
        previewSources: [
          {
            sourceId: openHistRow.dataset.historySourceId,
            id: openHistRow.dataset.historyItemId,
            title: openHistRow.dataset.historyTitle,
            cover: openHistRow.dataset.historyCover
          }
        ]
      });
    }
    return;
  }

  const exportBtn = target.closest('[data-export-scope]');
  if (exportBtn) {
    await downloadBackupFile(app, exportBtn.dataset.exportScope);
    return;
  }

  if (target.closest('[data-go-settings-sources]')) {
    await app.setView('settings');
    document.getElementById('settings-sources-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    return;
  }

  if (target.closest('[data-catalog-refresh]')) {
    await app.refreshCatalog({ force: true });
    return;
  }

  if (target.closest('[data-catalog-save-url]')) {
    const input = document.getElementById('set-catalog-url');
    const url = input ? input.value.trim() : '';
    state.settings = await saveSettings({ catalogUrl: url });
    app.showSnackbar(url ? 'URL del catálogo guardada' : 'Restaurado catálogo oficial de GitHub');
    await app.refreshCatalog({ force: true });
    return;
  }

  if (target.closest('[data-import-source-json]')) {
    document.getElementById('input-import-source-json')?.click();
    return;
  }

  const installBtn = target.closest('[data-catalog-install]');
  const updateBtn = target.closest('[data-catalog-update]');
  if (installBtn || updateBtn) {
    const id = installBtn ? installBtn.dataset.catalogInstall : updateBtn.dataset.catalogUpdate;
    const entry = (state.catalog.sources || []).find((s) => s.id === id);
    if (!entry) return;
    try {
      const manifest = await fetchSourceManifest(entry, state.catalog.baseUrl);
      const nextMap = await installSourceManifest(manifest, {
        catalogUrl: state.settings.catalogUrl || DEFAULT_CATALOG_URL
      });
      state.installedSources = nextMap;
      syncRegistryFromInstalledSources(nextMap);
      app.resetExploreCache();
      app.renderAll();
      app.showSnackbar(`${manifest.name} ${updateBtn ? 'actualizada' : 'activada'}`);
    } catch (err) {
      app.showSnackbar(err?.message || 'No se pudo activar la fuente');
    }
    return;
  }

  const toggleSrcBtn = target.closest('[data-catalog-toggle]');
  if (toggleSrcBtn) {
    const id = toggleSrcBtn.dataset.catalogToggle;
    const nextEnabled = toggleSrcBtn.dataset.nextEnabled === '1';
    try {
      const nextMap = await toggleInstalledSource(id, nextEnabled);
      state.installedSources = nextMap;
      syncRegistryFromInstalledSources(nextMap);
      app.resetExploreCache();
      app.renderAll();
      app.showSnackbar(nextEnabled ? 'Fuente activada' : 'Fuente desactivada');
    } catch (err) {
      app.showSnackbar(err?.message || 'No se pudo cambiar el estado de la fuente');
    }
    return;
  }

  const removeSrcBtn = target.closest('[data-catalog-remove]');
  if (removeSrcBtn) {
    const id = removeSrcBtn.dataset.catalogRemove;
    const nextMap = await removeInstalledSource(id);
    state.installedSources = nextMap;
    syncRegistryFromInstalledSources(nextMap);
    app.resetExploreCache();
    app.renderAll();
    app.showSnackbar('Fuente quitada');
    return;
  }

  const repairBtn = target.closest('[data-repair-merged]');
  if (repairBtn) {
    const scope = repairBtn.dataset.repairMerged || 'both';
    const medias = scope === 'manga' || scope === 'anime' ? [scope] : ['manga', 'anime'];
    repairBtn.disabled = true;
    app.showSnackbar('Creando respaldo y reparando fuentes fusionadas...');
    let totalRepaired = 0;
    let totalSplit = 0;
    let totalFailed = 0;
    try {
      for (const m of medias) {
        const res = await repairMergedPlaceholderEntries(m, { getSourceAdapter: getSourceForMedia });
        totalRepaired += res.repairedEntries;
        totalSplit += res.splitCount;
        totalFailed += res.failedSources.length;
      }
      await app.refreshLibraries('both');
      if (totalRepaired > 0 && state.paneOpen) {
        app.closePane();
      }
      app.renderAll();
      if (totalRepaired === 0) {
        app.showSnackbar('No se encontraron entradas fusionadas por «Sin título»');
      } else {
        const failNote = totalFailed > 0 ? ` (${totalFailed} sin responder; revisa fuentes activas)` : '';
        app.showSnackbar(`Reparadas ${totalRepaired} entradas → ${totalSplit} títulos recuperados${failNote}`);
      }
    } catch (err) {
      app.showSnackbar(err?.message || 'Error al reparar fuentes fusionadas');
    } finally {
      repairBtn.disabled = false;
    }
    return;
  }

  if (target.closest('[data-clear-cover-cache]')) {
    await handleClearCoverCache(app);
    return;
  }

  if (target.closest('[data-test-notification]')) {
    const res = await sendRuntimeMessage({ type: 'TEST_NOTIFICATION' });
    app.showSnackbar(res?.ok ? 'Notificación de prueba enviada' : 'Notificaciones disponibles al ejecutar como extensión');
  }
});

document.addEventListener('change', async (e) => {
  const target = e.target;
  if (!(target instanceof HTMLElement)) return;

  if (target.id === 'input-import-source-json') {
    const file = target.files?.[0];
    target.value = '';
    if (!file) return;
    try {
      const raw = JSON.parse(await file.text());
      const nextMap = await installSourceManifest(raw, { catalogUrl: 'local-import' });
      state.installedSources = nextMap;
      syncRegistryFromInstalledSources(nextMap);
      app.resetExploreCache();
      app.renderAll();
      app.showSnackbar(`Fuente importada: ${raw.name || raw.id}`);
    } catch (err) {
      app.showSnackbar(err?.message || 'Archivo .json de fuente inválido');
    }
    return;
  }

  if (target.id === 'filter-source') {
    state.filters[state.media].source = target.value;
    app.renderMainOnly();
    return;
  }
  if (target.id === 'filter-status') {
    state.filters[state.media].status = target.value;
    app.renderMainOnly();
    return;
  }
  if (target.id === 'filter-sort') {
    state.filters[state.media].sort = target.value;
    app.renderMainOnly();
    return;
  }
  if (target.id === 'detail-status-select') {
    const key = target.dataset.entryKey;
    const media = state.detail.media || state.media;
    await updateLibraryEntryMeta(media, key, { readingStatus: target.value });
    await app.refreshLibraries(media);
    app.renderAll();
    return;
  }
  if (target.id === 'toggle-group-recent') {
    state.settings = await saveSettings({ groupRecentEpisodes: target.checked });
    app.renderMainOnly();
    return;
  }
  if (target.id === 'toggle-explore-unify') {
    state.explore[state.media].unify = target.checked;
    app.renderMainOnly();
    return;
  }
  if (target.id === 'stage-unit-select' && state.stage) {
    const idx = Number(target.value);
    if (state.stage.media === 'manga') {
      await openMangaStage(app, {
        chapters: state.stage.chapters,
        chapterIndex: idx,
        entryKey: state.stage.entryKey,
        title: state.stage.title,
        cover: state.stage.cover
      });
    } else {
      await openAnimeStage(app, {
        chapters: state.stage.chapters,
        chapterIndex: idx,
        entryKey: state.stage.entryKey,
        title: state.stage.title,
        cover: state.stage.cover
      });
    }
    return;
  }
  if (target.id === 'player-source-select' && state.stage?.media === 'anime') {
    await switchAnimePlayerSource(app, target.value);
    return;
  }
  if (target.id === 'modal-mikan-toggle') {
    await syncMascotSettingsAndIcon(app, { capibaraMikan: target.checked });
    return;
  }
  if (target.id === 'import-file-unified') {
    await handleImportFileSelection(app, 'unified', target.files?.[0]);
    return;
  }
  if (target.id === 'import-file-manga') {
    await handleImportFileSelection(app, 'manga', target.files?.[0]);
    return;
  }
  if (target.id === 'import-file-anime') {
    await handleImportFileSelection(app, 'anime', target.files?.[0]);
    return;
  }
  if (target.id === 'import-file-single') {
    await handleImportFileSelection(app, 'single', target.files?.[0]);
    return;
  }
  if (target.id === 'ext-media') {
    syncExternalModalLabels(target.value);
    return;
  }

  if (target.id === 'set-font') {
    state.settings = await saveSettings({ font: target.value });
    app.applyThemeAndBrand();
    return;
  }
  if (target.id === 'set-animated-covers') {
    state.settings = await saveSettings({ animatedCovers: target.value });
    app.renderAll();
    return;
  }
  if (target.id === 'set-alerts-enabled') {
    state.settings = await saveSettings({ alertsEnabled: target.checked });
    return;
  }
  if (target.id === 'set-check-interval') {
    state.settings = await saveSettings({ checkIntervalMinutes: Number(target.value) });
    return;
  }
  if (target.id === 'set-desktop-notifs') {
    state.settings = await saveSettings({ desktopNotifications: target.checked });
    return;
  }
  if (target.id === 'set-reader-mode') {
    state.settings = await saveSettings({ readerMode: target.value });
    return;
  }
  if (target.id === 'set-data-saver') {
    state.settings = await saveSettings({ dataSaver: target.checked });
    return;
  }
  if (target.matches('[data-md-lang]')) {
    const checked = Array.from(document.querySelectorAll('[data-md-lang]:checked')).map(
      (el) => el.dataset.mdLang
    );
    if (checked.length === 0) {
      target.checked = true;
      return;
    }
    state.settings = await saveSettings({ mangadexLangs: checked });
    return;
  }
  if (target.id === 'set-mw-nsfw') {
    state.settings = await saveSettings({ manhwawebIncludeNsfw: target.checked });
    return;
  }
  if (target.id === 'set-automark-delay') {
    const val = Number(target.value);
    state.settings = await saveSettings(
      val < 0 ? { autoMarkWatched: false } : { autoMarkWatched: true, autoMarkDelay: val }
    );
    return;
  }
  if (target.id === 'set-sandbox-global') {
    state.settings = await saveSettings({ sandboxGlobal: target.checked });
    return;
  }
  if (target.id === 'set-preferred-lang') {
    state.settings = await saveSettings({ preferredLang: target.value });
    return;
  }
  if (target.id === 'set-cinema-default') {
    state.settings = await saveSettings({ cinemaDefault: target.checked });
    return;
  }
  if (target.id === 'set-group-recent') {
    state.settings = await saveSettings({ groupRecentEpisodes: target.checked });
  }
});

document.addEventListener('input', async (e) => {
  const target = e.target;
  if (!(target instanceof HTMLElement)) return;

  if (target.id === 'omnibar-input') {
    state.omnibarQuery = target.value;
    if (state.omnibarScope === 'library') {
      if (state.view !== 'library') state.view = 'library';
      debouncedLibrarySearch();
    }
    return;
  }

  if (target.id === 'reader-width-slider') {
    const w = Number(target.value);
    target.title = `Ancho: ${w}px`;
    document.querySelectorAll('.reader-page-wrap, .reader-chapter-footer').forEach((el) => {
      el.style.setProperty('--reader-width', `${w}px`);
    });
    state.settings = await saveSettings({ readerWidth: w });
    return;
  }

  if (target.id === 'set-reader-width') {
    const w = Number(target.value);
    const label = document.getElementById('set-reader-width-val');
    if (label) label.textContent = `${w} px`;
    state.settings = await saveSettings({ readerWidth: w });
  }
});

document.addEventListener('submit', async (e) => {
  const form = e.target;
  if (!(form instanceof HTMLFormElement)) return;
  e.preventDefault();

  if (form.id === 'omnibar-form') {
    state.omnibarQuery = dom.omnibarInput?.value || '';
    if (state.omnibarScope === 'sources') {
      state.view = 'explore';
      await loadExploreData(app, { force: true });
    } else {
      state.view = 'library';
      app.renderMainOnly();
    }
    return;
  }

  if (form.id === 'external-form') {
    await submitExternalForm(app);
    return;
  }

  if (form.id === 'cover-search-form') {
    const q = document.getElementById('cover-search-input')?.value || '';
    await runCoverRepoSearch(app, q);
    return;
  }

  if (form.id === 'cover-custom-form') {
    const url = document.getElementById('cover-custom-url')?.value || '';
    await applySelectedCover(app, url);
    return;
  }

  if (form.id === 'link-search-form') {
    const q = document.getElementById('link-search-input')?.value || '';
    await runLinkModalSearch(app, q);
  }
});

document.addEventListener('keydown', async (e) => {
  const activeTag = document.activeElement?.tagName;
  const inInput =
    activeTag === 'INPUT' ||
    activeTag === 'TEXTAREA' ||
    activeTag === 'SELECT' ||
    document.activeElement?.isContentEditable;

  const openModal = document.querySelector('dialog[open]');
  if (openModal) return;

  if (e.key === '/' && !inInput && !state.stage) {
    e.preventDefault();
    dom.omnibarInput?.focus();
    dom.omnibarInput?.select();
    return;
  }

  if (e.key === 'Escape') {
    if (state.stage) {
      app.closeStage();
      return;
    }
    if (state.paneOpen) {
      app.closePane();
    }
    return;
  }

  if (inInput || !state.stage) return;

  if (e.key === 'f' || e.key === 'F') {
    e.preventDefault();
    toggleFullscreen();
    return;
  }

  if ((e.key === 'c' || e.key === 'C') && state.stage.media === 'anime') {
    e.preventDefault();
    state.stage.cinemaMode = !state.stage.cinemaMode;
    renderStageOverlay(app);
    return;
  }

  if (e.shiftKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
    e.preventDefault();
    const delta = e.key === 'ArrowRight' ? -1 : 1;
    const nextIdx = state.stage.chapterIndex + delta;
    if (nextIdx >= 0 && nextIdx < state.stage.chapters.length) {
      if (state.stage.media === 'manga') {
        await openMangaStage(app, {
          chapters: state.stage.chapters,
          chapterIndex: nextIdx,
          entryKey: state.stage.entryKey,
          title: state.stage.title,
          cover: state.stage.cover
        });
      } else {
        await openAnimeStage(app, {
          chapters: state.stage.chapters,
          chapterIndex: nextIdx,
          entryKey: state.stage.entryKey,
          title: state.stage.title,
          cover: state.stage.cover
        });
      }
    }
    return;
  }

  if (state.stage.media === 'manga' && state.settings.readerMode === 'single') {
    if (e.key === 'ArrowRight' || e.key === ' ') {
      e.preventDefault();
      await navigateMangaSinglePage(app, state.stage.pageIndex + 1);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      await navigateMangaSinglePage(app, state.stage.pageIndex - 1);
    }
  }
});

window.addEventListener('hashchange', () => {
  applyHashRoute();
});

if (typeof chrome !== 'undefined' && chrome?.storage?.onChanged) {
  chrome.storage.onChanged.addListener(async (changes, area) => {
    if (area !== 'local') return;
    let shouldRender = false;
    if (changes.installedSources) {
      state.installedSources = changes.installedSources.newValue || {};
      syncRegistryFromInstalledSources(state.installedSources);
      app.resetExploreCache();
      shouldRender = true;
    }
    if (changes.alertsState) {
      state.alertsState = await getAlertsState();
      app.syncAlertsBadge();
      if (document.getElementById('alerts-dialog')?.open) {
        renderAlertsModal(app);
      }
    }
    if (changes.manga_library || changes.manga_readingHistory) {
      await app.refreshLibraries('manga');
      shouldRender = true;
    }
    if (changes.anime_library || changes.anime_watchHistory) {
      await app.refreshLibraries('anime');
      shouldRender = true;
    }
    if (shouldRender && !state.stage) {
      app.renderMainOnly();
    }
  });
}

(async function init() {
  await app.reloadAllFromStorage();
  await applyHashRoute();
})();
