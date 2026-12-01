/**
 * POST /api/import —— 全量导入（覆盖现有分类与站点）
 * body: { categories: [...], sites: [...] }
 * 用于从其他导航站迁移数据
 */
import { ok, fail, readBody, newId, bumpVersion } from './_lib.js';

export async function onRequestPost({ request, env }) {
  const { categories, sites } = await readBody(request);
  if (!Array.isArray(categories) || !Array.isArray(sites)) return fail('数据格式不正确');
  if (categories.length > 100 || sites.length > 2000) return fail('数据量超出限制');

  const catIdMap = new Map();
  const catStmts = categories.map((c, i) => {
    const id = c.id || newId('c');
    catIdMap.set(c.id || id, id);
    return env.DB.prepare('INSERT OR REPLACE INTO categories (id, name, icon, sort, created_at) VALUES (?, ?, ?, ?, ?)')
      .bind(id, String(c.name || '未命名').slice(0, 20), String(c.icon || '').slice(0, 4), i + 1, Date.now());
  });

  // 只接受 http/https，避免导入备份时注入 javascript: 等危险协议
  const siteStmts = sites
    .filter((s) => s && s.name && /^https?:\/\//i.test(String(s.url || '').trim()))
    .map((s, i) => {
      const categoryId = catIdMap.get(s.categoryId || s.category_id) || categories[0]?.id || '';
      return env.DB.prepare(
        `INSERT OR REPLACE INTO sites (id, category_id, name, url, description, icon, tags, sort, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        s.id || newId('s'),
        categoryId,
        String(s.name).slice(0, 40),
        String(s.url).slice(0, 500),
        String(s.description || s.desc || '').slice(0, 120),
        String(s.icon || '').slice(0, 500),
        Array.isArray(s.tags) ? s.tags.join(',') : String(s.tags || ''),
        i + 1,
        Date.now()
      );
    });

  await env.DB.batch([env.DB.prepare('DELETE FROM sites'), env.DB.prepare('DELETE FROM categories')]);
  if (catStmts.length) await env.DB.batch(catStmts);
  if (siteStmts.length) await env.DB.batch(siteStmts);

  await bumpVersion(env);
  return ok({
    categories: catStmts.length,
    sites: siteStmts.length,
    skipped: sites.length - siteStmts.length,
  });
}
