/**
 * /api/* 统一中间件
 * - 放行公开接口：GET /api/data、GET /api/settings、POST /api/login
 * - 其余接口必须携带 Bearer Token
 * - Token 内 token_ver 与 D1 中的 token_ver 必须一致（改密后旧 Token 立即失效）
 */
import { fail, verifyToken } from './_lib.js';
import { isTokenBlacklisted } from './_blacklist.js';

const PUBLIC_GET = new Set(['/api/data', '/api/settings', '/api/favicon']);
const PUBLIC_POST = new Set(['/api/login']);

export async function onRequest(context) {
  const { request, next, env } = context;
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204 });
  }

  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '') || '/api';

  const isPublic =
    (request.method === 'GET' && PUBLIC_GET.has(path)) ||
    (request.method === 'POST' && PUBLIC_POST.has(path));
  if (isPublic) return next();

  const token = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
  if (!token) return fail('请先登录', 401);

  const payload = await verifyToken(token, env);
  if (!payload) return fail('登录已过期，请重新登录', 401);
  if (await isTokenBlacklisted(env, token)) return fail('登录已过期，请重新登录', 401);

  const admin = await env.DB.prepare('SELECT token_ver FROM admin_user WHERE id = 1').first();
  if (!admin || Number(admin.token_ver) !== Number(payload.ver)) {
    return fail('登录状态已失效，请重新登录', 401);
  }

  context.data.user = { username: payload.sub, mustChange: !!payload.mc };
  return next();
}
