/**
 * GET /api/me —— 校验当前 Token（中间件已校验签名与版本）
 */
import { ok } from './_lib.js';

export async function onRequestGet({ data }) {
  return ok({ user: data.user });
}
