import { getSourceForMedia } from '../sources/registry.js';
import {
  safeHttpUrl,
  isItemConsumed,
  markItemConsumed,
  unmarkItemConsumed,
  recordHistory,
  getChapterPosition,
  saveChapterPosition,
  getPreferredServer,
  savePreferredServer,
  saveSettings
} from '../storage.js';
import { escapeHtml, parseChapterNumber } from './utils.js';

const nextPagesCache = new Map();
let autoWatchTimer = null;
let scrollSaveTimer = null;

function cachePages(sourceId, chapterId, pages) {
  const key = `${sourceId}:${chapterId}`;
  nextPagesCache.set(key, pages);
  if (nextPagesCache.size > 6) {
    const oldest = nextPagesCache.keys().next().value;
    if (oldest) nextPagesCache.delete(oldest);
  }
}

export function stopStageTimers() {
  if (autoWatchTimer) {
    clearInterval(autoWatchTimer);
    autoWatchTimer = null;
  }
  if (scrollSaveTimer) {
    clearTimeout(scrollSaveTimer);
    scrollSaveTimer = null;
  }
}

function preloadNextMangaChapter(chapters, chapterIndex, dataSaver) {
  const nextIdx = chapterIndex - 1;
  if (nextIdx < 0 || nextIdx >= chapters.length) return;
  const nextCh = chapters[nextIdx];
  const src = getSourceForMedia('manga', nextCh?.sourceId);
  if (!src || src.openChaptersInTab || nextCh.openInTab || !src.getChapterPages) return;
  const key = `${nextCh.sourceId}:${nextCh.id}`;
  if (nextPagesCache.has(key)) return;
  src
    .getChapterPages(nextCh.id, { dataSaver: Boolean(dataSaver) })
    .then((pages) => {
      if (Array.isArray(pages) && pages.length > 0) {
        cachePages(nextCh.sourceId, nextCh.id, pages);
      }
    })
    .catch(() => {});
}

function isSandboxActiveForServer(stage, settings, server) {
  if (!server || server.kind === 'video') return false;
  if (stage.sandboxOverride !== null) return Boolean(stage.sandboxOverride);
  return settings.sandboxGlobal !== false && !server.cleanServer;
}

function pickInitialServerIndex(servers, preferredName, preferredLang) {
  if (!Array.isArray(servers) || servers.length === 0) return 0;
  if (preferredName) {
    const idx = servers.findIndex((s) => s.name.toLowerCase() === preferredName.toLowerCase());
    if (idx !== -1) return idx;
  }
  if (preferredLang && preferredLang !== 'all') {
    const langIdx = servers.findIndex(
      (s) => String(s.lang || 'SUB').toUpperCase() === preferredLang.toUpperCase()
    );
    if (langIdx !== -1) return langIdx;
  }
  return 0;
}

function formatWatchPillText(stage, settings) {
  if (stage.isWatched) return '✓ Visto';
  const delay = Number(settings.autoMarkDelay ?? 90);
  if (settings.autoMarkWatched !== false && delay > 0 && !stage.manuallyUnmarked) {
    const rem = Math.max(1, Math.ceil(delay - stage.elapsedSeconds));
    return `○ Se marcará en ${rem}s`;
  }
  return '○ Marcar visto';
}

function updateWatchPillDom(stage, settings) {
  const pill = document.getElementById('player-watch-pill');
  if (!pill) return;
  pill.classList.toggle('is-watched', Boolean(stage.isWatched));
  pill.textContent = formatWatchPillText(stage, settings);
}

