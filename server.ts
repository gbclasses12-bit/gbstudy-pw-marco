import 'dotenv/config';
import express, {type Request, type Response} from 'express';
import fs from 'node:fs';
import path from 'node:path';
import {Readable} from 'node:stream';
import type {ReadableStream as NodeReadableStream} from 'node:stream/web';

const UPSTREAM_ORIGIN = 'https://web.pwmarco.xyz';
const LOCAL_ICON_PATH = path.resolve(
  process.cwd(),
  'public/assets/aistudio/gb_study_icon_b98478b7.png',
);
const ICON_PUBLIC_URL = '/assets/aistudio/gb_study_icon_b98478b7.png';
const BRAND_NAME = 'GB STUDY';
const TELEGRAM_URL = 'https://t.me/GBFreestudy';
const TELEGRAM_HANDLE = 'GBFreestudy';

const PORT = Number(process.env.PORT) || 3000;

interface CachedAsset {
  buffer: Buffer;
  contentType: string;
  fetchedAt: number;
}

let cachedIcon: CachedAsset | null = null;
const rewrittenChunkCache = new Map<string, CachedAsset>();

const HOP_BY_HOP_HEADERS = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'content-encoding',
  'content-length',
  'x-frame-options',
  'content-security-policy',
  'content-security-policy-report-only',
  'cross-origin-embedder-policy',
  'cross-origin-opener-policy',
  'cross-origin-resource-policy',
  'strict-transport-security',
  'nel',
  'report-to',
  'reporting-endpoints',
  'alt-svc',
]);

async function resolveAndFetchIcon(): Promise<CachedAsset> {
  if (cachedIcon) {
    return cachedIcon;
  }
  const buffer = await fs.promises.readFile(LOCAL_ICON_PATH);
  const asset: CachedAsset = {
    buffer,
    contentType: 'image/png',
    fetchedAt: Date.now(),
  };
  cachedIcon = asset;
  return asset;
}

function rewriteBrandingText(input: string): string {
  return input
    // 1. Icon & Banner URLs -> new GB STUDY icon
    .replaceAll('https://i.ibb.co/YBbwNGxz/Logo-pw-removebg-preview.png', ICON_PUBLIC_URL)
    .replaceAll(
      'https://i.ibb.co/5WdxpvKr/file-0000000019a082119af8e86e93ee21ca.png',
      ICON_PUBLIC_URL,
    )
    .replaceAll('https://pwmarco.xyz/icon-512.png', '/icon-512.png')
    .replaceAll('https://web.pwmarco.xyz/icon-512.png', '/icon-512.png')
    .replaceAll('https://pwmarco.xyz/icon-192.png', '/icon-192.png')
    .replaceAll('https://web.pwmarco.xyz/icon-192.png', '/icon-192.png')
    // Ensure full icon shows uncropped and in full color on banner & sidebar
    .replaceAll(
      'jsx-6b3e610f552a5f1d aspect-[16/9] w-full object-cover grayscale dark:brightness-75',
      'jsx-6b3e610f552a5f1d w-full max-h-80 object-contain bg-black',
    )
    .replaceAll(
      'w-10 h-10 rounded-full dark:bg-foreground overflow-hidden',
      'w-10 h-10 rounded-lg overflow-hidden bg-black',
    )
    // 2. Telegram URLs and handles -> https://t.me/GBFreestudy
    .replaceAll('https://t.me/official_marco_22', TELEGRAM_URL)
    .replaceAll('https://t.me/officialmarco22', TELEGRAM_URL)
    .replaceAll('official_marco_22', TELEGRAM_HANDLE)
    .replaceAll('officialmarco22', TELEGRAM_HANDLE)
    // 3. Brand name -> GB STUDY
    .replaceAll('PW-MARCO SECURITY VERIFICATION', `${BRAND_NAME} SECURITY VERIFICATION`)
    .replaceAll('PW-MARCO USER', `${BRAND_NAME} USER`)
    .replaceAll('Powered by MARCO', `Powered by ${BRAND_NAME}`)
    .replaceAll('PW-MARCO', BRAND_NAME)
    .replaceAll('PW MARCO', BRAND_NAME)
    // 4. Hide "Can't find your batch? Try Deep Search" in batches page chunk
    .replaceAll(
      'className:"text-center text-sm text-muted-foreground mt-3",children:["Can\'t find your batch?"',
      'className:"hidden text-center text-sm text-muted-foreground mt-3",children:["Can\'t find your batch?"',
    )
    // 5. Hide "Powered by ..." badge on batch banners & carousel in chunk 6788
    .replaceAll(
      'className:"pointer-events-none absolute bottom-1 right-1 z-10 select-none ".concat(t)',
      'className:"hidden"',
    );
}

