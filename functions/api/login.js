/**
 * POST /api/login
 * - KV 记录登录失败次数（同 IP 5 分钟内最多 8 次）
 * - 首次调用会自动创建默认管理员 admin / admin123
 */
import { ok, fail, readBody, ensureAdmin, derivePassword, safeEqual, signToken, randHex } from './_lib.js';

const SESSION_MS = 2 * 60 * 60 * 1000; // 2 小时
const MIN_ITERATIONS = 210000; // 低于此值的存量账号在登录成功后自动升级

export async function onRequestPost({ request, env }) {
  const ip = request.headers.get('cf-connecting-ip') || 'unknown';
  const rlKey = `rl:login:${ip}`;
  const hits = Number((await env.KV.get(rlKey)) || 0);
  if (hits >= 8) {
    return fail('尝试次数过多，请 5 分钟后再试', 429);
  }

  const { username, password } = await readBody(request);
  if (!username || !password) return fail('请输入账号和密码');

  const admin = await ensureAdmin(env);
  const iterations = Number(admin.iterations) || MIN_ITERATIONS;
  const hash = await derivePassword(password, admin.salt, iterations);

  const nameOk = safeEqual(String(username), admin.username);
  const passOk = safeEqual(hash, admin.hash);

  if (!nameOk || !passOk) {
    await env.KV.put(rlKey, String(hits + 1), { expirationTtl: 300 });
    return fail('账号或密码错误', 401);
  }

  // 存量账号密码强度不足时，用已验证的明文密码静默升级，不打断本次登录
  if (iterations < MIN_ITERATIONS) {
    try {
      const salt = randHex(16);
      const strongHash = await derivePassword(password, salt, MIN_ITERATIONS);
      await env.DB.prepare(
        'UPDATE admin_user SET salt = ?, hash = ?, iterations = ?, updated_at = ? WHERE id = 1'
      ).bind(salt, strongHash, MIN_ITERATIONS, Date.now()).run();
    } catch {
      /* 升级失败不影响本次登录 */
    }
  }

  await env.KV.delete(rlKey);

  const expiresAt = Date.now() + SESSION_MS;
  const token = await signToken(
    { sub: admin.username, ver: Number(admin.token_ver), mc: !!admin.must_change, exp: expiresAt },
    env
  );

  return ok({
    token,
    expiresAt,
    username: admin.username,
    mustChangePassword: !!admin.must_change,
  });
}
