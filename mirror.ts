import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const UPSTREAM_ORIGIN = 'https://web.pwmarco.xyz';
export const UPSTREAM_HOST = 'web.pwmarco.xyz';
export const AUTH_UPSTREAM_ORIGIN = 'https://pwgbstudy.ai.studio';
export const PW_API_ORIGIN = 'https://api.penpencil.co';
export const DEFAULT_ARYA_MODE_URL = 'https://stream.aryavidya.cc/arshya';

export const TARGET_NAME = 'GB STUDY';
export const LOCAL_ICON_PATH = '/assets/aistudio/GB_STUDY_84f9063c.jpeg';

// Template IDs used to pre-warm Next.js App Router dynamic page shells
export const TEMPLATE_BATCH_ID = '69897f0a4c12aeb013d4ea52';
export const TEMPLATE_SUBJECT_ID = '699e91b465da1f732aa85d57';
export const TEMPLATE_TEST_ID = '680000000000000000000000';

const MIRROR_ROOT = path.resolve(process.cwd(), '.gb-mirror');
const STATIC_DIR = path.join(MIRROR_ROOT, 'static');
const PAGES_DIR = path.join(MIRROR_ROOT, 'pages');
const IMAGES_DIR = path.join(MIRROR_ROOT, 'images');
const API_DIR = path.join(MIRROR_ROOT, 'api');
const USERS_DIR = path.join(MIRROR_ROOT, 'users');
const CATALOG_FILE = path.join(MIRROR_ROOT, 'catalog.json');
const MODE_FILE = path.join(MIRROR_ROOT, 'auth-mode.json');

export interface BatchRecord {
  _id?: string;
  batchId?: string;
  batchName?: string;
  name?: string;
  batchImage?: string;
  previewImage?: unknown;
  language?: string;
  template?: string;
  startDate?: string;
  endDate?: string;
  batchPrice?: number;
  byName?: string;
  [key: string]: unknown;
}

interface CatalogStore {
  updatedAt: number;
  lastSyncedPage: number;
  totalItems: number;
  allBatchesPages: Record<string, BatchRecord[]>;
  batchesById: Record<string, BatchRecord>;
}

export interface UserStore {
  uid: string;
  phoneNumber?: string;
  pwToken?: string;
  user?: Record<string, unknown>;
  enrolledBatches: Array<Record<string, unknown>>;
  updatedAt: number;
}

interface CachedPageEntry {
  status: number;
  contentType: string;
  body: string;
  savedAt: number;
}

interface CachedApiEntry {
  status: number;
  contentType: string;
  body: string;
  savedAt: number;
}

interface CachedStaticEntry {
  contentType: string;
  body: Buffer;
}

interface CachedImageEntry {
  contentType: string;
  body: Buffer;
}

let catalogMemory: CatalogStore | null = null;
let catalogDirty = false;
let syncRunning = false;

const pendingFallbackOtps = new Map<string, { code: string; expiresAt: number }>();

function ensureDir(dirPath: string): void {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
  }
}

function sha256(input: string): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}

function safeWriteFile(filePath: string, data: string | Buffer): void {
  try {
    ensureDir(path.dirname(filePath));
    const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpPath, data);
    fs.renameSync(tmpPath, filePath);
  } catch {
    // Non-fatal disk write error
  }
}

function safeResolveUnder(baseDir: string, relativePath: string): string | null {
  const cleanRel = relativePath.replace(/^\/+/, '');
  const resolved = path.resolve(baseDir, cleanRel);
  if (resolved !== baseDir && !resolved.startsWith(baseDir + path.sep)) {
    return null;
  }
  return resolved;
}

export function decodeSealedPayload(encoded: string): unknown {
  const dotIndex = encoded.indexOf('.');
  if (dotIndex < 0) {
    throw new Error('Invalid sealed payload');
  }
  const salt = encoded.slice(0, dotIndex);
  const b64 = encoded.slice(dotIndex + 1).replace(/[^A-Za-z0-9+/=]/g, '');
  const bytes = Array.from(Buffer.from(b64, 'base64')).reverse();

  let hash = 0x811c9dc5;
  const key = `p9Wm4rc0::sEaLv1${salt}`;
  for (let i = 0; i < key.length; i++) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 0x1000193) >>> 0;
  }
  let state = hash || 0x9e3779b9;
  const decodedBytes = bytes.map((b) => {
    state ^= state << 13;
    state >>>= 0;
    state ^= state >>> 17;
    state ^= state << 5;
    state >>>= 0;
    return (b ^ (state & 255)) & 255;
  });

  return JSON.parse(Buffer.from(decodedBytes).toString('utf8'));
}

