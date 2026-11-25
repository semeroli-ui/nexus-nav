/**
 * GET /api/settings —— 公开，返回当前站点设置
 * PUT /api/settings —— 后台保存设置
 */
import { ok, fail, readBody, bumpVersion } from './_lib.js';

export async function onRequestGet({ env }) {
  const rows = await env.DB.prepare("SELECT key, value FROM settings WHERE key != 'data_version'").all();
  const out = {};
  for (const r of rows.results) out[r.key] = r.value;
  return ok({ settings: out });
}

export async function onRequestPut({ request, env }) {
  const body = await readBody(request);

  const engines = Array.isArray(body.engines) ? body.engines : [];
  if (engines.length === 0) return fail('至少保留一个搜索引擎');
  for (const e of engines) {
    if (!e || !e.name || !e.url || !/^https?:\/\//i.test(e.url)) {
      return fail('搜索引擎的地址需以 http:// 或 https:// 开头');
    }
  }

  const pairs = [
    ['title', String(body.title || '').slice(0, 30) || 'NEXUS 星穹导航'],
    ['subtitle', String(body.subtitle || '').slice(0, 60)],
    ['logo', String(body.logo || '').slice(0, 500)],
    ['bg_effect', body.bgEffect ? '1' : '0'],
    ['footer_text', String(body.footerText || '').slice(0, 120)],
    ['engines', JSON.stringify(engines.slice(0, 8).map((e) => ({ name: String(e.name).slice(0, 12), url: String(e.url) })))],
  ];

  const stmts = pairs.map(([k, v]) =>
    env.DB.prepare(
      `INSERT INTO settings (key, value) VALUES (?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`
    ).bind(k, v)
  );

  await env.DB.batch(stmts);
  await bumpVersion(env);
  return ok({ message: '设置已保存' });
}
