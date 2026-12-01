# NEXUS · 星穹导航

科技感导航站 + 管理员后台，基于 **Cloudflare Pages + Pages Functions(Workers) + D1 + KV**，全部使用免费额度。

- 前台：深空科技风、分层星空背景（星云光斑 + 极光柔光带 + 闪烁星点 + 光晕亮星 + 随机流星 + 鼠标视差，随主题自适应）、分类胶囊、卡片流光、多引擎搜索、全局过滤、随机逛一个、加载进度条、回到顶部、明暗主题、移动端底部导航、响应式
- 后台：登录鉴权、分类/站点增删改查、拖拽排序、批量删除、站点设置、改密码、JSON 导入导出
- 存储分工：**D1** 存主数据（强一致），**KV** 存公开数据缓存 + 登录限流

---

## 一、目录结构

```
nexus-nav/
├─ public/                  # 静态资源（Pages 输出目录）
│  ├─ index.html            # 前台
│  ├─ favicon.ico           # 浏览器标签页图标（16/32/48）
│  ├─ favicon.svg           # 矢量图标（高分屏 / 现代浏览器优先使用）
│  ├─ apple-touch-icon.png  # iOS 添加到桌面图标（180×180）
│  ├─ icon-192.png / icon-512.png   # PWA 图标
│  ├─ site.webmanifest      # PWA 清单
│  ├─ assets/
│  │  ├─ style.css
│  │  └─ app.js
│  └─ admin/
│     ├─ index.html         # 后台
│     ├─ admin.css
│     └─ admin.js
├─ functions/api/           # Pages Functions（自动映射为 /api/*）
│  ├─ _middleware.js        # 统一鉴权
│  ├─ _lib.js               # 加密 / Token / 工具
│  ├─ data.js               # GET 前台数据（KV 缓存）
│  ├─ login.js  me.js  logout.js  password.js
│  ├─ categories.js  categories/[id].js
│  ├─ sites.js       sites/[id].js
│  ├─ reorder.js  settings.js  import.js
├─ schema.sql               # D1 建表 + 初始数据
├─ wrangler.toml            # 绑定配置
├─ package.json
└─ README.md
```

---

## 二、前置准备

