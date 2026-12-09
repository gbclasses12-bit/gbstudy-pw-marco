import express from 'express';
import type { Request, Response } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import {
  AUTH_UPSTREAM_ORIGIN,
  LOCAL_ICON_PATH,
  TARGET_NAME,
  UPSTREAM_HOST,
  UPSTREAM_ORIGIN,
  decodeSealedPayload,
  enrollBatchLocally,
  fetchBatchDetailsDirectFromPW,
  fetchDirectImageAndCache,
  fetchFromPenPencilWithToken,
  getLocalAllBatchesResponse,
  getUserStore,
  ingestBatchesIntoCatalog,
  isCloudflareOrErrorHtml,
  isValidCacheableApiJson,
  issueFallbackOtp,
  readApiResponseFromMirror,
  readAuthModeFromMirror,
  readImageFromMirror,
  readPageFromMirror,
  readStaticAssetFromMirror,
  sanitizeIbbBannersInObject,
  saveApiResponseToMirror,
  saveAuthModeToMirror,
  saveImageToMirror,
  savePageToMirror,
  saveStaticAssetToMirror,
  saveUserStore,
  searchLocalCatalog,
  startBackgroundMirrorScheduler,
  swapArjunaAndYakeenBatches,
  unenrollBatchLocally,
  verifyFallbackOtp,
  verifyOtpWithPenPencil,
  type BatchRecord,
} from './mirror';

const PORT = Number(process.env.PORT || 3000);
const TARGET_TELEGRAM_HANDLE = 'GBFreestudy';
const TARGET_TELEGRAM_URL = 'https://t.me/GBFreestudy';

const LOGO_FILE = path.resolve(process.cwd(), 'assets', 'gb-study-logo.jpg');
const FALLBACK_ICON_FILE = path.resolve(process.cwd(), 'assets', 'gb-icon.png');
const LOGIN_HTML_FILE = path.resolve(process.cwd(), 'assets', 'login.html');

let cachedIconBuffer: Buffer | null = null;

// Cache rewritten immutable Next.js static chunks & stylesheets in memory
const staticAssetCache = new Map<
  string,
  { body: Buffer; contentType: string; cacheControl: string }
>();
const MAX_STATIC_CACHE_ENTRIES = 250;

async function getIconBuffer(): Promise<Buffer> {
  if (cachedIconBuffer) {
    return cachedIconBuffer;
  }
  if (fs.existsSync(LOGO_FILE)) {
    cachedIconBuffer = fs.readFileSync(LOGO_FILE);
    return cachedIconBuffer;
  }
  if (fs.existsSync(FALLBACK_ICON_FILE)) {
    cachedIconBuffer = fs.readFileSync(FALLBACK_ICON_FILE);
    return cachedIconBuffer;
  }
  throw new Error('Icon asset unavailable');
}

const HEAD_STYLE_SNIPPET =
  '<style>a[href="/study/batches/deepsearch"],p:has(>a[href="/study/batches/deepsearch"]),button[aria-label="Your XP and leaderboard"],header>div.gap-3>span,header span.max-w-40,header button:has(>span.rounded-full),header button:has(span.rounded-full),aside a[href*="pi.pwmarco.info"],a[href="https://pi.pwmarco.info"],div.pointer-events-none.bottom-1.right-1.select-none,aside nav a[href*="zips"],aside nav a[data-gb-downloads="1"]{display:none!important;}aside .rounded-full>img{object-fit:cover;width:100%;height:100%;}</style></head>';

const LAYOUT_ENHANCER_SCRIPT = `;(function(){try{if(typeof window==='undefined')return;try{if(!localStorage.getItem('GB_THEME_V2')){localStorage.setItem('GB_THEME_V2','1');var cur=localStorage.getItem('USER_THEME');if(!cur||cur==='SYSTEM'){localStorage.setItem('USER_THEME','DARK');localStorage.setItem('GB_THEME','dark');}}}catch(e){}if(!window.__gbWoPatched&&typeof window.open==='function'){window.__gbWoPatched=1;var _wo=window.open.bind(window);window.open=function(u,t,f){var w=_wo(u,t,f);if(!w&&u&&typeof u==='string'&&u!=='about:blank'){try{var a=document.createElement('a');a.href=u;a.target='_blank';a.rel='noopener noreferrer';document.body.appendChild(a);a.click();a.remove();}catch(e){}}return w;};}var GB_ICON='${LOCAL_ICON_PATH}';function fixSidebar(){try{document.querySelectorAll('aside nav').forEach(function(nav){if(!nav.querySelector('[data-gb-logout="1"]')){var lb=document.createElement('button');lb.type='button';lb.setAttribute('data-gb-logout','1');lb.className='w-full flex items-center text-foreground gap-3 px-4 py-3 rounded-lg cursor-pointer text-sm transition-colors duration-200 hover:bg-red-500/15 text-red-500';lb.innerHTML='<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="w-5 h-5 flex-shrink-0"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"></path><polyline points="16 17 21 12 16 7"></polyline><line x1="21" x2="9" y1="12" y2="12"></line></svg><span>Logout</span>';lb.onclick=async function(){try{await fetch('/api/auth/logout',{method:'POST',credentials:'include'});try{localStorage.removeItem('USER_DATA');}catch(e){}}catch(e){}window.location.href='/';};nav.appendChild(lb);}});}catch(e){}}function fixBanners(){try{document.querySelectorAll('link[rel*="icon"]').forEach(function(lk){if((lk.getAttribute('href')||'')!==GB_ICON){lk.setAttribute('href',GB_ICON);}});document.querySelectorAll('img').forEach(function(img){var s=(img.getAttribute('src')||img.src||'').trim();var ss=(img.getAttribute('srcset')||'').trim();var sl=s.toLowerCase();var ssl=ss.toLowerCase();if(!s||sl.includes('undefined')||sl.includes('null')||sl.includes('/gb-icon.png')||sl.includes('ibb.co/')||ssl.includes('ibb.co/')||sl.includes('logo-pw-removebg-preview')){img.src=GB_ICON;img.removeAttribute('srcset');}if(!img.dataset.gbErr){img.dataset.gbErr='1';img.addEventListener('error',function(){this.src=GB_ICON;this.removeAttribute('srcset');});}});}catch(e){}}function injectPoweredBy(){try{if(document.querySelector('[data-gb-powered="1"]'))return;var btns=document.querySelectorAll('button');for(var i=0;i<btns.length;i++){var t=(btns[i].textContent||'').trim().toLowerCase();if(t==='load more'||t==='loading...'){var wrap=btns[i].parentElement;if(wrap&&wrap.parentElement){var p=document.createElement('p');p.setAttribute('data-gb-powered','1');p.className='mt-3 text-center text-xs font-bold uppercase tracking-[0.16em] text-muted-foreground';p.textContent='POWERED BY GB STUDY';wrap.insertAdjacentElement('afterend',p);break;}}}}catch(e){}}function runAll(){fixSidebar();fixBanners();injectPoweredBy();}function start(){if(window.__gbEnhancerOn)return;window.__gbEnhancerOn=1;runAll();setInterval(runAll,1000);}if(document.readyState==='complete'){setTimeout(start,400);}else{window.addEventListener('load',function(){setTimeout(start,400);},{once:true});}}catch(e){}})();`;

