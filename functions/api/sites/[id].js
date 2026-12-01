/**
 * PUT    /api/sites/:id  —— 更新站点
 * DELETE /api/sites/:id  —— 删除站点
 */
import { ok, fail, readBody, bumpVersion } from '../_lib.js';

function normalizeTags(tags) {
  if (Array.isArray(tags)) return tags.map((t) => String(t).trim()).filter(Boolean).slice(0, 8).join(',');
  return String(tags || '')
    .split(/[,，\s]+/)
    .map((t) => t.trim())
    .filter(Boolean)
    .slice(0, 8)
    .join(',');
}

export async function onRequestPut({ params, request, env }) {
  const body = await readBody(request);
  const name = String(body.name || '').trim();
  const url = String(body.url || '').trim();

  if (!name) return fail('站点名称不能为空');
  if (!/^https?:\/\//i.test(url)) return fail('网址需以 http:// 或 https:// 开头');

  // 编辑时可改分类；传入空值则保留原分类
  let categoryId = null;
  if (body.categoryId) {
    categoryId = String(body.categoryId).trim();
    const cat = await env.DB.prepare('SELECT id FROM categories WHERE id = ?').bind(categoryId).first();
    if (!cat) return fail('分类不存在', 404);
  }

  const current = await env.DB.prepare('SELECT id FROM sites WHERE id = ?').bind(params.id).first();
  if (!current) return fail('站点不存在', 404);

  const res = await env.DB.prepare(
    `UPDATE sites
        SET name = ?, url = ?, description = ?, icon = ?, tags = ?,
            category_id = COALESCE(?, category_id)
      WHERE id = ?`
  )
    .bind(
      name,
      url,
      String(body.description || '').slice(0, 120),
      String(body.icon || '').slice(0, 500),
      normalizeTags(body.tags),
      categoryId,
      params.id
    )
    .run();

  if (!res.meta || res.meta.changes === 0) return fail('更新失败', 500);
  await bumpVersion(env);
  return ok();
}

export async function onRequestDelete({ params, env }) {
  await env.DB.prepare('DELETE FROM sites WHERE id = ?').bind(params.id).run();
  await bumpVersion(env);
  return ok();
}
