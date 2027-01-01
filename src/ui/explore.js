import { getMediaConfig } from '../domain.js';
import { getAllSourcesForMedia, getSourceForMedia } from '../sources/registry.js';
import { findLibraryEntry, safeHttpUrl } from '../storage.js';
import {
  escapeHtml,
  formatUnitNumber,
  groupRecentEpisodes,
  renderSmartCoverHtml,
  unifySearchResults
} from './utils.js';

export async function loadExploreData(app, { force = false } = {}) {
  const media = app.state.media;
  const query = app.state.omnibarScope === 'sources' ? app.state.omnibarQuery.trim() : '';
  const exp = app.state.explore[media];

  if (getAllSourcesForMedia(media).length === 0) {
    exp.loading = false;
    exp.errors = [];
    app.renderMainOnly();
    return;
  }

  if (media === 'anime' && !query) {
    if (!force && exp.recentLoaded && exp.recentRaw.length > 0) {
      app.renderMainOnly();
      return;
    }
    const token = ++exp.loadToken;
    exp.loading = true;
    exp.errors = [];
    app.renderMainOnly();

    const sources = getAllSourcesForMedia('anime');
    const settled = await Promise.allSettled(sources.map((s) => s.getRecentEpisodes()));
    if (exp.loadToken !== token) return;

    const all = [];
    const errors = [];
    settled.forEach((res, idx) => {
      if (res.status === 'fulfilled' && Array.isArray(res.value)) {
        all.push(...res.value);
      } else if (res.status === 'rejected') {
        errors.push({
          sourceId: sources[idx].id,
          name: sources[idx].name,
          url: safeHttpUrl(res.reason?.url || sources[idx].homeUrl),
          code: res.reason?.code || 'FETCH_ERROR',
          message: res.reason?.message || 'Error al cargar episodios recientes'
        });
      }
    });

    const interleaved = [];
    const buckets = sources.map((s) => all.filter((ep) => ep.sourceId === s.id));
    const maxLen = Math.max(0, ...buckets.map((b) => b.length));
    for (let i = 0; i < maxLen; i++) {
      for (const b of buckets) {
        if (b[i]) interleaved.push(b[i]);
      }
    }

    exp.recentRaw = interleaved;
    exp.recentLoaded = true;
    exp.errors = errors;
    exp.loading = false;
    app.renderMainOnly();
    return;
  }

  const targetSources =
    exp.source === 'all'
      ? getAllSourcesForMedia(media)
      : [getSourceForMedia(media, exp.source)].filter(Boolean);

  if (
    !force &&
    exp.lastQuery === query &&
    exp.lastSource === exp.source &&
    exp.resultsLoaded
  ) {
    app.renderMainOnly();
    return;
  }

  const token = ++exp.loadToken;
  exp.loading = true;
  exp.errors = [];
  exp.lastQuery = query;
  exp.lastSource = exp.source;
  app.renderMainOnly();

  const settled = await Promise.allSettled(
    targetSources.map((src) => {
      if (media === 'manga' && src.capabilities?.includeNsfw) {
        return src.search(query, { includeNsfw: Boolean(app.state.settings.manhwawebIncludeNsfw) });
      }
      return src.search(query);
    })
  );

  if (exp.loadToken !== token) return;

  const buckets = [];
  const errors = [];
  settled.forEach((res, idx) => {
    if (res.status === 'fulfilled' && Array.isArray(res.value)) {
      buckets.push(res.value);
    } else if (res.status === 'rejected') {
      errors.push({
        sourceId: targetSources[idx].id,
        name: targetSources[idx].name,
        url: safeHttpUrl(res.reason?.url || targetSources[idx].homeUrl),
        code: res.reason?.code || 'FETCH_ERROR',
        message: res.reason?.message || 'Error al consultar la fuente'
      });
    }
  });

  const merged = [];
  const maxLen = Math.max(0, ...buckets.map((b) => b.length));
  for (let i = 0; i < maxLen; i++) {
    for (const b of buckets) {
      if (b[i]) merged.push(b[i]);
    }
  }

  exp.searchRaw = merged;
  exp.resultsLoaded = true;
  exp.errors = errors;
  exp.loading = false;
  app.renderMainOnly();
}

