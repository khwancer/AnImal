// Utilidades compartidas para adaptadores de anime (100% compatibles con Service Worker sin DOM)

export function decodeHtmlEntities(str) {
  if (!str) return '';
  return String(str)
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = Number(dec);
      return Number.isFinite(code) ? String.fromCodePoint(code) : _;
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : _;
    })
    .replaceAll('&quot;', '"')
    .replaceAll('&#039;', "'")
    .replaceAll('&#39;', "'")
    .replaceAll('&apos;', "'")
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&nbsp;', ' ')
    .replaceAll('&hellip;', '...')
    .replaceAll('&amp;', '&');
}

export function stripTags(html) {
  if (!html) return '';
  return decodeHtmlEntities(String(html).replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

export function extractAttr(tagStr, attrName) {
  if (!tagStr) return '';
  const re = new RegExp(`\\b${attrName}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i');
  const m = tagStr.match(re);
  return m ? decodeHtmlEntities(m[1] ?? m[2] ?? '').trim() : '';
}

export function extractMeta(html, propOrName) {
  if (!html) return '';
  const re = new RegExp(
    `<meta\\b[^>]*?(?:property|name)\\s*=\\s*["']${propOrName}["'][^>]*?content\\s*=\\s*(?:"([\\s\\S]*?)"|'([\\s\\S]*?)')[^>]*>|<meta\\b[^>]*?content\\s*=\\s*(?:"([\\s\\S]*?)"|'([\\s\\S]*?)')[^>]*?(?:property|name)\\s*=\\s*["']${propOrName}["'][^>]*>`,
    'i'
  );
  const m = html.match(re);
  if (!m) return '';
  return decodeHtmlEntities(m[1] ?? m[2] ?? m[3] ?? m[4] ?? '').trim();
}

export function decodeBase64Utf8(b64) {
  try {
    const bin = atob(String(b64 || '').trim());
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    return new TextDecoder('utf-8').decode(bytes);
  } catch {
    try {
      return atob(String(b64 || '').trim());
    } catch {
      return '';
    }
  }
}

export function detectLangTag(text) {
  const s = String(text || '');
  if (/\b(latino|español latino|doblaje|castellano|dub)\b/i.test(s)) {
    return 'LAT';
  }
  return 'SUB';
}

export function isCleanEmbedServer(url, name = '', kind = 'iframe') {
  if (kind === 'video') return true;
  const u = String(url || '').toLowerCase();
  const n = String(name || '').toLowerCase();
  if (
    u.includes('player.zilla-networks.com') ||
    u.includes('jkanime.net/jkplayer') ||
    u.includes('mega.nz') ||
    u.includes('ok.ru') ||
    u.includes('archive.org') ||
    u.includes('mytsumi.com')
  ) {
    return true;
  }
  if (n.includes('hls') || n.includes('mega') || n.includes('omega') || n.includes('jkplayer')) {
    return true;
  }
  return false;
}

export async function fetchHtml(url, { timeoutMs = 10000, headers = {} } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'Accept-Language': 'es-ES,es;q=0.9',
        ...headers
      }
    });
    const text = await res.text();

    if (res.status === 403 || res.status === 503) {
      const titleMatch = text.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
      const title = titleMatch ? titleMatch[1] : '';
      if (
        /Just a moment|Attention Required|cf-browser-verification|Cloudflare/i.test(title) ||
        /cf-browser-verification|cf_chl_opt/i.test(text)
      ) {
        const err = new Error('Esta web solicitó verificación de Cloudflare.');
        err.code = 'CLOUDFLARE_CHALLENGE';
        err.status = res.status;
        err.url = url;
        throw err;
      }
    }

    if (!res.ok) {
      const err = new Error(`HTTP ${res.status} al consultar ${url}`);
      err.status = res.status;
      err.url = url;
      throw err;
    }

    return text;
  } finally {
    clearTimeout(timer);
  }
}

export async function mapWithConcurrency(items, limit, workerFn) {
  const results = new Array(items.length);
  let cursor = 0;
  const count = Math.min(limit, items.length);
  async function runner() {
    while (true) {
      const idx = cursor++;
      if (idx >= items.length) return;
      results[idx] = await workerFn(items[idx], idx);
    }
  }
  if (count > 0) {
    await Promise.all(Array.from({ length: count }, () => runner()));
  }
  return results;
}
