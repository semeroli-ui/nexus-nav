/**
 * POST /api/sites —— 新增站点
 */
import { ok, fail, readBody, newId, bumpVersion } from './_lib.js';

function normalizeTags(tags) {
  if (Array.isArray(tags)) return tags.map((t) => String(t).trim()).filter(Boolean).slice(0, 8).join(',');
  return String(tags || '')
    .split(/[,，\s]+/)
    .map((t) => t.trim())
    .filter(Boolean)
    .slice(0, 8)
    .join(',');
}

export async function onRequestPost({ request, env }) {
  const body = await readBody(request);
  const name = String(body.name || '').trim();
  const url = String(body.url || '').trim();
  const categoryId = String(body.categoryId || body.category_id || '').trim();

  if (!name) return fail('站点名称不能为空');
  if (!/^https?:\/\//i.test(url)) return fail('网址需以 http:// 或 https:// 开头');
  if (!categoryId) return fail('请选择所属分类');

  const cat = await env.DB.prepare('SELECT id FROM categories WHERE id = ?').bind(categoryId).first();
  if (!cat) return fail('分类不存在', 404);

  const row = await env.DB.prepare('SELECT COALESCE(MAX(sort), 0) AS m FROM sites WHERE category_id = ?')
    .bind(categoryId)
    .first();

  const id = newId('s');
  await env.DB.prepare(
    `INSERT INTO sites (id, category_id, name, url, description, icon, tags, sort, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      id,
      categoryId,
      name,
      url,
      String(body.description || '').slice(0, 120),
      String(body.icon || '').slice(0, 500),
      normalizeTags(body.tags),
      (row?.m || 0) + 1,
      Date.now()
    )
    .run();

  await bumpVersion(env);
  return ok({ id });
}