export function swapArjunaAndYakeenBatches(payload: unknown): boolean {
  if (!payload || typeof payload !== 'object') {
    return false;
  }
  const record = payload as { data?: unknown };
  if (!Array.isArray(record.data)) {
    return false;
  }

  const list = record.data as Array<{ batchId?: string; batchName?: string }>;
  const arjunaIdx = list.findIndex(
    (item) =>
      item?.batchId === '698ad3519549b300a5e1cc6a' ||
      /^arjuna\s+jee\s+2027$/i.test(String(item?.batchName || '').trim())
  );
  const yakeenIdx = list.findIndex(
    (item) =>
      item?.batchId === '69897f0a4c12aeb013d4ea52' ||
      /^yakeen(?:\s+neet)?\s+2027$/i.test(String(item?.batchName || '').trim())
  );

  if (arjunaIdx >= 0 && yakeenIdx >= 0 && arjunaIdx !== yakeenIdx) {
    [list[arjunaIdx], list[yakeenIdx]] = [list[yakeenIdx], list[arjunaIdx]];
    return true;
  }
  return false;
}

export function sanitizeIbbBannersInObject(node: unknown, depth = 0): boolean {
  if (depth > 10 || !node || typeof node !== 'object') {
    return false;
  }
  let changed = false;
  if (Array.isArray(node)) {
    for (const item of node) {
      if (sanitizeIbbBannersInObject(item, depth + 1)) {
        changed = true;
      }
    }
    return changed;
  }
  const obj = node as Record<string, unknown>;
  if (typeof obj.batchImage === 'string' && /ibb\.co\//i.test(obj.batchImage)) {
    obj.batchImage = LOCAL_ICON_PATH;
    changed = true;
  }
  if (typeof obj.previewImage === 'string' && /ibb\.co\//i.test(obj.previewImage)) {
    obj.previewImage = LOCAL_ICON_PATH;
    changed = true;
  } else if (obj.previewImage && typeof obj.previewImage === 'object') {
    const pv = obj.previewImage as Record<string, unknown>;
    const combined = `${String(pv.baseUrl || '')}${String(pv.key || '')}`;
    if (/ibb\.co\//i.test(combined)) {
      pv.baseUrl = '';
      pv.key = LOCAL_ICON_PATH;
      changed = true;
    }
  }
  for (const val of Object.values(obj)) {
    if (val && typeof val === 'object' && sanitizeIbbBannersInObject(val, depth + 1)) {
      changed = true;
    }
  }
  return changed;
}

export function isCloudflareOrErrorHtml(text: string): boolean {
  const head = text.slice(0, 600).toLowerCase();
  return (
    head.includes('just a moment...') ||
    head.includes('attention required! | cloudflare') ||
    head.includes('cf-browser-verification') ||
    head.includes('error 502') ||
    head.includes('error 503') ||
    head.includes('error 522') ||
    head.includes('error 523') ||
    head.includes('error 524')
  );
}

// ---------- Static Asset Mirror (/_next/static/*) ----------

export function saveStaticAssetToMirror(pathname: string, body: Buffer, contentType: string): void {
  if (!pathname.startsWith('/_next/static/') || body.length === 0) return;
  const rel = pathname.slice('/_next/static/'.length);
  const filePath = safeResolveUnder(STATIC_DIR, rel);
  if (!filePath) return;
  safeWriteFile(filePath, body);
  safeWriteFile(`${filePath}.meta.json`, JSON.stringify({ contentType }));
}

export function readStaticAssetFromMirror(pathname: string): CachedStaticEntry | null {
  if (!pathname.startsWith('/_next/static/')) return null;
  const rel = pathname.slice('/_next/static/'.length);
  const filePath = safeResolveUnder(STATIC_DIR, rel);
  if (!filePath || !fs.existsSync(filePath)) return null;
  try {
    const body = fs.readFileSync(filePath);
    let contentType = 'application/javascript; charset=utf-8';
    if (pathname.endsWith('.css')) contentType = 'text/css; charset=utf-8';
    else if (pathname.endsWith('.woff2')) contentType = 'font/woff2';
    else if (pathname.endsWith('.woff')) contentType = 'font/woff';
    else if (pathname.endsWith('.svg')) contentType = 'image/svg+xml';
    else if (pathname.endsWith('.png')) contentType = 'image/png';
    else if (pathname.endsWith('.jpg') || pathname.endsWith('.jpeg')) contentType = 'image/jpeg';

    const metaPath = `${filePath}.meta.json`;
    if (fs.existsSync(metaPath)) {
      const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8')) as { contentType?: string };
      if (meta.contentType) contentType = meta.contentType;
    }
    return { body, contentType };
  } catch {
    return null;
  }
}

// ---------- Page / RSC Mirror ----------

