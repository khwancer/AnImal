import { getMediaConfig } from '../domain.js';
import { getSourceForMedia } from '../sources/registry.js';
import {
  makeItemKey,
  safeHttpUrl,
  isItemConsumed,
  isEntryAffectedByPlaceholderMerge,
  getCachedAnimeDetails,
  saveCachedAnimeDetails,
  getProgressTokens,
  batchUpdateLibraryFromCheck
} from '../storage.js';
import {
  escapeHtml,
  formatShortDate,
  formatUnitNumber,
  getEntryProgressStats,
  parseChapterNumber,
  renderSmartCoverHtml
} from './utils.js';

function scoreUnitVariant(media, unit, preferredLang) {
  const src = getSourceForMedia(media, unit.sourceId);
  let score = 0;
  if (media === 'manga') {
    if (!unit.openInTab && !src?.openChaptersInTab) score += 100;
    const lang = String(unit.lang || '').toLowerCase();
    if (lang === 'es' || lang === 'es-la') score += 20;
    else if (lang === 'en') score += 10;
  } else {
    if (preferredLang && preferredLang !== 'all') {
      if (String(unit.lang || 'SUB').toUpperCase() === preferredLang.toUpperCase()) {
        score += 30;
      }
    }
    score += Number(src?.priority) || 0;
  }
  return score;
}

export function buildUnifiedUnits(media, details = [], { sourceFilter = 'all', sortDir = 'desc', preferredLang = 'all' } = {}) {
  const flat = [];
  for (const d of details) {
    if (!d || !Array.isArray(d.chapters)) continue;
    if (sourceFilter !== 'all' && d.sourceId !== sourceFilter) continue;
    for (const ch of d.chapters) {
      flat.push({
        ...ch,
        sourceId: ch.sourceId || d.sourceId,
        mangaId: ch.mangaId ?? d.id
      });
    }
  }

  const groupsMap = new Map();
  const order = [];

  for (const unit of flat) {
    const num = parseChapterNumber(unit.number);
    const key = Number.isFinite(num) ? `num:${num}` : `id:${unit.sourceId}:${unit.id}`;
    let group = groupsMap.get(key);
    if (!group) {
      group = {
        groupKey: key,
        num: Number.isFinite(num) ? num : -1,
        displayNumber: Number.isFinite(num) ? formatUnitNumber(num) : String(unit.number ?? '?'),
        variants: []
      };
      groupsMap.set(key, group);
      order.push(group);
    }
    const dup = group.variants.some((v) => v.sourceId === unit.sourceId && String(v.id) === String(unit.id));
    if (!dup) {
      group.variants.push(unit);
    }
  }

  for (const g of order) {
    g.variants.sort((a, b) => scoreUnitVariant(media, b, preferredLang) - scoreUnitVariant(media, a, preferredLang));
    g.best = g.variants[0];
  }

  order.sort((a, b) => {
    if (a.num !== b.num) {
      return sortDir === 'asc' ? a.num - b.num : b.num - a.num;
    }
    return 0;
  });

  return order;
}

export function findNextUnreadGroup(groups, progressSet) {
  if (!Array.isArray(groups) || groups.length === 0) return null;
  const asc = [...groups].sort((a, b) => a.num - b.num);
  for (const g of asc) {
    const read = g.variants.some((v) => isItemConsumed(progressSet, v));
    if (!read) return g;
  }
  return asc[asc.length - 1] || null;
}

export function flattenBestUnitsDesc(groups) {
  return [...groups]
    .sort((a, b) => b.num - a.num)
    .map((g) => g.best)
    .filter(Boolean);
}

async function fetchDetailRefs(media, refs, settings) {
  const settled = await Promise.allSettled(
    refs.map(async (ref) => {
      const src = getSourceForMedia(media, ref.sourceId);
      if (!src) throw new Error(`Fuente desconocida: ${ref.sourceId}`);
      if (media === 'manga') {
        return src.getMangaDetail(ref.id, { langs: settings.mangadexLangs });
      }
      return src.getAnimeDetail(ref.id);
    })
  );

  const details = [];
  const errors = [];
  settled.forEach((res, idx) => {
    if (res.status === 'fulfilled' && res.value) {
      details.push(res.value);
    } else if (res.status === 'rejected') {
      errors.push({
        sourceId: refs[idx].sourceId,
        id: refs[idx].id,
        url: safeHttpUrl(res.reason?.url || refs[idx].url || ''),
        code: res.reason?.code || 'FETCH_ERROR',
        message: res.reason?.message || 'Error al cargar la fuente'
      });
    }
  });

  return { details, errors };
}

