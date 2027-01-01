import { getMediaConfig } from '../domain.js';
import { getMascot, getMediaTheme } from '../mascots.js';
import { getCoverCacheStats, clearCoverCache } from '../covers.js';
import { exportBackupData, clearHistory, isEntryAffectedByPlaceholderMerge } from '../storage.js';
import { DEFAULT_CATALOG_URL } from '../sources/catalog.js';
import {
  escapeHtml,
  formatBytes,
  formatRelativeTime,
  formatUnitNumber,
  renderSmartCoverHtml
} from './utils.js';

export function renderHistoryFilterStrip(state, container) {
  const cfg = getMediaConfig(state.media);
  const scope = state.historyScope || 'active';

  container.innerHTML = `
    <div class="segment-control" role="tablist" aria-label="Alcance del historial">
      <button class="seg-btn ${scope === 'active' ? 'active' : ''}" type="button" data-history-scope="active">
        Solo ${escapeHtml(cfg.label)}
      </button>
      <button class="seg-btn ${scope === 'both' ? 'active' : ''}" type="button" data-history-scope="both">
        Todo AnImal
      </button>
    </div>
    <div class="filter-selects">
      <button class="btn-danger-ghost btn-sm" type="button" data-clear-history>
        Limpiar historial (${scope === 'both' ? 'ambos' : escapeHtml(cfg.label.toLowerCase())})
      </button>
    </div>
  `;
}

export function renderHistoryView(state, container) {
  const scope = state.historyScope || 'active';
  const items =
    scope === 'both'
      ? [...(state.histories.manga || []), ...(state.histories.anime || [])].sort(
          (a, b) => (b.timestamp || 0) - (a.timestamp || 0)
        )
      : [...(state.histories[state.media] || [])];

  if (items.length === 0) {
    const cfg = getMediaConfig(state.media);
    container.innerHTML = `
      <div class="empty-state">
        <h2>Sin historial reciente</h2>
        <p>Aquí aparecerán los ${escapeHtml(cfg.unitPlural)} que abras en AnImal o en webs rastreadas.</p>
      </div>
    `;
    return;
  }

  const rowsHtml = items
    .map((h, idx) => {
      const m = h.media === 'anime' ? 'anime' : 'manga';
      const cfg = getMediaConfig(m);
      const unitNum = h.unitNumber ?? h.episodeNumber ?? h.chapterNumber ?? '?';
      const meta = [
        scope === 'both' ? cfg.label : '',
        `${cfg.unitShort} ${formatUnitNumber(unitNum)}`,
        h.sourceName || h.sourceId || '',
        h.external ? 'Pestaña externa' : '',
        formatRelativeTime(h.timestamp || h.watchedAt || h.readAt)
      ]
        .filter(Boolean)
        .join(' · ');

      return `
        <button
          class="history-row"
          type="button"
          data-open-history-idx="${idx}"
          data-history-media="${escapeHtml(m)}"
          data-history-entry-key="${escapeHtml(h.entryKey || '')}"
          data-history-source-id="${escapeHtml(h.sourceId || '')}"
          data-history-item-id="${escapeHtml(String(h.itemId ?? h.animeId ?? h.mangaId ?? ''))}"
          data-history-title="${escapeHtml(h.title || cfg.singular)}"
          data-history-cover="${escapeHtml(h.cover || '')}"
        >
          <div class="history-thumb">
            ${renderSmartCoverHtml({ url: h.cover, title: h.title, persist: true, fallbackLabel: '' })}
          </div>
          <div class="history-info">
            <div class="history-title">${escapeHtml(h.title || cfg.singular)}</div>
            <div class="history-meta">${escapeHtml(meta)}</div>
          </div>
        </button>
      `;
    })
    .join('');

  container.innerHTML = `<div class="history-list">${rowsHtml}</div>`;
}