export async function openMangaStage(
  app,
  { chapters, chapterIndex, entryKey, title, cover, skipRestore = false }
) {
  if (!Array.isArray(chapters) || chapterIndex < 0 || chapterIndex >= chapters.length) return;

  const chapter = chapters[chapterIndex];
  const src = getSourceForMedia('manga', chapter.sourceId);

  if (chapter.openInTab || src?.openChaptersInTab) {
    const updatedSet = await markItemConsumed('manga', {
      entryKey,
      sourceId: chapter.sourceId,
      mangaId: chapter.mangaId,
      chapterId: chapter.id,
      chapterNumber: chapter.number
    });
    if (app.state.detail.media === 'manga') {
      app.state.detail.progressSet = updatedSet;
    }
    await recordHistory('manga', {
      entryKey,
      sourceId: chapter.sourceId,
      mangaId: chapter.mangaId,
      title,
      cover,
      chapterNumber: chapter.number,
      chapterTitle: chapter.title,
      sourceName: src?.name || chapter.sourceId,
      external: true
    });
    const safeUrl = safeHttpUrl(chapter.url);
    if (safeUrl) {
      window.open(safeUrl, '_blank', 'noopener,noreferrer');
      app.showSnackbar(`Abriendo ${chapter.title} en ${src?.name || chapter.sourceId} (marcado leído)`);
    } else {
      app.showSnackbar('Enlace del capítulo no válido');
    }
    await app.refreshLibraries('manga');
    app.renderAll();
    return;
  }

  stopStageTimers();
  const sessionToken = (app.state.stage?.sessionToken || 0) + 1;
  const settings = app.state.settings;

  app.state.stage = {
    media: 'manga',
    sessionToken,
    entryKey,
    title,
    cover,
    chapters,
    chapterIndex,
    pages: [],
    pageIndex: 0,
    loading: true,
    error: null,
    isRead: true,
    hudHidden: false,
    failedPages: new Set()
  };

  renderStageOverlay(app);

  try {
    const cacheKey = `${chapter.sourceId}:${chapter.id}`;
    const pages = nextPagesCache.has(cacheKey)
      ? nextPagesCache.get(cacheKey)
      : await src.getChapterPages(chapter.id, { dataSaver: Boolean(settings.dataSaver) });

    if (app.state.stage?.sessionToken !== sessionToken) return;
    cachePages(chapter.sourceId, chapter.id, pages);

    const savedPos = skipRestore ? null : await getChapterPosition(chapter.sourceId, chapter.id);
    const restoredPage =
      settings.readerMode === 'single' && savedPos?.pageIndex
        ? Math.max(0, Math.min(pages.length - 1, savedPos.pageIndex))
        : 0;

    app.state.stage.pages = pages;
    app.state.stage.pageIndex = restoredPage;
    app.state.stage.loading = false;

    const updatedSet = await markItemConsumed('manga', {
      entryKey,
      sourceId: chapter.sourceId,
      mangaId: chapter.mangaId,
      chapterId: chapter.id,
      chapterNumber: chapter.number
    });
    if (app.state.detail.media === 'manga') {
      app.state.detail.progressSet = updatedSet;
    }

    await recordHistory('manga', {
      entryKey,
      sourceId: chapter.sourceId,
      mangaId: chapter.mangaId,
      title,
      cover,
      chapterNumber: chapter.number,
      chapterTitle: chapter.title,
      sourceName: src?.name || chapter.sourceId,
      external: false
    });

    await app.refreshLibraries('manga');
    if (app.state.stage?.sessionToken !== sessionToken) return;

    renderStageOverlay(app);

    const scroller = document.getElementById('reader-scroll');
    if (scroller) {
      if (settings.readerMode !== 'single' && savedPos?.scrollPct > 0.02) {
        setTimeout(() => {
          const maxScroll = scroller.scrollHeight - scroller.clientHeight;
          if (maxScroll > 0) scroller.scrollTop = Math.round(maxScroll * savedPos.scrollPct);
        }, 180);
      } else {
        scroller.scrollTop = 0;
      }
    }

    preloadNextMangaChapter(chapters, chapterIndex, settings.dataSaver);
  } catch (err) {
    if (app.state.stage?.sessionToken !== sessionToken) return;
    app.state.stage.loading = false;
    app.state.stage.error = {
      message: err?.message || 'No se pudieron cargar las páginas del capítulo.',
      url: safeHttpUrl(chapter.url)
    };
    renderStageOverlay(app);
  }
}