function decodePwPayload(payload: string): unknown {
  const dotIdx = payload.indexOf('.');
  if (dotIdx < 0) throw new Error('Invalid payload');
  const salt = payload.slice(0, dotIdx);
  const bytes = Array.from(Buffer.from(payload.slice(dotIdx + 1), 'base64')).reverse();
  const keyStr = `p9Wm4rc0::sEaLv1${salt}`;
  let h = 0x811c9dc5;
  for (let i = 0; i < keyStr.length; i++) {
    h ^= keyStr.charCodeAt(i);
    h = Math.imul(h, 0x1000193) >>> 0;
  }
  let state = h || 0x9e3779b9;
  const decrypted = bytes.map((b) => {
    state ^= state << 13;
    state >>>= 0;
    state ^= state >>> 17;
    state ^= state << 5;
    state >>>= 0;
    return (b ^ (state & 255)) & 255;
  });
  return JSON.parse(Buffer.from(decrypted).toString('utf8'));
}

const CUSTOM_HIDE_CSS = `
/* Hide XP button, Hi There greeting, TH avatar button, Try Deep Search, PiPro, and Powered by watermark */
header button[aria-label="Your XP and leaderboard"],
header > div:last-child > span,
header button:has(> span.rounded-full),
header button:has(span.rounded-full),
p:has(a[href="/study/batches/deepsearch"]),
a[href="/study/batches/deepsearch"],
a[href*="pi.pwmarco.info"],
div.pointer-events-none.absolute.bottom-1.right-1 {
  display: none !important;
}
/* Show full uncropped GB STUDY icon on banner and sidebar */
img[alt="Telegram community banner"] {
  aspect-ratio: auto !important;
  object-fit: contain !important;
  filter: none !important;
  max-height: 320px !important;
  width: 100% !important;
  background: #000 !important;
}
aside div:has(> img[alt="GB STUDY"]),
aside div:has(> img[alt="PW-MARCO"]) {
  border-radius: 0.5rem !important;
  background: #000 !important;
}
`;

const INJECTED_HIDE_SNIPPET = `<style id="gb-hide-ui">${CUSTOM_HIDE_CSS}</style><script>(function(){var CSS=${JSON.stringify(CUSTOM_HIDE_CSS)};var ICON=${JSON.stringify(ICON_PUBLIC_URL)};function ensureStyle(){if(!document.getElementById('gb-hide-ui')&&document.head){var s=document.createElement('style');s.id='gb-hide-ui';s.textContent=CSS;document.head.appendChild(s);}}function hideNodes(){try{ensureStyle();document.querySelectorAll('header button[aria-label="Your XP and leaderboard"]').forEach(function(el){el.style.setProperty('display','none','important');});document.querySelectorAll('header span').forEach(function(el){var t=(el.textContent||'').trim();if(t.indexOf('Hi,')===0||t==='TH'||t==='SR'){if(el.closest('button')){el.closest('button').style.setProperty('display','none','important');}else if(t.indexOf('Hi,')===0){el.style.setProperty('display','none','important');}}});document.querySelectorAll('header button').forEach(function(btn){if(btn.querySelector('span.rounded-full')){btn.style.setProperty('display','none','important');}});document.querySelectorAll('a[href="/study/batches/deepsearch"]').forEach(function(a){a.style.setProperty('display','none','important');var p=a.closest('p');if(p)p.style.setProperty('display','none','important');});document.querySelectorAll('p').forEach(function(p){var t=(p.textContent||'');if(t.indexOf('Try Deep Search')!==-1||t.indexOf("Can't find your batch?")!==-1){p.style.setProperty('display','none','important');}});document.querySelectorAll('a[href*="pi.pwmarco.info"]').forEach(function(a){a.style.setProperty('display','none','important');});document.querySelectorAll('aside a, nav a, [role="dialog"] a').forEach(function(a){if((a.textContent||'').trim()==='PiPro'){a.style.setProperty('display','none','important');}});document.querySelectorAll('div.pointer-events-none.absolute.bottom-1.right-1').forEach(function(d){d.style.setProperty('display','none','important');});document.querySelectorAll('span').forEach(function(s){var t=(s.textContent||'').trim();if(t.indexOf('Powered by ')===0&&s.parentElement&&s.parentElement.className&&String(s.parentElement.className).indexOf('pointer-events-none')!==-1){s.parentElement.style.setProperty('display','none','important');}});document.querySelectorAll('img').forEach(function(img){var src=img.getAttribute('src')||'';var alt=img.getAttribute('alt')||'';if(src.indexOf('YBbwNGxz')!==-1||src.indexOf('5WdxpvKr')!==-1||src.indexOf('/gb-icon.png')!==-1||alt==='Telegram community banner'||alt==='PW-MARCO'||alt==='GB STUDY'){if(src!==ICON){img.setAttribute('src',ICON);}if(alt==='Telegram community banner'){img.style.setProperty('aspect-ratio','auto','important');img.style.setProperty('object-fit','contain','important');img.style.setProperty('filter','none','important');img.style.setProperty('max-height','320px','important');img.style.setProperty('width','100%','important');img.style.setProperty('background','#000','important');}else if(img.parentElement){img.parentElement.style.setProperty('border-radius','8px','important');img.style.setProperty('object-fit','contain','important');}}});}catch(e){}}hideNodes();if(document.readyState==='loading'){document.addEventListener('DOMContentLoaded',hideNodes);}try{var obs=new MutationObserver(hideNodes);obs.observe(document.documentElement,{childList:true,subtree:true});}catch(e){}})();</script>`;

