-- ============================================================
-- NEXUS 星穹导航 · D1 数据库结构 + 初始数据
-- 执行（线上）: npx wrangler d1 execute nexus-nav-db --remote --file=./schema.sql
-- 执行（本地）: npx wrangler d1 execute nexus-nav-db --local  --file=./schema.sql
-- 说明: 全部使用 INSERT OR IGNORE，可重复执行不会产生重复数据
-- ============================================================

CREATE TABLE IF NOT EXISTS categories (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  icon        TEXT NOT NULL DEFAULT '',
  sort        INTEGER NOT NULL DEFAULT 0,
  created_at  INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS sites (
  id           TEXT PRIMARY KEY,
  category_id  TEXT NOT NULL,
  name         TEXT NOT NULL,
  url          TEXT NOT NULL,
  description  TEXT NOT NULL DEFAULT '',
  icon         TEXT NOT NULL DEFAULT '',
  tags         TEXT NOT NULL DEFAULT '',
  sort         INTEGER NOT NULL DEFAULT 0,
  created_at   INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_sites_category ON sites(category_id);

CREATE TABLE IF NOT EXISTS settings (
  key    TEXT PRIMARY KEY,
  value  TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS admin_user (
  id          INTEGER PRIMARY KEY CHECK (id = 1),
  username    TEXT NOT NULL,
  salt        TEXT NOT NULL,
  hash        TEXT NOT NULL,
  iterations  INTEGER NOT NULL DEFAULT 12000,
  token_ver   INTEGER NOT NULL DEFAULT 1,
  must_change INTEGER NOT NULL DEFAULT 1,
  updated_at  INTEGER NOT NULL DEFAULT 0
);

-- ---------- 站点设置 ----------
INSERT OR IGNORE INTO settings (key, value) VALUES
  ('data_version', '1'),
  ('title', 'NEXUS 星穹导航'),
  ('subtitle', '为工程师与创作者精选的高质量资源入口'),
  ('logo', ''),
  ('bg_effect', '1'),
  ('footer_text', 'NEXUS NAV · Cloudflare Pages + Workers + D1 + KV'),
  ('engines', '[{"name":"百度","url":"https://www.baidu.com/s?wd="},{"name":"Bing","url":"https://www.bing.com/search?q="},{"name":"Google","url":"https://www.google.com/search?q="},{"name":"GitHub","url":"https://github.com/search?q="}]');

-- ---------- 分类 ----------
INSERT OR IGNORE INTO categories (id, name, icon, sort) VALUES
  ('c_ai',     'AI 工具',   '◈', 1),
  ('c_dev',    '开发工具',  '⌘', 2),
  ('c_design', '设计资源',  '✦', 3),
  ('c_eff',    '效率办公',  '◐', 4),
  ('c_comm',   '学习社区',  '◎', 5);

-- ---------- 站点 ----------
INSERT OR IGNORE INTO sites (id, category_id, name, url, description, icon, tags, sort) VALUES
  ('s01', 'c_ai', 'ChatGPT',    'https://chat.openai.com',            'OpenAI 对话式 AI 助手',           '', 'AI,对话', 1),
  ('s02', 'c_ai', 'Claude',     'https://claude.ai',                  'Anthropic 长文本推理助手',        '', 'AI,长文本', 2),
  ('s03', 'c_ai', 'Gemini',     'https://gemini.google.com',          'Google 多模态大模型',             '', 'AI,Google', 3),
  ('s04', 'c_ai', 'Perplexity', 'https://www.perplexity.ai',          '带引用的 AI 搜索引擎',            '', 'AI,搜索', 4),
  ('s05', 'c_ai', 'Midjourney', 'https://www.midjourney.com',         '高质量 AI 绘图工具',              '', 'AI,绘图', 5),
  ('s06', 'c_ai', '通义千问',    'https://tongyi.aliyun.com',          '阿里云中文大模型助手',            '', 'AI,国产', 6),

  ('s07', 'c_dev', 'GitHub',        'https://github.com',                 '全球最大代码托管与协作平台', '', '代码,开源', 1),
  ('s08', 'c_dev', 'Stack Overflow','https://stackoverflow.com',          '全球开发者问答社区',        '', '问答,开发', 2),
  ('s09', 'c_dev', 'MDN',           'https://developer.mozilla.org',      'Web 技术权威文档',          '', '文档,前端', 3),
  ('s10', 'c_dev', 'Vercel',        'https://vercel.com',                 '前端一键部署平台',          '', '部署,前端', 4),
  ('s11', 'c_dev', 'Cloudflare',    'https://dash.cloudflare.com',        'CDN / Workers / Pages 控制台','', 'Cloudflare,托管', 5),
  ('s12', 'c_dev', 'npm',           'https://www.npmjs.com',              'Node.js 包管理器仓库',      '', 'Node,包管理', 6),

  ('s13', 'c_design', 'Figma',    'https://www.figma.com',   '云端协作界面设计工具', '', 'UI,协作', 1),
  ('s14', 'c_design', 'Dribbble', 'https://dribbble.com',     '设计师作品灵感社区',   '', '灵感,UI', 2),
  ('s15', 'c_design', 'Unsplash', 'https://unsplash.com',     '免费高清图片素材',     '', '图片,素材', 3),
  ('s16', 'c_design', 'Iconfont','https://www.iconfont.cn',   '阿里图标库',           '', '图标,素材', 4),

  ('s17', 'c_eff', 'Notion', 'https://www.notion.so',  '一体化笔记与项目管理', '', '笔记,协作', 1),
  ('s18', 'c_eff', '语雀',    'https://www.yuque.com',  '中文知识库与文档协作', '', '知识库,文档', 2),

  ('s19', 'c_comm', '掘金',         'https://juejin.cn',              '中文开发者技术社区', '', '社区,技术', 1),
  ('s20', 'c_comm', 'Hacker News',  'https://news.ycombinator.com',   '极客技术资讯聚合',   '', '资讯,极客', 2);
