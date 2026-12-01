/**
 * GET /api/favicon?url=https://example.com
 * 自动抓取站点图标：
 *   1) 先尝试 /favicon.ico
 *   2) 失败则抓首页 HTML，解析 <link rel="icon|shortcut icon|apple-touch-icon">
 *   3) 再失败尝试 /apple-touch-icon.png、/favicon.png
 * 结果按域名缓存在 KV（默认 7 天），避免每次回源
 * 未找到时返回 404，前端自动降级为首字母
 */

const CACHE_TTL = 60 * 60 * 24 * 7; // 7 天
const MAX_BYTES = 300 * 1024;       // 单个图标上限 300KB
const FETCH_TIMEOUT = 6000;

/* ---------------- 工具 ---------------- */
function bufToB64(buf) {
  const bytes = new Uint8Array(buf);
  let bin = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK));
  }
  return btoa(bin);
}
function b64ToBuf(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** 禁止访问内网 / 本机地址，避免 SSRF；重定向每一跳都会重新校验 */
function isBlockedHost(host) {
  const h = host.toLowerCase().replace(/\.$/, '');
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal')) return true;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(h)) {
    const [a, b] = h.split('.').map(Number);
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 169 && b === 254) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  }
  if (h.includes(':')) return true; // IPv6 直接拒绝
  return false;
}

/**
 * 带超时的抓取：禁用自动重定向，逐跳校验目标地址，防止通过 302 绕过 SSRF 防护。
 */
async function fetchWithTimeout(url, accept) {
  let current = url;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT * 2);
  try {
    for (let hop = 0; hop < 5; hop++) {
      let parsed;
      try { parsed = new URL(current); } catch { return null; }
      if (!/^https?:$/.test(parsed.protocol) || isBlockedHost(parsed.hostname)) return null;

      const res = await fetch(current, {
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          accept: accept || 'image/*,*/*;q=0.8',
          'user-agent': 'Mozilla/5.0 (compatible; NEXUS-Nav/1.0; +https://pages.dev)',
        },
        cf: { cacheTtl: 3600, cacheEverything: false },
      });

      if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
        try { current = new URL(res.headers.get('location'), current).href; }
        catch { return null; }
        continue;
      }
      return res;
    }
    return null; // 重定向次数过多
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function isImageRes(res) {
  if (!res || !res.ok) return false;
  const ct = (res.headers.get('content-type') || '').toLowerCase();
  if (ct.startsWith('image/')) return true;
  // 有些站点 favicon.ico 返回 application/octet-stream
  return ct.includes('octet-stream');
}

async function readImage(res) {
  if (!res) return null;
  const len = Number(res.headers.get('content-length') || 0);
  if (len > MAX_BYTES) return null;
  const buf = await res.arrayBuffer();
  if (!buf || buf.byteLength === 0 || buf.byteLength > MAX_BYTES) return null;
  let ct = (res.headers.get('content-type') || '').toLowerCase();
  if (!ct.startsWith('image/')) ct = 'image/x-icon';
  return { ct, data: buf };
}

/** 从 HTML 里找图标地址 */
function extractIconHrefs(html, baseUrl) {
  const out = [];
  const tagRe = /<link\b[^>]*>/gi;
  let m;
  while ((m = tagRe.exec(html)) !== null) {
    const tag = m[0];
    if (!/\brel\s*=\s*["'][^"']*icon[^"']*["']/i.test(tag)) continue;
    const hrefMatch = tag.match(/\bhref\s*=\s*["']([^"']+)["']/i);
    if (!hrefMatch) continue;
    try {
      out.push(new URL(hrefMatch[1], baseUrl).href);
    } catch {
      /* 忽略非法地址 */
    }
  }
  // apple-touch-icon 排前面，通常分辨率更高
  out.sort((a, b) => (b.includes('apple-touch') ? 1 : 0) - (a.includes('apple-touch') ? 1 : 0));
  return out.slice(0, 4);
}

/* ---------------- 主流程 ---------------- */
export async function onRequestGet({ request, env }) {
  const target = new URL(request.url).searchParams.get('url');
  if (!target) return new Response('missing url', { status: 400 });

  let u;
  try {
    u = new URL(/^https?:\/\//i.test(target) ? target : `https://${target}`);
  } catch {
    return new Response('bad url', { status: 400 });
  }
  if (!/^https?:$/.test(u.protocol) || isBlockedHost(u.hostname)) {
    return new Response('forbidden host', { status: 400 });
  }

  const host = u.hostname;
  const cacheKey = `favicon:${host}`;

  // 1. 缓存命中
  if (env.KV) {
    try {
      const cached = await env.KV.get(cacheKey, 'json');
      if (cached && cached.d) {
        return new Response(b64ToBuf(cached.d), {
          headers: {
            'content-type': cached.t || 'image/x-icon',
            'cache-control': 'public, max-age=86400',
            'x-favicon-source': 'kv',
          },
        });
      }
    } catch {
      /* 缓存坏了就继续回源 */
    }
  }

  // 2. 依次尝试
  const candidates = [
    `${u.origin}/favicon.ico`,
    `${u.origin}/favicon.png`,
    `${u.origin}/apple-touch-icon.png`,
  ];

  let found = null;

  for (const c of candidates) {
    const res = await fetchWithTimeout(c);
    if (isImageRes(res)) {
      const img = await readImage(res);
      if (img && img.data.byteLength > 70) { // 太小的多半是空图标
        found = img;
        break;
      }
    }
  }

  // 3. 还不行就解析首页 HTML
  if (!found) {
    const page = await fetchWithTimeout(u.origin, 'text/html,application/xhtml+xml');
    if (page && page.ok) {
      const ct = (page.headers.get('content-type') || '').toLowerCase();
      if (ct.includes('html') || ct.includes('text')) {
        const html = (await page.text()).slice(0, 200 * 1024);
        const hrefs = extractIconHrefs(html, u.origin);
        for (const href of hrefs) {
          const res = await fetchWithTimeout(href);
          if (isImageRes(res)) {
            const img = await readImage(res);
            if (img && img.data.byteLength > 70) {
              found = img;
              break;
            }
          }
        }
      }
    }
  }

  if (!found) {
    return new Response('not found', {
      status: 404,
      headers: { 'cache-control': 'public, max-age=3600' },
    });
  }

  // 4. 写缓存
  if (env.KV) {
    try {
      await env.KV.put(
        cacheKey,
        JSON.stringify({ t: found.ct, d: bufToB64(found.data) }),
        { expirationTtl: CACHE_TTL }
      );
    } catch {
      /* 写缓存失败不影响返回 */
    }
  }

  return new Response(found.data, {
    headers: {
      'content-type': found.ct,
      'cache-control': 'public, max-age=86400',
      'x-favicon-source': 'origin',
    },
  });
}