export async function openAnimeStage(app, { chapters, chapterIndex, entryKey, title, cover }) {
  if (!Array.isArray(chapters) || chapterIndex < 0 || chapterIndex >= chapters.length) return;

  stopStageTimers();
  const sessionToken = (app.state.stage?.sessionToken || 0) + 1;
  const ep = chapters[chapterIndex];
  const src = getSourceForMedia('anime', ep.sourceId);
  const settings = app.state.settings;
  const alreadyWatched = isItemConsumed(app.state.detail.progressSet, ep);

  app.state.stage = {
    media: 'anime',
    sessionToken,
    entryKey,
    title,
    cover,
    chapters,
    chapterIndex,
    servers: [],
    activeServerIdx: 0,
    episodeUrl: safeHttpUrl(ep.url),
    sandboxOverride: null,
    cinemaMode: Boolean(settings.cinemaDefault),
    loading: true,
    error: null,
    isWatched: alreadyWatched,
    manuallyUnmarked: false,
    elapsedSeconds: 0
  };

  renderStageOverlay(app);

  try {
    const [res, prefServer] = await Promise.all([
      src.getEpisodeServers(ep.mangaId, ep.id),
      getPreferredServer(ep.sourceId)
    ]);

    if (app.state.stage?.sessionToken !== sessionToken) return;

    if (res?.seriesAnimeId && ep.mangaId !== res.seriesAnimeId) {
      ep.mangaId = res.seriesAnimeId;
    }

    const servers = Array.isArray(res?.servers) ? res.servers : [];
    app.state.stage.episodeUrl = safeHttpUrl(res?.episodeUrl || ep.url);
    app.state.stage.loading = false;

    if (servers.length === 0) {
      app.state.stage.error = {
        code: 'NO_SERVERS',
        message: 'No se encontraron servidores embebibles para este episodio.',
        url: app.state.stage.episodeUrl
      };
      renderStageOverlay(app);
      return;
    }

    app.state.stage.servers = servers;
    app.state.stage.activeServerIdx = pickInitialServerIndex(
      servers,
      prefServer,
      settings.preferredLang
    );

    await recordHistory('anime', {
      entryKey,
      sourceId: ep.sourceId,
      animeId: ep.mangaId,
      title,
      cover,
      episodeNumber: ep.number,
      episodeTitle: ep.title,
      sourceName: src?.name || ep.sourceId,
      external: false
    });

    if (app.state.stage?.sessionToken !== sessionToken) return;
    renderStageOverlay(app);
    startAutoWatchTimer(app, sessionToken);
  } catch (err) {
    if (app.state.stage?.sessionToken !== sessionToken) return;
    app.state.stage.loading = false;
    app.state.stage.error = {
      code: err?.code || 'FETCH_ERROR',
      message: err?.message || 'Error al cargar los servidores del episodio.',
      url: safeHttpUrl(err?.url || ep.url)
    };
    renderStageOverlay(app);
  }
}

async function markActiveAnimeWatched(app, { silent = false } = {}) {
  const stage = app.state.stage;
  if (!stage || stage.media !== 'anime') return;
  const ep = stage.chapters[stage.chapterIndex];
  if (!ep) return;

  stage.isWatched = true;
  stage.manuallyUnmarked = false;
  stopStageTimers();

  const updatedSet = await markItemConsumed('anime', {
    entryKey: stage.entryKey,
    sourceId: ep.sourceId,
    animeId: ep.mangaId,
    episodeId: ep.id,
    episodeNumber: ep.number
  });
  if (app.state.detail.media === 'anime') {
    app.state.detail.progressSet = updatedSet;
  }
  await app.refreshLibraries('anime');
  updateWatchPillDom(stage, app.state.settings);
  if (!silent) {
    app.showSnackbar(`Ep. ${ep.number} marcado como visto`);
  }
}

function startAutoWatchTimer(app, token) {
  stopStageTimers();
  const s = app.state.settings;
  if (s.autoMarkWatched === false) return;
  const delay = Number(s.autoMarkDelay ?? 90);
  if (delay < 0) return;

  if (delay === 0) {
    if (!app.state.stage?.isWatched && !app.state.stage?.manuallyUnmarked) {
      markActiveAnimeWatched(app, { silent: true });
    }
    return;
  }

  autoWatchTimer = setInterval(() => {
    const st = app.state.stage;
    if (!st || st.media !== 'anime' || st.sessionToken !== token) {
      stopStageTimers();
      return;
    }
    if (st.loading || st.error || st.isWatched || st.manuallyUnmarked) return;
    if (document.visibilityState !== 'visible') return;

    st.elapsedSeconds += 1;
    updateWatchPillDom(st, app.state.settings);
    if (st.elapsedSeconds >= delay) {
      markActiveAnimeWatched(app, { silent: false });
    }
  }, 1000);
}

export function renderAnimeStageIframeOnly(app) {
  const stage = app.state.stage;
  if (!stage || stage.media !== 'anime') return;
  const box = document.getElementById('player-stage');
  if (!box) return;
  const srv = stage.servers[stage.activeServerIdx] || stage.servers[0];
  if (!srv) return;
  const safeUrl = safeHttpUrl(srv.url);
  if (!safeUrl) {
    box.innerHTML = `<div class="empty-state" style="margin:auto;"><p>URL de servidor no válida.</p></div>`;
    return;
  }

  const sandboxOn = isSandboxActiveForServer(stage, app.state.settings, srv);
  if (srv.kind === 'video') {
    box.innerHTML = `<video id="player-native-video" controls autoplay playsinline src="${escapeHtml(safeUrl)}"></video>`;
  } else {
    const sandboxAttr = sandboxOn
      ? 'sandbox="allow-scripts allow-same-origin allow-forms allow-presentation"'
      : '';
    box.innerHTML = `<iframe src="${escapeHtml(safeUrl)}" ${sandboxAttr} allowfullscreen allow="autoplay *; fullscreen *; picture-in-picture *; encrypted-media *" referrerpolicy="origin"></iframe>`;
  }

  document.querySelectorAll('[data-select-server]').forEach((btn) => {
    btn.classList.toggle('active', Number(btn.dataset.selectServer) === stage.activeServerIdx);
  });

  const sbBtn = document.getElementById('btn-toggle-sandbox');
  if (sbBtn) {
    sbBtn.classList.toggle('hidden', srv.kind === 'video');
    sbBtn.classList.toggle('is-on', sandboxOn);
    sbBtn.textContent = `🛡 Anti-popups (Sandbox): ${sandboxOn ? 'ON' : 'OFF'}`;
  }
}

