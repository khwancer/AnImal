import { getMediaConfig } from '../domain.js';
import { getAllSourcesForMedia, getSourceForMedia } from '../sources/registry.js';
import { normalizeTitle } from '../storage.js';
import {
  escapeHtml,
  formatUnitNumber,
  getEntryProgressStats,
  renderSmartCoverHtml
} from './utils.js';

export function getLibraryEntries(state, media = state.media) {
  return Object.values(state.libraries[media] || {});
}

export function getLibraryProgressCounts(entries) {
  let pending = 0;
  let caughtup = 0;
  let favorites = 0;

  for (const entry of entries) {
    const stats = getEntryProgressStats(entry);
    if (entry.favorite) favorites++;
    if (stats.pending > 0 && entry.readingStatus !== 'completed') {
      pending++;
    } else if (stats.isCaughtUp) {
      caughtup++;
    }
  }

  return {
    all: entries.length,
    pending,
    caughtup,
    favorites
  };
}

export function getFilteredLibrary(state) {
  const media = state.media;
  const cfg = getMediaConfig(media);
  const filters = state.filters[media];
  const entries = getLibraryEntries(state, media);
  const queryNorm =
    state.omnibarScope === 'library' ? normalizeTitle(state.omnibarQuery) : '';

  const filtered = entries.filter((entry) => {
    if (queryNorm) {
      const haystack = [entry.title, ...(entry.altTitles || [])]
        .map((t) => normalizeTitle(t))
        .join(' ');
      if (!haystack.includes(queryNorm)) return false;
    }

    const stats = getEntryProgressStats(entry);
    if (filters.progress === 'pending') {
      if (!(stats.pending > 0 && entry.readingStatus !== 'completed')) return false;
    } else if (filters.progress === 'caughtup') {
      if (!stats.isCaughtUp) return false;
    } else if (filters.progress === 'favorites') {
      if (!entry.favorite) return false;
    }

    if (filters.source !== 'all') {
      if (filters.source === 'manual') {
        if (!entry.externalOnly) return false;
      } else {
        const hasSrc = (entry.sources || []).some((s) => s.sourceId === filters.source);
        if (!hasSrc) return false;
      }
    }

    if (filters.status !== 'all') {
      const expected = filters.status === 'active' ? cfg.activeStatusKey : filters.status;
      if ((entry.readingStatus || cfg.activeStatusKey) !== expected) return false;
    }

    return true;
  });

  filtered.sort((a, b) => {
    const sa = getEntryProgressStats(a);
    const sb = getEntryProgressStats(b);

    if (filters.sort === 'alpha') {
      return String(a.title || '').localeCompare(String(b.title || ''), 'es');
    }
    if (filters.sort === 'recent') {
      return (b.updatedAt || 0) - (a.updatedAt || 0);
    }
    if (filters.sort === 'unread') {
      if (sb.pending !== sa.pending) return sb.pending - sa.pending;
      return (b.updatedAt || 0) - (a.updatedAt || 0);
    }
    if (filters.sort === 'favorites') {
      if (Number(Boolean(b.favorite)) !== Number(Boolean(a.favorite))) {
        return Number(Boolean(b.favorite)) - Number(Boolean(a.favorite));
      }
      return (b.updatedAt || 0) - (a.updatedAt || 0);
    }

    const aHasPend = sa.pending > 0 && a.readingStatus !== 'completed' ? 1 : 0;
    const bHasPend = sb.pending > 0 && b.readingStatus !== 'completed' ? 1 : 0;
    if (bHasPend !== aHasPend) return bHasPend - aHasPend;
    if (Number(Boolean(b.favorite)) !== Number(Boolean(a.favorite))) {
      return Number(Boolean(b.favorite)) - Number(Boolean(a.favorite));
    }
    return (b.updatedAt || 0) - (a.updatedAt || 0);
  });

  return filtered;
}