function rewriteCookieHeader(cookieStr: string, isHttps: boolean): string {
  // Strip Domain so cookie binds to proxy host, and strip Partitioned
  let updated = cookieStr
    .replace(/;\s*Domain=[^;]*/gi, '')
    .replace(/;\s*Partitioned\b/gi, '');

  if (isHttps) {
    if (!/;\s*SameSite=/i.test(updated)) {
      updated += '; SameSite=None';
    }
    if (!/;\s*Secure\b/i.test(updated)) {
      updated += '; Secure';
    }
  } else {
    updated = updated
      .replace(/;\s*Secure\b/gi, '')
      .replace(/;\s*SameSite=None\b/gi, '; SameSite=Lax');
  }
  return updated;
}

function readRawBody(req: Request): Promise<Buffer | undefined> {
  if (req.method === 'GET' || req.method === 'HEAD') {
    return Promise.resolve(undefined);
  }
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer | string) => {
      chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
    });
    req.on('end', () => {
      resolve(chunks.length > 0 ? Buffer.concat(chunks) : undefined);
    });
    req.on('error', reject);
  });
}

function isRewritableContentType(contentType: string): boolean {
  const lower = contentType.toLowerCase();
  return (
    lower.includes('text/html') ||
    lower.includes('text/x-component') ||
    lower.includes('javascript') ||
    lower.includes('text/css') ||
    lower.includes('application/manifest+json')
  );
}

const app = express();
app.set('trust proxy', true);
app.disable('x-powered-by');

// Warm icon cache in background
resolveAndFetchIcon().catch((err) => {
  console.warn('Initial icon preload failed:', err);
});

// Serve local GB STUDY icon across all icon paths
app.get(
  [
    ICON_PUBLIC_URL,
    '/gb-icon.png',
    '/favicon.ico',
    '/icon-192.png',
    '/icon-512.png',
    '/apple-touch-icon.png',
  ],
  async (_req: Request, res: Response) => {
    try {
      const asset = await resolveAndFetchIcon();
      res.setHeader('Content-Type', asset.contentType);
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.status(200).send(asset.buffer);
    } catch {
      res.status(404).end();
    }
  },
);

// Serve branded webmanifest
app.get('/site.webmanifest', (_req: Request, res: Response) => {
  res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.status(200).json({
    name: BRAND_NAME,
    short_name: BRAND_NAME,
    icons: [
      {src: '/icon-192.png', sizes: '192x192', type: 'image/png'},
      {src: '/icon-512.png', sizes: '512x512', type: 'image/png'},
    ],
    start_url: '/study/batches',
    display: 'standalone',
    background_color: '#000000',
    theme_color: '#000000',
  });
});

// Redirect root browser visits directly to /study/batches
app.get('/', (req: Request, res: Response, next) => {
  const isRsc = Boolean(req.headers['rsc'] || req.headers['next-router-state-tree']);
  if (!isRsc) {
    res.redirect(302, '/study/batches');
    return;
  }
  next();
});

