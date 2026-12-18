// Unified IndexedDB cover cache (animal_covers_db) for both manga and anime covers.

const DB_NAME = 'animal_covers_db';
const STORE_NAME = 'frames';
const MAX_CONCURRENT_FETCHES = 5;
const FETCH_TIMEOUT_MS = 10000;
const MAX_ANIM_CACHE_BYTES = 3 * 1024 * 1024;

const memCache = new Map();
const inflight = new Map();
let dbPromise = null;
let currentCoverMode = 'static';
let hoverListenersAttached = false;

let activeFetches = 0;
const fetchWaitQueue = [];

function runWithFetchLimit(fn) {
  return new Promise((resolve, reject) => {
    const start = () => {
      activeFetches++;
      Promise.resolve()
        .then(fn)
        .then(resolve, reject)
        .finally(() => {
          activeFetches--;
          const next = fetchWaitQueue.shift();
          if (next) next();
        });
    };
    if (activeFetches < MAX_CONCURRENT_FETCHES) {
      start();
    } else {
      fetchWaitQueue.push(start);
    }
  });
}

async function fetchCoverBlobOnce(url) {
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS) : null;
  try {
    const res = await fetch(url, {
      cache: 'force-cache',
      signal: ctrl?.signal
    });
    if (!res.ok) return null;
    const blob = await res.blob();
    if (!blob || blob.size === 0) return null;
    if (blob.type && !blob.type.startsWith('image/') && blob.type !== 'application/octet-stream') {
      return null;
    }
    return blob;
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function fetchCoverBlob(url) {
  return runWithFetchLimit(async () => {
    const first = await fetchCoverBlobOnce(url);
    if (first) return first;
    await new Promise((r) => setTimeout(r, 350));
    return fetchCoverBlobOnce(url);
  });
}

function openDb() {
  if (dbPromise) return dbPromise;
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'url' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

async function idbGet(url) {
  const db = await openDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(url);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbGetMany(urls) {
  const db = await openDb();
  if (!db || !urls.length) return [];
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const results = new Array(urls.length).fill(null);
      let remaining = urls.length;

      urls.forEach((url, idx) => {
        try {
          const req = store.get(url);
          req.onsuccess = () => {
            results[idx] = req.result || null;
            if (--remaining === 0) resolve(results);
          };
          req.onerror = () => {
            if (--remaining === 0) resolve(results);
          };
        } catch {
          if (--remaining === 0) resolve(results);
        }
      });
    } catch {
      resolve([]);
    }
  });
}

async function idbPut(record) {
  const db = await openDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

function isAnimatedBuffer(buf) {
  const bytes = new Uint8Array(buf);
  if (bytes.length < 12) return false;

  if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38) {
    return true;
  }

  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    if (
      bytes.length > 20 &&
      bytes[12] === 0x56 &&
      bytes[13] === 0x50 &&
      bytes[14] === 0x38 &&
      bytes[15] === 0x58
    ) {
      return (bytes[20] & 0x02) !== 0;
    }
    return false;
  }

  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    let offset = 8;
    while (offset + 8 <= bytes.length) {
      const len =
        ((bytes[offset] << 24) |
          (bytes[offset + 1] << 16) |
          (bytes[offset + 2] << 8) |
          bytes[offset + 3]) >>>
        0;
      const t0 = bytes[offset + 4];
      const t1 = bytes[offset + 5];
      const t2 = bytes[offset + 6];
      const t3 = bytes[offset + 7];
      if (t0 === 0x61 && t1 === 0x63 && t2 === 0x54 && t3 === 0x4c) return true;
      if (t0 === 0x49 && t1 === 0x44 && t2 === 0x41 && t3 === 0x54) return false;
      offset += 12 + len;
    }
  }

  return false;
}

