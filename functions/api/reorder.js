/**
 * POST /api/reorder —— 拖拽排序
 * body: { type: 'category' | 'site', order: ['id1', 'id2', ...] }
 * 用 D1 batch 在一次事务里批量更新 sort
 */
import { ok, fail, readBody, bumpVersion } from './_lib.js';

export async function onRequestPost({ request, env }) {
  const { type, order } = await readBody(request);
  if (!Array.isArray(order) || order.length === 0) return fail('排序数据无效');
  if (order.length > 500) return fail('一次最多排序 500 项');

  const table = type === 'category' ? 'categories' : type === 'site' ? 'sites' : null;
  if (!table) return fail('type 只能是 category 或 site');

  const stmts = order.map((id, index) =>
    env.DB.prepare(`UPDATE ${table} SET sort = ? WHERE id = ?`).bind(index + 1, String(id))
  );

  await env.DB.batch(stmts);
  await bumpVersion(env);
  return ok({ count: stmts.length });
}