export async function handleClearHistory(app) {
  const scope = app.state.historyScope || 'active';
  if (scope === 'both') {
    await Promise.all([clearHistory('manga'), clearHistory('anime')]);
    app.state.histories.manga = [];
    app.state.histories.anime = [];
  } else {
    await clearHistory(app.state.media);
    app.state.histories[app.state.media] = [];
  }
  app.renderMainOnly();
  app.showSnackbar('Historial limpiado');
}

export async function downloadBackupFile(app, scope) {
  const json = await exportBackupData(scope);
  const dateStr = new Date().toISOString().slice(0, 10);
  const filename =
    scope === 'manga'
      ? `animalreader-mangas-${dateStr}.json`
      : scope === 'anime'
        ? `animalviewer-animes-${dateStr}.json`
        : `animal-backup-v3-${dateStr}.json`;

  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  app.showSnackbar(`Respaldo descargado: ${filename}`);
}

export async function refreshCoverCacheStatsDom() {
  const el = document.getElementById('cover-cache-stats-text');
  if (!el) return;
  const stats = await getCoverCacheStats();
  el.textContent = `${stats.count} portadas en caché (${formatBytes(stats.bytes)})`;
}

export async function handleClearCoverCache(app) {
  await clearCoverCache();
  await refreshCoverCacheStatsDom();
  app.showSnackbar('Caché de portadas vaciada');
}

