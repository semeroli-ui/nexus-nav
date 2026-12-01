/**
 * 退出登录黑名单
 * Token 本身无状态，退出后旧 Token 在过期前仍可用。
 * 这里把 Token 的 SHA-256 指纹写入 KV，直到会话自然过期。
 */

const TTL_SECONDS = 2 * 60 * 60 + 60; // 略大于 2 小时会话

async function fingerprint(token) {
  const bytes = new TextEncoder().encode(token);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function cacheKey(fp) {
  return `blk:${fp}`;
}

/** 退出时写入黑名单 */
export async function blacklistToken(env, token) {
  if (!env.KV || !token) return;
  try {
    const fp = await fingerprint(token);
    await env.KV.put(cacheKey(fp), '1', { expirationTtl: TTL_SECONDS });
  } catch {
    /* 写入失败不影响退出流程 */
  }
}

/** 鉴权时检查是否已退出 */
export async function isTokenBlacklisted(env, token) {
  if (!env.KV || !token) return false;
  try {
    const fp = await fingerprint(token);
    return !!(await env.KV.get(cacheKey(fp)));
  } catch {
    return false;
  }
}