function pageCacheKey(pathname: string, isRsc: boolean): string {
  const cleanPath = pathname.replace(/\/+$/, '') || '/';
  return `${isRsc ? 'rsc' : 'html'}:${cleanPath}`;
}

export function savePageToMirror(
  pathname: string,
  isRsc: boolean,
  status: number,
  contentType: string,
  rawText: string
): void {
  if (status !== 200 || !rawText || isCloudflareOrErrorHtml(rawText)) return;
  const key = pageCacheKey(pathname, isRsc);
  const filePath = path.join(PAGES_DIR, `${sha256(key)}.json`);
  safeWriteFile(
    filePath,
    JSON.stringify({ status, contentType, body: rawText, savedAt: Date.now() } satisfies CachedPageEntry)
  );
}

export function readPageFromMirror(pathname: string, isRsc: boolean): CachedPageEntry | null {
  const exactKey = pageCacheKey(pathname, isRsc);
  const exactFile = path.join(PAGES_DIR, `${sha256(exactKey)}.json`);
  if (fs.existsSync(exactFile)) {
    try {
      return JSON.parse(fs.readFileSync(exactFile, 'utf8')) as CachedPageEntry;
    } catch {
      // fall through to template matching
    }
  }

  // Dynamic route template fallback for /study/batches/[batchid], subjects/[subjectid], tests/[testid]
  const subjectMatch = pathname.match(/^\/study\/batches\/([^/]+)\/subjects\/([^/]+)\/?$/);
  if (subjectMatch) {
    const [, reqBatchId, reqSubjectId] = subjectMatch;
    const tplPath = `/study/batches/${TEMPLATE_BATCH_ID}/subjects/${TEMPLATE_SUBJECT_ID}`;
    const tplFile = path.join(PAGES_DIR, `${sha256(pageCacheKey(tplPath, isRsc))}.json`);
    if (fs.existsSync(tplFile)) {
      try {
        const entry = JSON.parse(fs.readFileSync(tplFile, 'utf8')) as CachedPageEntry;
        entry.body = entry.body
          .split(TEMPLATE_BATCH_ID)
          .join(reqBatchId)
          .split(TEMPLATE_SUBJECT_ID)
          .join(reqSubjectId);
        return entry;
      } catch {
        // ignore
      }
    }
  }

  const batchMatch = pathname.match(/^\/study\/batches\/([^/]+)\/?$/);
  if (batchMatch && batchMatch[1] !== 'deepsearch') {
    const reqBatchId = batchMatch[1];
    const tplPath = `/study/batches/${TEMPLATE_BATCH_ID}`;
    const tplFile = path.join(PAGES_DIR, `${sha256(pageCacheKey(tplPath, isRsc))}.json`);
    if (fs.existsSync(tplFile)) {
      try {
        const entry = JSON.parse(fs.readFileSync(tplFile, 'utf8')) as CachedPageEntry;
        entry.body = entry.body.split(TEMPLATE_BATCH_ID).join(reqBatchId);
        return entry;
      } catch {
        // ignore
      }
    }
  }

  const testMatch = pathname.match(/^\/study\/tests\/([^/]+)\/?$/);
  if (testMatch) {
    const reqTestId = testMatch[1];
    const tplPath = `/study/tests/${TEMPLATE_TEST_ID}`;
    const tplFile = path.join(PAGES_DIR, `${sha256(pageCacheKey(tplPath, isRsc))}.json`);
    if (fs.existsSync(tplFile)) {
      try {
        const entry = JSON.parse(fs.readFileSync(tplFile, 'utf8')) as CachedPageEntry;
        entry.body = entry.body.split(TEMPLATE_TEST_ID).join(reqTestId);
        return entry;
      } catch {
        // ignore
      }
    }
  }

  // Fallback for /study -> /study/batches if /study wasn't cached directly
  if (pathname === '/study' || pathname === '/study/') {
    const batchesFile = path.join(PAGES_DIR, `${sha256(pageCacheKey('/study/batches', isRsc))}.json`);
    if (fs.existsSync(batchesFile)) {
      try {
        return JSON.parse(fs.readFileSync(batchesFile, 'utf8')) as CachedPageEntry;
      } catch {
        // ignore
      }
    }
  }

  return null;
}

// ---------- Image Mirror (/_next/image) ----------

export function saveImageToMirror(cacheKey: string, body: Buffer, contentType: string): void {
  if (!body.length || !contentType.startsWith('image/')) return;
  const hash = sha256(cacheKey);
  safeWriteFile(path.join(IMAGES_DIR, `${hash}.bin`), body);
  safeWriteFile(path.join(IMAGES_DIR, `${hash}.meta.json`), JSON.stringify({ contentType }));
}

