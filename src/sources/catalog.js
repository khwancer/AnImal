// Gestión del catálogo remoto de fuentes (GitHub / URL personalizada / archivo .json local)
// Al instalar en blanco, no hay ninguna fuente activa hasta que el usuario la active.
import { isValidMedia } from '../domain.js';
import { safeHttpUrl } from '../storage.js';

export const DEFAULT_CATALOG_URL =
  'https://raw.githubusercontent.com/khwancer/AnImal/main/catalog/index.json';

const STORAGE_KEY_INSTALLED = 'installedSources';
const DNR_BASE_ID = 1000;
const DNR_SLOTS_PER_SOURCE = 20;

const ALLOWED_HEADER_OPS = new Set(['set', 'remove', 'append']);
const ALLOWED_RESOURCE_TYPES = new Set([
  'image',
  'sub_frame',
  'xmlhttprequest',
  'media',
  'main_frame',
  'script',
  'stylesheet',
  'other'
]);

function isSafeKey(key) {
  return typeof key === 'string' && key !== '__proto__' && key !== 'constructor' && key !== 'prototype';
}

function hasChromeStorage() {
  return typeof chrome !== 'undefined' && Boolean(chrome?.storage?.local);
}

export async function getInstalledSourcesMap() {
  if (hasChromeStorage()) {
    const res = await chrome.storage.local.get(STORAGE_KEY_INSTALLED);
    const map = res[STORAGE_KEY_INSTALLED];
    return map && typeof map === 'object' && !Array.isArray(map) ? map : {};
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEY_INSTALLED);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

async function saveInstalledSourcesMap(map) {
  if (hasChromeStorage()) {
    await chrome.storage.local.set({ [STORAGE_KEY_INSTALLED]: map });
  } else {
    localStorage.setItem(STORAGE_KEY_INSTALLED, JSON.stringify(map));
  }
}

export function validateSourceManifest(raw) {
  const errors = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { valid: false, errors: ['El archivo no es un objeto JSON válido.'] };
  }
  if (raw.schemaVersion !== 1) {
    errors.push('schemaVersion debe ser 1.');
  }
  if (typeof raw.id !== 'string' || !/^[a-z0-9][a-z0-9_-]{1,39}$/i.test(raw.id) || !isSafeKey(raw.id)) {
    errors.push('id inválido (solo letras, números, - o _).');
  }
  if (typeof raw.name !== 'string' || !raw.name.trim()) {
    errors.push('Falta name.');
  }
  if (!isValidMedia(raw.media)) {
    errors.push('media debe ser "manga" o "anime".');
  }
  if (!safeHttpUrl(raw.homeUrl || raw.baseUrl || '')) {
    errors.push('Falta homeUrl o baseUrl válida (https://).');
  }
  if (Array.isArray(raw.domains)) {
    for (const d of raw.domains) {
      if (typeof d !== 'string' || !/^https?:\/\/[^/]+\/\*$/i.test(d)) {
        errors.push(`Dominio de permiso inválido: ${String(d)} (usa formato https://dominio.com/*).`);
      }
    }
  }
  if (Array.isArray(raw.dnrRules)) {
    for (const r of raw.dnrRules) {
      if (!r || typeof r !== 'object' || !Array.isArray(r.requestDomains) || r.requestDomains.length === 0) {
        errors.push('Regla DNR sin requestDomains.');
        break;
      }
      const reqHeaders = Array.isArray(r.requestHeaders) ? r.requestHeaders : [];
      const resHeaders = Array.isArray(r.responseHeaders) ? r.responseHeaders : [];
      if (reqHeaders.length === 0 && resHeaders.length === 0) {
        errors.push('Regla DNR sin requestHeaders ni responseHeaders.');
        break;
      }
      for (const h of [...reqHeaders, ...resHeaders]) {
        if (!h?.header || !ALLOWED_HEADER_OPS.has(h.operation)) {
          errors.push(`Operación de cabecera inválida en DNR: ${String(h?.header || '')}.`);
        }
      }
    }
  }
  if (!raw.operations || typeof raw.operations !== 'object' || Array.isArray(raw.operations)) {
    errors.push('Falta el bloque operations.');
  }

  return {
    valid: errors.length === 0,
    errors,
    manifest: errors.length === 0 ? raw : null
  };
}

