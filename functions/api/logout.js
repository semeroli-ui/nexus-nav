/**
 * POST /api/logout —— 将 Token 指纹写入 KV 黑名单，退出后立即失效
 */
import { ok } from './_lib.js';
import { blacklistToken } from './_blacklist.js';

export async function onRequestPost({ request, env }) {
  const token = (request.headers.get('authorization') || '')
    .replace(/^Bearer\s+/i, '')
    .trim();
  await blacklistToken(env, token);
  return ok({ message: '已退出登录' });
}