export function readImageFromMirror(cacheKey: string): CachedImageEntry | null {
  const hash = sha256(cacheKey);
  const binPath = path.join(IMAGES_DIR, `${hash}.bin`);
  const metaPath = path.join(IMAGES_DIR, `${hash}.meta.json`);
  if (!fs.existsSync(binPath)) return null;
  try {
    const body = fs.readFileSync(binPath);
    let contentType = 'image/png';
    if (fs.existsSync(metaPath)) {
      const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8')) as { contentType?: string };
      if (meta.contentType) contentType = meta.contentType;
    }
    return { body, contentType };
  } catch {
    return null;
  }
}

export async function fetchDirectImageAndCache(imgUrl: string, cacheKey: string): Promise<CachedImageEntry | null> {
  if (!/^https?:\/\//i.test(imgUrl)) return null;
  try {
    const parsed = new URL(imgUrl);
    if (parsed.hostname.endsWith('pwmarco.xyz')) return null;
    const res = await fetch(imgUrl, {
      headers: { 'user-agent': 'Mozilla/5.0' },
      signal: AbortSignal.timeout(7000),
    });
    const ct = res.headers.get('content-type') || '';
    if (!res.ok || !ct.startsWith('image/')) return null;
    const body = Buffer.from(await res.arrayBuffer());
    saveImageToMirror(cacheKey, body, ct);
    return { body, contentType: ct };
  } catch {
    return null;
  }
}

// ---------- Batch Catalog Mirror (/api/AllBatches, /api/deep-search, /api/searchBatch) ----------

function getCatalogStore(): CatalogStore {
  if (catalogMemory) return catalogMemory;
  if (fs.existsSync(CATALOG_FILE)) {
    try {
      const loaded = JSON.parse(fs.readFileSync(CATALOG_FILE, 'utf8')) as CatalogStore;
      if (loaded && typeof loaded === 'object' && loaded.batchesById) {
        catalogMemory = loaded;
        return catalogMemory;
      }
    } catch {
      // fall through to fresh store
    }
  }
  catalogMemory = {
    updatedAt: 0,
    lastSyncedPage: 0,
    totalItems: 0,
    allBatchesPages: {},
    batchesById: {},
  };
  return catalogMemory;
}

function flushCatalogStore(): void {
  if (!catalogMemory || !catalogDirty) return;
  catalogDirty = false;
  catalogMemory.updatedAt = Date.now();
  safeWriteFile(CATALOG_FILE, JSON.stringify(catalogMemory));
}

export function ingestBatchesIntoCatalog(
  items: BatchRecord[],
  options?: { allBatchesPage?: string; totalItems?: number; flushNow?: boolean }
): void {
  if (!Array.isArray(items) || items.length === 0) return;
  const store = getCatalogStore();
  for (const item of items) {
    if (!item || typeof item !== 'object') continue;
    const id = String(item.batchId || item._id || '').trim();
    if (!id) continue;
    const clone = { ...item };
    sanitizeIbbBannersInObject(clone);
    store.batchesById[id] = clone;
  }
  if (options?.allBatchesPage) {
    const pageList = items.map((item) => {
      const clone = { ...item };
      sanitizeIbbBannersInObject(clone);
      return clone;
    });
    store.allBatchesPages[options.allBatchesPage] = pageList;
  }
  if (typeof options?.totalItems === 'number' && options.totalItems > store.totalItems) {
    store.totalItems = options.totalItems;
  }
  catalogDirty = true;
  if (options?.flushNow) {
    flushCatalogStore();
  }
}

export function getLocalAllBatchesResponse(pageNum: number): Record<string, unknown> | null {
  const store = getCatalogStore();
  const pageKey = String(Math.max(1, pageNum));
  const savedPage = store.allBatchesPages[pageKey];
  if (savedPage && savedPage.length > 0) {
    const list = savedPage.map((b) => ({ ...b }));
    const resp = {
      success: true,
      currentPage: pageNum,
      totalPages: Math.max(1, Math.ceil((store.totalItems || Object.keys(store.batchesById).length) / 10)),
      totalItems: store.totalItems || Object.keys(store.batchesById).length,
      data: list,
    };
    if (pageNum === 1) swapArjunaAndYakeenBatches(resp);
    sanitizeIbbBannersInObject(resp);
    return resp;
  }

  const all = Object.values(store.batchesById);
  if (all.length === 0) return null;
  const pageSize = 10;
  const start = (Math.max(1, pageNum) - 1) * pageSize;
  const slice = all.slice(start, start + pageSize).map((b) => ({ ...b }));
  const resp = {
    success: true,
    currentPage: pageNum,
    totalPages: Math.max(1, Math.ceil(all.length / pageSize)),
    totalItems: all.length,
    data: slice,
  };
  if (pageNum === 1) swapArjunaAndYakeenBatches(resp);
  sanitizeIbbBannersInObject(resp);
  return resp;
}

export function searchLocalCatalog(query: string, pageNum: number, size: number): Record<string, unknown> | null {
  const store = getCatalogStore();
  const all = Object.values(store.batchesById);
  if (all.length === 0) return null;

  const q = query.trim().toLowerCase();
  let matched = all;
  if (q) {
    const tokens = q.split(/\s+/).filter(Boolean);
    matched = all.filter((b) => {
      const hay = `${b.batchName || ''} ${b.name || ''} ${b.byName || ''} ${b.language || ''} ${b.batchId || b._id || ''}`.toLowerCase();
      return tokens.every((tok) => hay.includes(tok));
    });
  }

  const safeSize = Math.max(1, Math.min(100, size || 12));
  const safePage = Math.max(1, pageNum || 1);
  const start = (safePage - 1) * safeSize;
  const slice = matched.slice(start, start + safeSize).map((b) => ({ ...b }));
  const resp = {
    success: true,
    currentPage: safePage,
    totalPages: Math.max(1, Math.ceil(matched.length / safeSize)),
    totalItems: matched.length,
    data: slice,
  };
  if (!q && safePage === 1) swapArjunaAndYakeenBatches(resp);
  sanitizeIbbBannersInObject(resp);
  return resp;
}

// ---------- Generic Valid API Cache & PW Direct Failover ----------

export function isValidCacheableApiJson(parsed: unknown): boolean {
  if (!parsed || typeof parsed !== 'object') return false;
  const obj = parsed as Record<string, unknown>;
  if (obj.success === false || obj.error) return false;
  if (
    typeof obj.message === 'string' &&
    /^(?:error fetching|missing required|unauthorized|auth_required|forbidden)/i.test(obj.message.trim())
  ) {
    return false;
  }
  return (
    obj.data !== undefined ||
    Array.isArray(obj.enrolledBatches) ||
    typeof obj.url === 'string' ||
    typeof obj.b === 'string' ||
    obj.success === true
  );
}

export function saveApiResponseToMirror(
  pathname: string,
  cacheKey: string,
  status: number,
  contentType: string,
  bodyText: string
): void {
  if (status !== 200 || !bodyText) return;
  const endpointDir = pathname.replace(/^\/api\//, '').replace(/[^a-zA-Z0-9_-]/g, '_');
  const filePath = path.join(API_DIR, endpointDir, `${sha256(cacheKey)}.json`);
  safeWriteFile(
    filePath,
    JSON.stringify({ status, contentType, body: bodyText, savedAt: Date.now() } satisfies CachedApiEntry)
  );
}

export function readApiResponseFromMirror(pathname: string, cacheKey: string): CachedApiEntry | null {
  const endpointDir = pathname.replace(/^\/api\//, '').replace(/[^a-zA-Z0-9_-]/g, '_');
  const filePath = path.join(API_DIR, endpointDir, `${sha256(cacheKey)}.json`);
  if (!fs.existsSync(filePath)) return null;
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8')) as CachedApiEntry;
  } catch {
    return null;
  }
}

export function saveAuthModeToMirror(modeJson: Record<string, unknown>): void {
  if (typeof modeJson.b === 'string' && /^https?:\/\//.test(modeJson.b)) {
    safeWriteFile(MODE_FILE, JSON.stringify(modeJson));
  }
}

export function readAuthModeFromMirror(): Record<string, unknown> {
  if (fs.existsSync(MODE_FILE)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(MODE_FILE, 'utf8')) as Record<string, unknown>;
      if (typeof parsed.b === 'string') return parsed;
    } catch {
      // fall through
    }
  }
  return { b: DEFAULT_ARYA_MODE_URL };
}