function resolveCatalogBaseUrl(indexUrl) {
  const clean = safeHttpUrl(indexUrl) || DEFAULT_CATALOG_URL;
  return clean.replace(/\/[^/]*$/, '/');
}

export async function fetchCatalogIndex(catalogUrl = DEFAULT_CATALOG_URL) {
  const targetUrl = safeHttpUrl(catalogUrl) || DEFAULT_CATALOG_URL;
  const cacheBust = `${targetUrl}${targetUrl.includes('?') ? '&' : '?'}t=${Date.now()}`;

  try {
    const res = await fetch(cacheBust, { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    if (!json || !Array.isArray(json.sources)) {
      throw new Error('Formato de index.json inválido.');
    }
    return {
      ok: true,
      origin: 'remote',
      catalogUrl: targetUrl,
      baseUrl: resolveCatalogBaseUrl(targetUrl),
      version: json.version || 1,
      sources: json.sources.filter((s) => s && isSafeKey(s.id) && isValidMedia(s.media))
    };
  } catch (remoteErr) {
    throw new Error(`No se pudo cargar el catálogo (${remoteErr?.message || 'error de red'}).`);
  }
}

export async function fetchSourceManifest(entry, catalogBaseUrl) {
  const rawFile = String(entry?.file || '').trim();
  if (!rawFile) throw new Error('La entrada del catálogo no especifica file.');
  const manifestUrl = /^https?:\/\//i.test(rawFile) || rawFile.startsWith('chrome-extension://')
    ? rawFile
    : `${String(catalogBaseUrl || '').replace(/\/+$/, '')}/${rawFile.replace(/^\/+/, '')}`;

  const res = await fetch(manifestUrl, { cache: 'no-store' });
  if (!res.ok) throw new Error(`No se pudo descargar ${entry.name || entry.id} (HTTP ${res.status}).`);
  const json = await res.json();
  const check = validateSourceManifest(json);
  if (!check.valid) {
    throw new Error(`Manifiesto inválido: ${check.errors.join(' ')}`);
  }
  return check.manifest;
}

export async function requestDomainsPermission(domains = []) {
  const origins = Array.from(
    new Set((Array.isArray(domains) ? domains : []).filter((d) => /^https?:\/\/[^/]+\/\*$/i.test(d)))
  );
  if (origins.length === 0) return true;
  if (typeof chrome === 'undefined' || !chrome?.permissions?.request) return true;

  try {
    const already = await chrome.permissions.contains({ origins });
    if (already) return true;
  } catch {
    // Continuar con request
  }

  return chrome.permissions.request({ origins });
}

export async function syncDynamicDnrRules(installedMap) {
  if (typeof chrome === 'undefined' || !chrome?.declarativeNetRequest?.updateDynamicRules) {
    return;
  }
  const existing = await chrome.declarativeNetRequest.getDynamicRules();
  const removeRuleIds = existing
    .map((r) => r.id)
    .filter((id) => id >= DNR_BASE_ID);

  const addRules = [];
  const entries = Object.values(installedMap || {})
    .filter((item) => item && item.enabled !== false && item.manifest)
    .sort((a, b) => String(a.manifest.id).localeCompare(String(b.manifest.id)));

  let slot = 0;
  for (const item of entries) {
    const rules = Array.isArray(item.manifest.dnrRules) ? item.manifest.dnrRules : [];
    const baseId = DNR_BASE_ID + slot * DNR_SLOTS_PER_SOURCE;
    slot++;

    rules.slice(0, DNR_SLOTS_PER_SOURCE).forEach((r, idx) => {
      if (!r || !Array.isArray(r.requestDomains) || r.requestDomains.length === 0) return;
      const resourceTypes = (Array.isArray(r.resourceTypes) ? r.resourceTypes : ['image', 'xmlhttprequest'])
        .filter((t) => ALLOWED_RESOURCE_TYPES.has(t));
      if (resourceTypes.length === 0) return;

      const action = { type: 'modifyHeaders' };
      if (Array.isArray(r.requestHeaders) && r.requestHeaders.length > 0) {
        action.requestHeaders = r.requestHeaders.map((h) => ({
          header: String(h.header),
          operation: h.operation,
          ...(h.operation === 'remove' ? {} : { value: String(h.value ?? '') })
        }));
      }
      if (Array.isArray(r.responseHeaders) && r.responseHeaders.length > 0) {
        action.responseHeaders = r.responseHeaders.map((h) => ({
          header: String(h.header),
          operation: h.operation,
          ...(h.operation === 'remove' ? {} : { value: String(h.value ?? '') })
        }));
      }

      addRules.push({
        id: baseId + idx,
        priority: Number(r.priority) || 1,
        action,
        condition: {
          requestDomains: r.requestDomains.map(String),
          resourceTypes
        }
      });
    });
  }

  await chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds,
    addRules
  });
}