export function renderExploreFilterStrip(state, container) {
  const media = state.media;
  const exp = state.explore[media];
  const query = state.omnibarScope === 'sources' ? state.omnibarQuery.trim() : '';
  const sources = getAllSourcesForMedia(media);

  if (media === 'anime' && !query) {
    const grouped = state.settings.groupRecentEpisodes !== false;
    container.innerHTML = `
      <div class="segment-control" role="tablist" aria-label="Filtrar idioma">
        <button class="seg-btn ${exp.animeLang === 'all' ? 'active' : ''}" type="button" data-explore-lang="all">Todos</button>
        <button class="seg-btn ${exp.animeLang === 'SUB' ? 'active' : ''}" type="button" data-explore-lang="SUB">SUB</button>
        <button class="seg-btn ${exp.animeLang === 'LAT' ? 'active' : ''}" type="button" data-explore-lang="LAT">Latino</button>
      </div>
      <div class="filter-selects">
        <div class="segment-control" role="tablist" aria-label="Filtrar fuente">
          <button class="seg-btn ${exp.source === 'all' ? 'active' : ''}" type="button" data-explore-source="all">Todas</button>
          ${sources
            .map(
              (s) =>
                `<button class="seg-btn ${exp.source === s.id ? 'active' : ''}" type="button" data-explore-source="${escapeHtml(s.id)}">${escapeHtml(s.name)}</button>`
            )
            .join('')}
        </div>
        <label class="toggle-inline">
          <input id="toggle-group-recent" type="checkbox" ${grouped ? 'checked' : ''} />
          <span>Agrupar</span>
        </label>
      </div>
    `;
    return;
  }

  container.innerHTML = `
    <div class="segment-control" role="tablist" aria-label="Fuente de búsqueda">
      <button class="seg-btn ${exp.source === 'all' ? 'active' : ''}" type="button" data-explore-source="all">Todas</button>
      ${sources
        .map(
          (s) =>
            `<button class="seg-btn ${exp.source === s.id ? 'active' : ''}" type="button" data-explore-source="${escapeHtml(s.id)}">${escapeHtml(s.name)}</button>`
        )
        .join('')}
    </div>
    <div class="filter-selects">
      <label class="toggle-inline">
        <input id="toggle-explore-unify" type="checkbox" ${exp.unify ? 'checked' : ''} />
        <span>Unificar duplicados</span>
      </label>
    </div>
  `;
}

function renderPartialErrorBanner(errors) {
  if (!Array.isArray(errors) || errors.length === 0) return '';
  const summary = errors
    .map((e) => `${e.name}${e.code === 'CLOUDFLARE_CHALLENGE' ? ' (Cloudflare)' : ''}`)
    .join(', ');
  const cfErr = errors.find((e) => e.code === 'CLOUDFLARE_CHALLENGE' && e.url);

  return `
    <div class="partial-error-banner" role="status">
      <div>
        <strong>Algunas fuentes no respondieron:</strong> ${escapeHtml(summary)}.
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        ${
          cfErr
            ? `<a class="btn-ghost btn-sm" href="${escapeHtml(cfErr.url)}" target="_blank" rel="noopener noreferrer">Verificar ${escapeHtml(cfErr.name)} ↗</a>`
            : ''
        }
        <button class="btn-ghost btn-sm" type="button" data-explore-retry>↻ Reintentar</button>
      </div>
    </div>
  `;
}