export function renderLibraryFilterStrip(state, container) {
  const media = state.media;
  const cfg = getMediaConfig(media);
  const filters = state.filters[media];
  const entries = getLibraryEntries(state, media);
  const counts = getLibraryProgressCounts(entries);

  const sourceCounts = new Map();
  let manualCount = 0;
  for (const entry of entries) {
    if (entry.externalOnly) {
      manualCount++;
      continue;
    }
    const seen = new Set();
    for (const s of entry.sources || []) {
      if (!s.sourceId || s.sourceId === 'manual' || seen.has(s.sourceId)) continue;
      seen.add(s.sourceId);
      sourceCounts.set(s.sourceId, (sourceCounts.get(s.sourceId) || 0) + 1);
    }
  }

  const allSources = getAllSourcesForMedia(media);
  const sourceOpts = ['<option value="all">Todas las fuentes</option>'];
  for (const src of allSources) {
    const count = sourceCounts.get(src.id) || 0;
    if (count > 0) {
      sourceOpts.push(
        `<option value="${escapeHtml(src.id)}" ${filters.source === src.id ? 'selected' : ''}>${escapeHtml(src.name)} (${count})</option>`
      );
    }
  }
  if (manualCount > 0) {
    sourceOpts.push(
      `<option value="manual" ${filters.source === 'manual' ? 'selected' : ''}>Enlace manual (${manualCount})</option>`
    );
  }

  if (
    filters.source !== 'all' &&
    ((filters.source === 'manual' && manualCount === 0) ||
      (filters.source !== 'manual' && !sourceCounts.get(filters.source)))
  ) {
    filters.source = 'all';
  }

  container.innerHTML = `
    <div class="segment-control" role="tablist" aria-label="Filtrar por progreso">
      <button class="seg-btn ${filters.progress === 'all' ? 'active' : ''}" type="button" data-filter-progress="all">
        Todos <span class="count tabular">${counts.all}</span>
      </button>
      <button class="seg-btn ${filters.progress === 'pending' ? 'active' : ''}" type="button" data-filter-progress="pending">
        ${escapeHtml(cfg.pendingLabel)} <span class="count tabular">${counts.pending}</span>
      </button>
      <button class="seg-btn ${filters.progress === 'caughtup' ? 'active' : ''}" type="button" data-filter-progress="caughtup">
        Al día <span class="count tabular">${counts.caughtup}</span>
      </button>
      <button class="seg-btn ${filters.progress === 'favorites' ? 'active' : ''}" type="button" data-filter-progress="favorites">
        Favoritos <span class="count tabular">${counts.favorites}</span>
      </button>
    </div>

    <div class="filter-selects">
      <select id="filter-source" class="clean-select" aria-label="Filtrar por fuente">
        ${sourceOpts.join('')}
      </select>
      <select id="filter-status" class="clean-select" aria-label="Filtrar por estado">
        <option value="all" ${filters.status === 'all' ? 'selected' : ''}>Todos los estados</option>
        <option value="active" ${filters.status === 'active' ? 'selected' : ''}>${escapeHtml(cfg.activeStatus)}</option>
        <option value="plan" ${filters.status === 'plan' ? 'selected' : ''}>Pendiente</option>
        <option value="completed" ${filters.status === 'completed' ? 'selected' : ''}>Completado</option>
        <option value="paused" ${filters.status === 'paused' ? 'selected' : ''}>En pausa</option>
      </select>
      <select id="filter-sort" class="clean-select" aria-label="Ordenar biblioteca">
        <option value="priority" ${filters.sort === 'priority' ? 'selected' : ''}>Prioridad</option>
        <option value="recent" ${filters.sort === 'recent' ? 'selected' : ''}>Recientes</option>
        <option value="unread" ${filters.sort === 'unread' ? 'selected' : ''}>Más pendientes</option>
        <option value="favorites" ${filters.sort === 'favorites' ? 'selected' : ''}>Favoritos primero</option>
        <option value="alpha" ${filters.sort === 'alpha' ? 'selected' : ''}>A – Z</option>
      </select>
    </div>
  `;
}

function getSourceSummaryLabel(media, entry) {
  if (entry.externalOnly) return 'Manual';
  const list = (entry.sources || []).filter((s) => s.sourceId !== 'manual');
  if (list.length === 0) return '';
  if (list.length === 1) {
    const src = getSourceForMedia(media, list[0].sourceId);
    return src?.shortName || src?.name || list[0].sourceId;
  }
  return `${list.length} fuentes`;
}