export function renderStageOverlay(app) {
  const overlay = document.getElementById('stage-overlay');
  const stage = app.state.stage;
  if (!overlay) return;

  if (!stage) {
    stopStageTimers();
    overlay.classList.add('hidden');
    overlay.innerHTML = '';
    return;
  }

  overlay.classList.remove('hidden');
  const settings = app.state.settings;
  const currentUnit = stage.chapters[stage.chapterIndex];
  const src = getSourceForMedia(stage.media, currentUnit?.sourceId);
  const hasPrev = stage.chapterIndex < stage.chapters.length - 1;
  const hasNext = stage.chapterIndex > 0;

  const optionsHtml = stage.chapters
    .map((c, idx) => {
      const cSrc = getSourceForMedia(stage.media, c.sourceId);
      return `<option value="${idx}" ${idx === stage.chapterIndex ? 'selected' : ''}>${escapeHtml(c.title)} [${escapeHtml(cSrc?.shortName || c.sourceId)}]</option>`;
    })
    .join('');

  if (stage.media === 'manga') {
    const isSingle = settings.readerMode === 'single';
    const widthPx = Number(settings.readerWidth) || 860;
    const safeUrl = safeHttpUrl(currentUnit?.url);

    let bodyHtml = '';
    if (stage.loading) {
      bodyHtml = `
        <div class="empty-state" style="margin:auto;">
          <div class="spinner"></div>
          <p>Cargando páginas de ${escapeHtml(currentUnit?.title || '')}...</p>
        </div>
      `;
    } else if (stage.error) {
      bodyHtml = `
        <div class="empty-state" style="margin:auto;">
          <h2>No se pudieron cargar las páginas</h2>
          <p>${escapeHtml(stage.error.message)}</p>
          <div class="empty-actions">
            <button class="btn-primary" type="button" data-stage-retry>↻ Reintentar</button>
            ${
              stage.error.url
                ? `<a class="btn-ghost" href="${escapeHtml(stage.error.url)}" target="_blank" rel="noopener noreferrer">Abrir en ${escapeHtml(src?.name || 'la web')} ↗</a>`
                : ''
            }
          </div>
        </div>
      `;
    } else if (isSingle) {
      const pageUrl = safeHttpUrl(stage.pages[stage.pageIndex] || '');
      const hasFailed = stage.failedPages.has(stage.pageIndex);
      bodyHtml = `
        <div class="reader-page-wrap" style="--reader-width:${widthPx}px;">
          ${
            hasFailed || !pageUrl
              ? `
                <div class="reader-page-error">
                  <p>No se pudo cargar la página ${stage.pageIndex + 1}.</p>
                  <button class="btn-ghost btn-sm" type="button" data-retry-page="${stage.pageIndex}">↻ Reintentar página</button>
                </div>
              `
              : `<img class="reader-page-img single-clickable" src="${escapeHtml(pageUrl)}" data-page-idx="${stage.pageIndex}" alt="Página ${stage.pageIndex + 1}" />`
          }
        </div>
      `;
    } else {
      const pagesHtml = stage.pages
        .map((url, idx) => {
          const safePage = safeHttpUrl(url);
          if (!safePage || stage.failedPages.has(idx)) {
            return `
              <div class="reader-page-wrap" style="--reader-width:${widthPx}px;">
                <div class="reader-page-error">
                  <p>Error al cargar página ${idx + 1}.</p>
                  <button class="btn-ghost btn-sm" type="button" data-retry-page="${idx}">↻ Reintentar página</button>
                </div>
              </div>
            `;
          }
          return `
            <div class="reader-page-wrap" style="--reader-width:${widthPx}px;">
              <img class="reader-page-img" src="${escapeHtml(safePage)}" data-page-idx="${idx}" alt="Página ${idx + 1}" loading="${idx < 3 ? 'eager' : 'lazy'}" decoding="async" />
            </div>
          `;
        })
        .join('');

      bodyHtml = `
        ${pagesHtml}
        <div class="reader-chapter-footer" style="--reader-width:${widthPx}px;">
          <button class="btn-ghost" type="button" data-stage-chapter="${stage.chapterIndex + 1}" ${hasPrev ? '' : 'disabled'}>← Capítulo anterior</button>
          <span class="tabular" style="font-size:12.5px;color:#a8a29e;">${stage.pages.length} páginas</span>
          <button class="btn-primary" type="button" data-stage-chapter="${stage.chapterIndex - 1}" ${hasNext ? '' : 'disabled'}>Siguiente capítulo →</button>
        </div>
      `;
    }

    overlay.innerHTML = `
      <header class="floating-hud ${stage.hudHidden ? 'hud-hidden' : ''}" id="stage-hud">
        <button class="hud-btn" type="button" data-stage-close title="Volver (Esc)">← Volver</button>
        <span class="hud-title" title="${escapeHtml(stage.title)}">${escapeHtml(stage.title)}</span>
        <div class="hud-sep"></div>
        <button class="hud-btn" type="button" data-stage-chapter="${stage.chapterIndex + 1}" ${hasPrev ? '' : 'disabled'} title="Capítulo anterior (Shift+←)">◀</button>
        <select id="stage-unit-select" class="hud-select" aria-label="Seleccionar capítulo">${optionsHtml}</select>
        <button class="hud-btn" type="button" data-stage-chapter="${stage.chapterIndex - 1}" ${hasNext ? '' : 'disabled'} title="Capítulo siguiente (Shift+→)">▶</button>
        <div class="hud-sep"></div>
        <button id="btn-reader-mode" class="hud-btn ${isSingle ? 'active' : ''}" type="button" data-toggle-reader-mode>
          ${isSingle ? 'Página única' : 'Cascada'}
        </button>
        <input id="reader-width-slider" class="hud-slider" type="range" min="520" max="1400" step="20" value="${widthPx}" title="Ancho: ${widthPx}px" aria-label="Ancho de lectura" />
        <button id="btn-stage-unmark" class="hud-btn" type="button" data-stage-unmark title="Marcar capítulo como no leído">
          ${stage.isRead ? 'No leído' : 'Marcar leído'}
        </button>
        <button class="hud-btn" type="button" data-stage-fullscreen title="Pantalla completa (F)">⛶</button>
        ${safeUrl ? `<a class="hud-btn" href="${escapeHtml(safeUrl)}" target="_blank" rel="noopener noreferrer" title="Abrir original">↗</a>` : ''}
      </header>

      <div id="reader-scroll" class="reader-scroll">${bodyHtml}</div>

      ${
        isSingle && !stage.loading && !stage.error && stage.pages.length > 0
          ? `
            <div class="single-page-footer">
              <button class="hud-btn" type="button" data-stage-page="${stage.pageIndex - 1}" ${stage.pageIndex <= 0 && !hasPrev ? 'disabled' : ''}>◀ Anterior</button>
              <span class="tabular" style="font-size:12.5px;font-weight:700;">Pág. ${stage.pageIndex + 1} / ${stage.pages.length}</span>
              <button class="hud-btn" type="button" data-stage-page="${stage.pageIndex + 1}" ${stage.pageIndex >= stage.pages.length - 1 && !hasNext ? 'disabled' : ''}>Siguiente ▶</button>
            </div>
          `
          : ''
      }
    `;

    const scroller = document.getElementById('reader-scroll');
    if (scroller && !stage.loading && !stage.error) {
      scroller.querySelectorAll('img.reader-page-img').forEach((img) => {
        img.addEventListener(
          'error',
          () => {
            const idx = Number(img.dataset.pageIdx);
            if (Number.isFinite(idx) && app.state.stage?.media === 'manga') {
              app.state.stage.failedPages.add(idx);
              renderStageOverlay(app);
            }
          },
          { once: true }
        );
      });

      if (!isSingle) {
        scroller.addEventListener('scroll', () => {
          clearTimeout(scrollSaveTimer);
          scrollSaveTimer = setTimeout(() => {
            const st = app.state.stage;
            if (!st || st.media !== 'manga') return;
            const ch = st.chapters[st.chapterIndex];
            const maxScroll = scroller.scrollHeight - scroller.clientHeight;
            if (ch && maxScroll > 0) {
              saveChapterPosition(ch.sourceId, ch.id, {
                scrollPct: scroller.scrollTop / maxScroll,
                pageIndex: 0
              });
            }
          }, 300);
        });
      }
    }
    return;
  }

  const linkedDetails = (app.state.detail.details || []).filter(
    (d) => Array.isArray(d.chapters) && d.chapters.length > 0
  );
  const sourceSwitcherHtml =
    linkedDetails.length > 1
      ? `<select id="player-source-select" class="hud-select" aria-label="Cambiar fuente del episodio">${linkedDetails
          .map((d) => {
            const dSrc = getSourceForMedia('anime', d.sourceId);
            return `<option value="${escapeHtml(d.sourceId)}" ${d.sourceId === currentUnit?.sourceId ? 'selected' : ''}>${escapeHtml(dSrc?.name || d.sourceId)}</option>`;
          })
          .join('')}</select>`
      : '';

  let stageBodyHtml = '';
  if (stage.loading) {
    stageBodyHtml = `
      <div class="player-video-box" style="display:grid;place-items:center;">
        <div class="empty-state" style="margin:0;">
          <div class="spinner"></div>
          <p>Cargando servidores de ${escapeHtml(currentUnit?.title || '')} (${escapeHtml(src?.name || '')})...</p>
        </div>
      </div>
    `;
  } else if (stage.error) {
    const otherSourceBtns = linkedDetails
      .filter((d) => d.sourceId !== currentUnit?.sourceId)
      .map((d) => {
        const dSrc = getSourceForMedia('anime', d.sourceId);
        return `<button class="btn-ghost" type="button" data-switch-player-source="${escapeHtml(d.sourceId)}">Probar en ${escapeHtml(dSrc?.name || d.sourceId)}</button>`;
      })
      .join('');

    stageBodyHtml = `
      <div class="cloudflare-banner" role="alert">
        <h2>${stage.error.code === 'CLOUDFLARE_CHALLENGE' ? 'Verificación de Cloudflare requerida' : 'No se pudo cargar el reproductor'}</h2>
        <p>${escapeHtml(stage.error.message)} Puedes abrir este episodio en ${escapeHtml(src?.name || 'la web')} y AnImal lo marcará automáticamente al verlo allá.</p>
        <div class="cloudflare-banner-actions">
          ${
            stage.episodeUrl
              ? `<a class="btn-primary" href="${escapeHtml(stage.episodeUrl)}" target="_blank" rel="noopener noreferrer">Abrir episodio en ${escapeHtml(src?.name || 'la web')} ↗</a>`
              : ''
          }
          ${otherSourceBtns}
          <button class="btn-ghost" type="button" data-stage-retry>↻ Reintentar</button>
        </div>
      </div>
    `;
  } else {
    const activeSrv = stage.servers[stage.activeServerIdx] || stage.servers[0];
    const sandboxOn = isSandboxActiveForServer(stage, settings, activeSrv);
    const chipsHtml = stage.servers
      .map((srv, idx) => {
        const cleanTag = srv.cleanServer ? '<span class="server-clean-tag" title="Servidor limpio / directo">✦</span>' : '';
        return `
          <button
            class="server-chip ${idx === stage.activeServerIdx ? 'active' : ''}"
            type="button"
            data-select-server="${idx}"
          >
            ${cleanTag}
            <span>${escapeHtml(srv.name)}</span>
            <span class="server-lang-tag">${escapeHtml(srv.lang || 'SUB')}</span>
          </button>
        `;
      })
      .join('');

    stageBodyHtml = `
      <div id="player-stage" class="player-video-box"></div>
      <div class="player-tray">
        <div class="player-tray-head">
          <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
            <strong>Servidores (${stage.servers.length})</strong>
            <span class="player-help-hint">Si un servidor no carga, desactiva Anti-popups o cambia de servidor.</span>
          </div>
          <button
            id="btn-toggle-sandbox"
            class="sandbox-toggle-btn ${sandboxOn ? 'is-on' : ''} ${activeSrv?.kind === 'video' ? 'hidden' : ''}"
            type="button"
            data-toggle-sandbox
          >🛡 Anti-popups (Sandbox): ${sandboxOn ? 'ON' : 'OFF'}</button>
        </div>
        <div class="server-chips">${chipsHtml}</div>
      </div>
    `;
  }

  overlay.innerHTML = `
    <header class="floating-hud" id="stage-hud">
      <button class="hud-btn" type="button" data-stage-close title="Volver (Esc)">← Volver</button>
      <span class="hud-title" title="${escapeHtml(stage.title)}">${escapeHtml(stage.title)}</span>
      <div class="hud-sep"></div>
      <button class="hud-btn" type="button" data-stage-chapter="${stage.chapterIndex + 1}" ${hasPrev ? '' : 'disabled'} title="Episodio anterior (Shift+←)">◀</button>
      <select id="stage-unit-select" class="hud-select" aria-label="Seleccionar episodio">${optionsHtml}</select>
      <button class="hud-btn" type="button" data-stage-chapter="${stage.chapterIndex - 1}" ${hasNext ? '' : 'disabled'} title="Episodio siguiente (Shift+→)">▶</button>
      ${sourceSwitcherHtml}
      <div class="hud-sep"></div>
      <button
        id="player-watch-pill"
        class="hud-btn ${stage.isWatched ? 'is-watched' : ''}"
        type="button"
        data-toggle-watch-pill
      >${escapeHtml(formatWatchPillText(stage, settings))}</button>
      <button id="btn-stage-cinema" class="hud-btn ${stage.cinemaMode ? 'active' : ''}" type="button" data-toggle-cinema title="Modo Cine (C)">Cine</button>
      <button class="hud-btn" type="button" data-stage-fullscreen title="Pantalla completa (F)">⛶</button>
      ${stage.episodeUrl ? `<a class="hud-btn" href="${escapeHtml(stage.episodeUrl)}" target="_blank" rel="noopener noreferrer" title="Abrir original">↗</a>` : ''}
    </header>

    <div class="player-stage-wrap ${stage.cinemaMode ? 'cinema-mode' : ''}">
      ${stageBodyHtml}
    </div>
  `;

  if (!stage.loading && !stage.error) {
    renderAnimeStageIframeOnly(app);
  }
}