function renderSourcesCatalogSection(state) {
  const catalog = state.catalog || {};
  const installed = state.installedSources || {};
  const catalogUrl = state.settings?.catalogUrl || '';
  const catalogSources = Array.isArray(catalog.sources) ? catalog.sources : [];
  const installedEntries = Object.values(installed).filter((inst) => inst && inst.manifest);

  const renderInstalledCard = (inst) => {
    const meta = inst.manifest;
    const isEnabled = inst.enabled !== false;
    const catalogMatch = catalogSources.find((c) => c.id === meta.id) || null;
    const hasUpdate = Boolean(
      catalogMatch?.version &&
        meta.version &&
        String(catalogMatch.version) !== String(meta.version)
    );
    const mediaLabel = meta.media === 'anime' ? 'Anime' : 'Manga';
    const pillText = hasUpdate
      ? `Actualizable (${catalogMatch.version})`
      : isEnabled
        ? 'Activa'
        : 'Desactivada';
    const pillClass = hasUpdate ? 'is-update' : isEnabled ? 'is-active' : 'is-off';

    return `
      <div class="source-catalog-card">
        <div class="source-catalog-main">
          <span class="source-badge-dot" style="background:${escapeHtml(meta.badgeColor || '#38bdf8')};"></span>
          <div class="source-catalog-info">
            <div class="source-catalog-title">
              <strong>${escapeHtml(meta.name)}</strong>
              <span class="source-meta-tag">${escapeHtml(mediaLabel)}</span>
              <span class="source-meta-tag">v${escapeHtml(meta.version || '1.0.0')}</span>
              <span class="source-status-pill ${pillClass}">${escapeHtml(pillText)}</span>
            </div>
            <div class="source-catalog-desc">${escapeHtml(meta.homeUrl || '')}</div>
          </div>
        </div>
        <div class="source-catalog-actions">
          ${hasUpdate ? `<button class="btn-primary btn-sm" type="button" data-catalog-update="${escapeHtml(meta.id)}">Actualizar</button>` : ''}
          <button class="btn-ghost btn-sm" type="button" data-catalog-toggle="${escapeHtml(meta.id)}" data-next-enabled="${isEnabled ? '0' : '1'}">${isEnabled ? 'Desactivar' : 'Activar'}</button>
          <button class="btn-danger-ghost btn-sm" type="button" data-catalog-remove="${escapeHtml(meta.id)}">Quitar</button>
        </div>
      </div>
    `;
  };

  const availableFromCatalog = catalogSources.filter((c) => !installed[c.id]);
  const renderCatalogCard = (meta) => {
    const mediaLabel = meta.media === 'anime' ? 'Anime' : 'Manga';
    return `
      <div class="source-catalog-card">
        <div class="source-catalog-main">
          <span class="source-badge-dot" style="background:${escapeHtml(meta.badgeColor || '#38bdf8')};"></span>
          <div class="source-catalog-info">
            <div class="source-catalog-title">
              <strong>${escapeHtml(meta.name)}</strong>
              <span class="source-meta-tag">${escapeHtml(mediaLabel)}</span>
              <span class="source-meta-tag">v${escapeHtml(meta.version || '1.0.0')}</span>
              <span class="source-status-pill is-available">Disponible</span>
            </div>
            <div class="source-catalog-desc">${escapeHtml(meta.description || '')}</div>
          </div>
        </div>
        <div class="source-catalog-actions">
          <button class="btn-primary btn-sm" type="button" data-catalog-install="${escapeHtml(meta.id)}">Importar</button>
        </div>
      </div>
    `;
  };

  const installedListHtml = installedEntries.length > 0
    ? installedEntries.map(renderInstalledCard).join('')
    : '<p class="settings-desc" style="margin:6px 0 0;">No tienes ninguna fuente importada todavía. Importa un archivo .json o consulta un catálogo externo.</p>';

  const catalogStatusLine = catalog.loading
    ? 'Consultando catálogo remoto...'
    : catalog.error
      ? `Error: ${catalog.error}`
      : catalog.origin === 'remote'
        ? `Catálogo cargado (${catalogSources.length} fuentes disponibles).`
        : '';

  const catalogResultsHtml = availableFromCatalog.length > 0
    ? `<div class="sources-catalog-list">${availableFromCatalog.map(renderCatalogCard).join('')}</div>`
    : catalog.origin === 'remote' && catalogSources.length > 0
      ? '<p class="settings-desc" style="margin:8px 0 0;">Todas las fuentes del catálogo ya están importadas.</p>'
      : '';

  return `
    <section class="settings-group" id="settings-sources-section">
      <h2>Fuentes</h2>
      <p class="settings-desc">AnImal inicia completamente en blanco: solo aparecen aquí las fuentes que tú importes desde un archivo .json o un catálogo remoto.</p>

      <div class="sources-catalog-toolbar">
        <button class="btn-primary btn-sm" type="button" data-import-source-json>Importar .json</button>
        <input id="input-import-source-json" type="file" accept=".json,application/json" hidden />
        <input id="set-catalog-url" class="clean-input" type="url" value="${escapeHtml(catalogUrl)}" placeholder="${escapeHtml(DEFAULT_CATALOG_URL)}" aria-label="URL del catálogo JSON" />
        <button class="btn-ghost btn-sm" type="button" data-catalog-save-url>Guardar URL</button>
        <button class="btn-ghost btn-sm" type="button" data-catalog-refresh>↻ Cargar catálogo</button>
      </div>

      <h3 class="settings-subtitle" style="margin:14px 0 4px;font-size:13px;">Fuentes importadas (${installedEntries.length})</h3>
      <div class="sources-catalog-list">${installedListHtml}</div>

      ${catalogStatusLine ? `<p class="settings-desc" style="margin-top:12px;">${escapeHtml(catalogStatusLine)}</p>` : ''}
      ${catalogResultsHtml}
    </section>
  `;
}