export function renderExploreView(state, container) {
  const media = state.media;
  const cfg = getMediaConfig(media);
  const exp = state.explore[media];
  const query = state.omnibarScope === 'sources' ? state.omnibarQuery.trim() : '';
  const density = state.settings.density || 'M';
  const lib = state.libraries[media] || {};

  if (getAllSourcesForMedia(media).length === 0) {
    container.innerHTML = `
      <div class="empty-state">
        <h3>Sin fuentes de ${escapeHtml(cfg.label.toLowerCase())} activas</h3>
        <p>AnImal inicia en blanco para que tú elijas desde qué páginas traer contenido. Activa una fuente desde el catálogo de GitHub o importa un archivo .json.</p>
        <button class="btn-primary" type="button" data-go-settings-sources>Elegir fuentes en Ajustes</button>
      </div>
    `;
    return;
  }

  if (media === 'anime' && !query) {
    if (exp.loading) {
      const skels = Array.from({ length: 8 }, () => '<div class="skeleton-thumb-16x9"></div>').join('');
      container.innerHTML = `<div class="recent-grid">${skels}</div>`;
      return;
    }

    const filteredRaw = exp.recentRaw.filter((ep) => {
      if (exp.source !== 'all' && ep.sourceId !== exp.source) return false;
      if (exp.animeLang !== 'all' && (ep.langTag || 'SUB') !== exp.animeLang) return false;
      return true;
    });

    const groupedEnabled = state.settings.groupRecentEpisodes !== false;
    const cards = groupedEnabled
      ? groupRecentEpisodes(filteredRaw)
      : filteredRaw.map((ep, idx) => ({
          groupKey: `${ep.sourceId}:${ep.animeId}:${ep.episodeId}:${idx}`,
          title: ep.title,
          episodeNumber: ep.episodeNumber,
          cover: ep.cover || ep.animeCover || '',
          animeCover: ep.animeCover || ep.cover || '',
          langTag: ep.langTag || 'SUB',
          variants: [ep]
        }));

    if (cards.length === 0) {
      container.innerHTML = `
        ${renderPartialErrorBanner(exp.errors)}
        <div class="empty-state">
          <h2>Sin episodios recientes visibles</h2>
          <p>Prueba cambiar el filtro de idioma/fuente o recargar los estrenos.</p>
          <div class="empty-actions">
            <button class="btn-primary" type="button" data-explore-retry>↻ Recargar estrenos</button>
          </div>
        </div>
      `;
      return;
    }

    const cardsHtml = cards
      .map((card, cardIdx) => {
        const selectedIdx = exp.selectedRecentVariant[card.groupKey] || 0;
        const activeEp = card.variants[selectedIdx] || card.variants[0];
        const epNumLabel = formatUnitNumber(activeEp.episodeNumber);
        const sourceChips = card.variants
          .map((v, vIdx) => {
            const sObj = getSourceForMedia('anime', v.sourceId);
            return `
              <button
                class="source-mini-chip ${vIdx === selectedIdx ? 'active' : ''}"
                type="button"
                data-recent-pick-source="${escapeHtml(card.groupKey)}"
                data-variant-idx="${vIdx}"
              >${escapeHtml(sObj?.name || v.sourceId)}</button>
            `;
          })
          .join('');

        const staggerAttr = state.animateStagger && cardIdx < 12 ? ` style="--stagger-i:${cardIdx}"` : '';
        const staggerClass = state.animateStagger && cardIdx < 12 ? 'stagger-enter' : '';

        return `
          <article class="recent-ep-item ${staggerClass}" data-recent-card="${cardIdx}"${staggerAttr}>
            <div class="recent-thumb-wrap">
              ${renderSmartCoverHtml({ url: activeEp.cover || card.cover, title: card.title, persist: false })}
              <span class="recent-ep-badge tabular">Ep. ${escapeHtml(epNumLabel)}</span>
              <span class="recent-lang-badge">${escapeHtml(activeEp.langTag || 'SUB')}</span>
              <div class="recent-overlay-actions">
                <button
                  class="recent-play-btn"
                  type="button"
                  data-recent-play="${escapeHtml(card.groupKey)}"
                >▶ Ver</button>
                <button
                  class="recent-ficha-btn"
                  type="button"
                  data-recent-ficha="${escapeHtml(card.groupKey)}"
                >Ficha</button>
              </div>
            </div>
            <div class="poster-meta">
              <button
                class="poster-title-btn"
                type="button"
                data-recent-ficha="${escapeHtml(card.groupKey)}"
              >${escapeHtml(card.title)}</button>
              <div class="recent-sources-row">${sourceChips}</div>
            </div>
          </article>
        `;
      })
      .join('');

    exp._renderedRecentMap = new Map(cards.map((c) => [c.groupKey, c]));
    container.innerHTML = `${renderPartialErrorBanner(exp.errors)}<div class="recent-grid">${cardsHtml}</div>`;
    return;
  }

  if (exp.loading) {
    const skels = Array.from({ length: 12 }, () => '<div class="skeleton-poster"></div>').join('');
    container.innerHTML = `<div class="poster-grid" data-density="${escapeHtml(density)}">${skels}</div>`;
    return;
  }

  const displayList = exp.unify
    ? unifySearchResults(exp.searchRaw)
    : exp.searchRaw.map((item, idx) => ({
        id: `${item.sourceId}:${item.id}:${idx}`,
        title: item.title,
        cover: item.cover,
        status: item.status,
        langTag: item.langTag,
        altTitles: item.altTitles || [],
        sources: [item]
      }));

  exp._renderedSearchMap = new Map(displayList.map((c) => [c.id, c]));

  if (displayList.length === 0) {
    container.innerHTML = `
      ${renderPartialErrorBanner(exp.errors)}
      <div class="empty-state">
        <h2>${query ? `Sin resultados para "${escapeHtml(query)}"` : `Explorar ${escapeHtml(cfg.label)}`}</h2>
        <p>${query ? 'Prueba con el título en inglés, japonés o cambia la fuente seleccionada.' : 'Escribe un título en la barra superior o recarga el catálogo.'}</p>
        <div class="empty-actions">
          <button class="btn-primary" type="button" data-explore-retry>↻ Reintentar</button>
        </div>
      </div>
    `;
    return;
  }

  const cardsHtml = displayList
    .map((card) => {
      const existing = card.sources
        .map((s) => findLibraryEntry(lib, { sourceId: s.sourceId, id: s.id, title: card.title, altTitles: card.altTitles }))
        .find(Boolean);
      const isSaved = Boolean(existing?.entry);

      const srcNames = card.sources
        .map((s) => getSourceForMedia(media, s.sourceId)?.shortName || s.sourceId)
        .join(' · ');

      return `
        <article class="poster-item media-card">
          <div class="poster-frame">
            <button
              class="poster-open-btn"
              type="button"
              data-open-search-card="${escapeHtml(card.id)}"
              aria-label="Ver ficha de ${escapeHtml(card.title)}"
            >
              ${renderSmartCoverHtml({ url: card.cover, title: card.title, persist: false })}
            </button>
            ${isSaved ? '<span class="poster-badge in-lib">En biblioteca</span>' : ''}
            <div class="poster-hover-scrim">
              ${
                isSaved
                  ? `<button class="quick-resume-btn" type="button" data-open-detail="${escapeHtml(existing.entry.key)}">Abrir ficha</button>`
                  : `<button class="quick-resume-btn" type="button" data-save-search-card="${escapeHtml(card.id)}">+ Guardar</button>`
              }
            </div>
          </div>
          <div class="poster-meta">
            <button class="poster-title-btn" type="button" data-open-search-card="${escapeHtml(card.id)}">${escapeHtml(card.title)}</button>
            <div class="poster-sub">
              <span>${escapeHtml(card.status || card.langTag || cfg.singular)}</span>
              <span class="sources-label">${escapeHtml(srcNames)}</span>
            </div>
          </div>
        </article>
      `;
    })
    .join('');

  container.innerHTML = `${renderPartialErrorBanner(exp.errors)}<div class="poster-grid" data-density="${escapeHtml(density)}">${cardsHtml}</div>`;
}