export async function loadDetailIntoPane(app, { media, entryKey = null, previewSources = null, forceRefresh = false } = {}) {
  const m = media || app.state.media;
  const entry = entryKey ? app.state.libraries[m]?.[entryKey] || null : null;
  const token = ++app.state.detail.loadToken;

  const rawRefs = entry
    ? (entry.sources || []).filter((s) => !s.externalOnly && s.sourceId !== 'manual')
    : Array.isArray(previewSources)
      ? previewSources.filter((s) => s && !s.externalOnly && s.sourceId !== 'manual')
      : [];

  const progressKey = entry?.key || (rawRefs[0] ? makeItemKey(rawRefs[0].sourceId, rawRefs[0].id) : '');
  const progressSet = progressKey
    ? await getProgressTokens(m, progressKey, entry?.sources || rawRefs)
    : new Set();

  if (app.state.detail.loadToken !== token) return;

  app.state.detail = {
    loadToken: token,
    media: m,
    entryKey: entry?.key || null,
    previewSources: entry ? null : previewSources,
    details: [],
    errors: [],
    progressSet,
    sourceFilter: 'all',
    sortDir: 'desc',
    loading: rawRefs.length > 0,
    revalidating: false
  };

  if (entry?.externalOnly || rawRefs.length === 0) {
    app.state.detail.loading = false;
    app.renderDetailOnly();
    return;
  }

  let hasCachedWarm = false;
  if (m === 'anime' && !forceRefresh) {
    const cachedMap = await getCachedAnimeDetails(rawRefs);
    if (app.state.detail.loadToken !== token) return;
    if (cachedMap.size > 0) {
      app.state.detail.details = rawRefs
        .map((r) => cachedMap.get(makeItemKey(r.sourceId, r.id)))
        .filter(Boolean);
      app.state.detail.loading = false;
      app.state.detail.revalidating = true;
      hasCachedWarm = true;
      app.renderDetailOnly();
    }
  }

  if (!hasCachedWarm) {
    app.renderDetailOnly();
  }

  const { details, errors } = await fetchDetailRefs(m, rawRefs, app.state.settings);
  if (app.state.detail.loadToken !== token) return;

  if (details.length > 0) {
    app.state.detail.details = details;
  }
  app.state.detail.errors = errors;
  app.state.detail.loading = false;
  app.state.detail.revalidating = false;

  if (m === 'anime' && details.length > 0) {
    saveCachedAnimeDetails(details).catch(() => {});
  }

  if (entry && details.length > 0) {
    const detailByKey = new Map(details.map((d) => [makeItemKey(d.sourceId, d.id), d]));
    let changed = false;
    const updatedSources = (entry.sources || []).map((s) => {
      const d = detailByKey.get(makeItemKey(s.sourceId, s.id));
      if (!d) return s;
      const nextCount = d.chaptersCount ?? s.chaptersCount;
      const nextLatest = d.latestChapter ?? s.latestChapter;
      if (nextCount !== s.chaptersCount || nextLatest !== s.latestChapter || (!s.cover && d.cover)) {
        changed = true;
      }
      return {
        ...s,
        title: d.title || s.title,
        altTitles: d.altTitles?.length ? d.altTitles : s.altTitles || [],
        cover: s.cover || d.cover || '',
        chaptersCount: nextCount,
        latestChapter: nextLatest
      };
    });
    if (changed) {
      const nextLib = await batchUpdateLibraryFromCheck(m, [
        { key: entry.key, updatedSources, bumpUpdatedAt: false }
      ]);
      app.state.libraries[m] = nextLib;
      if (app.state.view === 'library' && app.state.media === m) {
        app.renderMainOnly();
      }
    }
  }

  app.renderDetailOnly();
}