export async function handleStageInteraction(app, target) {
  const stage = app.state.stage;
  if (!stage) return false;

  if (target.closest('[data-stage-close]')) {
    app.closeStage();
    return true;
  }

  const chapBtn = target.closest('[data-stage-chapter]');
  if (chapBtn && !chapBtn.disabled) {
    const idx = Number(chapBtn.dataset.stageChapter);
    if (stage.media === 'manga') {
      await openMangaStage(app, {
        chapters: stage.chapters,
        chapterIndex: idx,
        entryKey: stage.entryKey,
        title: stage.title,
        cover: stage.cover
      });
    } else {
      await openAnimeStage(app, {
        chapters: stage.chapters,
        chapterIndex: idx,
        entryKey: stage.entryKey,
        title: stage.title,
        cover: stage.cover
      });
    }
    return true;
  }

  if (target.closest('[data-stage-retry]')) {
    if (stage.media === 'manga') {
      await openMangaStage(app, {
        chapters: stage.chapters,
        chapterIndex: stage.chapterIndex,
        entryKey: stage.entryKey,
        title: stage.title,
        cover: stage.cover,
        skipRestore: true
      });
    } else {
      await openAnimeStage(app, {
        chapters: stage.chapters,
        chapterIndex: stage.chapterIndex,
        entryKey: stage.entryKey,
        title: stage.title,
        cover: stage.cover
      });
    }
    return true;
  }

  const retryPageBtn = target.closest('[data-retry-page]');
  if (retryPageBtn && stage.media === 'manga') {
    const idx = Number(retryPageBtn.dataset.retryPage);
    stage.failedPages.delete(idx);
    renderStageOverlay(app);
    return true;
  }

  if (target.closest('[data-toggle-reader-mode]') && stage.media === 'manga') {
    const nextMode = app.state.settings.readerMode === 'single' ? 'vertical' : 'single';
    app.state.settings = await saveSettings({ readerMode: nextMode });
    renderStageOverlay(app);
    return true;
  }

  if (target.closest('[data-stage-unmark]') && stage.media === 'manga') {
    const ch = stage.chapters[stage.chapterIndex];
    if (!ch) return true;
    if (stage.isRead) {
      const nextSet = await unmarkItemConsumed('manga', {
        entryKey: stage.entryKey,
        variants: [ch]
      });
      stage.isRead = false;
      app.state.detail.progressSet = nextSet;
      app.showSnackbar(`${ch.title} marcado como no leído`);
    } else {
      const nextSet = await markItemConsumed('manga', {
        entryKey: stage.entryKey,
        sourceId: ch.sourceId,
        mangaId: ch.mangaId,
        chapterId: ch.id,
        chapterNumber: ch.number
      });
      stage.isRead = true;
      app.state.detail.progressSet = nextSet;
      app.showSnackbar(`${ch.title} marcado como leído`);
    }
    await app.refreshLibraries('manga');
    renderStageOverlay(app);
    return true;
  }

  const pageBtn = target.closest('[data-stage-page]');
  if (pageBtn && stage.media === 'manga') {
    await navigateMangaSinglePage(app, Number(pageBtn.dataset.stagePage));
    return true;
  }

  if (target.classList?.contains('single-clickable') && stage.media === 'manga') {
    await navigateMangaSinglePage(app, stage.pageIndex + 1);
    return true;
  }

  const srvBtn = target.closest('[data-select-server]');
  if (srvBtn && stage.media === 'anime') {
    const idx = Number(srvBtn.dataset.selectServer);
    if (idx >= 0 && idx < stage.servers.length) {
      stage.activeServerIdx = idx;
      stage.sandboxOverride = null;
      const ep = stage.chapters[stage.chapterIndex];
      savePreferredServer(ep.sourceId, stage.servers[idx].name).catch(() => {});
      renderAnimeStageIframeOnly(app);
    }
    return true;
  }

  if (target.closest('[data-toggle-sandbox]') && stage.media === 'anime') {
    const activeSrv = stage.servers[stage.activeServerIdx] || stage.servers[0];
    const current = isSandboxActiveForServer(stage, app.state.settings, activeSrv);
    stage.sandboxOverride = !current;
    renderAnimeStageIframeOnly(app);
    return true;
  }

  if (target.closest('[data-toggle-watch-pill]') && stage.media === 'anime') {
    const ep = stage.chapters[stage.chapterIndex];
    if (!ep) return true;
    if (stage.isWatched) {
      stage.isWatched = false;
      stage.manuallyUnmarked = true;
      stopStageTimers();
      const nextSet = await unmarkItemConsumed('anime', {
        entryKey: stage.entryKey,
        variants: [ep]
      });
      app.state.detail.progressSet = nextSet;
      await app.refreshLibraries('anime');
      updateWatchPillDom(stage, app.state.settings);
      app.showSnackbar(`Ep. ${ep.number} marcado como no visto`);
    } else {
      await markActiveAnimeWatched(app, { silent: false });
    }
    return true;
  }

  if (target.closest('[data-toggle-cinema]') && stage.media === 'anime') {
    stage.cinemaMode = !stage.cinemaMode;
    renderStageOverlay(app);
    return true;
  }

  const switchSrcBtn = target.closest('[data-switch-player-source]');
  if (switchSrcBtn && stage.media === 'anime') {
    await switchAnimePlayerSource(app, switchSrcBtn.dataset.switchPlayerSource);
    return true;
  }

  if (target.closest('[data-stage-fullscreen]')) {
    toggleFullscreen();
    return true;
  }

  return false;
}

