/**
 * PUT    /api/categories/:id  —— 更新分类
 * DELETE /api/categories/:id  —— 删除分类（级联删除其下站点）
 */
import { ok, fail, readBody, bumpVersion } from '../_lib.js';

export async function onRequestPut({ params, request, env }) {
  const { name, icon } = await readBody(request);
  if (!name || !String(name).trim()) return fail('分类名称不能为空');

  const res = await env.DB.prepare('UPDATE categories SET name = ?, icon = ? WHERE id = ?')
    .bind(String(name).trim(), String(icon || '').slice(0, 4), params.id)
    .run();

  if (!res.meta || res.meta.changes === 0) return fail('分类不存在', 404);
  await bumpVersion(env);
  return ok();
}

export async function onRequestDelete({ params, env }) {
  await env.DB.batch([
    env.DB.prepare('DELETE FROM sites WHERE category_id = ?').bind(params.id),
    env.DB.prepare('DELETE FROM categories WHERE id = ?').bind(params.id),
  ]);
  await bumpVersion(env);
  return ok({ message: '分类及其站点已删除' });
}