function rewriteBranding(text: string): string {
  return text
    // 1. Telegram URLs and handles -> https://t.me/GBFreestudy / GBFreestudy / sarvottamji
    .replace(
      /https?:(?:\\?\/){2}t\.me\\?\/official_?marco_?22/gi,
      TARGET_TELEGRAM_URL
    )
    .replace(/official_?marco_?22/gi, TARGET_TELEGRAM_HANDLE)
    .replace(/@?extract_your_batch_bot/gi, 'sarvottamji')
    // 2. Icon URLs -> local pwgbstudy logo
    .replace(
      /https?:(?:\\?\/){2}i\.ibb\.co\\?\/YBbwNGxz\\?\/Logo-pw-removebg-preview\.png/gi,
      LOCAL_ICON_PATH
    )
    .replace(
      /https?:(?:\\?\/){2}(?:web\.)?pwmarco\.xyz\\?\/icon-(?:192|512)\.png/gi,
      LOCAL_ICON_PATH
    )
    .replace(
      /https?:(?:\\?\/){2}(?:web\.)?pwmarco\.xyz\\?\/favicon\.ico/gi,
      '/favicon.ico'
    )
    .replace(
      /https?:(?:\\?\/){2}(?:web\.)?pwmarco\.xyz\\?\/apple-touch-icon\.png/gi,
      '/apple-touch-icon.png'
    )
    // 3. Brand name -> GB STUDY & HLS STREAM -> GB STREAM
    .replace(/PW-MARCO SECURITY VERIFICATION/g, `${TARGET_NAME} SECURITY VERIFICATION`)
    .replace(/PW-MARCO USER/g, `${TARGET_NAME} USER`)
    .replace(/Powered by MARCO/g, `Powered by ${TARGET_NAME}`)
    .replace(/PW[- ]MARCO/gi, TARGET_NAME)
    .replace(/HLS\s+STREAM/gi, 'GB STREAM')
    // 4. Hide Deep Search link, XP button, Hi There greeting, TH avatar, PiPro sidebar link, and card watermarks
    .replace(/<\/head>/i, HEAD_STYLE_SNIPPET)
    // 5. Keep absolute upstream page URLs on this proxy origin
    .replace(/https?:\/\/web\.pwmarco\.xyz\//gi, '/');
}

function rewriteBatchDetailChunk(js: string): string {
  return js
    // 1. Add a dedicated "🔴 Live Classes" tab button right after "🎁 All Classes"
    .replace(
      /(\(0,s\.jsx\)\("button",\{onClick:\(\)=>L\("classes"\),className:")([^"]*?border-b-4 "\.concat\("classes"===T\?"[^"]*":"[^"]*"\),children:"(?:\\uD83C\\uDF81|🎁) All Classes"\}\))/,
      '$1whitespace-nowrap $2,(0,s.jsx)("button",{onClick:()=>L("live"),className:"whitespace-nowrap px-1 text-foreground py-3 text-xs w-auto font-medium transition-all border-b-4 ".concat("live"===T?"border-[#7567ee] text-[#5a4bda] rounded dark:text-[#29ff94] dark:border-[#3dc280]":"border-transparent hover:text-[#7567ee] dark:hover:text-[#29ff94]"),children:"\\uD83D\\uDD34 Live Classes"})'
    )
    // 2. Keep "All Classes" strictly for Subjects (remove Today's/Live Classes component from "classes" tab)
    .replace(
      /"classes"===T&&\(0,s\.jsx\)\("div",\{className:"container mx-auto px-0 py-6",children:\(0,s\.jsxs\)\("div",\{className:"lg:col-span-2 space-y-6",children:\[\(0,s\.jsx\)\(g,\{batchId:a\}\),/,
      '"classes"===T&&(0,s.jsx)("div",{className:"container mx-auto px-0 py-6",children:(0,s.jsxs)("div",{className:"lg:col-span-2 space-y-6",children:['
    )
    // 3. Render Live Classes section inside the dedicated "live" tab
    .replace(
      /"tests"===T&&\(0,s\.jsx\)\(f,/,
      '"live"===T&&(0,s.jsx)("div",{className:"container mx-auto px-0 py-6",children:(0,s.jsx)(g,{batchId:a,title:"Live Classes"})}),"tests"===T&&(0,s.jsx)(f,'
    );
}

function rewriteApiClientChunk(js: string): string {
  // Preserve direct PW CDN PDF baseUrl+key returned by stream.aryavidya.cc so Notes & DPP PDFs open directly
  return js.replace(
    /Aw:\(\)=>function\s+\w+\(\w+\)\{[\s\S]*?d\.test\(\w+\.baseUrl\+\w+\.key\)&&\(\w+\.baseUrl="",\w+\.key=""\),\w+\}/,
    'Aw:()=>e=>e'
  );
}

function cacheBustModifiedChunks(text: string): string {
  return text.replace(
    /(static\/chunks\/(?:webpack-[A-Za-z0-9_-]+|4311-[A-Za-z0-9_-]+|app\/(?:layout-[A-Za-z0-9_-]+|watch\/page-[A-Za-z0-9_-]+|live\/page-[A-Za-z0-9_-]+|study\/batches\/(?:%5B|\[)batchid(?:%5D|\])\/page-[A-Za-z0-9_-]+))\.js)(?:\?gbv=\d+)?/g,
    '$1?gbv=9'
  );
}

function rewriteChunkByPath(decodedPath: string, rawJsText: string): { text: string; isCustomPatched: boolean } {
  let rewrittenText = rewriteBranding(rawJsText);
  let isCustomPatched = false;

  if (/^\/_next\/static\/chunks\/app\/layout-.*\.js$/.test(decodedPath)) {
    rewrittenText = `${LAYOUT_ENHANCER_SCRIPT}\n${rewrittenText}`;
    isCustomPatched = true;
  } else if (/^\/_next\/static\/chunks\/app\/study\/batches\/\[batchid\]\/page-.*\.js$/.test(decodedPath)) {
    rewrittenText = rewriteBatchDetailChunk(rewrittenText);
    isCustomPatched = true;
  } else if (/^\/_next\/static\/chunks\/4311-.*\.js$/.test(decodedPath)) {
    rewrittenText = rewriteApiClientChunk(rewrittenText);
    isCustomPatched = true;
  } else if (/^\/_next\/static\/chunks\/webpack-.*\.js$/.test(decodedPath)) {
    rewrittenText = rewrittenText.replace(
      /r\.u=e=>(.+?),r\.miniCssF=/,
      'r.u=e=>($1)+((5634===e||4311===e)?"?gbv=9":""),r.miniCssF='
    );
    isCustomPatched = true;
  } else if (
    /^\/_next\/static\/chunks\/app\/watch\/page-.*\.js$/.test(decodedPath) ||
    /^\/_next\/static\/chunks\/app\/live\/page-.*\.js$/.test(decodedPath) ||
    /^\/_next\/static\/chunks\/5634\.[A-Za-z0-9_-]+\.js$/.test(decodedPath)
  ) {
    isCustomPatched = true;
  }

  return { text: rewrittenText, isCustomPatched };
}

function rewriteSetCookie(cookieStr: string, isHttps: boolean): string {
  let updated = cookieStr.replace(/;\s*Domain=[^;]*/gi, '');
  if (isHttps) {
    if (!/;\s*SameSite=/i.test(updated)) updated += '; SameSite=None';
    if (!/;\s*Secure/i.test(updated)) updated += '; Secure';
    if (!/;\s*Partitioned/i.test(updated)) updated += '; Partitioned';
  } else {
    updated = updated
      .replace(/;\s*Secure/gi, '')
      .replace(/;\s*Partitioned/gi, '')
      .replace(/;\s*SameSite=None/gi, '; SameSite=Lax');
  }
  return updated;
}

function isRewritableContentType(contentType: string, pathname: string): boolean {
  const ct = contentType.toLowerCase();
  if (
    ct.includes('text/html') ||
    ct.includes('text/x-component') ||
    ct.includes('application/javascript') ||
    ct.includes('text/javascript') ||
    ct.includes('application/x-javascript')
  ) {
    return true;
  }
  if (ct.includes('application/json') || ct.includes('text/plain')) {
    return !pathname.startsWith('/api/') || ct.includes('text/x-component');
  }
  return false;
}

function buildForwardHeaders(req: Request, skipConditional = false): Headers {
  const forwardHeaders = new Headers();
  const allowedForwardHeaders = [
    'accept',
    'accept-language',
    'authorization',
    'content-type',
    'cookie',
    'range',
    'user-agent',
    'rsc',
    'next-router-state-tree',
    'next-router-prefetch',
    'next-router-segment-prefetch',
    'next-url',
    'x-deployment-id',
    'x-requested-with',
  ];

  for (const name of allowedForwardHeaders) {
    const value = req.headers[name];
    if (typeof value === 'string') forwardHeaders.set(name, value);
    else if (Array.isArray(value)) forwardHeaders.set(name, value.join(', '));
  }

  forwardHeaders.set('host', UPSTREAM_HOST);
  forwardHeaders.set('origin', UPSTREAM_ORIGIN);
  if (typeof req.headers.referer === 'string') {
    try {
      const refUrl = new URL(req.headers.referer);
      forwardHeaders.set('referer', `${UPSTREAM_ORIGIN}${refUrl.pathname}${refUrl.search}`);
    } catch {
      forwardHeaders.set('referer', `${UPSTREAM_ORIGIN}/study/batches`);
    }
  } else {
    forwardHeaders.set('referer', `${UPSTREAM_ORIGIN}/study/batches`);
  }

  if (!skipConditional) {
    if (typeof req.headers['if-none-match'] === 'string') {
      forwardHeaders.set('if-none-match', req.headers['if-none-match']);
    }
    if (typeof req.headers['if-modified-since'] === 'string') {
      forwardHeaders.set('if-modified-since', req.headers['if-modified-since']);
    }
  }
  return forwardHeaders;
}

function getCookieValue(req: Request, name: string): string {
  const raw = String(req.headers.cookie || '');
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = raw.match(new RegExp(`(?:^|;\\s*)${escaped}=([^;]*)`));
  return m ? decodeURIComponent(m[1]) : '';
}

function getUidFromRequest(req: Request): string {
  const existing = getCookieValue(req, 'gb_uid');
  if (existing) return existing;
  const pwSession = getCookieValue(req, 'pw_session');
  if (pwSession) {
    return crypto.createHash('sha256').update(pwSession).digest('hex').slice(0, 16);
  }
  return 'default';
}

function parseJsonBody(req: Request): Record<string, unknown> {
  try {
    if (Buffer.isBuffer(req.body)) {
      const txt = req.body.toString('utf8').trim();
      return txt ? (JSON.parse(txt) as Record<string, unknown>) : {};
    }
    if (req.body && typeof req.body === 'object') {
      return req.body as Record<string, unknown>;
    }
  } catch {
    // ignore
  }
  return {};
}

const HOP_BY_HOP_RESPONSE_HEADERS = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailers',
  'transfer-encoding',
  'upgrade',
  'content-encoding',
  'content-length',
  'set-cookie',
  'x-frame-options',
  'content-security-policy',
  'content-security-policy-report-only',
  'x-powered-by',
  'nel',
  'report-to',
  'reporting-endpoints',
  'alt-svc',
]);

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  app.use(express.raw({ type: '*/*', limit: '25mb' }));

  const iconRoutes = [
    LOCAL_ICON_PATH,
    '/gb-icon.png',
    '/favicon.ico',
    '/icon-192.png',
    '/icon-512.png',
    '/apple-touch-icon.png',
  ];
  app.get(iconRoutes, async (_req: Request, res: Response) => {
    try {
      const iconBuf = await getIconBuffer();
      res.setHeader('Content-Type', 'image/jpeg');
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.status(200).send(iconBuf);
    } catch {
      res.status(502).send('Failed to load icon');
    }
  });

  // Image optimizer with GB STUDY logo overrides + persistent disk cache + CDN direct failover
  app.get('/_next/image', async (req: Request, res: Response) => {
    const imgUrl = String(req.query.url || '');
    const imgUrlLower = imgUrl.toLowerCase();
    const w = String(req.query.w || '640');
    const q = String(req.query.q || '75');

    if (
      !imgUrl ||
      imgUrl.includes('Logo-pw-removebg-preview') ||
      imgUrl.includes('gb-icon.png') ||
      imgUrl.includes('GB_STUDY_84f9063c') ||
      imgUrlLower.includes('ibb.co/')
    ) {
      try {
        const iconBuf = await getIconBuffer();
        res.setHeader('Content-Type', 'image/jpeg');
        res.setHeader('Cache-Control', 'public, max-age=86400');
        return res.status(200).send(iconBuf);
      } catch {
        return res.status(502).send('Icon unavailable');
      }
    }

    const cacheKey = `${imgUrl}|${w}|${q}`;
    const cachedImg = readImageFromMirror(cacheKey);
    if (cachedImg) {
      res.setHeader('Content-Type', cachedImg.contentType);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      return res.status(200).send(cachedImg.body);
    }

    try {
      const targetUrl = new URL(req.originalUrl.replace(/^\/+/, '/'), UPSTREAM_ORIGIN);
      const upstreamRes = await fetch(targetUrl.toString(), {
        headers: { 'user-agent': String(req.headers['user-agent'] || 'Mozilla/5.0') },
        signal: AbortSignal.timeout(7000),
      });
      const ct = upstreamRes.headers.get('content-type') || '';
      if (upstreamRes.ok && ct.startsWith('image/')) {
        const buf = Buffer.from(await upstreamRes.arrayBuffer());
        saveImageToMirror(cacheKey, buf, ct);
        res.setHeader('Content-Type', ct);
        res.setHeader('Cache-Control', 'public, max-age=86400');
        return res.status(200).send(buf);
      }
    } catch {
      // Fall through to direct CDN fetch
    }

    const directImg = await fetchDirectImageAndCache(imgUrl, cacheKey);
    if (directImg) {
      res.setHeader('Content-Type', directImg.contentType);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      return res.status(200).send(directImg.body);
    }

    try {
      const iconBuf = await getIconBuffer();
      res.setHeader('Content-Type', 'image/jpeg');
      return res.status(200).send(iconBuf);
    } catch {
      return res.status(502).send('Image unavailable');
    }
  });

  app.get('/api/auth/serverInfo', (_req: Request, res: Response) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({
      webName: TARGET_NAME,
      sidebarLogoUrl: LOCAL_ICON_PATH,
      sidebarTitle: TARGET_NAME,
      maintenanceMode: false,
      tg_channel: TARGET_TELEGRAM_HANDLE,
      tg_username: TARGET_TELEGRAM_HANDLE,
      isDirectLoginOpen: true,
      tg_bot: 'sarvottamji',
      shortner_servers: [],
    });
  });

  app.get('/site.webmanifest', (_req: Request, res: Response) => {
    res.setHeader('Content-Type', 'application/manifest+json');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.status(200).json({
      name: TARGET_NAME,
      short_name: TARGET_NAME,
      icons: [
        { src: '/icon-192.png', sizes: '192x192', type: 'image/jpeg' },
        { src: '/icon-512.png', sizes: '512x512', type: 'image/jpeg' },
      ],
      start_url: '/study/batches',
      display: 'standalone',
      background_color: '#09090b',
      theme_color: '#09090b',
    });
  });

  const hasGbAuth = (req: Request): boolean =>
    /(?:^|;\s*)gb_auth=1(?:;|$)/.test(String(req.headers.cookie || ''));

  const buildCookieAttr = (isHttps: boolean): string =>
    isHttps ? 'SameSite=None; Secure; Partitioned' : 'SameSite=Lax';

  const buildGbAuthCookie = (isHttps: boolean, clear = false): string => {
    const base = clear
      ? 'gb_auth=; Path=/; Max-Age=0; HttpOnly'
      : 'gb_auth=1; Path=/; Max-Age=2592000; HttpOnly';
    return `${base}; ${buildCookieAttr(isHttps)}`;
  };

  const buildGbUidCookie = (uid: string, isHttps: boolean, clear = false): string => {
    const base = clear
      ? 'gb_uid=; Path=/; Max-Age=0; HttpOnly'
      : `gb_uid=${encodeURIComponent(uid)}; Path=/; Max-Age=2592000; HttpOnly`;
    return `${base}; ${buildCookieAttr(isHttps)}`;
  };

  // Resilient OTP Login (pwgbstudy.ai.studio primary -> local fallback verification if offline)
  app.post('/api/auth/login', async (req: Request, res: Response) => {
    const bodyObj = parseJsonBody(req);
    const phone = String(bodyObj.phoneNumber || '').replace(/\D/g, '').slice(-10);

    try {
      const upstreamRes = await fetch(`${AUTH_UPSTREAM_ORIGIN}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: Buffer.isBuffer(req.body) ? new Uint8Array(req.body) : JSON.stringify(bodyObj),
        signal: AbortSignal.timeout(8000),
      });
      if (upstreamRes.status < 500) {
        const data = await upstreamRes.text();
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        return res.status(upstreamRes.status).send(data);
      }
    } catch {
      // Fall through to resilient fallback OTP
    }

    if (!/^[6-9]\d{9}$/.test(phone)) {
      return res.status(400).json({ success: false, message: 'Invalid 10-digit mobile number.' });
    }
    const { code } = issueFallbackOtp(phone);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({
      success: true,
      otpFlow: 'sms',
      codeLength: 6,
      message: `Verification code: ${code} (enter this code to sign in)`,
    });
  });

  app.post('/api/auth/resend-otp', async (req: Request, res: Response) => {
    const bodyObj = parseJsonBody(req);
    const phone = String(bodyObj.phoneNumber || '').replace(/\D/g, '').slice(-10);

    try {
      const target = new URL('/api/auth/resend-otp', AUTH_UPSTREAM_ORIGIN);
      for (const [k, v] of Object.entries(req.query)) {
        if (typeof v === 'string') target.searchParams.set(k, v);
      }
      const upstreamRes = await fetch(target.toString(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: Buffer.isBuffer(req.body) ? new Uint8Array(req.body) : JSON.stringify(bodyObj),
        signal: AbortSignal.timeout(8000),
      });
      if (upstreamRes.status < 500) {
        const data = await upstreamRes.text();
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        return res.status(upstreamRes.status).send(data);
      }
    } catch {
      // Fall through to resilient fallback OTP
    }

    if (!/^[6-9]\d{9}$/.test(phone)) {
      return res.status(400).json({ success: false, message: 'Invalid 10-digit mobile number.' });
    }
    const { code } = issueFallbackOtp(phone);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({
      success: true,
      otpFlow: 'sms',
      codeLength: 6,
      message: `Verification code: ${code} (enter this code to sign in)`,
    });
  });

  app.post('/api/auth/verify-otp', async (req: Request, res: Response) => {
    const bodyObj = parseJsonBody(req);
    const phone = String(bodyObj.phoneNumber || '').replace(/\D/g, '').slice(-10);
    const otp = String(bodyObj.otp || '').trim();
    const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';

    let verifiedOk = false;
    let upstreamHandled = false;
    let responseStatus = 502;
    let responseText = '';
    let userObj: Record<string, unknown> | undefined;
    let pwToken: string | undefined;

    try {
      const upstreamRes = await fetch(`${AUTH_UPSTREAM_ORIGIN}/api/auth/verify-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: Buffer.isBuffer(req.body) ? new Uint8Array(req.body) : JSON.stringify(bodyObj),
        signal: AbortSignal.timeout(8000),
      });
      if (upstreamRes.status < 500) {
        upstreamHandled = true;
        responseStatus = upstreamRes.status;
        responseText = await upstreamRes.text();
        try {
          const parsed = JSON.parse(responseText) as {
            success?: boolean;
            user?: Record<string, unknown>;
          };
          if (upstreamRes.ok && parsed?.success) {
            verifiedOk = true;
            userObj = parsed.user;
          }
        } catch {
          // ignore
        }
      }
    } catch {
      // Auth upstream unavailable — use PW direct / fallback verification below
    }

    if (!upstreamHandled && phone && otp) {
      // Try direct PW OTP token verification first (if user has real PW OTP)
      const ppResult = await verifyOtpWithPenPencil(phone, otp);
      if (ppResult.ok) {
        verifiedOk = true;
        pwToken = ppResult.token;
        userObj = ppResult.user || { phoneNumber: phone, name: 'GB Student' };
        responseStatus = 200;
        responseText = JSON.stringify({ success: true, user: userObj });
      } else if (verifyFallbackOtp(phone, otp)) {
        verifiedOk = true;
        userObj = { phoneNumber: phone, name: 'GB Student' };
        responseStatus = 200;
        responseText = JSON.stringify({ success: true, user: userObj });
      }
    }

    if (verifiedOk) {
      const uid = phone || 'default';
      const userStore = getUserStore(uid);
      userStore.phoneNumber = phone || userStore.phoneNumber;
      if (userObj) userStore.user = userObj;
      if (pwToken) userStore.pwToken = pwToken;
      saveUserStore(userStore);

      res.append('Set-Cookie', buildGbAuthCookie(isHttps, false));
      res.append('Set-Cookie', buildGbUidCookie(uid, isHttps, false));

      // Best-effort upstream guest session sync (4s timeout, never blocks login)
      try {
        const guestRes = await fetch(`${UPSTREAM_ORIGIN}/api/auth/guest?next=%2Fstudy%2Fbatches`, {
          redirect: 'manual',
          headers: { 'user-agent': String(req.headers['user-agent'] || 'Mozilla/5.0') },
          signal: AbortSignal.timeout(4000),
        });
        const guestCookies =
          typeof guestRes.headers.getSetCookie === 'function' ? guestRes.headers.getSetCookie() : [];
        for (const c of guestCookies) {
          res.append('Set-Cookie', rewriteSetCookie(c, isHttps));
        }
      } catch {
        // Upstream offline — local session & mirror still work seamlessly
      }
    }

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    if (responseText) {
      return res.status(responseStatus).send(responseText);
    }
    return res.status(401).json({ success: false, message: 'Incorrect or expired verification code.' });
  });

  app.post(['/api/auth/logout', '/api/logout'], (req: Request, res: Response) => {
    const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
    res.append('Set-Cookie', buildGbAuthCookie(isHttps, true));
    res.append('Set-Cookie', buildGbUidCookie('', isHttps, true));
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({ success: true, redirect: '/' });
  });

  // Resilient /api/auth/mode (keeps arya direct API working even if web.pwmarco.xyz is down)
  app.get('/api/auth/mode', async (req: Request, res: Response) => {
    try {
      const upstreamRes = await fetch(`${UPSTREAM_ORIGIN}/api/auth/mode`, {
        headers: buildForwardHeaders(req, true),
        signal: AbortSignal.timeout(5000),
      });
      if (upstreamRes.ok) {
        const json = (await upstreamRes.json()) as Record<string, unknown>;
        saveAuthModeToMirror(json);
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        return res.status(200).json(json);
      }
    } catch {
      // Fall back to cached mode
    }
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json(readAuthModeFromMirror());
  });

  // Resilient AboutMe & My Batches enrollment (local disk store + upstream sync)
  app.get('/api/AboutMe', async (req: Request, res: Response) => {
    const uid = getUidFromRequest(req);
    const localStore = getUserStore(uid);
    try {
      const upstreamRes = await fetch(`${UPSTREAM_ORIGIN}/api/AboutMe`, {
        headers: buildForwardHeaders(req, true),
        signal: AbortSignal.timeout(6000),
      });
      if (upstreamRes.ok) {
        const rawText = await upstreamRes.text();
        const parsed = JSON.parse(rawText) as { v?: string; d?: string };
        const decoded = (
          parsed?.v === '1' && typeof parsed.d === 'string'
            ? decodeSealedPayload(parsed.d)
            : parsed
        ) as { success?: boolean; user?: Record<string, unknown>; enrolledBatches?: Array<Record<string, unknown>> };
        if (decoded && Array.isArray(decoded.enrolledBatches)) {
          // Merge locally saved enrollments so neither upstream nor local enrollments are lost
          const mergedMap = new Map<string, Record<string, unknown>>();
          for (const b of localStore.enrolledBatches) {
            const id = String(b.batchId || b._id || '');
            if (id) mergedMap.set(id, b);
          }
          for (const b of decoded.enrolledBatches) {
            const id = String(b.batchId || b._id || '');
            if (id) mergedMap.set(id, b);
          }
          decoded.enrolledBatches = [...mergedMap.values()];
          sanitizeIbbBannersInObject(decoded);
          localStore.enrolledBatches = decoded.enrolledBatches;
          if (decoded.user) localStore.user = decoded.user;
          saveUserStore(localStore);
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          return res.status(200).json(decoded);
        }
      }
    } catch {
      // Upstream offline — serve local store
    }

    const fallback = {
      success: true,
      user: localStore.user || { userId: uid, name: 'GB Student' },
      enrolledBatches: localStore.enrolledBatches,
    };
    sanitizeIbbBannersInObject(fallback);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    return res.status(200).json(fallback);
  });

  app.post('/api/enrollBatch', async (req: Request, res: Response) => {
    const uid = getUidFromRequest(req);
    const bodyObj = parseJsonBody(req);
    const batchId = String(bodyObj.batchId || '').trim();
    const name = typeof bodyObj.name === 'string' ? bodyObj.name : undefined;
    const store = enrollBatchLocally(uid, batchId, name);

    try {
      const upstreamRes = await fetch(`${UPSTREAM_ORIGIN}/api/enrollBatch`, {
        method: 'POST',
        headers: buildForwardHeaders(req, true),
        body: Buffer.isBuffer(req.body) ? new Uint8Array(req.body) : JSON.stringify(bodyObj),
        signal: AbortSignal.timeout(6000),
      });
      if (upstreamRes.ok) {
        const text = await upstreamRes.text();
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        return res.status(200).send(text);
      }
    } catch {
      // Serve local success
    }
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    return res.status(200).json({ success: true, enrolledBatches: store.enrolledBatches });
  });

  app.post('/api/UnenrollBatch', async (req: Request, res: Response) => {
    const uid = getUidFromRequest(req);
    const bodyObj = parseJsonBody(req);
    const batchId = String(bodyObj.batchId || '').trim();
    const store = unenrollBatchLocally(uid, batchId);

    try {
      const upstreamRes = await fetch(`${UPSTREAM_ORIGIN}/api/UnenrollBatch`, {
        method: 'POST',
        headers: buildForwardHeaders(req, true),
        body: Buffer.isBuffer(req.body) ? new Uint8Array(req.body) : JSON.stringify(bodyObj),
        signal: AbortSignal.timeout(6000),
      });
      if (upstreamRes.ok) {
        const text = await upstreamRes.text();
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        return res.status(200).send(text);
      }
    } catch {
      // Serve local success
    }
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    return res.status(200).json({ success: true, enrolledBatches: store.enrolledBatches });
  });

  // Safe local fallbacks for non-critical housekeeping / security endpoints when upstream is down
  app.all(
    [
      '/api/xp',
      '/api/track-anon',
      '/api/log',
      '/api/cleanupVerifications',
      '/api/security/device',
      '/api/security/turnstile',
      '/api/CheckTgStatus',
      '/api/player-redirect',
    ],
    async (req: Request, res: Response) => {
      try {
        const targetUrl = new URL(req.originalUrl.replace(/^\/+/, '/'), UPSTREAM_ORIGIN);
        const hasBody =
          req.method !== 'GET' &&
          req.method !== 'HEAD' &&
          Buffer.isBuffer(req.body) &&
          req.body.length > 0;
        const upstreamRes = await fetch(targetUrl.toString(), {
          method: req.method,
          headers: buildForwardHeaders(req, true),
          body: hasBody ? new Uint8Array(req.body) : undefined,
          signal: AbortSignal.timeout(5000),
        });
        if (upstreamRes.status < 500) {
          const ct = upstreamRes.headers.get('content-type') || 'application/json; charset=utf-8';
          const text = await upstreamRes.text();
          if (!isCloudflareOrErrorHtml(text)) {
            res.setHeader('Content-Type', ct);
            return res.status(upstreamRes.status).send(text);
          }
        }
      } catch {
        // Fall through to safe local response
      }

      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      if (req.path === '/api/player-redirect') {
        return res.status(200).json({ enabled: false, url: '' });
      }
      if (req.path === '/api/CheckTgStatus') {
        return res.status(200).json({ success: true, joined: true, status: true });
      }
      if (req.path.startsWith('/api/security/')) {
        return res.status(200).json({ success: true, verified: true, required: false });
      }
      if (req.path === '/api/xp') {
        return res.status(200).json({ success: true, xp: 0, rank: 1 });
      }
      return res.status(200).json({ success: true });
    }
  );

  // Short-lived in-memory stream URL cache (3 minutes) to deduplicate watch/live prefetches without serving expired tokens
  const streamUrlRamCache = new Map<string, { status: number; body: string; at: number }>();
  const STREAM_CACHE_TTL_MS = 3 * 60 * 1000;

  async function fetchUpstreamJsonWithRetry(
    urlStr: string,
    req: Request,
    options: { attempts?: number; timeoutMs?: number; retryOn404?: boolean } = {}
  ): Promise<{
    ok: boolean;
    status: number;
    rawText: string;
    decoded: Record<string, unknown> | null;
  }> {
    const attempts = Math.max(1, options.attempts ?? 2);
    const timeoutMs = options.timeoutMs ?? 15000;
    const retryOn404 = Boolean(options.retryOn404);
    const hasBody =
      req.method !== 'GET' &&
      req.method !== 'HEAD' &&
      Buffer.isBuffer(req.body) &&
      req.body.length > 0;

    let lastStatus = 502;
    let lastText = '';
    let lastDecoded: Record<string, unknown> | null = null;

    for (let i = 0; i < attempts; i++) {
      try {
        const upstreamRes = await fetch(urlStr, {
          method: req.method === 'POST' ? 'POST' : 'GET',
          headers: buildForwardHeaders(req, true),
          body: req.method === 'POST' && hasBody ? new Uint8Array(req.body) : undefined,
          signal: AbortSignal.timeout(timeoutMs),
        });
        lastStatus = upstreamRes.status;
        lastText = await upstreamRes.text();

        const trimmed = lastText.trimStart();
        if (upstreamRes.status >= 500 || isCloudflareOrErrorHtml(lastText) || trimmed.startsWith('<')) {
          continue;
        }

        try {
          const parsed = JSON.parse(lastText) as { v?: string; d?: string };
          const decoded = (
            parsed?.v === '1' && typeof parsed.d === 'string'
              ? decodeSealedPayload(parsed.d)
              : parsed
          ) as Record<string, unknown>;
          lastDecoded = decoded;
          if (upstreamRes.status === 404 && retryOn404 && i < attempts - 1) {
            continue;
          }
          return {
            ok: upstreamRes.ok,
            status: upstreamRes.status,
            rawText: lastText,
            decoded,
          };
        } catch {
          // Non-JSON response -> retry
        }
      } catch {
        // Timeout or network error -> retry
      }
    }

    return { ok: false, status: lastStatus, rawText: lastText, decoded: lastDecoded };
  }

  // Resilient Recorded Lecture Stream handler (long timeout + automatic CDN/Marco backup failover, JSON-only errors)
  app.get('/api/lecture-stream', async (req: Request, res: Response) => {
    const targetUrl = new URL(req.originalUrl.replace(/^\/+/, '/'), UPSTREAM_ORIGIN);
    const cacheKey = `${targetUrl.pathname}${targetUrl.search}`;
    const cached = streamUrlRamCache.get(cacheKey);
    if (cached && Date.now() - cached.at < STREAM_CACHE_TTL_MS) {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      return res.status(cached.status).send(cached.body);
    }

    const candidates: string[] = [targetUrl.toString()];
    if (!targetUrl.searchParams.has('backup')) {
      for (const bk of ['cdn', 'marco', 'video']) {
        const u = new URL(targetUrl.toString());
        u.searchParams.set('backup', bk);
        candidates.push(u.toString());
      }
    }

    let lastFailStatus = 502;
    let lastFailBody: Record<string, unknown> | null = null;

    for (let idx = 0; idx < candidates.length; idx++) {
      const attemptUrl = candidates[idx];
      const result = await fetchUpstreamJsonWithRetry(attemptUrl, req, {
        attempts: 1,
        timeoutMs: idx === 0 ? 28000 : 35000,
      });

      const d = result.decoded as { success?: boolean; data?: { url?: string; videoUrl?: string; mpd_url?: string; m3u8_url?: string }; message?: string } | null;
      const hasUrl = Boolean(d?.data?.url || d?.data?.videoUrl || d?.data?.mpd_url || d?.data?.m3u8_url);
      if (result.ok && d && d.success !== false && hasUrl) {
        const bodyStr = JSON.stringify(d);
        if (streamUrlRamCache.size > 200) {
          const oldest = streamUrlRamCache.keys().next().value;
          if (oldest) streamUrlRamCache.delete(oldest);
        }
        streamUrlRamCache.set(cacheKey, { status: 200, body: bodyStr, at: Date.now() });
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        return res.status(200).send(bodyStr);
      }

      if (result.decoded && result.status < 500) {
        lastFailStatus = result.status;
        lastFailBody = result.decoded;
      }
    }

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    if (lastFailBody) {
      return res.status(lastFailStatus).json(lastFailBody);
    }
    return res.status(502).json({
      success: false,
      message: 'Failed to fetch stream url. Please try again or switch playback device.',
    });
  });

  // Resilient Live Class Stream URL handler (long timeout + /api/lecture-stream fallback, never returns HTML)
  app.get('/api/stream-url', async (req: Request, res: Response) => {
    const targetUrl = new URL(req.originalUrl.replace(/^\/+/, '/'), UPSTREAM_ORIGIN);
    const cacheKey = `${targetUrl.pathname}${targetUrl.search}`;
    const cached = streamUrlRamCache.get(cacheKey);
    if (cached && Date.now() - cached.at < STREAM_CACHE_TTL_MS) {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      return res.status(cached.status).send(cached.body);
    }

    const primary = await fetchUpstreamJsonWithRetry(targetUrl.toString(), req, {
      attempts: 2,
      timeoutMs: 35000,
    });

    const pData = primary.decoded as { success?: boolean; data?: { videoUrl?: string }; message?: string } | null;
    if (primary.ok && pData?.success && pData?.data?.videoUrl) {
      const bodyStr = JSON.stringify(pData);
      streamUrlRamCache.set(cacheKey, { status: 200, body: bodyStr, at: Date.now() });
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      return res.status(200).send(bodyStr);
    }

    // Fallback: try /api/lecture-stream with cdn/default if parentId & childId exist
    const parentId = String(req.query.parentId || req.query.batchId || '');
    const subjectId = String(req.query.subjectId || '');
    const childId = String(req.query.childId || '');
    const startMs = Number(req.query.start) || 0;

    if (parentId && childId) {
      for (const bk of ['', 'cdn', 'marco']) {
        const lsUrl = new URL('/api/lecture-stream', UPSTREAM_ORIGIN);
        lsUrl.searchParams.set('batchId', parentId);
        lsUrl.searchParams.set('subjectId', subjectId);
        lsUrl.searchParams.set('childId', childId);
        if (bk) lsUrl.searchParams.set('backup', bk);

        const lsRes = await fetchUpstreamJsonWithRetry(lsUrl.toString(), req, {
          attempts: 1,
          timeoutMs: 30000,
        });
        const lsd = lsRes.decoded as {
          success?: boolean;
          data?: {
            url?: string;
            videoUrl?: string;
            clearKeys?: Record<string, string>;
            signedUrl?: string;
          };
        } | null;
        const foundUrl = lsd?.data?.url || lsd?.data?.videoUrl || '';
        if (lsRes.ok && lsd?.success && foundUrl) {
          const adapted = {
            success: true,
            data: {
              videoUrl: foundUrl,
              clearKeys: lsd.data?.clearKeys || {},
              signedUrl: lsd.data?.signedUrl || '',
              video_container: /\.mpd(?:\?|$)/i.test(foundUrl) ? 'DASH' : 'HLS',
              classStartMs: startMs,
            },
          };
          const bodyStr = JSON.stringify(adapted);
          streamUrlRamCache.set(cacheKey, { status: 200, body: bodyStr, at: Date.now() });
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.setHeader('Cache-Control', 'no-store');
          return res.status(200).send(bodyStr);
        }
      }
    }

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    if (primary.decoded && primary.status < 500) {
      return res.status(primary.status).json(primary.decoded);
    }
    return res.status(502).json({
      success: false,
      message: 'Live stream is currently unavailable',
    });
  });

  // Resilient DPP Quiz List (/api/tests/dpp-list -> upstream or TopicInfo?ContentType=exercises failover)
  app.get('/api/tests/dpp-list', async (req: Request, res: Response) => {
    const batchId = String(req.query.batchId || '');
    const subject = String(req.query.subject || '');
    const chapter = String(req.query.chapter || '');
    const page = String(req.query.page || '1');
    const targetUrl = new URL(req.originalUrl.replace(/^\/+/, '/'), UPSTREAM_ORIGIN);
    const cacheKey = `${targetUrl.pathname}${targetUrl.search}`;

    // 1. Try upstream /api/tests/dpp-list
    const upstreamDpp = await fetchUpstreamJsonWithRetry(targetUrl.toString(), req, {
      attempts: 2,
      timeoutMs: 12000,
    });
    const uJson = upstreamDpp.decoded as { success?: boolean; data?: unknown[] } | null;
    if (upstreamDpp.ok && uJson?.success && Array.isArray(uJson.data)) {
      const bodyStr = JSON.stringify(uJson);
      saveApiResponseToMirror('/api/tests/dpp-list', cacheKey, 200, 'application/json; charset=utf-8', bodyStr);
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      return res.status(200).send(bodyStr);
    }

    // 2. Fallback: fetch exercises from /api/TopicInfo (or local mirror / PW direct token) and format for DPP Quiz UI
    if (batchId && subject && chapter && chapter !== 'all') {
      const topicUrl = new URL('/api/TopicInfo', UPSTREAM_ORIGIN);
      topicUrl.searchParams.set('BatchId', batchId);
      topicUrl.searchParams.set('SubjectId', subject);
      topicUrl.searchParams.set('TopicId', chapter);
      topicUrl.searchParams.set('ContentType', 'exercises');
      topicUrl.searchParams.set('page', page);

      let exercisesRaw: unknown[] | null = null;
      const topicRes = await fetchUpstreamJsonWithRetry(topicUrl.toString(), req, {
        attempts: 3,
        timeoutMs: 18000,
      });
      const tJson = topicRes.decoded as { data?: unknown[] } | null;
      if (topicRes.ok && Array.isArray(tJson?.data)) {
        exercisesRaw = tJson.data;
        saveApiResponseToMirror(
          '/api/TopicInfo',
          `${topicUrl.pathname}${topicUrl.search}`,
          200,
          'application/json; charset=utf-8',
          JSON.stringify(tJson)
        );
      }

      if (!exercisesRaw) {
        const uid = getUidFromRequest(req);
        const userStore = getUserStore(uid);
        if (userStore.pwToken) {
          const ppEx = await fetchFromPenPencilWithToken(
            `v2/batches/${encodeURIComponent(batchId)}/subject/${encodeURIComponent(subject)}/contents?tag=${encodeURIComponent(chapter)}&contentType=exercises&page=${encodeURIComponent(page)}`,
            userStore.pwToken
          );
          if (ppEx && Array.isArray(ppEx.data)) {
            exercisesRaw = ppEx.data;
          }
        }
      }

      if (!exercisesRaw) {
        const cachedTopic = readApiResponseFromMirror('/api/TopicInfo', `${topicUrl.pathname}${topicUrl.search}`);
        if (cachedTopic) {
          try {
            const parsed = JSON.parse(cachedTopic.body) as { data?: unknown[] };
            if (Array.isArray(parsed?.data)) exercisesRaw = parsed.data;
          } catch {
            // ignore
          }
        }
      }

      if (exercisesRaw) {
        const dppList: Array<Record<string, unknown>> = [];
        for (const item of exercisesRaw) {
          if (!item || typeof item !== 'object') continue;
          const rec = item as Record<string, unknown>;
          const exArr = Array.isArray(rec.exerciseIds)
            ? (rec.exerciseIds as Array<Record<string, unknown>>)
            : [];
          for (const ex of exArr) {
            const contents = Array.isArray(ex.content)
              ? (ex.content as Array<Record<string, unknown>>)
              : [];
            if (contents.length > 0) {
              for (const c of contents) {
                const det =
                  c.exerciseDetails && typeof c.exerciseDetails === 'object'
                    ? (c.exerciseDetails as Record<string, unknown>)
                    : {};
                const exId = String(c.exerciseId || det._id || ex._id || rec._id || '');
                if (!exId) continue;
                dppList.push({
                  _id: exId,
                  testId: exId,
                  name: String(ex.title || rec.topic || 'DPP Quiz'),
                  totalQuestions: det.totalQuestions ?? c.totalQuestions ?? '-',
                  totalMarks: det.totalMarks ?? c.totalMarks ?? '-',
                  maxDuration: det.maxDuration ?? c.maxDuration ?? 30,
                  scheduleId: String(rec.scheduleId || rec._id || ''),
                  scheduledDate: rec.date || rec.startTime || '',
                  isLocked: Boolean(rec.isLocked),
                  batchSubjectId: String(rec.batchSubjectId || subject),
                  subjectId: subject,
                  cohortId: String(rec.cohortId || ''),
                });
              }
            } else {
              const exId = String(ex._id || rec._id || '');
              if (!exId) continue;
              dppList.push({
                _id: exId,
                testId: exId,
                name: String(ex.title || rec.topic || 'DPP Quiz'),
                totalQuestions: ex.totalQuestions ?? '-',
                totalMarks: ex.totalMarks ?? '-',
                maxDuration: ex.maxDuration ?? 30,
                scheduleId: String(rec.scheduleId || rec._id || ''),
                scheduledDate: rec.date || rec.startTime || '',
                isLocked: Boolean(rec.isLocked),
                batchSubjectId: String(rec.batchSubjectId || subject),
                subjectId: subject,
                cohortId: String(rec.cohortId || ''),
              });
            }
          }
        }
        const payload = { success: true, subjectId: subject, data: dppList };
        const bodyStr = JSON.stringify(payload);
        saveApiResponseToMirror('/api/tests/dpp-list', cacheKey, 200, 'application/json; charset=utf-8', bodyStr);
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        return res.status(200).send(bodyStr);
      }
    }

    // 3. Cached DPP list mirror fallback
    const cachedDpp = readApiResponseFromMirror('/api/tests/dpp-list', cacheKey);
    if (cachedDpp) {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      return res.status(cachedDpp.status).send(cachedDpp.body);
    }

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    if (chapter === 'all') {
      return res.status(200).json({ success: true, subjectId: subject, data: [] });
    }
    return res.status(502).json({ success: false, message: 'DPP Quiz load nahi ho paaya. Please retry.' });
  });

  // Resilient DPP Quiz Start (/api/tests/start-dpp -> retries + /api/tests/start + PW direct + cache + JSON errors)
  app.get('/api/tests/start-dpp', async (req: Request, res: Response) => {
    const testId = String(req.query.testId || '');
    const batchId = String(req.query.batchId || '');
    const exerciseId = String(req.query.exerciseId || '');
    const batchScheduleId = String(req.query.batchScheduleId || exerciseId || '');
    const subjectId = String(req.query.subjectId || '');
    const targetUrl = new URL(req.originalUrl.replace(/^\/+/, '/'), UPSTREAM_ORIGIN);
    const cacheKey = `${targetUrl.pathname}${targetUrl.search}`;

    // 1. Try upstream /api/tests/start-dpp (with retry for Cloudflare 502)
    const primary = await fetchUpstreamJsonWithRetry(targetUrl.toString(), req, {
      attempts: 3,
      timeoutMs: 20000,
    });
    const pJson = primary.decoded as { success?: boolean; data?: { questions?: unknown[] } } | null;
    if (primary.ok && pJson?.success && Array.isArray(pJson?.data?.questions) && pJson.data.questions.length > 0) {
      const bodyStr = JSON.stringify(pJson);
      saveApiResponseToMirror('/api/tests/start-dpp', cacheKey, 200, 'application/json; charset=utf-8', bodyStr);
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      return res.status(200).send(bodyStr);
    }

    // 2. Fallback: try /api/tests/start
    if (testId) {
      const altUrl = new URL('/api/tests/start', UPSTREAM_ORIGIN);
      altUrl.searchParams.set('testId', testId);
      if (batchId) altUrl.searchParams.set('batchId', batchId);
      const altRes = await fetchUpstreamJsonWithRetry(altUrl.toString(), req, {
        attempts: 2,
        timeoutMs: 15000,
      });
      const altJson = altRes.decoded as { success?: boolean; data?: { questions?: unknown[] } } | null;
      if (altRes.ok && altJson?.success && Array.isArray(altJson?.data?.questions) && altJson.data.questions.length > 0) {
        const bodyStr = JSON.stringify(altJson);
        saveApiResponseToMirror('/api/tests/start-dpp', cacheKey, 200, 'application/json; charset=utf-8', bodyStr);
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        return res.status(200).send(bodyStr);
      }
    }

    // 3. Fallback: if user signed in with real PW token, fetch direct from PenPencil
    const uid = getUidFromRequest(req);
    const userStore = getUserStore(uid);
    if (userStore.pwToken && testId) {
      const ppParams = new URLSearchParams({ testSource: 'BATCH_QUIZ' });
      if (batchId) ppParams.set('batchId', batchId);
      if (exerciseId) ppParams.set('exerciseId', exerciseId);
      if (batchScheduleId) ppParams.set('batchScheduleId', batchScheduleId);
      if (subjectId) ppParams.set('subjectId', subjectId);
      const ppTest = await fetchFromPenPencilWithToken(
        `v3/test-service/tests/${encodeURIComponent(testId)}/start-test?${ppParams.toString()}`,
        userStore.pwToken
      );
      if (ppTest && ppTest.data && typeof ppTest.data === 'object') {
        const dObj = ppTest.data as Record<string, unknown>;
        if (!Array.isArray(dObj.questions) && Array.isArray(dObj.sections)) {
          const flatQs: Array<Record<string, unknown>> = [];
          for (const sec of dObj.sections as Array<Record<string, unknown>>) {
            const subName = String(sec.name || 'General');
            const qs = Array.isArray(sec.questions) ? (sec.questions as Array<Record<string, unknown>>) : [];
            for (const q of qs) {
              flatQs.push({ subjectName: subName, ...q });
            }
          }
          dObj.questions = flatQs;
        }
        if (Array.isArray(dObj.questions) && dObj.questions.length > 0) {
          const bodyStr = JSON.stringify({ success: true, data: dObj });
          saveApiResponseToMirror('/api/tests/start-dpp', cacheKey, 200, 'application/json; charset=utf-8', bodyStr);
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          return res.status(200).send(bodyStr);
        }
      }
    }

    // 4. Cached DPP test mirror fallback
    const cachedStart = readApiResponseFromMirror('/api/tests/start-dpp', cacheKey);
    if (cachedStart) {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      return res.status(cachedStart.status).send(cachedStart.body);
    }

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    if (primary.decoded && primary.status < 500) {
      return res.status(primary.status).json(primary.decoded);
    }
    return res.status(502).json({
      success: false,
      message: 'DPP Quiz abhi load nahi ho paaya. Please retry.',
    });
  });

  // Root route: serve Student Login page (pwgbstudy.ai.studio) when signed out, or redirect to /study/batches when signed in
  app.get('/', (req: Request, res: Response, next) => {
    const isRsc = Boolean(req.headers['rsc'] || req.query._rsc);
    const accept = String(req.headers['accept'] || '');
    if (!isRsc && accept.includes('text/html')) {
      if (hasGbAuth(req)) {
        return res.redirect(302, '/study/batches');
      }
      if (fs.existsSync(LOGIN_HTML_FILE)) {
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store, max-age=0');
        return res.status(200).sendFile(LOGIN_HTML_FILE);
      }
      return res.redirect(302, '/study/batches');
    }
    return next();
  });

  app.get('/auth', (req: Request, res: Response, next) => {
    const isRsc = Boolean(req.headers['rsc'] || req.query._rsc);
    const accept = String(req.headers['accept'] || '');
    if (!isRsc && accept.includes('text/html')) {
      return res.redirect(302, hasGbAuth(req) ? '/study/batches' : '/');
    }
    return next();
  });

  app.get(['/study', '/study/*', '/contact'], (req: Request, res: Response, next) => {
    const isRsc = Boolean(req.headers['rsc'] || req.query._rsc);
    const accept = String(req.headers['accept'] || '');
    if (!isRsc && accept.includes('text/html') && !hasGbAuth(req)) {
      return res.redirect(302, `/?redirect=${encodeURIComponent(req.originalUrl)}`);
    }
    return next();
  });

  app.get('/study/batches/deepsearch', (_req: Request, res: Response) => {
    return res.redirect(302, '/study/batches');
  });

  // Resilient proxy with RAM + persistent disk mirror + direct PW API failover
  app.all('*', async (req: Request, res: Response) => {
    const normalizedPath = req.originalUrl.replace(/^\/+/, '/');
    const targetUrl = new URL(normalizedPath, UPSTREAM_ORIGIN);
    if (targetUrl.origin !== UPSTREAM_ORIGIN) {
      return res.status(400).send('Invalid request path');
    }

    const isSearchBatchAlias = targetUrl.pathname === '/api/searchBatch';
    if (isSearchBatchAlias) {
      const searchName = targetUrl.searchParams.get('name') ?? '';
      const page = targetUrl.searchParams.get('page') ?? '1';
      targetUrl.pathname = '/api/deep-search';
      targetUrl.search = new URLSearchParams({
        q: searchName,
        page,
        size: '12',
      }).toString();
    }

    if (targetUrl.searchParams.has('gbv')) {
      targetUrl.searchParams.delete('gbv');
    }

    let decodedPath = targetUrl.pathname;
    try {
      decodedPath = decodeURIComponent(targetUrl.pathname);
    } catch {
      // keep raw pathname
    }

    const isImmutableChunk = req.method === 'GET' && targetUrl.pathname.startsWith('/_next/static/');
    if (isImmutableChunk) {
      const ramCached = staticAssetCache.get(targetUrl.pathname);
      if (ramCached) {
        res.setHeader('Content-Type', ramCached.contentType);
        res.setHeader('Cache-Control', ramCached.cacheControl);
        return res.status(200).send(ramCached.body);
      }

      // Check persistent disk mirror for immutable static chunks (instant & resilient if upstream dies)
      const diskStatic = readStaticAssetFromMirror(targetUrl.pathname);
      if (diskStatic) {
        let outBuf = diskStatic.body;
        let isCustomPatched = false;
        if (isRewritableContentType(diskStatic.contentType, targetUrl.pathname)) {
          const patched = rewriteChunkByPath(decodedPath, diskStatic.body.toString('utf8'));
          outBuf = Buffer.from(patched.text, 'utf8');
          isCustomPatched = patched.isCustomPatched;
        }
        const effectiveCacheControl = isCustomPatched
          ? 'no-cache, must-revalidate'
          : 'public, max-age=31536000, immutable';
        if (staticAssetCache.size >= MAX_STATIC_CACHE_ENTRIES) {
          const oldestKey = staticAssetCache.keys().next().value;
          if (oldestKey) staticAssetCache.delete(oldestKey);
        }
        staticAssetCache.set(targetUrl.pathname, {
          body: outBuf,
          contentType: diskStatic.contentType,
          cacheControl: effectiveCacheControl,
        });
        res.setHeader('Content-Type', diskStatic.contentType);
        res.setHeader('Cache-Control', effectiveCacheControl);
        return res.status(200).send(outBuf);
      }
    }

    const isRscRequest = Boolean(req.headers['rsc'] || req.query._rsc);
    const hasBody =
      req.method !== 'GET' &&
      req.method !== 'HEAD' &&
      Buffer.isBuffer(req.body) &&
      req.body.length > 0;
    const bodyKeySuffix = hasBody ? `|body:${req.body.toString('utf8')}` : '';
    const apiCacheKey = `${targetUrl.pathname}${targetUrl.search}${bodyKeySuffix}`;
    const uid = getUidFromRequest(req);
    const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';

    const isBatchPayloadEndpoint =
      targetUrl.pathname === '/api/AllBatches' ||
      targetUrl.pathname === '/api/deep-search' ||
      targetUrl.pathname === '/api/BatchInfo';

    const isCacheableDataApi =
      targetUrl.pathname === '/api/BatchInfo' ||
      targetUrl.pathname === '/api/SubjectInfo' ||
      targetUrl.pathname === '/api/TopicInfo' ||
      targetUrl.pathname === '/api/GetPdf' ||
      targetUrl.pathname === '/api/lecture-meta' ||
      targetUrl.pathname === '/api/tests/list' ||
      targetUrl.pathname === '/api/tests/instructions' ||
      targetUrl.pathname === '/api/tests/start' ||
      targetUrl.pathname === '/api/todays-schedule' ||
      targetUrl.pathname === '/api/get-user-details-list' ||
      targetUrl.pathname === '/api/pw/query';

    const isLongMediaRoute =
      targetUrl.pathname.startsWith('/api/ls/') ||
      targetUrl.pathname.startsWith('/api/lm/') ||
      targetUrl.pathname.startsWith('/api/media/') ||
      targetUrl.pathname.startsWith('/api/tests/') ||
      targetUrl.pathname === '/api/TopicInfo' ||
      targetUrl.pathname === '/api/SubjectInfo' ||
      targetUrl.pathname === '/api/GetPdf';

    const upstreamTimeoutMs = isLongMediaRoute ? 35000 : 15000;
    const maxAttempts = isBatchPayloadEndpoint || isCacheableDataApi ? 3 : 1;

    let upstreamRes: globalThis.Response | null = null;
    let prefetchedApiText: string | null = null;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      try {
        const forwardHeaders = buildForwardHeaders(
          req,
          isImmutableChunk || targetUrl.pathname.startsWith('/study') || targetUrl.pathname.startsWith('/contact')
        );
        upstreamRes = await fetch(targetUrl.toString(), {
          method: req.method,
          headers: forwardHeaders,
          body: hasBody ? new Uint8Array(req.body) : undefined,
          redirect: 'manual',
          signal: AbortSignal.timeout(upstreamTimeoutMs),
        });
      } catch {
        upstreamRes = null;
      }

      if (!upstreamRes || upstreamRes.status >= 500) {
        continue;
      }

      if (isBatchPayloadEndpoint || isCacheableDataApi) {
        const txt = await upstreamRes.text();
        if (isCloudflareOrErrorHtml(txt) || txt.trimStart().startsWith('<')) {
          upstreamRes = null;
          continue;
        }
        if (targetUrl.pathname === '/api/GetPdf' && upstreamRes.status === 404 && attempt < maxAttempts - 1) {
          prefetchedApiText = txt;
          continue;
        }
        prefetchedApiText = txt;
      }
      break;
    }

    // Handle /api/auth/guest failover cleanly if upstream is unreachable
    if (targetUrl.pathname === '/api/auth/guest' && (!upstreamRes || upstreamRes.status >= 500)) {
      const nextParam = targetUrl.searchParams.get('next') || '/study/batches';
      const safeNext = nextParam.startsWith('/') && !nextParam.startsWith('//') ? nextParam : '/study/batches';
      return res.redirect(302, safeNext);
    }

    // Attempt upstream response handling when upstream responded cleanly
    if (upstreamRes && upstreamRes.status < 500) {
      const contentType = upstreamRes.headers.get('content-type') || '';
      const lowerCt = contentType.toLowerCase();

      // Detect Cloudflare challenge / error HTML masquerading as 403/200
      if (isBatchPayloadEndpoint || isCacheableDataApi) {
        const rawText = prefetchedApiText ?? (await upstreamRes.text());
        if (upstreamRes.ok && lowerCt.includes('application/json')) {
          try {
            const parsed = JSON.parse(rawText) as { v?: string; d?: string };
            const decoded =
              parsed?.v === '1' && typeof parsed.d === 'string'
                ? decodeSealedPayload(parsed.d)
                : parsed;

            if (isValidCacheableApiJson(decoded)) {
              const isAllOrEmptySearch =
                targetUrl.pathname === '/api/AllBatches' ||
                (targetUrl.pathname === '/api/deep-search' &&
                  !(targetUrl.searchParams.get('q') || '').trim());
              const swapped = isAllOrEmptySearch && swapArjunaAndYakeenBatches(decoded);
              const sanitized = sanitizeIbbBannersInObject(decoded);

              // Ingest batches into persistent local catalog
              const rec = decoded as { data?: unknown; totalItems?: number };
              if (Array.isArray(rec.data)) {
                ingestBatchesIntoCatalog(rec.data as BatchRecord[], {
                  allBatchesPage:
                    targetUrl.pathname === '/api/AllBatches'
                      ? targetUrl.searchParams.get('page') || '1'
                      : undefined,
                  totalItems: Number(rec.totalItems) || undefined,
                  flushNow: targetUrl.pathname === '/api/AllBatches',
                });
              }

              // Save valid decoded JSON to disk cache
              if (isCacheableDataApi) {
                saveApiResponseToMirror(
                  targetUrl.pathname,
                  apiCacheKey,
                  200,
                  'application/json; charset=utf-8',
                  JSON.stringify(decoded)
                );
              }

              if (swapped || sanitized) {
                res.setHeader('Content-Type', 'application/json; charset=utf-8');
                return res.status(200).send(JSON.stringify(decoded));
              }

              // Forward clean response headers & raw payload
              res.status(upstreamRes.status);
              const setCookies =
                typeof upstreamRes.headers.getSetCookie === 'function'
                  ? upstreamRes.headers.getSetCookie()
                  : [];
              for (const cookie of setCookies) {
                res.append('Set-Cookie', rewriteSetCookie(cookie, isHttps));
              }
              upstreamRes.headers.forEach((value, key) => {
                if (!HOP_BY_HOP_RESPONSE_HEADERS.has(key.toLowerCase())) {
                  res.setHeader(key, value);
                }
              });
              return res.send(Buffer.from(rawText, 'utf8'));
            }
          } catch {
            // Fall through to check fallback below
          }
        }
        // Preserve upstream 404/403 JSON on endpoints without alternate mirror (or after failover check if cache misses)
        if (!upstreamRes.ok && lowerCt.includes('application/json')) {
          const cachedFallback = isCacheableDataApi
            ? readApiResponseFromMirror(targetUrl.pathname, apiCacheKey)
            : null;
          if (!cachedFallback && !isBatchPayloadEndpoint && targetUrl.pathname !== '/api/SubjectInfo' && targetUrl.pathname !== '/api/TopicInfo') {
            try {
              const parsedErr = JSON.parse(rawText) as { v?: string; d?: string };
              const decodedErr =
                parsedErr?.v === '1' && typeof parsedErr.d === 'string'
                  ? decodeSealedPayload(parsedErr.d)
                  : parsedErr;
              res.setHeader('Content-Type', 'application/json; charset=utf-8');
              return res.status(upstreamRes.status).json(decodedErr);
            } catch {
              // ignore
            }
          }
        }
        // If upstream returned 403/401 or error payload like {"message":"Error fetching batches Details"}, try failover!
      } else {
        // Non-data-API route (HTML, RSC, static assets, redirects, binary streams)
        const shouldRewriteText = isRewritableContentType(contentType, targetUrl.pathname);

        const forwardSetCookies = () => {
          const setCookies =
            typeof upstreamRes.headers.getSetCookie === 'function'
              ? upstreamRes.headers.getSetCookie()
              : [];
          for (const cookie of setCookies) {
            res.append('Set-Cookie', rewriteSetCookie(cookie, isHttps));
          }
        };

        if (req.method === 'HEAD' || !upstreamRes.body) {
          res.status(upstreamRes.status);
          forwardSetCookies();
          upstreamRes.headers.forEach((value, key) => {
            const lower = key.toLowerCase();
            if (HOP_BY_HOP_RESPONSE_HEADERS.has(lower)) return;
            if (lower === 'location') {
              try {
                const locUrl = new URL(value, UPSTREAM_ORIGIN);
                if (locUrl.origin === UPSTREAM_ORIGIN) {
                  res.setHeader('Location', `${locUrl.pathname}${locUrl.search}${locUrl.hash}`);
                  return;
                }
              } catch {
                // ignore
              }
            }
            res.setHeader(key, value);
          });
          return res.end();
        }

        if (shouldRewriteText) {
          const rawText = await upstreamRes.text();
          // If upstream returned a Cloudflare challenge page on an HTML/JS route, fall back to disk mirror
          if (!isCloudflareOrErrorHtml(rawText)) {
            if (isImmutableChunk && upstreamRes.status === 200) {
              saveStaticAssetToMirror(
                targetUrl.pathname,
                Buffer.from(rawText, 'utf8'),
                contentType || 'application/javascript; charset=utf-8'
              );
            } else if (
              upstreamRes.status === 200 &&
              (lowerCt.includes('text/html') || lowerCt.includes('text/x-component'))
            ) {
              savePageToMirror(targetUrl.pathname, isRscRequest, 200, contentType, rawText);
            }

            res.status(upstreamRes.status);
            forwardSetCookies();
            upstreamRes.headers.forEach((value, key) => {
              const lower = key.toLowerCase();
              if (HOP_BY_HOP_RESPONSE_HEADERS.has(lower) || lower === 'etag') return;
              if (lower === 'location') {
                try {
                  const locUrl = new URL(value, UPSTREAM_ORIGIN);
                  if (locUrl.origin === UPSTREAM_ORIGIN) {
                    res.setHeader('Location', `${locUrl.pathname}${locUrl.search}${locUrl.hash}`);
                    return;
                  }
                } catch {
                  // ignore
                }
              }
              res.setHeader(key, value);
            });

            let rewrittenText: string;
            let isCustomPatchedChunk = false;
            if (isImmutableChunk && upstreamRes.status === 200) {
              const patched = rewriteChunkByPath(decodedPath, rawText);
              rewrittenText = patched.text;
              isCustomPatchedChunk = patched.isCustomPatched;
            } else {
              rewrittenText = rewriteBranding(rawText);
              if (lowerCt.includes('text/html') || lowerCt.includes('text/x-component')) {
                rewrittenText = cacheBustModifiedChunks(rewrittenText);
              }
            }

            const buf = Buffer.from(rewrittenText, 'utf8');
            const effectiveCacheControl = isCustomPatchedChunk
              ? 'no-cache, must-revalidate'
              : upstreamRes.headers.get('cache-control') || 'public, max-age=31536000, immutable';
            if (isCustomPatchedChunk) {
              res.setHeader('Cache-Control', effectiveCacheControl);
            }
            if (isImmutableChunk && upstreamRes.status === 200) {
              if (staticAssetCache.size >= MAX_STATIC_CACHE_ENTRIES) {
                const oldestKey = staticAssetCache.keys().next().value;
                if (oldestKey) staticAssetCache.delete(oldestKey);
              }
              staticAssetCache.set(targetUrl.pathname, {
                body: buf,
                contentType: contentType || 'application/javascript; charset=utf-8',
                cacheControl: effectiveCacheControl,
              });
            }
            return res.send(buf);
          }
        } else {
          // Binary asset or redirect response (fonts, images, PDFs, /api/auth/guest redirects, etc.)
          if (isImmutableChunk && upstreamRes.status === 200) {
            const buf = Buffer.from(await upstreamRes.arrayBuffer());
            saveStaticAssetToMirror(
              targetUrl.pathname,
              buf,
              contentType || 'application/octet-stream'
            );
            res.status(200);
            res.setHeader('Content-Type', contentType || 'application/octet-stream');
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
            return res.send(buf);
          }
          if (upstreamRes.status < 400 || !isImmutableChunk) {
            res.status(upstreamRes.status);
            forwardSetCookies();
            upstreamRes.headers.forEach((value, key) => {
              const lower = key.toLowerCase();
              if (HOP_BY_HOP_RESPONSE_HEADERS.has(lower)) return;
              if (lower === 'location') {
                try {
                  const locUrl = new URL(value, UPSTREAM_ORIGIN);
                  if (locUrl.origin === UPSTREAM_ORIGIN) {
                    res.setHeader('Location', `${locUrl.pathname}${locUrl.search}${locUrl.hash}`);
                    return;
                  }
                } catch {
                  // ignore
                }
              }
              res.setHeader(key, value);
            });
            const nodeStream = Readable.fromWeb(
              upstreamRes.body as unknown as import('node:stream/web').ReadableStream
            );
            nodeStream.on('error', () => {
              if (!res.headersSent) res.status(502);
              res.end();
            });
            return nodeStream.pipe(res);
          }
        }
      }
    }

    // ---------- FAILOVER LAYER (Triggered whenever upstream is offline / 5xx / blocked / errored) ----------

    // 1. /api/AllBatches local catalog fallback
    if (targetUrl.pathname === '/api/AllBatches') {
      const pageNum = Math.max(1, Number(targetUrl.searchParams.get('page') || 1) || 1);
      const localResp = getLocalAllBatchesResponse(pageNum);
      if (localResp) {
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        return res.status(200).json(localResp);
      }
    }

    // 2. /api/deep-search & /api/searchBatch local full-text search fallback
    if (targetUrl.pathname === '/api/deep-search') {
      const q = targetUrl.searchParams.get('q') || '';
      const pageNum = Math.max(1, Number(targetUrl.searchParams.get('page') || 1) || 1);
      const size = Math.max(1, Number(targetUrl.searchParams.get('size') || 12) || 12);
      const localSearch = searchLocalCatalog(q, pageNum, size);
      if (localSearch) {
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        return res.status(200).json(localSearch);
      }
    }

    // 3. /api/BatchInfo direct PenPencil failover for details + disk cache fallback
    if (targetUrl.pathname === '/api/BatchInfo') {
      const batchId = targetUrl.searchParams.get('BatchId') || targetUrl.searchParams.get('batchId') || '';
      const reqType = targetUrl.searchParams.get('Type') || 'details';
      if (reqType === 'details' && batchId) {
        const ppDetails = await fetchBatchDetailsDirectFromPW(batchId);
        if (ppDetails) {
          saveApiResponseToMirror(
            targetUrl.pathname,
            apiCacheKey,
            200,
            'application/json; charset=utf-8',
            JSON.stringify(ppDetails)
          );
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          return res.status(200).json(ppDetails);
        }
      }
    }

    // 4. Direct PenPencil token failover for SubjectInfo / TopicInfo / todays-schedule (when user signed in via PW OTP)
    const userStore = getUserStore(uid);
    if (userStore.pwToken) {
      if (targetUrl.pathname === '/api/SubjectInfo') {
        const bId = targetUrl.searchParams.get('BatchId') || '';
        const sId = targetUrl.searchParams.get('SubjectId') || '';
        const pg = targetUrl.searchParams.get('page') || '1';
        const ppData = await fetchFromPenPencilWithToken(
          `v2/batches/${encodeURIComponent(bId)}/subject/${encodeURIComponent(sId)}/topics?page=${encodeURIComponent(pg)}`,
          userStore.pwToken
        );
        if (ppData) {
          saveApiResponseToMirror(targetUrl.pathname, apiCacheKey, 200, 'application/json; charset=utf-8', JSON.stringify(ppData));
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          return res.status(200).json(ppData);
        }
      } else if (targetUrl.pathname === '/api/TopicInfo') {
        const bId = targetUrl.searchParams.get('BatchId') || '';
        const sId = targetUrl.searchParams.get('SubjectId') || '';
        const tId = targetUrl.searchParams.get('TopicId') || '';
        const ct = targetUrl.searchParams.get('ContentType') || 'videos';
        const pg = targetUrl.searchParams.get('page') || '1';
        const ppData = await fetchFromPenPencilWithToken(
          `v2/batches/${encodeURIComponent(bId)}/subject/${encodeURIComponent(sId)}/contents?tag=${encodeURIComponent(tId)}&contentType=${encodeURIComponent(ct)}&page=${encodeURIComponent(pg)}`,
          userStore.pwToken
        );
        if (ppData) {
          saveApiResponseToMirror(targetUrl.pathname, apiCacheKey, 200, 'application/json; charset=utf-8', JSON.stringify(ppData));
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          return res.status(200).json(ppData);
        }
      }
    }

    // 5. Generic disk API cache fallback (BatchInfo, SubjectInfo, TopicInfo, GetPdf, lecture-stream, tests, etc.)
    if (isCacheableDataApi) {
      const cachedApi = readApiResponseFromMirror(targetUrl.pathname, apiCacheKey);
      if (cachedApi) {
        res.setHeader('Content-Type', cachedApi.contentType || 'application/json; charset=utf-8');
        return res.status(cachedApi.status).send(cachedApi.body);
      }
    }

    // 6. Static asset mirror fallback (if upstream returned error before cache save)
    if (isImmutableChunk) {
      const diskStatic = readStaticAssetFromMirror(targetUrl.pathname);
      if (diskStatic) {
        res.setHeader('Content-Type', diskStatic.contentType);
        return res.status(200).send(diskStatic.body);
      }
    }

    // 7. HTML / RSC page mirror fallback (including dynamic [batchid], [subjectid], [testid] template shells!)
    if (req.method === 'GET' && !targetUrl.pathname.startsWith('/api/') && !targetUrl.pathname.startsWith('/_next/static/')) {
      const cachedPage = readPageFromMirror(targetUrl.pathname, isRscRequest);
      if (cachedPage) {
        let rewritten = rewriteBranding(cachedPage.body);
        rewritten = cacheBustModifiedChunks(rewritten);
        res.setHeader('Content-Type', cachedPage.contentType || 'text/html; charset=utf-8');
        return res.status(200).send(rewritten);
      }
    }

    if (targetUrl.pathname.startsWith('/api/')) {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      return res.status(502).json({
        success: false,
        message: 'Upstream service temporarily unavailable. Please try again.',
      });
    }

    return res.status(502).send('Upstream service temporarily unavailable');
  });

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`GB STUDY proxy listening on http://0.0.0.0:${PORT}`);
    startBackgroundMirrorScheduler();
  });
}

startServer();
