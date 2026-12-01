/**
 * POST /api/sites-batch-delete —— 一次请求批量删除站点
 * body: { ids: ['s01', 's02', ...] }
 */
import { ok, fail, readBody, bumpVersion } from './_lib.js';

export async function onRequestPost({ request, env }) {
  const { ids } = await readBody(request);
  if (!Array.isArray(ids) || ids.length === 0) return fail('请选择要删除的站点');
  if (ids.length > 500) return fail('一次最多删除 500 个站点');

  const stmts = ids.map((id) => env.DB.prepare('DELETE FROM sites WHERE id = ?').bind(String(id)));
  await env.DB.batch(stmts);
  await bumpVersion(env);
  return ok({ count: stmts.length });
}