export function renderDetailPane(state, container) {
  const detail = state.detail;
  const media = detail.media || state.media;
  const cfg = getMediaConfig(media);
  const entry = detail.entryKey ? state.libraries[media]?.[detail.entryKey] || null : null;
  const firstDetail = detail.details[0] || null;
  const firstPreview = detail.previewSources?.[0] || null;

  if (!entry && !firstDetail && !firstPreview && !detail.loading) {
    container.innerHTML = `
      <div class="empty-state" style="padding:24px;">
        <h2>Selecciona una obra</h2>
        <p>Elige cualquier portada de tu biblioteca o de Explorar para ver sus capítulos, fuentes y controles aquí.</p>
      </div>
    `;
    return;
  }

  const title = entry?.title || firstDetail?.title || firstPreview?.title || 'Cargando...';
  const cover =
    entry?.cover ||
    detail.details.find((d) => d.cover)?.cover ||
    detail.previewSources?.find((s) => s.cover)?.cover ||
    '';
  const description =
    detail.details.find((d) => d.description && d.description !== 'Sin sinopsis disponible.')?.description ||
    firstDetail?.description ||
    '';
  const tags = Array.from(
    new Set(detail.details.flatMap((d) => (Array.isArray(d.tags) ? d.tags : [])))
  ).slice(0, 8);
  const personalStatus = entry?.readingStatus || cfg.activeStatusKey;
  const isManual = Boolean(entry?.externalOnly);

  const groups = buildUnifiedUnits(media, detail.details, {
    sourceFilter: detail.sourceFilter,
    sortDir: detail.sortDir,
    preferredLang: state.settings.preferredLang
  });
  const nextGroup = findNextUnreadGroup(groups, detail.progressSet);
  const stats = entry ? getEntryProgressStats(entry) : null;

  const safeExternalUrl = safeHttpUrl(entry?.url || firstDetail?.url || firstPreview?.url || '');
  const backdropAttr = safeHttpUrl(cover)
    ? `data-smart-backdrop="${escapeHtml(safeHttpUrl(cover))}"`
    : '';

  const linkedList = entry
    ? entry.sources || []
    : detail.details.length > 0
      ? detail.details
      : detail.previewSources || [];

  const linkedChipsHtml = linkedList
    .map((s) => {
      const srcObj = getSourceForMedia(media, s.sourceId);
      const label = s.externalOnly || s.sourceId === 'manual'
        ? 'Enlace manual'
        : srcObj?.name || s.sourceId;
      const countVal = s.latestChapter ?? s.chaptersCount;
      const metaText = Number.isFinite(parseChapterNumber(countVal)) && parseChapterNumber(countVal) > 0
        ? `${cfg.unitShort} ${formatUnitNumber(countVal)}`
        : '';
      const canUnlink = Boolean(entry && (entry.sources || []).length > 1);
      return `
        <span class="linked-chip">
          <span>${escapeHtml(label)}</span>
          ${metaText ? `<span class="meta tabular">${escapeHtml(metaText)}</span>` : ''}
          ${
            canUnlink
              ? `<button class="chip-unlink" type="button" data-unlink-source="${escapeHtml(s.sourceId)}" data-unlink-id="${escapeHtml(String(s.id))}" title="Desvincular ${escapeHtml(label)}" aria-label="Desvincular ${escapeHtml(label)}">×</button>`
              : ''
          }
        </span>
      `;
    })
    .join('');

  let ctaHtml = '';
  if (isManual) {
    ctaHtml = `
      ${
        safeExternalUrl
          ? `<a class="btn-primary" href="${escapeHtml(safeExternalUrl)}" target="_blank" rel="noopener noreferrer">↗ Abrir enlace externo</a>`
          : ''
      }
      <button class="btn-ghost" type="button" data-manual-step="-1" data-entry-key="${escapeHtml(entry.key)}">-1</button>
      <button class="btn-ghost" type="button" data-manual-step="1" data-entry-key="${escapeHtml(entry.key)}">+1</button>
      <button class="btn-ghost" type="button" data-manual-edit="${escapeHtml(entry.key)}">Editar</button>
    `;
  } else if (nextGroup?.best) {
    const resumeVerb = detail.progressSet.size > 0 ? 'Continuar' : 'Empezar';
    ctaHtml = `
      <button class="btn-primary" type="button" data-open-unit-group="${escapeHtml(nextGroup.groupKey)}">
        ▶ ${resumeVerb} ${escapeHtml(cfg.unitShort)} ${escapeHtml(nextGroup.displayNumber)}
      </button>
    `;
  } else if (detail.loading) {
    ctaHtml = `<button class="btn-primary" type="button" disabled>Cargando ${escapeHtml(cfg.unitPlural)}...</button>`;
  } else if (safeExternalUrl) {
    ctaHtml = `<a class="btn-primary" href="${escapeHtml(safeExternalUrl)}" target="_blank" rel="noopener noreferrer">↗ Abrir en la web</a>`;
  }

  const libraryActionHtml = entry
    ? `
      <button class="btn-ghost" type="button" data-toggle-fav="${escapeHtml(entry.key)}" title="${entry.favorite ? 'Quitar favorito' : 'Favorito'}">
        ${entry.favorite ? '★ Favorito' : '☆ Favorito'}
      </button>
      <button class="btn-danger-ghost" type="button" data-remove-entry="${escapeHtml(entry.key)}" title="Quitar de biblioteca">Quitar</button>
    `
    : `<button class="btn-ghost" type="button" data-save-preview-detail>+ Guardar en biblioteca</button>`;

  let synopsisHtml = '';
  if (description) {
    if (description.length > 175) {
      synopsisHtml = `
        <div class="pane-section">
          <details class="synopsis-details">
            <summary>
              <p class="synopsis-text synopsis-preview">${escapeHtml(description.slice(0, 175).trim())}…</p>
              <span class="synopsis-more synopsis-label-more">Ver sinopsis completa</span>
              <span class="synopsis-more synopsis-label-less">Ocultar sinopsis</span>
            </summary>
            <p class="synopsis-text synopsis-full">${escapeHtml(description)}</p>
          </details>
        </div>
      `;
    } else {
      synopsisHtml = `
        <div class="pane-section">
          <p class="synopsis-text">${escapeHtml(description)}</p>
        </div>
      `;
    }
  }

  let errorBannerHtml = '';
  if (detail.errors.length > 0) {
    const cfErr = detail.errors.find((e) => e.code === 'CLOUDFLARE_CHALLENGE');
    const errNames = detail.errors
      .map((e) => getSourceForMedia(media, e.sourceId)?.name || e.sourceId)
      .join(', ');
    errorBannerHtml = `
      <div class="pane-section">
        <div class="cloudflare-banner" style="width:100%;padding:12px 14px;">
          <p style="font-size:12.5px;">
            ${
              cfErr
                ? `<strong>${escapeHtml(errNames)}</strong> solicitó verificación de Cloudflare.`
                : `No se pudo cargar ${escapeHtml(errNames)}.`
            }
          </p>
          <div class="cloudflare-banner-actions">
            ${
              cfErr?.url
                ? `<a class="btn-primary btn-sm" href="${escapeHtml(cfErr.url)}" target="_blank" rel="noopener noreferrer">Abrir para verificar ↗</a>`
                : ''
            }
            <button class="btn-ghost btn-sm" type="button" data-pane-reload>↻ Reintentar</button>
          </div>
        </div>
      </div>
    `;
  }

  const distinctSources = Array.from(new Set(detail.details.map((d) => d.sourceId)));
  const sourcePillsHtml =
    distinctSources.length > 1
      ? [
          `<button class="chap-src-btn ${detail.sourceFilter === 'all' ? 'active' : ''}" type="button" data-detail-src="all">Todas</button>`,
          ...distinctSources.map((sid) => {
            const sObj = getSourceForMedia(media, sid);
            return `<button class="chap-src-btn ${detail.sourceFilter === sid ? 'active' : ''}" type="button" data-detail-src="${escapeHtml(sid)}">${escapeHtml(sObj?.shortName || sObj?.name || sid)}</button>`;
          })
        ].join('')
      : '';

  let chaptersSectionHtml = '';
  if (isManual && entry) {
    chaptersSectionHtml = `
      <div class="pane-section">
        <div class="section-head">
          <h3 class="section-title">Progreso manual</h3>
          <span class="tabular" style="font-size:12.5px;color:var(--ink-secondary);">
            ${escapeHtml(cfg.unitShort)} ${formatUnitNumber(stats.current)}${stats.hasKnownTotal ? ` / ${formatUnitNumber(stats.total)}` : ''}
          </span>
        </div>
        <p style="margin:0 0 10px;font-size:12.5px;color:var(--ink-secondary);">
          Esta obra es un enlace manual. Usa los botones -1 / +1 o vincula una fuente integrada para leer o reproducir aquí.
        </p>
      </div>
    `;
  } else if (detail.loading) {
    chaptersSectionHtml = `
      <div class="pane-section" style="display:flex;align-items:center;gap:10px;color:var(--ink-secondary);">
        <div class="spinner"></div>
        <span>Cargando lista de ${escapeHtml(cfg.unitPlural)}...</span>
      </div>
    `;
  } else if (groups.length === 0) {
    chaptersSectionHtml = `
      <div class="pane-section">
        <p style="margin:0;color:var(--ink-secondary);font-size:13px;">No se encontraron ${escapeHtml(cfg.unitPlural)} disponibles en esta fuente.</p>
      </div>
    `;
  } else {
    const rowsHtml = groups
      .map((g) => {
        const best = g.best;
        const bestSrc = getSourceForMedia(media, best.sourceId);
        const isRead = g.variants.some((v) => isItemConsumed(detail.progressSet, v));
        const isNext = nextGroup && nextGroup.groupKey === g.groupKey && !isRead;
        const isExternalOpen = Boolean(best.openInTab || bestSrc?.openChaptersInTab);
        const dateStr = formatShortDate(best.date);
        const subMeta = [
          bestSrc?.name || best.sourceId,
          best.lang || '',
          best.group || '',
          dateStr
        ]
          .filter(Boolean)
          .join(' · ');

        const cleanTitle = String(best.title || '')
          .replace(new RegExp(`^(?:Cap\\.|Episodio|Ep\\.)\\s*${g.displayNumber.replace('.', '\\.')}\\s*[—:-]?\\s*`, 'i'), '')
          .trim();

        const variantsHtml =
          g.variants.length > 1
            ? `
              <details class="chapter-variants">
                <summary>${g.variants.length - 1} versión(es) alternativa(s)</summary>
                <div class="variant-list">
                  ${g.variants
                    .slice(1)
                    .map((v, vIdx) => {
                      const vSrc = getSourceForMedia(media, v.sourceId);
                      const vExt = Boolean(v.openInTab || vSrc?.openChaptersInTab);
                      return `
                        <button
                          class="variant-btn"
                          type="button"
                          data-open-unit-variant="${escapeHtml(g.groupKey)}"
                          data-variant-idx="${vIdx + 1}"
                        >
                          <span>${escapeHtml(vSrc?.name || v.sourceId)}${v.group ? ` · ${escapeHtml(v.group)}` : ''}${vExt ? ' ↗' : ''}</span>
                          <span>${escapeHtml(v.lang || '')}</span>
                        </button>
                      `;
                    })
                    .join('')}
                </div>
              </details>
            `
            : '';

        return `
          <div class="chapter-item">
            <div class="chapter-row ${isRead ? 'is-read' : ''} ${isNext ? 'is-next' : ''}">
              <button
                class="chapter-main"
                type="button"
                data-open-unit-group="${escapeHtml(g.groupKey)}"
              >
                <span class="chapter-line-1">
                  <span class="chapter-num tabular">${escapeHtml(cfg.unitShort)} ${escapeHtml(g.displayNumber)}${isExternalOpen ? ' ↗' : ''}</span>
                  ${isNext ? '<span class="next-pill">Siguiente</span>' : ''}
                  ${cleanTitle ? `<span class="chapter-name">${escapeHtml(cleanTitle)}</span>` : ''}
                </span>
                <span class="chapter-line-2">${escapeHtml(subMeta)}</span>
              </button>
              <div class="chapter-actions">
                ${
                  g.num >= 0
                    ? `<button class="btn-until" type="button" data-mark-until="${escapeHtml(String(g.num))}" title="Marcar hasta ${escapeHtml(cfg.unitShort)} ${escapeHtml(g.displayNumber)}">Hasta aquí</button>`
                    : ''
                }
                <button
                  class="btn-check ${isRead ? 'checked' : ''}"
                  type="button"
                  data-toggle-unit="${escapeHtml(g.groupKey)}"
                  title="${isRead ? `Marcar ${cfg.unreadVerb.toLowerCase()}` : `Marcar ${cfg.doneVerb.toLowerCase()}`}"
                  aria-label="${isRead ? `Marcar ${cfg.unreadVerb.toLowerCase()}` : `Marcar ${cfg.doneVerb.toLowerCase()}`}"
                  aria-pressed="${isRead ? 'true' : 'false'}"
                >${isRead ? '✓' : '○'}</button>
              </div>
            </div>
            ${variantsHtml}
          </div>
        `;
      })
      .join('');

    chaptersSectionHtml = `
      <div class="chapters-sticky-head">
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
          <h3 class="section-title tabular">${escapeHtml(cfg.unitPlural.charAt(0).toUpperCase() + cfg.unitPlural.slice(1))} (${groups.length})</h3>
          ${detail.revalidating ? '<span style="font-size:11px;color:var(--ink-tertiary);">Actualizando…</span>' : ''}
          ${sourcePillsHtml ? `<div class="chapter-source-pills">${sourcePillsHtml}</div>` : ''}
        </div>
        <div style="display:flex;align-items:center;gap:6px;">
          <button class="link-btn" type="button" data-detail-sort-toggle>
            ${detail.sortDir === 'desc' ? '↓ Recientes' : '↑ Desde 1'}
          </button>
          ${
            detail.progressSet.size > 0
              ? '<button class="link-btn" type="button" data-unmark-all>Desmarcar todos</button>'
              : ''
          }
        </div>
      </div>
      <div class="chapter-list">${rowsHtml}</div>
    `;
  }

  container.innerHTML = `
    <div class="pane-hero">
      <div class="detail-hero-backdrop" ${backdropAttr}></div>
      <div class="pane-backdrop-overlay"></div>

      <div class="pane-top-controls">
        <span class="pane-label">${escapeHtml(cfg.singular)}${entry ? '' : ' · Vista previa'}</span>
        <div class="pane-icon-btns">
          <button class="icon-btn" type="button" data-pane-reload title="Recargar ficha" aria-label="Recargar ficha">↻</button>
          <button class="icon-btn" type="button" data-pane-expand title="${state.paneExpanded ? 'Restaurar panel dividido' : 'Expandir ficha'}" aria-label="${state.paneExpanded ? 'Restaurar panel dividido' : 'Expandir ficha'}">${state.paneExpanded ? '⤡' : '⤢'}</button>
          <button class="icon-btn" type="button" data-pane-close title="Cerrar ficha (Esc)" aria-label="Cerrar ficha">✕</button>
        </div>
      </div>

      <div class="pane-header-grid">
        <div class="pane-cover-wrap">
          ${renderSmartCoverHtml({ url: cover, title, persist: Boolean(entry) })}
          ${
            cfg.supportsHdCovers && entry
              ? `<button id="btn-change-cover" class="cover-hd-btn" type="button" data-open-cover-picker="${escapeHtml(entry.key)}" title="Cambiar portada HD">HD</button>`
              : ''
          }
        </div>
        <div>
          <h2 class="pane-title">${escapeHtml(title)}</h2>
          ${
            tags.length > 0
              ? `<div class="pane-tags">${tags.map((t) => `<span class="tag-pill">${escapeHtml(t)}</span>`).join('')}</div>`
              : ''
          }
          <div class="pane-status-row">
            ${
              entry
                ? `
                  <select id="detail-status-select" class="clean-select" data-entry-key="${escapeHtml(entry.key)}" aria-label="Estado personal">
                    <option value="${escapeHtml(cfg.activeStatusKey)}" ${personalStatus === cfg.activeStatusKey ? 'selected' : ''}>${escapeHtml(cfg.activeStatus)}</option>
                    <option value="plan" ${personalStatus === 'plan' ? 'selected' : ''}>Pendiente</option>
                    <option value="completed" ${personalStatus === 'completed' ? 'selected' : ''}>Completado</option>
                    <option value="paused" ${personalStatus === 'paused' ? 'selected' : ''}>En pausa</option>
                  </select>
                `
                : ''
            }
            ${libraryActionHtml}
          </div>
        </div>
      </div>

      <div class="pane-cta-row">
        ${ctaHtml}
      </div>
    </div>

    ${
      isEntryAffectedByPlaceholderMerge(entry)
        ? `
      <div class="pane-section">
        <div class="cloudflare-banner" style="width:100%;padding:12px 14px;">
          <p style="font-size:12.5px;">
            Esta entrada contiene fuentes con <strong>«Sin título»</strong> que se fusionaron por error (${entry.sources.length} fuentes). Pulsa reparar para crear un respaldo automático, separar cada fuente y recuperar sus títulos reales.
          </p>
          <div class="cloudflare-banner-actions">
            <button class="btn-primary btn-sm" type="button" data-repair-merged="${escapeHtml(media)}">Reparar y separar fuentes</button>
          </div>
        </div>
      </div>`
        : ''
    }

    ${synopsisHtml}

    <div class="pane-section">
      <div class="section-head">
        <h3 class="section-title">Fuentes vinculadas</h3>
        ${
          entry
            ? `<button class="link-btn" type="button" data-open-link-modal="${escapeHtml(entry.key)}">+ Buscar otras fuentes / Unificar</button>`
            : ''
        }
      </div>
      <div class="linked-sources">${linkedChipsHtml || '<span style="font-size:12px;color:var(--ink-secondary);">Sin fuentes</span>'}</div>
    </div>

    ${errorBannerHtml}
    ${chaptersSectionHtml}
  `;
}