export function renderLibraryView(state, container) {
  const media = state.media;
  const cfg = getMediaConfig(media);
  const density = state.settings.density || 'M';

  if (state.loadingLibrary) {
    const skeletons = Array.from({ length: 12 }, () => '<div class="skeleton-poster"></div>').join('');
    container.innerHTML = `<div class="poster-grid" data-density="${escapeHtml(density)}">${skeletons}</div>`;
    return;
  }

  const allEntries = getLibraryEntries(state, media);
  const filtered = getFilteredLibrary(state);

  if (allEntries.length === 0) {
    container.innerHTML = `
      <div class="empty-state">
        <h2>Tu biblioteca de ${escapeHtml(cfg.label.toLowerCase())} está vacía</h2>
        <p>Explora las fuentes integradas, agrega un enlace manual o importa tu respaldo anterior de ${escapeHtml(cfg.legacyApp)} o AnImal.</p>
        <div class="empty-actions">
          <button class="btn-primary" type="button" data-nav="explore">Explorar fuentes</button>
          <button class="btn-ghost" type="button" data-open-import>Importar respaldo</button>
          <button class="btn-ghost" type="button" data-open-external>+ Enlace manual</button>
        </div>
      </div>
    `;
    return;
  }

  if (filtered.length === 0) {
    container.innerHTML = `
      <div class="empty-state">
        <h2>Sin coincidencias en tu biblioteca</h2>
        <p>Ninguna obra coincide con la búsqueda o los filtros actuales.</p>
        <div class="empty-actions">
          <button class="btn-primary" type="button" data-reset-filters>Limpiar filtros</button>
          ${
            state.omnibarQuery.trim()
              ? `<button class="btn-ghost" type="button" data-search-in-sources>Buscar "${escapeHtml(state.omnibarQuery.trim())}" en fuentes</button>`
              : ''
          }
        </div>
      </div>
    `;
    return;
  }

  const selectedKey = state.paneOpen ? state.selectedKey[media] : null;

  const cardsHtml = filtered
    .map((entry, idx) => {
      const stats = getEntryProgressStats(entry);
      const isSelected = selectedKey === entry.key;
      const sourceLabel = getSourceSummaryLabel(media, entry);
      const staggerAttr = state.animateStagger && idx < 12 ? ` style="--stagger-i:${idx}"` : '';
      const staggerClass = state.animateStagger && idx < 12 ? 'stagger-enter' : '';
      const favBurstClass = state.favBurstKey === entry.key ? 'fav-burst' : '';

      let badgeHtml = '';
      if (entry.externalOnly) {
        badgeHtml = '<span class="poster-badge manual">Manual</span>';
      } else if (stats.pending > 0 && entry.readingStatus !== 'completed') {
        badgeHtml = `<span class="poster-badge tabular">+${formatUnitNumber(stats.pending)}</span>`;
      } else if (stats.isCaughtUp) {
        badgeHtml = '<span class="poster-badge status-done">Al día</span>';
      }

      let scrimHtml = '';
      if (entry.externalOnly) {
        scrimHtml = `
          <div class="poster-hover-scrim">
            <div class="manual-mini-bar">
              <button class="manual-mini-btn" type="button" data-manual-step="-1" data-entry-key="${escapeHtml(entry.key)}" title="Restar 1">-1</button>
              <button class="manual-mini-btn" type="button" data-manual-step="1" data-entry-key="${escapeHtml(entry.key)}" title="Sumar 1">+1</button>
              <button class="manual-mini-btn" type="button" data-manual-edit="${escapeHtml(entry.key)}" title="Editar enlace">Editar</button>
            </div>
          </div>
        `;
      } else {
        const resumeText =
          stats.current > 0
            ? `▶ ${cfg.unitShort} ${formatUnitNumber(stats.nextNumber)}`
            : `▶ Empezar`;
        scrimHtml = `
          <div class="poster-hover-scrim">
            <button class="quick-resume-btn" type="button" data-quick-resume="${escapeHtml(entry.key)}">
              ${escapeHtml(resumeText)}
            </button>
          </div>
        `;
      }

      let subLeft = '';
      if (stats.isCaughtUp && stats.hasKnownTotal) {
        subLeft = `<span class="done-label tabular">${escapeHtml(cfg.unitShort)} ${formatUnitNumber(stats.current)} / ${formatUnitNumber(stats.total)}</span>`;
      } else if (stats.hasKnownTotal) {
        subLeft = `<span class="tabular">${escapeHtml(cfg.unitShort)} ${formatUnitNumber(stats.current)} / ${formatUnitNumber(stats.total)}</span>`;
      } else if (stats.current > 0) {
        subLeft = `<span class="tabular">${escapeHtml(cfg.unitShort)} ${formatUnitNumber(stats.current)}</span>`;
      } else {
        subLeft = `<span>Sin iniciar</span>`;
      }

      let ringClass = '';
      if (stats.pending > 0 && entry.readingStatus !== 'completed') {
        ringClass = 'status-ring-unread';
      } else if (stats.isCaughtUp) {
        ringClass = 'status-ring-caught-up';
      }

      return `
        <article class="poster-item media-card ${ringClass} ${staggerClass} ${isSelected ? 'selected' : ''}" data-entry-key="${escapeHtml(entry.key)}"${staggerAttr}>
          <div class="poster-frame">
            <button
              class="poster-open-btn"
              type="button"
              data-open-detail="${escapeHtml(entry.key)}"
              aria-label="Abrir ficha de ${escapeHtml(entry.title)}"
            >
              ${renderSmartCoverHtml({ url: entry.cover, title: entry.title, persist: true })}
            </button>
            ${badgeHtml}
            <button
              class="poster-fav-btn ${entry.favorite ? 'is-fav' : ''} ${favBurstClass}"
              type="button"
              data-toggle-fav="${escapeHtml(entry.key)}"
              title="${entry.favorite ? 'Quitar de favoritos' : 'Añadir a favoritos'}"
              aria-label="${entry.favorite ? 'Quitar de favoritos' : 'Añadir a favoritos'}"
              aria-pressed="${entry.favorite ? 'true' : 'false'}"
            >${entry.favorite ? '★' : '☆'}</button>
            ${scrimHtml}
            ${
              stats.hasKnownTotal
                ? `<div class="poster-progress-track"><div class="poster-progress-fill ${stats.isCaughtUp ? 'done' : ''}" style="width:${stats.pct}%"></div></div>`
                : ''
            }
          </div>
          <div class="poster-meta">
            <button class="poster-title-btn" type="button" data-open-detail="${escapeHtml(entry.key)}">${escapeHtml(entry.title)}</button>
            <div class="poster-sub">
              ${subLeft}
              <span class="sources-label">${escapeHtml(sourceLabel)}</span>
            </div>
          </div>
        </article>
      `;
    })
    .join('');

  container.innerHTML = `<div class="poster-grid" data-density="${escapeHtml(density)}">${cardsHtml}</div>`;
}

