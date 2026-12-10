# DevRank V2 榜单收录容量与自动更新策略

> 状态：已确认落地  
> 更新日期：2026-12-10  
> 视觉原则：保持第一版极简开发者风格（浅/深双色 + 1px 细线），页面克制简单，仅在主分类新增「本周飙升」与分页展开。

---

## 一、总容量配额（230 条动态上限）

| 一级分类 | 有效主榜上限（`active`） | 内容来源策略 |
| --- | ---: | --- |
| **MCP Server** | **100** | 官方 MCP Registry API + GitHub 精选开发 MCP + 人工精编 YAML |
| **Agent Skill** | **100** | `skills.sh` / 主流开源开发 Skill 仓 + GitHub 高星 Skill 检索 + 人工精编 YAML |
| **工作流（Workflow）** | **30** | GitHub 高星 AI 编码工作流框架自动发现 + 人工精编分阶段手册 YAML |
| **合计** | **230** | 三类共用同一套「自动扩库打底 + 人工精编原地升级」两层机制 |

---

## 二、两层混合机制与评分权重

1. **深度实测层（`curation_tier = 'reviewed'`）**：
   - 来源：仓库 `content/{workflows,mcps,skills}/*.yaml`。
   - 评分：综合分上限 **100 分**（55% 实测分 + 30% 对数热度分 + 15% 活跃趋势分）。
   - 保护规则：**永不被自动发现或指标脚本覆盖文案，永不自动淘汰**；若上游仓库 404 或归档，仅标记「已归档」并乘以 `0.7` 降权。
   - 原地升级：任意自动收录条目只需按相同 `repoKey` 补充标准 YAML，执行 `content:sync` 即可无缝原地升级为 `reviewed`，同时完整保留 UUID 与历史每日快照。
2. **自动扩库层（`curation_tier = 'auto'`）**：
   - 来源：纯规则引擎从公开一手数据源自动拉取（零外部 LLM API 成本）。
   - 评分：综合分封顶 **80 分**（65% 对数热度分 + 35% 活跃趋势分），保证深度实测精选优先。

---

## 三、自动新增准入门槛与去噪规则

- **黑名单拦截**：命中 `content/blocklist.yaml` 或非研发领域黑名单（泛办公、娱乐、营销文案、炒币理财等）直接过滤。
- **研发相关性校验**：必须命中软件研发白名单关键词/分类（代码、数据库、测试、浏览器调试、CI/CD、云原生、文档、规范、安全审计、编码工作流等）。
- **分级门槛**：
  - **种子直通（`content/seeds.yaml`）**：站长手动填入的链接与类型，绕过 Star 下限直接入库并自动补全元数据。
  - **官方白名单组织**：命中官方开发者生态组织（如 `modelcontextprotocol`、`github`、`microsoft`、`anthropics`、`vercel-labs`、`chromedevtools`、`cloudflare`、`stripe`、`getsentry`、`supabase-community`、`docker`、`hashicorp`、`redis`、`linear`、`figma`、`railwayapp` 等）且为开发场景，直接准入。
  - **社区 MCP**：`Star ≥ 150`（或 npm 月下载 `≥ 2,000`）且近 180 天内有提交，非 fork / 非 archived。
  - **社区 Skill**：装机量 `≥ 500` 或所属仓库 `Star ≥ 200`，非空壳。
  - **社区工作流**：`Star ≥ 500` 且近 180 天内有提交，命中成套编码工作流/SDD/多阶段代理特征。

---

## 四、更新频率、上线风控与淘汰治理

1. **分层调度（复用 Railway 现有 1 个 `dev-rank-cron` 服务）**：
   - **存量热度快照（`metrics:sync`）**：每日 `02:00 UTC` 执行 1 次，写入 `metric_snapshots`、重算 7 天趋势与综合分并触发 `/api/revalidate`。
   - **新工具自动发现（`catalog:discover`）**：每周一、周四随每日 Cron 自动执行；支持随时手动运行 `pnpm catalog:discover --bootstrap` 完成冷启动灌库。
   - **精编 YAML 与黑/白名单（`content:sync`）**：随 Web 服务部署前钩子（`preDeployCommand`）即时同步生效。
2. **上线熔断风控**：
   - 日常增量发现达标后直接进入 `active` 上榜并展示「新收录」标识 7 天；
   - **单次单类最多自动新增 15 条**（首次 `--bootstrap` 不受此限）；若某个上游源返回异常或 0 条，直接熔断跳过该源，绝不误删现有数据。
3. **满额替换与失活治理**：
   - 分类达到容量上限后，新自动条目综合分需**超过当前自动层榜尾 `≥ 2` 分**才顶替入榜，避免榜尾高频抖动；
   - 被顶出、404、已归档或超过 **365 天无提交**的自动条目转为 `archived`，从主榜列表隐藏，但保留原有详情页 URL 可访问以维护 SEO 权重。
4. **用户投稿消化**：
   - 免登录投稿继续写入 `submissions` 表，通过轻量命令 `pnpm submissions:list` 随时查看待审核条目，挑中后一行写入 `content/seeds.yaml` 或补充精编 YAML 即可上架。