export async function switchAnimePlayerSource(app, targetSourceId) {
  const stage = app.state.stage;
  if (!stage || stage.media !== 'anime') return;
  const currentEp = stage.chapters[stage.chapterIndex];
  const targetDetail = (app.state.detail.details || []).find(
    (d) => d.sourceId === targetSourceId && Array.isArray(d.chapters) && d.chapters.length > 0
  );
  if (!targetDetail) return;

  const targetNum = parseChapterNumber(currentEp?.number);
  const newChapters = [...targetDetail.chapters].sort(
    (a, b) => parseChapterNumber(b.number) - parseChapterNumber(a.number)
  );
  let newIdx = newChapters.findIndex((c) => parseChapterNumber(c.number) === targetNum);
  if (newIdx === -1) newIdx = 0;

  await openAnimeStage(app, {
    chapters: newChapters,
    chapterIndex: newIdx,
    entryKey: stage.entryKey,
    title: stage.title,
    cover: stage.cover
  });
}

export async function navigateMangaSinglePage(app, targetPageIdx) {
  const stage = app.state.stage;
  if (!stage || stage.media !== 'manga' || stage.loading || stage.error) return;
  const total = stage.pages.length;
  if (total === 0) return;

  if (targetPageIdx < 0) {
    if (stage.chapterIndex < stage.chapters.length - 1) {
      await openMangaStage(app, {
        chapters: stage.chapters,
        chapterIndex: stage.chapterIndex + 1,
        entryKey: stage.entryKey,
        title: stage.title,
        cover: stage.cover,
        skipRestore: true
      });
    }
    return;
  }

  if (targetPageIdx >= total) {
    if (stage.chapterIndex > 0) {
      await openMangaStage(app, {
        chapters: stage.chapters,
        chapterIndex: stage.chapterIndex - 1,
        entryKey: stage.entryKey,
        title: stage.title,
        cover: stage.cover,
        skipRestore: true
      });
    } else {
      app.showSnackbar('Llegaste al final del último capítulo disponible');
    }
    return;
  }

  stage.pageIndex = targetPageIdx;
  const ch = stage.chapters[stage.chapterIndex];
  if (ch) {
    saveChapterPosition(ch.sourceId, ch.id, { scrollPct: 0, pageIndex: targetPageIdx }).catch(() => {});
  }
  renderStageOverlay(app);
  const scroller = document.getElementById('reader-scroll');
  if (scroller) scroller.scrollTop = 0;
}

export function toggleFullscreen() {
  if (!document.fullscreenEnabled) return;
  if (document.fullscreenElement) {
    document.exitFullscreen().catch(() => {});
  } else {
    const overlay = document.getElementById('stage-overlay');
    const target = overlay && !overlay.classList.contains('hidden') ? overlay : document.documentElement;
    target.requestFullscreen().catch(() => {});
  }
}
