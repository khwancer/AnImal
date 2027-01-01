// Motor declarativo para fuentes JSON de AnImal — 100% compatible con Service Worker sin DOM.
// Ejecuta manifiestos schemaVersion: 1 sin eval ni ejecución de código dinámico.
import {
  fetchHtml,
  decodeHtmlEntities,
  stripTags,
  extractAttr,
  extractMeta,
  decodeBase64Utf8,
  detectLangTag,
  isCleanEmbedServer,
  mapWithConcurrency
} from './anime/utils.js';

function isSafeKey(key) {
  return key !== '__proto__' && key !== 'constructor' && key !== 'prototype';
}

function getByPath(obj, path) {
  if (!obj || typeof path !== 'string' || !path) return undefined;
  if (path === '$') return obj;
  const parts = path.replace(/\[(\d+)\]/g, '.$1').split('.').filter(Boolean);
  let cur = obj;
  for (const part of parts) {
    if (!isSafeKey(part) || cur === null || cur === undefined) return undefined;
    cur = cur[part];
  }
  return cur;
}

function compileRegex(pattern, flags = 'i') {
  if (typeof pattern !== 'string' || !pattern || pattern.length > 500) return null;
  const cleanFlags = String(flags || '').replace(/[^gimsuy]/g, '');
  return new RegExp(pattern, cleanFlags);
}

function interpolate(template, vars = {}) {
  if (typeof template !== 'string') return '';
  return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (_match, key) => {
    const val = vars[key];
    return val === undefined || val === null ? '' : String(val);
  });
}

function normalizeUrlMaybe(raw, baseUrl = '') {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (/^https?:\/\//i.test(s)) return s;
  if (s.startsWith('//')) return `https:${s}`;
  if (s.startsWith('/') && baseUrl) return `${baseUrl.replace(/\/+$/, '')}${s}`;
  return s;
}

function pickLocalized(obj, preferred = ['es', 'es-la', 'en', 'ja-ro']) {
  if (!obj || typeof obj !== 'object') return '';
  for (const lang of preferred) {
    if (typeof obj[lang] === 'string' && obj[lang].trim()) return obj[lang].trim();
  }
  const first = Object.values(obj).find((v) => typeof v === 'string' && v.trim());
  return first ? first.trim() : '';
}

function collectValuesFromSpec(item, spec, ctx = {}) {
  const out = [];
  if (!spec) return out;
  if (Array.isArray(spec)) {
    for (const entry of spec) {
      out.push(...collectValuesFromSpec(item, entry, ctx));
    }
    return out;
  }
  const val = resolveJsonExpr(item, spec, ctx);
  if (Array.isArray(val)) {
    for (const v of val) {
      if (typeof v === 'string' && v.trim()) out.push(v.trim());
    }
  } else if (typeof val === 'string' && val.trim()) {
    out.push(val.trim());
  }
  return out;
}

function applyTransforms(value, transforms = [], ctx = {}) {
  let v = value;
  for (const step of Array.isArray(transforms) ? transforms : []) {
    if (typeof step === 'string') {
      if (step === 'trim') v = String(v ?? '').trim();
      else if (step === 'stripTags') v = stripTags(String(v ?? ''));
      else if (step === 'decodeEntities') v = decodeHtmlEntities(String(v ?? ''));
      else if (step === 'decodeBase64') v = decodeBase64Utf8(String(v ?? ''));
      else if (step === 'upper') v = String(v ?? '').toUpperCase();
      else if (step === 'lower') v = String(v ?? '').toLowerCase();
      else if (step === 'urlEncode') v = encodeURIComponent(String(v ?? ''));
      else if (step === 'urlDecode') {
        try {
          v = decodeURIComponent(String(v ?? ''));
        } catch {
          v = String(v ?? '');
        }
      } else if (step === 'parseFloat') {
        const n = parseFloat(String(v ?? ''));
        v = Number.isFinite(n) ? n : 0;
      } else if (step === 'parseInt') {
        const n = parseInt(String(v ?? ''), 10);
        v = Number.isFinite(n) ? n : 0;
      } else if (step === 'slugToTitle') {
        v = String(v ?? '').replace(/[-_]+/g, ' ').trim();
      } else if (step === 'detectLang') {
        v = detectLangTag(String(v ?? ''));
      } else if (step === 'isoDate') {
        const d = v ? new Date(v) : null;
        v = d && !Number.isNaN(d.getTime()) ? d.toISOString() : '';
      } else if (step === 'resolveUrl') {
        v = normalizeUrlMaybe(v, ctx.baseUrl);
      } else if (step === 'stripSlashes') {
        v = String(v ?? '').replace(/^\/+|\/+$/g, '');
      } else if (step === 'lastSegment') {
        const s = String(v ?? '');
        v = s.includes('/') ? s.split('/').filter(Boolean).pop() || s : s;
      } else if (step === 'positiveNumberOrUndefined') {
        const n = Number(v);
        v = Number.isFinite(n) && n > 0 ? n : undefined;
      } else if (step === 'boolean') {
        v = Boolean(v);
      } else if (step === 'string') {
        v = v === undefined || v === null ? '' : String(v);
      }
      continue;
    }

    if (!step || typeof step !== 'object') continue;
    const op = step.op;
    if (op === 'replace') {
      const re = compileRegex(step.pattern, step.flags || 'g');
      if (re) v = String(v ?? '').replace(re, step.to ?? '');
    } else if (op === 'match') {
      const re = compileRegex(step.pattern, step.flags || 'i');
      const m = re ? String(v ?? '').match(re) : null;
      v = m ? (m[step.group ?? 1] ?? m[0] ?? '') : (step.fallback ?? '');
    } else if (op === 'prefix') {
      const s = String(v ?? '');
      v = s || step.allowEmpty ? `${step.value || ''}${s}` : '';
    } else if (op === 'suffix') {
      const s = String(v ?? '');
      v = s || step.allowEmpty ? `${s}${step.value || ''}` : '';
    } else if (op === 'default') {
      if (v === undefined || v === null || v === '') v = step.value;
    } else if (op === 'map') {
      const key = String(v ?? '');
      if (step.table && isSafeKey(key) && Object.prototype.hasOwnProperty.call(step.table, key)) {
        v = step.table[key];
      } else if (step.fallback !== undefined) {
        v = step.fallback;
      }
    } else if (op === 'split') {
      const sep = step.regex ? compileRegex(step.regex, step.flags || '') : step.by;
      const parts = String(v ?? '').split(sep || ',');
      v = typeof step.index === 'number' ? (parts[step.index] ?? '') : parts;
    } else if (op === 'limit') {
      if (Array.isArray(v)) v = v.slice(0, Math.max(0, Number(step.count) || 0));
    } else if (op === 'ensurePrefix') {
      const s = String(v ?? '').trim();
      const re = compileRegex(step.matchPattern, step.flags || 'i');
      if (s && (!re || !re.test(s))) {
        v = `${step.prefix || ''}${s}`;
      } else {
        v = s;
      }
    } else if (op === 'normalizeSpace') {
      v = String(v ?? '').replace(/\s+/g, step.to ?? '_');
    } else if (op === 'extractAttr') {
      v = extractAttr(String(v ?? ''), step.name || '');
    } else if (op === 'meta') {
      v = extractMeta(String(v ?? ''), step.name || '');
    } else if (op === 'langFromCode') {
      const s = String(v ?? '').toUpperCase();
      if (s === 'DUB' || s.includes('LAT') || s === '3') v = 'LAT';
      else if (s === '2' || s === 'ESP') v = 'ESP';
      else if (s === '1' || s === 'SUB') v = 'SUB';
      else v = s || step.fallback || 'SUB';
    } else if (op === 'template') {
      if (!v && !step.allowEmpty) v = '';
      else v = interpolate(step.template || '', { ...ctx.vars, value: v });
    }
  }
  return v;
}

function resolveJsonExpr(root, expr, ctx = {}) {
  if (expr === null || expr === undefined) return expr;
  if (typeof expr === 'number' || typeof expr === 'boolean') return expr;
  if (typeof expr === 'string') {
    if (expr.startsWith('$')) return getByPath(root, expr.slice(1).replace(/^\./, ''));
    return interpolate(expr, ctx.vars);
  }
  if (typeof expr !== 'object' || Array.isArray(expr)) return expr;

  if (expr.const !== undefined) return expr.const;
  if (expr.var !== undefined) return ctx.vars?.[expr.var];
  if (expr.template !== undefined) {
    const val = interpolate(expr.template, { ...ctx.vars, ...flattenScalarFields(root) });
    return applyTransforms(val, expr.transforms, ctx);
  }
  if (expr.path !== undefined) {
    const raw = getByPath(root, expr.path);
    return applyTransforms(raw ?? expr.default, expr.transforms, ctx);
  }
  if (Array.isArray(expr.coalesce)) {
    for (const candidate of expr.coalesce) {
      const val = resolveJsonExpr(root, candidate, ctx);
      const nonEmptyArray = Array.isArray(val) && val.length > 0;
      const nonEmptyScalar = !Array.isArray(val) && val !== undefined && val !== null && val !== '';
      if (nonEmptyArray || nonEmptyScalar) {
        return applyTransforms(val, expr.transforms, ctx);
      }
    }
    return applyTransforms(expr.default ?? '', expr.transforms, ctx);
  }
  if (expr.localized !== undefined) {
    const obj = typeof expr.localized === 'string' ? getByPath(root, expr.localized) : resolveJsonExpr(root, expr.localized, ctx);
    const val = pickLocalized(obj, expr.preferred || ctx.preferredLangs);
    return applyTransforms(val || expr.default || '', expr.transforms, ctx);
  }
  if (expr.find !== undefined) {
    const arr = getByPath(root, expr.find.in);
    if (!Array.isArray(arr)) return applyTransforms(expr.default ?? '', expr.transforms, ctx);
    const found = arr.find((el) => getByPath(el, expr.find.where.path) === expr.find.where.equals);
    const raw = found ? (expr.find.get ? getByPath(found, expr.find.get) : found) : expr.default;
    return applyTransforms(raw, expr.transforms, ctx);
  }
  if (expr.mapArray !== undefined) {
    const arr = resolveJsonExpr(root, expr.mapArray.in, ctx);
    if (!Array.isArray(arr)) return [];
    const mapped = arr
      .map((el) => {
        if (expr.mapArray.value) {
          const elCtx = { ...ctx, vars: { ...(ctx.vars || {}), ...flattenScalarFields(el) } };
          return resolveJsonExpr(el, expr.mapArray.value, elCtx);
        }
        if (expr.mapArray.objectFirstValue && el && typeof el === 'object') {
          return Object.values(el)[0];
        }
        return el;
      })
      .filter((x) => x !== undefined && x !== null && x !== '');
    return applyTransforms(mapped, expr.transforms, ctx);
  }
  if (expr.uniqueStrings !== undefined) {
    const set = new Set();
    for (const part of expr.uniqueStrings) {
      for (const val of collectValuesFromSpec(root, part, ctx)) {
        set.add(val);
      }
    }
    return Array.from(set);
  }
  if (expr.objectValuesAll !== undefined) {
    const obj = getByPath(root, expr.objectValuesAll);
    const set = new Set();
    if (obj && typeof obj === 'object') {
      const items = Array.isArray(obj) ? obj : [obj];
      for (const entry of items) {
        if (entry && typeof entry === 'object') {
          for (const val of Object.values(entry)) {
            if (typeof val === 'string' && val.trim()) set.add(val.trim());
          }
        }
      }
    }
    return Array.from(set);
  }
  if (expr.join !== undefined) {
    const arr = resolveJsonExpr(root, expr.join.in, ctx);
    if (!Array.isArray(arr)) return expr.default ?? '';
    return applyTransforms(arr.filter(Boolean).join(expr.join.by ?? ', '), expr.transforms, ctx);
  }
  if (expr.countTruthy !== undefined) {
    return Boolean(resolveJsonExpr(root, expr.countTruthy, ctx));
  }
  return undefined;
}

function flattenScalarFields(obj) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return {};
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    if (isSafeKey(k) && (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean')) {
      out[k] = v;
    }
  }
  return out;
}