async function rasterizeBlob(blob, maxW, maxH, blurPx = 0) {
  if (typeof createImageBitmap !== 'function' || typeof document === 'undefined') return null;
  let bitmap;
  try {
    bitmap = await createImageBitmap(blob);
  } catch {
    return null;
  }

  try {
    const scale = Math.min(maxW / Math.max(1, bitmap.width), maxH / Math.max(1, bitmap.height), 1);
    const w = Math.max(1, Math.round(bitmap.width * scale));
    const h = Math.max(1, Math.round(bitmap.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    if (blurPx > 0) {
      ctx.filter = `blur(${blurPx}px) saturate(1.25)`;
      ctx.drawImage(bitmap, -blurPx, -blurPx, w + blurPx * 2, h + blurPx * 2);
    } else {
      ctx.drawImage(bitmap, 0, 0, w, h);
    }

    return await new Promise((resolve) => canvas.toBlob((b) => resolve(b), 'image/webp', 0.86));
  } finally {
    bitmap.close();
  }
}

function hydrateMemEntryFromRecord(url, record) {
  if (!record || (!record.staticBlob && !record.heroBlob)) return null;
  const prev = memCache.get(url) || {};
  const entry = {
    url,
    isAnimated: Boolean(record.isAnimated),
    staticUrl:
      prev.staticUrl || (record.staticBlob ? URL.createObjectURL(record.staticBlob) : null),
    animUrl: prev.animUrl || (record.animBlob ? URL.createObjectURL(record.animBlob) : null),
    heroUrl: prev.heroUrl || (record.heroBlob ? URL.createObjectURL(record.heroBlob) : null)
  };
  memCache.set(url, entry);
  return entry;
}

export function getCachedCoverUrlSync(url) {
  if (!url) return null;
  return memCache.get(url)?.staticUrl || null;
}

export function getCachedHeroUrlSync(url) {
  if (!url) return null;
  return memCache.get(url)?.heroUrl || null;
}

export async function getCachedCover(url) {
  if (!url) return null;
  const mem = memCache.get(url);
  if (mem?.staticUrl) return mem;
  const record = await idbGet(url);
  return record ? hydrateMemEntryFromRecord(url, record) : null;
}

export async function cacheCover(url, { needHero = false, persist = true } = {}) {
  if (!url) return null;

  const cached = memCache.get(url);
  if (cached && cached.staticUrl && (!needHero || cached.heroUrl)) {
    return cached;
  }

  const key = `${url}|${needHero ? 'h' : 's'}|${persist ? 'p' : 't'}`;
  if (inflight.has(key)) return inflight.get(key);

  const task = (async () => {
    try {
      let record = await idbGet(url);

      if (record && record.staticBlob) {
        if (needHero && !record.heroBlob) {
          const heroBlob = await rasterizeBlob(record.staticBlob, 72, 108, 6);
          if (heroBlob) {
            record = { ...record, heroBlob, updatedAt: Date.now() };
            await idbPut(record);
          }
        }
        return hydrateMemEntryFromRecord(url, record);
      }

      if (!persist && !needHero && currentCoverMode === 'always') {
        return null;
      }

      const fetchedBlob = await fetchCoverBlob(url);
      if (!fetchedBlob) return null;

      const headBuf = await fetchedBlob.slice(0, 4096).arrayBuffer();
      const isAnimated = isAnimatedBuffer(headBuf);

      if (!persist && !needHero) {
        if (!isAnimated) return null;
        const staticBlob = (await rasterizeBlob(fetchedBlob, 360, 540, 0)) || fetchedBlob;
        const prev = memCache.get(url) || {};
        const tempEntry = {
          url,
          isAnimated: true,
          staticUrl: prev.staticUrl || URL.createObjectURL(staticBlob),
          animUrl: prev.animUrl || null,
          heroUrl: prev.heroUrl || null
        };
        memCache.set(url, tempEntry);
        return tempEntry;
      }

      const staticBlob = (await rasterizeBlob(fetchedBlob, 360, 540, 0)) || fetchedBlob;
      const animBlob =
        isAnimated && fetchedBlob.size <= MAX_ANIM_CACHE_BYTES ? fetchedBlob : null;
      const heroBlob = needHero ? await rasterizeBlob(staticBlob, 72, 108, 6) : record?.heroBlob || null;

      record = {
        url,
        isAnimated,
        staticBlob,
        animBlob,
        heroBlob,
        updatedAt: Date.now()
      };
      await idbPut(record);

      return hydrateMemEntryFromRecord(url, record);
    } catch {
      return null;
    } finally {
      inflight.delete(key);
    }
  })();

  inflight.set(key, task);
  return task;
}

export async function resolveCoverUrl(url, { needHero = false, persist = true, preferAnimated = false } = {}) {
  if (!url) return '';
  const info = await cacheCover(url, { needHero, persist });
  if (!info) return url;
  if (needHero && info.heroUrl) return info.heroUrl;
  if (preferAnimated && info.isAnimated) return info.animUrl || url;
  return info.staticUrl || url;
}

export async function preloadCoverCache(urls = []) {
  const uniqueMissing = [];
  const seen = new Set();
  for (const url of urls) {
    if (!url || typeof url !== 'string' || seen.has(url)) continue;
    seen.add(url);
    const existing = memCache.get(url);
    if (!existing?.staticUrl) {
      uniqueMissing.push(url);
    }
  }
  if (uniqueMissing.length === 0) return;

  const records = await idbGetMany(uniqueMissing);
  for (let i = 0; i < uniqueMissing.length; i++) {
    const rec = records[i];
    if (rec?.staticBlob || rec?.heroBlob) {
      hydrateMemEntryFromRecord(uniqueMissing[i], rec);
    }
  }
}

function ensureHoverListeners() {
  if (hoverListenersAttached || typeof document === 'undefined') return;
  hoverListenersAttached = true;

  document.addEventListener('mouseover', (e) => {
    if (currentCoverMode !== 'hover') return;
    const card = e.target?.closest?.('.manga-card, .anime-card, .media-card');
    if (!card) return;
    const img = card.querySelector('img[data-is-animated="1"]');
    if (img && img.dataset.animSrc && img.src !== img.dataset.animSrc) {
      img.src = img.dataset.animSrc;
    }
  });

  document.addEventListener('mouseout', (e) => {
    if (currentCoverMode !== 'hover') return;
    const card = e.target?.closest?.('.manga-card, .anime-card, .media-card');
    if (!card) return;
    if (e.relatedTarget && card.contains(e.relatedTarget)) return;
    const img = card.querySelector('img[data-is-animated="1"]');
    if (img && img.dataset.staticSrc && img.src !== img.dataset.staticSrc) {
      img.src = img.dataset.staticSrc;
    }
  });
}

function applyImageInfo(img, url, info) {
  if (!img.isConnected) return;
  const animSrc = info.animUrl || url;
  const staticSrc = info.staticUrl;

  if (info.isAnimated && staticSrc) {
    img.dataset.animSrc = animSrc;
    img.dataset.staticSrc = staticSrc;
    img.dataset.isAnimated = '1';
  }

  const targetSrc =
    currentCoverMode === 'always' && info.isAnimated ? animSrc : staticSrc;

  if (targetSrc && img.src !== targetSrc) {
    if (targetSrc === url && staticSrc) {
      img.addEventListener(
        'error',
        () => {
          if (img.isConnected && img.src !== staticSrc) {
            img.src = staticSrc;
          }
        },
        { once: true }
      );
    }
    img.src = targetSrc;
  }

  img.removeAttribute('data-cover-loading');
  img.removeAttribute('data-cover-broken');
}

function bindDirectImgState(img) {
  if (!img || !img.isConnected) return;
  if (img.dataset.coverBound === '1') {
    if (img.complete) {
      img.removeAttribute('data-cover-loading');
      if (img.naturalWidth > 0) {
        img.removeAttribute('data-cover-broken');
      } else {
        img.dataset.coverBroken = '1';
      }
    }
    return;
  }
  img.dataset.coverBound = '1';

  const onLoad = () => {
    if (!img.isConnected) return;
    img.removeAttribute('data-cover-loading');
    img.removeAttribute('data-cover-broken');
  };
  const onError = () => {
    if (!img.isConnected) return;
    img.removeAttribute('data-cover-loading');
    img.dataset.coverBroken = '1';
  };

  if (img.complete) {
    if (img.naturalWidth > 0) {
      onLoad();
    } else {
      onError();
    }
    return;
  }

  img.addEventListener('load', onLoad, { once: true });
  img.addEventListener('error', onError, { once: true });
}

function applyDirectFallback(img, url) {
  if (!img.isConnected) return;
  if (!img.getAttribute('src')) {
    img.dataset.coverBound = '0';
    img.src = url;
  }
  bindDirectImgState(img);
}

export function hydrateSmartCovers(rootEl, mode = 'static') {
  currentCoverMode = mode || 'static';
  ensureHoverListeners();
  if (!rootEl) return;

  rootEl.querySelectorAll('.detail-hero-backdrop[data-smart-backdrop]').forEach((el) => {
    const url = el.dataset.smartBackdrop;
    if (!url) return;
    const cachedHero = getCachedHeroUrlSync(url);
    if (cachedHero) {
      el.style.backgroundImage = `url("${cachedHero}")`;
      el.classList.add('hydrated');
      return;
    }
    cacheCover(url, { needHero: true, persist: true }).then((info) => {
      if (!el.isConnected) return;
      if (info?.heroUrl) {
        el.style.backgroundImage = `url("${info.heroUrl}")`;
        el.classList.add('hydrated');
      } else if (info?.staticUrl) {
        el.style.backgroundImage = `url("${info.staticUrl}")`;
      } else if (!el.style.backgroundImage) {
        el.style.backgroundImage = `url("${url}")`;
      }
    });
  });

  rootEl.querySelectorAll('img[data-smart-cover]').forEach((img) => {
    const url = img.dataset.smartCover;
    if (!url) return;
    const persist = img.dataset.coverPersist === '1';

    if (img.getAttribute('src')) {
      bindDirectImgState(img);
    }

    const mem = memCache.get(url);
    if (mem?.staticUrl) {
      applyImageInfo(img, url, mem);
      return;
    }

    cacheCover(url, { needHero: false, persist }).then((info) => {
      if (!img.isConnected) return;
      if (info?.staticUrl) {
        applyImageInfo(img, url, info);
      } else {
        applyDirectFallback(img, url);
      }
    });
  });
}

export async function getCoverCacheStats() {
  const db = await openDb();
  if (!db) return { count: 0, bytes: 0 };
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => {
        const rows = req.result || [];
        let count = 0;
        let bytes = 0;
        for (const r of rows) {
          const rowBytes =
            (r?.staticBlob?.size || 0) + (r?.animBlob?.size || 0) + (r?.heroBlob?.size || 0);
          if (rowBytes > 0) {
            count++;
            bytes += rowBytes;
          }
        }
        resolve({ count, bytes });
      };
      req.onerror = () => resolve({ count: 0, bytes: 0 });
    } catch {
      resolve({ count: 0, bytes: 0 });
    }
  });
}

export async function invalidateCoverCacheUrl(url) {
  if (!url) return;
  const existing = memCache.get(url);
  if (existing) {
    try {
      if (existing.staticUrl) URL.revokeObjectURL(existing.staticUrl);
      if (existing.animUrl) URL.revokeObjectURL(existing.animUrl);
      if (existing.heroUrl) URL.revokeObjectURL(existing.heroUrl);
    } catch {
      // ignore already revoked URL
    }
    memCache.delete(url);
  }

  const db = await openDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(url);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function clearCoverCache() {
  for (const entry of memCache.values()) {
    try {
      if (entry.staticUrl) URL.revokeObjectURL(entry.staticUrl);
      if (entry.animUrl) URL.revokeObjectURL(entry.animUrl);
      if (entry.heroUrl) URL.revokeObjectURL(entry.heroUrl);
    } catch {
      // ignore already revoked URL
    }
  }
  memCache.clear();

  const db = await openDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}