export function capturePosterRects(container) {
  const rects = new Map();
  if (!container?.querySelector('.poster-grid')) return rects;
  for (const el of container.querySelectorAll('.poster-item[data-entry-key]')) {
    const key = el.dataset.entryKey;
    if (key) rects.set(key, el.getBoundingClientRect());
  }
  return rects;
}

export function animatePosterFlip(container, prevRects, { duration = 360 } = {}) {
  if (!container || !prevRects || prevRects.size === 0) return;
  for (const el of container.querySelectorAll('.poster-item[data-entry-key]')) {
    if (el.classList.contains('stagger-enter')) continue;
    const prev = prevRects.get(el.dataset.entryKey);
    if (!prev) continue;
    const next = el.getBoundingClientRect();
    if (next.width <= 0 || next.height <= 0) continue;
    const dx = prev.left - next.left;
    const dy = prev.top - next.top;
    const sx = prev.width / next.width;
    const sy = prev.height / next.height;
    if (
      Math.abs(dx) <= 0.5 &&
      Math.abs(dy) <= 0.5 &&
      Math.abs(sx - 1) <= 0.02 &&
      Math.abs(sy - 1) <= 0.02
    ) {
      continue;
    }
    el.style.transformOrigin = 'top left';
    el.animate(
      [
        { transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})` },
        { transform: 'translate(0px, 0px) scale(1, 1)' }
      ],
      { duration, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' }
    );
  }
}

export function spawnExitingPosterGhost(cardEl) {
  if (!cardEl || typeof cardEl.animate !== 'function') return;
  const r = cardEl.getBoundingClientRect();
  if (r.width <= 0 || r.height <= 0) return;
  const ghost = cardEl.cloneNode(true);
  ghost.removeAttribute('data-entry-key');
  ghost.style.position = 'fixed';
  ghost.style.left = `${r.left}px`;
  ghost.style.top = `${r.top}px`;
  ghost.style.width = `${r.width}px`;
  ghost.style.height = `${r.height}px`;
  ghost.style.margin = '0';
  ghost.style.pointerEvents = 'none';
  ghost.style.zIndex = '16';
  ghost.style.transformOrigin = 'center center';
  const host = document.getElementById('hub-shell') || document.body;
  host.appendChild(ghost);
  const removeGhost = () => {
    if (ghost.isConnected) ghost.remove();
  };
  const anim = ghost.animate(
    [
      { opacity: 1, transform: 'scale(1)' },
      { opacity: 0, transform: 'scale(0.84)' }
    ],
    { duration: 240, easing: 'cubic-bezier(0.16, 1, 0.3, 1)', fill: 'forwards' }
  );
  anim.addEventListener('finish', removeGhost, { once: true });
  anim.addEventListener('cancel', removeGhost, { once: true });
  setTimeout(removeGhost, 320);
}
