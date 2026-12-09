# DevRank 实施计划

> 基于已确认设计方案 [design-spec.md](../docs/design-spec.md) 与高保真原型制定，按可独立验证的小步骤顺序落地。

**目标：** 构建面向开发者的中英双语 AI 工作流、Skill 与 MCP 实用榜单网站，完整支持 Next.js App Router、PostgreSQL（Drizzle ORM）、YAML 内容同步、Railway 每日 Cron 指标采集与免登录轻投稿。

**架构：** 单仓库全栈 TypeScript（Next.js App Router + Drizzle ORM + PostgreSQL）。默认中文挂载于 `/`，英文挂载于 `/en`，顶部提供 `LocaleSwitcher`（`中 / EN`）；无 `DATABASE_URL` 时自动回退至同源 `content/**/*.yaml` 以保证本地开发与静态构建零阻塞，配置 Railway PG 后自动切换数据库读写。

**技术栈：** Next.js 16 (App Router, React 19, TypeScript)、Tailwind CSS v4、Drizzle ORM + `pg`、Zod、`yaml`、Vitest、Railway Web + Cron + PostgreSQL。

---

## 任务拆分

1. **脚手架与工程配置**
   - 创建 `package.json`、`tsconfig.json`、`next.config.ts`、`postcss.config.mjs`、`drizzle.config.ts`、`vitest.config.ts`、`.env.example`、`.gitignore`、`railway.json` 并安装依赖。
   - 验证：`pnpm exec tsc --version` 与 `pnpm test -- --version` 正常。

2. **PostgreSQL 表结构与核心领域逻辑（TDD）**
   - `src/db/schema.ts`、`src/db/index.ts`：定义 6 张核心表（`entries`、`entry_details`、`entry_relations`、`metric_snapshots`、`submissions`、`sync_runs`）。
   - `src/lib/validators.ts`：三类内容（Workflow / MCP / Skill）与投稿表单 Zod Schema。
   - `src/lib/scoring.ts`：对数归一化 + 55/30/15 混合评分、归档降权与 7 天趋势计算。
   - `src/lib/localize.ts`：中英字典与数据库 `i18n` 优雅回退。
   - `src/lib/i18n.ts`、`messages/zh.json`、`messages/en.json`：全站 UI 中英词典。
   - `tests/*.test.ts`：编写单元测试并跑通全部用例。

3. **精选 YAML 数据与双通道同步脚本**
   - `content/workflows/*.yaml`（4 套）、`content/mcps/*.yaml`（7 个）、`content/skills/*.yaml`（5 个）共 16 条真实开发精选数据（含中英双语字段与分阶段实战手册）。
   - `src/lib/content-loader.ts`：读取并校验 `content/**/*.yaml`。
   - `src/lib/repository.ts`：统一数据访问层（有 `DATABASE_URL` 查 PG，无则平滑回退 YAML）。
   - `scripts/sync-content.ts`：幂等同步 YAML 至 PostgreSQL。
   - `scripts/sync-metrics.ts`：Railway Cron 每日 T+1 抓取 GitHub / npm / PyPI / MCP Registry / `skills.sh`，隔离异常并写快照与重算评分。

4. **双语路由、布局与暖纸黑线风榜单首页**
   - `src/proxy.ts`：将无前缀中文路径无感重写至 `/zh/...`，保留 `/en/...` 英文前缀。
   - `src/app/globals.css`、`src/app/[locale]/layout.tsx`：暖纸黑线+活力橙设计令牌与出版物式单行导航（含 `LocaleSwitcher` 与 `推荐收录` 弹窗）。
   - `src/components/leaderboard-client.tsx`、`src/app/[locale]/page.tsx`：四大一级分类（综合热榜 / Skill / MCP / 工作流）、搜索+场景+客户端筛选、现代无障碍可排序响应式表格与工作流分类卡片。

5. **三类专属独立详情页**
   - `src/app/[locale]/workflows/[slug]/page.tsx` + `src/components/workflow-detail-view.tsx`
   - `src/app/[locale]/mcps/[slug]/page.tsx` + `src/components/mcp-detail-view.tsx`
   - `src/app/[locale]/skills/[slug]/page.tsx` + `src/components/skill-detail-view.tsx`
   - `src/app/sitemap.ts`、`src/app/robots.ts`：完整中英双语 SEO。

6. **后端接口与部署文档**
   - `src/app/api/submissions/route.ts`（Zod 校验 + IP 哈希限流 + 蜜罐 + PG 落库/日志降级）
   - `src/app/api/revalidate/route.ts`（Bearer 密钥校验 + `revalidateTag(..., 'max')`）
   - `src/app/api/health/route.ts`（服务与 PG 探活）
   - `README.md`：本地运行、PG 迁移、内容同步与 Railway 部署说明。

7. **全面验证与浏览器视觉核查**
   - 执行 `pnpm test`、`pnpm typecheck`、`pnpm build`、`pnpm content:validate`。
   - 启动本地服务并用浏览器核查桌面端与 390px 移动端首页、中英切换、三类详情页、排序筛选与投稿提交。

8. **规范 Git 提交与推送 GitHub**
   - 按 `Git 提交与分支规范约束` 核查测试、无调试残留、无敏感信息，分语义提交并推送到 GitHub 仓库。
