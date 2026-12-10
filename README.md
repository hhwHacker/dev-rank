# SpecRank · 开发者工作流、Skill 与 MCP 实用榜单

面向软件开发者的中英双语 AI 编码工具实用榜单，统一收录并排行 **工作流（Workflow）**、**MCP Server** 与 **Agent Skill**，结合每日同步热度与人工实测结论（含避坑清单与分阶段实战指南）。

## 核心特性

- **四大一级分类直达首页**：`综合热榜`、`Skill`、`MCP`、`工作流` 并列展示，支持按关键词（按 `/` 快捷键聚焦）、研发场景、AI 客户端实时筛选及列头排序。
- **三类专属独立详情页**：
  - `/workflows/[slug]`：工作流核心设计思路、适用边界、分阶段实战手册（触发时机、示例提示词、分支流转、单步命令、避坑提示）与概念词典；
  - `/mcps/[slug]`：传输方式、鉴权要求、权限边界、核心 Tools 清单、真实提问示例与多端配置（CLI / Cursor / MCP JSON）；
  - `/skills/[slug]`：上下文体量、触发时机、「装前 vs 装后」实测对比与生效规则拆解。
- **中英双语切换组件**：顶部内置 `中 / EN` 切换器，中文走根路径 `/`，英文走 `/en`；数据库未补齐英文长文的条目自动平滑回退中文并附轻提示。
- **双通道数据架构（Railway + PostgreSQL）**：
  - 精编内容维护在 `content/{workflows,mcps,skills}/*.yaml`，经 Zod 校验后通过 `pnpm content:sync` 幂等入库；
  - 客观热度与活跃度通过 Railway Cron 每日执行 `pnpm metrics:sync` 拉取 GitHub 公开数据写入 `metric_snapshots` 快照并重算混合评分，绝不覆盖人工精编文案；
  - 本地未配置 `DATABASE_URL` 时自动回退读取同源 YAML 文件，零依赖即可完整预览与构建。

## 本地开发

```bash
# 1. 安装依赖
pnpm install

# 2. 复制环境变量模板（本地预览可直接留空 DATABASE_URL）
cp .env.example .env.local

# 3. 校验全部精选 YAML 与交叉引用
pnpm content:validate

# 4. 启动本地开发服务器
pnpm dev
```

## 数据库迁移与内容同步（PostgreSQL）

配置 `.env.local` 中的 `DATABASE_URL` 后执行：

```bash
# 推送 Drizzle Schema 至 PostgreSQL
pnpm db:push

# 将 content/**/*.yaml 幂等同步至数据库
pnpm content:sync

# 手动跑一次客观指标同步（Railway Cron 每日调用同一命令）
pnpm metrics:sync
```

## 部署到 Railway

1. 在 Railway 新建 Project 并添加 **PostgreSQL** 数据库服务。
2. 连接本 GitHub 仓库部署 **Web Service**（已内置 `railway.json`，构建命令 `pnpm build`，启动命令 `pnpm start`，健康检查 `/api/health`）。
3. 在 Web Service 配置环境变量：`DATABASE_URL`、`NEXT_PUBLIC_SITE_URL`、`REVALIDATE_SECRET`、`RATE_LIMIT_SALT`。
4. 首次部署后运行一次 `pnpm db:push && pnpm content:sync` 初始化表结构与种子数据。
5. 新增一个 **Cron Service** 指向同一仓库，设置每日定时计划（如 `0 2 * * *`），启动命令设为 `pnpm metrics:sync`，配置 `DATABASE_URL`、`GITHUB_TOKEN`、`NEXT_PUBLIC_SITE_URL` 与 `REVALIDATE_SECRET`。

## 常用验证命令

```bash
pnpm test              # 运行核心评分、校验与双语单测
pnpm content:validate  # 校验全部 YAML 结构与交叉引用
pnpm typecheck         # TypeScript 严格类型检查
pnpm build             # Next.js 生产构建
```
