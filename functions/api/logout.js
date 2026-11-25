/**
 * POST /api/logout —— Token 无状态，前端删除即可；此处仅作语义化返回
 */
import { ok } from './_lib.js';

export async function onRequestPost() {
  return ok({ message: '已退出登录' });
}
