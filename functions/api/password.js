/**
 * POST /api/password
 * 修改密码：校验旧密码 -> 重新加盐哈希 -> token_ver+1 使所有旧 Token 失效
 */
import { ok, fail, readBody, getAdmin, derivePassword, safeEqual, randHex } from './_lib.js';

// 不再依赖 _lib.js 的默认迭代数，统一提升到当前推荐强度
const PBKDF2_ITERATIONS = 210000;

export async function onRequestPost({ request, env }) {
  const { oldPassword, newPassword } = await readBody(request);
  if (!oldPassword || !newPassword) return fail('请填写原密码和新密码');
  if (String(newPassword).length < 6) return fail('新密码至少 6 位');

  const admin = await getAdmin(env);
  if (!admin) return fail('管理员不存在', 500);

  const oldHash = await derivePassword(oldPassword, admin.salt, admin.iterations || PBKDF2_ITERATIONS);
  if (!safeEqual(oldHash, admin.hash)) return fail('原密码不正确', 401);

  const salt = randHex(16);
  const hash = await derivePassword(newPassword, salt);

  await env.DB.prepare(
    `UPDATE admin_user
        SET salt = ?, hash = ?, iterations = ?, token_ver = token_ver + 1, must_change = 0, updated_at = ?
      WHERE id = 1`
  )
    .bind(salt, hash, PBKDF2_ITERATIONS, Date.now())
    .run();

  return ok({ message: '密码已更新，请使用新密码重新登录' });
}