function passesFilter(item, filter) {
  if (!filter || typeof filter !== 'object') return true;
  if (Array.isArray(filter.falsy)) {
    for (const p of filter.falsy) {
      if (getByPath(item, p)) return false;
    }
  }
  if (Array.isArray(filter.truthy)) {
    for (const p of filter.truthy) {
      if (!getByPath(item, p)) return false;
    }
  }
  if (Array.isArray(filter.notIn)) {
    for (const rule of filter.notIn) {
      const val = String(getByPath(item, rule.path) ?? '');
      if (Array.isArray(rule.values) && rule.values.includes(val)) return false;
    }
  }
  return true;
}

function computeChapterStats(chapters, { dropOutlierGap = 0, reportedCount = 0 } = {}) {
  const uniqueNums = new Set();
  const numericSet = new Set();
  for (const ch of chapters || []) {
    const raw = ch?.number;
    if (raw !== undefined && raw !== null && raw !== '' && raw !== '?') {
      uniqueNums.add(String(raw));
      const n = parseFloat(String(raw));
      if (Number.isFinite(n) && n > 0) {
        numericSet.add(n);
      }
    }
  }
  const nums = Array.from(numericSet).sort((a, b) => b - a);
  if (dropOutlierGap > 0) {
    while (nums.length > 1 && nums[0] - nums[1] > dropOutlierGap) {
      nums.shift();
    }
  }
  const chaptersCount = uniqueNums.size || (chapters?.length || 0) || reportedCount || 0;
  const latestChapter = nums.length > 0 ? nums[0] : (reportedCount > 0 ? reportedCount : chaptersCount);
  return { chaptersCount, latestChapter, topNumeric: nums.length > 0 ? nums[0] : undefined };
}

