/**
 * 共享工具库
 * 位于 functions/api/ 下、以 "_" 开头 => Pages Functions 不会把它当作路由
 * 覆盖：响应封装 / base64url / hex / PBKDF2 / HMAC Token / D1 版本与缓存
 */

const enc = new TextEncoder();
const dec = new TextDecoder();

export const DEFAULT_PASSWORD = 'admin123';
// Workers 免费版 CPU 时间较紧，12000 轮在安全与性能之间取平衡
export const PBKDF2_ITERATIONS = 12000;

export const DEFAULT_ENGINES = [
  { name: 'Google', url: 'https://www.google.com/search?q=' },
  { name: 'Bing', url: 'https://www.bing.com/search?q=' },
  { name: '百度', url: 'https://www.baidu.com/s?wd=' },
  { name: 'GitHub', url: 'https://github.com/search?q=' },
];

/* ------------------------------ 响应 ------------------------------ */
export function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  });
}
export const ok = (extra = {}) => json({ ok: true, ...extra });
export const fail = (error, status = 400) => json({ ok: false, error }, status);

/* --------------------------- base64url --------------------------- */
export function bytesToB64url(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function b64urlToBytes(str) {
  const s = String(str).replace(/-/g, '+').replace(/_/g, '/');
  const pad = (4 - (s.length % 4)) % 4;
  const bin = atob(s + '='.repeat(pad));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
export const strToB64url = (s) => bytesToB64url(enc.encode(s));
export const b64urlToStr = (s) => dec.decode(b64urlToBytes(s));

/* ------------------------------ hex ------------------------------ */
export function hexToBytes(hex) {
  const clean = String(hex || '');
  const out = new Uint8Array(Math.floor(clean.length / 2));
  for (let i = 0; i < out.length; i++) out[i] = parseInt(clean.substr(i * 2, 2), 16);
  return out;
}
export function bytesToHex(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += bytes[i].toString(16).padStart(2, '0');
  return s;
}
export function randHex(n = 16) {
  const a = new Uint8Array(n);
  crypto.getRandomValues(a);
  return bytesToHex(a);
}
export const newId = (prefix) => `${prefix}_${randHex(6)}`;

/* ---------------------------- 密码 ---------------------------- */
export async function derivePassword(password, saltHex, iterations = PBKDF2_ITERATIONS) {
  const key = await crypto.subtle.importKey('raw', enc.encode(String(password)), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: hexToBytes(saltHex), iterations, hash: 'SHA-256' },
    key,
    256
  );
  return bytesToHex(new Uint8Array(bits));
}

export function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/* ------------------------ Token (HMAC) ------------------------ */
function secretOf(env) {
  return env.AUTH_SECRET || 'dev-insecure-secret-change-me-via-wrangler-secret';
}
async function hmacKey(env) {
  return crypto.subtle.importKey('raw', enc.encode(secretOf(env)), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
}

export async function signToken(payload, env) {
  const body = strToB64url(JSON.stringify(payload));
  const key = await hmacKey(env);
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(body));
  return `${body}.${bytesToB64url(new Uint8Array(sig))}`;
}

export async function verifyToken(token, env) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const [body, sig] = token.split('.');
  if (!body || !sig) return null;
  const key = await hmacKey(env);
  const expect = bytesToB64url(new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(body))));
  if (!safeEqual(sig, expect)) return null;
  try {
    const payload = JSON.parse(b64urlToStr(body));
    if (!payload.exp || Date.now() > payload.exp) return null;
    return payload;
  } catch {
    return null;
  }
}

/* --------------------------- 管理员 --------------------------- */
export async function getAdmin(env) {
  return env.DB.prepare('SELECT * FROM admin_user WHERE id = 1').first();
}

/** 首次登录前自动创建默认管理员 admin / admin123（并标记必须改密） */
export async function ensureAdmin(env) {
  const row = await getAdmin(env);
  if (row) return row;
  const salt = randHex(16);
  const hash = await derivePassword(DEFAULT_PASSWORD, salt);
  await env.DB.prepare(
    `INSERT OR IGNORE INTO admin_user (id, username, salt, hash, iterations, token_ver, must_change, updated_at)
     VALUES (1, 'admin', ?, ?, ?, 1, 1, ?)`
  )
    .bind(salt, hash, PBKDF2_ITERATIONS, Date.now())
    .run();
  return getAdmin(env);
}

/* ---------------------- 数据版本（KV 缓存） ---------------------- */
export async function getVersion(env) {
  const row = await env.DB.prepare("SELECT value FROM settings WHERE key = 'data_version'").first();
  return row ? Number(row.value) || 0 : 0;
}

/** 版本号自增 => 旧的 KV 缓存 key 自动失效（避免 KV 删除延迟问题） */
export async function bumpVersion(env) {
  await env.DB.prepare(
    `INSERT INTO settings (key, value) VALUES ('data_version', '1')
     ON CONFLICT(key) DO UPDATE SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT)`
  ).run();
  return getVersion(env);
}

/* --------------------------- 请求体 --------------------------- */
export async function readBody(request) {
  try {
    return (await request.json()) || {};
  } catch {
    return {};
  }
}

/* --------------------------- 设置归一化 --------------------------- */
export function normalizeSettings(raw = {}) {
  const parse = (v, fallback) => {
    try {
      return v ? JSON.parse(v) : fallback;
    } catch {
      return fallback;
    }
  };
  return {
    title: raw.title || 'NEXUS 星穹导航',
    subtitle: raw.subtitle || '',
    logo: raw.logo || '',
    bgEffect: raw.bg_effect !== '0',
    footerText: raw.footer_text || '',
    engines: parse(raw.engines, DEFAULT_ENGINES),
  };
}

export function normalizeSite(row) {
  return {
    ...row,
    tags: row.tags ? String(row.tags).split(',').map((t) => t.trim()).filter(Boolean) : [],
  };
}
