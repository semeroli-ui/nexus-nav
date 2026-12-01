/**
 * GET /api/data  —— 前台公开接口
 * 读路径：D1 版本号 -> KV 缓存(data:v{n}) -> 命中则直返，未命中回源 D1 并回填 KV
 * 写路径（后台变更）：bumpVersion() 让 key 变化，旧缓存自然失效，规避 KV 最终一致性
 */
import { json, getVersion, normalizeSettings, normalizeSite } from './_lib.js';

export async function onRequestGet({ env }) {
  const version = await getVersion(env);
  const cacheKey = `data:v${version}`;

  const cached = await env.KV.get(cacheKey, 'json');
  if (cached) {
    return json({ ok: true, version, source: 'kv', ...cached });
  }

  const [cats, sites, settingsRows] = await Promise.all([
    env.DB.prepare('SELECT id, name, icon, sort FROM categories ORDER BY sort ASC, created_at ASC').all(),
    env.DB.prepare(
      'SELECT id, category_id, name, url, description, icon, tags, sort, created_at FROM sites ORDER BY sort ASC, created_at ASC'
    ).all(),
    env.DB.prepare("SELECT key, value FROM settings WHERE key != 'data_version'").all(),
  ]);

  const rawSettings = {};
  for (const row of settingsRows.results) rawSettings[row.key] = row.value;

  const payload = {
    settings: normalizeSettings(rawSettings),
    categories: cats.results,
    // 显式补回 created_at：后台「最近更新」依赖此字段排序
    sites: sites.results.map((row) => ({ ...normalizeSite(row), created_at: row.created_at })),
  };

  await env.KV.put(cacheKey, JSON.stringify(payload), { expirationTtl: 3600 });

  return json({ ok: true, version, source: 'd1', ...payload });
}