function extractHtmlField(html, spec, ctx = {}) {
  if (!spec) return '';
  if (typeof spec === 'string') return interpolate(spec, ctx.vars);
  if (spec.const !== undefined) return spec.const;
  if (spec.var !== undefined) return ctx.vars?.[spec.var];

  if (Array.isArray(spec.coalesce)) {
    for (const c of spec.coalesce) {
      const val = extractHtmlField(html, c, ctx);
      if (Array.isArray(val) ? val.length > 0 : val !== undefined && val !== null && val !== '') {
        return applyTransforms(val, spec.transforms, ctx);
      }
    }
    return applyTransforms(spec.default ?? '', spec.transforms, ctx);
  }

  if (spec.meta) {
    const val = extractMeta(html, spec.meta);
    return applyTransforms(val || spec.default || '', spec.transforms, ctx);
  }

  if (spec.attr) {
    const src = spec.source === 'attrs' ? (ctx.attrs || html) : html;
    const val = extractAttr(src, spec.attr);
    return applyTransforms(val || spec.default || '', spec.transforms, ctx);
  }

  if (spec.group !== undefined) {
    const raw = ctx.match?.[spec.group] ?? '';
    return applyTransforms(raw || spec.default || '', spec.transforms, ctx);
  }

  if (spec.pattern) {
    const target = spec.source === 'attrs' ? (ctx.attrs || html) : html;
    const patternStr = spec.interpolate ? interpolate(spec.pattern, ctx.vars) : spec.pattern;
    const re = compileRegex(patternStr, spec.flags || 'i');
    if (!re) return spec.default ?? '';
    if (spec.all) {
      const items = [];
      const seen = new Set();
      let m;
      const gRe = new RegExp(re.source, re.flags.includes('g') ? re.flags : `${re.flags}g`);
      while ((m = gRe.exec(target)) !== null) {
        const raw = m[spec.group ?? 1] ?? m[0] ?? '';
        const val = applyTransforms(raw, spec.transforms, ctx);
        const key = String(val ?? '');
        if (!key) continue;
        if (spec.unique && seen.has(key)) continue;
        seen.add(key);
        items.push(val);
        if (items.length > 1000) break;
      }
      return items;
    }
    const m = target.match(re);
    const raw = m ? (m[spec.group ?? 1] ?? m[0] ?? '') : '';
    return applyTransforms(raw || spec.default || '', spec.transforms, ctx);
  }

  if (spec.template) {
    const vars = { ...ctx.vars };
    if (spec.fields && typeof spec.fields === 'object') {
      for (const [k, sub] of Object.entries(spec.fields)) {
        if (isSafeKey(k)) vars[k] = extractHtmlField(html, sub, ctx);
      }
    }
    return applyTransforms(interpolate(spec.template, vars), spec.transforms, ctx);
  }

  return spec.default ?? '';
}

function runHtmlListExtract(html, listSpec, baseCtx = {}) {
  if (!listSpec) return [];
  const results = [];
  const seen = new Set();
  const reserved = new Set(Array.isArray(listSpec.exclude) ? listSpec.exclude : []);

  const processChunk = (chunk, match, attrs = '') => {
    const ctx = { ...baseCtx, match, attrs };
    if (listSpec.requirePattern) {
      const reqTarget = listSpec.requireOn === 'attrs' ? attrs : chunk;
      const reqRe = compileRegex(listSpec.requirePattern, listSpec.requireFlags || 'i');
      if (reqRe && !reqRe.test(reqTarget)) return;
    }
    const item = {};
    for (const [field, spec] of Object.entries(listSpec.fields || {})) {
      if (!isSafeKey(field)) continue;
      item[field] = extractHtmlField(chunk, spec, ctx);
    }
    if (listSpec.requiredField && !item[listSpec.requiredField]) return;
    const dedupeVal = listSpec.uniqueBy ? String(item[listSpec.uniqueBy] ?? '') : '';
    if (listSpec.excludeField && reserved.has(String(item[listSpec.excludeField] ?? ''))) return;
    if (listSpec.uniqueBy) {
      if (!dedupeVal || seen.has(dedupeVal)) return;
      seen.add(dedupeVal);
    }
    results.push(item);
  };

  if (listSpec.splitBy) {
    const splitRe = compileRegex(listSpec.splitBy, listSpec.splitFlags || 'i');
    if (!splitRe) return [];
    const blocks = html.split(splitRe).slice(1);
    const maxLen = Number(listSpec.chunkLimit) || 3000;
    for (const block of blocks) {
      processChunk(block.slice(0, maxLen), null, '');
      if (results.length >= (listSpec.maxItems || 500)) break;
    }
    return results;
  }

  if (listSpec.matchAll) {
    const pat = listSpec.interpolateMatchAll
      ? interpolate(listSpec.matchAll, baseCtx.vars)
      : listSpec.matchAll;
    const rawFlags = listSpec.flags || 'gi';
    const re = compileRegex(pat, rawFlags.includes('g') ? rawFlags : `${rawFlags}g`);
    if (!re) return [];
    let m;
    while ((m = re.exec(html)) !== null) {
      const attrs = listSpec.attrsGroup ? (m[listSpec.attrsGroup] || '') : '';
      const chunk = listSpec.chunkGroup ? (m[listSpec.chunkGroup] || '') : m[0];
      processChunk(chunk, m, attrs);
      if (results.length >= (listSpec.maxItems || 500)) break;
    }
  }
  return results;
}

async function fetchJsonWithTimeout(url, options = {}, timeoutMs = 8500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...options, signal: controller.signal });
    if (!res.ok) {
      const err = new Error(`HTTP ${res.status}`);
      err.status = res.status;
      err.url = url;
      throw err;
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function fetchTextWithTimeout(url, options = {}, timeoutMs = 8500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...options, signal: controller.signal });
    const text = await res.text();
    if (!res.ok) {
      const err = new Error(`HTTP ${res.status}`);
      err.status = res.status;
      err.url = url;
      throw err;
    }
    return text;
  } finally {
    clearTimeout(timer);
  }
}

function buildVars(manifest, extra = {}) {
  const baseUrl = String(manifest.baseUrl || manifest.homeUrl || '').replace(/\/+$/, '');
  return {
    baseUrl,
    homeUrl: manifest.homeUrl || `${baseUrl}/`,
    sourceId: manifest.id,
    ...extra
  };
}

function normalizeIdWithSpec(rawId, spec, baseUrl) {
  if (!spec) return String(rawId ?? '').trim();
  return applyTransforms(String(rawId ?? '').trim(), spec, { baseUrl });
}