1. 注册 [Cloudflare](https://dash.cloudflare.com) 账号
2. 安装 Node.js ≥ 18
3. 安装依赖：

```bash
cd nexus-nav
npm install
npx wrangler login
```

---

## 三、创建 D1 与 KV

### 1. 创建 D1 数据库

```bash
npx wrangler d1 create nexus-nav-db
```

输出里会有 `database_id`，复制到 `wrangler.toml` 的 `database_id = "..."`。

### 2. 创建 KV 命名空间

```bash
npx wrangler kv namespace create nexus-nav-kv
```

输出里会有 `id`，复制到 `wrangler.toml` 的 `id = "..."`。

> `database_id` 和 KV `id` 都不是密钥，可以正常提交到 GitHub。

### 3. 初始化数据库（建表 + 示例数据）

```bash
# 线上库
npm run db:init:remote

# 本地开发库（第一次本地调试前执行）
npm run db:init:local
```

`schema.sql` 全部使用 `INSERT OR IGNORE`，重复执行不会产生重复数据。

---

## 四、设置签名密钥

Token 用 HMAC 签名，密钥通过 Secret 注入，**不要写进代码**。

```bash
npx wrangler pages secret put AUTH_SECRET
# 按提示输入一段足够长的随机字符串（例如 32 位以上）
```

本地开发时，复制 `.dev.vars.example` 为 `.dev.vars` 并填一个值（该文件已被 `.gitignore` 忽略）。

---

## 五、本地运行

```bash
npm run dev
```

打开 <http://localhost:8788>：

- 前台：`/`
- 后台：`/admin/`
- 默认账号：**admin / admin123**（首次登录会强制提示改密码）

---

## 六、推送到 GitHub 并部署到 Cloudflare Pages

### 1. 推送到 GitHub

```bash
git init
git add .
git commit -m "feat: NEXUS 星穹导航"
git branch -M main
git remote add origin https://github.com/<你的用户名>/nexus-nav.git
git push -u origin main
```

### 2. 在 Cloudflare 创建 Pages 项目

控制台 → **Workers & Pages** → **Create** → **Pages** → **Connect to Git** → 选择仓库。

构建配置：

| 项 | 值 |
|---|---|
| Framework preset | None |
| Build command | 留空 |
| Build output directory | `public` |

> 本项目不需要构建步骤，纯静态 + Functions。

### 3. 绑定 D1 与 KV

进入 Pages 项目 → **Settings** → **Functions** → **Bindings**，添加：

| 类型 | Variable name | 目标 |
|---|---|---|
| D1 database | `DB` | nexus-nav-db |
| KV namespace | `KV` | nexus-nav-kv |

再去 **Settings → Environment variables** 添加加密变量：

| 名称 | 值 |
|---|---|
| `AUTH_SECRET` | 与本地一致的随机字符串 |

保存后 **重新部署**（Deployments → Retry deployment），绑定才会生效。

> 如果你更想用 `wrangler.toml` 管理绑定，也可以在本地填好 `database_id` / `id` 后执行 `npm run deploy`，wrangler 会把配置一并带上。

### 4. 访问

部署完成后：

- 前台：`https://<项目名>.pages.dev/`
- 后台：`https://<项目名>.pages.dev/admin/`

---

## 七、默认账号与安全建议

| 项 | 值 |
|---|---|
| 账号 | `admin` |
| 密码 | `admin123` |

**首次登录请立刻到「账号安全」修改密码**，修改后所有旧 Token 立即失效。

### 忘记密码怎么办

```bash
npx wrangler d1 execute nexus-nav-db --remote --command "DELETE FROM admin_user WHERE id = 1;"
```

删除后再次访问登录页，系统会自动重建默认账号 `admin / admin123`。

---

## 八、架构说明（为什么 KV + D1 都要）

```
浏览器 ──► Pages 静态资源
   │
   └─► /api/*  ──► Pages Functions ──┬─► D1：分类/站点/设置/管理员（强一致）
                                    ├─► KV：data:v{n} 公开数据缓存
                                    └─► KV：rl:login:<ip> 登录限流
```

| 能力 | 用什么 | 原因 |
|---|---|---|
| 数据存储 | **D1** | 关系型、强一致、支持事务 batch，适合增删改查 |
| 前台读取加速 | **KV** | 边缘读取快，前台高频访问不用每次打 D1 |
| 缓存失效 | **版本号** | 每次写入 `data_version+1`，KV key 变化即失效，规避 KV 最终一致性问题 |
| 登录防爆破 | **KV** | 同 IP 5 分钟最多 8 次，TTL 自动过期 |

一个请求的读路径：

1. 查 D1 拿 `data_version`（极轻量的一次查询）
2. 用 `data:v{version}` 去 KV 取缓存
3. 命中 → 直接返回；未命中 → 查 D1 拼装 → 回填 KV（TTL 1 小时）

所以后台改完数据，下一个请求就会拿到新版本号，**不需要等 KV 的 60 秒传播**。

---

## 九、免费额度参考

| 资源 | 免费额度 | 本项目消耗 |
|---|---|---|
| Pages 请求 | 无限 | 静态资源不计量 |
| Workers 请求 | 10 万 / 天 | 仅 `/api/*` |
| D1 行读 | 500 万 / 天 | 一次初始化约 30 行，日常极小 |
| D1 行写 | 10 万 / 天 | 每次后台操作几行 |
| KV 读 | 10 万 / 天 | 前台命中缓存各计 1 次 |
| KV 写 | 1000 / 天 | 仅缓存回填 + 限流计数 |

个人或小团队导航站完全够用。

---

## 十、常见问题

**Q：后台改了数据，前台没变？**
A：前台数据接口带 `no-store`，刷新即可。若仍不变，检查 Pages 的 `DB` / `KV` 绑定是否配置在**生产环境**并已重新部署。

**Q：登录提示「登录已过期」？**
A：Token 有效期 2 小时；改密码会立即失效。重新登录即可。

**Q：接口 500 / `no such table`？**
A：没有执行初始化 SQL。运行 `npm run db:init:remote`。

**Q：本地 `npm run dev` 报绑定不存在？**
A：先执行 `npm run db:init:local`，并确认 `wrangler.toml` 里 id 已填写。

**Q：想换成影视/设计/综合导航？**
A：在后台「分类管理」「站点管理」里改就行，无需改代码；站点设置里还能改标题、副标题、Logo、页脚和搜索引擎。

**Q：运行 `npm run dev` 时提示 wrangler 版本过旧？**
A：仅为提示，不影响使用；想消除可将 `package.json` 的 `wrangler` 改为 `^4.0.0` 后重新 `npm install`。

---

## 十一、图标与 PWA

站点图标已内置，无需额外配置：

| 文件 | 用途 |
|---|---|
| `favicon.ico` | 浏览器标签页/地址栏图标，含 16/32/48 三个尺寸 |
| `favicon.svg` | 矢量版，Chrome / Edge / Firefox / Safari 16+ 优先使用，任意缩放都清晰 |
| `apple-touch-icon.png` | iOS Safari「添加到主屏幕」图标 |
| `icon-192.png` / `icon-512.png` | Android / PWA 安装图标 |
| `site.webmanifest` | 让站点可被"安装"为类 App 的清单文件 |

> 图标是深空黑圆角底 + 霓虹渐变六边形 + 发光 N 字。改动后需强制刷新（Ctrl/Cmd + Shift + R）才能看到新图标，因为浏览器会缓存 favicon。

### 站点图标自动抓取

除了本站图标，**每个导航站点的小图标也会自动抓取**，不需要手动填：

- 前台渲染卡片时，若 `sites.icon` 为空，自动请求 `/api/favicon?url=<站点地址>`
- Worker 端依次尝试 `/favicon.ico` → `/favicon.png` → `/apple-touch-icon.png` → 解析首页 `<link rel="icon">`
- 抓到的图片按域名缓存在 **KV**（`favicon:<域名>`，7 天），第二次访问直接命中缓存
- 抓不到时返回 404，前端自动降级为「站点名首字母 + 渐变色块」
- 已在服务端做 SSRF 防护：拒绝 localhost、内网 IP、IPv6 等地址
- 想自定义某个站点的图标，在后台「站点管理」里填「图标地址」即可覆盖自动抓取

---

## 十二、合规提醒

请只收录合法、公开的网站；不要收录侵权、盗版或违规内容，避免站点被封禁。