export function renderSettingsView(state, container) {
  const s = state.settings;
  const mangaTheme = getMediaTheme(s, 'manga');
  const animeTheme = getMediaTheme(s, 'anime');
  const mangaMascot = getMascot(mangaTheme.mascot);
  const animeMascot = getMascot(animeTheme.mascot);
  const langs = Array.isArray(s.mangadexLangs) ? s.mangadexLangs : ['es', 'es-la', 'en'];
  const autoDelayVal = s.autoMarkWatched === false ? '-1' : String(s.autoMarkDelay ?? 90);
  const lastCheckText = state.alertsState?.lastCheckAt
    ? formatRelativeTime(state.alertsState.lastCheckAt)
    : 'Nunca';

  const mangaCount = Object.keys(state.libraries.manga || {}).length;
  const animeCount = Object.keys(state.libraries.anime || {}).length;
  const activeMangaManifests = Object.values(state.installedSources || {})
    .filter((i) => i && i.enabled !== false && i.manifest?.media === 'manga')
    .map((i) => i.manifest);
  const hasDataSaver = activeMangaManifests.some((m) => m.capabilities?.dataSaver);
  const hasLangFilter = activeMangaManifests.some((m) => m.capabilities?.langs);
  const hasNsfwFilter = activeMangaManifests.some((m) => m.capabilities?.includeNsfw);
  const affectedMangaCount = Object.values(state.libraries.manga || {}).filter(isEntryAffectedByPlaceholderMerge).length;
  const affectedAnimeCount = Object.values(state.libraries.anime || {}).filter(isEntryAffectedByPlaceholderMerge).length;

  container.innerHTML = `
    <div class="settings-wrap">
      ${renderSourcesCatalogSection(state)}

      <section class="settings-group">
        <h2>Respaldo y migración</h2>
        <p class="settings-desc">Importa respaldos de AnimalReader, AnimalViewer o AnImal v3, o exporta tus datos (${mangaCount} mangas · ${animeCount} animes).</p>
        <div class="backup-highlight-box">
          <div class="backup-actions-row">
            <button class="btn-primary" type="button" data-open-import>Importar respaldo</button>
            <button class="btn-ghost" type="button" data-export-scope="both">Exportar Todo AnImal (v3)</button>
            <button class="btn-ghost" type="button" data-export-scope="manga">Solo Mangas (v2)</button>
            <button class="btn-ghost" type="button" data-export-scope="anime">Solo Animes (v2)</button>
            ${
              affectedMangaCount > 0 || affectedAnimeCount > 0
                ? `<button class="btn-primary" type="button" data-repair-merged="both">Reparar fusionados (${affectedMangaCount + affectedAnimeCount})</button>`
                : `<button class="btn-ghost" type="button" data-repair-merged="both">Reparar fusionados</button>`
            }
          </div>
          ${
            affectedMangaCount > 0 || affectedAnimeCount > 0
              ? `<p class="settings-desc" style="margin:8px 0 0;color:#f59e0b;">Detectados ${affectedMangaCount} mangas y ${affectedAnimeCount} animes afectados por fusión de «Sin título». Se creará un respaldo automático en almacenamiento local antes de separar y recuperar sus títulos reales.</p>`
              : ''
          }
        </div>
      </section>

      <section class="settings-group">
        <h2>Apariencia y mascotas independientes</h2>
        <p class="settings-desc">Puedes usar una mascota y modo claro/oscuro distintos en Mangas y en Animes. Si difieren, AnImal aplica una transición suave de color al cambiar de modo.</p>

        <div class="settings-row">
          <div class="settings-row-label">
            <strong>Tema de Mangas: ${escapeHtml(mangaMascot.name)} (${mangaTheme.colorScheme === 'light' ? 'Claro' : 'Oscuro'})</strong>
            <span>Paleta WCAG AA y mascota con libro 16×16.</span>
          </div>
          <button class="btn-ghost" type="button" data-open-mascot-media="manga">Personalizar Mangas</button>
        </div>

        <div class="settings-row">
          <div class="settings-row-label">
            <strong>Tema de Animes: ${escapeHtml(animeMascot.name)} (${animeTheme.colorScheme === 'light' ? 'Claro' : 'Oscuro'})</strong>
            <span>Paleta WCAG AA y mascota con pantalla Play 16×16.</span>
          </div>
          <button class="btn-ghost" type="button" data-open-mascot-media="anime">Personalizar Animes</button>
        </div>

        <div class="settings-row">
          <div class="settings-row-label">
            <strong>Tipografía local</strong>
            <span>Fuentes incluidas sin conexión a internet.</span>
          </div>
          <select id="set-font" class="clean-select" aria-label="Tipografía">
            <option value="modern" ${s.font === 'modern' ? 'selected' : ''}>Moderna (Sistema)</option>
            <option value="pixelify" ${s.font === 'pixelify' ? 'selected' : ''}>Pixelify Sans</option>
            <option value="vt323" ${s.font === 'vt323' ? 'selected' : ''}>VT323 Retro</option>
          </select>
        </div>

        <div class="settings-row">
          <div class="settings-row-label">
            <strong>Tamaño de portadas</strong>
            <span>Densidad de la cuadrícula en Biblioteca y Explorar.</span>
          </div>
          <div class="segment-control">
            <button class="seg-btn ${s.density === 'S' ? 'active' : ''}" type="button" data-density="S">Compacto (S)</button>
            <button class="seg-btn ${s.density === 'M' ? 'active' : ''}" type="button" data-density="M">Normal (M)</button>
            <button class="seg-btn ${s.density === 'L' ? 'active' : ''}" type="button" data-density="L">Grande (L)</button>
          </div>
        </div>

        <div class="settings-row">
          <div class="settings-row-label">
            <strong>Animaciones y micro-interacciones</strong>
            <span>Transición circular de tema, cascada de portadas y físicas en paneles.</span>
          </div>
          <div class="segment-control" role="group" aria-label="Intensidad de animaciones">
            <button class="seg-btn ${(s.motionLevel || 'full') === 'full' ? 'active' : ''}" type="button" data-motion-level="full">Completas</button>
            <button class="seg-btn ${s.motionLevel === 'subtle' ? 'active' : ''}" type="button" data-motion-level="subtle">Sutiles</button>
            <button class="seg-btn ${s.motionLevel === 'off' ? 'active' : ''}" type="button" data-motion-level="off">Desactivadas</button>
          </div>
        </div>

        <div class="settings-row">
          <div class="settings-row-label">
            <strong>Portadas animadas (GIF / WebP)</strong>
            <span>Controla el consumo de CPU en bibliotecas grandes.</span>
          </div>
          <select id="set-animated-covers" class="clean-select" aria-label="Portadas animadas">
            <option value="static" ${s.animatedCovers === 'static' ? 'selected' : ''}>Estáticas (recomendado)</option>
            <option value="hover" ${s.animatedCovers === 'hover' ? 'selected' : ''}>Al pasar cursor</option>
            <option value="always" ${s.animatedCovers === 'always' ? 'selected' : ''}>Siempre animadas</option>
          </select>
        </div>

        <div class="settings-row">
          <div class="settings-row-label">
            <strong>Caché local de portadas</strong>
            <span id="cover-cache-stats-text">Calculando tamaño...</span>
          </div>
          <button class="btn-danger-ghost btn-sm" type="button" data-clear-cover-cache>Vaciar caché</button>
        </div>
      </section>

      <section class="settings-group">
        <h2>Alertas de nuevos estrenos</h2>
        <p class="settings-desc">Revisión automática en segundo plano para mangas y animes. Última revisión: ${escapeHtml(lastCheckText)}.</p>

        <div class="settings-row">
          <div class="settings-row-label">
            <strong>Activar revisión automática</strong>
            <span>Comprueba capítulos y episodios nuevos periódicamente.</span>
          </div>
          <label class="toggle-inline">
            <input id="set-alerts-enabled" type="checkbox" ${s.alertsEnabled !== false ? 'checked' : ''} />
            <span>Activa</span>
          </label>
        </div>

        <div class="settings-row">
          <div class="settings-row-label">
            <strong>Frecuencia de revisión</strong>
            <span>Intervalo de alarma en segundo plano.</span>
          </div>
          <select id="set-check-interval" class="clean-select" aria-label="Frecuencia de revisión">
            <option value="15" ${Number(s.checkIntervalMinutes) === 15 ? 'selected' : ''}>Cada 15 min</option>
            <option value="30" ${Number(s.checkIntervalMinutes) === 30 ? 'selected' : ''}>Cada 30 min</option>
            <option value="60" ${Number(s.checkIntervalMinutes) === 60 ? 'selected' : ''}>Cada 1 hora</option>
            <option value="120" ${Number(s.checkIntervalMinutes) === 120 ? 'selected' : ''}>Cada 2 horas</option>
            <option value="240" ${Number(s.checkIntervalMinutes) === 240 ? 'selected' : ''}>Cada 4 horas</option>
          </select>
        </div>

        <div class="settings-row">
          <div class="settings-row-label">
            <strong>Notificaciones de escritorio</strong>
            <span>Muestra un aviso del sistema cuando haya estrenos.</span>
          </div>
          <label class="toggle-inline">
            <input id="set-desktop-notifs" type="checkbox" ${s.desktopNotifications !== false ? 'checked' : ''} />
            <span>Activas</span>
          </label>
        </div>

        <div class="backup-actions-row" style="margin-top:8px;">
          <button class="btn-ghost btn-sm" type="button" data-run-release-check>↻ Revisar estrenos ahora</button>
          <button class="btn-ghost btn-sm" type="button" data-test-notification>Probar notificación</button>
        </div>
      </section>

      <section class="settings-group">
        <h2>Preferencias de Manga</h2>
        <p class="settings-desc">Configuración del lector integrado y filtros de fuentes de manga.</p>

        <div class="settings-row">
          <div class="settings-row-label">
            <strong>Modo de lectura predeterminado</strong>
            <span>Cascada continua o página por página.</span>
          </div>
          <select id="set-reader-mode" class="clean-select" aria-label="Modo de lectura">
            <option value="vertical" ${s.readerMode !== 'single' ? 'selected' : ''}>Cascada vertical</option>
            <option value="single" ${s.readerMode === 'single' ? 'selected' : ''}>Página única</option>
          </select>
        </div>

        <div class="settings-row">
          <div class="settings-row-label">
            <strong>Ancho predeterminado del lector</strong>
            <span id="set-reader-width-val" class="tabular">${Number(s.readerWidth) || 860} px</span>
          </div>
          <input id="set-reader-width" class="hud-slider" style="width:160px;" type="range" min="520" max="1400" step="20" value="${Number(s.readerWidth) || 860}" aria-label="Ancho del lector" />
        </div>

        ${
          hasDataSaver
            ? `
        <div class="settings-row">
          <div class="settings-row-label">
            <strong>Modo ahorro de datos</strong>
            <span>Carga imágenes comprimidas en fuentes compatibles.</span>
          </div>
          <label class="toggle-inline">
            <input id="set-data-saver" type="checkbox" ${s.dataSaver ? 'checked' : ''} />
            <span>Activado</span>
          </label>
        </div>`
            : ''
        }

        ${
          hasLangFilter
            ? `
        <div class="settings-row">
          <div class="settings-row-label">
            <strong>Idiomas de capítulos</strong>
            <span>Se muestran capítulos en los idiomas marcados.</span>
          </div>
          <div class="lang-checks">
            <label class="toggle-inline"><input type="checkbox" data-md-lang="es" ${langs.includes('es') ? 'checked' : ''} /><span>ES</span></label>
            <label class="toggle-inline"><input type="checkbox" data-md-lang="es-la" ${langs.includes('es-la') ? 'checked' : ''} /><span>ES-LA</span></label>
            <label class="toggle-inline"><input type="checkbox" data-md-lang="en" ${langs.includes('en') ? 'checked' : ''} /><span>EN</span></label>
          </div>
        </div>`
            : ''
        }

        ${
          hasNsfwFilter
            ? `
        <div class="settings-row">
          <div class="settings-row-label">
            <strong>Incluir resultados +18</strong>
            <span>Desactivado por defecto en fuentes compatibles.</span>
          </div>
          <label class="toggle-inline">
            <input id="set-mw-nsfw" type="checkbox" ${s.manhwawebIncludeNsfw ? 'checked' : ''} />
            <span>Permitir</span>
          </label>
        </div>`
            : ''
        }
      </section>

      <section class="settings-group" style="border-bottom:none;">
        <h2>Preferencias de Anime</h2>
        <p class="settings-desc">Reproductor híbrido, bloqueo anti-popups y feed de estrenos.</p>

        <div class="settings-row">
          <div class="settings-row-label">
            <strong>Marcar episodio como visto automáticamente</strong>
            <span>Cuenta regresiva mientras la pestaña está visible.</span>
          </div>
          <select id="set-automark-delay" class="clean-select" aria-label="Auto-marcar visto">
            <option value="0" ${autoDelayVal === '0' ? 'selected' : ''}>Inmediato al abrir</option>
            <option value="30" ${autoDelayVal === '30' ? 'selected' : ''}>Tras 30 segundos</option>
            <option value="60" ${autoDelayVal === '60' ? 'selected' : ''}>Tras 60 segundos</option>
            <option value="90" ${autoDelayVal === '90' ? 'selected' : ''}>Tras 90 segundos</option>
            <option value="120" ${autoDelayVal === '120' ? 'selected' : ''}>Tras 2 minutos</option>
            <option value="180" ${autoDelayVal === '180' ? 'selected' : ''}>Tras 3 minutos</option>
            <option value="-1" ${autoDelayVal === '-1' ? 'selected' : ''}>Solo manual</option>
          </select>
        </div>

        <div class="settings-row">
          <div class="settings-row-label">
            <strong>Sandbox anti-popups en servidores externos</strong>
            <span>Bloquea ventanas emergentes en reproductores de terceros.</span>
          </div>
          <label class="toggle-inline">
            <input id="set-sandbox-global" type="checkbox" ${s.sandboxGlobal !== false ? 'checked' : ''} />
            <span>Activado</span>
          </label>
        </div>

        <div class="settings-row">
          <div class="settings-row-label">
            <strong>Idioma preferido de servidores</strong>
            <span>Prioriza servidores SUB o Latino cuando estén disponibles.</span>
          </div>
          <select id="set-preferred-lang" class="clean-select" aria-label="Idioma preferido">
            <option value="all" ${s.preferredLang === 'all' ? 'selected' : ''}>Cualquiera</option>
            <option value="SUB" ${s.preferredLang === 'SUB' ? 'selected' : ''}>Subtitulado (SUB)</option>
            <option value="LAT" ${s.preferredLang === 'LAT' ? 'selected' : ''}>Español Latino (LAT)</option>
          </select>
        </div>

        <div class="settings-row">
          <div class="settings-row-label">
            <strong>Modo Cine por defecto</strong>
            <span>Amplía el escenario 16:9 al abrir el reproductor.</span>
          </div>
          <label class="toggle-inline">
            <input id="set-cinema-default" type="checkbox" ${s.cinemaDefault ? 'checked' : ''} />
            <span>Activado</span>
          </label>
        </div>

        <div class="settings-row">
          <div class="settings-row-label">
            <strong>Agrupar episodios recientes</strong>
            <span>Combina un mismo episodio publicado en varias fuentes.</span>
          </div>
          <label class="toggle-inline">
            <input id="set-group-recent" type="checkbox" ${s.groupRecentEpisodes !== false ? 'checked' : ''} />
            <span>Agrupado</span>
          </label>
        </div>
      </section>
    </div>
  `;

  refreshCoverCacheStatsDom();
}