const TRACKER_SCRIPT_ID = 'animal_dynamic_tracker';

export async function syncDynamicTrackerScripts(installedMap) {
  if (typeof chrome === 'undefined' || !chrome?.scripting?.registerContentScripts) {
    return;
  }
  const matches = new Set();
  for (const item of Object.values(installedMap || {})) {
    if (!item || item.enabled === false || !item.manifest) continue;
    for (const rawHost of Array.isArray(item.manifest.trackerHosts) ? item.manifest.trackerHosts : []) {
      const host = String(rawHost || '').replace(/^https?:\/\//i, '').replace(/^www\./i, '').replace(/\/.*$/, '').toLowerCase();
      if (!host || !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(host)) continue;
      matches.add(`https://${host}/*`);
      matches.add(`https://*.${host}/*`);
    }
  }

  try {
    await chrome.scripting.unregisterContentScripts({ ids: [TRACKER_SCRIPT_ID] });
  } catch {
    // No estaba registrado aún
  }

  if (matches.size > 0) {
    try {
      await chrome.scripting.registerContentScripts([
        {
          id: TRACKER_SCRIPT_ID,
          matches: Array.from(matches),
          js: ['content_tracker.js'],
          runAt: 'document_idle',
          persistAcrossSessions: true
        }
      ]);
    } catch {
      // Puede fallar si aún falta el permiso de alguno de los hosts
    }
  }
}

export async function installSourceManifest(manifest, { catalogUrl = '', skipPermissionPrompt = false } = {}) {
  const check = validateSourceManifest(manifest);
  if (!check.valid) {
    throw new Error(`Manifiesto inválido: ${check.errors.join(' ')}`);
  }
  const clean = check.manifest;
  if (!skipPermissionPrompt) {
    const granted = await requestDomainsPermission(clean.domains);
    if (!granted) {
      throw new Error(`Permiso denegado para los dominios de ${clean.name}.`);
    }
  }

  const map = await getInstalledSourcesMap();
  const prev = map[clean.id];
  const now = Date.now();
  map[clean.id] = {
    manifest: clean,
    enabled: true,
    catalogUrl: catalogUrl || prev?.catalogUrl || '',
    installedAt: prev?.installedAt || now,
    updatedAt: now
  };
  await saveInstalledSourcesMap(map);
  await syncDynamicDnrRules(map);
  await syncDynamicTrackerScripts(map);
  return map;
}

export async function toggleInstalledSource(sourceId, enabled) {
  if (!isSafeKey(sourceId)) return getInstalledSourcesMap();
  const map = await getInstalledSourcesMap();
  const entry = map[sourceId];
  if (!entry) return map;

  if (enabled) {
    const granted = await requestDomainsPermission(entry.manifest?.domains);
    if (!granted) {
      throw new Error(`Permiso denegado para reactivar ${entry.manifest?.name || sourceId}.`);
    }
  }
  entry.enabled = Boolean(enabled);
  entry.updatedAt = Date.now();
  await saveInstalledSourcesMap(map);
  await syncDynamicDnrRules(map);
  await syncDynamicTrackerScripts(map);
  return map;
}

export async function removeInstalledSource(sourceId) {
  if (!isSafeKey(sourceId)) return getInstalledSourcesMap();
  const map = await getInstalledSourcesMap();
  if (!map[sourceId]) return map;
  delete map[sourceId];
  await saveInstalledSourcesMap(map);
  await syncDynamicDnrRules(map);
  await syncDynamicTrackerScripts(map);
  return map;
}