// Reverse proxy everything else to https://web.pwmarco.xyz
app.all('*', async (req: Request, res: Response) => {
  try {
    const isStaticAsset =
      req.method === 'GET' &&
      ((req.path.startsWith('/_next/static/chunks/') && req.path.endsWith('.js')) ||
        (req.path.startsWith('/_next/static/css/') && req.path.endsWith('.css')));

    if (isStaticAsset) {
      const cached = rewrittenChunkCache.get(req.originalUrl);
      if (cached) {
        res.setHeader('Content-Type', cached.contentType);
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
        res.status(200).send(cached.buffer);
        return;
      }
    }

    let targetUrl = new URL(req.originalUrl, UPSTREAM_ORIGIN);
    if (req.path === '/api/searchBatch') {
      const q = String(req.query.name || '');
      const page = String(req.query.page || '1');
      targetUrl = new URL(
        `/api/deep-search?q=${encodeURIComponent(q)}&page=${encodeURIComponent(page)}&size=12`,
        UPSTREAM_ORIGIN,
      );
    }
    const forwardHeaders = new Headers();

    for (const [key, value] of Object.entries(req.headers)) {
      if (value === undefined) continue;
      const lower = key.toLowerCase();
      if (
        lower === 'host' ||
        lower === 'connection' ||
        lower === 'content-length' ||
        lower === 'accept-encoding' ||
        lower === 'if-none-match' ||
        lower === 'if-modified-since' ||
        lower.startsWith('cf-') ||
        lower.startsWith('x-forwarded-') ||
        lower === 'x-real-ip'
      ) {
        continue;
      }
      if (lower === 'referer') {
        const refVal = Array.isArray(value) ? value[0] : value;
        try {
          const parsedRef = new URL(refVal);
          forwardHeaders.set(
            'referer',
            `${UPSTREAM_ORIGIN}${parsedRef.pathname}${parsedRef.search}`,
          );
        } catch {
          forwardHeaders.set('referer', `${UPSTREAM_ORIGIN}/`);
        }
        continue;
      }
      if (lower === 'origin') {
        forwardHeaders.set('origin', UPSTREAM_ORIGIN);
        continue;
      }
      if (Array.isArray(value)) {
        for (const v of value) forwardHeaders.append(key, v);
      } else {
        forwardHeaders.set(key, value);
      }
    }

    forwardHeaders.set('host', 'web.pwmarco.xyz');
    if (!forwardHeaders.has('origin') && req.method !== 'GET' && req.method !== 'HEAD') {
      forwardHeaders.set('origin', UPSTREAM_ORIGIN);
    }
    if (!forwardHeaders.has('referer')) {
      forwardHeaders.set('referer', `${UPSTREAM_ORIGIN}/study/batches`);
    }

    const body = await readRawBody(req);

    const upstreamRes = await fetch(targetUrl.toString(), {
      method: req.method,
      headers: forwardHeaders,
      body: body ? new Uint8Array(body) : undefined,
      redirect: 'manual',
    });

    const isHttps = req.secure || req.get('x-forwarded-proto') === 'https';

    // Copy headers except hop-by-hop and framing headers
    upstreamRes.headers.forEach((value, key) => {
      const lower = key.toLowerCase();
      if (HOP_BY_HOP_HEADERS.has(lower) || lower === 'set-cookie') {
        return;
      }
      if (isStaticAsset && (lower === 'cache-control' || lower === 'etag' || lower === 'last-modified')) {
        return;
      }
      if (lower === 'location') {
        let loc = value.replace(/^https?:\/\/web\.pwmarco\.xyz/i, '');
        loc = loc
          .replaceAll('https://t.me/official_marco_22', TELEGRAM_URL)
          .replaceAll('https://t.me/officialmarco22', TELEGRAM_URL);
        res.setHeader('Location', loc || '/');
        return;
      }
      res.setHeader(key, value);
    });
    if (isStaticAsset) {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    }

    // Forward rewritten Set-Cookie headers
    const setCookies =
      typeof upstreamRes.headers.getSetCookie === 'function'
        ? upstreamRes.headers.getSetCookie()
        : [];
    if (setCookies.length > 0) {
      res.setHeader(
        'Set-Cookie',
        setCookies.map((c) => rewriteCookieHeader(c, isHttps)),
      );
    }

    res.status(upstreamRes.status);

    if (!upstreamRes.body || req.method === 'HEAD') {
      res.end();
      return;
    }

    const contentType = upstreamRes.headers.get('content-type') || '';

    // Rewrite /api/auth/serverInfo so dynamic branding/icon/telegram updates too
    if (req.method === 'GET' && req.path === '/api/auth/serverInfo' && upstreamRes.status === 200) {
      try {
        const rawJson = await upstreamRes.text();
        const parsed = JSON.parse(rawJson) as {v?: string; d?: string} & Record<string, unknown>;
        const payload = (
          parsed?.v === '1' && typeof parsed.d === 'string'
            ? decodePwPayload(parsed.d)
            : parsed
        ) as Record<string, unknown>;
        payload.webName = BRAND_NAME;
        payload.sidebarTitle = BRAND_NAME;
        payload.sidebarLogoUrl = ICON_PUBLIC_URL;
        payload.tg_channel = TELEGRAM_HANDLE;
        payload.tg_username = TELEGRAM_HANDLE;
        res.removeHeader('x-pw-enc');
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.send(Buffer.from(JSON.stringify(payload), 'utf-8'));
        return;
      } catch (infoErr) {
        console.warn('serverInfo rewrite fallback:', infoErr);
      }
    }

    // Swap Yakeen 2027 and Arjuna JEE 2027 positions on /api/AllBatches?page=1
    if (
      req.method === 'GET' &&
      req.path === '/api/AllBatches' &&
      (!req.query.page || String(req.query.page) === '1') &&
      upstreamRes.status === 200
    ) {
      try {
        const rawJson = await upstreamRes.text();
        const parsed = JSON.parse(rawJson) as {
          v?: string;
          d?: string;
          data?: Array<{batchName?: string; batchId?: string}>;
        };
        const payload = (
          parsed?.v === '1' && typeof parsed.d === 'string'
            ? decodePwPayload(parsed.d)
            : parsed
        ) as {data?: Array<{batchName?: string; batchId?: string}>};

        if (Array.isArray(payload?.data)) {
          const idxArjuna = payload.data.findIndex(
            (b) => /^arjuna jee 2027$/i.test(String(b?.batchName || '').trim()),
          );
          const idxYakeen = payload.data.findIndex(
            (b) => /^yakeen 2027$/i.test(String(b?.batchName || '').trim()),
          );
          if (idxArjuna !== -1 && idxYakeen !== -1) {
            const temp = payload.data[idxArjuna];
            payload.data[idxArjuna] = payload.data[idxYakeen];
            payload.data[idxYakeen] = temp;
          }
          res.removeHeader('x-pw-enc');
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.send(Buffer.from(JSON.stringify(payload), 'utf-8'));
          return;
        }
        res.send(Buffer.from(rawJson, 'utf-8'));
        return;
      } catch (swapErr) {
        console.warn('AllBatches swap fallback:', swapErr);
      }
    }

    if (isRewritableContentType(contentType)) {
      const text = await upstreamRes.text();
      let rewritten = rewriteBrandingText(text);
      const lowerCt = contentType.toLowerCase();
      if (lowerCt.includes('text/css')) {
        rewritten += CUSTOM_HIDE_CSS;
      } else if (lowerCt.includes('text/html') && rewritten.includes('</head>')) {
        rewritten = rewritten.replace('</head>', `${INJECTED_HIDE_SNIPPET}</head>`);
      }
      const outBuf = Buffer.from(rewritten, 'utf-8');

      if (isStaticAsset && upstreamRes.status === 200) {
        if (rewrittenChunkCache.size > 250) {
          const oldestKey = rewrittenChunkCache.keys().next().value;
          if (oldestKey) rewrittenChunkCache.delete(oldestKey);
        }
        rewrittenChunkCache.set(req.originalUrl, {
          buffer: outBuf,
          contentType,
          fetchedAt: Date.now(),
        });
      }

      res.send(outBuf);
      return;
    }

    // Stream binary/media/API responses directly without altering encrypted or binary bytes
    const nodeStream = Readable.fromWeb(upstreamRes.body as unknown as NodeReadableStream);
    nodeStream.on('error', () => {
      if (!res.headersSent) res.status(502);
      res.end();
    });
    nodeStream.pipe(res);
  } catch (err) {
    console.error('Proxy error:', err);
    if (!res.headersSent) {
      res.status(502).send('Upstream connection error. Please refresh.');
    } else {
      res.end();
    }
  }
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`GB STUDY proxy server running on http://0.0.0.0:${PORT}`);
});
