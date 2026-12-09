# DevRank（暂定名）——开发者工作流、Skill 与 MCP 实用榜单设计方案

> 文档状态：已确认（头脑风暴设计归档）  
> 最后更新：2026-12-09  
> 高保真 UI 原型参考：[dev-workflow-rank-ui.html](file:///Users/sangluqi/.gemini/antigravity/brain/999c5c7d-7230-4979-9ed0-485c6035697a/dev-workflow-rank-ui.html)

---

## 一、理解摘要

1. **正在构建什么**：一个专门面向软件开发者的 AI 编码增强工具榜单网站，将 **工作流（Workflow）**、**Skill**、**MCP Server** 并列为一级分类统一收录排行，并为三类条目分别提供专属独立详情页。
2. **为什么需要它**：现有生态中 `skills.sh` 偏通用场景、MCP 导航站与 Skill 生态割裂，且榜单普遍只按安装量或 Star 排序，无法回答开发者“在具体研发环节中，哪套工作流、哪个 Skill/MCP 实际效果最好、有哪些踩坑点”。
3. **质量与排序机制**：采用**混合机制**——每日自动同步开源与安装客观指标打底，叠加人工实测评分、优缺点、避坑指南与实战示例。
4. **面向受众与多语言**：以中文开发者为核心首发受众，同时第一期即内置**中英双语切换组件**（UI 全量双语，条目内容支持中英存储与英文优雅回退）。
5. **关键约束**：个人业余轻量维护、无登录只读站 + 免登录轻投稿、统一托管于 **Railway + Railway Managed PostgreSQL**，追求低成本与近零运维。
6. **明确的非目标（第一期不做）**：暂不做用户账号注册/登录、站内评论区与社区投票、自动化 Agent Benchmark 跑分集群、通用非开发类工具（如纯营销/办公写作）、泛扩展全收录（如 Rules/Prompts），以及复杂多角色 CMS 管理后台。

---

## 二、默认假设与非功能性需求

| 维度 | 约定与默认假设（已确认） |
| --- | --- |
| **规模假设** | 第一期精选收录约 **100~500 条**开发类条目（含 5~20 套深度拆解的工作流）；初期流量预期为日均百级至数千 PV。 |
| **性能假设** | Server Component + 缓存优先，首屏快速直出（目标 LCP < 1.5s）；500 条规模内站内检索、筛选、列排序在前端毫秒级响应；对中文与英文搜索引擎（SEO）友好。 |
| **更新与可靠性** | 客观指标按**每日一次（T+1）**定时同步；任一上游数据源限流或改版时，跳过失败源并**保留最近成功快照**，确保站点可用性不中断。 |
| **安全与隐私** | 第一期不收集用户敏感隐私数据；高权限 MCP（数据库/本地终端/云资源）详情页强制展示安全核验与最小权限提示；全部 Token 仅存 Railway 环境变量，前端零泄露。 |
| **数据源合规** | 优先使用公开 API、官方 Registry 与公开榜单元数据（GitHub、npm/PyPI、官方 MCP Registry、`skills.sh`），显著署名并直链原仓库。 |
| **维护归属** | 单人业余主导维护；精编内容、工作流实战指南与实测点评通过仓库内 YAML/Markdown 文件维护，经幂等脚本同步入库。 |

---

## 三、关键风险与缓解措施

| 风险点 | 潜在影响 | 缓解策略 |
| --- | --- | --- |
| 上游接口限流或页面结构改版（如 `skills.sh`、GitHub API） | 每日同步任务报错或指标清零 | 使用服务端 `GITHUB_TOKEN` 提升配额；按数据源与单条隔离错误，仅写入 `sync_runs` 日志并保留上次有效快照，绝不覆写为空值。 |
| 双语内容维护工作量翻倍 | 拖慢内容上新节奏 | UI 框架全量中英字典；条目 `i18n` JSONB 存英文版本，未翻译条目在英文视图下自动展示英文 UI + 原仓库英文元信息/命令 + 中文实测兜底，按需逐步补齐翻译。 |
| 第三方 Skill / MCP 存在供应链投毒或过时失效 | 误导开发者安装高危或废弃工具 | 按标准化 `owner/repo` 严格去重；Cron 自动监测 `archived` / 404 状态并降权标示；详情页显式区分「官方维护 / 社区精选」与安全权限提示。 |
| 新收录条目缺少 7 天历史快照 | 7 天涨幅显示失真或除零异常 | 快照天数不足 7 天时直接展示「新收录」，不计算异常增速百分比。 |
| 免登录投稿接口遭垃圾机器人刷库 | `submissions` 表灌水 | 服务端强制 Zod 校验（仅放行 `https://` 链接）、IP 频率限制与隐藏蜜罐字段校验。 |

---

## 四、决策日志（Decision Log）

| # | 决策内容 | 考虑过的替代方案 | 选择原因 |
| --- | --- | --- | --- |
| D1 | 定位为「面向开发者的场景化精选与效果榜单」 | 纯自动化抓取排行站 / 纯社区配置分享站 / 个人私有导航 | 精准解决“场景太泛、装得多不等于好用”的核心痛点，兼具实用性与辨识度。 |
| D2 | 效果衡量采用「客观热度 + 人工实测点评」混合机制 | 自动化 Agent Benchmark 跑分 / 纯社区投票 / 纯静态算法 | 避免冷启动空榜，同时绕开高昂跑分算力成本，二期可平滑叠加社区评分。 |
| D3 | 将**「工作流（Workflow）」**设为与 Skill、MCP 并列的一级独立分类 | 仅做单品双榜 / 把整张流程图做成首页入口 / 全量泛收录 Rules 等 | 首页保持直达榜单的清爽效率，同时让 Matt Pocock Skills、Superpowers 等成套体系有清晰归属。 |
| D4 | 去掉「仅看已实测」开关与流程图弹窗，全部条目改为**三类专属独立详情页** | 在列表中弹窗看流程图 / 所有类型共用同一套简单详情弹窗 | 工作流需要详尽分阶段手册，MCP 侧重协议权限与 Tools，Skill 侧重规则与 Before/After 对比，独立页面也大幅利好 SEO 收录。 |
| D5 | 视觉风格定型为**「暖纸黑线 + 活力橙」**印刷编辑风 | 深灰中性极客工具风 | 辨识度极高、阅读舒适度强，精准呼应开发者实战指南与工作流手册质感。 |
| D6 | 第一期即提供顶部**中/英切换组件**与双语路由，条目内容支持英文优雅回退 | 仅中文纯预留 / 上线即强制全量双语人工精译 | 兼顾海内外开发者访问体验与单人业余维护的现实精力边界。 |
| D7 | 第一期定位无登录只读站 + 免登录轻投稿入口 | 第一期接入 GitHub OAuth 投票 / 完整社区评论与后台 CMS | 彻底贯彻 YAGNI，将首期精力聚焦在榜单质量、筛选体验与详情内容深度。 |
| D8 | 基础设施统一采用 **Railway + Railway Managed PostgreSQL + Railway Cron** | 纯静态无数据库托管 / 自购 VPS 自维护 | 一站式低运维托管，支持 PG 关系模型、每日快照与后续动态互动平滑扩展。 |
| D9 | 技术栈采用 **Next.js (App Router + TypeScript) 全栈一体 + Drizzle ORM** | Astro 混合 SSR / 前后端分离（FastAPI 或 Go） | 单语言单仓库开发效率最高，SSR/缓存利好 SEO，二期加动态交互零重构。 |
| D10 | 采用「Cron 仅写客观指标 + Git 内容同步仅写精编内容」双通道解耦 | 后台手写 CRUD CMS 管理全部数据 | 零后台开发成本，保留完整 Git 修改历史，彻底杜绝自动抓取覆盖人工文案。 |

---

## 五、最终产品与技术设计方案

### 5.1 系统架构与 Railway 服务拓扑

单仓库结构在 Railway 同一个 Project 下运行 **3 个核心资源**：

```mermaid
flowchart LR
  User["开发者浏览器（中/英）"] --> Web["Railway Web Service\n(Next.js App Router)"]
  Web -->|"SSR 读取 + 缓存"| PG["Railway Managed\nPostgreSQL"]
  Web -->|"POST /api/submissions"| PG

  Cron["Railway Sync Cron\n(每日 T+1 TS 脚本)"] -->|"拉取公开元数据"| Upstream["GitHub API /\nMCP Registry / skills.sh"]
  Cron -->|"只写快照与客观指标"| PG
  Cron -->|"POST /api/revalidate"| Web

  Author["开发者本地维护\n(content/*.yaml)"] -->|"git push / content:sync"| PG
  Author -->|"刷新缓存"| Web
```

- **Web Service（Next.js App Router）**：承载中/英双语榜单首页、三类独立详情页、SEO 元数据与轻量 API（`/api/submissions`、`/api/revalidate`、`/api/health`）。
- **Sync Cron Service（Railway 原生定时任务）**：复用同仓库 TypeScript 同步脚本，每日定时执行并写入快照、重算评分、触发缓存刷新，跑完自动退出。
- **Managed PostgreSQL**：统一承载主数据、差异化详情、关联关系、每日快照、投稿与同步日志。

---

### 5.2 页面信息架构与视觉规范

视觉与交互严格遵循已确认原型 [dev-workflow-rank-ui.html](file:///Users/sangluqi/.gemini/antigravity/brain/999c5c7d-7230-4979-9ed0-485c6035697a/dev-workflow-rank-ui.html)：

- **视觉令牌**：暖纸底 `#FAF7F0`、主内容面 `#FFFDF8`、暖桃浅底 `#FDF4E8`、利落黑线框 `#181715`（1.5px~1.75px + 轻微硬投影）、活力橙主强调色 `#E86A22`、顶部出版物式单行横线 + `///` 斜杠标识。
- **顶部导航栏**：品牌标题、快捷分类锚点（综合榜 / Skill / MCP / 工作流）、**`中 / EN` 多语言切换组件（`LocaleSwitcher`）**、`推荐收录` 按钮。
- **首页（`/` 与 `/en`）**：无营销大 Banner，直达「开发者工作流实用榜单」与四大一级分类 Tab（`综合热榜` / `Skill` / `MCP` / `工作流`）；筛选栏仅保留**搜索框 + 开发场景 + AI 客户端**；表格支持列头排序、响应式移动端卡片折叠，统一提供「查看详情」入口；「工作流」Tab 以卡片流展示步骤链路预览、评分增速与快捷复制/详情入口。
- **三类专属独立详情页**：
  - **工作流详情（`/workflows/[slug]`）**：核心设计思路、适用/不适用边界、完整分阶段实战拆解（触发时机、启动提示词示例、流转分支、单步安装命令、避坑提示与配套单品互跳）、多端整套安装、优缺点、关键概念词典与安全核验。
  - **MCP 详情（`/mcps/[slug]`）**：传输方式 / 鉴权要求 / 权限边界技术属性条、多客户端接入配置（CLI / Cursor / MCP JSON）、核心暴露 Tools 清单、真实开发提问示例、优缺点踩坑、安全提示及关联工作流/互补单品互跳。
  - **Skill 详情（`/skills/[slug]`）**：上下文 Token 体量 / 触发时机、多客户端 CLI 安装、**「装前 vs 装后」实测对比**、核心生效规则拆解、优缺点踩坑、安全说明及所属工作流/互补单品互跳。

---

### 5.3 PostgreSQL 核心数据模型（Drizzle ORM）

共 **6 张核心表（5 组逻辑模型）**：

#### 1. `entries`（核心条目主表）
| 字段 | 类型 | 说明与约束 |
| --- | --- | --- |
| `id` | `uuid` PK | 主键 |
| `slug` | `text` UNIQUE NOT NULL | URL 语义标识（如 `matt-pocock-skills`、`context7-mcp`） |
| `kind` | `enum('workflow','mcp','skill')` | 一级核心分类 |
| `name` | `text` NOT NULL | 展示名称 |
| `repo_key` | `text` UNIQUE | 标准化仓库唯一键 `owner/repo`（小写，去重依据） |
| `repo_url` | `text` NOT NULL | 原始仓库链接 |
| `scenario` | `text` NOT NULL | 研发场景分类（全流程研发 / 前端工程 / 测试与调试 / 代码协作 / 架构重构 / 数据库 / 文档查询） |
| `source_type` | `text` NOT NULL | 官方维护 / 社区标杆 / 社区精选 / 编辑部实测组合 |
| `summary_zh` | `text` NOT NULL | 中文一句话摘要 |
| `clients` | `jsonb` NOT NULL | 兼容客户端字符串数组（如 `["Claude Code","Cursor"]`） |
| `commands` | `jsonb` NOT NULL | 多端安装/配置命令对象（`cli` / `cursor` / `claude` / `json`） |
| `security_note_zh` | `text` NOT NULL | 安全与权限核验说明 |
| `overall_score` | `numeric(5,2)` NOT NULL | 混合综合评分（0~100） |
| `review_score` | `numeric(3,1)` | 编辑实测分（0~10，未实测可为 NULL） |
| `popularity_count` | `integer` NOT NULL DEFAULT 0 | 综合热度基数（Star / 安装量） |
| `trend_7d` | `numeric(6,2)` | 近 7 天增速百分比（不足 7 天为 NULL） |
| `sparkline_7d` | `jsonb` | 近 7 天走势点数组（用于列表与详情折线图） |
| `status` | `enum('active','archived','draft')` | 上架 / 归档降权 / 草稿 |
| `i18n` | `jsonb` NOT NULL DEFAULT `{}` | 英文扩展字段（`{ en?: { name, summary, securityNote, scenario } }`） |
| `repo_pushed_at` | `timestamptz` | 上游仓库最近提交时间 |
| `updated_at` | `timestamptz` NOT NULL | 更新时间 |

索引：`idx_entries_kind_score (kind, status, overall_score DESC)`、`idx_entries_scenario (scenario)`。

#### 2. `entry_details`（1:1 差异化详情表）
| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `entry_id` | `uuid` PK FK → `entries.id` | 一对一关联，级联删除 |
| `verdict_zh` | `text` NOT NULL | 中文编辑实测总评 |
| `pros_zh` | `jsonb` NOT NULL | 核心提效点数组 |
| `pitfalls_zh` | `jsonb` NOT NULL | 真实踩坑与边界数组 |
| `spec_payload_zh` | `jsonb` NOT NULL | 按 `kind` 使用 Zod 判别联合校验的结构化详情（Workflow：`philosophy / whenToUse / whenNotToUse / audience / adoptionCost / stepChain / phases[] / glossary[]`；MCP：`transport / authType / permissionLevel / capabilities[] / usageExamples[]`；Skill：`tokenFootprint / triggerMode / rules[] / beforeAfter`） |
| `i18n` | `jsonb` NOT NULL DEFAULT `{}` | 英文详情覆盖结构（`{ en?: { verdict, pros, pitfalls, specPayload } }`），缺失字段自动优雅回退 |

#### 3. `entry_relations`（条目关联表）
| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `source_entry_id` | `uuid` FK → `entries.id` | 源条目（如工作流或单品） |
| `target_entry_id` | `uuid` FK → `entries.id` | 目标关联条目 |
| `relation_type` | `enum('workflow_step_tool','paired_with')` | 工作流阶段配套工具 / 单品互补搭配 |
| `step_code` | `text` | 仅工作流关联时填写（如 `01`、`05`） |
| `sort_order` | `integer` NOT NULL DEFAULT 0 | 展示顺序 |

联合唯一约束：`(source_entry_id, target_entry_id, relation_type, COALESCE(step_code, ''))`。

#### 4. `metric_snapshots`（每日热度快照表）
| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | `bigserial` PK | 主键 |
| `entry_id` | `uuid` FK → `entries.id` | 关联条目 |
| `snapshot_date` | `date` NOT NULL | 快照日期（UTC 日） |
| `github_stars` | `integer` | GitHub Star 数 |
| `installs_count` | `integer` | CLI 安装量 / 包下载量 |
| `commits_30d` | `integer` | 近 30 天提交活跃度 |
| `raw_popularity` | `integer` NOT NULL | 当日聚合热度值 |

唯一约束：`(entry_id, snapshot_date)`（保证 Cron 幂等重跑不重复）。

#### 5. `submissions`（免登录轻投稿表）
| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | `uuid` PK | 主键 |
| `kind` | `text` NOT NULL | `Workflow` / `Skill` / `MCP` / `纠错` |
| `scenario` | `text` NOT NULL | 归属开发场景 |
| `repo_url` | `text` NOT NULL | 仅允许 `https://` 校验通过的链接 |
| `reason` | `text` NOT NULL | 推荐理由与踩坑说明 |
| `submitter_ip_hash` | `text` | 脱敏哈希 IP（用于限流，不存明文 IP） |
| `review_status` | `enum('pending','accepted','rejected')` | 审核状态 |
| `created_at` | `timestamptz` NOT NULL | 提交时间 |

#### 6. `sync_runs`（Cron 同步审计日志表）
| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | `bigserial` PK | 主键 |
| `source` | `text` NOT NULL | `github` / `mcp_registry` / `skills_sh` / `content_sync` |
| `status` | `enum('success','partial','failed')` | 本次执行结果 |
| `updated_count` | `integer` NOT NULL DEFAULT 0 | 成功更新条目数 |
| `error_summary` | `jsonb` | 失败源或单条错误摘要 |
| `started_at` / `finished_at` | `timestamptz` | 执行起止时间 |

---

### 5.4 数据采集与混合评分算法

1. **双通道读写隔离**：
   - `scripts/sync-metrics.ts`（Railway Cron 每日运行）：拉取 GitHub API（Star、近 30 天活跃度、`archived` 状态）、npm/PyPI/MCP Registry 下载量及 `skills.sh` 补充热度；写入 `metric_snapshots` 并更新 `entries` 的客观字段与 `overall_score`，**绝不改写精编文案与 `review_score`**。
   - `scripts/sync-content.ts`（本地/CI 执行）：读取仓库 `content/{workflows,mcps,skills}/*.yaml`，经 Zod 强校验后幂等 upsert 至 `entries`、`entry_details` 与 `entry_relations`。
2. **混合综合分公式**（所有权重集中定义于 `src/lib/scoring.ts`，方便后续调优）：
   - 客观热度归一化（防超大仓库垄断）：
     $$S_{\text{pop}} = \min\!\left(100,\; \frac{\ln(1 + \text{popularity})}{\ln(1 + P_{\text{ref}})} \times 100\right)$$
     （其中 $P_{\text{ref}}$ 取同分类 95 分位值，最低保底 50,000）
   - 活跃度与趋势分 $S_{\text{act}} \in [0, 100]$：结合近 30 天提交活跃度（60%）与 7 日增速截断归一化（40%）；若仓库 `archived = true`，综合分乘以 0.7 降权因子。
   - **已实测条目**：
     $$S_{\text{overall}} = 0.55 \times (\text{review\_score} \times 10) + 0.30 \times S_{\text{pop}} + 0.15 \times S_{\text{act}}$$
   - **未实测候选条目**（如后续收录展示）：按 $0.65 \times S_{\text{pop}} + 0.35 \times S_{\text{act}}$ 计算且封顶 80 分。
   - **7 天趋势**：存在 $\ge 7$ 天快照时按 `(今日 - 7日前) / max(7日前, 1)` 计算；不足 7 天则置 `NULL`，前端显示「新收录」。

---

### 5.5 路由、多语言组件与缓存策略

- **多语言方案（`next-intl` 或轻量 App Router 路由前缀）**：
  - 默认中文直接挂 `/`（或 `/zh` 静默重写，避免破坏中文短链），英文统一走 `/en`、`/en/workflows/[slug]`、`/en/mcps/[slug]`、`/en/skills/[slug]`；
  - 顶部导航栏提供 **`LocaleSwitcher`（`中 / EN`）** 组件，切换时保留当前详情页路径与筛选 Query 并写入偏好 Cookie；
  - UI 文案集中管理在 `messages/zh.json` 与 `messages/en.json`；数据库内容通过统一帮助函数 `localizeEntry(entry, locale)` 读取，英文缺失字段平滑回退中文原内容并附轻提示。
- **缓存策略**：
  - 榜单与详情页通过 Next.js 缓存标签（`leaderboard`、`entry:${slug}`）缓存查询结果，并设置 1 小时兜底重验证；
  - Cron 或内容同步完成后调用 `POST /api/revalidate`（校验 `Authorization: Bearer ${REVALIDATE_SECRET}`）精准失效标签。
- **关键 API**：
  - `POST /api/submissions`：Zod 强校验 + IP 哈希限流（如每小时每 IP 最多 10 次）+ 蜜罐字段防机器人；
  - `POST /api/revalidate`：内部缓存刷新端点；
  - `GET /api/health`：验证应用与 PG 连通性，供 Railway 探活。

---

### 5.6 推荐单仓库目录结构

```text
.
├── content/                      # Git 维护的精选数据（YAML，Zod 校验）
│   ├── workflows/
│   ├── mcps/
│   └── skills/
├── docs/
│   └── design-spec.md            # 本设计方案文档
├── messages/
│   ├── zh.json                   # 中文 UI 词典
│   └── en.json                   # 英文 UI 词典
├── scripts/
│   ├── sync-content.ts           # 内容幂等入库脚本
│   └── sync-metrics.ts           # Railway Cron 每日指标同步脚本
├── src/
│   ├── app/
│   │   ├── [locale]/
│   │   │   ├── page.tsx          # 首页直达榜单
│   │   │   ├── workflows/[slug]/page.tsx
│   │   │   ├── mcps/[slug]/page.tsx
│   │   │   └── skills/[slug]/page.tsx
│   │   └── api/
│   │       ├── health/route.ts
│   │       ├── revalidate/route.ts
│   │       └── submissions/route.ts
│   ├── components/               # 榜单表格、工作流卡片、三类详情组件、LocaleSwitcher、轻投稿弹窗
│   ├── db/
│   │   ├── schema.ts             # Drizzle PG Schema
│   │   └── index.ts              # PG 连接池
│   └── lib/
│       ├── scoring.ts            # 混合评分与 7 天趋势计算（纯函数，全单测）
│       ├── localize.ts           # 中英内容读取与优雅回退
│       └── validators.ts         # Zod 内容与投稿校验 Schema
└── tests/                        # Vitest 单元测试与冒烟验证
```

### 5.7 错误处理、安全与测试验证计划

- **错误处理**：上游抓取逐条 `try/catch` 隔离、指数退避重试 2 次，失败仅记 `sync_runs` 并沿用旧快照；页面层提供友好错误边界与空态提示。
- **安全基线**：环境变量全托管于 Railway；投稿链接强校验 `https:` 协议；不使用 `dangerouslySetInnerHTML` 渲染未清洗文本。
- **测试清单**：
  - `Vitest` 单元测试：`scoring.ts`（归一化、实测/未实测权重、归档降权、< 7 天边界）、`localize.ts`（中英读取与缺失字段回退）、`validators.ts`（三类 YAML 契约与投稿过滤）；
  - 集成与冒烟验证：幂等重跑 `sync-content` 与 `sync-metrics` 无重复记录；`tsc --noEmit` 与 `next build` 通过；浏览器实测桌面/移动端（390px）榜单排序、中英切换、三类详情页互跳与轻投稿闭环。