export async function fetchBatchDetailsDirectFromPW(batchId: string): Promise<Record<string, unknown> | null> {
  if (!batchId || !/^[a-f0-9]{16,32}$/i.test(batchId)) return null;
  try {
    const res = await fetch(`${PW_API_ORIGIN}/v3/batches/${encodeURIComponent(batchId)}/details`, {
      headers: {
        'user-agent': 'Mozilla/5.0',
        accept: 'application/json',
        'client-type': 'WEB',
      },
      signal: AbortSignal.timeout(7000),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as Record<string, unknown>;
    if (json && json.success && json.data && typeof json.data === 'object') {
      sanitizeIbbBannersInObject(json);
      return json;
    }
    return null;
  } catch {
    return null;
  }
}

export async function fetchFromPenPencilWithToken(
  pwPath: string,
  pwToken?: string
): Promise<Record<string, unknown> | null> {
  if (!pwToken) return null;
  try {
    const res = await fetch(`${PW_API_ORIGIN}/${pwPath.replace(/^\/+/, '')}`, {
      headers: {
        'user-agent': 'Mozilla/5.0',
        accept: 'application/json',
        'client-type': 'WEB',
        authorization: `Bearer ${pwToken}`,
      },
      signal: AbortSignal.timeout(7000),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as Record<string, unknown>;
    if (isValidCacheableApiJson(json)) {
      sanitizeIbbBannersInObject(json);
      return json;
    }
    return null;
  } catch {
    return null;
  }
}

// ---------- Local User Session & Enrolled Batches (AboutMe / Enroll / Unenroll) ----------

export function getUserStore(uid: string): UserStore {
  const cleanUid = uid.replace(/[^a-zA-Z0-9_-]/g, '') || 'default';
  const filePath = path.join(USERS_DIR, `${cleanUid}.json`);
  if (fs.existsSync(filePath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8')) as UserStore;
      if (parsed && Array.isArray(parsed.enrolledBatches)) return parsed;
    } catch {
      // fall through
    }
  }
  return {
    uid: cleanUid,
    enrolledBatches: [],
    updatedAt: Date.now(),
  };
}

export function saveUserStore(store: UserStore): void {
  const cleanUid = store.uid.replace(/[^a-zA-Z0-9_-]/g, '') || 'default';
  store.uid = cleanUid;
  store.updatedAt = Date.now();
  safeWriteFile(path.join(USERS_DIR, `${cleanUid}.json`), JSON.stringify(store));
}

export function enrollBatchLocally(uid: string, batchId: string, name?: string): UserStore {
  const store = getUserStore(uid);
  const exists = store.enrolledBatches.some(
    (b) => String(b.batchId || b._id || '') === batchId
  );
  if (!exists && batchId) {
    const catalog = getCatalogStore();
    const known = catalog.batchesById[batchId];
    store.enrolledBatches.push(
      known
        ? { ...known, batchId, _id: batchId }
        : { _id: batchId, batchId, batchName: name || 'Enrolled Batch', batchImage: LOCAL_ICON_PATH }
    );
    saveUserStore(store);
  }
  return store;
}

export function unenrollBatchLocally(uid: string, batchId: string): UserStore {
  const store = getUserStore(uid);
  store.enrolledBatches = store.enrolledBatches.filter(
    (b) => String(b.batchId || b._id || '') !== batchId
  );
  saveUserStore(store);
  return store;
}

// ---------- Resilient Auth Helpers ----------

export function issueFallbackOtp(phoneNumber: string): { code: string } {
  const code = String(Math.floor(100000 + Math.random() * 900000));
  pendingFallbackOtps.set(phoneNumber, {
    code,
    expiresAt: Date.now() + 10 * 60 * 1000,
  });
  return { code };
}

export function verifyFallbackOtp(phoneNumber: string, otp: string): boolean {
  const entry = pendingFallbackOtps.get(phoneNumber);
  if (!entry) return false;
  if (Date.now() > entry.expiresAt) {
    pendingFallbackOtps.delete(phoneNumber);
    return false;
  }
  if (entry.code === otp.trim()) {
    pendingFallbackOtps.delete(phoneNumber);
    return true;
  }
  return false;
}

export async function verifyOtpWithPenPencil(
  phoneNumber: string,
  otp: string
): Promise<{ ok: boolean; token?: string; user?: Record<string, unknown> }> {
  try {
    const res = await fetch(`${PW_API_ORIGIN}/v3/oauth/token`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'client-type': 'WEB',
        randomid: crypto.randomUUID(),
        'user-agent': 'Mozilla/5.0',
      },
      body: JSON.stringify({
        username: phoneNumber,
        otp,
        grant_type: 'password',
        client_id: 'system-admin',
        client_secret: 'system-admin-secret',
        organizationId: '5eb393ee95fab7468a79d189',
      }),
      signal: AbortSignal.timeout(7000),
    });
    if (!res.ok) return { ok: false };
    const data = (await res.json()) as {
      success?: boolean;
      data?: { access_token?: string; user?: Record<string, unknown> };
    };
    if (data?.success && data?.data?.access_token) {
      return { ok: true, token: data.data.access_token, user: data.data.user };
    }
    return { ok: false };
  } catch {
    return { ok: false };
  }
}

// ---------- Background Mirror Sync (Keeps local disk up-to-date while upstream is online) ----------

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchUpstreamWithCookie(urlPath: string, cookieHeader: string): Promise<Response | null> {
  try {
    const res = await fetch(`${UPSTREAM_ORIGIN}${urlPath}`, {
      headers: {
        cookie: cookieHeader,
        'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        accept: 'text/html,application/json,*/*',
      },
      signal: AbortSignal.timeout(10000),
    });
    return res;
  } catch {
    return null;
  }
}

async function mirrorSingleStaticAsset(staticPath: string, cookieHeader: string): Promise<string | null> {
  if (!staticPath.startsWith('/_next/static/')) return null;
  const existing = readStaticAssetFromMirror(staticPath);
  if (existing) {
    return staticPath.includes('/webpack-') ? existing.body.toString('utf8') : null;
  }
  const res = await fetchUpstreamWithCookie(staticPath, cookieHeader);
  if (!res || !res.ok) return null;
  const ct = res.headers.get('content-type') || 'application/javascript; charset=utf-8';
  const buf = Buffer.from(await res.arrayBuffer());
  saveStaticAssetToMirror(staticPath, buf, ct);
  return ct.includes('javascript') || ct.includes('text/') ? buf.toString('utf8') : null;
}

function extractWebpackLazyAssetPaths(webpackJs: string): string[] {
  const results = new Set<string>();
  for (const m of webpackJs.matchAll(/static\/chunks\/[A-Za-z0-9_.\-/]+\.(?:js|css)/g)) {
    results.add(`/_next/${m[0]}`);
  }
  // Parse r.u / r.miniCssF chunk ID maps inside webpack runtime
  const hashMapMatch = webpackJs.match(/\{((?:\d+:"[a-f0-9]+",?)+)\}\)\[e\]\+"\.js"/);
  const prefixMapMatch = webpackJs.match(/\{((?:\d+:"[a-f0-9]+",?)+)\}\)\[e\]\|\|e/);
  const prefixes: Record<string, string> = {};
  if (prefixMapMatch) {
    for (const pm of prefixMapMatch[1].matchAll(/(\d+):"([a-f0-9]+)"/g)) {
      prefixes[pm[1]] = pm[2];
    }
  }
  if (hashMapMatch) {
    for (const hm of hashMapMatch[1].matchAll(/(\d+):"([a-f0-9]+)"/g)) {
      const id = hm[1];
      const hash = hm[2];
      const prefix = prefixes[id] || id;
      results.add(`/_next/static/chunks/${prefix}.${hash}.js`);
    }
  }
  const cssMapMatch = webpackJs.match(/static\/css\/"\+\(\{((?:\d+:"[a-f0-9]+",?)+)\}\)\[e\]\+"\.css"/);
  if (cssMapMatch) {
    for (const cm of cssMapMatch[1].matchAll(/(\d+):"([a-f0-9]+)"/g)) {
      results.add(`/_next/static/css/${cm[2]}.css`);
    }
  }
  return [...results];
}

export async function runBackgroundMirrorCycle(): Promise<void> {
  if (syncRunning) return;
  syncRunning = true;
  try {
    ensureDir(MIRROR_ROOT);
    // 1. Obtain upstream guest cookie
    let cookieHeader = '';
    try {
      const gRes = await fetch(`${UPSTREAM_ORIGIN}/api/auth/guest?next=%2Fstudy%2Fbatches`, {
        redirect: 'manual',
        headers: { 'user-agent': 'Mozilla/5.0' },
        signal: AbortSignal.timeout(8000),
      });
      const cookies =
        typeof gRes.headers.getSetCookie === 'function' ? gRes.headers.getSetCookie() : [];
      cookieHeader = cookies.map((c) => c.split(';')[0]).join('; ');
    } catch {
      return; // Upstream offline, skip sync cycle quietly
    }

    // 2. Mirror auth mode
    const modeRes = await fetchUpstreamWithCookie('/api/auth/mode', cookieHeader);
    if (modeRes?.ok) {
      try {
        const modeJson = (await modeRes.json()) as Record<string, unknown>;
        saveAuthModeToMirror(modeJson);
      } catch {
        // ignore
      }
    }

    // 3. Mirror key HTML app shells & every referenced static JS/CSS asset
    const pagesToMirror = [
      '/study/batches',
      '/study/mybatches',
      '/study/community',
      '/contact',
      `/study/batches/${TEMPLATE_BATCH_ID}`,
      `/study/batches/${TEMPLATE_BATCH_ID}/subjects/${TEMPLATE_SUBJECT_ID}`,
      `/study/tests/${TEMPLATE_TEST_ID}`,
      `/watch?batchId=${TEMPLATE_BATCH_ID}&SubjectId=${TEMPLATE_SUBJECT_ID}&ChildId=${TEMPLATE_TEST_ID}`,
      '/live',
    ];

    const discoveredStatic = new Set<string>();
    for (const pagePath of pagesToMirror) {
      const pUrl = new URL(pagePath, 'http://localhost');
      const res = await fetchUpstreamWithCookie(pagePath, cookieHeader);
      if (!res || !res.ok) continue;
      const html = await res.text();
      if (isCloudflareOrErrorHtml(html)) continue;
      savePageToMirror(pUrl.pathname, false, 200, 'text/html; charset=utf-8', html);

      for (const m of html.matchAll(/\/_next\/static\/[^"'\s<>\\]+/g)) {
        const cleanAsset = m[0].split('?')[0];
        if (!cleanAsset.endsWith('.map')) discoveredStatic.add(cleanAsset);
      }
      await sleep(120);
    }

    for (const assetPath of discoveredStatic) {
      const txt = await mirrorSingleStaticAsset(assetPath, cookieHeader);
      if (txt && assetPath.includes('/webpack-')) {
        for (const lazyPath of extractWebpackLazyAssetPaths(txt)) {
          await mirrorSingleStaticAsset(lazyPath, cookieHeader);
          await sleep(60);
        }
      }
      await sleep(50);
    }

    // 4. Mirror AllBatches first 15 pages + image thumbnails
    for (let page = 1; page <= 15; page++) {
      const r = await fetchUpstreamWithCookie(`/api/AllBatches?page=${page}`, cookieHeader);
      if (!r || !r.ok) break;
      try {
        const raw = await r.text();
        const parsed = JSON.parse(raw) as { v?: string; d?: string; data?: BatchRecord[]; totalItems?: number };
        const decoded = (
          parsed?.v === '1' && typeof parsed.d === 'string'
            ? decodeSealedPayload(parsed.d)
            : parsed
        ) as { data?: BatchRecord[]; totalItems?: number };
        if (Array.isArray(decoded?.data) && decoded.data.length > 0) {
          ingestBatchesIntoCatalog(decoded.data, {
            allBatchesPage: String(page),
            totalItems: Number(decoded.totalItems) || undefined,
          });
          if (page <= 3) {
            for (const b of decoded.data) {
              if (typeof b.batchImage === 'string' && b.batchImage.startsWith('https://') && !/ibb\.co\//i.test(b.batchImage)) {
                const key = `${b.batchImage}|640|75`;
                if (!readImageFromMirror(key)) {
                  await fetchDirectImageAndCache(b.batchImage, key);
                }
              }
            }
          }
        }
      } catch {
        // ignore parse errors
      }
      await sleep(120);
    }
    flushCatalogStore();

    // 5. Incrementally sync deep-search catalog pages so search works 100% locally offline
    const store = getCatalogStore();
    const startPage = Math.max(1, store.lastSyncedPage + 1);
    const maxPagesPerCycle = 120;
    for (let p = startPage; p < startPage + maxPagesPerCycle; p++) {
      const r = await fetchUpstreamWithCookie(`/api/deep-search?q=&page=${p}&size=48`, cookieHeader);
      if (!r || !r.ok) break;
      try {
        const raw = await r.text();
        const parsed = JSON.parse(raw) as { v?: string; d?: string };
        const decoded = (
          parsed?.v === '1' && typeof parsed.d === 'string'
            ? decodeSealedPayload(parsed.d)
            : parsed
        ) as { data?: BatchRecord[]; totalPages?: number; totalItems?: number };
        if (!Array.isArray(decoded?.data) || decoded.data.length === 0) {
          store.lastSyncedPage = 0; // completed full catalog pass, wrap around next cycle
          break;
        }
        ingestBatchesIntoCatalog(decoded.data, {
          totalItems: Number(decoded.totalItems) || undefined,
        });
        store.lastSyncedPage = p;
        if (p % 20 === 0) flushCatalogStore();
        if (decoded.totalPages && p >= decoded.totalPages) {
          store.lastSyncedPage = 0;
          break;
        }
      } catch {
        break;
      }
      await sleep(140);
    }
    flushCatalogStore();

    // 6. Pre-cache flagship batch details directly from PenPencil API
    for (const featuredId of ['69897f0a4c12aeb013d4ea52', '698ad3519549b300a5e1cc6a']) {
      const key = `/api/BatchInfo?BatchId=${featuredId}&Type=details`;
      if (!readApiResponseFromMirror('/api/BatchInfo', key)) {
        const details = await fetchBatchDetailsDirectFromPW(featuredId);
        if (details) {
          saveApiResponseToMirror('/api/BatchInfo', key, 200, 'application/json; charset=utf-8', JSON.stringify(details));
        }
      }
    }
  } catch {
    // Silent background error — never crash main server
  } finally {
    flushCatalogStore();
    syncRunning = false;
  }
}

export function startBackgroundMirrorScheduler(): void {
  // Initial warm-up 3s after server start
  setTimeout(() => {
    void runBackgroundMirrorCycle();
  }, 3000);
  // Periodic incremental refresh every 2 hours while upstream is available
  setInterval(() => {
    void runBackgroundMirrorCycle();
  }, 2 * 60 * 60 * 1000);
}