function escapeRegexLiteral(s) {
  return String(s || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function parseUrlParams(spec, vars, options = {}) {
  const url = interpolate(spec.url || '', vars);
  if (!spec.params && !spec.repeatParams) return url;
  const parsed = new URL(url);
  if (spec.params && typeof spec.params === 'object') {
    for (const [k, v] of Object.entries(spec.params)) {
      if (!isSafeKey(k)) continue;
      if (v && typeof v === 'object' && v.conditional) {
        const cond = Boolean(vars[v.conditional]);
        const val = interpolate(cond ? v.then : v.else, vars);
        if (val !== '') parsed.searchParams.set(k, val);
      } else {
        parsed.searchParams.set(k, interpolate(String(v ?? ''), vars));
      }
    }
  }
  if (Array.isArray(spec.repeatParams)) {
    for (const rp of spec.repeatParams) {
      if (rp.from === 'langs') {
        const langs = Array.isArray(options.langs) && options.langs.length > 0
          ? options.langs
          : (rp.default || ['es', 'es-la', 'en']);
        for (const l of langs) parsed.searchParams.append(rp.key, l);
      } else if (Array.isArray(rp.values)) {
        for (const v of rp.values) parsed.searchParams.append(rp.key, v);
      }
    }
  }
  return parsed.href;
}

export function createSourceFromManifest(manifest) {
  const baseUrl = String(manifest.baseUrl || manifest.homeUrl || '').replace(/\/+$/, '');
  const homeUrl = manifest.homeUrl || `${baseUrl}/`;
  const timeoutMs = Number(manifest.checker?.timeoutMs) || 8500;
  const media = manifest.media;

  const source = {
    id: manifest.id,
    name: manifest.name,
    shortName: manifest.shortName || manifest.name.slice(0, 3).toUpperCase(),
    badgeColor: manifest.badgeColor || '#38bdf8',
    homeUrl,
    media,
    priority: Number(manifest.priority) || 0,
    externalOnly: Boolean(manifest.externalOnly),
    openChaptersInTab: Boolean(manifest.openChaptersInTab),
    capabilities: manifest.capabilities || {},
    checker: {
      concurrency: Number(manifest.checker?.concurrency) || 3,
      pacingMs: Number(manifest.checker?.pacingMs) || 80,
      timeoutMs
    },
    trackerHosts: Array.isArray(manifest.trackerHosts) ? manifest.trackerHosts : [],
    version: manifest.version || '1.0.0',
    declarative: true
  };

  const ops = manifest.operations || {};

  if (ops.search) {
    source.getSearchUrl = (query) => {
      const q = (query || '').trim();
      const qUnder = q.replace(/\s+/g, '_');
      const vars = buildVars(manifest, {
        query: q,
        queryEncoded: encodeURIComponent(q),
        queryUnderscored: encodeURIComponent(qUnder),
        page: 0,
        page1: 1,
        offset: 0,
        limit: ops.search.defaultLimit || 20
      });
      if (!q && ops.search.emptyUrl) {
        return parseUrlParams({ ...ops.search, url: ops.search.emptyUrl }, vars);
      }
      return parseUrlParams(ops.search, vars);
    };

    source.search = async (query, opts = {}) => {
      const q = (query || '').trim();
      if (ops.search.requireQuery && !q) return [];
      const page = Number(opts.page) || 0;
      const limit = Number(opts.limit) || ops.search.defaultLimit || 20;
      const includeNsfw = Boolean(opts.includeNsfw);
      const qUnder = q.replace(/\s+/g, '_');
      const vars = buildVars(manifest, {
        query: q,
        queryEncoded: encodeURIComponent(q),
        queryUnderscored: encodeURIComponent(qUnder),
        page,
        page1: page + 1,
        offset: page * limit,
        limit,
        includeNsfw: includeNsfw ? '1' : '',
        erotico: includeNsfw ? '' : 'no',
        orderItem: q ? (ops.search.queryOrderItem || 'alfabetico') : (ops.search.emptyOrderItem || 'num_chapter')
      });
      const url = (!q && ops.search.emptyUrl)
        ? parseUrlParams({ ...ops.search, url: ops.search.emptyUrl }, vars, opts)
        : parseUrlParams(ops.search, vars, opts);

      if (ops.search.kind === 'json') {
        const json = await fetchJsonWithTimeout(url, { headers: ops.search.headers }, timeoutMs);
        const list = getByPath(json, ops.search.itemsPath || 'data');
        if (!Array.isArray(list)) return [];
        const ctx = { baseUrl, vars, preferredLangs: opts.langs };
        return list
          .filter((item) => passesFilter(item, ops.search.filter))
          .map((item) => mapObjectFromSpec(item, ops.search.fields, manifest.id, ctx))
          .filter((item) => item && item.id);
      }

      let html = await fetchHtml(url, { timeoutMs, headers: ops.search.headers });
      let items = runHtmlListExtract(html, ops.search.list, { baseUrl, vars });
      if (items.length === 0 && q && /\s/.test(q) && ops.search.fallbackUrl) {
        try {
          const fbUrl = interpolate(ops.search.fallbackUrl, vars);
          html = await fetchHtml(fbUrl, { timeoutMs, headers: ops.search.headers });
          items = runHtmlListExtract(html, ops.search.list, { baseUrl, vars });
        } catch {
          // Keep empty result
        }
      }
      return items.map((item) => finalizeSearchCard(item, manifest.id, baseUrl));
    };
  }

  if (ops.recent) {
    source.getRecentEpisodes = async () => {
      const vars = buildVars(manifest);
      let html = '';
      if (ops.recent.jsonUrl) {
        try {
          const json = await fetchJsonWithTimeout(
            interpolate(ops.recent.jsonUrl, vars),
            { headers: { Accept: 'application/json', ...(ops.recent.headers || {}) } },
            timeoutMs
          );
          html = String(getByPath(json, ops.recent.jsonHtmlPath || 'html') || '');
        } catch {
          html = await fetchHtml(interpolate(ops.recent.url || homeUrl, vars), { timeoutMs });
        }
      } else {
        html = await fetchHtml(interpolate(ops.recent.url || homeUrl, vars), { timeoutMs, headers: ops.recent.headers });
      }
      const items = runHtmlListExtract(html, ops.recent.list, { baseUrl, vars });
      return items.map((item) => ({
        sourceId: manifest.id,
        animeId: item.animeId || '',
        episodeId: item.episodeId || '',
        episodeNumber: Number(item.episodeNumber) || 0,
        title: item.title || item.animeId || 'Sin título',
        cover: normalizeUrlMaybe(item.cover || item.animeCover || '', baseUrl),
        animeCover: normalizeUrlMaybe(item.animeCover || item.cover || '', baseUrl),
        langTag: item.langTag || detectLangTag(item.title || ''),
        url: normalizeUrlMaybe(item.url || '', baseUrl),
        animeUrl: normalizeUrlMaybe(item.animeUrl || '', baseUrl)
      }));
    };
  }

  if (media === 'manga' && ops.detail) {
    source.getMangaDetail = async (id, opts = {}) => executeMangaDetail(manifest, ops.detail, id, opts, timeoutMs);
    source.checkLatest = async (id, opts = {}) => {
      const spec = ops.checkLatest || ops.detail;
      const d = await executeMangaDetail(manifest, spec, id, opts, timeoutMs, true);
      const out = {
        sourceId: manifest.id,
        id: d.id,
        chaptersCount: d.chaptersCount,
        latestChapter: d.latestChapter
      };
      if (d.title) out.title = d.title;
      if (Array.isArray(d.altTitles) && d.altTitles.length > 0) out.altTitles = d.altTitles;
      if (d.cover) out.cover = d.cover;
      return out;
    };
  }

  if (media === 'anime' && ops.detail) {
    source.getAnimeDetail = async (id, opts = {}) => executeAnimeDetail(manifest, ops.detail, id, opts, timeoutMs, false);
    source.checkLatest = async (id, opts = {}) => {
      const spec = ops.checkLatest || ops.detail;
      const d = await executeAnimeDetail(manifest, spec, id, opts, timeoutMs, true);
      return {
        sourceId: manifest.id,
        id: d.id,
        title: d.title,
        altTitles: d.altTitles,
        cover: d.cover,
        chaptersCount: d.chaptersCount,
        latestChapter: d.latestChapter
      };
    };
  }

  if (media === 'manga' && ops.pages) {
    source.getChapterPages = async (chapterId, opts = {}) => {
      const cleanId = String(chapterId || '').trim();
      const dataSaver = Boolean(opts.dataSaver);
      const vars = buildVars(manifest, {
        chapterId: cleanId,
        chapterIdEncoded: encodeURIComponent(cleanId),
        chapterId01Encoded: encodeURIComponent(cleanId.endsWith('_01') ? cleanId : `${cleanId}_01`),
        qualityPath: dataSaver ? 'data-saver' : 'data'
      });

      const urls = Array.isArray(ops.pages.fallbackUrls) && ops.pages.fallbackUrls.length > 0
        ? ops.pages.fallbackUrls.map((u) => interpolate(u, vars))
        : [interpolate(ops.pages.url || '', vars)];

      let lastStatus = '';
      for (const url of urls) {
        try {
          const text = await fetchTextWithTimeout(url, { headers: ops.pages.headers }, timeoutMs);
          if (!text.trim().startsWith('{')) continue;
          const json = JSON.parse(text);
          if (ops.pages.mode === 'atHome') {
            const pBase = getByPath(json, ops.pages.baseUrlPath || 'baseUrl');
            const hash = getByPath(json, ops.pages.hashPath || 'chapter.hash');
            const files = getByPath(json, dataSaver ? (ops.pages.dataSaverPath || 'chapter.dataSaver') : (ops.pages.dataPath || 'chapter.data'));
            if (pBase && hash && Array.isArray(files) && files.length > 0) {
              return files.map((file) => `${pBase}/${dataSaver ? 'data-saver' : 'data'}/${hash}/${file}`);
            }
          } else {
            const paths = Array.isArray(ops.pages.imagesPaths) ? ops.pages.imagesPaths : [ops.pages.imagesPath || 'img'];
            for (const p of paths) {
              const imgs = getByPath(json, p);
              if (Array.isArray(imgs) && imgs.length > 0) return imgs;
            }
          }
        } catch (err) {
          lastStatus = err?.status ? `HTTP ${err.status}` : (err?.message || 'error');
        }
      }
      throw new Error(`No se encontraron páginas en ${manifest.name} (${lastStatus || 'sin respuesta'}).`);
    };
  }

  if (media === 'anime' && ops.servers) {
    source.getEpisodeServers = async (animeId, episodeId) => executeEpisodeServers(manifest, ops.servers, animeId, episodeId, timeoutMs);
  }

  return source;
}

function mapObjectFromSpec(raw, fieldsSpec = {}, sourceId, ctx) {
  const itemCtx = {
    ...ctx,
    vars: { ...(ctx.vars || {}), ...flattenScalarFields(raw) }
  };
  const out = { sourceId };
  for (const [key, spec] of Object.entries(fieldsSpec)) {
    if (!isSafeKey(key)) continue;
    out[key] = resolveJsonExpr(raw, spec, itemCtx);
  }
  if (out.cover) out.cover = normalizeUrlMaybe(out.cover, ctx.baseUrl);
  if (out.url) out.url = normalizeUrlMaybe(out.url, ctx.baseUrl);
  return out;
}

function finalizeSearchCard(item, sourceId, baseUrl) {
  const title = String(item.title || item.id || 'Sin título').trim();
  const altTitles = Array.isArray(item.altTitles) && item.altTitles.length > 0 ? item.altTitles : [title];
  return {
    sourceId,
    id: String(item.id || '').trim(),
    title,
    altTitles,
    cover: normalizeUrlMaybe(item.cover || '', baseUrl),
    status: String(item.status || '').trim(),
    langTag: item.langTag || detectLangTag(title),
    url: normalizeUrlMaybe(item.url || '', baseUrl)
  };
}

function parseOrgPathMeta(rawId) {
  const clean = String(rawId || '').replace(/^https?:\/\/[^/]+/, '');
  const parts = clean.split('/').filter(Boolean);
  const mangaIdx = parts.indexOf('manga');
  if (mangaIdx >= 1 && parts[mangaIdx + 1]) {
    return {
      isJoint: false,
      orgSlug: parts[mangaIdx - 1],
      mangaSlug: parts[mangaIdx + 1],
      path: `/${parts[mangaIdx - 1]}/manga/${parts[mangaIdx + 1]}`
    };
  }
  const jointIdx = parts.indexOf('joint');
  if (jointIdx >= 0 && parts[jointIdx + 1]) {
    return {
      isJoint: true,
      orgSlug: '',
      mangaSlug: parts[jointIdx + 1],
      path: `/joint/${parts[jointIdx + 1]}`
    };
  }
  return { isJoint: false, orgSlug: '', mangaSlug: clean, path: clean };
}

async function executeMangaDetail(manifest, spec, rawId, opts, timeoutMs, isCheckOnly = false) {
  const baseUrl = String(manifest.baseUrl || manifest.homeUrl || '').replace(/\/+$/, '');
  const pathMeta = spec.parseOrgPath ? parseOrgPathMeta(rawId) : null;
  const cleanId = pathMeta ? pathMeta.path : normalizeIdWithSpec(rawId, spec.normalizeId, baseUrl);
  const vars = buildVars(manifest, {
    id: cleanId,
    mangaPath: cleanId,
    idEncoded: encodeURIComponent(cleanId),
    orgSlug: pathMeta?.orgSlug || '',
    mangaSlug: pathMeta?.mangaSlug || cleanId,
    mangaSlugEncoded: encodeURIComponent(pathMeta?.mangaSlug || cleanId),
    slugHint: String(pathMeta?.mangaSlug || '').replace(/[-_]+/g, ' ').trim()
  });

  const headers = {};
  if (spec.headers) {
    for (const [k, v] of Object.entries(spec.headers)) {
      const val = interpolate(String(v), vars);
      if (val) headers[k] = val;
    }
  }

  const detailUrl = pathMeta?.isJoint && spec.jointUrl
    ? interpolate(spec.jointUrl, vars)
    : parseUrlParams(spec, vars, opts);

  let detailJson = null;
  let feedJson = null;

  if (spec.feed && (!isCheckOnly || !opts.hasMeta)) {
    const feedUrl = parseUrlParams(spec.feed, vars, opts);
    const [dRes, fRes] = await Promise.all([
      isCheckOnly && opts.hasMeta ? Promise.resolve(null) : fetchJsonWithTimeout(detailUrl, { headers }, timeoutMs),
      fetchJsonWithTimeout(feedUrl, { headers }, timeoutMs).catch(() => null)
    ]);
    detailJson = dRes;
    feedJson = fRes;
  } else if (spec.feed && isCheckOnly && opts.hasMeta) {
    const feedUrl = parseUrlParams(spec.feed, vars, opts);
    feedJson = await fetchJsonWithTimeout(feedUrl, { headers }, timeoutMs);
  } else {
    detailJson = await fetchJsonWithTimeout(detailUrl, { headers }, timeoutMs);
  }

  const ctx = { baseUrl, vars, preferredLangs: opts.langs };
  const root = spec.rootPath && detailJson ? getByPath(detailJson, spec.rootPath) : detailJson;
  if (detailJson && !root) {
    throw new Error(`No se encontraron datos en ${manifest.name}.`);
  }

  const meta = root ? mapObjectFromSpec(root, spec.fields || {}, manifest.id, ctx) : { sourceId: manifest.id, id: cleanId };
  const resolvedId = String(meta.id || cleanId);
  const itemVars = {
    ...vars,
    id: resolvedId,
    parentId: resolvedId,
    idEncoded: encodeURIComponent(resolvedId),
    orgSlug: pathMeta?.orgSlug || ''
  };
  const itemCtx = { baseUrl, vars: itemVars, preferredLangs: opts.langs };

  let rawChapters = [];
  if (spec.feed && feedJson) {
    rawChapters = getByPath(feedJson, spec.feed.itemsPath || 'data') || [];
  } else if (spec.chapters) {
    const chRoot = spec.chapters.fromResponse ? detailJson : root;
    const sources = Array.isArray(spec.chapters.paths) ? spec.chapters.paths : [spec.chapters.path || 'chapters'];
    for (const p of sources) {
      const candidate = chRoot ? getByPath(chRoot, p) : null;
      if (Array.isArray(candidate) && candidate.length > 0) {
        rawChapters = candidate;
        break;
      }
    }
  }

  const chapterSpec = spec.feed?.chapterFields || spec.chapters?.fields || {};
  const chapterFilter = spec.feed?.filter || spec.chapters?.filter;
  const chapters = (Array.isArray(rawChapters) ? rawChapters : [])
    .filter((ch) => passesFilter(ch, chapterFilter))
    .map((ch) => {
      const mapped = mapObjectFromSpec(ch, chapterSpec, manifest.id, itemCtx);
      const num = mapped.number ?? '?';
      const titleSuffix = mapped.titleSuffix ? String(mapped.titleSuffix) : '';
      return {
        ...mapped,
        sourceId: manifest.id,
        mangaId: resolvedId,
        id: String(mapped.id || num),
        number: num,
        title: titleSuffix ? `Cap. ${num}${titleSuffix}` : (mapped.title || `Cap. ${num}`),
        lang: String(mapped.lang || 'ES').toUpperCase(),
        group: String(mapped.group || ''),
        date: String(mapped.date || ''),
        url: normalizeUrlMaybe(mapped.url || '', baseUrl),
        openInTab: Boolean(mapped.openInTab || manifest.openChaptersInTab)
      };
    });

    if (spec.chapters?.sort === 'numDesc' || (!spec.chapters?.sort && !spec.feed)) {
    chapters.sort((a, b) => Number(b.number) - Number(a.number));
  }

  const reportedCount = Number(meta.reportedCount) || 0;
  const stats = computeChapterStats(chapters, {
    dropOutlierGap: Number(spec.dropOutlierGap) || 0,
    reportedCount
  });

  if (isCheckOnly && !root && stats.topNumeric === undefined) {
    throw new Error(`${manifest.name} no devolvió capítulos.`);
  }

  const resolvedTitle = meta.title ? String(meta.title).trim() : '';
  const resolvedAltTitles = Array.isArray(meta.altTitles) && meta.altTitles.length > 0
    ? meta.altTitles
    : (resolvedTitle ? [resolvedTitle] : []);

  if (isCheckOnly && !root) {
    return {
      sourceId: manifest.id,
      id: resolvedId,
      chaptersCount: stats.chaptersCount || reportedCount,
      latestChapter: stats.latestChapter || reportedCount,
      chapters
    };
  }

  return {
    sourceId: manifest.id,
    id: resolvedId,
    title: isCheckOnly ? resolvedTitle : (resolvedTitle || 'Sin título'),
    altTitles: isCheckOnly ? resolvedAltTitles : (resolvedAltTitles.length > 0 ? resolvedAltTitles : ['Sin título']),
    description: String(meta.description || 'Sin sinopsis disponible.'),
    cover: normalizeUrlMaybe(meta.cover || '', baseUrl),
    status: String(meta.status || ''),
    tags: Array.isArray(meta.tags) ? meta.tags.filter(Boolean) : [],
    url: normalizeUrlMaybe(meta.url || detailUrl, baseUrl),
    chaptersCount: stats.chaptersCount || reportedCount,
    latestChapter: stats.latestChapter || reportedCount,
    chapters
  };
}

async function fetchHtmlDetailWithPrefixFallback(urlTemplate, slug, spec, headers, timeoutMs) {
  const cleanUrl = interpolate(urlTemplate, { id: slug, idEncoded: encodeURIComponent(slug) });
  try {
    const html = await fetchHtml(cleanUrl, { timeoutMs, headers });
    return { html, resolvedId: slug, detailUrl: cleanUrl };
  } catch (err) {
    if (err?.status === 404 && Array.isArray(spec.fallbackPrefixes) && spec.defaultPrefix && slug.startsWith(`${spec.defaultPrefix}/`)) {
      const bare = slug.slice(spec.defaultPrefix.length + 1);
      for (const prefix of spec.fallbackPrefixes) {
        const candidate = `${prefix}/${bare}`;
        const candUrl = interpolate(urlTemplate, { id: candidate, idEncoded: encodeURIComponent(candidate) });
        try {
          const html = await fetchHtml(candUrl, { timeoutMs, headers });
          return { html, resolvedId: candidate, detailUrl: candUrl };
        } catch {
          // Try next prefix
        }
      }
    }
    throw err;
  }
}

async function executeAnimeDetail(manifest, spec, rawId, _opts, timeoutMs, isCheckOnly) {
  const baseUrl = String(manifest.baseUrl || manifest.homeUrl || '').replace(/\/+$/, '');
  const slug = normalizeIdWithSpec(rawId, spec.normalizeId, baseUrl);
  if (!slug) throw new Error(`Identificador de anime inválido en ${manifest.name}.`);

  const headers = spec.headers || {};
  const { html, resolvedId, detailUrl } = await fetchHtmlDetailWithPrefixFallback(
    spec.url,
    slug,
    spec,
    headers,
    timeoutMs
  );

  const vars = buildVars(manifest, {
    id: resolvedId,
    idEncoded: encodeURIComponent(resolvedId),
    idRegex: escapeRegexLiteral(resolvedId)
  });
  const ctx = { baseUrl, vars };

  const meta = {};
  for (const [key, fSpec] of Object.entries(spec.fields || {})) {
    if (!isSafeKey(key)) continue;
    meta[key] = extractHtmlField(html, fSpec, ctx);
  }

  let chapters = [];
  if (spec.episodes?.mode === 'synthesizeFromMax') {
    const maxEp = Number(extractHtmlField(html, spec.episodes.maxEpisode, ctx)) || 0;
    const isFinished = spec.episodes.finishedPattern
      ? compileRegex(spec.episodes.finishedPattern, 'i')?.test(html)
      : false;
    const notFinished = spec.episodes.ongoingPattern
      ? compileRegex(spec.episodes.ongoingPattern, 'i')?.test(html)
      : false;
    let finalMax = maxEp;
    if (finalMax <= 0 && isFinished && !notFinished && spec.episodes.finishedMaxEpisode) {
      finalMax = Number(extractHtmlField(html, spec.episodes.finishedMaxEpisode, ctx)) || 0;
    }
    if (finalMax <= 0 && isFinished && !notFinished && spec.episodes.moviePattern) {
      if (compileRegex(spec.episodes.moviePattern, 'i')?.test(html)) finalMax = 1;
    }
    const langTag = detectLangTag(meta.title || '');
    for (let n = Math.floor(finalMax); n >= 1; n--) {
      chapters.push({
        id: String(n),
        sourceId: manifest.id,
        mangaId: resolvedId,
        number: n,
        title: `Episodio ${n}`,
        lang: langTag,
        url: interpolate(spec.episodes.urlTemplate || `${baseUrl}/{idEncoded}/${n}/`, { ...vars, num: n })
      });
    }
    const title = String(meta.title || resolvedId).trim();
    return {
      sourceId: manifest.id,
      id: resolvedId,
      title,
      altTitles: [title],
      description: String(meta.description || 'Sin sinopsis disponible.'),
      cover: normalizeUrlMaybe(meta.cover || '', baseUrl),
      status: String(meta.status || ''),
      langTag,
      tags: Array.isArray(meta.tags) ? meta.tags : [],
      url: detailUrl,
      chaptersCount: isCheckOnly ? finalMax : chapters.length,
      latestChapter: finalMax > 0 ? finalMax : chapters.length,
      chapters
    };
  }

  let allEpisodes = runHtmlListExtract(html, spec.episodes?.list, ctx);

  if (spec.episodes?.pagination && allEpisodes.length >= 0) {
    const pag = spec.episodes.pagination;
    const selRe = compileRegex(pag.selectPattern, 'i');
    const selMatch = selRe ? html.match(selRe) : null;
    if (selMatch) {
      const optRe = compileRegex(pag.optionPattern || '<option[^>]+value\\s*=\\s*["\'](\\d+)["\']', 'gi');
      const pages = [];
      if (optRe) {
        let om;
        while ((om = optRe.exec(selMatch[1])) !== null) {
          const p = Number(om[1]);
          const minPage = Number(pag.minPage) || 2;
          if (Number.isFinite(p) && p >= minPage && !pages.includes(p)) pages.push(p);
        }
      }
      if (pages.length > 0) {
        const targetPages = isCheckOnly ? [Math.max(...pages)] : pages;
        const extra = await mapWithConcurrency(targetPages, 4, async (page) => {
          try {
            const pUrl = interpolate(pag.urlTemplate, { ...vars, detailUrl, page });
            const pHtml = await fetchHtml(pUrl, { timeoutMs, headers: pag.headers || {} });
            return runHtmlListExtract(pHtml, spec.episodes.list, ctx);
          } catch {
            return [];
          }
        });
        if (isCheckOnly) {
          const lastEps = extra[0] || [];
          if (lastEps.length > 0) allEpisodes = lastEps;
        } else {
          for (const batch of extra) allEpisodes.push(...batch);
        }
      }
    }
  }

  const dedup = new Map();
  for (const ep of allEpisodes) {
    const id = String(ep.id || '').trim();
    if (!id || dedup.has(id)) continue;
    const num = Number(ep.number) || 0;
    dedup.set(id, {
      id,
      sourceId: manifest.id,
      mangaId: resolvedId,
      number: num,
      title: ep.title || (num > 0 ? `Episodio ${num}` : id),
      lang: ep.lang || detectLangTag(ep.title || ''),
      cover: normalizeUrlMaybe(ep.cover || '', baseUrl),
      url: normalizeUrlMaybe(ep.url || '', baseUrl)
    });
  }
  chapters = Array.from(dedup.values()).sort((a, b) => b.number - a.number);
  const maxNum = chapters.reduce((acc, ep) => (ep.number > acc ? ep.number : acc), 0);
  const title = String(meta.title || resolvedId).trim();
  const altTitles = Array.from(new Set([title, meta.jpTitle].filter((v) => typeof v === 'string' && v.trim()).map((v) => v.trim())));

  return {
    sourceId: manifest.id,
    id: resolvedId,
    title,
    altTitles,
    description: String(meta.description || 'Sin sinopsis disponible.'),
    cover: normalizeUrlMaybe(meta.cover || '', baseUrl),
    status: String(meta.status || ''),
    langTag: detectLangTag(title),
    tags: Array.isArray(meta.tags) ? meta.tags : [],
    url: detailUrl,
    chaptersCount: isCheckOnly ? (maxNum > 0 ? maxNum : chapters.length) : chapters.length,
    latestChapter: maxNum > 0 ? maxNum : chapters.length,
    chapters
  };
}

async function executeEpisodeServers(manifest, spec, animeId, episodeId, timeoutMs) {
  const baseUrl = String(manifest.baseUrl || manifest.homeUrl || '').replace(/\/+$/, '');
  const slug = normalizeIdWithSpec(animeId, spec.normalizeAnimeId, baseUrl);
  const epClean = normalizeIdWithSpec(episodeId, spec.normalizeEpisodeId, baseUrl);
  const vars = buildVars(manifest, {
    animeId: slug,
    animeIdEncoded: encodeURIComponent(slug),
    episodeId: epClean,
    episodeIdEncoded: encodeURIComponent(epClean)
  });

  const episodeUrl = interpolate(spec.url, vars);
  const html = await fetchHtml(episodeUrl, { timeoutMs, headers: spec.headers || {} });
  const seriesAnimeId = spec.seriesAnimeIdPattern
    ? extractHtmlField(html, { pattern: spec.seriesAnimeIdPattern, transforms: ['decodeEntities'] }, { baseUrl, vars })
    : '';

  const servers = [];
  const seenUrls = new Set();

  // Optional label map (e.g. JKAnime .bg-servers data-id labels)
  const labelMap = new Map();
  if (spec.labelMapPattern) {
    const lr = compileRegex(spec.labelMapPattern, 'gi');
    let lm;
    while (lr && (lm = lr.exec(html)) !== null) {
      const txt = stripTags(lm[2]);
      if (txt) labelMap.set(lm[1], txt);
    }
  }

  for (const ext of Array.isArray(spec.extractors) ? spec.extractors : []) {
    if (ext.type === 'htmlList') {
      const items = runHtmlListExtract(html, ext.list, { baseUrl, vars });
      for (const item of items) {
        const url = normalizeUrlMaybe(item.url || '', baseUrl);
        if (!/^https?:\/\//i.test(url) || seenUrls.has(url)) continue;
        seenUrls.add(url);
        const name = item.name || 'Servidor';
        const kind = String(item.kind || 'iframe').toLowerCase() === 'video' ? 'video' : 'iframe';
        const cleanByProvider = Array.isArray(ext.cleanProviders) && ext.cleanProviders.includes(String(item.provider || '').toLowerCase());
        servers.push({
          name,
          url,
          kind,
          lang: item.lang || 'SUB',
          priority: Number(item.priority) || 100,
          cleanServer: Boolean(ext.alwaysClean || cleanByProvider || isCleanEmbedServer(url, name, kind))
        });
      }
    } else if (ext.type === 'inlineIframeArray') {
      const re = compileRegex(ext.pattern, 'gi');
      let vm;
      while (re && (vm = re.exec(html)) !== null) {
        const idx = vm[1];
        const srcUrl = normalizeUrlMaybe(decodeHtmlEntities(vm[2]).trim(), baseUrl);
        if (!/^https?:\/\//i.test(srcUrl) || seenUrls.has(srcUrl)) continue;
        seenUrls.add(srcUrl);
        const name = labelMap.get(idx) || `${ext.defaultPrefix || 'Player'} ${Number(idx) + 1}`;
        servers.push({
          name,
          url: srcUrl,
          kind: 'iframe',
          lang: detectLangTag(name),
          cleanServer: Boolean(ext.alwaysClean ?? true)
        });
      }
    } else if (ext.type === 'inlineJsonArray') {
      const re = compileRegex(ext.pattern, 'i');
      const match = re ? html.match(re) : null;
      if (match) {
        try {
          const parsed = JSON.parse(match[1]);
          const excludeName = new Set((ext.excludeNames || []).map((n) => n.toLowerCase()));
          const excludeUrlRe = ext.excludeUrlPattern ? compileRegex(ext.excludeUrlPattern, 'i') : null;
          for (const item of Array.isArray(parsed) ? parsed : []) {
            const name = String(getByPath(item, ext.namePath || 'server') || 'Servidor').trim();
            let url = String(getByPath(item, ext.urlPath || 'remote') || '').trim();
            if (ext.urlDecodeBase64) url = decodeBase64Utf8(url).trim();
            if (!/^https?:\/\//i.test(url)) continue;
            if (excludeName.has(name.toLowerCase())) continue;
            if (excludeUrlRe && excludeUrlRe.test(url)) continue;
            if (seenUrls.has(url)) continue;
            seenUrls.add(url);
            const rawLang = String(getByPath(item, ext.langPath || 'lang') ?? '1');
            const lang = applyTransforms(rawLang, [{ op: 'langFromCode' }], { baseUrl });
            servers.push({
              name,
              url,
              kind: 'iframe',
              lang,
              cleanServer: isCleanEmbedServer(url, name, 'iframe')
            });
          }
        } catch {
          // Ignore malformed inline JSON
        }
      }
    } else if (ext.type === 'containerFetch') {
      const re = compileRegex(ext.containerUrlPattern, 'gi');
      const containers = [];
      const seenContainers = new Set();
      let mm;
      while (re && (mm = re.exec(html)) !== null) {
        const cleanUrl = decodeHtmlEntities(mm[0]).replace(/#.*$/, '');
        if (!seenContainers.has(cleanUrl)) {
          seenContainers.add(cleanUrl);
          containers.push(cleanUrl);
        }
      }
      for (const cUrl of containers) {
        let openUrl = cUrl;
        if (ext.appendParam) {
          try {
            const u = new URL(cUrl);
            u.searchParams.set(ext.appendParam.key, ext.appendParam.value);
            openUrl = u.href;
          } catch {
            openUrl = `${cUrl}&${ext.appendParam.key}=${ext.appendParam.value}`;
          }
        }
        try {
          const cHtml = await fetchHtml(openUrl, {
            timeoutMs,
            headers: { Referer: `${baseUrl}/` }
          });
          const langVal = ext.containerLangPattern
            ? extractHtmlField(cHtml, { pattern: ext.containerLangPattern }, { baseUrl, vars })
            : 'SUB';
          const containerLang = langVal
            ? (detectLangTag(langVal) === 'LAT' ? 'LAT' : String(langVal).toUpperCase())
            : 'SUB';

          const items = runHtmlListExtract(cHtml, ext.tabList, { baseUrl, vars });
          for (const item of items) {
            const url = normalizeUrlMaybe(item.url || '', baseUrl);
            if (!/^https?:\/\//i.test(url) || seenUrls.has(url)) continue;
            seenUrls.add(url);
            const kind = String(item.kind || 'iframe').toLowerCase() === 'video' ? 'video' : 'iframe';
            const name = item.name || 'Servidor';
            servers.push({
              name,
              url,
              kind,
              lang: containerLang,
              cleanServer: isCleanEmbedServer(url, name, kind)
            });
          }
          if (ext.includeFallbackContainer && !seenUrls.has(cUrl)) {
            seenUrls.add(cUrl);
            servers.push({
              name: ext.fallbackName || 'Contenedor',
              url: cUrl,
              kind: 'iframe',
              lang: containerLang,
              cleanServer: true,
              isFallbackContainer: true
            });
          }
        } catch {
          if (!seenUrls.has(cUrl)) {
            seenUrls.add(cUrl);
            servers.push({
              name: ext.errorFallbackName || 'Contenedor',
              url: cUrl,
              kind: 'iframe',
              lang: 'SUB',
              cleanServer: true
            });
          }
        }
      }
    }
  }

  servers.sort((a, b) => {
    if (Boolean(a.isFallbackContainer) !== Boolean(b.isFallbackContainer)) {
      return a.isFallbackContainer ? 1 : -1;
    }
    if ((a.kind === 'video') !== (b.kind === 'video')) {
      return a.kind === 'video' ? -1 : 1;
    }
    if ((b.cleanServer ? 1 : 0) !== (a.cleanServer ? 1 : 0)) {
      return (b.cleanServer ? 1 : 0) - (a.cleanServer ? 1 : 0);
    }
    const langOrd = (a.lang === 'SUB' ? 0 : 1) - (b.lang === 'SUB' ? 0 : 1);
    if (langOrd !== 0) return langOrd;
    return (a.priority || 100) - (b.priority || 100);
  });

  return {
    episodeUrl,
    ...(seriesAnimeId ? { seriesAnimeId } : {}),
    servers
  };
}
