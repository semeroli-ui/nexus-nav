/**
 * POST /api/categories —— 新增分类
 */
import { ok, fail, readBody, newId, bumpVersion } from './_lib.js';

export async function onRequestPost({ request, env }) {
  const { name, icon } = await readBody(request);
  if (!name || !String(name).trim()) return fail('分类名称不能为空');
  if (String(name).length > 20) return fail('分类名称不能超过 20 个字');

  const row = await env.DB.prepare('SELECT COALESCE(MAX(sort), 0) AS m FROM categories').first();
  const id = newId('c');

  await env.DB.prepare('INSERT INTO categories (id, name, icon, sort, created_at) VALUES (?, ?, ?, ?, ?)')
    .bind(id, String(name).trim(), String(icon || '').slice(0, 4), (row?.m || 0) + 1, Date.now())
    .run();

  await bumpVersion(env);
  return ok({ id });
}
